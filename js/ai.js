/*
 * 井字棋 AI 搜索与提示分析模块（零 DOM 依赖，支持全部三种玩法）
 * - classic  : 全深度精确 Minimax + Alpha-Beta + 置换表（大师难度 100% 不败）
 * - infinity : 环路检测 + 自适应深度 Alpha-Beta + 消子感知启发式评估
 * - grid4    : 10 线战术评估 + 启发排序 + 限时 Alpha-Beta 搜索
 */
(function (global) {
  'use strict';

  const WIN_SCORE = 10000;

  function getEngineLib() {
    if (global.TTTEngine) return global.TTTEngine;
    if (typeof require === 'function') return require('./engine.js');
    return null;
  }

  function isCenterCell(idx, size) {
    if (size === 3) return idx === 4;
    return idx === 5 || idx === 6 || idx === 9 || idx === 10;
  }

  function isCornerCell(idx, size) {
    if (size === 3) return idx === 0 || idx === 2 || idx === 6 || idx === 8;
    return idx === 0 || idx === 3 || idx === 12 || idx === 15;
  }

  function evaluateHeuristic(engine, povPlayer) {
    const opp = povPlayer === 'X' ? 'O' : 'X';
    if (engine.winner === povPlayer) return WIN_SCORE;
    if (engine.winner === opp) return -WIN_SCORE;

    let score = 0;
    const lines = engine.winLines;
    const board = engine.board;
    const expPov = engine.getExpiringCell(povPlayer);
    const expOpp = engine.getExpiringCell(opp);

    let povThreats = 0;
    let oppThreats = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let cPov = 0;
      let cOpp = 0;
      let hasExpPov = false;
      let hasExpOpp = false;
      for (let k = 0; k < line.length; k++) {
        const idx = line[k];
        const v = board[idx];
        if (v === povPlayer) {
          cPov++;
          if (idx === expPov) hasExpPov = true;
        } else if (v === opp) {
          cOpp++;
          if (idx === expOpp) hasExpOpp = true;
        }
      }

      if (cPov > 0 && cOpp > 0) continue; // 双方互相封锁的死线

      if (cPov > 0) {
        if (cPov === engine.winLength - 1) {
          const val = hasExpPov ? 45 : 220;
          score += val;
          if (!hasExpPov) povThreats++;
        } else if (cPov === engine.winLength - 2 && engine.winLength >= 4) {
          score += 28;
        } else {
          score += 5 * cPov;
        }
      } else if (cOpp > 0) {
        if (cOpp === engine.winLength - 1) {
          const val = hasExpOpp ? 45 : 220;
          score -= val;
          if (!hasExpOpp) oppThreats++;
        } else if (cOpp === engine.winLength - 2 && engine.winLength >= 4) {
          score -= 28;
        } else {
          score -= 5 * cOpp;
        }
      }
    }

    // 双杀奖励（两条以上实时有效威胁）
    if (povThreats >= 2) score += 260;
    if (oppThreats >= 2) score -= 260;

    // 中心与角位位置加分
    for (let i = 0; i < board.length; i++) {
      const v = board[i];
      if (!v) continue;
      let posBonus = 0;
      if (isCenterCell(i, engine.size)) posBonus = engine.size === 3 ? 18 : 10;
      else if (isCornerCell(i, engine.size)) posBonus = engine.size === 3 ? 7 : 5;
      if (v === povPlayer) {
        score += i === expPov ? posBonus * 0.25 : posBonus;
      } else {
        score -= i === expOpp ? posBonus * 0.25 : posBonus;
      }
    }

    // 先手行棋权轻微加分（有直接赢棋威胁时极有价值）
    if (engine.turn === povPlayer && povThreats > 0) score += 160;
    if (engine.turn === opp && oppThreats > 0) score -= 160;

    return Math.round(score);
  }

  function orderMoves(engine, moves) {
    const player = engine.turn;
    const opp = player === 'X' ? 'O' : 'X';
    const myWins = new Set(engine.getImmediateWinningCells(player));
    const oppWins = new Set(engine.getImmediateWinningCells(opp));

    return moves.slice().sort((a, b) => {
      const sa =
        (myWins.has(a) ? 1000 : 0) +
        (oppWins.has(a) ? 500 : 0) +
        (isCenterCell(a, engine.size) ? 30 : 0) +
        (isCornerCell(a, engine.size) ? 15 : 0);
      const sb =
        (myWins.has(b) ? 1000 : 0) +
        (oppWins.has(b) ? 500 : 0) +
        (isCenterCell(b, engine.size) ? 30 : 0) +
        (isCornerCell(b, engine.size) ? 15 : 0);
      return sb - sa;
    });
  }

  function pickSearchDepth(engine, level) {
    const empty = engine.getLegalMoves().length;
    if (engine.variant === 'classic') {
      if (level === 'easy') return 2;
      if (level === 'medium') return 5;
      return 9; // 完整精确搜索
    }
    if (engine.variant === 'infinity') {
      if (level === 'easy') return 2;
      if (level === 'medium') return 4;
      if (empty <= 3) return 8;
      if (empty <= 5) return 7;
      return 6;
    }
    // grid4 (4x4)
    if (level === 'easy') return 2;
    if (level === 'medium') return 3;
    if (empty <= 7) return 7;
    if (empty <= 10) return 5;
    return 4;
  }

  function scoreAllMoves(engine, opts) {
    const options = opts || {};
    const level = options.level || 'hard';
    const maxDepth = typeof options.maxDepth === 'number' ? options.maxDepth : pickSearchDepth(engine, level);
    const timeLimitMs = options.timeLimitMs || 180;
    const deadline = Date.now() + timeLimitMs;

    const clone = engine.clone();
    const moves = orderMoves(clone, clone.getLegalMoves());
    if (moves.length === 0) return [];

    const rootPlayer = clone.turn;
    const tt = new Map();
    const usePathCheck = clone.variant === 'infinity';

    function negamax(depth, alpha, beta, ply, pathSet) {
      if (clone.winner) {
        return clone.winner === clone.turn ? WIN_SCORE - ply : -(WIN_SCORE - ply);
      }
      if (clone.maxMarks === 0 && clone.isBoardFull()) {
        return 0;
      }
      if (depth <= 0) {
        return evaluateHeuristic(clone, clone.turn);
      }

      const key = clone.toStateKey();
      if (usePathCheck && pathSet.has(key)) {
        return 0; // 重复局面视作平局，防止无限循环
      }

      const ttKey = `${key}|${depth}`;
      if (!usePathCheck && tt.has(ttKey)) {
        return tt.get(ttKey);
      }

      if (ply > 1 && Date.now() > deadline) {
        return evaluateHeuristic(clone, clone.turn);
      }

      if (usePathCheck) pathSet.add(key);

      const legal = orderMoves(clone, clone.getLegalMoves());
      let best = -Infinity;

      for (let i = 0; i < legal.length; i++) {
        const m = legal[i];
        const u = clone.makeSearchMove(m);
        const val = -negamax(depth - 1, -beta, -alpha, ply + 1, pathSet);
        clone.unmakeSearchMove(u);

        if (val > best) best = val;
        if (val > alpha) alpha = val;
        if (alpha >= beta) break;
      }

      if (usePathCheck) pathSet.delete(key);
      if (!usePathCheck && tt.size < 60000) {
        tt.set(ttKey, best);
      }
      return best;
    }

    const rootKey = clone.toStateKey();
    const scored = [];
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const u = clone.makeSearchMove(m);
      let score;
      if (clone.winner === rootPlayer) {
        score = WIN_SCORE - 1;
      } else if (clone.maxMarks === 0 && clone.isBoardFull()) {
        score = 0;
      } else {
        const pathSet = usePathCheck ? new Set([rootKey]) : null;
        score = -negamax(maxDepth - 1, -Infinity, Infinity, 1, pathSet);
      }
      clone.unmakeSearchMove(u);
      scored.push({ index: m, score });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored;
  }

  function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function findBestMove(engine, level) {
    const legal = engine.getLegalMoves();
    if (legal.length === 0) return null;
    if (legal.length === 1) return legal[0];

    const mode = level || 'medium';
    const player = engine.turn;
    const opp = player === 'X' ? 'O' : 'X';

    // 开局第一步加速（经典 3x3 空盘中心或四角均为最优，随机挑让小朋友每局有新鲜感）
    if (engine.history.length === 0 && (mode === 'hard' || mode === 'hint')) {
      if (engine.variant === 'classic') {
        return pickRandom([4, 0, 2, 6, 8]);
      }
      if (engine.variant === 'infinity') {
        return 4; // 三子消消乐抢占中心最具压制力
      }
      if (engine.variant === 'grid4') {
        return pickRandom([5, 6, 9, 10]);
      }
    }

    // 入门 / 教学陪练模式：温和友好，给孩子充足的思考与赢棋机会
    if (mode === 'easy') {
      const myWins = engine.getImmediateWinningCells(player);
      if (myWins.length > 0 && Math.random() < 0.6) {
        return pickRandom(myWins);
      }
      const oppWins = engine.getImmediateWinningCells(opp);
      if (oppWins.length > 0 && Math.random() < 0.45) {
        return pickRandom(oppWins);
      }
      const scored = scoreAllMoves(engine, { level: 'easy', maxDepth: 2, timeLimitMs: 80 });
      // 偏向中上排名的柔和走法，偶尔犯个小迷糊
      if (scored.length >= 3 && Math.random() < 0.55) {
        const pool = scored.slice(1, Math.min(scored.length, 4));
        return pickRandom(pool).index;
      }
      return pickRandom(legal);
    }

    // 进阶模式：必杀必防，但偶尔允许小朋友用「双杀陷阱」击败它
    if (mode === 'medium') {
      const myWins = engine.getImmediateWinningCells(player);
      if (myWins.length > 0) return pickRandom(myWins);
      const oppWins = engine.getImmediateWinningCells(opp);
      if (oppWins.length > 0 && Math.random() < 0.88) {
        return pickRandom(oppWins);
      }
      const scored = scoreAllMoves(engine, { level: 'medium', timeLimitMs: 120 });
      if (!scored.length) return pickRandom(legal);
      const topScore = scored[0].score;
      // 过滤掉会立刻被一步绝杀的招
      const safe = scored.filter((x) => x.score > -(WIN_SCORE - 4));
      if (safe.length >= 2 && Math.random() < 0.34) {
        const pool = safe.slice(0, Math.min(3, safe.length));
        return pickRandom(pool).index;
      }
      const nearBest = scored.filter((x) => x.score >= topScore - 15);
      return pickRandom(nearBest).index;
    }

    // 大师 / 提示模式：全力最优解（同分随机选，不死板）
    const scored = scoreAllMoves(engine, { level: 'hard', timeLimitMs: 220 });
    if (!scored.length) return legal[0];
    const bestScore = scored[0].score;
    const tied = scored.filter((x) => x.score === bestScore);
    return pickRandom(tied).index;
  }

  function analyzeHint(engine, cellIndex) {
    const EngineLib = getEngineLib();
    const player = engine.turn;
    const opp = player === 'X' ? 'O' : 'X';
    const coord = EngineLib ? EngineLib.indexToCoord(cellIndex, engine.size) : String(cellIndex);

    const myWins = engine.getImmediateWinningCells(player);
    if (myWins.includes(cellIndex)) {
      return { index: cellIndex, coord, reason: 'win' };
    }

    const oppWinsBefore = engine.getImmediateWinningCells(opp);
    const clone = engine.clone();
    const vanished = clone.getExpiringCell(player);
    clone.makeMove(cellIndex);

    const oppWinsAfter = clone.getImmediateWinningCells(opp);
    const myThreatsAfter = clone.getImmediateWinningCells(player);

    if (oppWinsBefore.length > 0 && oppWinsAfter.length < oppWinsBefore.length) {
      if (myThreatsAfter.length >= 2) {
        return { index: cellIndex, coord, reason: 'fork' };
      }
      return { index: cellIndex, coord, reason: 'block' };
    }

    if (myThreatsAfter.length >= 2 && oppWinsAfter.length === 0) {
      return { index: cellIndex, coord, reason: 'fork' };
    }

    if (myThreatsAfter.length === 1 && oppWinsAfter.length === 0) {
      return { index: cellIndex, coord, reason: 'threat' };
    }

    if (engine.variant === 'infinity' && vanished !== -1) {
      return { index: cellIndex, coord, reason: 'vanishSafe' };
    }

    if (isCenterCell(cellIndex, engine.size)) {
      return { index: cellIndex, coord, reason: 'center' };
    }

    if (isCornerCell(cellIndex, engine.size)) {
      return { index: cellIndex, coord, reason: 'corner' };
    }

    return { index: cellIndex, coord, reason: 'solid' };
  }

  const TTTAI = {
    WIN_SCORE,
    evaluateHeuristic,
    scoreAllMoves,
    findBestMove,
    analyzeHint,
    isCenterCell,
    isCornerCell,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TTTAI;
  }
  global.TTTAI = TTTAI;
})(typeof window !== 'undefined' ? window : globalThis);
