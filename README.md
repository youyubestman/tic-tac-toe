<div align="center">

# ⭕❌ Family Tic-Tac-Toe · 亲子井字棋

**A zero-build, pure-browser multilingual Tic-Tac-Toe game designed for kids, parents, and families — featuring 3 fun variants (Classic 3×3, 3-Piece Infinity Vanish, and 4×4 Connect-4), a talking 3D 🤖 Mecha Bot & 🦖 Dino Buddy coach with Microsoft Neural TTS, live Teaching Mode radar, and zero-server WebRTC + E2EE relay multiplayer.**

[![Live Demo](https://img.shields.io/badge/Play%20Live-tic--tac--toe--rust--five--67.vercel.app-2f7d4d?style=for-the-badge&logo=vercel)](https://tic-tac-toe-rust-five-67.vercel.app/?lang=en)
[![Vanilla JS](https://img.shields.io/badge/Stack-Zero--Build%20Vanilla%20JS-f7df1e?style=for-the-badge&logo=javascript&logoColor=222)](js/app.js)
[![i18n](https://img.shields.io/badge/Languages-6%20Auto--Detected-3b82f6?style=for-the-badge)](js/i18n.js)
[![Multiplayer](https://img.shields.io/badge/Multiplayer-WebRTC%20P2P%20%2B%20E2EE%20Relay-8b5cf6?style=for-the-badge)](js/lan.js)

**English** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

<br>

![Family Tic-Tac-Toe 4x4 Winning Line & 3D Mecha Bot Coach](docs/screenshots/hero-en.png)

</div>

---

## Highlights

- **3 Progressive Game Variants**:
  - **⭕ Classic 3×3**: Timeless 3-in-a-row gameplay — perfect for young kids learning pattern recognition and defense.
  - **✨ Infinity (3-Piece Vanish)**: Each player keeps at most 3 marks on the board. Placing a 4th mark vanishes your blinking oldest mark (`⏳`), making every round fast, tactical, and **draw-free**!
  - **🚀 4×4 Connect-4**: Upgraded 16-square grid where the first player to connect 4 marks horizontally, vertically, or diagonally wins!
- **4 Play Modes for the Whole Family**: Same-Screen 2P, vs Bot (Easy / Medium / Master — 100% unbeatable in Classic 3×3), **Teaching Mode** (friendly bot + live `★` winning/smart spot and `⚠️` danger spot radar), and **Zero-Server Multiplayer** (6-digit room code + offline link codes).
- **3D Talking Virtual Coach (🤖 Mecha Bot & 🦖 Dino Buddy)**:
  - One-click switch between a glowing cyber **🤖 Mecha Bot** and an adorable **🦖 Dino Buddy** with 60fps cursor/move gaze tracking, blinking, 7 expressive moods, and real-time Web Audio waveform lip-sync.
  - Speaks strictly from **your perspective** using 630 curated playful lines across 6 languages, powered by **Microsoft Neural TTS** (`/api/tts` with distinct Robot/Dino voices & 7-day Edge CDN cache) with automatic offline fallback to browser `speechSynthesis`.
- **Zero-Server Multiplayer + Automatic E2EE Relay**:
  - Share a **6-digit room code** to connect directly via WebRTC DataChannel (~1 ms on home Wi-Fi), or switch to **Offline Link Codes** (`TTT-O` / `TTT-A`) with zero internet required.
  - Automatically falls back to **ECDH P-256 + AES-256-GCM** encrypted MQTT-over-WSS relay behind strict firewalls, with live network RTT stats, auto-reconnect, cross-device takeover, one-click `⇄ Swap Sides`, and anti-spam undo limits.
- **Kid & Senior Friendly Adaptive UI**: Full-height 3-column layout scaling cleanly from `1440×900` laptops to `2560×1300` 2K displays, 3 eye-friendly themes (**Forest** default, **Wood**, **Ocean**), live session scoreboard, animated SVG winning strike-through line, and 6-language browser auto-detection (`zh`, `ja`, `en`, `fr`, `de`, `es`).

---

## Live Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/hero-zh.png" alt="Teaching Mode Live Radar & 3D Mecha Bot" />
      <br>
      <sub><b>Teaching Mode Live Radar & 🤖 Mecha Bot</b> — Real-time green <code>★</code> smart spots & icon-only coach badge (ZH UI)</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/infinity-zh.png" alt="3-Piece Infinity Vanish & 3D Dino Buddy" />
      <br>
      <sub><b>3-Piece Infinity Vanish & 🦖 Dino Buddy</b> — Pulsing <code>⏳</code> expiring mark, piece order badges & vanish history</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/screenshots/lan-zh.png" alt="Zero-Server WebRTC Direct Multiplayer" width="76%" />
      <br>
      <sub><b>Zero-Server WebRTC Direct Multiplayer</b> — 1 ms LAN direct UDP telemetry panel & one-click <code>⇄ Swap Sides</code></sub>
    </td>
  </tr>
</table>

---

## Architecture Overview

```mermaid
flowchart TD
    UI["Browser UI (index.html + css/style.css)"] --> APP["App Controller & State Machine (js/app.js)"]

    subgraph Core["Zero-Build Pure-Browser Modules"]
        APP --> ENG["Pure Tic-Tac-Toe Engine: 3x3 / Infinity / 4x4 (js/engine.js)"]
        APP --> AI["Minimax & Alpha-Beta AI + Hint Analyzer (js/ai.js)"]
        APP --> COACH["MY-Perspective Evaluator & Teaching Radar (js/coach.js)"]
        APP --> C3D["3D Robot & Dino Coach + Speech Queue (js/coach3d.js)"]
        APP --> LAN["WebRTC P2P + E2EE Relay (js/lan.js)"]
        APP --> I18N["6-Language i18n & Auto-Detect (js/i18n.js)"]
        APP --> SFX["Procedural Web Audio SFX (js/sound.js)"]
        APP --> SVG["Glossy SVG X/O Marks (js/marks.js)"]
        I18N --> LINES["630 Playful Coach Lines (js/coach_lines.js)"]
        COACH --> AI
        COACH --> ENG
    end

    subgraph Cloud["Optional Cloud & Public Signaling"]
        C3D -- "GET /api/tts?lang&persona&text" --> TTS["Vercel Node.js Function (api/tts.mjs)"]
        TTS -- "7-day Edge CDN Cache" --> MSEDGE["Microsoft Neural TTS / Azure Speech"]
        C3D -. "Offline Fallback" .-> WEBSPEECH["Browser Web Speech API"]
        LAN -- "6-Digit Room Signaling & E2EE Relay" --> MQTT["Public MQTT over WSS Brokers"]
        LAN -- "Direct UDP/TCP DataChannel" --> PEER["Opponent Browser (WebRTC)"]
    end
```

---

## Directory Structure

```text
tic-tac-toe/
├── index.html              # 3-column adaptive layout, scoreboard & modals
├── package.json            # Runtime deps for /api/tts only (Node >= 22)
├── api/tts.mjs             # Vercel Serverless Function: Microsoft Neural TTS + 7d cache + metrics
├── css/style.css           # Adaptive UI, 3 themes, 3D Robot & Dino CSS rigs
├── js/
│   ├── coach_lines.js      # 630 funny coach lines (21 flavors × 6 languages)
│   ├── i18n.js             # 6-language dictionary (367 keys) & formatters
│   ├── marks.js            # Crisp SVG X / O marks & brand logo
│   ├── sound.js            # Zero-asset Web Audio procedural SFX
│   ├── engine.js           # Pure zero-DOM engine (Classic 3x3, Infinity 3-Piece, 4x4)
│   ├── ai.js               # Exact Minimax / Alpha-Beta AI (3 levels) & hint analyzer
│   ├── coach.js            # MY-perspective move evaluator & Teaching Mode live radar
│   ├── coach3d.js          # 3D Mecha Bot & Dino Buddy rigs, lip-sync & speech queue
│   ├── lan.js              # 6-digit MQTT signaling, WebRTC P2P & E2EE encrypted relay
│   └── app.js              # App controller, SVG winning line, clocks & LAN protocol
└── docs/screenshots/       # Real live screenshots
```

---

## Running & Deploying

### Option 1: Zero-Dependency Local Preview (Fastest)
```bash
git clone https://github.com/youyubestman/tic-tac-toe.git
cd tic-tac-toe
python3 -m http.server 8080
```
Open `http://localhost:8080` in your browser (speech automatically falls back to browser `speechSynthesis`).

### Option 2: Full Local Dev with Microsoft Neural TTS
Requires **Node.js >= 22**:
```bash
npm install
npx vercel dev
```

### Option 3: Deploy to Vercel
```bash
vercel deploy --prod
```
Or import the GitHub repository in [Vercel Dashboard](https://vercel.com/new) with Framework Preset **Other** and no build command. Optional `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` env vars seamlessly upgrade `/api/tts` to official Azure Cognitive Services Speech with automatic `msedge-tts` fallback.

---

<div align="center">
  <sub>Built with love for cozy family game nights ❤️ — Play now: <a href="https://tic-tac-toe-rust-five-67.vercel.app/?lang=en">tic-tac-toe-rust-five-67.vercel.app</a> · Sister project to <a href="https://github.com/youyubestman/chess">Family Chess</a></sub>
</div>
