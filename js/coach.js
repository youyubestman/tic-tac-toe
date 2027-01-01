/*
 * 虚拟助教评估与教学对战安全雷达模块（零 DOM 依赖）
 * - evaluateMove: 纯我方视角走法评估，5 级评价 + 19 种井字棋趣味情境
 * - analyzeBoardForTeaching: 教学对战实时全盘雷达（🟢 ★ 必胜/推荐/必防 vs 🔴 ⚠️ 危险漏防）
 */
(function (global) {
  'use strict';

  const recentVariantByFlavor = Object.create(null);

  function pickFreshSeed(flavor, poolSize) {
    const size = Math.max(1, poolSize || 6);
    const recent = recentVariantByFlavor[flavor] || [];
    const candidates = [];
    for (let i = 0; i < size; i++) {
      if (!recent.includes(i)) candidates.push(i);
    }
    const chosen =
      candidates.length > 0
        ? candidates[Math.floor(Math.random() * candidates.length)]
        : Math.floor(Math.random() * size);

    recent.push(chosen);
    const keep = Math.max(1, Math.min(size - 1, 4));
    while (recent.length > keep) recent.shift();
    recentVariantByFlavor[flavor] = recent;
    return chosen;
  }

  function getPoolSize(flavor) {
    if (global.TTTCoachLines && typeof global.TTTCoachLines.getPoolSize === 'function') {
      return global.TTTCoachLines.getPoolSize(flavor);
    }
    return 6;
  }

  function reconstructBeforeEngine(engine, moveRecord) {
    if (!engine || !moveRecord || !moveRecord.snapshot) return null;
    const EngineCtor = engine.constructor;
    const before = new EngineCtor(engine.variant);
    const snap = moveRecord.snapshot;
    before.board = snap.board.slice();
    before.queues = { X: snap.queues.X.slice(), O: snap.queues.O.slice() };
    before.turn = snap.turn;
    before.winner = snap.winner;
    before.winLine = snap.winLine ? snap.winLine.slice() : null;
    before.manualResult = snap.manualResult ? Object.assign({}, snap.manualResult) : null;
    return before;
  }

  function evaluateMove(engine, moveRecord, options) {
    const AI = global.TTTAI;
    if (!engine || !moveRecord || !AI) return null;

    const before = reconstructBeforeEngine(engine, moveRecord);
    if (!before) return null;

    const opts = options || {};
    const perspectivePlayer =
      opts.perspectivePlayer === 'X' || opts.perspectivePlayer === 'O' ? opts.perspectivePlayer : null;
    const mover = moveRecord.player;
    const opp = mover === 'X' ? 'O' : 'X';
    const isOpponentMove = Boolean(perspectivePlayer && mover !== perspectivePlayer);

    const after = before.clone();
    after.makeMove(moveRecord.index);

    const myWinsBefore = before.getImmediateWinningCells(mover);
    const oppWinsBefore = before.getImmediateWinningCells(opp);
    const oppWinsAfter = after.getImmediateWinningCells(opp);
    const myThreatsAfter = after.getImmediateWinningCells(mover);
    const hadBlockNeeded = oppWinsBefore.length > 0;
    const blockedThreat = hadBlockNeeded && oppWinsAfter.length < oppWinsBefore.length && oppWinsAfter.length === 0;
    const leftOppWin = !moveRecord.givesWin && !moveRecord.isDraw && oppWinsAfter.length > 0;
    const missedImmediateWin = !moveRecord.givesWin && myWinsBefore.length > 0;
    const vanishedCausedOppWin =
      leftOppWin &&
      moveRecord.vanished !== null &&
      !oppWinsBefore.includes(moveRecord.vanished) &&
      oppWinsAfter.includes(moveRecord.vanished);

    // 1. 对手落子：全程站在「我方视角」说话，普通静默招保持安静，不替对手欢呼
    if (isOpponentMove) {
      let tier = null;
      let flavor = null;
      let badgeKey = null;

      if (moveRecord.givesWin) {
        tier = 'blunder';
        flavor = 'oppWin';
        badgeKey = 'coachBadge_oppDefeat';
      } else if (moveRecord.isDraw) {
        tier = 'good';
        flavor = 'draw';
        badgeKey = 'coachBadge_good';
      } else if (missedImmediateWin || leftOppWin) {
        // 对手漏赢或给我方送出一步必胜机会！
        tier = 'excellent';
        flavor = 'oppBlunder';
        badgeKey = 'coachBadge_oppChance';
      } else if (myThreatsAfter.length >= 2) {
        tier = 'blunder';
        flavor = 'oppFork';
        badgeKey = 'coachBadge_oppAlert';
      } else if (myThreatsAfter.length === 1) {
        tier = 'inaccuracy';
        flavor = 'oppThreat';
        badgeKey = 'coachBadge_oppAlert';
      } else {
        return null;
      }

      const variantSeed = pickFreshSeed(flavor, getPoolSize(flavor));
      return {
        ply: moveRecord.ply,
        player: mover,
        perspective: 'opponent',
        showBoardBadge: false,
        badgeKey,
        index: moveRecord.index,
        row: moveRecord.row,
        col: moveRecord.col,
        coord: moveRecord.coord,
        vanishedCoord: moveRecord.vanishedCoord,
        tier,
        flavor,
        variantSeed,
      };
    }

    // 2. 我方落子（或双人同屏模式）
    let tier = 'good';
    let flavor = 'good';

    if (moveRecord.givesWin) {
      tier = 'brilliant';
      flavor = moveRecord.vanished !== null ? 'vanishWin' : 'win';
    } else if (missedImmediateWin) {
      tier = 'blunder';
      flavor = 'missWin';
    } else if (vanishedCausedOppWin) {
      tier = 'blunder';
      flavor = 'vanishBlunder';
    } else if (leftOppWin) {
      tier = 'blunder';
      flavor = 'missBlock';
    } else if (moveRecord.isDraw) {
      tier = 'good';
      flavor = 'draw';
    } else if (myThreatsAfter.length >= 2) {
      tier = 'brilliant';
      flavor = 'fork';
    } else if (blockedThreat) {
      tier = 'excellent';
      flavor = moveRecord.vanished !== null ? 'vanishSave' : 'block';
    } else {
      // 使用搜索引擎判断是否放过了更优的战术（如放过双杀或踏入必输）
      const scored = AI.scoreAllMoves(before, {
        level: 'hard',
        maxDepth: before.variant === 'classic' ? 9 : before.variant === 'infinity' ? 5 : 3,
        timeLimitMs: 70,
      });
      const bestScore = scored.length ? scored[0].score : 0;
      const playedEntry = scored.find((x) => x.index === moveRecord.index);
      const playedScore = playedEntry ? playedEntry.score : bestScore;
      const drop = bestScore - playedScore;

      if (bestScore >= AI.WIN_SCORE - 20 && playedScore < AI.WIN_SCORE - 20) {
        tier = 'inaccuracy';
        flavor = 'inaccuracy';
      } else if (playedScore <= -(AI.WIN_SCORE - 20) && bestScore > -(AI.WIN_SCORE - 20)) {
        tier = 'inaccuracy';
        flavor = 'inaccuracy';
      } else if (drop >= 240) {
        tier = 'inaccuracy';
        flavor = 'inaccuracy';
      } else if (myThreatsAfter.length === 1) {
        tier = 'excellent';
        flavor = 'threat';
      } else if (AI.isCenterCell(moveRecord.index, before.size) && moveRecord.ply <= 3) {
        tier = 'excellent';
        flavor = 'center';
      } else if (moveRecord.vanished !== null) {
        tier = 'good';
        flavor = 'vanishMove';
      } else if (moveRecord.ply <= 2) {
        tier = 'good';
        flavor = AI.isCornerCell(moveRecord.index, before.size) ? 'corner' : 'opening';
      } else if (AI.isCornerCell(moveRecord.index, before.size)) {
        tier = 'good';
        flavor = 'corner';
      } else {
        tier = 'good';
        flavor = 'good';
      }
    }

    const variantSeed = pickFreshSeed(flavor, getPoolSize(flavor));
    return {
      ply: moveRecord.ply,
      player: mover,
      perspective: 'self',
      showBoardBadge: true,
      index: moveRecord.index,
      row: moveRecord.row,
      col: moveRecord.col,
      coord: moveRecord.coord,
      vanishedCoord: moveRecord.vanishedCoord,
      tier,
      flavor,
      variantSeed,
    };
  }

  /**
   * 教学对战实时全盘安全雷达：
   * 返回 { cells: Map<index, { level: 'win'|'good'|'danger'|'neutral', reason }>, summary: { kind, winCount, goodCount, dangerCount } }
   */
  function analyzeBoardForTeaching(engine) {
    const cells = new Map();
    const empty = { cells, summary: { kind: 'idle', winCount: 0, goodCount: 0, dangerCount: 0 } };
    const AI = global.TTTAI;
    if (!engine || !AI || engine.getGameStatus().isOver) return empty;

    const legal = engine.getLegalMoves();
    if (legal.length === 0) return empty;

    const player = engine.turn;
    const opp = player === 'X' ? 'O' : 'X';
    const myImmediateWins = new Set(engine.getImmediateWinningCells(player));
    const oppImmediateWinsBefore = engine.getImmediateWinningCells(opp);

    // 用搜索打分识别最优/双杀/必输点
    const scored = AI.scoreAllMoves(engine, {
      level: 'hard',
      maxDepth: engine.variant === 'classic' ? 9 : engine.variant === 'infinity' ? 5 : 4,
      timeLimitMs: 110,
    });
    const scoreByIdx = new Map();
    let bestSafeScore = -Infinity;
    for (let i = 0; i < scored.length; i++) {
      scoreByIdx.set(scored[i].index, scored[i].score);
    }

    const items = [];
    let hasWin = false;
    let hasFork = false;
    let hasMustBlock = false;

    for (let i = 0; i < legal.length; i++) {
      const idx = legal[i];
      if (myImmediateWins.has(idx)) {
        hasWin = true;
        items.push({ idx, level: 'win', reason: 'win', isDanger: false, score: AI.WIN_SCORE });
        continue;
      }

      const clone = engine.clone();
      clone.makeMove(idx);
      const oppWinsAfter = clone.getImmediateWinningCells(opp);
      const myThreatsAfter = clone.getImmediateWinningCells(player);
      const sc = scoreByIdx.has(idx) ? scoreByIdx.get(idx) : 0;
      const heur = AI.evaluateHeuristic(clone, player);
      const tacticalRank =
        sc * 10 +
        myThreatsAfter.length * 40 +
        (AI.isCenterCell(idx, engine.size) ? 16 : AI.isCornerCell(idx, engine.size) ? 10 : 0) +
        heur * 0.1;

      // 走完会被对手一步绝杀（例如没堵住对手两连，或消子把防守子消掉了）-> 危险红格 ⚠️
      const isDanger = oppWinsAfter.length > 0 || sc <= -(AI.WIN_SCORE - 4);
      if (!isDanger && tacticalRank > bestSafeScore) {
        bestSafeScore = tacticalRank;
      }

      let reason = 'safe';
      if (isDanger) {
        reason = oppImmediateWinsBefore.length > 0 ? 'missBlock' : 'danger';
      } else if (oppImmediateWinsBefore.length > 0) {
        reason = 'block';
        hasMustBlock = true;
      } else if (myThreatsAfter.length >= 2) {
        reason = 'fork';
        hasFork = true;
      }

      items.push({
        idx,
        level: isDanger ? 'danger' : 'neutral',
        reason,
        isDanger,
        score: sc,
        rank: tacticalRank,
        threats: myThreatsAfter.length,
      });
    }

    let winCount = 0;
    let goodCount = 0;
    let dangerCount = 0;

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.level === 'win') {
        winCount++;
      } else if (it.isDanger) {
        it.level = 'danger';
        dangerCount++;
      } else if (!hasWin) {
        // 若没有直接必胜步，在所有安全格中标出「必防格 / 双杀格 / 最具进攻性的顶级格」
        const isBest =
          it.reason === 'block' ||
          it.reason === 'fork' ||
          (bestSafeScore > -Infinity && it.rank >= bestSafeScore - 8);
        if (isBest) {
          it.level = 'good';
          goodCount++;
        }
      }
      cells.set(it.idx, { level: it.level, reason: it.reason });
    }

    let kind = 'safe';
    if (winCount > 0) kind = 'win';
    else if (hasMustBlock) kind = 'block';
    else if (hasFork) kind = 'fork';
    else if (dangerCount > 0 && goodCount === 0) kind = 'allDanger';
    else if (dangerCount > 0) kind = 'mixed';
    else if (goodCount > 0) kind = 'good';

    return {
      cells,
      summary: { kind, winCount, goodCount, dangerCount },
    };
  }

  const TTTCoach = {
    evaluateMove,
    pickFreshSeed,
    analyzeBoardForTeaching,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TTTCoach;
  }
  global.TTTCoach = TTTCoach;
})(typeof window !== 'undefined' ? window : globalThis);
