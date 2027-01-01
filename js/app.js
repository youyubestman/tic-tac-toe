(function () {
  'use strict';

  const STORAGE_PREFS_KEY = 'family_ttt_prefs_v1';
  const STORAGE_GAME_KEY = 'family_ttt_game_v1';
  const STORAGE_LAN_SESSION_KEY = 'family_ttt_lan_session_v1';
  const LAN_SESSION_TTL_MS = 30 * 60 * 1000;
  const MAX_RECONNECT_ATTEMPTS = 12;
  const RECONNECT_BACKOFF_MS = [500, 1500, 2500, 4000, 5000, 6000];
  const MAX_LAN_UNDO_DECLINES = 2;
  const THEME_PREF_VERSION = 1;

  const t = (key, params) => TTTI18n.t(key, params);

  const LEVEL_KEYS = {
    easy: 'levelFullEasy',
    medium: 'levelFullMedium',
    hard: 'levelFullHard',
  };

  const state = {
    engine: new TTTEngine('classic'),
    variant: 'classic', // 'classic' | 'infinity' | 'grid4'
    lang: TTTI18n.detectBrowserLang(),
    langUserChosen: false,
    mode: 'pvp', // 'pvp' | 'ai' | 'teach' | 'lan'
    aiLevel: 'medium', // 'easy' | 'medium' | 'hard'
    humanMark: 'X', // 'X' | 'O' used in 'ai' and 'teach'
    showCoords: true,
    coachEnabled: true,
    coachVoiceEnabled: true,
    coachPersona: 'robot', // 'robot' | 'dino'
    coachEval: null,
    coachToken: 0,
    coachPokeCount: 0,
    soundEnabled: true,
    theme: 'forest',
    playerNames: { X: '', O: '' },
    scores: { X: 0, O: 0, draw: 0 },
    scoreRecordedForGame: false,

    teachRadar: null, // { cells: Map, summary }
    hintInfo: null, // { index, coord, reason }
    aiThinking: false,
    aiRequestToken: 0,
    gameOverShown: false,
    lastAnimatedPly: 0,

    timeMinutes: 0, // 0, 1, 3, 5
    remainingMs: { X: 0, O: 0 },
    clockInterval: null,
    lastClockTick: 0,

    lan: {
      conn: null,
      method: 'room', // 'room' | 'manual'
      roomCode: '',
      lastRoomCode: '',
      phase: 'idle', // idle | hosting | joining | connected | reconnecting | disconnected
      isHost: false,
      ready: false,
      everConnected: false,
      reconnecting: false,
      reconnectAttempt: 0,
      reconnectTimer: null,
      myMark: 'X',
      hostMarkPref: 'X',
      myName: '',
      peerName: '',
      pendingOut: null,
      pendingIn: null,
      pendingOutPosKey: '',
      pendingInPosKey: '',
      undoDeclinedCounts: Object.create(null),
      peerUndoDeclinedCounts: Object.create(null),
      overdueMs: 0,
      unstable: false,
      resumable: false,
      resumeOnConnect: false,
      connectTimer: null,
      netStats: null,
      netStatsTimer: null,
    },
  };

  const dom = {
    brandIcon: document.getElementById('brand-icon'),
    boardGrid: document.getElementById('board-grid'),
    winLineSvg: document.getElementById('win-line-svg'),

    barTop: document.getElementById('player-bar-top'),
    barBottom: document.getElementById('player-bar-bottom'),
    avatarTop: document.getElementById('avatar-top'),
    avatarBottom: document.getElementById('avatar-bottom'),
    nameTop: document.getElementById('name-top'),
    nameBottom: document.getElementById('name-bottom'),
    sideBadgeTop: document.getElementById('side-badge-top'),
    sideBadgeBottom: document.getElementById('side-badge-bottom'),
    turnPillTop: document.getElementById('turn-pill-top'),
    turnPillBottom: document.getElementById('turn-pill-bottom'),
    marksTop: document.getElementById('marks-top'),
    marksBottom: document.getElementById('marks-bottom'),
    clockTop: document.getElementById('clock-top'),
    clockBottom: document.getElementById('clock-bottom'),

    scoreX: document.getElementById('score-x'),
    scoreDraw: document.getElementById('score-draw'),
    scoreO: document.getElementById('score-o'),
    btnScoreReset: document.getElementById('btn-score-reset'),

    statusCard: document.getElementById('status-card'),
    statusTitle: document.getElementById('status-title'),
    statusTip: document.getElementById('status-tip'),
    roundCounter: document.getElementById('round-counter'),

    coachCard: document.getElementById('coach-card'),
    coach3dStage: document.getElementById('coach-3d-stage'),
    coachPersonaSwitcher: document.getElementById('coach-persona-switcher'),
    coachMoodPill: document.getElementById('coach-mood-pill'),
    coachComment: document.getElementById('coach-comment'),
    btnCoachVoice: document.getElementById('btn-coach-voice'),
    coachVoiceIcon: document.getElementById('coach-voice-icon'),
    coachVoiceLabel: document.getElementById('coach-voice-label'),
    btnCoachReplay: document.getElementById('btn-coach-replay'),
    toggleCoach: document.getElementById('toggle-coach'),

    variantSwitcher: document.getElementById('variant-switcher'),
    modeSwitcher: document.getElementById('mode-switcher'),
    teachOptions: document.getElementById('teach-options'),
    teachStatusLine: document.getElementById('teach-status-line'),
    aiOptions: document.getElementById('ai-options'),
    difficultySwitcher: document.getElementById('difficulty-switcher'),
    humanMarkSwitcher: document.getElementById('human-mark-switcher'),
    timerSwitcher: document.getElementById('timer-switcher'),
    toggleCoords: document.getElementById('toggle-coords'),

    btnUndo: document.getElementById('btn-undo'),
    btnHint: document.getElementById('btn-hint'),
    btnSwap: document.getElementById('btn-swap'),
    btnRestart: document.getElementById('btn-restart'),
    btnDraw: document.getElementById('btn-draw'),
    btnResign: document.getElementById('btn-resign'),
    btnSound: document.getElementById('btn-sound'),
    soundIcon: document.getElementById('sound-icon'),
    soundLabel: document.getElementById('sound-label'),
    btnGuide: document.getElementById('btn-guide'),
    langSwitcher: document.getElementById('lang-switcher'),

    moveHistory: document.getElementById('move-history'),
    moveCountBadge: document.getElementById('move-count-badge'),

    gameoverModal: document.getElementById('gameover-modal'),
    gameoverEmoji: document.getElementById('gameover-emoji'),
    gameoverTitle: document.getElementById('gameover-title'),
    gameoverReason: document.getElementById('gameover-reason'),
    gameoverStats: document.getElementById('gameover-stats'),
    btnGameoverReview: document.getElementById('btn-gameover-review'),
    btnGameoverSwap: document.getElementById('btn-gameover-swap'),
    btnGameoverAgain: document.getElementById('btn-gameover-again'),

    confirmModal: document.getElementById('confirm-modal'),
    confirmTitle: document.getElementById('confirm-title'),
    confirmMessage: document.getElementById('confirm-message'),
    btnConfirmCancel: document.getElementById('btn-confirm-cancel'),
    btnConfirmOk: document.getElementById('btn-confirm-ok'),

    guideModal: document.getElementById('guide-modal'),
    btnGuideClose: document.getElementById('btn-guide-close'),
    btnGuideOk: document.getElementById('btn-guide-ok'),

    lanOptions: document.getElementById('lan-options'),
    lanDot: document.getElementById('lan-dot'),
    lanStatusText: document.getElementById('lan-status-text'),
    btnLanConnect: document.getElementById('btn-lan-connect'),
    btnLanRetry: document.getElementById('btn-lan-retry'),
    btnLanSwap: document.getElementById('btn-lan-swap'),
    btnLanDisconnect: document.getElementById('btn-lan-disconnect'),
    lanPending: document.getElementById('lan-pending'),
    lanPendingText: document.getElementById('lan-pending-text'),
    btnLanCancelReq: document.getElementById('btn-lan-cancel-req'),
    lanNetPanel: document.getElementById('lan-net-panel'),
    lanNetRoute: document.getElementById('lan-net-route'),
    lanNetRtt: document.getElementById('lan-net-rtt'),
    lanNetLocal: document.getElementById('lan-net-local'),
    lanNetRemote: document.getElementById('lan-net-remote'),
    lanNetLocalLabel: document.getElementById('lan-net-local-label'),
    lanNetRemoteLabel: document.getElementById('lan-net-remote-label'),
    lanNetNote: document.getElementById('lan-net-note'),

    lanModal: document.getElementById('lan-modal'),
    lanSubtitle: document.getElementById('lan-subtitle'),
    btnLanClose: document.getElementById('btn-lan-close'),
    btnLanBack: document.getElementById('btn-lan-back'),
    btnLanDone: document.getElementById('btn-lan-done'),
    lanError: document.getElementById('lan-error'),
    lanViewChoose: document.getElementById('lan-view-choose'),
    lanViewRoomHost: document.getElementById('lan-view-room-host'),
    lanViewRoomGuest: document.getElementById('lan-view-room-guest'),
    lanViewHost: document.getElementById('lan-view-host'),
    lanViewGuest: document.getElementById('lan-view-guest'),
    lanQuickPanel: document.getElementById('lan-quick-panel'),
    lanManualPanel: document.getElementById('lan-manual-panel'),
    btnLanToggleMethod: document.getElementById('btn-lan-toggle-method'),
    lanNameInput: document.getElementById('lan-name-input'),
    lanMarkGroup: document.getElementById('lan-mark-group'),
    lanMarkSwitcher: document.getElementById('lan-mark-switcher'),
    lanResumeWrap: document.getElementById('lan-resume-wrap'),
    lanResume: document.getElementById('lan-resume'),
    lanResumeText: document.getElementById('lan-resume-text'),
    lanSettingsNote: document.getElementById('lan-settings-note'),
    btnLanRoomCreate: document.getElementById('btn-lan-room-create'),
    lanRoomCodeIn: document.getElementById('lan-room-code-in'),
    btnLanRoomJoin: document.getElementById('btn-lan-room-join'),
    lanRoomCodeOut: document.getElementById('lan-room-code-out'),
    btnCopyRoomCode: document.getElementById('btn-copy-room-code'),
    btnShareRoomCode: document.getElementById('btn-share-room-code'),
    lanRoomHostStatus: document.getElementById('lan-room-host-status'),
    lanRoomJoiningCode: document.getElementById('lan-room-joining-code'),
    lanRoomGuestStatus: document.getElementById('lan-room-guest-status'),
    btnLanCreate: document.getElementById('btn-lan-create'),
    btnLanJoin: document.getElementById('btn-lan-join'),
    lanInviteOut: document.getElementById('lan-invite-out'),
    btnCopyInvite: document.getElementById('btn-copy-invite'),
    btnShareInvite: document.getElementById('btn-share-invite'),
    lanAnswerIn: document.getElementById('lan-answer-in'),
    btnPasteAnswer: document.getElementById('btn-paste-answer'),
    btnLanHostConnect: document.getElementById('btn-lan-host-connect'),
    lanHostStatus: document.getElementById('lan-host-status'),
    lanInviteIn: document.getElementById('lan-invite-in'),
    btnPasteInvite: document.getElementById('btn-paste-invite'),
    btnLanGenAnswer: document.getElementById('btn-lan-gen-answer'),
    lanGuestStep2: document.getElementById('lan-guest-step2'),
    lanAnswerOut: document.getElementById('lan-answer-out'),
    btnCopyAnswer: document.getElementById('btn-copy-answer'),
    btnShareAnswer: document.getElementById('btn-share-answer'),
    lanGuestStatus: document.getElementById('lan-guest-status'),

    requestModal: document.getElementById('request-modal'),
    requestTitle: document.getElementById('request-title'),
    requestMessage: document.getElementById('request-message'),
    btnRequestAccept: document.getElementById('btn-request-accept'),
    btnRequestDecline: document.getElementById('btn-request-decline'),

    toast: document.getElementById('toast'),
  };

  let confirmCallback = null;

  // =========================================================
  // 持久化读写
  // =========================================================
  function getUrlLangOverride() {
    try {
      if (typeof window === 'undefined' || !window.location || !window.location.search) return null;
      const raw = new URLSearchParams(window.location.search).get('lang');
      return TTTI18n.matchSupportedLang(raw);
    } catch (_) {
      return null;
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(
        STORAGE_PREFS_KEY,
        JSON.stringify({
          lang: state.lang,
          langUserChosen: state.langUserChosen,
          theme: state.theme,
          themeVersion: THEME_PREF_VERSION,
          soundEnabled: state.soundEnabled,
          showCoords: state.showCoords,
          coachEnabled: state.coachEnabled,
          coachVoiceEnabled: state.coachVoiceEnabled,
          coachPersona: state.coachPersona,
          playerNames: state.playerNames,
          lanName: state.lan.myName,
          lanMarkPref: state.lan.hostMarkPref,
        })
      );
    } catch (_) {}
  }

  function loadPrefs() {
    state.lang = TTTI18n.detectBrowserLang();
    state.langUserChosen = false;
    try {
      const raw = localStorage.getItem(STORAGE_PREFS_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (data.lang && data.langUserChosen === true) {
          state.lang = TTTI18n.normalizeLang(data.lang);
          state.langUserChosen = true;
        }
        if (
          data.themeVersion >= THEME_PREF_VERSION &&
          data.theme &&
          ['wood', 'forest', 'ocean'].includes(data.theme)
        ) {
          state.theme = data.theme;
        }
        if (typeof data.soundEnabled === 'boolean') state.soundEnabled = data.soundEnabled;
        if (typeof data.showCoords === 'boolean') state.showCoords = data.showCoords;
        if (typeof data.coachEnabled === 'boolean') state.coachEnabled = data.coachEnabled;
        if (typeof data.coachVoiceEnabled === 'boolean') state.coachVoiceEnabled = data.coachVoiceEnabled;
        if (data.coachPersona === 'robot' || data.coachPersona === 'dino') {
          state.coachPersona = data.coachPersona;
        }
        if (data.playerNames && typeof data.playerNames.X === 'string' && typeof data.playerNames.O === 'string') {
          state.playerNames = {
            X: TTTI18n.isDefaultSideName(data.playerNames.X) ? '' : data.playerNames.X.trim(),
            O: TTTI18n.isDefaultSideName(data.playerNames.O) ? '' : data.playerNames.O.trim(),
          };
        }
        if (typeof data.lanName === 'string') state.lan.myName = data.lanName.trim().slice(0, 14);
        if (data.lanMarkPref === 'X' || data.lanMarkPref === 'O') state.lan.hostMarkPref = data.lanMarkPref;
      }
    } catch (_) {}

    const urlLang = getUrlLangOverride();
    if (urlLang) state.lang = urlLang;
  }

  function serializeMoves() {
    return state.engine.history.map((m) => m.index);
  }

  function saveGameState() {
    if (state.mode === 'lan') return;
    try {
      localStorage.setItem(
        STORAGE_GAME_KEY,
        JSON.stringify({
          variant: state.variant,
          mode: state.mode,
          aiLevel: state.aiLevel,
          humanMark: state.humanMark,
          timeMinutes: state.timeMinutes,
          remainingMs: state.remainingMs,
          moves: serializeMoves(),
          manualResult: state.engine.manualResult,
          scores: state.scores,
          scoreRecordedForGame: state.scoreRecordedForGame,
        })
      );
    } catch (_) {}
  }

  function loadGameState() {
    try {
      const raw = localStorage.getItem(STORAGE_GAME_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      state.variant = TTTEngine.normalizeVariant(data.variant);
      if (data.mode === 'pvp' || data.mode === 'ai' || data.mode === 'teach') state.mode = data.mode;
      if (['easy', 'medium', 'hard'].includes(data.aiLevel)) state.aiLevel = data.aiLevel;
      if (data.humanMark === 'X' || data.humanMark === 'O') state.humanMark = data.humanMark;
      if ([0, 1, 3, 5].includes(data.timeMinutes)) state.timeMinutes = data.timeMinutes;
      if (data.scores && typeof data.scores === 'object') {
        state.scores = {
          X: Math.max(0, Number(data.scores.X) || 0),
          O: Math.max(0, Number(data.scores.O) || 0),
          draw: Math.max(0, Number(data.scores.draw) || 0),
        };
      }
      state.scoreRecordedForGame = Boolean(data.scoreRecordedForGame);

      state.engine = new TTTEngine(state.variant);
      if (Array.isArray(data.moves)) {
        for (let i = 0; i < data.moves.length; i++) {
          if (!state.engine.makeMove(data.moves[i])) break;
        }
      }
      if (data.manualResult) state.engine.manualResult = data.manualResult;
      state.lastAnimatedPly = state.engine.history.length;

      if (state.timeMinutes > 0 && data.remainingMs) {
        state.remainingMs = {
          X: Math.max(0, Number(data.remainingMs.X) || state.timeMinutes * 60000),
          O: Math.max(0, Number(data.remainingMs.O) || state.timeMinutes * 60000),
        };
      } else {
        resetClocks(state.timeMinutes);
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  // =========================================================
  // 辅助工具
  // =========================================================
  function getDisplayName(mark) {
    const side = TTTI18n.sideName(mark);
    if (state.mode === 'lan') {
      if (mark === state.lan.myMark) return state.lan.myName || side;
      if (state.lan.peerName) return state.lan.peerName;
      return state.lan.phase === 'connected' ? side : t('waitingOpponent');
    }
    if (state.mode === 'teach' && mark !== state.humanMark) {
      return t('teachBotName');
    }
    if (state.mode === 'ai' && mark !== state.humanMark) {
      return t('aiDisplayName', { level: t(LEVEL_KEYS[state.aiLevel]) });
    }
    return state.playerNames[mark] || side;
  }

  function isHumanTurn() {
    if (state.engine.getGameStatus().isOver) return false;
    if (state.mode === 'pvp') return true;
    if (state.mode === 'lan') {
      return (
        lanIsReady() &&
        state.engine.turn === state.lan.myMark &&
        !state.lan.pendingOut &&
        !state.lan.pendingIn
      );
    }
    return state.engine.turn === state.humanMark && !state.aiThinking;
  }

  function getBottomMark() {
    if (state.mode === 'lan') return state.lan.myMark;
    if (state.mode === 'ai' || state.mode === 'teach') return state.humanMark;
    return 'X';
  }

  function formatClock(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function resetClocks(minutes) {
    stopClockLoop();
    state.timeMinutes = minutes;
    const ms = minutes * 60 * 1000;
    state.remainingMs = { X: ms, O: ms };
  }

  function stopClockLoop() {
    if (state.clockInterval) {
      clearInterval(state.clockInterval);
      state.clockInterval = null;
    }
  }

  function recordScoreIfNeeded() {
    if (state.scoreRecordedForGame) return;
    const status = state.engine.getGameStatus();
    if (!status.isOver) return;
    state.scoreRecordedForGame = true;
    if (status.winner === 'X') state.scores.X++;
    else if (status.winner === 'O') state.scores.O++;
    else state.scores.draw++;
  }

  function ensureClockRunning() {
    if (state.timeMinutes <= 0) {
      stopClockLoop();
      return;
    }
    if (state.mode === 'lan' && !lanIsReady()) {
      stopClockLoop();
      return;
    }
    if (state.engine.getGameStatus().isOver || state.engine.history.length === 0) {
      stopClockLoop();
      return;
    }
    if (state.clockInterval) return;

    state.lastClockTick = Date.now();
    state.clockInterval = setInterval(() => {
      const now = Date.now();
      const dt = now - state.lastClockTick;
      state.lastClockTick = now;

      const active = state.engine.turn;
      state.remainingMs[active] = Math.max(0, state.remainingMs[active] - dt);
      updateClockDisplays();

      if (state.remainingMs[active] <= 0) {
        if (state.mode === 'lan' && active !== state.lan.myMark) {
          state.lan.overdueMs += dt;
          if (state.lan.overdueMs < 2500) return;
        }
        stopClockLoop();
        cancelAI();
        state.engine.declareTimeout(active);
        recordScoreIfNeeded();
        state.gameOverShown = true;
        if (state.mode === 'lan') {
          lanSend({ t: 'timeout', mark: active });
          saveLanSession();
        }
        TTTSound.playWin();
        saveGameState();
        renderAll();
        showGameOverModal();
      }
    }, 200);
  }

  function updateClockDisplays() {
    const bottomMark = getBottomMark();
    const topMark = TTTEngine.otherPlayer(bottomMark);

    if (state.timeMinutes <= 0) {
      dom.clockTop.classList.add('hidden');
      dom.clockBottom.classList.add('hidden');
      return;
    }
    dom.clockTop.classList.remove('hidden');
    dom.clockBottom.classList.remove('hidden');

    dom.clockTop.textContent = formatClock(state.remainingMs[topMark]);
    dom.clockBottom.textContent = formatClock(state.remainingMs[bottomMark]);
    dom.clockTop.classList.toggle('low-time', state.remainingMs[topMark] <= 15000);
    dom.clockBottom.classList.toggle('low-time', state.remainingMs[bottomMark] <= 15000);
  }

  function cancelAI() {
    state.aiRequestToken++;
    state.aiThinking = false;
  }

  function refreshTeachingRadar() {
    if (
      state.mode === 'teach' &&
      isHumanTurn() &&
      typeof TTTCoach !== 'undefined' &&
      TTTCoach.analyzeBoardForTeaching
    ) {
      state.teachRadar = TTTCoach.analyzeBoardForTeaching(state.engine);
    } else {
      state.teachRadar = null;
    }
  }

  // =========================================================
  // 渲染棋盘、胜利连线、棋手栏与战绩
  // =========================================================
  function renderWinLine() {
    if (!dom.winLineSvg) return;
    const status = state.engine.getGameStatus();
    if (!status.isOver || !status.winLine || status.winLine.length < 2) {
      dom.winLineSvg.innerHTML = '';
      return;
    }
    const line = status.winLine;
    const first = line[0];
    const last = line[line.length - 1];
    const size = state.engine.size;

    const r1 = Math.floor(first / size);
    const c1 = first % size;
    const r2 = Math.floor(last / size);
    const c2 = last % size;

    // 计算百分比中心点（考虑棋盘内边距和格间间隙，精确对齐格心）
    const padPct = size === 3 ? 3.2 : 2.6;
    const span = 100 - padPct * 2;
    const step = span / size;
    const x1 = padPct + (c1 + 0.5) * step;
    const y1 = padPct + (r1 + 0.5) * step;
    const x2 = padPct + (c2 + 0.5) * step;
    const y2 = padPct + (r2 + 0.5) * step;

    dom.winLineSvg.innerHTML = `<line class="win-strike-line" x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}"/>`;
  }

  function renderBoard() {
    const engine = state.engine;
    const size = engine.size;
    const total = size * size;
    const status = engine.getGameStatus();
    const canInteract = isHumanTurn();
    const lastMove = engine.history.length > 0 ? engine.history[engine.history.length - 1] : null;
    const winSet = new Set(status.winLine || []);
    const expiringCell = !status.isOver ? engine.getExpiringCell(engine.turn) : -1;
    const radarCells = state.mode === 'teach' && state.teachRadar ? state.teachRadar.cells : null;

    dom.boardGrid.className = `board-grid grid-${size}`;

    const frag = document.createDocumentFragment();
    for (let i = 0; i < total; i++) {
      const r = Math.floor(i / size);
      const c = i % size;
      const cellVal = engine.board[i];
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'ttt-cell' + ((r + c) % 2 === 1 ? ' alt-tile' : '');
      cell.dataset.index = String(i);
      cell.setAttribute('role', 'gridcell');
      cell.setAttribute('aria-label', TTTEngine.indexToCoord(i, size));

      if (lastMove && lastMove.index === i) cell.classList.add('last-move');
      if (winSet.has(i)) cell.classList.add('win-cell');
      if (state.hintInfo && state.hintInfo.index === i) cell.classList.add('hint-cell');

      // 坐标角标
      const coordSpan = document.createElement('span');
      coordSpan.className = 'cell-coord';
      coordSpan.textContent = TTTEngine.indexToCoord(i, size);
      cell.appendChild(coordSpan);

      if (cellVal) {
        const markWrap = document.createElement('div');
        const shouldPop = lastMove && lastMove.index === i && lastMove.ply > state.lastAnimatedPly;
        markWrap.className = 'ttt-mark-wrap' + (shouldPop ? ' pop-in' : '');
        markWrap.innerHTML = TTTMarks.buildMarkSVG(cellVal);
        cell.appendChild(markWrap);

        // 三子消消乐：顺序编号与即将消失提示
        if (engine.maxMarks > 0) {
          const order = engine.getMarkOrder(i);
          if (order > 0) {
            const ordEl = document.createElement('span');
            ordEl.className = 'cell-order';
            ordEl.textContent = String(order);
            cell.appendChild(ordEl);
          }
          if (i === expiringCell) {
            cell.classList.add('is-expiring');
            const expBadge = document.createElement('span');
            expBadge.className = 'expire-badge';
            expBadge.textContent = '⏳';
            expBadge.title = t('expiringHint');
            cell.appendChild(expBadge);
          }
        }

        // 助教纯图标角标（仅显示在我方/同屏最新一步）
        if (
          state.coachEnabled &&
          state.coachEval &&
          state.coachEval.showBoardBadge !== false &&
          state.coachEval.index === i &&
          cellVal === state.coachEval.player
        ) {
          const formatted = TTTI18n.formatCoachEval(
            state.coachEval,
            getDisplayName(state.coachEval.player)
          );
          if (formatted) {
            const coachBadge = document.createElement('span');
            coachBadge.className = `cell-coach-badge tier-${formatted.tier}`;
            coachBadge.textContent = formatted.icon;
            coachBadge.title = `${formatted.badge} · ${formatted.comment}`;
            coachBadge.setAttribute('aria-label', formatted.badge);
            cell.appendChild(coachBadge);
          }
        }
      } else {
        if (canInteract) {
          cell.classList.add('clickable');
          const ghost = document.createElement('div');
          ghost.className = 'ttt-ghost-preview';
          ghost.innerHTML = TTTMarks.buildMarkSVG(engine.turn);
          cell.appendChild(ghost);
        }

        // 教学对战实时全盘安全雷达
        const radar = radarCells ? radarCells.get(i) : null;
        if (radar && radar.level !== 'neutral') {
          cell.classList.add(`teach-${radar.level}`);
          cell.title =
            radar.level === 'win'
              ? t('teachCellWinTitle')
              : radar.level === 'good'
                ? t('teachCellGoodTitle')
                : t('teachCellDangerTitle');
          const mark = document.createElement('span');
          mark.className = `teach-sq-mark mark-${radar.level}`;
          mark.textContent = radar.level === 'danger' ? '⚠️' : '★';
          mark.setAttribute('aria-hidden', 'true');
          cell.appendChild(mark);
        }
      }

      frag.appendChild(cell);
    }

    state.lastAnimatedPly = engine.history.length;
    dom.boardGrid.innerHTML = '';
    dom.boardGrid.appendChild(frag);
    renderWinLine();
  }

  function calcInputWidthCss(text) {
    let units = 0;
    for (const ch of text) {
      units += /[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef]/.test(ch) ? 1.06 : 0.64;
    }
    const em = Math.min(16, Math.max(3.4, units + 0.95));
    return `${em.toFixed(2)}em`;
  }

  function renderPlayerBars() {
    const bottomMark = getBottomMark();
    const topMark = TTTEngine.otherPlayer(bottomMark);
    const status = state.engine.getGameStatus();

    function fillSlot(mark, refs) {
      const isTurn =
        !status.isOver &&
        state.engine.turn === mark &&
        (state.mode !== 'lan' || lanIsReady());
      const isAI = (state.mode === 'ai' || state.mode === 'teach') && mark !== state.humanMark;

      refs.bar.classList.toggle('active-turn', isTurn);
      refs.avatar.innerHTML = TTTMarks.buildMarkSVG(mark);
      refs.sideBadge.textContent = TTTI18n.sideName(mark);
      refs.sideBadge.className = `side-badge badge-${mark.toLowerCase()}`;

      const displayName = getDisplayName(mark);
      if (document.activeElement !== refs.name) {
        refs.name.value = displayName;
      }
      refs.name.style.width = calcInputWidthCss(refs.name.value || displayName);
      const isRemote = state.mode === 'lan' && mark !== state.lan.myMark;
      refs.name.disabled = isAI || isRemote;
      refs.name.dataset.mark = mark;

      if (isAI && state.aiThinking) refs.turnPill.textContent = t('turnAiThinking');
      else if (isRemote) refs.turnPill.textContent = t('turnPeerThinking');
      else refs.turnPill.textContent = state.mode === 'lan' ? t('turnYours') : t('turnNow');

      const count = state.engine.getMarkCount(mark);
      if (state.engine.maxMarks > 0) {
        const isExpiringNow = isTurn && state.engine.getExpiringCell(mark) !== -1;
        let pips = '<span class="mark-pip-group">';
        for (let k = 0; k < state.engine.maxMarks; k++) {
          const filled = k < count;
          const expCls = isExpiringNow && k === 0 ? ' expiring' : '';
          pips += `<span class="mark-pip${filled ? ' filled-' + mark.toLowerCase() : ''}${expCls}"></span>`;
        }
        pips += '</span>';
        const label = `<span>${t('marksCountMax', { n: count, max: state.engine.maxMarks })}</span>`;
        const expTag = isExpiringNow ? `<span class="expiring-pill">⏳ ${t('expiringHint')}</span>` : '';
        refs.marks.innerHTML = pips + label + expTag;
      } else {
        refs.marks.textContent = t('marksCount', { n: count });
      }
    }

    fillSlot(topMark, {
      bar: dom.barTop,
      avatar: dom.avatarTop,
      name: dom.nameTop,
      sideBadge: dom.sideBadgeTop,
      turnPill: dom.turnPillTop,
      marks: dom.marksTop,
    });

    fillSlot(bottomMark, {
      bar: dom.barBottom,
      avatar: dom.avatarBottom,
      name: dom.nameBottom,
      sideBadge: dom.sideBadgeBottom,
      turnPill: dom.turnPillBottom,
      marks: dom.marksBottom,
    });

    updateClockDisplays();
  }

  function renderScoreboard() {
    if (dom.scoreX) dom.scoreX.textContent = String(state.scores.X);
    if (dom.scoreDraw) dom.scoreDraw.textContent = String(state.scores.draw);
    if (dom.scoreO) dom.scoreO.textContent = String(state.scores.O);
  }

  function renderStatusCard() {
    const status = state.engine.getGameStatus();
    const turnMark = state.engine.turn;
    const turnName = getDisplayName(turnMark);

    const completedRounds = Math.ceil(state.engine.history.length / 2);
    dom.roundCounter.textContent = status.isOver
      ? t('roundTotal', { n: completedRounds })
      : t('roundNum', { n: state.engine.fullMoveNumber });
    dom.statusCard.classList.remove('is-over');

    if (status.isOver) {
      dom.statusCard.classList.add('is-over');
      dom.statusTitle.textContent = status.winner
        ? t('statusWinnerTitle', { name: getDisplayName(status.winner) })
        : t('statusDrawTitle');
      dom.statusTip.textContent = TTTI18n.formatGameReason(status, getDisplayName);
      return;
    }

    if (state.mode === 'lan' && !lanIsReady()) {
      const ph = state.lan.phase;
      if (ph === 'connected') {
        dom.statusTitle.textContent = t('lanStatusSyncTitle');
        dom.statusTip.textContent = t('lanStatusSyncTip');
      } else if (ph === 'reconnecting') {
        const roomLabel = state.lan.roomCode ? ` ${TTTLAN.formatRoomCode(state.lan.roomCode)}` : '';
        dom.statusTitle.textContent = t('lanStatusWaitTitle', { code: roomLabel });
        dom.statusTip.textContent =
          navigator.onLine === false
            ? t('lanStatusOfflineTip')
            : t('lanStatusGuardTip', { code: roomLabel });
      } else if (ph === 'disconnected') {
        dom.statusTitle.textContent = t('lanStatusDiscTitle');
        dom.statusTip.textContent = t('lanStatusDiscTip');
      } else if (ph === 'hosting' || ph === 'joining') {
        const formatted = state.lan.roomCode ? TTTLAN.formatRoomCode(state.lan.roomCode) : '';
        dom.statusTitle.textContent =
          state.lan.method === 'room' && formatted
            ? t('lanStatusHostingRoomTitle', { code: formatted })
            : t('lanStatusConnectingTitle');
        dom.statusTip.textContent =
          state.lan.method === 'room'
            ? ph === 'hosting'
              ? t('lanStatusHostingRoomTip', { code: formatted })
              : t('lanStatusJoiningRoomTip', { code: formatted })
            : t('lanStatusManualTip');
      } else {
        dom.statusTitle.textContent = t('lanStatusIdleTitle');
        dom.statusTip.textContent = t('lanStatusIdleTip');
      }
      return;
    }

    if (state.aiThinking) {
      dom.statusTitle.textContent = t('statusAiThinking', { name: turnName });
      dom.statusTip.textContent = t('statusAiThinkingTip');
      return;
    }

    dom.statusTitle.textContent = t('statusTurn', { name: turnName });

    if (state.mode === 'lan') {
      if (state.lan.pendingOut) {
        dom.statusTip.textContent = t('statusPendingSent', { ask: getLanReqText(state.lan.pendingOut).ask });
        return;
      }
      if (turnMark !== state.lan.myMark) {
        const last = state.engine.history[state.engine.history.length - 1];
        dom.statusTip.textContent = last
          ? t('statusYouMovedWaiting', { move: TTTI18n.formatMove(last) })
          : t('statusWaitingPeerMove');
        return;
      }
    }

    if (state.hintInfo) {
      dom.statusTip.textContent = TTTI18n.formatHint(state.hintInfo);
    } else if (state.engine.history.length === 0) {
      const startKey =
        state.variant === 'infinity'
          ? 'statusStartInfinity'
          : state.variant === 'grid4'
            ? 'statusStartGrid4'
            : 'statusStartClassic';
      dom.statusTip.textContent = t(startKey);
    } else {
      const last = state.engine.history[state.engine.history.length - 1];
      dom.statusTip.textContent = t('statusLastMove', {
        name: getDisplayName(last.player),
        move: TTTI18n.formatMove(last),
      });
    }
  }

  let lastHistorySignature = '';

  function scrollHistoryToBottom() {
    const box = dom.moveHistory;
    if (!box) return;
    requestAnimationFrame(() => {
      if (typeof box.scrollTo === 'function') {
        box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
      } else {
        box.scrollTop = box.scrollHeight;
      }
    });
  }

  function renderHistory() {
    const history = state.engine.history;
    const last = history.length > 0 ? history[history.length - 1] : null;
    const sig = `${state.lang}|${state.variant}|${history.length}|${last ? last.index : 'empty'}`;
    const changed = sig !== lastHistorySignature;

    dom.moveCountBadge.textContent = t('moveCount', { n: history.length });
    if (!changed) return;
    lastHistorySignature = sig;

    if (history.length === 0) {
      dom.moveHistory.innerHTML = `<div class="history-empty">${t('historyEmpty')}</div>`;
      return;
    }

    const frag = document.createDocumentFragment();
    for (let i = 0; i < history.length; i += 2) {
      const xMove = history[i];
      const oMove = history[i + 1] || null;
      const xText = TTTI18n.formatMove(xMove);
      const oText = oMove ? TTTI18n.formatMove(oMove) : '';

      const row = document.createElement('div');
      row.className = 'history-row';

      const num = document.createElement('span');
      num.className = 'history-num';
      num.textContent = `${xMove.moveNumber}.`;

      const xCell = document.createElement('span');
      xCell.className = 'history-cell' + (i === history.length - 1 ? ' latest' : '');
      xCell.textContent = xText;
      xCell.title = xText;

      const oCell = document.createElement('span');
      oCell.className = 'history-cell' + (oMove && i + 1 === history.length - 1 ? ' latest' : '');
      oCell.textContent = oText;
      if (oMove) oCell.title = oText;

      row.appendChild(num);
      row.appendChild(xCell);
      row.appendChild(oCell);
      frag.appendChild(row);
    }

    dom.moveHistory.innerHTML = '';
    dom.moveHistory.appendChild(frag);
    scrollHistoryToBottom();
  }

  // =========================================================
  // 3D 虚拟助教（🤖 机甲机器人 / 🦖 萌萌小恐龙）与配音队列
  // =========================================================
  let coach3D = null;

  function stopCoachSpeech() {
    if (coach3D) coach3D.stopVoice();
  }

  function speakCoachLine(text, tier, opts) {
    const options = opts || {};
    const withSfx = Boolean(options.withSfx);
    const interrupt = Boolean(options.interrupt);
    if (!state.coachEnabled || !text) return;

    const isBusy = Boolean(coach3D && coach3D.voice && coach3D.voice.busy);
    if (interrupt) stopCoachSpeech();

    if (
      withSfx &&
      (interrupt || !isBusy) &&
      state.soundEnabled &&
      typeof TTTSound !== 'undefined' &&
      TTTSound.playCoachSFX
    ) {
      TTTSound.playCoachSFX(tier || 'good');
    }

    if (!state.coachVoiceEnabled || !coach3D) return;
    coach3D.speak(text, {
      lang: state.lang,
      tier: tier || 'good',
      persona: state.coachPersona,
      interrupt,
    });
  }

  function getCoachSpokenPayload() {
    if (!state.coachEnabled) return null;
    if (!state.coachEval) return { text: t('coachIdle'), tier: 'idle' };
    const ev = state.coachEval;
    const formatted = TTTI18n.formatCoachEval(ev, getDisplayName(ev.player));
    if (!formatted) return null;
    return { text: formatted.comment, tier: formatted.tier };
  }

  function handleCoachPoke() {
    if (!state.coachEnabled) return;
    const seed =
      typeof TTTCoach !== 'undefined' && TTTCoach.pickFreshSeed
        ? TTTCoach.pickFreshSeed('poke', 5)
        : state.coachPokeCount;
    state.coachPokeCount++;
    const line = TTTI18n.getCoachPokeLine(seed);
    dom.coachComment.textContent = line;
    speakCoachLine(line, 'poke', { withSfx: true, interrupt: true });
  }

  function renderCoachVoiceButton() {
    if (!dom.btnCoachVoice) return;
    const active = state.coachVoiceEnabled;
    dom.btnCoachVoice.classList.toggle('is-muted', !active);
    dom.btnCoachVoice.setAttribute('aria-pressed', active ? 'true' : 'false');
    if (dom.coachVoiceIcon) dom.coachVoiceIcon.textContent = active ? '🔊' : '🔇';
    if (dom.coachVoiceLabel) {
      dom.coachVoiceLabel.textContent = active ? t('coachVoiceOn') : t('coachVoiceOff');
    }
  }

  function renderCoachCard(animateAvatar, speakNow) {
    if (!dom.coachCard) return;
    dom.coachCard.classList.remove(
      'coach-off',
      'tier-brilliant',
      'tier-excellent',
      'tier-good',
      'tier-inaccuracy',
      'tier-blunder'
    );
    dom.coachMoodPill.classList.remove(
      'tier-brilliant',
      'tier-excellent',
      'tier-good',
      'tier-inaccuracy',
      'tier-blunder'
    );

    if (dom.toggleCoach) dom.toggleCoach.checked = state.coachEnabled;
    dom.coachCard.classList.toggle('persona-dino', state.coachPersona === 'dino');
    if (dom.coachPersonaSwitcher) {
      dom.coachPersonaSwitcher.querySelectorAll('.persona-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.persona === state.coachPersona);
      });
    }
    renderCoachVoiceButton();
    if (coach3D) coach3D.setVoiceEnabled(state.coachEnabled && state.coachVoiceEnabled);

    if (!state.coachEnabled) {
      dom.coachCard.classList.add('coach-off');
      dom.coachMoodPill.classList.add('hidden');
      dom.coachComment.textContent = t('coachOffHint');
      stopCoachSpeech();
      if (coach3D) coach3D.setMood('sleeping', false);
      return;
    }

    const ev = state.coachEval;
    if (!ev) {
      dom.coachMoodPill.classList.add('hidden');
      dom.coachComment.textContent = t('coachIdle');
      if (coach3D) coach3D.setMood('idle', false);
      return;
    }

    const formatted = TTTI18n.formatCoachEval(ev, getDisplayName(ev.player));
    if (!formatted) return;

    dom.coachCard.classList.add(`tier-${formatted.tier}`);
    if (coach3D) {
      if (typeof ev.row === 'number' && typeof ev.col === 'number') {
        coach3D.lookAtCell(ev.row, ev.col, state.engine.size);
      }
      coach3D.setMood(formatted.tier, Boolean(animateAvatar));
    }

    dom.coachMoodPill.textContent = formatted.badge;
    dom.coachMoodPill.classList.add(`tier-${formatted.tier}`);
    dom.coachMoodPill.classList.remove('hidden');
    dom.coachComment.textContent = formatted.comment;

    if (speakNow) {
      speakCoachLine(formatted.comment, formatted.tier, { withSfx: true, interrupt: false });
    }
  }

  function clearCoachEval() {
    state.coachToken++;
    state.coachEval = null;
    stopCoachSpeech();
  }

  function getCoachPerspectivePlayer() {
    if (state.mode === 'ai' || state.mode === 'teach') return state.humanMark;
    if (state.mode === 'lan') return state.lan.myMark;
    return null;
  }

  function scheduleCoachEvaluation(moveRecord) {
    if (!state.coachEnabled || !moveRecord || typeof TTTCoach === 'undefined') return;
    if (coach3D) {
      coach3D.lookAtCell(moveRecord.row, moveRecord.col, state.engine.size);
    }

    const perspectivePlayer = getCoachPerspectivePlayer();
    const resetToken = state.coachToken;
    const evalSnapshot = state.engine.clone();

    setTimeout(() => {
      if (resetToken !== state.coachToken || !state.coachEnabled) return;
      const ev = TTTCoach.evaluateMove(evalSnapshot, moveRecord, { perspectivePlayer });
      if (resetToken !== state.coachToken || !state.coachEnabled || !ev) return;
      state.coachEval = ev;
      renderBoard();
      renderCoachCard(true, true);
    }, 55);
  }

  function renderTeachStatus() {
    if (!dom.teachStatusLine || state.mode !== 'teach') return;
    if (!state.teachRadar || !state.teachRadar.summary) {
      dom.teachStatusLine.textContent = t('teachTipIdle');
      return;
    }
    const s = state.teachRadar.summary;
    if (s.kind === 'win') dom.teachStatusLine.textContent = t('teachSummaryWin');
    else if (s.kind === 'block') dom.teachStatusLine.textContent = t('teachSummaryBlock');
    else if (s.kind === 'fork') dom.teachStatusLine.textContent = t('teachSummaryFork');
    else if (s.kind === 'allDanger') dom.teachStatusLine.textContent = t('teachSummaryAllDanger');
    else if (s.kind === 'mixed') {
      dom.teachStatusLine.textContent = t('teachSummaryMixed', { good: s.goodCount, danger: s.dangerCount });
    } else if (s.kind === 'good') {
      dom.teachStatusLine.textContent = t('teachSummaryGood', { good: s.goodCount });
    } else {
      dom.teachStatusLine.textContent = t('teachTipIdle');
    }
  }

  function renderControls() {
    const status = state.engine.getGameStatus();
    const isBot = state.mode === 'ai' || state.mode === 'teach';
    const canUndo =
      state.engine.history.length > 0 &&
      !(isBot && state.engine.history.length === 1 && state.humanMark === 'O' && !status.isOver);

    dom.btnUndo.disabled = !canUndo;
    dom.btnUndo.title = '';
    dom.btnHint.disabled = status.isOver || state.aiThinking || !isHumanTurn();
    dom.btnSwap.disabled = false;
    dom.btnDraw.disabled = status.isOver || state.engine.history.length === 0;
    dom.btnResign.disabled = status.isOver;
    dom.btnRestart.disabled = false;

    const isLan = state.mode === 'lan';
    const lanLockedSettings = isLan && state.lan.phase !== 'idle' && state.lan.phase !== 'disconnected';
    dom.lanOptions.classList.toggle('hidden', !isLan);
    dom.variantSwitcher.classList.toggle('disabled', lanLockedSettings);
    dom.timerSwitcher.classList.toggle('disabled', lanLockedSettings);

    if (isLan) {
      const ready = lanIsReady();
      const busy = Boolean(state.lan.pendingOut || state.lan.pendingIn);
      const undoLocked = isLanUndoLockedHere();
      dom.btnUndo.disabled = !ready || busy || state.engine.history.length === 0 || undoLocked;
      dom.btnUndo.title = undoLocked ? t('undoLimitTitle') : '';
      dom.btnSwap.disabled = !ready || busy;
      dom.btnDraw.disabled = !ready || busy || status.isOver || state.engine.history.length === 0;
      dom.btnResign.disabled = !ready || status.isOver;
      dom.btnRestart.disabled = busy || (state.lan.phase === 'connected' && !ready);
    }

    dom.aiOptions.classList.toggle('hidden', state.mode !== 'ai');
    if (dom.teachOptions) dom.teachOptions.classList.toggle('hidden', state.mode !== 'teach');
    renderTeachStatus();

    dom.variantSwitcher.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.variant === state.variant);
    });
    dom.modeSwitcher.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === state.mode);
    });
    dom.difficultySwitcher.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.level === state.aiLevel);
    });
    dom.humanMarkSwitcher.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mark === state.humanMark);
    });
    dom.timerSwitcher.querySelectorAll('.seg-btn').forEach((btn) => {
      const mins = Number(btn.dataset.minutes);
      btn.classList.toggle('active', mins === state.timeMinutes);
      if (mins > 0) btn.textContent = t('timerMin', { n: mins });
    });

    if (dom.langSwitcher) dom.langSwitcher.value = state.lang;
    dom.toggleCoords.checked = state.showCoords;
    document.body.classList.toggle('hide-coords', !state.showCoords);
    document.body.dataset.theme = state.theme;

    document.querySelectorAll('.theme-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.themeChoice === state.theme);
    });

    dom.soundIcon.textContent = state.soundEnabled ? '🔊' : '🔇';
    dom.soundLabel.textContent = state.soundEnabled ? t('soundOn') : t('soundOff');
    TTTSound.setEnabled(state.soundEnabled);
  }

  function renderAll() {
    refreshTeachingRadar();
    renderBoard();
    renderPlayerBars();
    renderScoreboard();
    renderStatusCard();
    renderCoachCard(false);
    renderHistory();
    renderControls();
    renderLanPanel();
  }

  // =========================================================
  // 落子执行与 AI 思考调度
  // =========================================================
  function commitMove(index, fromRemote) {
    if (state.engine.board[index] !== null || state.engine.getGameStatus().isOver) return false;

    const rec = state.engine.makeMove(index);
    if (!rec) return false;

    if (state.mode === 'lan') {
      state.lan.overdueMs = 0;
      if (!fromRemote) {
        lanSend({
          t: 'move',
          i: index,
          ply: state.engine.history.length - 1,
          rem: state.remainingMs[rec.player],
        });
      }
      saveLanSession();
    }

    state.hintInfo = null;

    const status = state.engine.getGameStatus();
    if (status.isOver) {
      recordScoreIfNeeded();
      if (status.winner) TTTSound.playWin();
      else TTTSound.playDraw();
    } else {
      TTTSound.playPlace(rec.player);
      if (rec.vanished !== null) {
        setTimeout(() => TTTSound.playVanish(), 65);
      }
    }

    ensureClockRunning();
    saveGameState();
    renderAll();
    scheduleCoachEvaluation(rec);

    if (status.isOver) {
      stopClockLoop();
      if (!state.gameOverShown) {
        state.gameOverShown = true;
        setTimeout(showGameOverModal, 420);
      }
    } else {
      maybeTriggerAI();
    }
    return true;
  }

  function maybeTriggerAI() {
    if (state.mode !== 'ai' && state.mode !== 'teach') return;
    if (state.engine.getGameStatus().isOver) return;
    if (state.engine.turn === state.humanMark) return;

    const token = ++state.aiRequestToken;
    state.aiThinking = true;
    renderPlayerBars();
    renderStatusCard();
    renderControls();

    const botLevel = state.mode === 'teach' ? 'easy' : state.aiLevel;
    const delay = botLevel === 'easy' ? 420 : 440;
    setTimeout(() => {
      if (token !== state.aiRequestToken) return;
      const best = TTTAI.findBestMove(state.engine, botLevel);
      if (token !== state.aiRequestToken) return;

      state.aiThinking = false;
      if (best === null || best === undefined) {
        renderAll();
        return;
      }
      commitMove(best, false);
    }, delay);
  }

  // =========================================================
  // 弹窗：对局结束 & 确认弹窗
  // =========================================================
  function showGameOverModal() {
    const status = state.engine.getGameStatus();
    if (!status.isOver) return;

    if (status.winner) {
      const isMeWin =
        state.mode === 'lan'
          ? status.winner === state.lan.myMark
          : state.mode === 'ai' || state.mode === 'teach'
            ? status.winner === state.humanMark
            : true;
      dom.gameoverEmoji.textContent = isMeWin ? '🏆' : '💪';
      dom.gameoverTitle.textContent = t('gameoverWinHeadline', { name: getDisplayName(status.winner) });
    } else {
      dom.gameoverEmoji.textContent = '🤝';
      dom.gameoverTitle.textContent = t('gameoverDrawHeadline');
    }

    dom.gameoverReason.textContent = TTTI18n.formatGameReason(status, getDisplayName);
    dom.gameoverStats.innerHTML = `
      <span>${t('gameoverStatMoves', { n: state.engine.history.length })}</span>
      <span>${t('gameoverStatVariant', { variant: TTTI18n.variantName(state.variant) })}</span>
    `;
    const lanLive = lanIsReady();
    dom.btnGameoverSwap.classList.toggle('hidden', !lanLive);
    dom.btnGameoverAgain.textContent = lanLive ? t('btnInviteAgain') : t('btnPlayAgain');
    dom.gameoverModal.classList.remove('hidden');
  }

  function openConfirmModal(title, message, onConfirm) {
    dom.confirmTitle.textContent = title;
    dom.confirmMessage.textContent = message;
    confirmCallback = onConfirm;
    dom.confirmModal.classList.remove('hidden');
  }

  function closeConfirmModal() {
    dom.confirmModal.classList.add('hidden');
    confirmCallback = null;
  }

  // =========================================================
  // 控制按钮逻辑
  // =========================================================
  function startNewGame() {
    cancelAI();
    stopClockLoop();
    state.engine.reset(state.variant);
    state.hintInfo = null;
    state.gameOverShown = false;
    state.scoreRecordedForGame = false;
    state.lastAnimatedPly = 0;
    clearCoachEval();
    resetClocks(state.timeMinutes);

    if (state.mode === 'lan') {
      state.lan.resumable = false;
    }

    dom.gameoverModal.classList.add('hidden');
    saveGameState();
    renderAll();
    maybeTriggerAI();
  }

  function handleUndo() {
    if (state.mode === 'lan') {
      if (lanIsReady() && state.engine.history.length > 0) sendLanRequest('undo');
      return;
    }
    if (state.engine.history.length === 0) return;

    cancelAI();
    state.hintInfo = null;
    state.gameOverShown = false;
    clearCoachEval();
    dom.gameoverModal.classList.add('hidden');

    if (state.mode === 'ai' || state.mode === 'teach') {
      const currentTurn = state.engine.turn;
      if (currentTurn === state.humanMark && state.engine.history.length >= 2) {
        state.engine.undoMove();
        state.engine.undoMove();
      } else {
        state.engine.undoMove();
      }
    } else {
      state.engine.undoMove();
    }
    state.lastAnimatedPly = state.engine.history.length;

    TTTSound.playMove();
    ensureClockRunning();
    saveGameState();
    renderAll();
  }

  function handleHint() {
    if (!isHumanTurn()) return;
    const best = TTTAI.findBestMove(state.engine, 'hint');
    if (best === null || best === undefined) return;
    state.hintInfo = TTTAI.analyzeHint(state.engine, best);
    TTTSound.playChime();
    renderBoard();
    renderStatusCard();
  }

  function handleSwapSides() {
    if (state.mode === 'lan') {
      if (!lanIsReady() || state.lan.pendingOut || state.lan.pendingIn) return;
      if (state.engine.history.length === 0 || state.engine.getGameStatus().isOver) {
        sendLanRequest('rematch_swap');
      } else {
        openConfirmModal(t('confirmLanSwapTitle'), t('confirmLanSwapMsg'), () =>
          sendLanRequest('rematch_swap')
        );
      }
      return;
    }

    const doSwap = () => {
      if (state.mode === 'ai' || state.mode === 'teach') {
        state.humanMark = TTTEngine.otherPlayer(state.humanMark);
      } else {
        const tmp = state.playerNames.X;
        state.playerNames.X = state.playerNames.O;
        state.playerNames.O = tmp;
        savePrefs();
      }
      TTTSound.playSwap();
      showToast(t('toastSwappedLocal'), 'ok');
      startNewGame();
    };

    if (state.engine.history.length > 0 && !state.engine.getGameStatus().isOver) {
      openConfirmModal(t('confirmSwitchMarkTitle'), t('confirmSwitchMarkMsg'), doSwap);
    } else {
      doSwap();
    }
  }

  // =========================================================
  // 零服务端联机对战（6 位数字房间号 + 离线连接码）
  // =========================================================
  const LAN_REQ_KEYS = {
    undo: { ask: 'reqUndoAsk', title: 'reqUndoTitle', msg: 'reqUndoMsg', ok: 'reqUndoOk', no: 'reqUndoNo' },
    draw: { ask: 'reqDrawAsk', title: 'reqDrawTitle', msg: 'reqDrawMsg', ok: 'reqDrawOk', no: 'reqDrawNo' },
    rematch: { ask: 'reqRematchAsk', title: 'reqRematchTitle', msg: 'reqRematchMsg', ok: 'reqRematchOk', no: 'reqRematchNo' },
    rematch_swap: { ask: 'reqSwapAsk', title: 'reqSwapTitle', msg: 'reqSwapMsg', ok: 'reqSwapOk', no: 'reqSwapNo' },
  };

  function getLanReqText(kind) {
    const k = LAN_REQ_KEYS[kind];
    if (!k) return null;
    return {
      ask: t(k.ask),
      title: t(k.title),
      msg: (name) => t(k.msg, { name }),
      ok: t(k.ok),
      no: t(k.no),
    };
  }

  function lanPeerMark() {
    return TTTEngine.otherPlayer(state.lan.myMark);
  }

  function lanIsReady() {
    return state.mode === 'lan' && state.lan.phase === 'connected' && state.lan.ready;
  }

  function lanSend(obj) {
    return state.lan.conn ? state.lan.conn.send(obj) : false;
  }

  function cleanName(raw, fallback) {
    const s = String(raw || '').trim().slice(0, 12);
    return s || fallback;
  }

  let toastTimer = null;
  function showToast(text, kind) {
    dom.toast.textContent = text;
    dom.toast.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => dom.toast.classList.remove('show'), 2800);
  }

  function saveLanSession() {
    if (
      state.mode !== 'lan' ||
      state.lan.method !== 'room' ||
      state.lan.roomCode.length !== 6 ||
      !state.lan.everConnected
    ) {
      return;
    }
    try {
      sessionStorage.setItem(
        STORAGE_LAN_SESSION_KEY,
        JSON.stringify({
          savedAt: Date.now(),
          roomCode: state.lan.roomCode,
          isHost: state.lan.isHost,
          variant: state.variant,
          myMark: state.lan.myMark,
          myName: state.lan.myName,
          peerName: state.lan.peerName,
          timeMinutes: state.timeMinutes,
          remainingMs: { X: state.remainingMs.X, O: state.remainingMs.O },
          moves: serializeMoves(),
          manualResult: state.engine.manualResult,
          scores: state.scores,
          undoDeclinedCounts: state.lan.undoDeclinedCounts,
          peerUndoDeclinedCounts: state.lan.peerUndoDeclinedCounts,
        })
      );
    } catch (_) {}
  }

  function clearLanSession() {
    try {
      sessionStorage.removeItem(STORAGE_LAN_SESSION_KEY);
    } catch (_) {}
  }

  function restoreLanSessionOnInit() {
    try {
      const raw = sessionStorage.getItem(STORAGE_LAN_SESSION_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!data || !data.savedAt || Date.now() - data.savedAt > LAN_SESSION_TTL_MS) {
        clearLanSession();
        return false;
      }
      const code = TTTLAN.normalizeRoomCode(data.roomCode);
      if (code.length !== 6) {
        clearLanSession();
        return false;
      }

      state.mode = 'lan';
      state.variant = TTTEngine.normalizeVariant(data.variant);
      state.lan.method = 'room';
      state.lan.roomCode = code;
      state.lan.isHost = Boolean(data.isHost);
      state.lan.myMark = data.myMark === 'O' ? 'O' : 'X';
      state.lan.myName = cleanName(data.myName, '');
      state.lan.peerName = cleanName(data.peerName, '');
      state.lan.everConnected = true;

      const mins = [0, 1, 3, 5].includes(Number(data.timeMinutes)) ? Number(data.timeMinutes) : 0;
      resetClocks(mins);
      if (mins > 0 && data.remainingMs) {
        state.remainingMs = {
          X: Math.max(0, Number(data.remainingMs.X) || 0),
          O: Math.max(0, Number(data.remainingMs.O) || 0),
        };
      }

      const eng = new TTTEngine(state.variant);
      if (Array.isArray(data.moves)) {
        for (let i = 0; i < data.moves.length; i++) {
          if (!eng.makeMove(data.moves[i])) break;
        }
      }
      if (data.manualResult) eng.manualResult = data.manualResult;
      state.engine = eng;
      state.lastAnimatedPly = eng.history.length;
      if (data.scores && typeof data.scores === 'object') {
        state.scores = {
          X: Math.max(0, Number(data.scores.X) || 0),
          O: Math.max(0, Number(data.scores.O) || 0),
          draw: Math.max(0, Number(data.scores.draw) || 0),
        };
      }
      state.lan.undoDeclinedCounts =
        data.undoDeclinedCounts && typeof data.undoDeclinedCounts === 'object'
          ? Object.assign(Object.create(null), data.undoDeclinedCounts)
          : Object.create(null);
      state.lan.peerUndoDeclinedCounts =
        data.peerUndoDeclinedCounts && typeof data.peerUndoDeclinedCounts === 'object'
          ? Object.assign(Object.create(null), data.peerUndoDeclinedCounts)
          : Object.create(null);
      state.gameOverShown = eng.getGameStatus().isOver;
      state.scoreRecordedForGame = state.gameOverShown;
      return true;
    } catch (_) {
      clearLanSession();
      return false;
    }
  }

  function applyMoveSequence(moves, manualResult) {
    const eng = new TTTEngine(state.variant);
    if (Array.isArray(moves)) {
      for (let i = 0; i < moves.length; i++) {
        if (!eng.makeMove(moves[i])) break;
      }
    }
    if (manualResult) eng.manualResult = manualResult;
    state.engine = eng;
    state.lastAnimatedPly = eng.history.length;
    state.hintInfo = null;
    clearCoachEval();
    if (eng.history.length === 0) resetLanUndoLimits();
    state.lan.overdueMs = 0;
    state.gameOverShown = eng.getGameStatus().isOver;
    state.scoreRecordedForGame = state.gameOverShown;
    if (!state.gameOverShown) dom.gameoverModal.classList.add('hidden');
  }

  function buildSyncPayload() {
    return {
      variant: state.variant,
      moves: serializeMoves(),
      manualResult: state.engine.manualResult,
      timeMinutes: state.timeMinutes,
      remainingMs: { X: state.remainingMs.X, O: state.remainingMs.O },
      hostMark: state.lan.myMark,
      scores: state.scores,
    };
  }

  function applyLanSync(msg) {
    stopClockLoop();
    state.variant = TTTEngine.normalizeVariant(msg.variant);
    state.lan.myMark = msg.hostMark === 'X' ? 'O' : 'X';
    const mins = [0, 1, 3, 5].includes(Number(msg.timeMinutes)) ? Number(msg.timeMinutes) : 0;
    resetClocks(mins);
    if (mins > 0 && msg.remainingMs) {
      state.remainingMs = {
        X: Math.max(0, Number(msg.remainingMs.X) || 0),
        O: Math.max(0, Number(msg.remainingMs.O) || 0),
      };
    }
    if (msg.scores && typeof msg.scores === 'object') {
      state.scores = {
        X: Math.max(0, Number(msg.scores.X) || 0),
        O: Math.max(0, Number(msg.scores.O) || 0),
        draw: Math.max(0, Number(msg.scores.draw) || 0),
      };
    }
    const eng = new TTTEngine(state.variant);
    if (Array.isArray(msg.moves)) {
      for (let i = 0; i < msg.moves.length; i++) {
        if (!eng.makeMove(msg.moves[i])) break;
      }
    }
    if (msg.manualResult) eng.manualResult = msg.manualResult;
    state.engine = eng;
    state.lastAnimatedPly = eng.history.length;
    state.hintInfo = null;
    clearCoachEval();
    if (eng.history.length === 0) resetLanUndoLimits();
    state.lan.overdueMs = 0;
    state.gameOverShown = eng.getGameStatus().isOver;
    state.scoreRecordedForGame = state.gameOverShown;
    if (!state.gameOverShown) dom.gameoverModal.classList.add('hidden');
    state.lan.ready = true;
  }

  function resetLanGame(swap) {
    stopClockLoop();
    state.engine.reset(state.variant);
    if (swap) state.lan.myMark = lanPeerMark();
    resetClocks(state.timeMinutes);
    state.hintInfo = null;
    state.lastAnimatedPly = 0;
    clearCoachEval();
    state.gameOverShown = false;
    state.scoreRecordedForGame = false;
    state.lan.overdueMs = 0;
    state.lan.pendingIn = null;
    state.lan.pendingOut = null;
    resetLanUndoLimits();
    dom.gameoverModal.classList.add('hidden');
    closeRequestModal();
    TTTSound.playSwap();
    const sideLabel = state.lan.myMark === 'X' ? t('toastSideXFirst') : t('toastSideOSecond');
    showToast(t('toastNewGame', { side: sideLabel }), 'ok');
    saveLanSession();
    renderAll();
  }

  function undoToLength(len) {
    while (state.engine.history.length > len && state.engine.history.length > 0) {
      state.engine.undoMove();
    }
    state.lastAnimatedPly = state.engine.history.length;
    state.hintInfo = null;
    clearCoachEval();
    state.gameOverShown = false;
    state.lan.overdueMs = 0;
    dom.gameoverModal.classList.add('hidden');
    stopClockLoop();
    saveLanSession();
    ensureClockRunning();
  }

  function requestResync() {
    if (state.lan.isHost) lanSend(Object.assign({ t: 'sync' }, buildSyncPayload()));
    else lanSend({ t: 'sync_req' });
  }

  function applyRemoteMove(msg) {
    if (!lanIsReady()) return;
    const peer = lanPeerMark();
    const engine = state.engine;
    if (
      engine.getGameStatus().isOver ||
      engine.turn !== peer ||
      msg.ply !== engine.history.length ||
      typeof msg.i !== 'number' ||
      engine.board[msg.i] !== null
    ) {
      requestResync();
      return;
    }
    if (state.timeMinutes > 0 && typeof msg.rem === 'number') {
      state.remainingMs[peer] = Math.max(0, msg.rem);
    }
    commitMove(msg.i, true);
  }

  function getUndoPositionKey() {
    return `${state.engine.history.length}|${state.engine.toStateKey()}`;
  }

  function getMyUndoDeclinesHere() {
    return Number(state.lan.undoDeclinedCounts[getUndoPositionKey()] || 0);
  }

  function isLanUndoLockedHere() {
    return getMyUndoDeclinesHere() >= MAX_LAN_UNDO_DECLINES;
  }

  function resetLanUndoLimits() {
    state.lan.undoDeclinedCounts = Object.create(null);
    state.lan.peerUndoDeclinedCounts = Object.create(null);
    state.lan.pendingOutPosKey = '';
    state.lan.pendingInPosKey = '';
  }

  function sendLanRequest(kind) {
    if (!lanIsReady() || state.lan.pendingOut || state.lan.pendingIn) return;
    if (kind === 'undo' && isLanUndoLockedHere()) {
      showToast(t('toastUndoLimitReached'), 'warn');
      renderControls();
      return;
    }
    state.lan.pendingOut = kind;
    state.lan.pendingOutPosKey = kind === 'undo' ? getUndoPositionKey() : '';
    lanSend({ t: 'req', kind });
    showToast(t('toastReqSent', { ask: getLanReqText(kind).ask }));
    renderAll();
  }

  function cancelLanRequest() {
    if (!state.lan.pendingOut) return;
    lanSend({ t: 'cancel_req', kind: state.lan.pendingOut });
    state.lan.pendingOut = null;
    state.lan.pendingOutPosKey = '';
    renderAll();
  }

  function openRequestModal(kind) {
    const info = getLanReqText(kind);
    dom.requestTitle.textContent = info.title;
    dom.requestMessage.textContent = info.msg(getDisplayName(lanPeerMark()));
    dom.btnRequestAccept.textContent = info.ok;
    dom.btnRequestDecline.textContent = info.no;
    dom.requestModal.classList.remove('hidden');
  }

  function closeRequestModal() {
    dom.requestModal.classList.add('hidden');
  }

  function finishLanDraw() {
    stopClockLoop();
    state.engine.declareDraw(t('reasonDrawAgreed'));
    recordScoreIfNeeded();
    state.gameOverShown = true;
    TTTSound.playDraw();
    saveLanSession();
    renderAll();
    showGameOverModal();
  }

  function respondLanRequest(accept) {
    const kind = state.lan.pendingIn;
    const posKey = state.lan.pendingInPosKey || getUndoPositionKey();
    closeRequestModal();
    if (!kind) return;
    state.lan.pendingIn = null;
    state.lan.pendingInPosKey = '';

    if (!accept) {
      let limitReached = false;
      if (kind === 'undo') {
        const nextCount = Number(state.lan.peerUndoDeclinedCounts[posKey] || 0) + 1;
        state.lan.peerUndoDeclinedCounts[posKey] = nextCount;
        limitReached = nextCount >= MAX_LAN_UNDO_DECLINES;
        saveLanSession();
      }
      lanSend({ t: 'resp', kind, accept: false, limitReached });
      renderAll();
      return;
    }

    if (kind === 'undo') {
      const requester = lanPeerMark();
      const len = state.engine.history.length;
      if (len === 0) {
        lanSend({ t: 'resp', kind, accept: false });
        renderAll();
        return;
      }
      const plies = state.engine.turn === requester && len >= 2 ? 2 : 1;
      const targetLen = len - plies;
      lanSend({ t: 'resp', kind, accept: true, targetLen });
      undoToLength(targetLen);
      TTTSound.playMove();
      showToast(t('toastUndoAgreed'));
      renderAll();
    } else if (kind === 'draw') {
      lanSend({ t: 'resp', kind, accept: true });
      finishLanDraw();
    } else {
      lanSend({ t: 'resp', kind, accept: true });
      resetLanGame(kind === 'rematch_swap');
    }
  }

  function handleLanResponse(msg) {
    const info = getLanReqText(msg.kind);
    if (!info || state.lan.pendingOut !== msg.kind) return;
    const posKey = state.lan.pendingOutPosKey || getUndoPositionKey();
    state.lan.pendingOut = null;
    state.lan.pendingOutPosKey = '';
    if (!msg.accept) {
      if (msg.kind === 'undo') {
        const prev = Number(state.lan.undoDeclinedCounts[posKey] || 0);
        const nextCount = msg.limitReached ? Math.max(MAX_LAN_UNDO_DECLINES, prev + 1) : prev + 1;
        state.lan.undoDeclinedCounts[posKey] = nextCount;
        saveLanSession();
        const remaining = MAX_LAN_UNDO_DECLINES - nextCount;
        if (remaining <= 0) showToast(t('toastUndoLimitReached'), 'warn');
        else showToast(t('toastUndoDeclinedLeft', { n: remaining }), 'warn');
      } else {
        showToast(t('toastPeerDeclined', { ask: info.ask }), 'warn');
      }
      renderAll();
      return;
    }
    if (msg.kind === 'undo') {
      undoToLength(Math.max(0, Number(msg.targetLen) || 0));
      TTTSound.playMove();
      showToast(t('toastUndoAcceptedPeer'), 'ok');
      renderAll();
    } else if (msg.kind === 'draw') {
      finishLanDraw();
    } else {
      resetLanGame(msg.kind === 'rematch_swap');
    }
  }

  function handleLanMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'hello':
        state.lan.peerName = cleanName(msg.name, '') || state.lan.peerName;
        if (state.lan.isHost) {
          if (msg.isReconnect && Array.isArray(msg.moves)) {
            const localMoves = serializeMoves();
            const merged = TTTLAN.reconcileMoves(localMoves, msg.moves, true, TTTEngine, state.variant);
            if (merged.source === 'remote') {
              applyMoveSequence(merged.moves, msg.manualResult || state.engine.manualResult);
              if (state.timeMinutes > 0 && msg.remainingMs) {
                const peer = lanPeerMark();
                if (typeof msg.remainingMs[peer] === 'number') {
                  state.remainingMs[peer] = Math.max(0, msg.remainingMs[peer]);
                }
              }
              TTTSound.playMove();
              showToast(t('toastSyncedRemoteMove'), 'ok');
              lanSend(Object.assign({ t: 'sync' }, buildSyncPayload()));
            } else if (merged.source === 'local' && localMoves.length !== msg.moves.length) {
              lanSend(Object.assign({ t: 'sync' }, buildSyncPayload()));
            }
            ensureClockRunning();
          }
          saveLanSession();
        } else if (Array.isArray(msg.moves)) {
          if (msg.isReconnect) {
            const localMoves = serializeMoves();
            const merged = TTTLAN.reconcileMoves(localMoves, msg.moves, false, TTTEngine, state.variant);
            if (merged.source === 'local' && localMoves.length > msg.moves.length) {
              state.lan.ready = true;
              lanSend({
                t: 'hello',
                v: 1,
                name: state.lan.myName,
                isReconnect: true,
                moves: localMoves,
                manualResult: state.engine.manualResult,
                remainingMs: { X: state.remainingMs.X, O: state.remainingMs.O },
              });
              showToast(t('toastReconnectedSyncing'), 'ok');
            } else {
              applyLanSync(msg);
              showToast(t('toastReconnected'), 'ok');
            }
            if (state.lan.myName) lanSend({ t: 'name', name: state.lan.myName });
            ensureClockRunning();
            saveLanSession();
          } else {
            applyLanSync(msg);
            ensureClockRunning();
            if (state.lan.myName) lanSend({ t: 'name', name: state.lan.myName });
            TTTSound.playSwap();
            const side = state.lan.myMark === 'X' ? t('toastSideXFirst') : t('toastSideOSecond');
            const isRelay = state.lan.conn && state.lan.conn.transport === 'relay';
            showToast(t(isRelay ? 'toastConnectedRelay' : 'toastConnected', { side }), 'ok');
            saveLanSession();
          }
        }
        renderAll();
        break;
      case 'sync':
        if (!state.lan.isHost) {
          applyLanSync(msg);
          ensureClockRunning();
          saveLanSession();
          renderAll();
        }
        break;
      case 'sync_req':
        if (state.lan.isHost) lanSend(Object.assign({ t: 'sync' }, buildSyncPayload()));
        break;
      case 'name':
        state.lan.peerName = cleanName(msg.name, '');
        saveLanSession();
        renderPlayerBars();
        renderStatusCard();
        renderLanPanel();
        break;
      case 'move':
        applyRemoteMove(msg);
        break;
      case 'req':
        if (!LAN_REQ_KEYS[msg.kind] || !lanIsReady()) return;
        if (msg.kind === 'undo') {
          const reqPosKey = getUndoPositionKey();
          if (Number(state.lan.peerUndoDeclinedCounts[reqPosKey] || 0) >= MAX_LAN_UNDO_DECLINES) {
            lanSend({ t: 'resp', kind: 'undo', accept: false, limitReached: true });
            return;
          }
          state.lan.pendingInPosKey = reqPosKey;
        } else {
          state.lan.pendingInPosKey = '';
        }
        if (state.lan.pendingOut === msg.kind && msg.kind !== 'undo') {
          if (state.lan.isHost) {
            state.lan.pendingOut = null;
            state.lan.pendingOutPosKey = '';
            state.lan.pendingIn = msg.kind;
            respondLanRequest(true);
          }
          return;
        }
        state.lan.pendingIn = msg.kind;
        openRequestModal(msg.kind);
        TTTSound.playChime();
        renderAll();
        break;
      case 'cancel_req':
        if (state.lan.pendingIn === msg.kind) {
          state.lan.pendingIn = null;
          state.lan.pendingInPosKey = '';
          closeRequestModal();
          showToast(t('toastPeerWithdrew'));
          renderAll();
        }
        break;
      case 'resp':
        handleLanResponse(msg);
        break;
      case 'resign':
        if (state.engine.getGameStatus().isOver) return;
        stopClockLoop();
        state.engine.resign(lanPeerMark());
        recordScoreIfNeeded();
        state.gameOverShown = true;
        state.lan.pendingIn = null;
        state.lan.pendingOut = null;
        closeRequestModal();
        TTTSound.playWin();
        saveLanSession();
        renderAll();
        showGameOverModal();
        break;
      case 'timeout':
        if (state.engine.getGameStatus().isOver) return;
        if (msg.mark !== 'X' && msg.mark !== 'O') return;
        stopClockLoop();
        state.remainingMs[msg.mark] = 0;
        state.engine.declareTimeout(msg.mark);
        recordScoreIfNeeded();
        state.gameOverShown = true;
        TTTSound.playWin();
        saveLanSession();
        renderAll();
        showGameOverModal();
        break;
      case 'bye':
        if (
          msg.reason === 'reload' &&
          state.lan.method === 'room' &&
          state.lan.roomCode.length === 6 &&
          state.lan.everConnected
        ) {
          startLanAutoReconnect(t('toastPeerReloaded'));
        } else {
          clearLanSession();
          onLanClosed(t('toastPeerLeft'), { noAutoReconnect: true });
        }
        break;
      default:
        break;
    }
  }

  function lanCreateConnection(extraHandlers) {
    if (state.lan.conn) state.lan.conn.close();
    const handlers = Object.assign(
      {
        onOpen: () => {
          if (state.lan.conn === conn) onLanOpen();
        },
        onMessage: (msg) => {
          if (state.lan.conn === conn) handleLanMessage(msg);
        },
        onClose: (reason) => {
          if (state.lan.conn !== conn) return;
          const tip =
            reason === 'heartbeat_timeout'
              ? t('toastHeartbeatTimeout')
              : reason === 'failed'
                ? t('toastNetFailed')
                : t('toastLinkBroken');
          onLanClosed(tip);
        },
        onUnstable: () => {
          if (state.lan.conn !== conn) return;
          state.lan.unstable = true;
          renderLanPanel();
        },
        onStable: () => {
          if (state.lan.conn !== conn) return;
          state.lan.unstable = false;
          renderLanPanel();
        },
      },
      extraHandlers || {}
    );
    const conn = new TTTLAN.Connection(handlers);
    state.lan.conn = conn;
    return conn;
  }

  function onLanOpen() {
    clearTimeout(state.lan.connectTimer);
    clearTimeout(state.lan.reconnectTimer);
    state.lan.reconnectTimer = null;

    const wasReconnect = state.lan.reconnecting || state.lan.phase === 'reconnecting';
    state.lan.phase = 'connected';
    state.lan.everConnected = true;
    state.lan.reconnecting = false;
    state.lan.reconnectAttempt = 0;
    state.lan.unstable = false;
    state.lan.pendingIn = null;
    state.lan.pendingOut = null;
    state.lan.overdueMs = 0;
    hideLanError();
    dom.lanModal.classList.add('hidden');

    if (state.lan.isHost) {
      const resume =
        wasReconnect ||
        (state.lan.resumeOnConnect &&
          state.engine.history.length > 0 &&
          !state.engine.getGameStatus().isOver);
      if (!resume) {
        stopClockLoop();
        state.lan.myMark = state.lan.hostMarkPref;
        state.engine.reset(state.variant);
        resetClocks(state.timeMinutes);
        state.gameOverShown = false;
        state.scoreRecordedForGame = false;
        state.lastAnimatedPly = 0;
        dom.gameoverModal.classList.add('hidden');
      }
      state.hintInfo = null;
      state.lan.ready = true;
      lanSend(
        Object.assign(
          { t: 'hello', v: 1, name: state.lan.myName, isReconnect: wasReconnect },
          buildSyncPayload()
        )
      );
      TTTSound.playSwap();
      if (wasReconnect) {
        showToast(t('toastReconnected'), 'ok');
      } else {
        const side = state.lan.myMark === 'X' ? t('toastSideXFirst') : t('toastSideOSecond');
        const isRelay = state.lan.conn && state.lan.conn.transport === 'relay';
        showToast(t(isRelay ? 'toastConnectedRelay' : 'toastConnected', { side }), 'ok');
      }
    } else {
      state.lan.ready = wasReconnect;
      lanSend({
        t: 'hello',
        v: 1,
        name: state.lan.myName,
        isReconnect: wasReconnect,
        moves: wasReconnect ? serializeMoves() : undefined,
        manualResult: wasReconnect ? state.engine.manualResult : undefined,
        remainingMs: wasReconnect ? { X: state.remainingMs.X, O: state.remainingMs.O } : undefined,
      });
    }
    state.lan.resumable = false;
    if (state.lan.method === 'room' && state.lan.roomCode.length === 6) {
      state.lan.lastRoomCode = state.lan.roomCode;
    }
    dom.lanRoomCodeIn.value = '';
    saveLanSession();
    startLanNetStatsPolling();
    renderAll();
    ensureClockRunning();
  }

  function stopLanNetStatsPolling() {
    clearInterval(state.lan.netStatsTimer);
    state.lan.netStatsTimer = null;
    state.lan.netStats = null;
  }

  function formatEndpointDisplay(ep) {
    if (!ep || !ep.address) return { short: t('netFetching'), full: '' };
    const portPart = ep.port !== null && ep.port !== undefined ? ':' + ep.port : '';
    const isV6 = ep.address.includes(':');
    const full = (isV6 ? `[${ep.address}]` : ep.address) + portPart;
    if (ep.isMdns && ep.address.length > 20) {
      const base = ep.address.replace(/\.local$/i, '');
      const compact = `${base.slice(0, 6)}…${base.slice(-4)}.local${portPart}`;
      return { short: compact, full };
    }
    if (isV6 && ep.address.length > 22) {
      const compact = `[${ep.address.slice(0, 10)}…${ep.address.slice(-6)}]${portPart}`;
      return { short: compact, full };
    }
    return { short: full, full };
  }

  function formatRouteLabel(stats) {
    if (!stats) return t('netRouteDefault');
    const typeMap = {
      host: t('netRouteHost'),
      srflx: t('netRouteSrflx'),
      prflx: t('netRoutePrflx'),
      relay: t('netRouteRelay'),
    };
    const base = typeMap[stats.routeType] || t('netRouteDefault');
    return stats.protocol ? `${base} · ${stats.protocol}` : base;
  }

  function renderLanNetPanel() {
    const show = state.mode === 'lan' && state.lan.phase === 'connected';
    dom.lanNetPanel.classList.toggle('hidden', !show);
    if (!show) return;

    const stats = state.lan.netStats;
    dom.lanNetRoute.textContent = formatRouteLabel(stats);

    dom.lanNetRtt.classList.remove('rtt-good', 'rtt-fair', 'rtt-poor');
    if (stats && typeof stats.rttMs === 'number' && !Number.isNaN(stats.rttMs)) {
      const ms = stats.rttMs;
      const msText = ms < 1 ? '<1 ms' : `${Math.round(ms)} ms`;
      if (ms <= 30) {
        dom.lanNetRtt.textContent = t('netRttBest', { ms: msText });
        dom.lanNetRtt.classList.add('rtt-good');
      } else if (ms <= 100) {
        dom.lanNetRtt.textContent = t('netRttGood', { ms: msText });
        dom.lanNetRtt.classList.add('rtt-good');
      } else if (ms <= 250) {
        dom.lanNetRtt.textContent = t('netRttFair', { ms: msText });
        dom.lanNetRtt.classList.add('rtt-fair');
      } else {
        dom.lanNetRtt.textContent = t('netRttPoor', { ms: msText });
        dom.lanNetRtt.classList.add('rtt-poor');
      }
    } else {
      dom.lanNetRtt.textContent = t('netMeasuring');
    }

    const isRelay = Boolean(stats && stats.routeType === 'relay');
    if (dom.lanNetLocalLabel) {
      dom.lanNetLocalLabel.textContent = isRelay ? t('netRelayCipherLabel') : t('netLocalLabel');
    }
    if (dom.lanNetRemoteLabel) {
      dom.lanNetRemoteLabel.textContent = isRelay ? t('netRelayNodeLabel') : t('netRemoteLabel');
    }

    const localFmt = formatEndpointDisplay(stats && stats.local);
    const remoteFmt = formatEndpointDisplay(stats && stats.remote);
    dom.lanNetLocal.textContent = localFmt.short;
    dom.lanNetLocal.title = localFmt.full || localFmt.short;
    dom.lanNetRemote.textContent = remoteFmt.short;
    dom.lanNetRemote.title = remoteFmt.full || remoteFmt.short;

    const hasMdns = Boolean(
      (stats && stats.local && stats.local.isMdns) ||
        (stats && stats.remote && stats.remote.isMdns)
    );
    dom.lanNetNote.classList.toggle('hidden', !hasMdns);
  }

  async function refreshLanNetStats() {
    const conn = state.lan.conn;
    if (!conn || state.mode !== 'lan' || state.lan.phase !== 'connected') return;
    const stats = await conn.getNetworkStats();
    if (state.lan.conn !== conn || state.lan.phase !== 'connected') return;
    if (stats) {
      state.lan.netStats = stats;
      renderLanNetPanel();
    }
  }

  function startLanNetStatsPolling() {
    stopLanNetStatsPolling();
    setTimeout(refreshLanNetStats, 200);
    setTimeout(refreshLanNetStats, 700);
    state.lan.netStatsTimer = setInterval(refreshLanNetStats, 2000);
  }

  function stopLanReconnectTimers() {
    clearTimeout(state.lan.reconnectTimer);
    state.lan.reconnectTimer = null;
  }

  function startLanAutoReconnect(noticeText) {
    if (state.mode !== 'lan' || state.lan.method !== 'room' || state.lan.roomCode.length !== 6) {
      return false;
    }
    const old = state.lan.conn;
    state.lan.conn = null;
    if (old) old.close();
    clearTimeout(state.lan.connectTimer);
    stopLanReconnectTimers();
    stopLanNetStatsPolling();
    stopClockLoop();
    closeRequestModal();

    state.lan.phase = 'reconnecting';
    state.lan.reconnecting = true;
    state.lan.ready = false;
    state.lan.reconnectAttempt = 0;
    state.lan.pendingIn = null;
    state.lan.pendingOut = null;
    state.lan.unstable = false;
    state.lan.resumable = state.engine.history.length > 0 && !state.engine.getGameStatus().isOver;
    saveLanSession();

    if (noticeText) showToast(noticeText, 'warn');
    renderAll();
    scheduleLanReconnect(450);
    return true;
  }

  function scheduleLanReconnect(overrideDelayMs) {
    stopLanReconnectTimers();
    if (state.mode !== 'lan' || state.lan.phase !== 'reconnecting') return;
    if (navigator.onLine === false) {
      renderAll();
      state.lan.reconnectTimer = setTimeout(() => scheduleLanReconnect(3000), 3000);
      return;
    }
    const idx = Math.min(state.lan.reconnectAttempt, RECONNECT_BACKOFF_MS.length - 1);
    const delay = typeof overrideDelayMs === 'number' ? overrideDelayMs : RECONNECT_BACKOFF_MS[idx];
    state.lan.reconnectTimer = setTimeout(attemptLanReconnectNow, delay);
  }

  function triggerImmediateReconnect() {
    if (state.mode !== 'lan' || state.lan.phase !== 'reconnecting') return;
    const old = state.lan.conn;
    state.lan.conn = null;
    if (old) old.close();
    stopLanReconnectTimers();
    attemptLanReconnectNow();
  }

  function attemptLanReconnectNow() {
    if (state.mode !== 'lan' || state.lan.phase !== 'reconnecting') return;
    if (navigator.onLine === false) {
      scheduleLanReconnect(3000);
      return;
    }

    state.lan.reconnectAttempt++;
    if (state.lan.reconnectAttempt > MAX_RECONNECT_ATTEMPTS) {
      stopLanReconnectTimers();
      state.lan.reconnecting = false;
      state.lan.phase = 'disconnected';
      state.lan.resumable = state.engine.history.length > 0 && !state.engine.getGameStatus().isOver;
      showToast(t('toastReconnectTimeout'), 'warn');
      renderLanModal();
      renderAll();
      return;
    }

    const code = state.lan.roomCode;
    renderAll();

    const conn = lanCreateConnection({
      onRoomReady: () => {
        if (state.lan.conn !== conn) return;
        state.lan.reconnectAttempt = 0;
        renderAll();
      },
      onSearching: () => {
        if (state.lan.conn !== conn) return;
        state.lan.reconnectAttempt = 0;
        renderAll();
      },
      onPromotedToHost: (newPeerName) => {
        if (state.lan.conn !== conn) return;
        state.lan.isHost = true;
        if (newPeerName) state.lan.peerName = cleanName(newPeerName, '');
        saveLanSession();
        renderAll();
      },
      onSignalError: () => {
        if (state.lan.conn !== conn) return;
        conn.close();
        state.lan.conn = null;
        if (state.lan.phase === 'reconnecting') scheduleLanReconnect();
      },
    });

    try {
      if (state.lan.isHost) conn.hostRoom(code);
      else conn.joinRoom(code, state.lan.myName, { allowTakeover: true, noTimeout: true, fresh: false });
    } catch (_) {
      conn.close();
      if (state.lan.conn === conn) state.lan.conn = null;
      scheduleLanReconnect();
    }
  }

  function onLanClosed(text, opts) {
    const conn = state.lan.conn;
    state.lan.conn = null;
    if (conn) conn.close();
    clearTimeout(state.lan.connectTimer);

    const noAuto = Boolean(opts && opts.noAutoReconnect);
    const canAutoReconnect =
      !noAuto &&
      state.mode === 'lan' &&
      state.lan.method === 'room' &&
      state.lan.roomCode.length === 6 &&
      state.lan.everConnected &&
      !state.engine.getGameStatus().isOver;

    if (canAutoReconnect) {
      startLanAutoReconnect(text);
      return;
    }

    stopLanReconnectTimers();
    stopLanNetStatsPolling();
    if (state.lan.roomCode.length === 6) state.lan.lastRoomCode = state.lan.roomCode;
    const wasConnected = state.lan.phase === 'connected';
    state.lan.phase = 'disconnected';
    state.lan.reconnecting = false;
    state.lan.reconnectAttempt = 0;
    state.lan.everConnected = false;
    state.lan.roomCode = '';
    state.lan.ready = false;
    state.lan.pendingIn = null;
    state.lan.pendingOut = null;
    state.lan.pendingInPosKey = '';
    state.lan.pendingOutPosKey = '';
    state.lan.unstable = false;
    closeRequestModal();
    stopClockLoop();
    state.lan.resumable = state.engine.history.length > 0 && !state.engine.getGameStatus().isOver;
    if (!state.lan.resumable) resetLanUndoLimits();
    if (!wasConnected && !dom.lanModal.classList.contains('hidden')) showLanError(text);
    showToast(text, 'warn');
    renderLanModal();
    renderAll();
  }

  function lanDisconnect() {
    const conn = state.lan.conn;
    state.lan.conn = null;
    if (conn) {
      conn.send({ t: 'bye', reason: 'leave' });
      setTimeout(() => conn.close(), 150);
    }
    clearTimeout(state.lan.connectTimer);
    stopLanReconnectTimers();
    stopLanNetStatsPolling();
    clearLanSession();
    if (state.lan.roomCode.length === 6) state.lan.lastRoomCode = state.lan.roomCode;
    const wasConnected = state.lan.phase === 'connected' || state.lan.phase === 'reconnecting';
    state.lan.phase = 'idle';
    state.lan.reconnecting = false;
    state.lan.reconnectAttempt = 0;
    state.lan.everConnected = false;
    state.lan.roomCode = '';
    state.lan.ready = false;
    state.lan.pendingIn = null;
    state.lan.pendingOut = null;
    resetLanUndoLimits();
    state.lan.unstable = false;
    closeRequestModal();
    stopClockLoop();
    if (wasConnected) {
      state.lan.resumable = state.engine.history.length > 0 && !state.engine.getGameStatus().isOver;
    }
    renderLanModal();
    renderAll();
  }

  function showLanError(text) {
    dom.lanError.textContent = text;
    dom.lanError.classList.remove('hidden');
  }

  function hideLanError() {
    dom.lanError.textContent = '';
    dom.lanError.classList.add('hidden');
  }

  function renderLanPanel() {
    if (state.mode !== 'lan') return;
    const ph = state.lan.phase;
    let text = t('lanIdle');
    let cls = 'off';
    if (ph === 'connected') {
      if (!state.lan.ready) {
        text = t('lanConnectedSyncing');
        cls = 'busy';
      } else {
        const roomTag =
          state.lan.method === 'room' && state.lan.roomCode
            ? t('lanRoomTag', { code: TTTLAN.formatRoomCode(state.lan.roomCode) })
            : '';
        text = t('lanConnectedStatus', {
          roomTag,
          peer: getDisplayName(lanPeerMark()),
          side: TTTI18n.sideName(state.lan.myMark),
          unstable: state.lan.unstable ? t('lanUnstableSuffix') : '',
        });
        cls = state.lan.unstable ? 'warn' : 'ok';
      }
    } else if (ph === 'hosting') {
      text =
        state.lan.method === 'room' && state.lan.roomCode
          ? t('lanHostingRoom', { code: TTTLAN.formatRoomCode(state.lan.roomCode) })
          : t('lanHostingManual');
      cls = 'busy';
    } else if (ph === 'joining') {
      text =
        state.lan.method === 'room' && state.lan.roomCode
          ? t('lanJoiningRoom', { code: TTTLAN.formatRoomCode(state.lan.roomCode) })
          : t('lanJoiningManual');
      cls = 'busy';
    } else if (ph === 'reconnecting') {
      const codeStr = state.lan.roomCode ? ` ${TTTLAN.formatRoomCode(state.lan.roomCode)}` : '';
      text =
        navigator.onLine === false
          ? t('lanOfflineWait', { code: codeStr })
          : state.lan.reconnectAttempt > 1
            ? t('lanReconnectingTry', { code: codeStr, n: state.lan.reconnectAttempt })
            : t('lanGuardingRoom', { code: codeStr });
      cls = 'busy';
    } else if (ph === 'disconnected') {
      text = t('lanDisconnected');
    }

    dom.lanStatusText.textContent = text;
    dom.lanDot.className = 'lan-dot ' + cls;

    dom.btnLanConnect.classList.toggle('hidden', ph === 'connected' || ph === 'reconnecting');
    dom.btnLanConnect.textContent =
      ph === 'hosting' || ph === 'joining'
        ? t('lanBtnContinue')
        : ph === 'disconnected'
          ? t('lanBtnReconnect')
          : t('lanBtnConnect');
    dom.btnLanRetry.classList.toggle('hidden', ph !== 'reconnecting');
    if (dom.btnLanSwap) {
      dom.btnLanSwap.classList.toggle('hidden', ph !== 'connected');
      dom.btnLanSwap.textContent = t('lanBtnSwap');
      dom.btnLanSwap.disabled = !lanIsReady() || Boolean(state.lan.pendingOut || state.lan.pendingIn);
    }
    dom.btnLanDisconnect.classList.toggle('hidden', ph === 'idle' || ph === 'disconnected');
    dom.btnLanDisconnect.textContent =
      ph === 'connected'
        ? t('lanBtnDisconnect')
        : ph === 'reconnecting'
          ? t('lanBtnStopWait')
          : t('lanBtnCancelConn');

    if (state.lan.pendingOut) {
      dom.lanPending.classList.remove('hidden');
      dom.lanPendingText.textContent = t('lanPendingBar', { ask: getLanReqText(state.lan.pendingOut).ask });
    } else {
      dom.lanPending.classList.add('hidden');
    }
    renderLanNetPanel();
  }

  function renderLanModal() {
    const ph = state.lan.phase;
    const isManual = state.lan.method === 'manual';
    let view = 'choose';
    if (ph === 'hosting') view = isManual ? 'host' : 'room-host';
    else if (ph === 'joining') view = isManual ? 'guest' : 'room-guest';

    dom.lanViewChoose.classList.toggle('hidden', view !== 'choose');
    dom.lanViewRoomHost.classList.toggle('hidden', view !== 'room-host');
    dom.lanViewRoomGuest.classList.toggle('hidden', view !== 'room-guest');
    dom.lanViewHost.classList.toggle('hidden', view !== 'host');
    dom.lanViewGuest.classList.toggle('hidden', view !== 'guest');
    dom.btnLanBack.classList.toggle('hidden', view === 'choose');

    dom.lanSubtitle.textContent = isManual ? t('lanSubtitleManual') : t('lanSubtitleRoom');

    if (view === 'choose') {
      dom.lanQuickPanel.classList.toggle('hidden', isManual);
      dom.lanManualPanel.classList.toggle('hidden', !isManual);
      dom.btnLanToggleMethod.textContent = isManual ? t('lanSwitchToRoom') : t('lanSwitchToManual');

      if (document.activeElement !== dom.lanNameInput) dom.lanNameInput.value = state.lan.myName;
      dom.lanMarkSwitcher.querySelectorAll('.seg-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.mark === state.lan.hostMarkPref);
      });
      const canResume =
        state.lan.resumable &&
        state.engine.history.length > 0 &&
        !state.engine.getGameStatus().isOver;
      dom.lanResumeWrap.classList.toggle('hidden', !canResume);
      if (canResume) {
        const keepCode =
          state.lan.lastRoomCode && state.lan.lastRoomCode.length === 6
            ? t('lanResumeKeepCode', { code: TTTLAN.formatRoomCode(state.lan.lastRoomCode) })
            : '';
        dom.lanResumeText.textContent = t('lanResumeDetail', {
          round: state.engine.fullMoveNumber,
          side: TTTI18n.sideName(state.lan.myMark),
          keepCode,
        });
      }
      dom.lanMarkGroup.classList.toggle('disabled-group', canResume && dom.lanResume.checked);
      dom.lanSettingsNote.textContent = t('lanSettingsNote', {
        variant: TTTI18n.variantName(state.variant),
        time: state.timeMinutes ? t('timerPerSide', { n: state.timeMinutes }) : t('timerNone'),
      });
    }
  }

  function openLanModal() {
    renderLanModal();
    dom.lanModal.classList.remove('hidden');
  }

  function readLanSetupInputs() {
    state.lan.myName = cleanName(dom.lanNameInput.value, '');
    savePrefs();
  }

  function lanStartRoomHosting() {
    if (!TTTLAN.isSupported()) {
      showLanError(t('lanErrUnsupported'));
      return;
    }
    readLanSetupInputs();
    stopLanReconnectTimers();
    state.lan.method = 'room';
    state.lan.everConnected = false;
    state.lan.reconnecting = false;
    state.lan.resumeOnConnect =
      !dom.lanResumeWrap.classList.contains('hidden') && dom.lanResume.checked;
    state.lan.isHost = true;
    state.lan.phase = 'hosting';
    const code =
      state.lan.resumeOnConnect && state.lan.lastRoomCode.length === 6
        ? state.lan.lastRoomCode
        : TTTLAN.generateRoomCode();
    state.lan.roomCode = code;
    hideLanError();

    dom.lanRoomCodeOut.textContent = TTTLAN.formatRoomCode(code);
    dom.lanRoomHostStatus.textContent = t('lanRoomPreparing');
    renderLanModal();
    renderAll();

    const conn = lanCreateConnection({
      onRoomReady: () => {
        if (state.lan.conn !== conn) return;
        dom.lanRoomHostStatus.textContent = t('lanRoomReadyWait');
      },
      onPeerFound: (guestName) => {
        if (state.lan.conn !== conn) return;
        if (guestName) state.lan.peerName = cleanName(guestName, '');
        dom.lanRoomHostStatus.textContent = guestName
          ? t('lanPeerFoundNamed', { name: guestName })
          : t('lanPeerFoundAnon');
      },
      onSignalError: (errMsg) => {
        if (state.lan.conn !== conn) return;
        conn.close();
        state.lan.conn = null;
        state.lan.phase = 'idle';
        state.lan.roomCode = '';
        renderLanModal();
        renderAll();
        showLanError(errMsg);
      },
    });

    try {
      conn.hostRoom(code);
    } catch (err) {
      conn.close();
      state.lan.conn = null;
      state.lan.phase = 'idle';
      state.lan.roomCode = '';
      renderLanModal();
      renderAll();
      showLanError(t('lanErrCreateFailed', { err: err && err.message ? err.message : err }));
    }
  }

  function lanStartRoomJoining() {
    if (!TTTLAN.isSupported()) {
      showLanError(t('lanErrUnsupported'));
      return;
    }
    const code = TTTLAN.normalizeRoomCode(dom.lanRoomCodeIn.value);
    if (code.length !== 6) {
      showLanError(t('lanErrNeed6Digits'));
      dom.lanRoomCodeIn.focus();
      return;
    }
    readLanSetupInputs();
    stopLanReconnectTimers();
    state.lan.method = 'room';
    state.lan.everConnected = false;
    state.lan.reconnecting = false;
    state.lan.isHost = false;
    state.lan.phase = 'joining';
    state.lan.roomCode = code;
    hideLanError();

    dom.lanRoomJoiningCode.textContent = TTTLAN.formatRoomCode(code);
    dom.lanRoomGuestStatus.textContent = t('lanRoomJoiningInit');
    renderLanModal();
    renderAll();

    const conn = lanCreateConnection({
      onSearching: () => {
        if (state.lan.conn !== conn) return;
        dom.lanRoomGuestStatus.textContent = t('lanRoomSearching', { code: TTTLAN.formatRoomCode(code) });
      },
      onPeerFound: () => {
        if (state.lan.conn !== conn) return;
        dom.lanRoomGuestStatus.textContent = t('lanRoomFoundHost');
      },
      onSignalError: (errMsg) => {
        if (state.lan.conn !== conn) return;
        conn.close();
        state.lan.conn = null;
        state.lan.phase = 'idle';
        state.lan.roomCode = '';
        renderLanModal();
        renderAll();
        showLanError(errMsg);
      },
    });

    try {
      conn.joinRoom(code, state.lan.myName);
    } catch (err) {
      conn.close();
      state.lan.conn = null;
      state.lan.phase = 'idle';
      state.lan.roomCode = '';
      renderLanModal();
      renderAll();
      showLanError(t('lanErrJoinFailed', { err: err && err.message ? err.message : err }));
    }
  }

  async function lanStartHosting() {
    if (!TTTLAN.isSupported()) {
      showLanError(t('lanErrUnsupported'));
      return;
    }
    readLanSetupInputs();
    state.lan.method = 'manual';
    state.lan.roomCode = '';
    state.lan.resumeOnConnect =
      !dom.lanResumeWrap.classList.contains('hidden') && dom.lanResume.checked;
    state.lan.isHost = true;
    state.lan.phase = 'hosting';
    hideLanError();
    dom.lanInviteOut.value = '';
    dom.lanAnswerIn.value = '';
    dom.lanHostStatus.textContent = '';
    dom.btnCopyInvite.disabled = true;
    renderLanModal();
    renderAll();

    const conn = lanCreateConnection();
    try {
      const code = await conn.createInvite();
      if (state.lan.conn !== conn) return;
      dom.lanInviteOut.value = code;
      dom.btnCopyInvite.disabled = false;
      dom.lanHostStatus.textContent = t('lanHostWaitingAnswer');
    } catch (err) {
      if (state.lan.conn !== conn) return;
      conn.close();
      state.lan.conn = null;
      state.lan.phase = 'idle';
      renderLanModal();
      renderAll();
      showLanError(t('lanErrGenInviteFailed', { err: err && err.message ? err.message : err }));
    }
  }

  async function lanHostConnect() {
    const conn = state.lan.conn;
    if (!conn || state.lan.phase !== 'hosting') return;
    const text = dom.lanAnswerIn.value.trim();
    if (!text) {
      showLanError(t('lanErrNeedAnswer'));
      return;
    }
    hideLanError();
    try {
      await conn.completeInvite(text);
      dom.lanHostStatus.textContent = t('lanHostConnectingPeer');
      clearTimeout(state.lan.connectTimer);
      state.lan.connectTimer = setTimeout(() => {
        if (state.lan.conn === conn && state.lan.phase === 'hosting') {
          dom.lanHostStatus.textContent = '';
          showLanError(t('lanHostConnectTimeout'));
        }
      }, 20000);
    } catch (err) {
      showLanError(err && err.message ? err.message : String(err));
    }
  }

  function lanStartJoining() {
    if (!TTTLAN.isSupported()) {
      showLanError(t('lanErrUnsupported'));
      return;
    }
    readLanSetupInputs();
    if (state.lan.conn) {
      state.lan.conn.close();
      state.lan.conn = null;
    }
    state.lan.method = 'manual';
    state.lan.roomCode = '';
    state.lan.isHost = false;
    state.lan.phase = 'joining';
    hideLanError();
    dom.lanInviteIn.value = '';
    dom.lanAnswerOut.value = '';
    dom.lanGuestStep2.classList.add('hidden');
    dom.lanGuestStatus.textContent = '';
    renderLanModal();
    renderAll();
    setTimeout(() => dom.lanInviteIn.focus(), 60);
  }

  async function lanGenerateAnswer() {
    if (state.lan.phase !== 'joining') return;
    const text = dom.lanInviteIn.value.trim();
    if (!text) {
      showLanError(t('lanErrNeedInvite'));
      return;
    }
    hideLanError();
    const conn = lanCreateConnection();
    dom.btnLanGenAnswer.disabled = true;
    dom.lanGuestStep2.classList.add('hidden');
    dom.lanGuestStatus.textContent = t('lanGuestGenerating');
    try {
      const code = await conn.acceptInvite(text);
      if (state.lan.conn !== conn) return;
      dom.lanAnswerOut.value = code;
      dom.lanGuestStep2.classList.remove('hidden');
      dom.lanGuestStatus.textContent = t('lanGuestSendAnswerTip');
    } catch (err) {
      if (state.lan.conn === conn) {
        conn.close();
        state.lan.conn = null;
      }
      dom.lanGuestStatus.textContent = '';
      showLanError(err && err.message ? err.message : String(err));
    } finally {
      dom.btnLanGenAnswer.disabled = false;
    }
  }

  function copyText(text) {
    if (!text) return;
    const done = (ok) => showToast(ok ? t('toastCopied') : t('toastCopyFail'), ok ? 'ok' : 'warn');
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch (_) {}
      ta.remove();
      done(ok);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(() => done(true)).catch(fallback);
    } else {
      fallback();
    }
  }

  function shareText(text) {
    if (!text || !navigator.share) return;
    navigator.share({ title: t('lanShareCodeTitle'), text }).catch(() => {});
  }

  function pasteInto(textarea) {
    if (navigator.clipboard && navigator.clipboard.readText && window.isSecureContext) {
      navigator.clipboard
        .readText()
        .then((val) => {
          textarea.value = val || '';
          textarea.focus();
        })
        .catch(() => {
          textarea.focus();
          showToast(t('toastPasteManual'));
        });
    } else {
      textarea.focus();
      showToast(t('toastPasteManual'));
    }
  }

  function bindLanEvents() {
    dom.btnLanConnect.addEventListener('click', openLanModal);
    dom.btnLanRetry.addEventListener('click', () => {
      state.lan.reconnectAttempt = 0;
      showToast(t('toastRetrying'));
      triggerImmediateReconnect();
    });
    if (dom.btnLanSwap) {
      dom.btnLanSwap.addEventListener('click', handleSwapSides);
    }
    dom.btnLanDisconnect.addEventListener('click', () => {
      if (state.lan.phase === 'connected') {
        openConfirmModal(t('confirmDisconnectTitle'), t('confirmDisconnectMsg'), lanDisconnect);
      } else if (state.lan.phase === 'reconnecting') {
        stopLanReconnectTimers();
        clearLanSession();
        if (state.lan.conn) {
          state.lan.conn.close();
          state.lan.conn = null;
        }
        state.lan.reconnecting = false;
        state.lan.everConnected = false;
        state.lan.phase = 'disconnected';
        if (state.lan.roomCode.length === 6) state.lan.lastRoomCode = state.lan.roomCode;
        state.lan.roomCode = '';
        state.lan.resumable = state.engine.history.length > 0 && !state.engine.getGameStatus().isOver;
        showToast(t('toastStoppedWait'));
        renderLanModal();
        renderAll();
      } else {
        lanDisconnect();
      }
    });
    dom.btnLanCancelReq.addEventListener('click', cancelLanRequest);

    dom.btnLanClose.addEventListener('click', () => dom.lanModal.classList.add('hidden'));
    dom.btnLanDone.addEventListener('click', () => dom.lanModal.classList.add('hidden'));
    dom.btnLanBack.addEventListener('click', () => {
      hideLanError();
      state.lan.roomCode = '';
      lanDisconnect();
    });

    dom.btnLanToggleMethod.addEventListener('click', () => {
      hideLanError();
      state.lan.method = state.lan.method === 'room' ? 'manual' : 'room';
      renderLanModal();
    });

    dom.btnLanRoomCreate.addEventListener('click', lanStartRoomHosting);
    dom.btnLanRoomJoin.addEventListener('click', lanStartRoomJoining);
    dom.lanRoomCodeIn.addEventListener('input', () => {
      const digits = TTTLAN.normalizeRoomCode(dom.lanRoomCodeIn.value);
      dom.lanRoomCodeIn.value = digits.length > 3 ? digits.slice(0, 3) + ' ' + digits.slice(3) : digits;
    });
    dom.lanRoomCodeIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') lanStartRoomJoining();
    });
    dom.btnCopyRoomCode.addEventListener('click', () => copyText(state.lan.roomCode));

    dom.lanNameInput.addEventListener('input', () => {
      state.lan.myName = cleanName(dom.lanNameInput.value, '');
    });
    dom.lanNameInput.addEventListener('change', () => {
      readLanSetupInputs();
      if (lanIsReady()) lanSend({ t: 'name', name: state.lan.myName });
      renderPlayerBars();
    });
    dom.lanMarkSwitcher.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      state.lan.hostMarkPref = btn.dataset.mark === 'O' ? 'O' : 'X';
      savePrefs();
      renderLanModal();
    });
    dom.lanResume.addEventListener('change', renderLanModal);

    dom.btnLanCreate.addEventListener('click', lanStartHosting);
    dom.btnLanJoin.addEventListener('click', lanStartJoining);
    dom.btnLanHostConnect.addEventListener('click', lanHostConnect);
    dom.btnLanGenAnswer.addEventListener('click', lanGenerateAnswer);

    dom.btnCopyInvite.addEventListener('click', () => copyText(dom.lanInviteOut.value));
    dom.btnCopyAnswer.addEventListener('click', () => copyText(dom.lanAnswerOut.value));
    dom.btnPasteAnswer.addEventListener('click', () => pasteInto(dom.lanAnswerIn));
    dom.btnPasteInvite.addEventListener('click', () => pasteInto(dom.lanInviteIn));
    [dom.lanInviteOut, dom.lanAnswerOut].forEach((ta) => {
      ta.addEventListener('focus', () => ta.select());
    });

    if (navigator.share) {
      dom.btnShareRoomCode.classList.remove('hidden');
      dom.btnShareInvite.classList.remove('hidden');
      dom.btnShareAnswer.classList.remove('hidden');
      dom.btnShareRoomCode.addEventListener('click', () =>
        shareText(t('lanShareRoomText', { code: TTTLAN.formatRoomCode(state.lan.roomCode) }))
      );
      dom.btnShareInvite.addEventListener('click', () => shareText(dom.lanInviteOut.value));
      dom.btnShareAnswer.addEventListener('click', () => shareText(dom.lanAnswerOut.value));
    }

    dom.btnRequestAccept.addEventListener('click', () => respondLanRequest(true));
    dom.btnRequestDecline.addEventListener('click', () => respondLanRequest(false));

    dom.btnGameoverSwap.addEventListener('click', () => {
      dom.gameoverModal.classList.add('hidden');
      sendLanRequest('rematch_swap');
    });

    window.addEventListener('pagehide', () => {
      if (state.mode === 'lan' && state.lan.everConnected) {
        saveLanSession();
        if (state.lan.conn) lanSend({ t: 'bye', reason: 'reload' });
      } else if (state.lan.conn) {
        lanSend({ t: 'bye', reason: 'leave' });
      }
    });

    window.addEventListener('online', () => {
      if (state.mode === 'lan' && state.lan.phase === 'reconnecting') {
        state.lan.reconnectAttempt = 0;
        showToast(t('toastOnlineRetry'), 'ok');
        triggerImmediateReconnect();
      }
    });

    window.addEventListener('offline', () => {
      if (state.mode === 'lan' && state.lan.phase === 'connected') {
        state.lan.unstable = true;
        renderLanPanel();
        showToast(t('toastOffline'), 'warn');
      } else if (state.mode === 'lan' && state.lan.phase === 'reconnecting') {
        renderAll();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || state.mode !== 'lan') return;
      if (state.lan.phase === 'connected' && state.lan.conn) {
        state.lan.conn.probeNow();
      } else if (state.lan.phase === 'reconnecting') {
        state.lan.reconnectAttempt = 0;
        triggerImmediateReconnect();
      }
    });
  }

  // =========================================================
  // 主交互事件绑定与初始化
  // =========================================================
  function bindEvents() {
    // 点击棋盘空格直接落子
    dom.boardGrid.addEventListener('click', (e) => {
      if (!isHumanTurn()) return;
      const cell = e.target.closest('.ttt-cell');
      if (!cell || !dom.boardGrid.contains(cell)) return;
      const idx = parseInt(cell.dataset.index, 10);
      if (isNaN(idx)) return;
      commitMove(idx, false);
    });

    if (dom.langSwitcher) {
      dom.langSwitcher.addEventListener('change', () => {
        state.langUserChosen = true;
        applyLanguage(dom.langSwitcher.value);
        savePrefs();
      });
    }

    document.querySelectorAll('.theme-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.theme = btn.dataset.themeChoice;
        savePrefs();
        renderControls();
      });
    });

    dom.btnSound.addEventListener('click', () => {
      state.soundEnabled = !state.soundEnabled;
      savePrefs();
      renderControls();
      if (state.soundEnabled) TTTSound.playMove();
    });

    dom.btnGuide.addEventListener('click', () => dom.guideModal.classList.remove('hidden'));
    dom.btnGuideClose.addEventListener('click', () => dom.guideModal.classList.add('hidden'));
    dom.btnGuideOk.addEventListener('click', () => dom.guideModal.classList.add('hidden'));
    dom.guideModal.addEventListener('click', (e) => {
      if (e.target === dom.guideModal) dom.guideModal.classList.add('hidden');
    });

    // 玩法规则切换
    dom.variantSwitcher.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn || btn.dataset.variant === state.variant) return;
      const nextVar = TTTEngine.normalizeVariant(btn.dataset.variant);
      const apply = () => {
        state.variant = nextVar;
        startNewGame();
      };
      if (state.engine.history.length > 0 && !state.engine.getGameStatus().isOver) {
        openConfirmModal(t('confirmSwitchVariantTitle'), t('confirmSwitchVariantMsg'), apply);
      } else {
        apply();
      }
    });

    // 对战模式切换
    dom.modeSwitcher.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn || btn.dataset.mode === state.mode) return;
      const nextMode = btn.dataset.mode;
      const lanActive =
        state.mode === 'lan' && state.lan.phase !== 'idle' && state.lan.phase !== 'disconnected';
      const apply = () => {
        if (state.mode === 'lan') {
          lanDisconnect();
          dom.lanModal.classList.add('hidden');
        }
        state.mode = nextMode;
        if (nextMode === 'teach') {
          state.humanMark = 'X';
          if (!state.coachEnabled) {
            state.coachEnabled = true;
            savePrefs();
          }
        }
        if (nextMode === 'lan') {
          state.lan.phase = 'idle';
          state.lan.peerName = '';
          state.lan.myMark = state.lan.hostMarkPref;
        }
        startNewGame();
        if (nextMode === 'lan') openLanModal();
      };
      if (lanActive) {
        openConfirmModal(t('confirmLeaveLanTitle'), t('confirmLeaveLanMsg'), apply);
      } else if (state.engine.history.length > 0 && !state.engine.getGameStatus().isOver) {
        openConfirmModal(t('confirmSwitchModeTitle'), t('confirmSwitchModeMsg'), apply);
      } else {
        apply();
      }
    });

    dom.difficultySwitcher.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn || btn.dataset.level === state.aiLevel) return;
      state.aiLevel = btn.dataset.level;
      saveGameState();
      renderPlayerBars();
      renderControls();
    });

    dom.humanMarkSwitcher.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn || btn.dataset.mark === state.humanMark) return;
      const nextMark = btn.dataset.mark === 'O' ? 'O' : 'X';
      const apply = () => {
        state.humanMark = nextMark;
        startNewGame();
      };
      if (state.engine.history.length > 0 && !state.engine.getGameStatus().isOver) {
        openConfirmModal(t('confirmSwitchMarkTitle'), t('confirmSwitchMarkMsg'), apply);
      } else {
        apply();
      }
    });

    dom.timerSwitcher.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      const mins = Number(btn.dataset.minutes);
      if (mins === state.timeMinutes) return;

      if (state.engine.history.length === 0) {
        resetClocks(mins);
        saveGameState();
        renderPlayerBars();
        renderControls();
      } else {
        openConfirmModal(
          t('confirmTimerTitle'),
          t('confirmTimerMsg', { time: mins === 0 ? t('timerNone') : t('timerPerSide', { n: mins }) }),
          () => {
            resetClocks(mins);
            startNewGame();
          }
        );
      }
    });

    dom.toggleCoords.addEventListener('change', () => {
      state.showCoords = dom.toggleCoords.checked;
      savePrefs();
      renderControls();
    });

    if (dom.toggleCoach) {
      dom.toggleCoach.addEventListener('change', () => {
        state.coachEnabled = dom.toggleCoach.checked;
        savePrefs();
        if (!state.coachEnabled) {
          stopCoachSpeech();
        } else if (!state.coachEval && state.engine.history.length > 0) {
          const hist = state.engine.history;
          const pov = getCoachPerspectivePlayer();
          let targetRec = hist[hist.length - 1];
          if (pov && targetRec.player !== pov && !targetRec.givesWin) {
            for (let i = hist.length - 1; i >= 0; i--) {
              if (hist[i].player === pov) {
                targetRec = hist[i];
                break;
              }
            }
          }
          scheduleCoachEvaluation(targetRec);
        }
        renderBoard();
        renderCoachCard(false, false);
      });
    }

    if (dom.btnCoachVoice) {
      dom.btnCoachVoice.addEventListener('click', () => {
        state.coachVoiceEnabled = !state.coachVoiceEnabled;
        savePrefs();
        renderCoachVoiceButton();
        if (coach3D) coach3D.setVoiceEnabled(state.coachEnabled && state.coachVoiceEnabled);
        if (!state.coachVoiceEnabled) {
          stopCoachSpeech();
        } else if (state.coachEnabled) {
          const payload = getCoachSpokenPayload();
          if (payload) speakCoachLine(payload.text, payload.tier, { withSfx: false, interrupt: true });
        }
      });
    }

    if (dom.btnCoachReplay) {
      dom.btnCoachReplay.addEventListener('click', () => {
        if (!state.coachEnabled) return;
        const payload = getCoachSpokenPayload();
        if (!payload) return;
        if (!state.coachVoiceEnabled) {
          state.coachVoiceEnabled = true;
          savePrefs();
          renderCoachVoiceButton();
          if (coach3D) coach3D.setVoiceEnabled(true);
        }
        if (coach3D) coach3D.setMood(payload.tier, true);
        speakCoachLine(payload.text, payload.tier, { withSfx: false, interrupt: true });
      });
    }

    if (dom.coach3dStage) {
      dom.coach3dStage.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (coach3D) coach3D.poke();
          handleCoachPoke();
        }
      });
    }

    if (dom.coachPersonaSwitcher) {
      dom.coachPersonaSwitcher.addEventListener('click', (e) => {
        const btn = e.target.closest('.persona-btn');
        if (!btn) return;
        const next = btn.dataset.persona === 'dino' ? 'dino' : 'robot';
        if (next === state.coachPersona) return;
        state.coachPersona = next;
        savePrefs();
        if (coach3D) coach3D.setPersona(next, true);
        if (state.soundEnabled && typeof TTTSound !== 'undefined' && TTTSound.playCoachSFX) {
          TTTSound.playCoachSFX('excellent');
        }
        renderCoachCard(false, false);
      });
    }

    [dom.nameTop, dom.nameBottom].forEach((input) => {
      input.addEventListener('input', () => {
        input.style.width = calcInputWidthCss(input.value || TTTI18n.sideName('X'));
      });
      input.addEventListener('change', () => {
        const mark = input.dataset.mark;
        if (!mark) return;
        if (state.mode === 'lan') {
          if (mark === state.lan.myMark) {
            const raw = cleanName(input.value, '');
            state.lan.myName = TTTI18n.isDefaultSideName(raw) ? '' : raw;
            input.value = getDisplayName(mark);
            input.style.width = calcInputWidthCss(input.value);
            savePrefs();
            if (lanIsReady()) lanSend({ t: 'name', name: state.lan.myName });
            renderStatusCard();
          }
          return;
        }
        const trimmed = input.value.trim();
        state.playerNames[mark] = TTTI18n.isDefaultSideName(trimmed) ? '' : trimmed;
        const shown = getDisplayName(mark);
        input.value = shown;
        input.style.width = calcInputWidthCss(shown);
        savePrefs();
        renderStatusCard();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') input.blur();
      });
    });

    if (dom.btnScoreReset) {
      dom.btnScoreReset.addEventListener('click', () => {
        state.scores = { X: 0, O: 0, draw: 0 };
        saveGameState();
        renderScoreboard();
        showToast(t('toastScoreReset'));
      });
    }

    dom.btnUndo.addEventListener('click', handleUndo);
    dom.btnHint.addEventListener('click', handleHint);
    dom.btnSwap.addEventListener('click', handleSwapSides);

    dom.btnRestart.addEventListener('click', () => {
      if (state.mode === 'lan' && state.lan.phase === 'connected') {
        if (!lanIsReady()) return;
        if (state.engine.history.length === 0) {
          showToast(t('toastAlreadyNewGame'));
          return;
        }
        if (state.engine.getGameStatus().isOver) {
          sendLanRequest('rematch');
        } else {
          openConfirmModal(t('confirmLanRestartTitle'), t('confirmLanRestartMsg'), () =>
            sendLanRequest('rematch')
          );
        }
        return;
      }
      if (state.engine.history.length === 0 || state.engine.getGameStatus().isOver) {
        startNewGame();
      } else {
        openConfirmModal(t('confirmRestartTitle'), t('confirmRestartMsg'), startNewGame);
      }
    });

    dom.btnDraw.addEventListener('click', () => {
      if (state.engine.getGameStatus().isOver) return;
      if (state.mode === 'lan') {
        if (!lanIsReady()) return;
        openConfirmModal(t('confirmLanDrawTitle'), t('confirmLanDrawMsg'), () => sendLanRequest('draw'));
        return;
      }
      openConfirmModal(t('confirmDrawTitle'), t('confirmDrawMsg'), () => {
        cancelAI();
        stopClockLoop();
        state.engine.declareDraw(t('reasonDrawAgreed'));
        recordScoreIfNeeded();
        state.gameOverShown = true;
        TTTSound.playDraw();
        saveGameState();
        renderAll();
        showGameOverModal();
      });
    });

    dom.btnResign.addEventListener('click', () => {
      if (state.engine.getGameStatus().isOver) return;
      const loser =
        state.mode === 'ai' || state.mode === 'teach'
          ? state.humanMark
          : state.mode === 'lan'
            ? state.lan.myMark
            : state.engine.turn;
      if (state.mode === 'lan' && !lanIsReady()) return;
      const loserName = getDisplayName(loser);
      openConfirmModal(t('confirmResignTitle'), t('confirmResignMsg', { name: loserName }), () => {
        cancelAI();
        stopClockLoop();
        state.engine.resign(loser);
        recordScoreIfNeeded();
        if (state.mode === 'lan') {
          lanSend({ t: 'resign' });
          saveLanSession();
        }
        state.gameOverShown = true;
        TTTSound.playWin();
        saveGameState();
        renderAll();
        showGameOverModal();
      });
    });

    dom.btnGameoverReview.addEventListener('click', () => dom.gameoverModal.classList.add('hidden'));
    dom.btnGameoverAgain.addEventListener('click', () => {
      if (lanIsReady()) {
        dom.gameoverModal.classList.add('hidden');
        sendLanRequest('rematch');
      } else {
        startNewGame();
      }
    });

    dom.btnConfirmCancel.addEventListener('click', closeConfirmModal);
    dom.btnConfirmOk.addEventListener('click', () => {
      const fn = confirmCallback;
      closeConfirmModal();
      if (fn) fn();
    });
    dom.confirmModal.addEventListener('click', (e) => {
      if (e.target === dom.confirmModal) closeConfirmModal();
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!dom.confirmModal.classList.contains('hidden')) closeConfirmModal();
        else if (!dom.lanModal.classList.contains('hidden')) dom.lanModal.classList.add('hidden');
        else if (!dom.guideModal.classList.contains('hidden')) dom.guideModal.classList.add('hidden');
        else if (!dom.gameoverModal.classList.contains('hidden')) dom.gameoverModal.classList.add('hidden');
      }
    });
  }

  function applyLanguage(lang) {
    stopCoachSpeech();
    state.lang = TTTI18n.setLang(lang);
    TTTI18n.applyDomTranslations(document);
    renderAll();
    if (!dom.lanModal.classList.contains('hidden')) renderLanModal();
    if (!dom.gameoverModal.classList.contains('hidden')) showGameOverModal();
    if (!dom.requestModal.classList.contains('hidden') && state.lan.pendingIn) {
      openRequestModal(state.lan.pendingIn);
    }
  }

  function init() {
    if (dom.brandIcon && typeof TTTMarks !== 'undefined') {
      dom.brandIcon.innerHTML = TTTMarks.buildBrandLogoSVG();
    }
    loadPrefs();
    if (dom.coach3dStage && typeof TTTCoach3D !== 'undefined') {
      coach3D = new TTTCoach3D.Coach3D(dom.coach3dStage, {
        persona: state.coachPersona,
        onPoke: handleCoachPoke,
      });
      coach3D.setVoiceEnabled(state.coachEnabled && state.coachVoiceEnabled);
    }
    const restoredLan = restoreLanSessionOnInit();
    if (!restoredLan) loadGameState();

    bindEvents();
    bindLanEvents();
    applyLanguage(state.lang);

    if (restoredLan) {
      startLanAutoReconnect(
        t('toastRestoredLan', { code: TTTLAN.formatRoomCode(state.lan.roomCode) })
      );
      return;
    }

    if (state.engine.getGameStatus().isOver) {
      state.gameOverShown = true;
    } else {
      ensureClockRunning();
      maybeTriggerAI();
    }
  }

  init();
})();
