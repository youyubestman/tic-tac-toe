# AGENTS.md

Instructions and engineering guardrails for AI coding agents maintaining **Family Tic-Tac-Toe (`family-tictactoe-web`)**.

---

## 1. Project Overview & Stack Constraints

Family Tic-Tac-Toe is a **zero-build, pure-browser multilingual Tic-Tac-Toe game** (`zh`, `ja`, `en`, `fr`, `de`, `es`) supporting 3 variants (`classic` 3×3, `infinity` 3-Piece Vanish, `grid4` 4×4 Connect-4), with a single optional Vercel Serverless Function for Microsoft Neural TTS (`api/tts.mjs`).

### Non-Negotiable Stack Rules
- **No bundler / no frontend build step**: The app must run directly from any static HTTP server (`index.html` + `css/style.css` + `js/*.js`). Do not introduce Webpack, Vite, React, or TypeScript compilation unless explicitly requested.
- **Keep root `package.json` CommonJS**: Do **not** add `"type": "module"` to `package.json`. Browser modules under `js/` use UMD/IIFE exports so they can be `require()`-d directly in Node verification scripts. The serverless function uses explicit `.mjs` (`api/tts.mjs`) for Vercel ESM.
- **Zero-server gameplay**: All game state, AI search, Teaching Mode live board radar, 3D avatar rendering, WebRTC P2P multiplayer, and E2EE relay fallback run 100% client-side. The only server endpoint is `/api/tts`, and the frontend must continue degrading gracefully to browser `speechSynthesis` when `/api/tts` is unavailable.

---

## 2. Repository Map & Script Load Order

```text
tic-tac-toe/
├── index.html              # 3-column adaptive layout, scoreboard & modals
├── package.json            # Node >= 22 deps for /api/tts only (msedge-tts, @vercel/functions)
├── .gitignore              # Ignores .vercel, node_modules/, .DS_Store, .env*, *.log
├── .vercelignore           # Excludes docs/, README*.md, AGENTS.md, node_modules from Vercel deploy
├── api/tts.mjs             # Vercel Node.js Function: Microsoft Neural TTS (Robot/Dino voices) + 7d CDN cache + metrics
├── css/style.css           # Adaptive kid/senior-friendly UI, 3 themes, 3D Robot & Dino CSS rigs
├── js/
│   ├── coach_lines.js      # 630 curated funny coach lines (21 flavors × 6 languages)
│   ├── i18n.js             # 6-language UI dictionary (367 keys), browser auto-detect & formatters
│   ├── marks.js            # Crisp SVG X / O mark & logo generator
│   ├── sound.js            # Zero-asset Web Audio procedural taps, vanish whoosh & coach SFX
│   ├── engine.js           # Pure zero-DOM Tic-Tac-Toe engine (Classic 3x3, Infinity 3-Piece, 4x4)
│   ├── ai.js               # Exact Minimax / Alpha-Beta AI (3 levels) & hint analyzer
│   ├── coach.js            # MY-perspective move evaluator & Teaching Mode live board radar
│   ├── coach3d.js          # 3D Coach (🤖 Mecha Bot / 🦖 Dino Buddy), gaze tracking, lip-sync & speech queue
│   ├── lan.js              # 6-digit MQTT signaling, WebRTC P2P, ECDH/AES-256-GCM relay, offline TTT-O/A codes
│   └── app.js              # Main app controller, scoreboard, SVG win line, clocks & LAN protocol
├── docs/screenshots/       # Real live screenshots referenced by trilingual READMEs
├── README.md               # Default GitHub README (English)
├── README.ja.md            # Japanese README
└── README.zh-CN.md         # Simplified Chinese README
```

### Mandatory `<script>` Load Order in `index.html`
Client scripts communicate via browser globals (`window.TTT*`) and **must** remain loaded in this exact order:
1. `js/coach_lines.js` (`TTTCoachLines`)
2. `js/i18n.js` (`TTTI18n` — reads `TTTCoachLines`)
3. `js/marks.js` (`TTTMarks`)
4. `js/sound.js` (`TTTSound`)
5. `js/engine.js` (`TTTEngine`)
6. `js/ai.js` (`TTTAI` — uses `TTTEngine`)
7. `js/coach.js` (`TTTCoach` — uses `TTTEngine`, `TTTAI`, `TTTCoachLines`)
8. `js/coach3d.js` (`TTTCoach3D` — uses `TTTSound`)
9. `js/lan.js` (`TTTLAN` — reads `TTTI18n`)
10. `js/app.js` (IIFE controller consuming all modules above)

---

## 3. Commands: Dev, Syntax Check & Deploy

```bash
# Static local preview (zero dependencies; voice falls back to Web Speech API)
python3 -m http.server 8080

# Full local dev including /api/tts Microsoft Neural TTS (requires Node >= 22)
npm install
npx vercel dev

# Fast syntax check across all JS/MJS files
for f in js/*.js api/tts.mjs; do node --check "$f" || exit 1; done

# Production deployment to Vercel
vercel deploy --prod
```

---

## 4. Critical Engineering Invariants & Pitfalls

### 4.1 Cache Busting
- **Always bump `?v=...` query strings in `index.html`** whenever modifying `css/style.css` or any file in `js/`.

### 4.2 Engine Purity & Variant Rules (`js/engine.js`, `js/ai.js`)
- Keep `js/engine.js` and `js/ai.js` 100% pure logic with zero `window`/`document` access.
- **Infinity (`infinity`) vanish-before-win invariant**: When a player already has 3 marks and places a 4th mark on an empty cell, their oldest mark (`queues[player][0]`) **must** be removed from the board **before** checking win lines. `getImmediateWinningCells()` must simulate this exact vanish rule so neither AI nor Teaching Radar ever emits false winning lines.
- **Classic 3×3 Master AI unbeatability**: Any change to `js/ai.js` must preserve 0 losses across the entire reachable Classic 3×3 tree (both playing as X and as O).

### 4.3 6-Language i18n Parity (`js/i18n.js`, `js/coach_lines.js`)
- Supported locales are strictly `['zh', 'ja', 'en', 'fr', 'de', 'es']`.
- Every new UI key added to `MESSAGES.zh` **must** be added to all 6 locales with **identical `{placeholder}` tokens**, and segmented button labels (`#variant-switcher`, `#mode-switcher`, `#timer-switcher`) must remain concise so they never truncate with ellipsis at `1440×900`.
- Preserve language resolution order: `?lang=` URL param → explicit `localStorage` (`langUserChosen: true`) → `TTTI18n.detectBrowserLang()`.

### 4.4 3D Virtual Coach & Neural TTS (`js/coach.js`, `js/coach3d.js`, `api/tts.mjs`)
- **MY-perspective rule**: In `ai`, `teach`, and `lan` modes, the coach speaks exclusively from the local player's perspective and stays quiet on opponent's ordinary quiet moves.
- **Icon-only board badge**: `.cell-coach-badge` is icon-only (no text label). Do not re-add a `#coach-tip` box inside `#coach-card`.
- **Non-interrupting speech queue**: Never call `clearCoachEval()` or `stopCoachSpeech()` inside `commitMove()`.
- **`api/tts.mjs` safety**: Always XML-escape text (`escapeXml(text)`), always call `tts.close()` in `finally`, and preserve `Cache-Control` (7-day CDN cache) and `@vercel/functions` metrics (`tts.requests`, `tts.duration_ms`).

### 4.5 Zero-Server Multiplayer (`js/lan.js`, `js/app.js`)
- Keep topic namespace `qzttt/v1/<hash>` and offline codes `TTT-O` / `TTT-A` separate from Family Chess.
- Preserve `variant`, `hostMark`, and `scores` inside `buildSyncPayload()`, in-match `⇄ Swap Sides` (`rematch_swap`), and `MAX_LAN_UNDO_DECLINES = 2`.

### 4.6 Adaptive Layout (`css/style.css`, `js/app.js`)
- Default theme is **`forest`**.
- `.setting-group` uses a unified 2-column CSS Grid so all segmented controls share exact left and right edges. Do not add per-ID `max-width` overrides.
- Keep both `1440×900` and `2560×1300` free of horizontal overflow and vertical clipping.

---

## 5. Verification Checklist

- [ ] `node --check` passes on every modified `.js` / `.mjs` file.
- [ ] Cache-busting `?v=` bumped in `index.html` for every modified CSS/JS asset.
- [ ] 100% key and `{placeholder}` parity verified across all 6 languages (`zh`, `ja`, `en`, `fr`, `de`, `es`).
- [ ] Classic 3×3 Master AI 0-loss verification & Infinity vanish-before-win unit tests pass.
- [ ] Visually verified at both `1440×900` and `2560×1300` with zero console errors, zero ellipsis truncation, and zero overflow/clipping.
- [ ] If `js/lan.js` or LAN protocol changed: verified live across two connected browser tabs.
- [ ] `README.md`, `README.ja.md`, and `README.zh-CN.md` kept synchronized.
