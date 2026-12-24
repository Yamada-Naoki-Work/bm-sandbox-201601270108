// ============================================================================
// 10-audio.js
// 効果音（WebAudio: MechAudio）
// 主な定義: MechAudio
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const MechAudio = (() => {
  let ctx = null;
  let noiseBuffer = null;
  let enabled = true;
  let lastLowArmorBeep = 0;

  function ensureContext() {
    if (!enabled) return null;
    try {
      if (!ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        ctx = new AudioCtx();
        const sampleRate = ctx.sampleRate || 44100;
        const len = Math.floor(sampleRate * 0.45);
        noiseBuffer = ctx.createBuffer(1, len, sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = fxRandom() * 2 - 1;
        }
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return ctx;
    } catch (_) {
      return null;
    }
  }

  function playTone(type, startFreq, endFreq, duration, volume, delay = 0) {
    const ac = ensureContext();
    if (!ac) return;
    try {
      const t0 = ac.currentTime + delay;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, startFreq), t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(volume, t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.02);
    } catch (_) {}
  }

  function playNoise(filterType, freq, q, duration, volume, delay = 0) {
    const ac = ensureContext();
    if (!ac || !noiseBuffer) return;
    try {
      const t0 = ac.currentTime + delay;
      const src = ac.createBufferSource();
      src.buffer = noiseBuffer;
      const filter = ac.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(freq, t0);
      filter.Q.setValueAtTime(q, t0);
      const gain = ac.createGain();
      gain.gain.setValueAtTime(volume, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ac.destination);
      src.start(t0);
      src.stop(t0 + Math.min(duration + 0.02, noiseBuffer.duration));
    } catch (_) {}
  }

  return {
    unlock() { ensureContext(); },
    isEnabled() { return enabled; },
    setEnabled(flag) { enabled = Boolean(flag); },
    playShot(weaponCode) {
      if (weaponCode === 'ATR') {
        playTone('sawtooth', 1620, 95, 0.28, 0.15);
        playTone('triangle', 190, 36, 0.30, 0.18);
        playNoise('bandpass', 2100, 1.5, 0.18, 0.11);
      } else if (weaponCode === 'GR') {
        playNoise('lowpass', 760, 0.85, 0.22, 0.16);
        playTone('triangle', 260, 88, 0.18, 0.13);
      } else if (weaponCode === 'SG') {
        playNoise('lowpass', 1100, 0.7, 0.19, 0.18);
        playTone('triangle', 150, 42, 0.17, 0.15);
      } else {
        playTone('square', 680, 180, 0.07, 0.07);
        playNoise('bandpass', 1900, 1.4, 0.06, 0.07);
      }
    },
    // 安定射撃モード: 踵のアンカーを地面に打ち込む金属音
    playAnchor() {
      playTone('square', 240, 70, 0.12, 0.11);
      playNoise('bandpass', 950, 2.2, 0.14, 0.12);
      playTone('triangle', 130, 42, 0.22, 0.15, 0.05);
    },
    playBlade() {
      playTone('sawtooth', 920, 220, 0.20, 0.12);
      playTone('sine', 1650, 480, 0.16, 0.08, 0.02);
      playNoise('highpass', 2200, 1.2, 0.18, 0.09);
    },
    playBoost(heavy = false) {
      playNoise('bandpass', heavy ? 420 : 620, 0.9, heavy ? 0.26 : 0.18, heavy ? 0.13 : 0.09);
      playTone('sine', heavy ? 140 : 190, heavy ? 70 : 110, 0.18, 0.08);
    },
    playLock() {
      playTone('sine', 1320, 1320, 0.055, 0.07, 0);
      playTone('sine', 1760, 1760, 0.075, 0.08, 0.06);
    },
    playHit() {
      playTone('triangle', 980, 420, 0.05, 0.06);
    },
    // シールドが割れる: 縮むあいだの吸い込む音 → 放出の破裂音（11g-shield.js）
    playShieldPulse() {
      playTone('sawtooth', 220, 1400, 0.12, 0.07);
      playNoise('bandpass', 1800, 0.8, 0.28, 0.2, 0.12);
      playTone('sine', 190, 38, 0.38, 0.22, 0.12);
    },
    playExplosion() {
      playNoise('lowpass', 520, 0.8, 0.38, 0.20);
      playTone('sawtooth', 120, 32, 0.36, 0.16);
    },
    playPlayerDamage(isLowArmor) {
      playNoise('bandpass', 780, 1.0, 0.12, 0.12);
      playTone('sawtooth', 260, 95, 0.12, 0.11);
      if (isLowArmor) {
        const now = performance.now();
        if (now - lastLowArmorBeep > 420) {
          lastLowArmorBeep = now;
          playTone('square', 880, 880, 0.07, 0.06, 0.05);
          playTone('square', 660, 660, 0.07, 0.06, 0.14);
        }
      }
    },
    playOverheat() {
      playTone('sawtooth', 520, 240, 0.14, 0.09, 0);
      playTone('sawtooth', 520, 240, 0.14, 0.09, 0.16);
    },
    playUiClick() {
      playTone('sine', 840, 1120, 0.04, 0.05);
    }
  };
})();
