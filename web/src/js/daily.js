// Daily challenge: one seeded board per local calendar day.
//
// A run is stored as its move list. Restoring replays the moves from the seed,
// which reproduces the exact spawns (the RNG state itself is never saved).
// The board sequence depends on the RNG in the wasm build, so changing the
// `rand` version changes which board a given day produces.

const FIRST_DAY = '2026-12-05'; // Daily #1
const DAILY_KEY = 'rusty2048_daily';
const STREAK_KEY = 'rusty2048_daily_streak';

const MOVE_TO_CODE = { up: 'U', down: 'D', left: 'L', right: 'R' };
const CODE_TO_MOVE = { U: 'up', D: 'down', L: 'left', R: 'right' };

// ----- Dates -----

export function todayKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function dayIndex(key) {
    const [y, m, d] = key.split('-').map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function puzzleNumber(key) {
    return dayIndex(key) - dayIndex(FIRST_DAY) + 1;
}

function shiftDay(key, days) {
    const [y, m, d] = key.split('-').map(Number);
    return todayKey(new Date(y, m - 1, d + days));
}

// 32-bit FNV-1a of the date, so every player gets the same seed for the same day
export function seedFor(key) {
    let hash = 0x811c9dc5;
    for (const ch of `rusty2048:${key}`) {
        hash ^= ch.charCodeAt(0);
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
}

export function msUntilTomorrow(now = new Date()) {
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return midnight - now;
}

export function formatCountdown(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = String(Math.floor(total / 3600)).padStart(2, '0');
    const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
}

// ----- Moves -----

export const encodeMove = (direction) => MOVE_TO_CODE[direction];
export const decodeMoves = (codes) => [...codes].map(c => CODE_TO_MOVE[c]).filter(Boolean);

// ----- Storage -----

function read(key) {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch {
        return null;
    }
}

function write(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
        console.error('Could not save daily challenge data:', error);
    }
}

function freshRecord(date) {
    return {
        date,
        moves: '',        // current run, one letter per move
        continued: false, // player chose "keep going" after 2048 in this run
        attempts: 0,
        bestScore: 0,
        bestTile: 0,
        bestBoard: null,
    };
}

// The record for `date`; a record from another day is replaced by a fresh one
export function loadRecord(date) {
    const saved = read(DAILY_KEY);
    return saved && saved.date === date ? { ...freshRecord(date), ...saved } : freshRecord(date);
}

export function saveRecord(record) {
    write(DAILY_KEY, record);
}

// Streak counts consecutive days on which the player made at least one daily move
export function loadStreak(today = todayKey()) {
    const saved = read(STREAK_KEY) || { lastPlayed: null, streak: 0, best: 0 };
    const alive = saved.lastPlayed === today || saved.lastPlayed === shiftDay(today, -1);
    return { ...saved, current: alive ? saved.streak : 0, playedToday: saved.lastPlayed === today };
}

export function markPlayed(today = todayKey()) {
    const saved = read(STREAK_KEY) || { lastPlayed: null, streak: 0, best: 0 };
    if (saved.lastPlayed === today) return;
    const streak = saved.lastPlayed === shiftDay(today, -1) ? saved.streak + 1 : 1;
    write(STREAK_KEY, { lastPlayed: today, streak, best: Math.max(saved.best || 0, streak) });
}

// ----- Sharing -----

// Final board as heat squares, matching the forge colour ladder
function tileEmoji(value) {
    if (value === 0) return '⬛';
    if (value <= 16) return '🟫';
    if (value <= 128) return '🟥';
    if (value <= 512) return '🟧';
    if (value <= 1024) return '🟨';
    return '⬜';
}

export function buildShareText({ lang, number, score, tile, attempts, streak, board, url }) {
    const rows = [];
    for (let r = 0; r < 4; r++) {
        rows.push(board.slice(r * 4, r * 4 + 4).map(tileEmoji).join(''));
    }
    const formatted = score.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US');

    const lines = lang === 'zh'
        ? [
            `Rusty 2048 每日挑战 #${number}`,
            `${formatted} 分，最大方块 ${tile}${attempts > 1 ? `（${attempts} 次中最佳）` : ''}`,
            ...(streak > 1 ? [`🔥 连续 ${streak} 天`] : []),
        ]
        : [
            `Rusty 2048 Daily #${number}`,
            `${formatted} points, top tile ${tile}${attempts > 1 ? ` (best of ${attempts} tries)` : ''}`,
            ...(streak > 1 ? [`🔥 ${streak}-day streak`] : []),
        ];

    return [...lines, '', ...rows, '', url].join('\n');
}
