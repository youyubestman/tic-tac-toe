/*
 * 零素材 Web Audio API 实时合成音效模块
 * - 区分 X / O 清脆积木落子声、三子消消乐消散音效、警告叮咚、胜利号角与机器人/小恐龙俏皮音效
 */
(function (global) {
  'use strict';

  class SoundManager {
    constructor() {
      this.enabled = true;
      this.ctx = null;
    }

    ensureContext() {
      if (!this.enabled) return null;
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setEnabled(val) {
      this.enabled = !!val;
    }

    playWoodTap(startTime, freq, duration, volume) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const t = startTime || ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.44), t + duration);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(volume, t + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.001, t + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + duration + 0.01);

      const bufferSize = Math.floor(ctx.sampleRate * 0.03);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.24));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(freq * 3.0, t);
      filter.Q.setValueAtTime(1.8, t);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(volume * 0.36, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.03);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(t);
      noise.stop(t + 0.035);
    }

    playPlace(player) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      if (player === 'X') {
        this.playWoodTap(now, 320, 0.08, 0.22);
      } else {
        this.playWoodTap(now, 420, 0.085, 0.2);
      }
    }

    playMove() {
      this.playPlace('X');
    }

    // 三子消消乐：旧棋子消失的轻盈气泡音效
    playVanish() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(580, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.14);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.13, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.16);
    }

    playChime() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      [587.33, 783.99].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const t = now + idx * 0.09;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.15, t + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.24);
      });
    }

    playSwap() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      this.playWoodTap(now, 260, 0.075, 0.2);
      this.playWoodTap(now + 0.1, 350, 0.075, 0.2);
    }

    playWin() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        const t = now + idx * 0.1;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.18, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + (idx === 3 ? 0.55 : 0.24));
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.6);
      });
    }

    playDraw() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      [440, 392].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const t = now + idx * 0.15;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.14, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.36);
      });
    }

    playCoachSFX(tier) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      const playTone = (type, startFreq, endFreq, offset, dur, vol) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        const t = now + offset;
        osc.frequency.setValueAtTime(startFreq, t);
        if (endFreq && endFreq !== startFreq) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + dur);
        }
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(vol, t + Math.min(0.015, dur * 0.25));
        gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + dur + 0.02);
      };

      if (tier === 'brilliant') {
        playTone('triangle', 523.25, 523.25, 0.0, 0.1, 0.13);
        playTone('triangle', 659.25, 659.25, 0.08, 0.1, 0.13);
        playTone('triangle', 783.99, 783.99, 0.16, 0.11, 0.14);
        playTone('sine', 1046.5, 1174.66, 0.23, 0.28, 0.15);
      } else if (tier === 'excellent') {
        playTone('sine', 659.25, 659.25, 0.0, 0.11, 0.12);
        playTone('sine', 987.77, 1046.5, 0.08, 0.2, 0.12);
      } else if (tier === 'good') {
        playTone('sine', 523.25, 587.33, 0.0, 0.08, 0.1);
        playTone('sine', 659.25, 659.25, 0.07, 0.11, 0.1);
      } else if (tier === 'inaccuracy') {
        playTone('sine', 370, 290, 0.0, 0.11, 0.11);
        playTone('sine', 290, 415, 0.09, 0.15, 0.11);
      } else if (tier === 'blunder') {
        playTone('sawtooth', 620, 195, 0.0, 0.3, 0.07);
        playTone('triangle', 310, 175, 0.15, 0.22, 0.11);
      } else if (tier === 'poke') {
        // 俏皮机器人哔啵 / 小恐龙欢叫声
        playTone('sine', 520, 780, 0.0, 0.07, 0.11);
        playTone('triangle', 700, 980, 0.08, 0.09, 0.11);
      }
    }
  }

  global.TTTSound = new SoundManager();
})(typeof window !== 'undefined' ? window : globalThis);
