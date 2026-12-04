import init, { Rusty2048Web, init_panic_hook } from '/public/pkg/rusty2048_web.js';
import { BoardRenderer } from './board-renderer.js';
import { AnimationManager } from './game-animation.js';
import { EventManager } from './game-event.js';
import { UIManager } from './game-ui.js';
import { GameStorage } from './game-storage.js';

export class GameCore {
    constructor() {
        this.game = null;
        this.previousBoard = null;

        this.renderer = new BoardRenderer();
        this.animationManager = new AnimationManager();
        this.uiManager = new UIManager(this);
        this.eventManager = new EventManager(this, this.renderer);
        this.storage = new GameStorage();
    }

    async init() {
        await init();
        init_panic_hook();

        this.game = new Rusty2048Web();

        this.restoreGame();
        await this.restoreSettings();

        this.eventManager.setupEventListeners();
        this.uiManager.resetSessionStats();
        this.uiManager.updateDisplay();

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

    restoreGame() {
        const saved = this.storage.loadGameState();
        if (saved) {
            try {
                const board = Array.isArray(saved.board) ? saved.board : Array.from(saved.board);
                this.game.load_game(board, saved.score, saved.moves, saved.state);
                return;
            } catch (error) {
                console.error('Could not restore the saved game:', error);
            }
        }
        this.game.new_game();
    }

    async restoreSettings() {
        const settings = this.storage.loadSettings();
        // First visit: follow the browser language
        const language = settings?.language
            || (navigator.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en');

        await this.game.set_language(language);
        this.uiManager.setCurrentLanguage(language);
        this.uiManager.applyTranslations();

        await this.uiManager.applyTheme(settings?.theme || 'Classic');
    }

    handleMove(direction) {
        const before = this.game.get_board();
        this.game.make_move(direction);
        const after = this.game.get_board();

        if (!this.uiManager.hasBoardChanged(before, after)) return;

        const animTiles = this.animationManager.buildAnimationFromBoards(before, after, direction);
        this.renderer.actuate(animTiles);
        this.previousBoard = after;

        this.uiManager.updateStats();
        this.uiManager.updateMessage();
        this.uiManager.updateUndoButton();
        this.saveGameState();
    }

    handleUndo() {
        if (!this.game.can_undo()) return;
        this.game.undo();
        this.uiManager.updateGrid();
        this.uiManager.updateStats({ animate: false });
        this.uiManager.updateMessage();
        this.uiManager.updateUndoButton();
        this.saveGameState();
    }

    handleNewGame() {
        this.game.new_game();
        this.uiManager.resetSessionStats();
        this.uiManager.updateDisplay();
        this.storage.clearGameState();
        this.renderer.getElement().focus({ preventScroll: true });
    }

    // Keep playing after reaching 2048
    continueGame() {
        this.game.continue_game();
        this.uiManager.updateMessage();
        this.saveGameState();
        this.renderer.getElement().focus({ preventScroll: true });
    }

    saveGameState() {
        this.storage.saveGameState({
            board: Array.from(this.game.get_board()),
            score: this.game.get_score(),
            moves: this.game.get_moves(),
            state: this.game.get_state(),
        });
    }

    saveSettings() {
        this.storage.saveSettings({
            language: this.uiManager.getCurrentLanguage(),
            theme: this.uiManager.getCurrentTheme(),
        });
    }

    applyTheme(themeName) {
        return this.uiManager.applyTheme(themeName);
    }

    toggleLanguage() {
        return this.uiManager.toggleLanguage();
    }
}
