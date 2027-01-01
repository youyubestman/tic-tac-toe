<div align="center">

# ⭕❌ 亲子井字棋 · Family Tic-Tac-Toe

**一款零构建、纯浏览器运行的多语言亲子井字棋游戏 —— 专为父母与小朋友设计，内置「经典 3×3 / 三子消消乐 / 4×4 四子连珠」三种玩法、会说话的 3D 🤖 机甲机器人与 🦖 萌萌小恐龙助教（支持微软神经网络配音）、实时教学对战安全雷达，以及零服务端 WebRTC 直连 + 端到端加密中继联机。**

[![在线试玩](https://img.shields.io/badge/在线试玩-tic--tac--toe--rust--five--67.vercel.app-2f7d4d?style=for-the-badge&logo=vercel)](https://tic-tac-toe-rust-five-67.vercel.app/?lang=zh)
[![原生 JS](https://img.shields.io/badge/技术栈-零框架原生%20JS-f7df1e?style=for-the-badge&logo=javascript&logoColor=222)](js/app.js)
[![多语言](https://img.shields.io/badge/多语言-6国语言自动识别-3b82f6?style=for-the-badge)](js/i18n.js)
[![联机对战](https://img.shields.io/badge/联机-WebRTC直连%20%2B%20E2EE加密中继-8b5cf6?style=for-the-badge)](js/lan.js)

[English](README.md) · [日本語](README.ja.md) · **简体中文**

<br>

![亲子井字棋 教学对战与 3D 机甲机器人助教](docs/screenshots/hero-zh.png)

</div>

---

## 项目简介

继 [亲子国际象棋（Family Chess）](https://github.com/youyubestman/chess) 之后，这是爸爸专门为另一个儿子打造的姊妹篇网页棋类游戏 —— **免安装、免注册、零服务端部署**，打开浏览器就能一起快乐对弈！

### 核心亮点
- **三种由浅入深的趣味玩法**：
  - **⭕ 经典 3×3**：经典三子连珠，最适合小朋友建立棋盘横竖斜连线意识与攻防习惯。
  - **✨ 三子消消乐（永不和棋）**：每人棋盘上最多保留 3 颗棋子！放下第 4 颗子时，闪烁标有 `⏳` 的最早棋子自动消失，节奏紧张刺激且彻底告别无聊平局！
  - **🚀 4×4 四子连珠**：16 格大棋盘升级挑战，率先连成 4 子赢取胜利，策略感拉满。
- **四种模式全家畅玩**：双人同屏、人机练习（入门 / 进阶 / 大师 —— 经典 3×3 大师难度经全状态空间验证 **100% 不败**）、**教学对战**（实时标出绿格 `★` 必胜/必防/双杀好格与红格 `⚠️` 危险漏防格）、6 位房间号远程/局域网联机。
- **双形象 3D 语音小助教（🤖 机甲机器人 / 🦖 萌萌小恐龙）**：
  - 纯 CSS 3D 七层景深建模，支持 **🤖 机甲机器人** 与 **🦖 萌萌小恐龙** 一键切换，具备 60fps 眼神跟随、自然眨眼、7 种搞笑表情动作、Web Audio 实时波形口型同步。
  - 6 国语言共 630 条活泼鼓励话术，全程站在**我方视角**点评，并通过 `/api/tts` 接入微软神经网络配音（机器人与小恐龙拥有专属不同音色 + 7 天边缘 CDN 缓存），离线时自动平滑降级为浏览器自带语音。
- **零服务端 6 位房号联机 + 自动加密中继**：
  - 报出 6 位数字即可 WebRTC 点对点直连（家庭 Wi-Fi 约 1ms 延迟），也支持完全断网可用的「离线连接码模式（`TTT-O` / `TTT-A`）」。
  - 跨网穿透受限时自动无缝切换 **ECDH P-256 + AES-256-GCM 端到端加密中继**，支持断线自动重连、跨设备接管、常驻 `⇄ 换边重开` 与防骚扰悔棋限制。
- **适童适老大屏界面 + 6 国语言**：完整适配 `1440×900` 到 `2560×1300` 大屏无溢出，默认护眼**森林**主题（支持原木 / 蔚蓝切换），内置实时比分栏、发光 SVG 胜利连线动画与零素材 Web Audio 合成音效。

---

## 界面实机展示

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/infinity-zh.png" alt="三子消消乐与 3D 萌萌小恐龙助教" />
      <br>
      <sub><b>三子消消乐 & 🦖 萌萌小恐龙</b> — 闪烁 <code>⏳</code> 消失预告、棋子顺序角标与消子棋谱</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/hero-en.png" alt="4×4 进阶模式与英文界面" />
      <br>
      <sub><b>4×4 四子连珠 & 发光胜利连线</b> — 实时比分统计与英文界面展示</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/screenshots/lan-zh.png" alt="零服务端 WebRTC 局域网直连联机" width="76%" />
      <br>
      <sub><b>零服务端 WebRTC 点对点联机</b> — 1 ms 实时网络测速面板与一键 <code>⇄ 换边重开</code></sub>
    </td>
  </tr>
</table>

---

## 架构设计

```mermaid
flowchart TD
    UI["浏览器界面 (index.html + css/style.css)"] --> APP["主控制器与状态机 (js/app.js)"]

    subgraph Core["纯浏览器零构建模块"]
        APP --> ENG["纯逻辑引擎：经典3x3 / 三子消消乐 / 4x4 (js/engine.js)"]
        APP --> AI["Minimax 与 Alpha-Beta 搜索 AI (js/ai.js)"]
        APP --> COACH["我方视角点评与教学安全雷达 (js/coach.js)"]
        APP --> C3D["3D 机器人/恐龙形象与语音队列 (js/coach3d.js)"]
        APP --> LAN["WebRTC 直连与 E2EE 加密中继 (js/lan.js)"]
        APP --> I18N["6国语言词典与自动检测 (js/i18n.js)"]
        APP --> SFX["Web Audio 合成音效 (js/sound.js)"]
        APP --> SVG["高清矢量 SVG X/O 棋子 (js/marks.js)"]
        I18N --> LINES["630 条助教搞笑话术库 (js/coach_lines.js)"]
        COACH --> AI
        COACH --> ENG
    end

    subgraph Cloud["可选云端与公共信令"]
        C3D -- "GET /api/tts?lang&persona&text" --> TTS["Vercel Node.js 云函数 (api/tts.mjs)"]
        TTS -- "7 天边缘 CDN 缓存" --> MSEDGE["微软神经网络 TTS / Azure Speech"]
        C3D -. "离线自动降级" .-> WEBSPEECH["浏览器 Web Speech API"]
        LAN -- "6位房号信令与加密中继" --> MQTT["公共 MQTT over WSS 节点"]
        LAN -- "点对点 UDP/TCP 通道" --> PEER["对手浏览器 (WebRTC)"]
    end
```

---

## 目录结构

```text
tic-tac-toe/
├── index.html                 # 主页面三栏响应式结构、比分栏与弹窗
├── package.json               # /api/tts 运行依赖（Node >= 22, msedge-tts, @vercel/functions）
├── .gitignore                 # 忽略 .vercel、node_modules、.DS_Store、.env
├── .vercelignore              # 部署到 Vercel 时自动忽略 docs/ 与 README 文档
├── api/
│   └── tts.mjs                # Vercel Serverless 云函数：机器人/恐龙专属神经网络配音 + 7天缓存 + 指标埋点
├── css/
│   └── style.css              # 适童适老三栏布局、3套配色主题、3D 机器人/恐龙骨骼动画
├── js/
│   ├── coach_lines.js         # 6国语言 × 21种情境共 630 条防重复搞笑话术
│   ├── i18n.js                # 6国语言词典（367词条）、浏览器语言自动检测与格式化
│   ├── marks.js               # 高清立体矢量 SVG X/O 棋子与品牌图标
│   ├── sound.js               # Web Audio API 零素材合成音效
│   ├── engine.js              # 纯逻辑井字棋引擎（经典 3×3 / 三子消消乐 / 4×4 四连）
│   ├── ai.js                  # 精确 Minimax / Alpha-Beta 剪枝 AI（3难度）与落子提示分析
│   ├── coach.js               # 我方视角走法评估与教学对战实时全盘安全雷达
│   ├── coach3d.js             # 3D 机甲机器人 / 萌萌小恐龙渲染、眼神跟随、口型同步与语音队列
│   ├── lan.js                 # 6位房间号信令、WebRTC 直连、ECDH/AES-256-GCM 加密中继与重连
│   └── app.js                 # 应用主控、胜利连线动画、比分统计、计时器与联机协议
└── docs/
    └── screenshots/           # 供英/日/中 README 展示的实机高清截图
```

---

## 本地运行与一键部署

### 方式一：零依赖本地静态运行（最快）
```bash
git clone https://github.com/youyubestman/tic-tac-toe.git
cd tic-tac-toe
python3 -m http.server 8080
```
打开浏览器访问 `http://localhost:8080` 即可开玩（语音自动平滑降级为浏览器原生朗读）。

### 方式二：完整本地开发（含微软神经网络配音）
需要 **Node.js >= 22**：
```bash
npm install
npx vercel dev
```

### 方式三：部署到 Vercel
```bash
vercel deploy --prod
```
也可在 [Vercel Dashboard](https://vercel.com/new) 直接导入本 GitHub 仓库（Framework Preset 选 **Other**，无需 Build Command）。支持配置可选环境变量 `AZURE_SPEECH_KEY` 与 `AZURE_SPEECH_REGION` 升级官方 Azure 语音服务。

---

<div align="center">
  <sub>献给家里另一位小小棋手的温馨对弈时光 ❤️ — 立即开局：<a href="https://tic-tac-toe-rust-five-67.vercel.app/?lang=zh">tic-tac-toe-rust-five-67.vercel.app</a> · 姊妹项目：<a href="https://github.com/youyubestman/chess">亲子国际象棋（Family Chess）</a></sub>
</div>
