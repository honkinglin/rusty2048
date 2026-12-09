/* tslint:disable */
/* eslint-disable */
export function init_panic_hook(): void;
export class Rusty2048Web {
  free(): void;
  /**
   * Replace the current game with a fresh one.
   *
   * With a seed the tile sequence is fully determined by the seed and the
   * moves played (used for the daily challenge, where undo is off so every
   * player faces the same spawns). Without a seed it is a normal game.
   */
  start_game(seed?: number | null): void;
  /**
   * Remove the tile at board index (row * 4 + col): the hammer power-up
   */
  remove_tile(index: number): void;
  /**
   * Get current language
   */
  get_language(): string;
  /**
   * Set language
   */
  set_language(language_code: string): void;
  /**
   * Keep playing after reaching 2048
   */
  continue_game(): void;
  /**
   * Get translation for a key
   */
  get_translation(key: string): string;
  /**
   * Get supported languages
   */
  get_supported_languages(): any;
  constructor();
  /**
   * The move the expectimax AI recommends ("up", "down", "left" or "right"),
   * or None when no move is possible
   */
  hint(): string | undefined;
  undo(): void;
  /**
   * Whether there is a move to undo
   */
  can_undo(): boolean;
  new_game(): void;
  get_board(): Uint32Array;
  get_moves(): number;
  get_score(): any;
  get_state(): string;
  /**
   * Get current theme information
   */
  get_theme(): any;
  /**
   * Load game from saved state
   */
  load_game(board_data: Uint32Array, score_data: any, moves: number, state: string): void;
  make_move(direction: string): boolean;
  set_theme(theme_name: string): void;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly __wbg_rusty2048web_free: (a: number, b: number) => void;
  readonly init_panic_hook: () => void;
  readonly rusty2048web_can_undo: (a: number) => number;
  readonly rusty2048web_continue_game: (a: number) => void;
  readonly rusty2048web_get_board: (a: number) => [number, number];
  readonly rusty2048web_get_language: (a: number) => [number, number];
  readonly rusty2048web_get_moves: (a: number) => number;
  readonly rusty2048web_get_score: (a: number) => any;
  readonly rusty2048web_get_state: (a: number) => [number, number];
  readonly rusty2048web_get_supported_languages: (a: number) => any;
  readonly rusty2048web_get_theme: (a: number) => any;
  readonly rusty2048web_get_translation: (a: number, b: number, c: number) => [number, number];
  readonly rusty2048web_hint: (a: number) => [number, number];
  readonly rusty2048web_load_game: (a: number, b: number, c: number, d: any, e: number, f: number, g: number) => [number, number];
  readonly rusty2048web_make_move: (a: number, b: number, c: number) => [number, number, number];
  readonly rusty2048web_new: () => number;
  readonly rusty2048web_new_game: (a: number) => [number, number];
  readonly rusty2048web_remove_tile: (a: number, b: number) => [number, number];
  readonly rusty2048web_set_language: (a: number, b: number, c: number) => [number, number];
  readonly rusty2048web_set_theme: (a: number, b: number, c: number) => [number, number];
  readonly rusty2048web_start_game: (a: number, b: number) => [number, number];
  readonly rusty2048web_undo: (a: number) => [number, number];
  readonly __wbindgen_malloc: (a: number, b: number) => number;
  readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
  readonly __wbindgen_exn_store: (a: number) => void;
  readonly __externref_table_alloc: () => number;
  readonly __wbindgen_export_4: WebAssembly.Table;
  readonly __wbindgen_free: (a: number, b: number, c: number) => void;
  readonly __externref_table_dealloc: (a: number) => void;
  readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;
/**
* Instantiates the given `module`, which can either be bytes or
* a precompiled `WebAssembly.Module`.
*
* @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
*
* @returns {InitOutput}
*/
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
* If `module_or_path` is {RequestInfo} or {URL}, makes a request and
* for everything else, calls `WebAssembly.instantiate` directly.
*
* @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
*
* @returns {Promise<InitOutput>}
*/
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
