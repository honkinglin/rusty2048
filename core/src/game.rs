use crate::error::{GameError, GameResult};
use crate::{board::Tile, Board, GameConfig, GameRng, GameStats, Score};
use serde::{Deserialize, Serialize};

/// Game direction for moves
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Direction {
    Up,
    Down,
    Left,
    Right,
}

/// Game state
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum GameState {
    Playing,
    Won,
    GameOver,
}

/// Main game controller
#[derive(Debug, Clone)]
pub struct Game {
    /// Game board
    board: Board,
    /// Score tracker
    score: Score,
    /// Random number generator
    rng: GameRng,
    /// Game configuration
    config: GameConfig,
    /// Current game state
    state: GameState,
    /// Number of moves made
    moves: u32,
    /// Game start time (Unix timestamp)
    start_time: u64,
    /// Previous board state for undo
    previous_board: Option<Board>,
    /// Previous score for undo
    previous_score: Option<Score>,
    /// Move count and state to restore on undo (a removed tile does not count as a move)
    previous_moves: u32,
    previous_state: GameState,
}

impl Game {
    /// Create a new game with configuration
    pub fn new(config: GameConfig) -> GameResult<Self> {
        let board = Board::new(config.board_size)?;
        let rng = GameRng::new(config.seed);
        let start_time = Self::get_current_time();

        let mut game = Self {
            board,
            score: Score::new(),
            rng,
            config,
            state: GameState::Playing,
            moves: 0,
            start_time,
            previous_board: None,
            previous_score: None,
            previous_moves: 0,
            previous_state: GameState::Playing,
        };

        // Add initial tiles
        game.add_random_tile()?;
        game.add_random_tile()?;

        Ok(game)
    }

    /// Get current board
    pub fn board(&self) -> &Board {
        &self.board
    }

    /// Get mutable reference to current board
    pub fn board_mut(&mut self) -> &mut Board {
        &mut self.board
    }

    /// Get current score
    pub fn score(&self) -> &Score {
        &self.score
    }

    /// Get game state
    pub fn state(&self) -> GameState {
        self.state.clone()
    }

    /// Get number of moves
    pub fn moves(&self) -> u32 {
        self.moves
    }

    /// Get game configuration
    pub fn config(&self) -> &GameConfig {
        &self.config
    }

    /// Check whether an undo action is currently available.
    pub fn can_undo(&self) -> bool {
        self.config.allow_undo && self.previous_board.is_some() && self.previous_score.is_some()
    }

    /// Get game statistics
    pub fn stats(&self) -> GameStats {
        let current_time = Self::get_current_time();

        GameStats {
            score: self.score.current(),
            best_score: self.score.best(),
            moves: self.moves,
            duration: current_time - self.start_time,
            // Reaching the target counts as a win even if the player kept going afterwards.
            won: self.has_reached_target(),
            game_over: self.state == GameState::GameOver,
        }
    }

    /// Whether the board already holds a tile at or above the target value.
    pub fn has_reached_target(&self) -> bool {
        self.board.max_tile() >= self.config.target_score
    }

    /// Make a move in the specified direction.
    ///
    /// Moving while in the `Won` state continues the game ("keep going"):
    /// the state returns to `Playing` and the win is not announced again.
    pub fn make_move(&mut self, direction: Direction) -> GameResult<bool> {
        if self.state == GameState::GameOver {
            return Err(GameError::GameOver);
        }

        let reached_target_before = self.has_reached_target();

        // Snapshot for undo, committed only if the move changes the board, so a
        // move into a wall does not overwrite the real previous position.
        let snapshot = self
            .config
            .allow_undo
            .then(|| (self.board.clone_board(), self.score.clone()));

        let moved = self.perform_move(direction)?;

        if moved {
            if let Some((board, score)) = snapshot {
                self.previous_board = Some(board);
                self.previous_score = Some(score);
                self.previous_moves = self.moves;
                // Moving out of Won is "keep going"; undo lands back in play
                self.previous_state = GameState::Playing;
            }

            self.moves += 1;
            self.state = GameState::Playing;

            // Add a new random tile
            self.add_random_tile()?;

            // Check game state
            self.update_game_state(reached_target_before)?;
        }

        Ok(moved)
    }

    /// Continue playing after reaching the target tile.
    pub fn continue_game(&mut self) {
        if self.state == GameState::Won {
            self.state = GameState::Playing;
        }
    }

    /// Apply a move without spawning a tile, counting it or touching undo
    /// history. Used by the AI to search positions.
    pub(crate) fn simulate_move(&mut self, direction: Direction) -> GameResult<bool> {
        self.perform_move(direction)
    }

    /// Undo the last move
    pub fn undo(&mut self) -> GameResult<()> {
        if !self.config.allow_undo {
            return Err(GameError::NoUndoAvailable);
        }

        if let (Some(prev_board), Some(prev_score)) =
            (self.previous_board.take(), self.previous_score.take())
        {
            self.board = prev_board;
            self.score = prev_score;
            self.moves = self.previous_moves;
            self.state = self.previous_state.clone();
        } else {
            return Err(GameError::NoUndoAvailable);
        }

        Ok(())
    }

    /// Remove the tile at (row, col): the "hammer" power-up.
    ///
    /// It works on a finished board too, which turns a lost game back into a
    /// playable one (an empty cell always leaves a legal move). Undo puts the
    /// tile back. The last tile on the board cannot be removed.
    pub fn remove_tile(&mut self, row: usize, col: usize) -> GameResult<()> {
        if self.board.get_tile(row, col)?.is_empty() {
            return Err(GameError::InvalidOperation("no tile to remove".into()));
        }
        let size = self.board.size();
        if size * size - self.board.empty_positions().len() <= 1 {
            return Err(GameError::InvalidOperation(
                "cannot remove the last tile".into(),
            ));
        }

        if self.config.allow_undo {
            self.previous_board = Some(self.board.clone_board());
            self.previous_score = Some(self.score.clone());
            self.previous_moves = self.moves;
            self.previous_state = self.state.clone();
        }

        self.board.set_tile(row, col, Tile::empty())?;
        if self.state == GameState::GameOver {
            self.state = GameState::Playing;
        }
        Ok(())
    }

    /// Start a new game
    pub fn new_game(&mut self) -> GameResult<()> {
        self.board = Board::new(self.config.board_size)?;
        self.score.reset_current();
        self.state = GameState::Playing;
        self.moves = 0;
        self.start_time = Self::get_current_time();
        self.previous_board = None;
        self.previous_score = None;

        // Add initial tiles
        self.add_random_tile()?;
        self.add_random_tile()?;

        Ok(())
    }

    /// Load game from saved state
    pub fn load_from_state(
        &mut self,
        board_data: Vec<u32>,
        score: Score,
        moves: u32,
        state: GameState,
    ) -> GameResult<()> {
        // Validate board data
        let expected_size = self.config.board_size * self.config.board_size;
        if board_data.len() != expected_size {
            return Err(GameError::InvalidBoardSize {
                size: board_data.len(),
            });
        }

        // Create board from data
        let mut tiles = Vec::new();
        for row in 0..self.config.board_size {
            let mut row_tiles = Vec::new();
            for col in 0..self.config.board_size {
                let index = row * self.config.board_size + col;
                row_tiles.push(Tile::new(board_data[index]));
            }
            tiles.push(row_tiles);
        }

        // Update game state using the public method
        self.board = Board::from_tiles(tiles)?;
        self.score = score;
        self.moves = moves;
        self.state = state;
        self.previous_board = None;
        self.previous_score = None;

        Ok(())
    }

    /// Add a random tile to the board
    fn add_random_tile(&mut self) -> GameResult<()> {
        let empty_positions = self.board.empty_positions();
        if empty_positions.is_empty() {
            return Ok(());
        }

        let random_index = self.rng.gen_range(empty_positions.len());
        let (row, col) = empty_positions[random_index];
        let value = self.rng.gen_tile_value();

        self.board.set_tile(row, col, Tile::new(value))?;
        Ok(())
    }

    /// Perform a move in the specified direction
    fn perform_move(&mut self, direction: Direction) -> GameResult<bool> {
        let mut moved = false;
        let size = self.board.size();

        match direction {
            Direction::Left => {
                for row in 0..size {
                    moved |= self.merge_row_left(row)?;
                }
            }
            Direction::Right => {
                for row in 0..size {
                    moved |= self.merge_row_right(row)?;
                }
            }
            Direction::Up => {
                for col in 0..size {
                    moved |= self.merge_col_up(col)?;
                }
            }
            Direction::Down => {
                for col in 0..size {
                    moved |= self.merge_col_down(col)?;
                }
            }
        }

        Ok(moved)
    }

    /// Merge tiles in a row from left to right
    fn merge_row_left(&mut self, row: usize) -> GameResult<bool> {
        let mut moved = false;
        let size = self.board.size();
        let mut merged = vec![false; size];

        // Move tiles to the left
        for col in 1..size {
            if !self.board.get_tile(row, col)?.is_empty() {
                let mut target_col = col;
                while target_col > 0 && self.board.get_tile(row, target_col - 1)?.is_empty() {
                    let tile = self.board.get_tile(row, target_col)?;
                    self.board.set_tile(row, target_col, Tile::empty())?;
                    self.board.set_tile(row, target_col - 1, tile)?;
                    target_col -= 1;
                    moved = true;
                }
            }
        }

        // Merge adjacent tiles
        for col in 0..size - 1 {
            if merged[col] {
                continue;
            }

            let current = self.board.get_tile(row, col)?;
            let next = self.board.get_tile(row, col + 1)?;

            if current.can_merge_with(&next) {
                let mut merged_tile = current;
                let merge_score = merged_tile.merge_with(&next);
                self.board.set_tile(row, col, merged_tile)?;
                self.board.set_tile(row, col + 1, Tile::empty())?;
                self.score.add_merge_points(merge_score);
                merged[col + 1] = true;
                moved = true;
            }
        }

        // Move tiles again after merging
        for col in 1..size {
            if !self.board.get_tile(row, col)?.is_empty() {
                let mut target_col = col;
                while target_col > 0 && self.board.get_tile(row, target_col - 1)?.is_empty() {
                    let tile = self.board.get_tile(row, target_col)?;
                    self.board.set_tile(row, target_col, Tile::empty())?;
                    self.board.set_tile(row, target_col - 1, tile)?;
                    target_col -= 1;
                    moved = true;
                }
            }
        }

        Ok(moved)
    }

    /// Merge tiles in a row from right to left
    fn merge_row_right(&mut self, row: usize) -> GameResult<bool> {
        let mut moved = false;
        let size = self.board.size();
        let mut merged = vec![false; size];

        // Move tiles to the right
        for col in (0..size - 1).rev() {
            if !self.board.get_tile(row, col)?.is_empty() {
                let mut target_col = col;
                while target_col < size - 1 && self.board.get_tile(row, target_col + 1)?.is_empty()
                {
                    let tile = self.board.get_tile(row, target_col)?;
                    self.board.set_tile(row, target_col, Tile::empty())?;
                    self.board.set_tile(row, target_col + 1, tile)?;
                    target_col += 1;
                    moved = true;
                }
            }
        }

        // Merge adjacent tiles
        for col in (1..size).rev() {
            if merged[col] {
                continue;
            }

            let current = self.board.get_tile(row, col)?;
            let prev = self.board.get_tile(row, col - 1)?;

            if current.can_merge_with(&prev) {
                let mut merged_tile = current;
                let merge_score = merged_tile.merge_with(&prev);
                self.board.set_tile(row, col, merged_tile)?;
                self.board.set_tile(row, col - 1, Tile::empty())?;
                self.score.add_merge_points(merge_score);
                merged[col - 1] = true;
                moved = true;
            }
        }

        // Move tiles again after merging
        for col in (0..size - 1).rev() {
            if !self.board.get_tile(row, col)?.is_empty() {
                let mut target_col = col;
                while target_col < size - 1 && self.board.get_tile(row, target_col + 1)?.is_empty()
                {
                    let tile = self.board.get_tile(row, target_col)?;
                    self.board.set_tile(row, target_col, Tile::empty())?;
                    self.board.set_tile(row, target_col + 1, tile)?;
                    target_col += 1;
                    moved = true;
                }
            }
        }

        Ok(moved)
    }

    /// Merge tiles in a column from top to bottom
    fn merge_col_up(&mut self, col: usize) -> GameResult<bool> {
        let mut moved = false;
        let size = self.board.size();
        let mut merged = vec![false; size];

        // Move tiles up
        for row in 1..size {
            if !self.board.get_tile(row, col)?.is_empty() {
                let mut target_row = row;
                while target_row > 0 && self.board.get_tile(target_row - 1, col)?.is_empty() {
                    let tile = self.board.get_tile(target_row, col)?;
                    self.board.set_tile(target_row, col, Tile::empty())?;
                    self.board.set_tile(target_row - 1, col, tile)?;
                    target_row -= 1;
                    moved = true;
                }
            }
        }

        // Merge adjacent tiles
        for row in 0..size - 1 {
            if merged[row] {
                continue;
            }

            let current = self.board.get_tile(row, col)?;
            let next = self.board.get_tile(row + 1, col)?;

            if current.can_merge_with(&next) {
                let mut merged_tile = current;
                let merge_score = merged_tile.merge_with(&next);
                self.board.set_tile(row, col, merged_tile)?;
                self.board.set_tile(row + 1, col, Tile::empty())?;
                self.score.add_merge_points(merge_score);
                merged[row + 1] = true;
                moved = true;
            }
        }

        // Move tiles again after merging
        for row in 1..size {
            if !self.board.get_tile(row, col)?.is_empty() {
                let mut target_row = row;
                while target_row > 0 && self.board.get_tile(target_row - 1, col)?.is_empty() {
                    let tile = self.board.get_tile(target_row, col)?;
                    self.board.set_tile(target_row, col, Tile::empty())?;
                    self.board.set_tile(target_row - 1, col, tile)?;
                    target_row -= 1;
                    moved = true;
                }
            }
        }

        Ok(moved)
    }

    /// Merge tiles in a column from bottom to top
    fn merge_col_down(&mut self, col: usize) -> GameResult<bool> {
        let mut moved = false;
        let size = self.board.size();
        let mut merged = vec![false; size];

        // Move tiles down
        for row in (0..size - 1).rev() {
            if !self.board.get_tile(row, col)?.is_empty() {
                let mut target_row = row;
                while target_row < size - 1 && self.board.get_tile(target_row + 1, col)?.is_empty()
                {
                    let tile = self.board.get_tile(target_row, col)?;
                    self.board.set_tile(target_row, col, Tile::empty())?;
                    self.board.set_tile(target_row + 1, col, tile)?;
                    target_row += 1;
                    moved = true;
                }
            }
        }

        // Merge adjacent tiles
        for row in (1..size).rev() {
            if merged[row] {
                continue;
            }

            let current = self.board.get_tile(row, col)?;
            let prev = self.board.get_tile(row - 1, col)?;

            if current.can_merge_with(&prev) {
                let mut merged_tile = current;
                let merge_score = merged_tile.merge_with(&prev);
                self.board.set_tile(row, col, merged_tile)?;
                self.board.set_tile(row - 1, col, Tile::empty())?;
                self.score.add_merge_points(merge_score);
                merged[row - 1] = true;
                moved = true;
            }
        }

        // Move tiles again after merging
        for row in (0..size - 1).rev() {
            if !self.board.get_tile(row, col)?.is_empty() {
                let mut target_row = row;
                while target_row < size - 1 && self.board.get_tile(target_row + 1, col)?.is_empty()
                {
                    let tile = self.board.get_tile(target_row, col)?;
                    self.board.set_tile(target_row, col, Tile::empty())?;
                    self.board.set_tile(target_row + 1, col, tile)?;
                    target_row += 1;
                    moved = true;
                }
            }
        }

        Ok(moved)
    }

    /// Update game state based on current board
    fn update_game_state(&mut self, reached_target_before: bool) -> GameResult<()> {
        // Announce the win only on the move that first reaches the target
        if !reached_target_before && self.has_reached_target() {
            self.state = GameState::Won;
        }

        // Check if game over
        if !self.board.has_valid_moves() {
            self.state = GameState::GameOver;
        }

        Ok(())
    }

    /// Get current time in seconds since Unix epoch
    /// Uses different implementations for different targets
    pub fn get_current_time() -> u64 {
        crate::get_current_time()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_game_creation() {
        let config = GameConfig::default();
        let game = Game::new(config).unwrap();

        assert_eq!(game.state(), GameState::Playing);
        assert_eq!(game.moves(), 0);
        assert_eq!(game.board().size(), 4);
    }

    #[test]
    fn test_basic_move() {
        let config = GameConfig::default();
        let mut game = Game::new(config).unwrap();

        // Try to move left
        let _moved = game.make_move(Direction::Left).unwrap();
        // Should move if there are tiles that can be moved
    }

    #[test]
    fn test_undo() {
        let config = GameConfig {
            allow_undo: true,
            ..Default::default()
        };

        let mut game = Game::new(config).unwrap();
        let initial_score = game.score().current();

        // Make a move; a random board may not slide in every direction
        let moved = [
            Direction::Left,
            Direction::Right,
            Direction::Up,
            Direction::Down,
        ]
        .into_iter()
        .any(|dir| game.make_move(dir).unwrap());
        assert!(moved, "a fresh board always has a legal move");

        // Undo the move
        game.undo().unwrap();

        assert_eq!(game.score().current(), initial_score);
    }

    fn game_with_board(board: Vec<u32>) -> Game {
        let mut game = Game::new(GameConfig {
            seed: Some(42),
            ..Default::default()
        })
        .unwrap();
        game.load_from_state(board, Score::new(), 0, GameState::Playing)
            .unwrap();
        game
    }

    #[test]
    fn test_remove_tile_rescues_a_lost_game_and_undo_restores_it() {
        #[rustfmt::skip]
        let board = vec![
            2, 4, 2, 4,
            4, 2, 4, 2,
            2, 4, 2, 4,
            4, 2, 4, 2,
        ];
        let mut game = Game::new(GameConfig {
            seed: Some(7),
            ..Default::default()
        })
        .unwrap();
        game.load_from_state(board.clone(), Score::new(), 30, GameState::GameOver)
            .unwrap();

        game.remove_tile(1, 1).unwrap();
        assert_eq!(game.state(), GameState::Playing);
        assert!(game.board().get_tile(1, 1).unwrap().is_empty());
        assert_eq!(game.moves(), 30, "removing a tile is not a move");

        game.undo().unwrap();
        assert_eq!(game.board().get_tile(1, 1).unwrap().value, 2);
        assert_eq!(game.state(), GameState::GameOver);
        assert_eq!(game.moves(), 30);
    }

    #[test]
    fn test_remove_tile_rejects_empty_cells_and_the_last_tile() {
        #[rustfmt::skip]
        let mut game = game_with_board(vec![
            2, 0, 0, 0,
            0, 0, 0, 0,
            0, 0, 0, 0,
            0, 0, 0, 0,
        ]);
        assert!(game.remove_tile(0, 1).is_err());
        assert!(game.remove_tile(0, 0).is_err());
        assert!(game.remove_tile(9, 9).is_err());
    }

    #[test]
    fn test_undo_restores_move_count() {
        #[rustfmt::skip]
        let mut game = game_with_board(vec![
            2, 2, 0, 0,
            0, 0, 0, 0,
            0, 0, 0, 0,
            0, 0, 0, 0,
        ]);
        assert!(game.make_move(Direction::Left).unwrap());
        assert_eq!(game.moves(), 1);
        game.undo().unwrap();
        assert_eq!(game.moves(), 0);
        assert_eq!(game.state(), GameState::Playing);
    }

    #[test]
    fn test_noop_move_keeps_undo_history() {
        #[rustfmt::skip]
        let mut game = game_with_board(vec![
            2, 0, 0, 0,
            0, 0, 0, 0,
            0, 0, 0, 0,
            0, 0, 0, 0,
        ]);

        assert!(game.make_move(Direction::Right).unwrap());
        let after_first_move = game.board().to_vec();

        // Find a direction that is blocked in this position (2 is now against the right wall)
        let blocked_dir = [
            Direction::Right,
            Direction::Up,
            Direction::Down,
            Direction::Left,
        ]
        .into_iter()
        .find(|&dir| !game.clone().make_move(dir).unwrap())
        .expect("expected at least one blocked move");

        assert!(!game.make_move(blocked_dir).unwrap());
        assert_eq!(game.board().to_vec(), after_first_move);

        // Undo must still return to the position before the real move
        game.undo().unwrap();
        assert_eq!(game.board().get_tile(0, 0).unwrap().value, 2);
        assert_eq!(game.moves(), 0);
    }

    #[test]
    fn test_continue_after_win() {
        #[rustfmt::skip]
        let mut game = game_with_board(vec![
            1024, 1024, 0, 0,
            0,    0,    0, 0,
            0,    0,    0, 0,
            0,    0,    0, 0,
        ]);

        assert!(game.make_move(Direction::Left).unwrap());
        assert_eq!(game.state(), GameState::Won);
        assert!(game.stats().won);

        // Moving again keeps the game going instead of erroring
        let moved = [
            Direction::Right,
            Direction::Down,
            Direction::Left,
            Direction::Up,
        ]
        .into_iter()
        .any(|dir| game.make_move(dir).unwrap());
        assert!(moved);
        assert_eq!(game.state(), GameState::Playing);
        assert!(game.stats().won);

        // The win is not announced again on later moves
        for _ in 0..10 {
            for dir in [
                Direction::Right,
                Direction::Down,
                Direction::Left,
                Direction::Up,
            ] {
                if game.state() == GameState::GameOver {
                    break;
                }
                game.make_move(dir).unwrap();
                assert_ne!(game.state(), GameState::Won);
            }
        }
    }

    #[test]
    fn test_continue_game_resets_won_state() {
        #[rustfmt::skip]
        let mut game = game_with_board(vec![
            1024, 1024, 0, 0,
            0,    0,    0, 0,
            0,    0,    0, 0,
            0,    0,    0, 0,
        ]);
        game.make_move(Direction::Left).unwrap();
        assert_eq!(game.state(), GameState::Won);

        game.continue_game();
        assert_eq!(game.state(), GameState::Playing);
    }

    /// The daily challenge relies on this: same seed + same moves = same game,
    /// so a saved run can be restored by replaying its moves.
    #[test]
    fn test_seeded_games_replay_identically() {
        let config = GameConfig {
            seed: Some(20261205),
            allow_undo: false,
            ..Default::default()
        };
        let mut first = Game::new(config.clone()).unwrap();
        let mut second = Game::new(config).unwrap();
        assert_eq!(first.board().to_vec(), second.board().to_vec());

        let pattern = [
            Direction::Left,
            Direction::Down,
            Direction::Right,
            Direction::Down,
        ];
        for dir in pattern.iter().cycle().take(200) {
            if first.state() == GameState::GameOver {
                break;
            }
            let moved_first = first.make_move(*dir).unwrap();
            let moved_second = second.make_move(*dir).unwrap();
            assert_eq!(moved_first, moved_second);
            assert_eq!(first.board().to_vec(), second.board().to_vec());
            first.continue_game();
            second.continue_game();
        }
        assert_eq!(first.score().current(), second.score().current());
        assert!(!first.can_undo());
    }
}
