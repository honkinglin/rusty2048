const KEY_DIRECTIONS = {
    ArrowUp: 'up', w: 'up', W: 'up',
    ArrowDown: 'down', s: 'down', S: 'down',
    ArrowLeft: 'left', a: 'left', A: 'left',
    ArrowRight: 'right', d: 'right', D: 'right',
};

// Distance a finger or mouse must travel before it counts as a swipe
const SWIPE_THRESHOLD = 24;

export class EventManager {
    constructor(gameInstance, renderer) {
        this.game = gameInstance;
        this.renderer = renderer;
        this.swipe = null;
    }

    setupEventListeners() {
        this.setupKeyboardControls();
        this.setupSwipeControls();
        this.setupButtonControls();
    }

    tryMove(direction) {
        // Moving lowers a raised hammer
        this.game.cancelHammer();
        if (this.game.game.get_state() === 'playing') {
            this.game.handleMove(direction);
        }
    }

    setupKeyboardControls() {
        document.addEventListener('keydown', (e) => {
            if (e.altKey || e.ctrlKey || e.metaKey) return;
            if (document.getElementById('confirmDialog').open) return;

            if (e.key === 'Escape' && this.game.smashing) {
                this.game.cancelHammer();
                return;
            }

            if (e.key === 'h' || e.key === 'H') {
                this.game.handleHint();
                return;
            }

            const direction = KEY_DIRECTIONS[e.key];
            if (!direction) return;

            e.preventDefault();
            this.tryMove(direction);
        });
    }

    // One handler for mouse, pen and touch. The move fires as soon as the pointer
    // has travelled far enough, without waiting for release and with no time limit.
    setupSwipeControls() {
        const board = this.renderer.getElement();

        board.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 || e.target.closest('.overlay')) return;
            // With the hammer raised a tap picks the tile to smash instead of swiping
            if (this.game.smashing) {
                this.game.smashAt(this.cellIndexAt(e.clientX, e.clientY));
                return;
            }
            this.swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, done: false };
            // Keep receiving moves if the finger leaves the board mid-swipe
            try {
                board.setPointerCapture(e.pointerId);
            } catch {
                // Pointer already gone; the swipe simply ends early
            }
        });

        board.addEventListener('pointermove', (e) => {
            const swipe = this.swipe;
            if (!swipe || swipe.id !== e.pointerId || swipe.done) return;

            const dx = e.clientX - swipe.x;
            const dy = e.clientY - swipe.y;
            if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_THRESHOLD) return;

            swipe.done = true;
            if (Math.abs(dx) > Math.abs(dy)) {
                this.tryMove(dx > 0 ? 'right' : 'left');
            } else {
                this.tryMove(dy > 0 ? 'down' : 'up');
            }
        });

        const end = (e) => {
            if (this.swipe && this.swipe.id === e.pointerId) this.swipe = null;
        };
        board.addEventListener('pointerup', end);
        board.addEventListener('pointercancel', end);
    }

    // Board index (row * 4 + col) of the cell under a screen point
    cellIndexAt(clientX, clientY) {
        const rect = document.getElementById('tiles').getBoundingClientRect();
        const clamp = (v) => Math.min(3, Math.max(0, Math.floor(v)));
        const col = clamp(((clientX - rect.left) / rect.width) * 4);
        const row = clamp(((clientY - rect.top) / rect.height) * 4);
        return row * 4 + col;
    }

    setupButtonControls() {
        document.getElementById('newGame').addEventListener('click', () => this.requestNewGame());
        document.getElementById('undo').addEventListener('click', () => this.game.handleUndo());
        document.getElementById('hint').addEventListener('click', () => this.game.handleHint());
        document.getElementById('hammer').addEventListener('click', () => this.game.toggleHammer());
        document.getElementById('langToggle').addEventListener('click', () => this.game.toggleLanguage());
        document.getElementById('soundToggle').addEventListener('click', () => this.game.toggleSound());

        document.querySelectorAll('.mode-tab').forEach(tab => {
            tab.addEventListener('click', () => this.game.switchMode(tab.dataset.mode));
        });
        document.getElementById('dailyShare').addEventListener('click', () => this.game.shareDaily());

        document.querySelectorAll('.swatch').forEach(swatch => {
            swatch.addEventListener('click', () => this.game.applyTheme(swatch.dataset.theme));
        });

        const dialog = document.getElementById('confirmDialog');
        dialog.addEventListener('close', () => {
            if (dialog.returnValue === 'confirm') this.game.handleNewGame();
        });
        // Clicking the backdrop dismisses the dialog
        dialog.addEventListener('click', (e) => {
            if (e.target === dialog) dialog.close('cancel');
        });
    }

    // Ask before throwing away a game in progress; otherwise start right away
    requestNewGame() {
        const inProgress = this.game.game.get_state() === 'playing' && this.game.game.get_moves() > 0;
        if (!inProgress) {
            this.game.handleNewGame();
            return;
        }
        const dialog = document.getElementById('confirmDialog');
        const ui = this.game.uiManager;
        const isDaily = this.game.isDaily();
        dialog.querySelector('#confirmTitle').textContent = ui.t(isDaily ? 'confirmRestartTitle' : 'confirmTitle');
        dialog.querySelector('.dialog-text').textContent = ui.t(isDaily ? 'confirmRestartText' : 'confirmText');
        dialog.querySelector('[value="confirm"]').textContent = ui.t(isDaily ? 'confirmRestartOk' : 'confirmOk');
        dialog.returnValue = '';
        dialog.showModal();
        dialog.querySelector('[value="confirm"]').focus();
    }
}
