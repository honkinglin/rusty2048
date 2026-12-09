// Draws the board with DOM tiles positioned by CSS transforms.
// Text is rendered by the browser at the screen's native resolution, so tiles stay
// sharp on any display or zoom level; motion comes from CSS transitions.

const SPARK_MIN_VALUE = 128;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

export class BoardRenderer {
    constructor() {
        this.board = document.getElementById('board');
        this.layer = document.getElementById('tiles');
        this.cleanupTimer = null;
    }

    getElement() {
        return this.board;
    }

    // Draw tiles in place without animation: [{ value, x, y }]
    render(tiles) {
        clearTimeout(this.cleanupTimer);
        const fragment = document.createDocumentFragment();
        for (const tile of tiles) {
            fragment.appendChild(this._createTile(tile.value, tile.x, tile.y));
        }
        this.layer.replaceChildren(fragment);
    }

    // Animate one move. animTiles come from AnimationManager.buildAnimationFromBoards:
    // tiles with previousPosition slide, tiles with mergedFrom pop, tiles with isNew appear.
    actuate(animTiles) {
        clearTimeout(this.cleanupTimer);
        const fragment = document.createDocumentFragment();
        const slides = [];
        const leftovers = [];

        for (const tile of animTiles) {
            if (tile.mergedFrom) {
                // Both sources slide into the target, then the merged tile pops on top of them
                for (const source of tile.mergedFrom) {
                    const el = this._createTile(source.value, source.previousPosition.x, source.previousPosition.y);
                    fragment.appendChild(el);
                    slides.push({ el, x: tile.x, y: tile.y });
                    leftovers.push(el);
                }
                const merged = this._createTile(tile.value, tile.x, tile.y, 'is-merged');
                if (tile.value >= SPARK_MIN_VALUE && !reducedMotion.matches) {
                    this._addSparks(merged, tile.value);
                }
                fragment.appendChild(merged);
            } else if (tile.previousPosition) {
                const { x: fromX, y: fromY } = tile.previousPosition;
                const el = this._createTile(tile.value, fromX, fromY);
                // Tiles that travelled squash against whatever stopped them
                const land = landingSide(fromX, fromY, tile.x, tile.y);
                if (land) {
                    el.classList.add('is-landing');
                    el.dataset.land = land;
                }
                fragment.appendChild(el);
                slides.push({ el, x: tile.x, y: tile.y });
            } else {
                fragment.appendChild(this._createTile(tile.value, tile.x, tile.y, tile.isNew ? 'is-new' : ''));
            }
        }

        this.layer.replaceChildren(fragment);

        // Commit the start positions, then move to the end positions so the transition runs
        void this.layer.offsetWidth;
        for (const { el, x, y } of slides) {
            el.style.setProperty('--x', x);
            el.style.setProperty('--y', y);
        }

        // Drop the merge sources once they are hidden under the merged tile
        this.cleanupTimer = setTimeout(() => {
            for (const el of leftovers) el.remove();
        }, 400);
    }

    // Point an arrow across the board in the suggested direction
    showHint(direction, label) {
        const arrow = document.getElementById('hintArrow');
        arrow.dataset.dir = direction;
        document.getElementById('hintText').textContent = label;
        arrow.hidden = false;
        arrow.classList.remove('show');
        void arrow.offsetWidth;
        arrow.classList.add('show');
    }

    clearHint() {
        document.getElementById('hintArrow').hidden = true;
    }

    setSmashing(on) {
        this.board.classList.toggle('is-smashing', on);
    }

    // Shatter the tile at (x, y): a short shake, then four shards fly apart
    smash(x, y) {
        const matches = [...this.layer.children].filter(el =>
            el.style.getPropertyValue('--x') == x && el.style.getPropertyValue('--y') == y);
        const tile = matches.at(-1);
        if (!tile) return;
        for (const el of matches.slice(0, -1)) el.remove();

        // Drop any move animation still attached so the smash wins
        tile.classList.remove('is-new', 'is-merged', 'is-landing');
        delete tile.dataset.land;
        tile.querySelectorAll('.spark').forEach(spark => spark.remove());

        const face = tile.querySelector('.tile-face');
        for (const piece of ['a', 'b', 'c', 'd']) {
            const shard = face.cloneNode(true);
            shard.classList.add('shard', `shard-${piece}`);
            tile.appendChild(shard);
        }
        tile.classList.add('is-smashed');
        setTimeout(() => tile.remove(), 700);
    }

    // A short jolt toward a direction nothing could move in
    nudge(direction) {
        const board = this.board;
        board.classList.remove('nudge-left', 'nudge-right', 'nudge-up', 'nudge-down');
        void board.offsetWidth;
        board.classList.add(`nudge-${direction}`);
        clearTimeout(this.nudgeTimer);
        this.nudgeTimer = setTimeout(() => board.classList.remove(`nudge-${direction}`), 260);
    }

    _createTile(value, x, y, extraClass = '') {
        const tile = document.createElement('div');
        tile.className = extraClass ? `tile ${extraClass}` : 'tile';
        tile.dataset.v = value > 2048 ? 'super' : String(value);
        tile.style.setProperty('--x', x);
        tile.style.setProperty('--y', y);

        const face = document.createElement('div');
        const digits = String(value).length;
        face.className = `tile-face d${Math.min(digits, 6)}`;
        face.textContent = value;
        tile.appendChild(face);
        return tile;
    }

    // A burst of sparks; bigger merges throw more and further.
    _addSparks(tile, value) {
        const power = Math.log2(value) - 6; // 128 -> 1, 2048 -> 5
        const count = Math.round(6 + power * 3);
        const reach = 0.55 + power * 0.12; // in tile widths
        const tileSize = this.layer.clientWidth / 4;

        for (let i = 0; i < count; i++) {
            const angle = (Math.PI * 2 * i) / count + Math.random() * 0.6;
            const distance = tileSize * reach * (0.6 + Math.random() * 0.6);
            const spark = document.createElement('span');
            spark.className = 'spark';
            spark.style.setProperty('--dx', `${Math.cos(angle) * distance}px`);
            spark.style.setProperty('--dy', `${Math.sin(angle) * distance}px`);
            spark.style.setProperty('--size', `${3 + Math.random() * (3 + power)}px`);
            spark.style.setProperty('--life', `${420 + Math.random() * 260}ms`);
            tile.appendChild(spark);
        }
    }
}

// The side a sliding tile hits when it stops, or null if it did not move
function landingSide(fromX, fromY, toX, toY) {
    if (toX < fromX) return 'left';
    if (toX > fromX) return 'right';
    if (toY < fromY) return 'up';
    if (toY > fromY) return 'down';
    return null;
}
