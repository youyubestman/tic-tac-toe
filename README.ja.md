<div align="center">

# ⭕❌ 親子まるばつゲーム · Family Tic-Tac-Toe

**ビルド不要・ブラウザだけで遊べる多言語まるばつゲーム —— 定番 3×3・引き分けなしの「3コマ消し」・4×4 四目並べの 3 ルール、しゃべる 3D 🤖 メカロボ & 🦖 ちび恐竜コーチ（Microsoft Neural TTS 対応）、リアルタイム練習ガイド、そしてサーバー不要の WebRTC 直結 + E2EE 暗号化リレー通信対戦を搭載。**

[![今すぐ遊ぶ](https://img.shields.io/badge/今すぐ遊ぶ-tic--tac--toe--rust--five--67.vercel.app-2f7d4d?style=for-the-badge&logo=vercel)](https://tic-tac-toe-rust-five-67.vercel.app/?lang=ja)
[![Vanilla JS](https://img.shields.io/badge/技術-ビルド不要%20ネイティブJS-f7df1e?style=for-the-badge&logo=javascript&logoColor=222)](js/app.js)
[![多言語](https://img.shields.io/badge/多言語-6言語自動判定-3b82f6?style=for-the-badge)](js/i18n.js)
[![通信対戦](https://img.shields.io/badge/通信対戦-WebRTC直結%20%2B%20E2EEリレー-8b5cf6?style=for-the-badge)](js/lan.js)

[English](README.md) · **日本語** · [简体中文](README.zh-CN.md)

<br>

![4×4 勝利ライン & 3D メカロボコーチ](docs/screenshots/hero-en.png)

</div>

---

## 主な特徴

- **3つのステップアップ・ルール**：
  - **⭕ 定番 3×3**：小さなお子さまでもすぐ覚えられる定番の三目並べ。
  - **✨ 3コマ消し（引き分けなし）**：盤上に残せるのは 1 人最大 3 個！4 個目を置くと点滅中の最も古いコマ（`⏳`）が消えるため、スピーディーで毎回必ず決着がつきます。
  - **🚀 4×4 四目並べ**：16 マスの拡張盤面で、縦・横・大きななめに 4 つ並べたら勝利！
- **4つの対戦モード**：2 人で同画面対戦 / AI 練習（入門・中級・達人：定番 3×3 達人は完全不敗）/ **練習ガイド**（やさしいロボ + 緑の `★` 必勝・おすすめマス＆赤の `⚠️` 危険マスを自動表示）/ **サーバー不要の通信対戦**。
- **しゃべる 3D 仮想コーチ（🤖 メカロボ & 🦖 ちび恐竜）**：
  - ワンクリックで 2 つの 3D キャラクターを切替。60fps の視線追従・まばたき・7 種の感情アクション・Web Audio 波形連動リップシンクを搭載。
  - 6 言語・計 630 パターンの楽しい応援セリフを、常に**プレイヤー目線**で Microsoft ニューラル音声（`/api/tts`、キャラ別ボイス対応）またはブラウザ音声で読み上げます。
- **サーバー不要の 6 桁部屋番号対戦**：
  - 6 桁の数字を伝えるだけで WebRTC P2P 直結（家庭内 Wi-Fi 約 1ms）。ファイアウォール環境では自動的に **ECDH P-256 + AES-256-GCM** 暗号化リレーへ切替。ネットなしでもオフラインコード（`TTT-O` / `TTT-A`）で対戦可能。
- **目にやさしい大画面・6言語対応**：`1440×900` から `2560×1300` まで崩れない 3 カラム設計、3 テーマ（**森林** / **木目** / **蒼空**）、リアルタイムスコアボード、SVG 勝利ライン演出、6 言語自動判定（中/日/英/仏/独/西）。

---

## 画面プレビュー

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/hero-zh.png" alt="練習ガイドと 3D メカロボ" />
      <br>
      <sub><b>練習ガイド & 🤖 メカロボ</b> — 緑の <code>★</code> おすすめマスとアイコン評価バッジ</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/infinity-zh.png" alt="3コマ消しと 3D ちび恐竜" />
      <br>
      <sub><b>3コマ消し & 🦖 ちび恐竜</b> — 点滅する <code>⏳</code> 消滅予告と順番バッジ</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/screenshots/lan-zh.png" alt="WebRTC P2P 通信対戦" width="76%" />
      <br>
      <sub><b>サーバー不要 WebRTC 通信対戦</b> — 1 ms 直結ステータス表示と <code>⇄ 先後交代</code></sub>
    </td>
  </tr>
</table>

---

## ローカル起動・デプロイ方法

```bash
# 依存なしですぐ起動（音声はブラウザ標準 Web Speech API に自動フォールバック）
git clone https://github.com/youyubestman/tic-tac-toe.git
cd tic-tac-toe
python3 -m http.server 8080

# /api/tts ニューラル音声を含めてローカル開発（Node.js >= 22）
npm install
npx vercel dev

# Vercel へ本番デプロイ
vercel deploy --prod
```

---

<div align="center">
  <sub>楽しい親子のボードゲーム時間に ❤️ — 今すぐ遊ぶ：<a href="https://tic-tac-toe-rust-five-67.vercel.app/?lang=ja">tic-tac-toe-rust-five-67.vercel.app</a> · 姉妹プロジェクト：<a href="https://github.com/youyubestman/chess">親子チェス（Family Chess）</a></sub>
</div>
