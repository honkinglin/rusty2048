import init, { Rusty2048Web, init_panic_hook } from '/public/pkg/rusty2048_web.js';
import { BoardRenderer } from './board-renderer.js';
import { AnimationManager } from './game-animation.js';
import { EventManager } from './game-event.js';
import { UIManager } from './game-ui.js';
import { GameStorage } from './game-storage.js';
import { SoundManager } from './sound.js';
import * as daily from './daily.js';

const MODES = ['classic', 'daily'];
// Free AI hints per free-play game (the hook for rewarded ads later)
const HINTS_PER_GAME = 3;

export class GameCore {
    constructor() {
        this.game = null;
        this.previousBoard = null;
        this.mode = 'classic';
        this.hintsLeft = HINTS_PER_GAME;
        // Daily challenge state: { date, number, seed, record }
        this.daily = null;

        this.renderer = new BoardRenderer();
        this.animationManager = new AnimationManager();
        this.uiManager = new UIManager(this);
        this.eventManager = new EventManager(this, this.renderer);
        this.storage = new GameStorage();
        this.sound = new SoundManager();
    }

    async init() {
        await init();
        init_panic_hook();

        this.game = new Rusty2048Web();
        const settings = this.storage.loadSettings();

        // A shared link (?mode=daily) wins over the last mode used
        const urlMode = new URLSearchParams(location.search).get('mode');
        this.mode = MODES.includes(urlMode) ? urlMode : (MODES.includes(settings?.mode) ? settings.mode : 'classic');
        this.loadMode();

        await this.restoreSettings(settings);

        this.eventManager.setupEventListeners();
        this.uiManager.updateMode();
        this.uiManager.resetSessionStats();
        this.uiManager.updateDisplay();
        this.uiManager.startDailyClock();

        // pagehide/visibilitychange fire reliably on mobile, unlike beforeunload
        const save = () => {
            this.saveGameState();
            this.saveSettings();
        };
        window.addEventListener('pagehide', save);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') save();
        });
    }

    isDaily() {
        return this.mode === 'daily';
    }

    // ===== Modes =====

    loadMode() {
        if (this.isDaily()) {
            this.loadDaily();
        } else {
            this.restoreClassic();
        }
    }

    switchMode(mode) {
        if (!MODES.includes(mode) || mode === this.mode) return;
        this.renderer.clearHint();

        this.saveGameState();
        this.mode = mode;
        this.loadMode();

        // Keep the address shareable: /?mode=daily opens the daily challenge
        const url = new URL(location.href);
        if (this.isDaily()) url.searchParams.set('mode', 'daily');
        else url.searchParams.delete('mode');
        history.replaceState(null, '', url);

        this.uiManager.updateMode();
        this.uiManager.resetSessionStats();
        this.uiManager.updateDisplay();
        this.saveSettings();
    }

    restoreClassic() {
        this.game.start_game(undefined);
        this.hintsLeft = HINTS_PER_GAME;
        const saved = this.storage.loadGameState();
        if (!saved) return;
        if (Number.isInteger(saved.hintsLeft)) this.hintsLeft = saved.hintsLeft;
        try {
            const board = Array.isArray(saved.board) ? saved.board : Array.from(saved.board);
            this.game.load_game(board, saved.score, saved.moves, saved.state);
        } catch (error) {
            console.error('Could not restore the saved game:', error);
            this.game.start_game(undefined);
        }
    }

    // Start today's board and replay the run in progress, if any
    loadDaily() {
        const date = daily.todayKey();
        const record = daily.loadRecord(date);
        this.daily = { date, number: daily.puzzleNumber(date), seed: daily.seedFor(date), record };

        this.game.start_game(this.daily.seed);
        for (const direction of daily.decodeMoves(record.moves)) {
            this.game.make_move(direction);
        }
        if (record.continued && this.game.get_state() === 'won') {
            this.game.continue_game();
        }
    }

    // Called by the UI clock at midnight: move to the new board unless a run is under way
    onNewDay() {
        if (!this.isDaily() || this.daily.date === daily.todayKey()) return;
        const runInProgress = this.daily.record.moves.length > 0 && this.game.get_state() !== 'game_over';
        if (runInProgress) return;
        this.loadDaily();
        this.uiManager.resetSessionStats();
        this.uiManager.updateDisplay();
    }

    // Best score shown in the scoreboard for the current mode
    getBestScore() {
        return this.isDaily() ? this.daily.record.bestScore : this.game.get_score().best;
    }

    // ===== Actions =====

    handleMove(direction) {
        const before = this.game.get_board();
        this.game.make_move(direction);
        const after = this.game.get_board();

        if (!this.uiManager.hasBoardChanged(before, after)) {
            // Nothing can move that way: bump the board against the wall
            // (throttled so a held-down key doesn't drum)
            const now = performance.now();
            if (now - (this.lastBlocked || 0) > 250) {
                this.lastBlocked = now;
                this.renderer.nudge(direction);
                this.sound.blocked();
            }
            return;
        }

        this.renderer.clearHint();
        if (this.isDaily()) this.recordDailyMove(direction, after);

        const animTiles = this.animationManager.buildAnimationFromBoards(before, after, direction);
        this.renderer.actuate(animTiles);
        this.playMoveSound(animTiles);
        this.previousBoard = after;

        this.uiManager.updateStats();
        this.uiManager.updateMessage();
        this.uiManager.updateUndoButton();
        this.uiManager.updateDailyPanel();
        this.saveGameState();
    }

    playMoveSound(animTiles) {
        let highestMerge = 0;
        for (const tile of animTiles) {
            if (tile.mergedFrom) highestMerge = Math.max(highestMerge, tile.value);
        }
        this.sound.move(highestMerge);

        const state = this.game.get_state();
        if (state === 'won') this.sound.win();
        else if (state === 'game_over') this.sound.gameOver();
    }

    recordDailyMove(direction, board) {
        const record = this.daily.record;
        if (record.moves.length === 0) {
            record.attempts += 1;
            daily.markPlayed(this.daily.date);
        }
        record.moves += daily.encodeMove(direction);

        const score = this.game.get_score().current;
        if (score > record.bestScore) {
            record.bestScore = score;
            record.bestTile = Math.max(...board);
            record.bestBoard = Array.from(board);
        }
        daily.saveRecord(record);
    }

    handleUndo() {
        if (!this.game.can_undo()) return;
        this.game.undo();
        this.renderer.clearHint();
        this.sound.undo();
        this.uiManager.updateGrid();
        this.uiManager.updateStats({ animate: false });
        this.uiManager.updateMessage();
        this.uiManager.updateUndoButton();
        this.saveGameState();
    }

    handleNewGame() {
        if (this.isDaily()) {
            // A restart on a new day moves to that day's board
            if (this.daily.date !== daily.todayKey()) {
                this.loadDaily();
            }
            this.daily.record.moves = '';
            this.daily.record.continued = false;
            daily.saveRecord(this.daily.record);
            this.game.start_game(this.daily.seed);
        } else {
            this.game.new_game();
            this.hintsLeft = HINTS_PER_GAME;
            this.storage.clearGameState();
        }
        this.renderer.clearHint();
        this.uiManager.resetSessionStats();
        this.uiManager.updateDisplay();
    }

    // Ask the AI for the best move and point at it. Free play only: the daily
    // board is the same for everyone, so it stays a fair contest.
    handleHint() {
        if (this.isDaily() || this.hintsLeft <= 0) return;
        if (this.game.get_state() === 'game_over') return;

        const direction = this.game.hint();
        if (!direction) return;

        this.hintsLeft -= 1;
        const ui = this.uiManager;
        this.renderer.showHint(direction, ui.t('hintSays', { dir: ui.t(`dir_${direction}`) }));
        this.sound.hint();
        ui.updateHintButton();
        this.saveGameState();
    }

    // Keep playing after reaching 2048
    continueGame() {
        this.game.continue_game();
        if (this.isDaily()) {
            this.daily.record.continued = true;
            daily.saveRecord(this.daily.record);
        }
        this.uiManager.updateMessage();
        this.saveGameState();
    }

    // Share today's best run: native share sheet on phones, clipboard elsewhere
    async shareDaily() {
        const { record, number, date } = this.daily;
        const board = record.bestBoard || Array.from(this.game.get_board());
        const text = daily.buildShareText({
            lang: this.uiManager.getCurrentLanguage(),
            number,
            score: record.bestScore || this.game.get_score().current,
            tile: record.bestTile || Math.max(...board),
            attempts: Math.max(1, record.attempts),
            streak: daily.loadStreak(date).current,
            board,
            url: `${location.origin}/?mode=daily`,
        });

        if (navigator.share && matchMedia('(pointer: coarse)').matches) {
            try {
                await navigator.share({ text });
                return;
            } catch (error) {
                if (error.name === 'AbortError') return;
            }
        }
        const copied = await copyText(text);
        this.uiManager.showToast(this.uiManager.t(copied ? 'copied' : 'copyFailed'));
    }

    // ===== Persistence =====

    // Free play is saved as a snapshot; the daily run is saved move by move
    saveGameState() {
        if (this.isDaily()) return;
        this.storage.saveGameState({
            board: Array.from(this.game.get_board()),
            score: this.game.get_score(),
            moves: this.game.get_moves(),
            state: this.game.get_state(),
            hintsLeft: this.hintsLeft,
        });
    }

    async restoreSettings(settings) {
        // First visit: follow the browser language
        const language = settings?.language
            || (navigator.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en');

        await this.game.set_language(language);
        this.uiManager.setCurrentLanguage(language);
        this.uiManager.applyTranslations();

        await this.uiManager.applyTheme(settings?.theme || 'Classic');

        this.setSound(settings?.sound ?? true);
    }

    setSound(enabled) {
        this.sound.setEnabled(enabled);
        this.uiManager.updateSoundToggle(enabled);
    }

    toggleSound() {
        this.setSound(!this.sound.enabled);
        this.saveSettings();
    }

    saveSettings() {
        this.storage.saveSettings({
            language: this.uiManager.getCurrentLanguage(),
            theme: this.uiManager.getCurrentTheme(),
            mode: this.mode,
            sound: this.sound.enabled,
        });
    }

    applyTheme(themeName) {
        return this.uiManager.applyTheme(themeName);
    }

    toggleLanguage() {
        return this.uiManager.toggleLanguage();
    }
}

// Clipboard API first; fall back to a hidden textarea for browsers and in-app
// webviews that block it
async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none;';
        document.body.appendChild(area);
        area.select();
        let ok = false;
        try {
            ok = document.execCommand('copy');
        } catch {
            ok = false;
        }
        area.remove();
        return ok;
    }
}
