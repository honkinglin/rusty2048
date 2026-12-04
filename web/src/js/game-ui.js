import { translate } from './i18n.js';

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
        scoreEl.textContent = score.current;
        bestEl.textContent = score.best;
        movesEl.textContent = this.game.game.get_moves();

        if (animate && gained > 0) {
            this.showScorePop(gained);
            this.restartAnimation(scoreEl, 'bump');
        }

        // Highlight "Best" once this game beats the record it started with
        const beatingRecord = score.current > 0 && score.current >= score.best && score.best > this.bestAtGameStart;
        document.getElementById('bestItem').classList.toggle('is-record', beatingRecord);

        this.previousScore = score.current;
    }

    // Called when a new game starts so "new record" is measured against the old best
    resetSessionStats() {
        const score = this.game.game.get_score();
        this.bestAtGameStart = score.best;
        this.previousScore = score.current;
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
        overlay.classList.toggle('is-win', state === 'won');

        if (state === 'won') {
            title.textContent = this.t('winTitle');
            text.textContent = this.t('winText');
            primary.textContent = this.t('keepGoing');
            primary.onclick = () => this.game.continueGame();
            secondary.textContent = this.t('newGame');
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
        document.getElementById('undo').disabled = !this.game.game.can_undo();
    }

    // ===== Language =====

    async toggleLanguage() {
        const next = this.currentLanguage === 'zh' ? 'en' : 'zh';
        await this.game.game.set_language(next);
        this.currentLanguage = next;
        this.applyTranslations();
        this.updateMessage();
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
