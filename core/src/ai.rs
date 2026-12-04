use crate::board::Tile;
use crate::{Board, Direction, Game, GameConfig, GameResult};

/// AI algorithm types
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AIAlgorithm {
    /// Simple greedy algorithm
    Greedy,
    /// Expectimax algorithm with limited depth
    Expectimax,
    /// Monte Carlo Tree Search
    MCTS,
}

/// AI player for 2048 game
pub struct AIPlayer {
    algorithm: AIAlgorithm,
    max_depth: usize,
    simulation_count: usize,
}

impl AIPlayer {
    /// Create a new AI player
    pub fn new(algorithm: AIAlgorithm) -> Self {
        let max_depth = match algorithm {
            AIAlgorithm::Greedy => 1,
            AIAlgorithm::Expectimax => 4,
            AIAlgorithm::MCTS => 1000,
        };

        let simulation_count = match algorithm {
            AIAlgorithm::Greedy => 1,
            AIAlgorithm::Expectimax => 1,
            AIAlgorithm::MCTS => 100,
        };

        Self {
            algorithm,
            max_depth,
            simulation_count,
        }
    }

    /// Set the maximum search depth
    pub fn with_max_depth(mut self, depth: usize) -> Self {
        self.max_depth = depth;
        self
    }

    /// Set the number of simulations for MCTS
    pub fn with_simulation_count(mut self, count: usize) -> Self {
        self.simulation_count = count;
        self
    }

    /// Get the best move for the current game state
    pub fn get_best_move(&self, game: &Game) -> GameResult<Direction> {
        match self.algorithm {
            AIAlgorithm::Greedy => self.greedy_move(game),
            AIAlgorithm::Expectimax => self.expectimax_move(game),
            AIAlgorithm::MCTS => self.mcts_move(game),
        }
    }

    /// Simple greedy algorithm - choose the move that gives the highest immediate score
    fn greedy_move(&self, game: &Game) -> GameResult<Direction> {
        // Only legal moves are considered, so a board with no scoring move still
        // gets a move that changes it.
        let mut best: Option<(u32, Direction)> = None;

        for &direction in &[
            Direction::Up,
            Direction::Down,
            Direction::Left,
            Direction::Right,
        ] {
            let mut game_copy = game.clone();
            if let Ok(true) = game_copy.simulate_move(direction) {
                let score = game_copy.score().current();
                if best.is_none_or(|(best_score, _)| score > best_score) {
                    best = Some((score, direction));
                }
            }
        }

        Ok(best.map_or(Direction::Up, |(_, direction)| direction))
    }

    /// Expectimax algorithm - considers both player moves and random tile placements
    fn expectimax_move(&self, game: &Game) -> GameResult<Direction> {
        let mut best_score = f64::NEG_INFINITY;
        let mut best_direction = Direction::Up;

        for &direction in &[
            Direction::Up,
            Direction::Down,
            Direction::Left,
            Direction::Right,
        ] {
            // Apply only the slide/merge: the random spawn is modelled by the chance node.
            let mut game_copy = game.clone();
            if let Ok(true) = game_copy.simulate_move(direction) {
                let score = self.expectimax_search(&game_copy, self.max_depth - 1, false);
                if score > best_score {
                    best_score = score;
                    best_direction = direction;
                }
            }
        }

        Ok(best_direction)
    }

    /// Expectimax search implementation.
    ///
    /// Player nodes take the best of the four slides; chance nodes average over
    /// every empty cell receiving a 2 (90%) or a 4 (10%), matching the game's spawn rule.
    fn expectimax_search(&self, game: &Game, depth: usize, is_maximizing: bool) -> f64 {
        /// Penalty for positions where the game is lost, so the search avoids them.
        const GAME_OVER_PENALTY: f64 = 1e6;
        const SPAWN_OUTCOMES: [(u32, f64); 2] = [(2, 0.9), (4, 0.1)];

        if depth == 0 {
            return self.evaluate_board(game.board());
        }

        if is_maximizing {
            // Player's turn - maximize score
            let mut max_score = f64::NEG_INFINITY;
            for &direction in &[
                Direction::Up,
                Direction::Down,
                Direction::Left,
                Direction::Right,
            ] {
                let mut game_copy = game.clone();
                if let Ok(true) = game_copy.simulate_move(direction) {
                    let score = self.expectimax_search(&game_copy, depth - 1, false);
                    max_score = max_score.max(score);
                }
            }

            if max_score == f64::NEG_INFINITY {
                // No legal move: game over
                self.evaluate_board(game.board()) - GAME_OVER_PENALTY
            } else {
                max_score
            }
        } else {
            // Random tile placement - expected value over all possible spawns
            let empty_positions = game.board().empty_positions();
            if empty_positions.is_empty() {
                return self.evaluate_board(game.board());
            }

            let cell_probability = 1.0 / empty_positions.len() as f64;
            let mut expected = 0.0;

            for &(row, col) in &empty_positions {
                for &(value, probability) in &SPAWN_OUTCOMES {
                    let mut game_copy = game.clone();
                    if game_copy
                        .board_mut()
                        .set_tile(row, col, Tile::new(value))
                        .is_ok()
                    {
                        let score = self.expectimax_search(&game_copy, depth - 1, true);
                        expected += cell_probability * probability * score;
                    }
                }
            }

            expected
        }
    }

    /// Monte Carlo Tree Search algorithm
    fn mcts_move(&self, game: &Game) -> GameResult<Direction> {
        let mut root = MCTSNode::new(game.clone());

        for _ in 0..self.simulation_count {
            let mut current = &mut root;
            let mut game_state = game.clone();

            // Selection
            while !current.children.is_empty() && current.visits > 0 {
                current = current.select_child();
                if let Some(direction) = current.last_move {
                    let _ = game_state.make_move(direction);
                }
            }

            // Expansion
            if current.visits > 0 && game_state.state() == crate::GameState::Playing {
                current.expand(&game_state);
            }

            // Simulation
            let mut simulation_game = game_state.clone();
            let simulation_result = self.simulate_random_game(&mut simulation_game);

            // Backpropagation
            current.backpropagate(simulation_result);
        }

        // Choose the best move
        let best_child = root
            .children
            .iter()
            .max_by(|a, b| a.visits.cmp(&b.visits))
            .ok_or_else(|| crate::GameError::InvalidOperation("No valid moves".to_string()))?;

        Ok(best_child.last_move.unwrap_or(Direction::Up))
    }

    /// Simulate a random game to completion
    fn simulate_random_game(&self, game: &mut Game) -> f64 {
        let mut moves = 0;
        let max_moves = 1000; // Prevent infinite loops

        while game.state() == crate::GameState::Playing && moves < max_moves {
            let directions = [
                Direction::Up,
                Direction::Down,
                Direction::Left,
                Direction::Right,
            ];
            let mut moved = false;

            for &direction in &directions {
                if let Ok(did_move) = game.make_move(direction) {
                    if did_move {
                        moved = true;
                        break;
                    }
                }
            }

            if !moved {
                break; // No valid moves
            }

            moves += 1;
        }

        self.evaluate_board(game.board())
    }

    /// Evaluate a board for the search.
    ///
    /// Scores every row and column independently and sums the results, rewarding
    /// empty cells and available merges and penalising lines that are not
    /// monotonic (big tiles should line up towards one edge).
    fn evaluate_board(&self, board: &Board) -> f64 {
        const BASE: f64 = 200_000.0;
        const EMPTY_WEIGHT: f64 = 270.0;
        const MERGE_WEIGHT: f64 = 700.0;
        const MONOTONICITY_WEIGHT: f64 = 47.0;
        const MONOTONICITY_POWER: f64 = 4.0;
        const SUM_WEIGHT: f64 = 11.0;
        const SUM_POWER: f64 = 3.5;

        let grid = board.to_vec();
        let size = grid.len();
        let rank = |v: u32| {
            if v == 0 {
                0.0
            } else {
                v.trailing_zeros() as f64
            }
        };

        let lines = (0..size)
            .map(|r| grid[r].iter().map(|&v| rank(v)).collect::<Vec<f64>>())
            .chain((0..size).map(|c| (0..size).map(|r| rank(grid[r][c])).collect()));

        lines
            .map(|line| {
                let mut sum = 0.0;
                let mut empty = 0.0;
                let mut merges = 0.0;
                let mut prev = 0.0;
                let mut run = 0.0;

                for &r in &line {
                    sum += r.powf(SUM_POWER);
                    if r == 0.0 {
                        empty += 1.0;
                    } else {
                        if prev == r {
                            run += 1.0;
                        } else if run > 0.0 {
                            merges += 1.0 + run;
                            run = 0.0;
                        }
                        prev = r;
                    }
                }
                if run > 0.0 {
                    merges += 1.0 + run;
                }

                let (mut mono_left, mut mono_right) = (0.0, 0.0);
                for pair in line.windows(2) {
                    let (a, b) = (pair[0], pair[1]);
                    if a > b {
                        mono_left += a.powf(MONOTONICITY_POWER) - b.powf(MONOTONICITY_POWER);
                    } else {
                        mono_right += b.powf(MONOTONICITY_POWER) - a.powf(MONOTONICITY_POWER);
                    }
                }

                BASE + EMPTY_WEIGHT * empty + MERGE_WEIGHT * merges
                    - MONOTONICITY_WEIGHT * f64::min(mono_left, mono_right)
                    - SUM_WEIGHT * sum
            })
            .sum()
    }
}

/// MCTS Node for Monte Carlo Tree Search
struct MCTSNode {
    #[allow(dead_code)]
    game: Game,
    children: Vec<MCTSNode>,
    visits: usize,
    total_score: f64,
    last_move: Option<Direction>,
}

impl MCTSNode {
    fn new(game: Game) -> Self {
        Self {
            game,
            children: Vec::new(),
            visits: 0,
            total_score: 0.0,
            last_move: None,
        }
    }

    fn select_child(&mut self) -> &mut MCTSNode {
        // UCB1 formula for selection
        let c = 1.414; // Exploration constant
        let log_parent_visits = (self.visits as f64).ln();

        if self.children.is_empty() {
            panic!("Cannot select child from empty children list");
        }

        let mut best_index = 0;
        let mut best_ucb = f64::NEG_INFINITY;

        for (i, child) in self.children.iter().enumerate() {
            let ucb = child.total_score / child.visits as f64
                + c * (log_parent_visits / child.visits as f64).sqrt();
            if ucb > best_ucb {
                best_ucb = ucb;
                best_index = i;
            }
        }

        &mut self.children[best_index]
    }

    fn expand(&mut self, game: &Game) {
        for &direction in &[
            Direction::Up,
            Direction::Down,
            Direction::Left,
            Direction::Right,
        ] {
            let mut game_copy = game.clone();
            if let Ok(moved) = game_copy.make_move(direction) {
                if moved {
                    let mut child = MCTSNode::new(game_copy);
                    child.last_move = Some(direction);
                    self.children.push(child);
                }
            }
        }
    }

    fn backpropagate(&mut self, score: f64) {
        self.visits += 1;
        self.total_score += score;
    }
}

/// AI Game Controller - manages AI gameplay
pub struct AIGameController {
    ai_player: AIPlayer,
    game: Game,
    auto_play: bool,
    move_delay_ms: u64,
}

impl AIGameController {
    /// Create a new AI game controller
    pub fn new(config: GameConfig, algorithm: AIAlgorithm) -> GameResult<Self> {
        let ai_player = AIPlayer::new(algorithm);
        let game = Game::new(config)?;

        Ok(Self {
            ai_player,
            game,
            auto_play: false,
            move_delay_ms: 500,
        })
    }

    /// Set auto-play mode
    pub fn set_auto_play(&mut self, auto_play: bool) {
        self.auto_play = auto_play;
    }

    /// Set move delay for auto-play
    pub fn set_move_delay(&mut self, delay_ms: u64) {
        self.move_delay_ms = delay_ms;
    }

    /// Get the current game
    pub fn game(&self) -> &Game {
        &self.game
    }

    /// Get a mutable reference to the game
    pub fn game_mut(&mut self) -> &mut Game {
        &mut self.game
    }

    /// Make an AI move
    pub fn make_ai_move(&mut self) -> GameResult<bool> {
        match self.game.state() {
            crate::GameState::GameOver => return Ok(false),
            // The AI keeps going after reaching the target tile
            crate::GameState::Won => self.game.continue_game(),
            crate::GameState::Playing => {}
        }

        let best_move = self.ai_player.get_best_move(&self.game)?;
        self.game.make_move(best_move)
    }

    /// Start a new AI game
    pub fn new_game(&mut self) -> GameResult<()> {
        self.game.new_game()
    }

    /// Get the AI algorithm being used
    pub fn algorithm(&self) -> AIAlgorithm {
        self.ai_player.algorithm
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{GameState, Score};

    fn game_with_board(board: Vec<u32>, state: GameState) -> Game {
        let mut game = Game::new(GameConfig {
            seed: Some(7),
            ..Default::default()
        })
        .unwrap();
        game.load_from_state(board, Score::new(), 0, state).unwrap();
        game
    }

    #[test]
    fn expectimax_picks_the_only_legal_move() {
        // Only moving down changes this board
        #[rustfmt::skip]
        let game = game_with_board(vec![
            2,  4,  2,  4,
            4,  2,  4,  2,
            2,  4,  2,  4,
            0,  0,  0,  0,
        ], GameState::Playing);

        let ai = AIPlayer::new(AIAlgorithm::Expectimax);
        assert_eq!(ai.get_best_move(&game).unwrap(), Direction::Down);
    }

    #[test]
    fn expectimax_takes_the_merge_that_saves_the_game() {
        // Full board: only a horizontal merge of the 2s in the bottom row is possible
        #[rustfmt::skip]
        let game = game_with_board(vec![
            2,  4,  8, 16,
            16, 8,  4,  2,
            2,  4,  8, 16,
            32, 64, 2,  2,
        ], GameState::Playing);

        let ai = AIPlayer::new(AIAlgorithm::Expectimax);
        let dir = ai.get_best_move(&game).unwrap();
        assert!(matches!(dir, Direction::Left | Direction::Right));
    }

    #[test]
    fn controller_keeps_playing_after_win() {
        let mut controller =
            AIGameController::new(GameConfig::default(), AIAlgorithm::Greedy).unwrap();
        #[rustfmt::skip]
        let board = vec![
            2048, 0, 0, 0,
            2,    0, 0, 0,
            0,    0, 0, 0,
            0,    0, 0, 0,
        ];
        controller
            .game_mut()
            .load_from_state(board, Score::new(), 10, GameState::Won)
            .unwrap();

        assert!(controller.make_ai_move().unwrap());
        assert_eq!(controller.game().state(), GameState::Playing);
    }
}
