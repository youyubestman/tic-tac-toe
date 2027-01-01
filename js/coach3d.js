/*
 * 3D 动态虚拟助教（🤖 机甲机器人 / 🦖 萌萌小恐龙 一键切换）+ 微软神经网络语音配音模块
 * - 分层 CSS 3D 透视 + 立体光影质感（真实视差、60fps 眼神跟随、眨眼、7 种搞笑表情动作）
 * - 优先使用微软神经网络语音（/api/tts + CDN/内存缓存），离线或纯静态托管自动回退浏览器 speechSynthesis
 * - 真实 Web Audio AnalyserNode 波形分析驱动 3D 口型同步 + 不打断 FIFO 语音队列
 */
(function (global) {
  'use strict';

  const LANG_BCP47 = {
    zh: 'zh-CN',
    ja: 'ja-JP',
    en: 'en-US',
    fr: 'fr-FR',
    de: 'de-DE',
    es: 'es-ES',
  };

  const PREFERRED_VOICES = {
    zh: ['yunxia', 'xiaoyi', 'tingting', 'ting-ting', 'meijia', 'sinji', 'xiaoxiao', 'google 普通话', 'mandarin', 'chinese'],
    ja: ['nanami', 'kyoko', 'haruka', 'o-ren', 'google 日本語', 'japanese'],
    en: ['ana', 'samantha', 'karen', 'aria', 'google us english', 'english'],
    fr: ['eloise', 'amelie', 'audrey', 'google français', 'french'],
    de: ['anna', 'helena', 'katja', 'google deutsch', 'german'],
    es: ['monica', 'paulina', 'elvira', 'google español', 'spanish'],
  };

  // 离线浏览器 Web Speech 兜底：自然清脆 5～6 岁小萌娃音调区间（🤖 男宝宝基准，🦖 女宝宝略高更软萌）
  const MOOD_VOICE_PROFILE = {
    brilliant: { pitch: 1.34, rate: 1.05 },
    excellent: { pitch: 1.3, rate: 1.03 },
    good: { pitch: 1.26, rate: 1.02 },
    inaccuracy: { pitch: 1.22, rate: 0.96 },
    blunder: { pitch: 1.38, rate: 1.08 },
    idle: { pitch: 1.26, rate: 1.01 },
    poke: { pitch: 1.36, rate: 1.06 },
  };

  const MAX_CACHE_ENTRIES = 48;
  const TTS_VOICE_VERSION = 'baby1';

  function sanitizeForSpeech(text) {
    if (!text) return '';
    return String(text)
      .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0E}\u{FE0F}\u{200D}]/gu, '')
      .replace(/[「」『』《》【】💡🚨🎉👏👑🌟👍🤔😱😴⚡🔥💥✨🤖🦖❌⭕⏳★]/g, ' ')
      .replace(/[!！]{2,}/g, '！')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function canUseNeuralEndpoint() {
    if (typeof global === 'undefined' || typeof global.fetch !== 'function') return false;
    if (typeof global.location === 'undefined') return false;
    const proto = global.location.protocol;
    return proto === 'https:' || proto === 'http:';
  }

  class CoachVoice {
    constructor(callbacks) {
      this.enabled = true;
      this.callbacks = callbacks || {};
      this.voices = [];
      this.speaking = false;
      this.busy = false;
      this.pendingItem = null;
      this.sessionId = 0;

      this.audioCache = new Map();
      this.inflightFetches = new Map();
      this.activeAbort = null;
      this.neuralBackoffUntil = 0;
      this.lastProvider = 'neural';

      this.audioCtx = null;
      this.analyser = null;
      this.analyserData = null;
      this.activeSource = null;
      this.activeHtmlAudio = null;
      this.activeObjectUrl = null;
      this.fallbackTimer = null;

      this._initVoices();
    }

    isSpeechSynthSupported() {
      return (
        typeof global !== 'undefined' &&
        'speechSynthesis' in global &&
        typeof global.SpeechSynthesisUtterance === 'function'
      );
    }

    _initVoices() {
      if (!this.isSpeechSynthSupported()) return;
      const load = () => {
        try {
          this.voices = global.speechSynthesis.getVoices() || [];
        } catch (_) {
          this.voices = [];
        }
      };
      load();
      if (typeof global.speechSynthesis.addEventListener === 'function') {
        global.speechSynthesis.addEventListener('voiceschanged', load);
      } else if ('onvoiceschanged' in global.speechSynthesis) {
        global.speechSynthesis.onvoiceschanged = load;
      }
    }

    _ensureAudioContext() {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.audioCtx) {
        if (global.TTTSound && global.TTTSound.ctx) {
          this.audioCtx = global.TTTSound.ctx;
        } else {
          this.audioCtx = new AudioCtx();
        }
      }
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      if (!this.analyser) {
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 256;
        this.analyser.smoothingTimeConstant = 0.55;
        this.analyserData = new Uint8Array(this.analyser.fftSize);
        this.analyser.connect(this.audioCtx.destination);
      }
      return this.audioCtx;
    }

    getAudioLevel() {
      if (!this.speaking) return 0;
      if (!this.activeSource || !this.analyser || !this.analyserData) return -1;
      try {
        this.analyser.getByteTimeDomainData(this.analyserData);
        let sum = 0;
        for (let i = 0; i < this.analyserData.length; i++) {
          const norm = (this.analyserData[i] - 128) / 128;
          sum += norm * norm;
        }
        const rms = Math.sqrt(sum / this.analyserData.length);
        return Math.min(1, rms * 4.2);
      } catch (_) {
        return -1;
      }
    }

    pickBrowserVoice(lang) {
      if (!this.voices.length && this.isSpeechSynthSupported()) {
        try {
          this.voices = global.speechSynthesis.getVoices() || [];
        } catch (_) {}
      }
      if (!this.voices.length) return null;
      const bcp = (LANG_BCP47[lang] || 'zh-CN').toLowerCase();
      const short = bcp.split('-')[0];
      const matches = this.voices.filter((v) => {
        const vl = (v.lang || '').toLowerCase().replace('_', '-');
        return vl === bcp || vl.startsWith(short + '-') || vl === short;
      });
      if (!matches.length) return null;

      const prefs = PREFERRED_VOICES[lang] || [];
      for (let i = 0; i < prefs.length; i++) {
        const found = matches.find((v) => (v.name || '').toLowerCase().includes(prefs[i]));
        if (found) return found;
      }
      const localMatch = matches.find((v) => v.localService);
      return localMatch || matches[0];
    }

    _cacheKey(clean, lang, tier, persona) {
      return `${persona}|${lang}|${tier}|${clean}`;
    }

    _putCache(key, buf) {
      if (this.audioCache.has(key)) {
        this.audioCache.delete(key);
      } else if (this.audioCache.size >= MAX_CACHE_ENTRIES) {
        const oldest = this.audioCache.keys().next().value;
        this.audioCache.delete(oldest);
      }
      this.audioCache.set(key, buf);
    }

    _fetchNeuralAudio(clean, lang, tier, persona, signal) {
      if (!canUseNeuralEndpoint()) return Promise.resolve(null);
      if (Date.now() < this.neuralBackoffUntil) return Promise.resolve(null);

      const key = this._cacheKey(clean, lang, tier, persona);
      if (this.audioCache.has(key)) {
        return Promise.resolve(this.audioCache.get(key));
      }
      if (this.inflightFetches.has(key)) {
        return this.inflightFetches.get(key);
      }

      const url = `/api/tts?v=${TTS_VOICE_VERSION}&lang=${encodeURIComponent(lang)}&tier=${encodeURIComponent(tier)}&persona=${encodeURIComponent(persona)}&text=${encodeURIComponent(clean)}`;
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timeoutId = setTimeout(() => {
        if (controller) controller.abort();
      }, 6500);

      if (signal && controller) {
        if (signal.aborted) {
          clearTimeout(timeoutId);
          return Promise.resolve(null);
        }
        signal.addEventListener('abort', () => controller.abort(), { once: true });
      }

      const promise = global
        .fetch(url, {
          method: 'GET',
          signal: controller ? controller.signal : undefined,
        })
        .then(async (resp) => {
          clearTimeout(timeoutId);
          if (!resp.ok) {
            if (resp.status === 404 || resp.status >= 500) {
              this.neuralBackoffUntil = Date.now() + 20000;
            }
            return null;
          }
          const ct = (resp.headers.get('content-type') || '').toLowerCase();
          if (!ct.includes('audio')) {
            this.neuralBackoffUntil = Date.now() + 20000;
            return null;
          }
          const buf = await resp.arrayBuffer();
          if (!buf || buf.byteLength < 256) return null;
          this._putCache(key, buf);
          return buf;
        })
        .catch(() => {
          clearTimeout(timeoutId);
          if (!signal || !signal.aborted) {
            this.neuralBackoffUntil = Date.now() + 15000;
          }
          return null;
        })
        .finally(() => {
          this.inflightFetches.delete(key);
        });

      this.inflightFetches.set(key, promise);
      return promise;
    }

    setEnabled(val) {
      this.enabled = !!val;
      if (!this.enabled) this.stop();
    }

    _cleanupCurrentAudio() {
      if (this.fallbackTimer) {
        clearTimeout(this.fallbackTimer);
        this.fallbackTimer = null;
      }
      if (this.activeAbort) {
        try {
          this.activeAbort.abort();
        } catch (_) {}
        this.activeAbort = null;
      }
      if (this.activeSource) {
        try {
          this.activeSource.onended = null;
          this.activeSource.stop(0);
          this.activeSource.disconnect();
        } catch (_) {}
        this.activeSource = null;
      }
      if (this.activeHtmlAudio) {
        try {
          this.activeHtmlAudio.onended = null;
          this.activeHtmlAudio.onerror = null;
          this.activeHtmlAudio.pause();
          this.activeHtmlAudio.src = '';
        } catch (_) {}
        this.activeHtmlAudio = null;
      }
      if (this.activeObjectUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
        try {
          URL.revokeObjectURL(this.activeObjectUrl);
        } catch (_) {}
        this.activeObjectUrl = null;
      }
      if (this.isSpeechSynthSupported()) {
        try {
          global.speechSynthesis.cancel();
        } catch (_) {}
      }
    }

    stop() {
      this.sessionId++;
      this.pendingItem = null;
      this.busy = false;
      this._cleanupCurrentAudio();
      if (this.speaking) {
        this.speaking = false;
        if (this.callbacks.onSpeakEnd) this.callbacks.onSpeakEnd();
      }
    }

    speak(text, opts) {
      const options = opts || {};
      const lang = options.lang || 'zh';
      const tier = options.tier || 'good';
      const persona = options.persona === 'dino' ? 'dino' : 'robot';
      const interrupt = Boolean(options.interrupt);
      const clean = sanitizeForSpeech(text);

      if (!this.enabled || !clean) {
        if (interrupt) this.stop();
        return false;
      }

      const item = { clean, lang, tier, persona };

      if (interrupt) {
        this.stop();
        this._playItem(item);
        return true;
      }

      if (this.busy) {
        this.pendingItem = item;
        this._fetchNeuralAudio(item.clean, item.lang, item.tier, item.persona, null);
        return true;
      }

      this._playItem(item);
      return true;
    }

    _finishItem(mySession) {
      if (mySession !== this.sessionId) return;
      this._cleanupCurrentAudio();
      const next = this.pendingItem;
      this.pendingItem = null;

      if (next && this.enabled) {
        this.speaking = false;
        if (this.callbacks.onSpeakEnd) this.callbacks.onSpeakEnd();
        this.busy = true;
        this.fallbackTimer = setTimeout(() => {
          if (mySession !== this.sessionId) return;
          this.fallbackTimer = null;
          this._playItem(next);
        }, 90);
        return;
      }

      this.busy = false;
      if (this.speaking) {
        this.speaking = false;
        if (this.callbacks.onSpeakEnd) this.callbacks.onSpeakEnd();
      }
    }

    async _playItem(item) {
      const mySession = ++this.sessionId;
      this.busy = true;

      const abortCtrl = typeof AbortController === 'function' ? new AbortController() : null;
      this.activeAbort = abortCtrl;

      const audioBuf = await this._fetchNeuralAudio(
        item.clean,
        item.lang,
        item.tier,
        item.persona,
        abortCtrl ? abortCtrl.signal : null
      );

      if (mySession !== this.sessionId || !this.enabled) return;
      this.activeAbort = null;

      if (audioBuf) {
        const played = await this._playMp3Buffer(audioBuf, mySession);
        if (played) {
          this.lastProvider = 'neural';
          return;
        }
        if (mySession !== this.sessionId || !this.enabled) return;
      }

      this.lastProvider = 'browser';
      this._playBrowserSpeech(item, mySession);
    }

    async _playMp3Buffer(arrayBuffer, mySession) {
      try {
        const ctx = this._ensureAudioContext();
        if (ctx) {
          if (ctx.state === 'suspended') {
            await ctx.resume().catch(() => {});
          }
          const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
          if (mySession !== this.sessionId || !this.enabled) return true;

          const source = ctx.createBufferSource();
          source.buffer = decoded;
          source.connect(this.analyser);
          this.activeSource = source;

          const durationMs = Math.ceil((decoded.duration || 2) * 1000);
          source.onended = () => this._finishItem(mySession);

          this.speaking = true;
          if (this.callbacks.onSpeakStart) this.callbacks.onSpeakStart();
          this.fallbackTimer = setTimeout(() => this._finishItem(mySession), durationMs + 1500);
          source.start(0);
          return true;
        }
      } catch (_) {}

      try {
        if (typeof Blob === 'function' && typeof Audio === 'function' && typeof URL !== 'undefined') {
          const blob = new Blob([arrayBuffer], { type: 'audio/mpeg' });
          const url = URL.createObjectURL(blob);
          const audio = new Audio(url);
          this.activeHtmlAudio = audio;
          this.activeObjectUrl = url;

          audio.onended = () => this._finishItem(mySession);
          audio.onerror = () => this._finishItem(mySession);

          this.speaking = true;
          if (this.callbacks.onSpeakStart) this.callbacks.onSpeakStart();
          await audio.play();
          return true;
        }
      } catch (_) {
        this._cleanupCurrentAudio();
      }
      return false;
    }

    _playBrowserSpeech(item, mySession) {
      const estimatedMs = Math.min(
        9000,
        Math.max(1500, item.clean.length * (item.lang === 'zh' || item.lang === 'ja' ? 210 : 80))
      );

      if (!this.isSpeechSynthSupported()) {
        this.speaking = true;
        if (this.callbacks.onSpeakStart) this.callbacks.onSpeakStart();
        this.fallbackTimer = setTimeout(() => this._finishItem(mySession), Math.min(2400, estimatedMs));
        return;
      }

      try {
        const utt = new global.SpeechSynthesisUtterance(item.clean);
        const profile = MOOD_VOICE_PROFILE[item.tier] || MOOD_VOICE_PROFILE.good;
        utt.lang = LANG_BCP47[item.lang] || 'zh-CN';
        utt.pitch = item.persona === 'dino' ? Math.min(1.54, profile.pitch + 0.14) : profile.pitch;
        utt.rate = profile.rate;
        utt.volume = 0.96;

        const voice = this.pickBrowserVoice(item.lang);
        if (voice) utt.voice = voice;

        utt.onstart = () => {
          if (mySession !== this.sessionId) return;
          this.speaking = true;
          if (this.callbacks.onSpeakStart) this.callbacks.onSpeakStart();
        };
        utt.onboundary = () => {
          if (mySession !== this.sessionId) return;
          if (this.callbacks.onSyllable) this.callbacks.onSyllable();
        };
        utt.onend = () => this._finishItem(mySession);
        utt.onerror = () => this._finishItem(mySession);

        this.speaking = true;
        if (this.callbacks.onSpeakStart) this.callbacks.onSpeakStart();
        this.fallbackTimer = setTimeout(() => this._finishItem(mySession), estimatedMs + 5000);
        global.speechSynthesis.speak(utt);
      } catch (_) {
        this._finishItem(mySession);
      }
    }
  }

  // =========================================================
  // 3D 立体双角色建模：🤖 机甲机器人 (robot) + 🦖 萌萌小恐龙 (dino)
  // =========================================================
  function buildRobotMarkup() {
    return `
      <div class="c3d-scene" data-mood="idle" data-persona="robot">
        <div class="c3d-bg-glow"></div>
        <div class="c3d-sparkle-ring" aria-hidden="true"></div>

        <div class="c3d-rig">
          <!-- Layer 0: 3D 地面投影 -->
          <div class="c3d-layer c3d-shadow-layer">
            <div class="c3d-floor-shadow"></div>
          </div>

          <!-- Layer 1: 机甲躯干、肩甲与发光能量核心 -->
          <div class="c3d-layer c3d-body-layer">
            <svg viewBox="0 0 180 180" class="c3d-svg" aria-hidden="true">
              <defs>
                <radialGradient id="c3d-bot-armor" cx="36%" cy="24%" r="76%">
                  <stop offset="0%" stop-color="#ffffff"/>
                  <stop offset="46%" stop-color="#dbe9fb"/>
                  <stop offset="84%" stop-color="#9cb7de"/>
                  <stop offset="100%" stop-color="#6985b3"/>
                </radialGradient>
                <radialGradient id="c3d-bot-blue" cx="36%" cy="22%" r="76%">
                  <stop offset="0%" stop-color="#5cc5ff"/>
                  <stop offset="52%" stop-color="#2575d6"/>
                  <stop offset="100%" stop-color="#143f87"/>
                </radialGradient>
                <radialGradient id="c3d-bot-core" cx="50%" cy="50%" r="55%">
                  <stop offset="0%" stop-color="#e8ffff"/>
                  <stop offset="52%" stop-color="#3bf0ff"/>
                  <stop offset="100%" stop-color="#0089c7"/>
                </radialGradient>
              </defs>
              <!-- 机甲肩垫 -->
              <ellipse cx="52" cy="139" rx="15" ry="13" fill="url(#c3d-bot-blue)" stroke="#b8e6ff" stroke-width="1.2"/>
              <ellipse cx="128" cy="139" rx="15" ry="13" fill="url(#c3d-bot-blue)" stroke="#b8e6ff" stroke-width="1.2"/>
              <!-- 颈部关节 -->
              <rect x="78" y="116" width="24" height="14" rx="6" fill="#4e6386"/>
              <!-- 圆润胸甲 -->
              <path d="M58 128 Q90 121 122 128 L126 162 Q90 174 54 162 Z" fill="url(#c3d-bot-armor)" stroke="#ffffff" stroke-width="1.4"/>
              <!-- 胸前蓝色机甲饰带 -->
              <path d="M64 134 L116 134 L112 152 Q90 158 68 152 Z" fill="url(#c3d-bot-blue)"/>
              <!-- 发光反应堆核心 -->
              <circle cx="90" cy="144" r="9.5" fill="#0d2957" stroke="#85e7ff" stroke-width="1.8"/>
              <circle cx="90" cy="144" r="6" fill="url(#c3d-bot-core)"/>
              <circle cx="88" cy="142" r="2" fill="#ffffff"/>
            </svg>
          </div>

          <!-- Layer 2: 3D 太空头盔 + 发光耳麦 + 玻璃面罩 -->
          <div class="c3d-layer c3d-head-layer">
            <svg viewBox="0 0 180 180" class="c3d-svg" aria-hidden="true">
              <defs>
                <radialGradient id="c3d-bot-head" cx="35%" cy="22%" r="74%">
                  <stop offset="0%" stop-color="#ffffff"/>
                  <stop offset="48%" stop-color="#e3eefc"/>
                  <stop offset="84%" stop-color="#a8c1e4"/>
                  <stop offset="100%" stop-color="#6d89b8"/>
                </radialGradient>
                <linearGradient id="c3d-bot-visor" x1="15%" y1="0%" x2="85%" y2="100%">
                  <stop offset="0%" stop-color="#223763"/>
                  <stop offset="52%" stop-color="#111d3a"/>
                  <stop offset="100%" stop-color="#0a1126"/>
                </linearGradient>
              </defs>
              <!-- 左右发光耳麦 -->
              <rect x="31" y="72" width="14" height="30" rx="7" fill="url(#c3d-bot-blue)" stroke="#b3e7ff" stroke-width="1.2"/>
              <rect x="35" y="79" width="4" height="16" rx="2" fill="#63f5ff"/>
              <rect x="135" y="72" width="14" height="30" rx="7" fill="url(#c3d-bot-blue)" stroke="#b3e7ff" stroke-width="1.2"/>
              <rect x="141" y="79" width="4" height="16" rx="2" fill="#63f5ff"/>

              <!-- 圆润流线头盔外壳 -->
              <rect x="42" y="42" width="96" height="82" rx="34" fill="url(#c3d-bot-head)" stroke="#ffffff" stroke-width="1.6"/>
              <!-- 头盔蓝色顶冠饰板 -->
              <path d="M58 45 Q90 36 122 45 L116 57 Q90 52 64 57 Z" fill="url(#c3d-bot-blue)"/>
              <!-- 额头高亮反光 -->
              <ellipse cx="76" cy="52" rx="18" ry="4.5" fill="rgba(255,255,255,0.48)" transform="rotate(-8 76 52)"/>

              <!-- 深邃高清电子面罩屏 -->
              <rect x="52" y="59" width="76" height="54" rx="22" fill="url(#c3d-bot-visor)" stroke="#62a8f5" stroke-width="2.2"/>
              <!-- 面罩玻璃斜向高光 -->
              <path d="M62 64 Q80 61 98 63 Q76 72 60 80 Z" fill="rgba(255,255,255,0.12)"/>
              <!-- 科技粉蓝数码腮红 -->
              <ellipse cx="62" cy="95" rx="7" ry="3.5" fill="rgba(85,232,255,0.28)"/>
              <ellipse cx="118" cy="95" rx="7" ry="3.5" fill="rgba(85,232,255,0.28)"/>
            </svg>
          </div>

          <!-- Layer 3: 3D 弹跳天线与发光能量球 -->
          <div class="c3d-layer c3d-crown-layer">
            <svg viewBox="0 0 180 180" class="c3d-svg" aria-hidden="true">
              <defs>
                <radialGradient id="c3d-bot-orb" cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stop-color="#ffffff"/>
                  <stop offset="45%" stop-color="#5cf4ff"/>
                  <stop offset="100%" stop-color="#0089db"/>
                </radialGradient>
              </defs>
              <!-- 天线底座与天线杆 -->
              <rect x="82" y="34" width="16" height="9" rx="4" fill="#2c6cc7"/>
              <line x1="90" y1="35" x2="90" y2="18" stroke="#85a8d8" stroke-width="4.2" stroke-linecap="round"/>
              <!-- 发光天线能量球 -->
              <circle cx="90" cy="14" r="9.5" fill="url(#c3d-bot-orb)" stroke="#ffffff" stroke-width="1.5"/>
              <circle cx="87" cy="11" r="2.8" fill="#ffffff"/>
            </svg>
          </div>

          <!-- Layer 4: 3D 电子屏幕灵动五官（60fps 追踪 LED 眼 + 实时声波口型） -->
          <div class="c3d-layer c3d-face-layer">
            <svg viewBox="0 0 180 180" class="c3d-svg" aria-hidden="true">
              <defs>
                <radialGradient id="c3d-led-cyan" cx="45%" cy="40%" r="60%">
                  <stop offset="0%" stop-color="#ecffff"/>
                  <stop offset="55%" stop-color="#48eeff"/>
                  <stop offset="100%" stop-color="#00a6e6"/>
                </radialGradient>
              </defs>

              <!-- 数码光条眉毛 -->
              <g class="c3d-brows">
                <path class="c3d-brow c3d-brow-l" d="M62 69 Q71 65 80 68" fill="none" stroke="#6ceeff" stroke-width="3" stroke-linecap="round"/>
                <path class="c3d-brow c3d-brow-r" d="M100 68 Q109 65 118 69" fill="none" stroke="#6ceeff" stroke-width="3" stroke-linecap="round"/>
              </g>

              <!-- 正常 LED 发光眼（追踪光标与落子） -->
              <g class="c3d-eyes-normal">
                <g class="c3d-eye-socket c3d-eye-l">
                  <ellipse cx="72" cy="83" rx="10.5" ry="11.5" fill="rgba(72,238,255,0.16)"/>
                  <g class="c3d-pupil-group">
                    <ellipse cx="72" cy="83" rx="7.6" ry="8.8" fill="url(#c3d-led-cyan)"/>
                    <circle cx="69.5" cy="79.5" r="2.8" fill="#ffffff"/>
                    <circle cx="74.5" cy="86" r="1.4" fill="#ffffff"/>
                  </g>
                </g>
                <g class="c3d-eye-socket c3d-eye-r">
                  <ellipse cx="108" cy="83" rx="10.5" ry="11.5" fill="rgba(72,238,255,0.16)"/>
                  <g class="c3d-pupil-group">
                    <ellipse cx="108" cy="83" rx="7.6" ry="8.8" fill="url(#c3d-led-cyan)"/>
                    <circle cx="105.5" cy="79.5" r="2.8" fill="#ffffff"/>
                    <circle cx="110.5" cy="86" r="1.4" fill="#ffffff"/>
                  </g>
                </g>
              </g>

              <!-- 闪亮金色星星 LED 眼（必胜/双杀） -->
              <g class="c3d-eyes-star">
                <path d="M72 71 L75.2 79.4 L83.5 82.8 L75.2 86.2 L72 94.5 L68.8 86.2 L60.5 82.8 L68.8 79.4 Z" fill="#ffd43b" stroke="#fff7cf" stroke-width="1.2"/>
                <path d="M108 71 L111.2 79.4 L119.5 82.8 L111.2 86.2 L108 94.5 L104.8 86.2 L96.5 82.8 L104.8 79.4 Z" fill="#ffd43b" stroke="#fff7cf" stroke-width="1.2"/>
              </g>

              <!-- 弯弯开心 LED 笑眼 -->
              <g class="c3d-eyes-happy">
                <path d="M62 85 Q72 72 82 85" fill="none" stroke="#5cf4ff" stroke-width="4.2" stroke-linecap="round"/>
                <path d="M98 85 Q108 72 118 85" fill="none" stroke="#5cf4ff" stroke-width="4.2" stroke-linecap="round"/>
              </g>

              <!-- 震惊警报圆眼 -->
              <g class="c3d-eyes-shock">
                <circle cx="72" cy="83" r="11" fill="none" stroke="#ff9f43" stroke-width="3.6"/>
                <circle cx="72" cy="83" r="3.6" fill="#ffec99"/>
                <circle cx="108" cy="83" r="11" fill="none" stroke="#ff9f43" stroke-width="3.6"/>
                <circle cx="108" cy="83" r="3.6" fill="#ffec99"/>
              </g>

              <!-- 休眠待机眼 -->
              <g class="c3d-eyes-sleep">
                <line x1="63" y1="84" x2="81" y2="84" stroke="#6290c8" stroke-width="3.6" stroke-linecap="round"/>
                <line x1="99" y1="84" x2="117" y2="84" stroke="#6290c8" stroke-width="3.6" stroke-linecap="round"/>
              </g>

              <!-- LED 发光嘴巴与实时波形口型 -->
              <g class="c3d-mouth-wrap">
                <path class="c3d-mouth-idle" d="M77 101 Q90 109 103 101" fill="none" stroke="#5cf4ff" stroke-width="3.6" stroke-linecap="round"/>
                <path class="c3d-mouth-bigsmile" d="M74 99 Q90 115 106 99 Z" fill="#42ecff" stroke="#b3fbff" stroke-width="1.4" stroke-linejoin="round"/>
                <path class="c3d-mouth-bigsmile-tongue" d="M81 104 Q90 109 99 104 Q90 101 81 104 Z" fill="#ffffff"/>
                <path class="c3d-mouth-think" d="M79 103 L85 100 L91 104 L97 100 L102 103" fill="none" stroke="#ffd43b" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
                <ellipse class="c3d-mouth-shock" cx="90" cy="103" rx="8.5" ry="7.5" fill="none" stroke="#ff7675" stroke-width="3.2"/>
                <ellipse class="c3d-mouth-sleep" cx="90" cy="103" rx="4.5" ry="2.6" fill="#5e87bf"/>
                <ellipse class="c3d-mouth-talk" cx="90" cy="102" rx="10" ry="6" fill="#42ecff" stroke="#c4fcff" stroke-width="1.6"/>
              </g>
            </svg>
          </div>

          <!-- Layer 5: 3D 悬浮机甲小手 -->
          <div class="c3d-layer c3d-hands-layer">
            <div class="c3d-hand c3d-hand-l" aria-hidden="true"></div>
            <div class="c3d-hand c3d-hand-r" aria-hidden="true"></div>
          </div>

          <!-- Layer 6: 3D 飘浮特效与声波 -->
          <div class="c3d-layer c3d-fx-layer" aria-hidden="true">
            <span class="c3d-fx c3d-fx-1"></span>
            <span class="c3d-fx c3d-fx-2"></span>
            <span class="c3d-fx c3d-fx-3"></span>
            <div class="c3d-voice-waves">
              <span></span><span></span><span></span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function buildDinoMarkup() {
    return `
      <div class="c3d-scene" data-mood="idle" data-persona="dino">
        <div class="c3d-bg-glow"></div>
        <div class="c3d-sparkle-ring" aria-hidden="true"></div>

        <div class="c3d-rig">
          <!-- Layer 0: 3D 地面投影 -->
          <div class="c3d-layer c3d-shadow-layer">
            <div class="c3d-floor-shadow"></div>
          </div>

          <!-- Layer 1: 萌萌恐龙身躯 + 奶黄肚皮 + 摇摆小尾巴 -->
          <div class="c3d-layer c3d-body-layer">
            <svg viewBox="0 0 180 180" class="c3d-svg" aria-hidden="true">
              <defs>
                <radialGradient id="c3d-dino-skin" cx="35%" cy="22%" r="76%">
                  <stop offset="0%" stop-color="#87eb9d"/>
                  <stop offset="48%" stop-color="#40be68"/>
                  <stop offset="88%" stop-color="#228c46"/>
                  <stop offset="100%" stop-color="#176632"/>
                </radialGradient>
                <radialGradient id="c3d-dino-belly" cx="45%" cy="28%" r="72%">
                  <stop offset="0%" stop-color="#fffce6"/>
                  <stop offset="65%" stop-color="#fce9a9"/>
                  <stop offset="100%" stop-color="#e5c86b"/>
                </radialGradient>
              </defs>
              <!-- 翘起的小恐龙尾巴 -->
              <path d="M122 146 Q152 146 158 124 Q142 134 126 132 Z" fill="url(#c3d-dino-skin)"/>
              <!-- 圆滚滚恐龙身躯 -->
              <path d="M54 124 Q90 112 126 124 Q138 152 124 168 Q90 176 56 168 Q42 152 54 124 Z" fill="url(#c3d-dino-skin)"/>
              <!-- 奶黄小肚皮与条纹 -->
              <ellipse cx="90" cy="148" rx="23" ry="20" fill="url(#c3d-dino-belly)"/>
              <path d="M74 143 Q90 148 106 143" fill="none" stroke="rgba(210,164,62,0.45)" stroke-width="2.4" stroke-linecap="round"/>
              <path d="M76 154 Q90 159 104 154" fill="none" stroke="rgba(210,164,62,0.45)" stroke-width="2.4" stroke-linecap="round"/>
            </svg>
          </div>

          <!-- Layer 2: 3D 圆润恐龙头 + 萌萌脸颊斑点 + 柔光高光 -->
          <div class="c3d-layer c3d-head-layer">
            <svg viewBox="0 0 180 180" class="c3d-svg" aria-hidden="true">
              <defs>
                <radialGradient id="c3d-dino-head" cx="36%" cy="24%" r="72%">
                  <stop offset="0%" stop-color="#9cf2ae"/>
                  <stop offset="46%" stop-color="#45c46e"/>
                  <stop offset="84%" stop-color="#258f49"/>
                  <stop offset="100%" stop-color="#176632"/>
                </radialGradient>
                <radialGradient id="c3d-dino-cheek" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stop-color="rgba(255,134,134,0.62)"/>
                  <stop offset="100%" stop-color="rgba(255,134,134,0)"/>
                </radialGradient>
              </defs>
              <!-- 圆鼓鼓的恐龙脑袋（带微微突出的萌萌下腮） -->
              <path d="M40 86 C38 54, 62 39, 90 39 C118 39, 142 54, 140 86 C140 112, 120 128, 90 128 C60 128, 40 112, 40 86 Z" fill="url(#c3d-dino-head)"/>
              <!-- 可爱浅绿斑点 -->
              <circle cx="52" cy="64" r="5.5" fill="rgba(24,108,52,0.22)"/>
              <circle cx="128" cy="62" r="4.8" fill="rgba(24,108,52,0.22)"/>
              <circle cx="132" cy="74" r="3" fill="rgba(24,108,52,0.18)"/>
              <!-- 额头水润光泽高光 -->
              <ellipse cx="75" cy="54" rx="16" ry="7" fill="rgba(255,255,255,0.34)" transform="rotate(-14 75 54)"/>
              <!-- 下巴奶黄过渡 -->
              <path d="M62 115 Q90 127 118 115 Q90 123 62 115 Z" fill="rgba(255,248,210,0.45)"/>
              <!-- 粉嫩小恐龙腮红 -->
              <ellipse cx="56" cy="96" rx="12" ry="7.2" fill="url(#c3d-dino-cheek)"/>
              <ellipse cx="124" cy="96" rx="12" ry="7.2" fill="url(#c3d-dino-cheek)"/>
            </svg>
          </div>

          <!-- Layer 3: 3D 橘金恐龙头冠小背棘 -->
          <div class="c3d-layer c3d-crown-layer">
            <svg viewBox="0 0 180 180" class="c3d-svg" aria-hidden="true">
              <defs>
                <linearGradient id="c3d-dino-spike" x1="20%" y1="0%" x2="80%" y2="100%">
                  <stop offset="0%" stop-color="#ffe066"/>
                  <stop offset="52%" stop-color="#ff922b"/>
                  <stop offset="100%" stop-color="#d9580e"/>
                </linearGradient>
              </defs>
              <!-- 三枚 Q 弹立体橙金背棘 -->
              <path d="M62 44 Q58 26 70 28 Q75 34 74 42 Z" fill="url(#c3d-dino-spike)" stroke="#fff4cc" stroke-width="1.2" stroke-linejoin="round"/>
              <path d="M81 40 Q88 14 96 18 Q101 26 99 40 Z" fill="url(#c3d-dino-spike)" stroke="#fff4cc" stroke-width="1.3" stroke-linejoin="round"/>
              <path d="M106 42 Q114 24 122 30 Q124 37 118 45 Z" fill="url(#c3d-dino-spike)" stroke="#fff4cc" stroke-width="1.2" stroke-linejoin="round"/>
            </svg>
          </div>

          <!-- Layer 4: 3D 灵动小恐龙五官（亮晶晶琥珀大眼 + 小鼻孔 + 萌萌小牙嘴巴） -->
          <div class="c3d-layer c3d-face-layer">
            <svg viewBox="0 0 180 180" class="c3d-svg" aria-hidden="true">
              <defs>
                <radialGradient id="c3d-dino-iris" cx="45%" cy="52%" r="58%">
                  <stop offset="0%" stop-color="#ffd452"/>
                  <stop offset="52%" stop-color="#c46b14"/>
                  <stop offset="100%" stop-color="#4d2204"/>
                </radialGradient>
              </defs>

              <!-- 俏皮小眉毛 -->
              <g class="c3d-brows">
                <path class="c3d-brow c3d-brow-l" d="M58 67 Q70 61 80 65" fill="none" stroke="#165e30" stroke-width="3.2" stroke-linecap="round"/>
                <path class="c3d-brow c3d-brow-r" d="M100 65 Q110 61 122 67" fill="none" stroke="#165e30" stroke-width="3.2" stroke-linecap="round"/>
              </g>

              <!-- 正常亮晶晶大眼（眼球追踪） -->
              <g class="c3d-eyes-normal">
                <g class="c3d-eye-socket c3d-eye-l">
                  <ellipse cx="70" cy="82" rx="11.5" ry="12.8" fill="#ffffff" stroke="#1d753b" stroke-width="1.4"/>
                  <g class="c3d-pupil-group">
                    <circle cx="71" cy="83" r="7.8" fill="url(#c3d-dino-iris)"/>
                    <circle cx="71" cy="83.5" r="4" fill="#18121e"/>
                    <circle cx="68" cy="79" r="3" fill="#ffffff"/>
                    <circle cx="74" cy="86.5" r="1.5" fill="rgba(255,255,255,0.92)"/>
                  </g>
                </g>
                <g class="c3d-eye-socket c3d-eye-r">
                  <ellipse cx="110" cy="82" rx="11.5" ry="12.8" fill="#ffffff" stroke="#1d753b" stroke-width="1.4"/>
                  <g class="c3d-pupil-group">
                    <circle cx="111" cy="83" r="7.8" fill="url(#c3d-dino-iris)"/>
                    <circle cx="111" cy="83.5" r="4" fill="#18121e"/>
                    <circle cx="108" cy="79" r="3" fill="#ffffff"/>
                    <circle cx="114" cy="86.5" r="1.5" fill="rgba(255,255,255,0.92)"/>
                  </g>
                </g>
              </g>

              <!-- 金色星星眼 -->
              <g class="c3d-eyes-star">
                <path d="M70 69 L73.5 78.5 L83 82 L73.5 85.5 L70 95 L66.5 85.5 L57 82 L66.5 78.5 Z" fill="#ffd43b" stroke="#fff7cf" stroke-width="1.2"/>
                <path d="M110 69 L113.5 78.5 L123 82 L113.5 85.5 L110 95 L106.5 85.5 L97 82 L106.5 78.5 Z" fill="#ffd43b" stroke="#fff7cf" stroke-width="1.2"/>
              </g>

              <!-- 弯弯开心笑眼 -->
              <g class="c3d-eyes-happy">
                <path d="M59 84 Q70 71 81 84" fill="none" stroke="#144d28" stroke-width="3.8" stroke-linecap="round"/>
                <path d="M99 84 Q110 71 121 84" fill="none" stroke="#144d28" stroke-width="3.8" stroke-linecap="round"/>
              </g>

              <!-- 惊呆大圆眼 -->
              <g class="c3d-eyes-shock">
                <circle cx="70" cy="82" r="13.5" fill="#ffffff" stroke="#1d753b" stroke-width="1.5"/>
                <circle cx="70" cy="82" r="4.2" fill="#18121e"/>
                <circle cx="110" cy="82" r="13.5" fill="#ffffff" stroke="#1d753b" stroke-width="1.5"/>
                <circle cx="110" cy="82" r="4.2" fill="#18121e"/>
              </g>

              <!-- 闭眼打盹 -->
              <g class="c3d-eyes-sleep">
                <path d="M59 83 Q70 90 81 83" fill="none" stroke="#144d28" stroke-width="3.4" stroke-linecap="round"/>
                <path d="M99 83 Q110 90 121 83" fill="none" stroke="#144d28" stroke-width="3.4" stroke-linecap="round"/>
              </g>

              <!-- 萌萌小恐龙鼻孔 -->
              <ellipse cx="84.5" cy="94" rx="2.2" ry="1.6" fill="#196b36"/>
              <ellipse cx="95.5" cy="94" rx="2.2" ry="1.6" fill="#196b36"/>

              <!-- 恐龙萌牙笑嘴与实时口型 -->
              <g class="c3d-mouth-wrap">
                <g class="c3d-mouth-idle">
                  <path d="M74 103 Q90 113 106 103" fill="none" stroke="#144d28" stroke-width="3.4" stroke-linecap="round"/>
                  <polygon points="81,106 85,112 89,107" fill="#ffffff"/>
                </g>
                <path class="c3d-mouth-bigsmile" d="M73 101 Q90 122 107 101 Z" fill="#c93b4b" stroke="#144d28" stroke-width="1.8" stroke-linejoin="round"/>
                <path class="c3d-mouth-bigsmile-tongue" d="M81 110 Q90 116 99 110 Q90 105 81 110 Z" fill="#ff94a8"/>
                <path class="c3d-mouth-think" d="M80 107 Q90 103 100 108" fill="none" stroke="#144d28" stroke-width="3.2" stroke-linecap="round"/>
                <ellipse class="c3d-mouth-shock" cx="90" cy="108" rx="9" ry="10.5" fill="#b8324c" stroke="#144d28" stroke-width="1.8"/>
                <ellipse class="c3d-mouth-sleep" cx="90" cy="106" rx="4" ry="3.2" fill="#d9687c"/>
                <ellipse class="c3d-mouth-talk" cx="90" cy="106" rx="9" ry="6.5" fill="#c4384a" stroke="#144d28" stroke-width="1.7"/>
              </g>
            </svg>
          </div>

          <!-- Layer 5: 3D 悬浮恐龙小爪子 -->
          <div class="c3d-layer c3d-hands-layer">
            <div class="c3d-hand c3d-hand-l" aria-hidden="true"></div>
            <div class="c3d-hand c3d-hand-r" aria-hidden="true"></div>
          </div>

          <!-- Layer 6: 3D 飘浮特效与声波 -->
          <div class="c3d-layer c3d-fx-layer" aria-hidden="true">
            <span class="c3d-fx c3d-fx-1"></span>
            <span class="c3d-fx c3d-fx-2"></span>
            <span class="c3d-fx c3d-fx-3"></span>
            <div class="c3d-voice-waves">
              <span></span><span></span><span></span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function build3DCharacterMarkup(persona) {
    return persona === 'dino' ? buildDinoMarkup() : buildRobotMarkup();
  }

  const FX_PRESETS_BY_PERSONA = {
    robot: {
      idle: ['⚡', '✨', ''],
      brilliant: ['⚡', '👑', '🎉'],
      excellent: ['⭐', '⚡', '🌟'],
      good: ['👍', '⚡', ''],
      inaccuracy: ['❓', '💭', ''],
      blunder: ['💦', '❗', '⚡'],
      sleeping: ['💤', 'z', 'Z'],
      poke: ['🤖', '⚡', '🎵'],
    },
    dino: {
      idle: ['🌿', '✨', ''],
      brilliant: ['🔥', '👑', '🎉'],
      excellent: ['⭐', '✨', '🌟'],
      good: ['👍', '🌿', ''],
      inaccuracy: ['❓', '💭', ''],
      blunder: ['💦', '❗', '💥'],
      sleeping: ['💤', 'z', 'Z'],
      poke: ['🦖', '😄', '🎵'],
    },
  };

  class Coach3D {
    constructor(mountEl, opts) {
      this.mountEl = mountEl;
      this.opts = opts || {};
      this.persona = this.opts.persona === 'dino' ? 'dino' : 'robot';
      this.mood = 'idle';
      this.speaking = false;
      this.targetRx = 0;
      this.targetRy = -8;
      this.currRx = 0;
      this.currRy = -8;
      this.pupilX = -1.6;
      this.pupilY = 0;
      this.targetPupilX = -1.6;
      this.targetPupilY = 0;
      this.talkPhase = 0;
      this.talkTargetAmp = 0;
      this.talkAmp = 0;
      this.rafId = null;
      this.blinkTimer = null;
      this.pokeTimer = null;
      this.eventsBound = false;
      this.reducedMotion =
        typeof global.matchMedia === 'function' &&
        global.matchMedia('(prefers-reduced-motion: reduce)').matches;

      this.voice = new CoachVoice({
        onSpeakStart: () => this.setSpeaking(true),
        onSyllable: () => {
          this.talkTargetAmp = 0.65 + Math.random() * 0.55;
        },
        onSpeakEnd: () => this.setSpeaking(false),
      });

      if (this.mountEl) {
        this._mount();
      }
    }

    _mount() {
      this._renderCharacter();
      if (!this.eventsBound) {
        this._bindEvents();
        this.eventsBound = true;
      }
      this._scheduleBlink();
      this._startLoop();
    }

    _renderCharacter() {
      if (!this.mountEl) return;
      this.mountEl.innerHTML = build3DCharacterMarkup(this.persona);
      this.sceneEl = this.mountEl.querySelector('.c3d-scene');
      this.rigEl = this.mountEl.querySelector('.c3d-rig');
      this.mouthTalkEl = this.mountEl.querySelector('.c3d-mouth-talk');
      this.pupils = Array.from(this.mountEl.querySelectorAll('.c3d-pupil-group'));
      this.eyesNormalEl = this.mountEl.querySelector('.c3d-eyes-normal');
      this.fxEls = [
        this.mountEl.querySelector('.c3d-fx-1'),
        this.mountEl.querySelector('.c3d-fx-2'),
        this.mountEl.querySelector('.c3d-fx-3'),
      ];
      this.setMood(this.mood, false);
      if (this.speaking && this.sceneEl) {
        this.sceneEl.classList.add('is-speaking');
      }
    }

    setPersona(persona, animate) {
      const next = persona === 'dino' ? 'dino' : 'robot';
      if (next === this.persona && this.sceneEl) return;
      this.persona = next;
      this._renderCharacter();
      if (animate && this.rigEl) {
        this.rigEl.classList.remove('c3d-react');
        void this.rigEl.offsetWidth;
        this.rigEl.classList.add('c3d-react');
      }
    }

    _bindEvents() {
      this._onPointerMove = (e) => {
        if (this.mood === 'sleeping' || !this.mountEl) return;
        const rect = this.mountEl.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const nx = Math.max(-1, Math.min(1, (e.clientX - cx) / 420));
        const ny = Math.max(-1, Math.min(1, (e.clientY - cy) / 300));
        this.targetRy = nx * 16;
        this.targetRx = -ny * 10;
        this.targetPupilX = nx * 2.8;
        this.targetPupilY = ny * 2.2;
      };

      this._onClick = () => {
        if (this.mood === 'sleeping') return;
        this.poke();
        if (typeof this.opts.onPoke === 'function') {
          this.opts.onPoke();
        }
      };

      this._onVisibility = () => {
        if (typeof document !== 'undefined' && document.hidden) {
          this._stopLoop();
        } else {
          this._startLoop();
        }
      };

      if (typeof global.addEventListener === 'function') {
        global.addEventListener('pointermove', this._onPointerMove, { passive: true });
      }
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this._onVisibility);
      }
      this.mountEl.addEventListener('click', this._onClick);
    }

    lookAtCell(row, col, size) {
      if (this.mood === 'sleeping') return;
      const maxIdx = Math.max(1, (size || 3) - 1);
      const mid = maxIdx / 2;
      this.targetRy = -14 + (col / maxIdx) * 8;
      this.targetRx = ((mid - row) / mid) * 9;
      this.targetPupilX = -2.4 + (col / maxIdx) * 1.4;
      this.targetPupilY = ((row - mid) / mid) * 2.1;
    }

    setMood(mood, triggerPop) {
      const next = mood || 'idle';
      this.mood = next;
      if (!this.sceneEl) return;
      this.sceneEl.dataset.mood = next;

      const personaFx = FX_PRESETS_BY_PERSONA[this.persona] || FX_PRESETS_BY_PERSONA.robot;
      const fx = personaFx[next] || personaFx.idle;
      for (let i = 0; i < this.fxEls.length; i++) {
        if (this.fxEls[i]) this.fxEls[i].textContent = fx[i] || '';
      }

      if (next === 'sleeping') {
        this.targetRx = -14;
        this.targetRy = 0;
        this.setSpeaking(false);
      } else if (next === 'inaccuracy') {
        this.targetRx = 4;
        this.targetRy = -12;
      } else if (next === 'blunder') {
        this.targetRx = 11;
        this.targetRy = -8;
      } else if (next === 'brilliant') {
        this.targetRx = 6;
        this.targetRy = -4;
      }

      if (triggerPop && this.rigEl) {
        this.rigEl.classList.remove('c3d-react');
        void this.rigEl.offsetWidth;
        this.rigEl.classList.add('c3d-react');
      }
    }

    poke() {
      if (this.mood === 'sleeping' || !this.sceneEl) return;
      const prevMood = this.mood;
      if (this.pokeTimer) clearTimeout(this.pokeTimer);
      this.sceneEl.dataset.mood = 'poke';
      const personaFx = FX_PRESETS_BY_PERSONA[this.persona] || FX_PRESETS_BY_PERSONA.robot;
      const fx = personaFx.poke;
      for (let i = 0; i < this.fxEls.length; i++) {
        if (this.fxEls[i]) this.fxEls[i].textContent = fx[i] || '';
      }
      if (this.rigEl) {
        this.rigEl.classList.remove('c3d-react');
        void this.rigEl.offsetWidth;
        this.rigEl.classList.add('c3d-react');
      }
      this.pokeTimer = setTimeout(() => {
        if (this.mood !== 'sleeping') {
          this.setMood(prevMood === 'poke' ? 'idle' : prevMood, false);
        }
      }, 950);
    }

    setSpeaking(active) {
      this.speaking = !!active;
      if (this.sceneEl) {
        this.sceneEl.classList.toggle('is-speaking', this.speaking);
      }
      if (!this.speaking) {
        this.talkTargetAmp = 0;
      }
    }

    speak(text, opts) {
      const options = Object.assign({ persona: this.persona }, opts || {});
      return this.voice.speak(text, options);
    }

    stopVoice() {
      this.voice.stop();
    }

    setVoiceEnabled(val) {
      this.voice.setEnabled(val);
    }

    _scheduleBlink() {
      if (this.blinkTimer) clearTimeout(this.blinkTimer);
      const delay = 2500 + Math.random() * 2600;
      this.blinkTimer = setTimeout(() => {
        if (this.eyesNormalEl && this.mood !== 'sleeping') {
          this.eyesNormalEl.classList.add('is-blinking');
          setTimeout(() => {
            if (this.eyesNormalEl) this.eyesNormalEl.classList.remove('is-blinking');
          }, 135);
        }
        this._scheduleBlink();
      }, delay);
    }

    _startLoop() {
      if (this.rafId || this.reducedMotion || typeof global.requestAnimationFrame !== 'function') return;
      const tick = (now) => {
        this.rafId = global.requestAnimationFrame(tick);
        const t = now * 0.001;

        const idleBreathY = this.mood === 'sleeping' ? Math.sin(t * 1.4) * 2.5 : Math.sin(t * 2.5) * 3.4;
        const idleRotZ =
          this.mood === 'inaccuracy'
            ? -10 + Math.sin(t * 1.8) * 2.2
            : this.mood === 'sleeping'
              ? Math.sin(t * 1.1) * 4
              : Math.sin(t * 1.6) * 2.6;
        const talkNod = this.speaking ? Math.sin(t * 13) * 2.8 * Math.max(0.35, this.talkAmp) : 0;

        this.currRx += (this.targetRx - this.currRx) * 0.09;
        this.currRy += (this.targetRy - this.currRy) * 0.09;
        this.pupilX += (this.targetPupilX - this.pupilX) * 0.14;
        this.pupilY += (this.targetPupilY - this.pupilY) * 0.14;

        if (this.rigEl) {
          this.rigEl.style.transform =
            `translateY(${idleBreathY.toFixed(2)}px) ` +
            `rotateX(${(this.currRx + talkNod).toFixed(2)}deg) ` +
            `rotateY(${this.currRy.toFixed(2)}deg) ` +
            `rotateZ(${idleRotZ.toFixed(2)}deg)`;
        }

        for (let i = 0; i < this.pupils.length; i++) {
          this.pupils[i].setAttribute(
            'transform',
            `translate(${this.pupilX.toFixed(2)} ${this.pupilY.toFixed(2)})`
          );
        }

        if (this.mouthTalkEl) {
          if (this.speaking) {
            const liveLevel = this.voice ? this.voice.getAudioLevel() : -1;
            let target;
            if (liveLevel >= 0) {
              target = liveLevel;
            } else {
              this.talkPhase += 0.34;
              const wave = 0.45 + 0.55 * Math.abs(Math.sin(this.talkPhase) * Math.cos(this.talkPhase * 0.63));
              target = Math.max(wave, this.talkTargetAmp);
              this.talkTargetAmp *= 0.86;
            }
            this.talkAmp += (target - this.talkAmp) * 0.38;
            const ry = 2.4 + this.talkAmp * 8.2;
            const rx = 7.4 + (1 - this.talkAmp * 0.22) * 3.0;
            this.mouthTalkEl.setAttribute('rx', rx.toFixed(2));
            this.mouthTalkEl.setAttribute('ry', ry.toFixed(2));
          } else {
            this.talkAmp *= 0.7;
          }
        }
      };
      this.rafId = global.requestAnimationFrame(tick);
    }

    _stopLoop() {
      if (this.rafId && typeof global.cancelAnimationFrame === 'function') {
        global.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }
  }

  const Coach3DModule = {
    Coach3D,
    CoachVoice,
    sanitizeForSpeech,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Coach3DModule;
  }
  global.TTTCoach3D = Coach3DModule;
})(typeof window !== 'undefined' ? window : globalThis);
