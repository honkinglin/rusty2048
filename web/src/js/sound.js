// Sound effects synthesised with Web Audio (no audio files to download) plus
// short vibrations on phones that support them. Everything is forge-themed:
// a soft scrape for a slide, a struck-metal clink for a merge that rises in
// pitch as the tiles get bigger.

// Pentatonic steps, so consecutive merges always sound good together
const SCALE = [0, 2, 4, 7, 9];
const BASE_FREQ = 330; // the 4 tile; the 2048 tile lands two octaves up
// Slides take this long (matches --slide in base.css); merges ring when they land
const SLIDE_SECONDS = 0.12;

export class SoundManager {
    constructor() {
        this.enabled = true;
        this.ctx = null;
        this.master = null;
        this.noise = null;

        // Browsers only allow audio after a real user gesture. pointermove (where a
        // swipe fires) does not count, so unlock on the gestures that do.
        const unlock = () => this._unlock();
        for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown']) {
            document.addEventListener(type, unlock, { capture: true, passive: true });
        }
    }

    setEnabled(enabled) {
        this.enabled = enabled;
        if (enabled) this._unlock();
    }

    // ===== Game events =====

    // highestMerge: value of the biggest tile made by this move, or 0
    move(highestMerge) {
        if (!this.enabled) return;
        if (this._ready()) this._slide();

        if (highestMerge > 0) {
            if (this._ready()) this._clink(highestMerge, SLIDE_SECONDS);
            vibrate(highestMerge >= 512 ? 22 : 10);
        }
    }

    win() {
        if (!this.enabled) return;
        if (this._ready()) {
            // A rising major arpeggio, timed after the 2048 tile pops
            [0, 4, 7, 12, 16].forEach((semi, i) => {
                this._bell(BASE_FREQ * 2 * 2 ** (semi / 12), SLIDE_SECONDS + 0.25 + i * 0.09, 0.9, 0.16);
            });
        }
        vibrate([30, 50, 30, 50, 80]);
    }

    gameOver() {
        if (!this.enabled) return;
        if (this._ready()) {
            // Two falling low notes: the forge cools down
            this._bell(BASE_FREQ * 0.75, SLIDE_SECONDS + 0.2, 0.7, 0.14);
            this._bell(BASE_FREQ * 0.5, SLIDE_SECONDS + 0.45, 1.1, 0.14);
        }
        vibrate(90);
    }

    // A dull wooden knock: that way is blocked
    blocked() {
        if (!this.enabled) return;
        if (this._ready()) {
            const t = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(150, t);
            osc.frequency.exponentialRampToValueAtTime(70, t + 0.09);

            const gain = this.ctx.createGain();
            gain.gain.setValueAtTime(0.0001, t);
            gain.gain.exponentialRampToValueAtTime(0.28, t + 0.005);
            gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);

            osc.connect(gain).connect(this.master);
            osc.start(t);
            osc.stop(t + 0.14);
        }
        vibrate([8, 30, 8]);
    }

    // Two bright notes when this game passes the previous best score
    newBest() {
        if (!this.enabled) return;
        if (this._ready()) {
            const delay = SLIDE_SECONDS + 0.18;
            this._bell(BASE_FREQ * 3, delay, 0.5, 0.09);
            this._bell(BASE_FREQ * 4, delay + 0.08, 0.7, 0.09);
        }
        vibrate(15);
    }

    // A soft rising pair: "here's an idea"
    hint() {
        if (!this.enabled || !this._ready()) return;
        this._bell(BASE_FREQ * 1.5, 0, 0.45, 0.08);
        this._bell(BASE_FREQ * 2, 0.07, 0.6, 0.08);
    }

    // Hammer blow: a heavy thud, a crunch of breaking metal, a last ring
    smash(value) {
        if (!this.enabled) return;
        if (this._ready()) {
            const t = this.ctx.currentTime;

            const osc = this.ctx.createOscillator();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(130, t);
            osc.frequency.exponentialRampToValueAtTime(45, t + 0.18);
            const thud = this.ctx.createGain();
            thud.gain.setValueAtTime(0.0001, t);
            thud.gain.exponentialRampToValueAtTime(0.45, t + 0.005);
            thud.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
            osc.connect(thud).connect(this.master);
            osc.start(t);
            osc.stop(t + 0.24);

            const noise = this.ctx.createBufferSource();
            noise.buffer = this.noise;
            const filter = this.ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(4200, t + 0.06);
            filter.frequency.exponentialRampToValueAtTime(500, t + 0.3);
            const crunch = this.ctx.createGain();
            crunch.gain.setValueAtTime(0.0001, t + 0.06);
            crunch.gain.exponentialRampToValueAtTime(0.3, t + 0.07);
            crunch.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
            noise.connect(filter).connect(crunch).connect(this.master);
            noise.start(t + 0.06);
            noise.stop(t + 0.32);

            const rank = Math.max(0, Math.log2(value || 2) - 1);
            this._bell(BASE_FREQ * 2 ** (rank / 12), 0.07, 0.35, 0.06);
        }
        vibrate([25, 25, 45]);
    }

    undo() {
        if (!this.enabled || !this._ready()) return;
        this._slide(0.6);
    }

    // ===== Synthesis =====

    _unlock() {
        if (!this.enabled) return;
        if (!this.ctx) {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            this.ctx = new Ctx();
            this.master = this.ctx.createGain();
            this.master.gain.value = 0.5;
            this.master.connect(this.ctx.destination);
            this.noise = this._makeNoise();
        }
        if (this.ctx.state === 'suspended') this.ctx.resume();
    }

    _ready() {
        return this.ctx && this.ctx.state === 'running';
    }

    _makeNoise() {
        const length = Math.floor(this.ctx.sampleRate * 0.3);
        const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
        return buffer;
    }

    // Short filtered-noise scrape: tiles sliding across the tray
    _slide(volume = 1) {
        const t = this.ctx.currentTime;
        const source = this.ctx.createBufferSource();
        source.buffer = this.noise;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 0.9;
        filter.frequency.setValueAtTime(900, t);
        filter.frequency.exponentialRampToValueAtTime(2200, t + SLIDE_SECONDS);

        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.16 * volume, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + SLIDE_SECONDS + 0.04);

        source.connect(filter).connect(gain).connect(this.master);
        source.start(t);
        source.stop(t + SLIDE_SECONDS + 0.06);
    }

    // Struck metal: pitch climbs one pentatonic step per doubling
    _clink(value, delay) {
        const rank = Math.max(0, Math.log2(value) - 2); // 4 -> 0, 8 -> 1, ...
        const octave = Math.floor(rank / SCALE.length);
        const semi = SCALE[rank % SCALE.length] + octave * 12;
        const freq = BASE_FREQ * 2 ** (semi / 12);
        const big = value >= 512;

        this._bell(freq, delay, big ? 0.7 : 0.32, big ? 0.2 : 0.15);
        // A short noise tick gives the hit its attack
        this._tick(delay);
        if (big) {
            // Bigger merges ring with an extra fifth above
            this._bell(freq * 1.5, delay + 0.05, 0.6, 0.08);
        }
    }

    // A bell-like tone: a sine fundamental plus inharmonic partials that fade faster
    _bell(freq, delay, decay, volume) {
        const t = this.ctx.currentTime + delay;
        const partials = [
            [1, 1, decay],
            [2.76, 0.32, decay * 0.45],
            [5.4, 0.12, decay * 0.25],
        ];
        for (const [ratio, level, length] of partials) {
            const osc = this.ctx.createOscillator();
            osc.type = 'sine';
            osc.frequency.value = freq * ratio;

            const gain = this.ctx.createGain();
            gain.gain.setValueAtTime(0.0001, t);
            gain.gain.exponentialRampToValueAtTime(volume * level, t + 0.006);
            gain.gain.exponentialRampToValueAtTime(0.0001, t + length);

            osc.connect(gain).connect(this.master);
            osc.start(t);
            osc.stop(t + length + 0.02);
        }
    }

    _tick(delay) {
        const t = this.ctx.currentTime + delay;
        const source = this.ctx.createBufferSource();
        source.buffer = this.noise;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.value = 3000;

        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.12, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);

        source.connect(filter).connect(gain).connect(this.master);
        source.start(t);
        source.stop(t + 0.04);
    }
}

// Android browsers support this; iOS Safari has no vibration API. Only touch
// devices have a motor worth using, and Chrome logs an error for calls made
// before the first tap, so wait for one.
const hasTouch = window.matchMedia('(pointer: coarse)');

function vibrate(pattern) {
    if (!navigator.vibrate || !hasTouch.matches) return;
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    try {
        navigator.vibrate?.(pattern);
    } catch {
        // Some webviews throw instead of ignoring
    }
}
