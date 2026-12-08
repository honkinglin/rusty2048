import { translate } from './i18n.js';
import { formatCountdown, loadStreak, msUntilTomorrow, puzzleNumber, todayKey } from './daily.js';

const THEMES = ['Classic', 'Dark', 'Neon', 'Retro', 'Pastel'];

export class UIManager {
    constructor(gameInstance) {
        this.game = gameInstance;
        this.previousScore = null;
        this.bestAtGameStart = 0;
        this.currentLanguage = 'en';
        this.currentTheme = 'Classic';
        this.overlayState = null;
    }

    t(key, params) {
        return translate(this.currentLanguage, key, params);
    }

    // ===== Display =====

    updateDisplay() {
        this.updateGrid();
        this.updateStats({ animate: false });
        this.updateMessage();
        this.updateUndoButton();
    }

    updateGrid() {
        const board = this.game.game.get_board();
        this.game.renderer.render(this.boardToTiles(board));
        this.game.previousBoard = board;
    }

    updateStats({ animate = true } = {}) {
        const score = this.game.game.get_score();
        const scoreEl = document.getElementById('score');
        const bestEl = document.getElementById('best');
        const movesEl = document.getElementById('moves');

        const gained = this.previousScore === null ? 0 : score.current - this.previousScore;
        const best = this.game.getBestScore();
        scoreEl.textContent = score.current;
        bestEl.textContent = best;
        movesEl.textContent = this.game.game.get_moves();

        if (animate && gained > 0) {
            this.showScorePop(gained);
            this.restartAnimation(scoreEl, 'bump');
        }

        // Highlight "Best" once this game beats the record it started with
        const beatingRecord = score.current > 0 && score.current >= best && best > this.bestAtGameStart;
        const bestItem = document.getElementById('bestItem');
        // Chime the moment this game overtakes a real previous record
        if (animate && beatingRecord && !bestItem.classList.contains('is-record') && this.bestAtGameStart > 0) {
            this.game.sound.newBest();
        }
        bestItem.classList.toggle('is-record', beatingRecord);

        this.previousScore = score.current;
    }

    // Called when a new game starts so "new record" is measured against the old best
    resetSessionStats() {
        this.bestAtGameStart = this.game.getBestScore();
        this.previousScore = this.game.game.get_score().current;
    }

    showScorePop(points) {
        const layer = document.getElementById('scorePops');
        const pop = document.createElement('span');
        pop.className = 'score-pop';
        pop.textContent = `+${points}`;
        pop.addEventListener('animationend', () => pop.remove(), { once: true });
        layer.appendChild(pop);
    }

    restartAnimation(el, className) {
        el.classList.remove(className);
        void el.offsetWidth;
        el.classList.add(className);
        el.addEventListener('animationend', () => el.classList.remove(className), { once: true });
    }

    // Win and game-over are shown as an overlay on the board
    updateMessage() {
        const state = this.game.game.get_state();
        const overlay = document.getElementById('overlay');
        const title = document.getElementById('overlayTitle');
        const text = document.getElementById('overlayText');
        const primary = document.getElementById('overlayPrimary');
        const secondary = document.getElementById('overlaySecondary');

        if (state !== 'won' && state !== 'game_over') {
            overlay.hidden = true;
            this.overlayState = null;
            return;
        }

        const score = this.game.game.get_score();
        const isDaily = this.game.isDaily();
        overlay.classList.toggle('is-win', state === 'won');

        if (state === 'won') {
            title.textContent = this.t('winTitle');
            text.textContent = this.t('winText');
            primary.textContent = this.t('keepGoing');
            primary.onclick = () => this.game.continueGame();
            secondary.textContent = this.t(isDaily ? 'shareResult' : 'newGame');
            secondary.onclick = isDaily ? () => this.game.shareDaily() : () => this.game.handleNewGame();
            secondary.hidden = false;
        } else if (isDaily) {
            const { number, record } = this.game.daily;
            const board = this.game.game.get_board();
            const tile = Math.max(...board);
            const isRecord = score.current >= record.bestScore && record.bestScore > this.bestAtGameStart;
            title.textContent = this.t('dailyDoneTitle', { n: number });
            text.textContent = this.t(isRecord ? 'dailyDoneBest' : 'dailyDoneText', { score: score.current, tile });
            primary.textContent = this.t('shareResult');
            primary.onclick = () => this.game.shareDaily();
            secondary.textContent = this.t('tryAgain');
            secondary.onclick = () => this.game.handleNewGame();
            secondary.hidden = false;
        } else {
            const isRecord = score.current >= score.best && score.best > this.bestAtGameStart;
            title.textContent = this.t('overTitle');
            text.textContent = this.t(isRecord ? 'overRecord' : 'overText', { score: score.current });
            primary.textContent = this.t('playAgain');
            primary.onclick = () => this.game.handleNewGame();
            secondary.textContent = this.t('undoLast');
            secondary.onclick = () => this.game.handleUndo();
            secondary.hidden = !this.game.game.can_undo();
        }

        const wasHidden = overlay.hidden;
        overlay.hidden = false;
        // Move focus into the overlay only when it first appears
        if (wasHidden || this.overlayState !== state) {
            primary.focus({ preventScroll: true });
        }
        this.overlayState = state;
    }

    updateUndoButton() {
        const undo = document.getElementById('undo');
        undo.disabled = !this.game.game.can_undo();
        undo.title = this.game.isDaily() ? this.t('undoOffDaily') : '';
        // Hints share every refresh point with undo
        this.updateHintButton();
    }

    updateHintButton() {
        const button = document.getElementById('hint');
        const daily = this.game.isDaily();
        const left = this.game.hintsLeft;
        button.disabled = daily || left <= 0 || this.game.game.get_state() === 'game_over';
        button.title = daily ? this.t('hintOffDaily') : (left <= 0 ? this.t('hintsUsedUp') : '');
        button.setAttribute('aria-label', daily ? this.t('hintOffDaily') : this.t('hintLabel', { n: left }));
        const count = document.getElementById('hintCount');
        count.textContent = left;
        count.hidden = daily;
    }

    // ===== Modes and the daily challenge =====

    updateMode() {
        const isDaily = this.game.isDaily();
        document.documentElement.dataset.mode = this.game.mode;

        document.querySelectorAll('.mode-tab').forEach(tab => {
            tab.setAttribute('aria-selected', String(tab.dataset.mode === this.game.mode));
        });

        // Labels that change meaning with the mode
        document.getElementById('newGame').dataset.i18n = isDaily ? 'restart' : 'newGame';
        document.getElementById('bestLabel').dataset.i18n = isDaily ? 'todayBest' : 'best';
        document.getElementById('howto').hidden = isDaily;
        document.getElementById('dailyPanel').hidden = !isDaily;

        this.applyTranslations();
        this.updateDailyPanel();
    }

    updateDailyPanel() {
        // Before the daily board is opened, show today's number on the tab anyway
        const date = this.game.daily?.date ?? todayKey();
        const streak = loadStreak(date);
        // A dot on the tab until today's board has been played
        document.getElementById('dailyDot').hidden = streak.playedToday;

        const number = this.game.daily?.number ?? puzzleNumber(date);
        document.getElementById('dailyTabNum').textContent = `#${number}`;
        if (!this.game.isDaily()) return;

        const record = this.game.daily.record;
        document.getElementById('dailyNumber').textContent = `#${number}`;
        document.getElementById('dailyStreak').textContent = this.t('days', { n: streak.current });
        document.getElementById('dailyTries').textContent = record.attempts;
        document.getElementById('dailyShare').hidden = record.bestScore === 0;
        this.updateCountdown();
    }

    updateCountdown() {
        const el = document.getElementById('dailyCountdown');
        if (el) el.textContent = formatCountdown(msUntilTomorrow());
    }

    startDailyClock() {
        let lastDate = new Date().getDate();
        setInterval(() => {
            if (this.game.isDaily() && document.visibilityState === 'visible') this.updateCountdown();
            const now = new Date().getDate();
            if (now !== lastDate) {
                lastDate = now;
                this.game.onNewDay();
                this.updateDailyPanel();
            }
        }, 1000);
    }

    showToast(message) {
        const toast = document.getElementById('toast');
        toast.textContent = message;
        toast.hidden = false;
        this.restartAnimation(toast, 'show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => { toast.hidden = true; }, 2600);
    }

    // ===== Sound =====

    updateSoundToggle(enabled) {
        const toggle = document.getElementById('soundToggle');
        toggle.setAttribute('aria-pressed', String(enabled));
        toggle.querySelector('.icon-sound-on').toggleAttribute('hidden', !enabled);
        toggle.querySelector('.icon-sound-off').toggleAttribute('hidden', enabled);
    }

    // ===== Language =====

    async toggleLanguage() {
        const next = this.currentLanguage === 'zh' ? 'en' : 'zh';
        await this.game.game.set_language(next);
        this.currentLanguage = next;
        this.applyTranslations();
        this.updateMessage();
        this.updateDailyPanel();
        this.updateUndoButton();
        this.game.saveSettings();
    }

    applyTranslations() {
        document.documentElement.lang = this.currentLanguage === 'zh' ? 'zh-CN' : 'en';

        document.querySelectorAll('[data-i18n]').forEach(el => {
            el.textContent = this.t(el.dataset.i18n);
        });
        document.querySelectorAll('[data-i18n-aria]').forEach(el => {
            el.setAttribute('aria-label', this.t(el.dataset.i18nAria));
        });

        const toggle = document.getElementById('langToggle');
        toggle.textContent = this.t('langToggle');
        toggle.lang = this.currentLanguage === 'zh' ? 'en' : 'zh';
    }

    updateLanguageDisplay() {
        this.applyTranslations();
    }

    getCurrentLanguage() {
        return this.currentLanguage;
    }

    setCurrentLanguage(language) {
        this.currentLanguage = language;
    }

    // ===== Theme =====

    async applyTheme(themeName) {
        const theme = THEMES.includes(themeName) ? themeName : 'Classic';
        await this.game.game.set_theme(theme);
        this.currentTheme = theme;

        document.documentElement.dataset.theme = theme;
        document.querySelectorAll('.swatch').forEach(swatch => {
            swatch.setAttribute('aria-checked', String(swatch.dataset.theme === theme));
        });

        // Match the browser chrome to the page background
        const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);

        this.game.saveSettings();
    }

    getCurrentTheme() {
        return this.currentTheme;
    }

    // ===== Utilities =====

    boardToTiles(board) {
        const tiles = [];
        for (let i = 0; i < board.length; i++) {
            if (board[i] > 0) {
                tiles.push({ value: board[i], x: i % 4, y: Math.floor(i / 4) });
            }
        }
        return tiles;
    }

    hasBoardChanged(oldBoard, newBoard) {
        if (!oldBoard || !newBoard) return false;
        for (let i = 0; i < oldBoard.length; i++) {
            if (oldBoard[i] !== newBoard[i]) return true;
        }
        return false;
    }
}
