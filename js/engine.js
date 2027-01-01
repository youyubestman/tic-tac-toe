/*
 * 纯逻辑井字棋引擎（零 DOM 依赖，浏览器与 Node 通用）
 * 支持三种玩法：
 * - classic  : 经典 3×3（三子连珠）
 * - infinity : 三子消消乐（3×3，每人最多保留 3 颗子，落第 4 子时最早那颗消失，永不和棋）
 * - grid4    : 4×4 进阶模式（四子连珠）
 */
(function (global) {
  'use strict';

  const FILES = ['A', 'B', 'C', 'D'];

  const VARIANTS = {
    classic: { id: 'classic', size: 3, winLength: 3, maxMarks: 0 },
    infinity: { id: 'infinity', size: 3, winLength: 3, maxMarks: 3 },
    grid4: { id: 'grid4', size: 4, winLength: 4, maxMarks: 0 },
  };

  function buildWinLines(size, winLength) {
    const lines = [];
    // Rows
    for (let r = 0; r < size; r++) {
      for (let c = 0; c <= size - winLength; c++) {
        const line = [];
        for (let k = 0; k < winLength; k++) line.push(r * size + (c + k));
        lines.push(line);
      }
    }
    // Columns
    for (let c = 0; c < size; c++) {
      for (let r = 0; r <= size - winLength; r++) {
        const line = [];
        for (let k = 0; k < winLength; k++) line.push((r + k) * size + c);
        lines.push(line);
      }
    }
    // Main diagonals (\)
    for (let r = 0; r <= size - winLength; r++) {
      for (let c = 0; c <= size - winLength; c++) {
        const line = [];
        for (let k = 0; k < winLength; k++) line.push((r + k) * size + (c + k));
        lines.push(line);
      }
    }
    // Anti-diagonals (/)
    for (let r = 0; r <= size - winLength; r++) {
      for (let c = winLength - 1; c < size; c++) {
        const line = [];
        for (let k = 0; k < winLength; k++) line.push((r + k) * size + (c - k));
        lines.push(line);
      }
    }
    return lines;
  }

  const WIN_LINES_BY_VARIANT = {
    classic: buildWinLines(3, 3),
    infinity: buildWinLines(3, 3),
    grid4: buildWinLines(4, 4),
  };

  function otherPlayer(player) {
    return player === 'X' ? 'O' : 'X';
  }

  function normalizeVariant(v) {
    return VARIANTS[v] ? v : 'classic';
  }

  function indexToCoord(index, size) {
    const s = size || 3;
    const row = Math.floor(index / s);
    const col = index % s;
    return `${FILES[col] || '?'}${row + 1}`;
  }

  function coordToIndex(coord, size) {
    const s = size || 3;
    const str = String(coord || '').trim().toUpperCase();
    if (str.length < 2) return -1;
    const col = FILES.indexOf(str[0]);
    const row = parseInt(str.slice(1), 10) - 1;
    if (col < 0 || col >= s || isNaN(row) || row < 0 || row >= s) return -1;
    return row * s + col;
  }

  class TicTacToeEngine {
    constructor(variant) {
      this.reset(variant || 'classic');
    }

    reset(variant) {
      const nextVar = variant ? normalizeVariant(variant) : this.variant || 'classic';
      const cfg = VARIANTS[nextVar];
      this.variant = cfg.id;
      this.size = cfg.size;
      this.winLength = cfg.winLength;
      this.maxMarks = cfg.maxMarks;
      this.winLines = WIN_LINES_BY_VARIANT[cfg.id];
      this.board = new Array(cfg.size * cfg.size).fill(null);
      this.queues = { X: [], O: [] };
      this.turn = 'X';
      this.winner = null;
      this.winLine = null;
      this.history = [];
      this.manualResult = null;
    }

    clone() {
      const copy = new TicTacToeEngine(this.variant);
      copy.board = this.board.slice();
      copy.queues = {
        X: this.queues.X.slice(),
        O: this.queues.O.slice(),
      };
      copy.turn = this.turn;
      copy.winner = this.winner;
      copy.winLine = this.winLine ? this.winLine.slice() : null;
      copy.manualResult = this.manualResult ? Object.assign({}, this.manualResult) : null;
      copy.history = this.history.slice();
      return copy;
    }

    get fullMoveNumber() {
      return Math.floor(this.history.length / 2) + 1;
    }

    getCell(index) {
      if (index < 0 || index >= this.board.length) return null;
      return this.board[index];
    }

    getCellRC(row, col) {
      if (row < 0 || row >= this.size || col < 0 || col >= this.size) return null;
      return this.board[row * this.size + col];
    }

    isBoardFull() {
      for (let i = 0; i < this.board.length; i++) {
        if (this.board[i] === null) return false;
      }
      return true;
    }

    getLegalMoves() {
      if (this.manualResult || this.winner) return [];
      const moves = [];
      for (let i = 0; i < this.board.length; i++) {
        if (this.board[i] === null) moves.push(i);
      }
      return moves;
    }

    // 返回某一方在「三子消消乐」中下一次落子时即将消失的最旧格索引（无则返回 -1）
    getExpiringCell(player) {
      const p = player || this.turn;
      if (this.maxMarks <= 0) return -1;
      const q = this.queues[p];
      if (!q || q.length < this.maxMarks) return -1;
      return q[0];
    }

    // 返回该格棋子在其所属阵营中的先后序号（1 = 最早，2 = 次早，3 = 最新），非三子消消乐或空位返回 0
    getMarkOrder(index) {
      if (this.maxMarks <= 0) return 0;
      const p = this.board[index];
      if (!p) return 0;
      const pos = this.queues[p].indexOf(index);
      return pos >= 0 ? pos + 1 : 0;
    }

    getMarkCount(player) {
      let count = 0;
      for (let i = 0; i < this.board.length; i++) {
        if (this.board[i] === player) count++;
      }
      return count;
    }

    findWinLine(player) {
      const lines = this.winLines;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        let matched = true;
        for (let k = 0; k < line.length; k++) {
          if (this.board[line[k]] !== player) {
            matched = false;
            break;
          }
        }
        if (matched) return line;
      }
      return null;
    }

    // 计算 player 如果立刻落子，哪些空位可以直接一步获胜（严格考虑三子消消乐的最旧子消失）
    getImmediateWinningCells(player) {
      const p = player || this.turn;
      if (this.manualResult || this.winner) return [];
      const wins = [];
      const expiring = this.maxMarks > 0 && this.queues[p].length >= this.maxMarks ? this.queues[p][0] : -1;

      if (expiring !== -1) this.board[expiring] = null;
      for (let i = 0; i < this.board.length; i++) {
        if (this.board[i] !== null || i === expiring) continue;
        this.board[i] = p;
        if (this.findWinLine(p)) {
          wins.push(i);
        }
        this.board[i] = null;
      }
      if (expiring !== -1) this.board[expiring] = p;

      return wins;
    }

    getGameStatus() {
      if (this.manualResult) {
        return Object.assign({ isOver: true }, this.manualResult);
      }
      if (this.winner) {
        return {
          isOver: true,
          status: 'win',
          winner: this.winner,
          winLine: this.winLine ? this.winLine.slice() : null,
          reason: 'line',
        };
      }
      if (this.maxMarks === 0 && this.isBoardFull()) {
        return {
          isOver: true,
          status: 'draw',
          winner: null,
          winLine: null,
          reason: 'board_full',
        };
      }
      return {
        isOver: false,
        status: 'playing',
        winner: null,
        winLine: null,
        reason: null,
      };
    }

    toStateKey() {
      let b = '';
      for (let i = 0; i < this.board.length; i++) {
        b += this.board[i] || '.';
      }
      if (this.maxMarks > 0) {
        return `${this.variant}|${this.turn}|${b}|${this.queues.X.join(',')}|${this.queues.O.join(',')}`;
      }
      return `${this.variant}|${this.turn}|${b}`;
    }

    makeMove(index) {
      if (typeof index !== 'number' || index < 0 || index >= this.board.length) return null;
      if (this.board[index] !== null) return null;
      if (this.getGameStatus().isOver) return null;

      const player = this.turn;
      const snapshot = {
        board: this.board.slice(),
        queues: { X: this.queues.X.slice(), O: this.queues.O.slice() },
        turn: this.turn,
        winner: this.winner,
        winLine: this.winLine ? this.winLine.slice() : null,
        manualResult: this.manualResult ? Object.assign({}, this.manualResult) : null,
      };

      let vanished = null;
      if (this.maxMarks > 0 && this.queues[player].length >= this.maxMarks) {
        vanished = this.queues[player].shift();
        this.board[vanished] = null;
      }

      this.board[index] = player;
      this.queues[player].push(index);

      const line = this.findWinLine(player);
      if (line) {
        this.winner = player;
        this.winLine = line.slice();
      }

      const isDraw = !line && this.maxMarks === 0 && this.isBoardFull();
      this.turn = otherPlayer(player);

      const record = {
        index,
        row: Math.floor(index / this.size),
        col: index % this.size,
        coord: indexToCoord(index, this.size),
        player,
        vanished,
        vanishedCoord: vanished !== null ? indexToCoord(vanished, this.size) : null,
        moveNumber: Math.floor(this.history.length / 2) + 1,
        ply: this.history.length + 1,
        givesWin: Boolean(line),
        winLine: line ? line.slice() : null,
        isDraw,
        snapshot,
      };
      this.history.push(record);
      return record;
    }

    undoMove() {
      if (this.history.length === 0) return null;
      const last = this.history.pop();
      const snap = last.snapshot;
      this.board = snap.board.slice();
      this.queues = { X: snap.queues.X.slice(), O: snap.queues.O.slice() };
      this.turn = snap.turn;
      this.winner = snap.winner;
      this.winLine = snap.winLine ? snap.winLine.slice() : null;
      this.manualResult = snap.manualResult ? Object.assign({}, snap.manualResult) : null;
      return last;
    }

    // 高性能就地落子 / 撤回（供 AI 与教学雷达搜索使用）
    makeSearchMove(index) {
      const player = this.turn;
      const prevWinner = this.winner;
      const prevWinLine = this.winLine;
      let vanished = -1;

      if (this.maxMarks > 0 && this.queues[player].length >= this.maxMarks) {
        vanished = this.queues[player].shift();
        this.board[vanished] = null;
      }

      this.board[index] = player;
      this.queues[player].push(index);

      const line = this.findWinLine(player);
      if (line) {
        this.winner = player;
        this.winLine = line;
      }
      this.turn = otherPlayer(player);

      return { index, player, vanished, prevWinner, prevWinLine };
    }

    unmakeSearchMove(undo) {
      const { index, player, vanished, prevWinner, prevWinLine } = undo;
      this.turn = player;
      this.winner = prevWinner;
      this.winLine = prevWinLine;
      this.queues[player].pop();
      this.board[index] = null;
      if (vanished !== -1) {
        this.queues[player].unshift(vanished);
        this.board[vanished] = player;
      }
    }

    resign(loser) {
      if (this.getGameStatus().isOver) return;
      this.manualResult = {
        status: 'resign',
        winner: otherPlayer(loser),
        loser,
        winLine: null,
        reason: 'resign',
      };
    }

    declareDraw(reasonText) {
      if (this.getGameStatus().isOver) return;
      this.manualResult = {
        status: 'draw',
        winner: null,
        winLine: null,
        reason: 'draw_agreed',
        reasonText: reasonText || '',
      };
    }

    declareTimeout(loser) {
      if (this.getGameStatus().isOver) return;
      this.manualResult = {
        status: 'timeout',
        winner: otherPlayer(loser),
        loser,
        winLine: null,
        reason: 'timeout',
      };
    }
  }

  TicTacToeEngine.FILES = FILES;
  TicTacToeEngine.VARIANTS = VARIANTS;
  TicTacToeEngine.WIN_LINES_BY_VARIANT = WIN_LINES_BY_VARIANT;
  TicTacToeEngine.otherPlayer = otherPlayer;
  TicTacToeEngine.normalizeVariant = normalizeVariant;
  TicTacToeEngine.indexToCoord = indexToCoord;
  TicTacToeEngine.coordToIndex = coordToIndex;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TicTacToeEngine;
  }
  global.TTTEngine = TicTacToeEngine;
})(typeof window !== 'undefined' ? window : globalThis);
