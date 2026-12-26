// ============================================================================
// 10-audio.js
// 効果音（WebAudio: MechAudio）: ロックオン・命中・アーマー低下の警告・UI。機体・武器・爆発・環境の音は 10b-sound-engine.js
// 主な定義: MechAudio
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const MechAudio = (() => {
  let ctx = null;
  let noiseBuffer = null;
  let enabled = true;
  let lastLowArmorBeep = 0;

  function ensureContext(force = false) {   // force: SE が OFF でも用意する（BGM のため）
    if (!enabled && !force) return null;
    try {
      if (!ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        ctx = new AudioCtx({ latencyHint: 'balanced' });   // 少しだけ余裕を持つ（既定の最短だと、描画が重い瞬間に音が途切れてバリバリ鳴る）
        const sampleRate = ctx.sampleRate || 44100;
        const len = Math.floor(sampleRate * 0.45);
        noiseBuffer = ctx.createBuffer(1, len, sampleRate);
        const data = noiseBuffer.getChannelData(0);
        const rng = createRng(0x5E5E);   // 音専用の乱数（鳴らすかどうかで見た目の乱数がずれないように）
        for (let i = 0; i < len; i++) data[i] = rng.next() * 2 - 1;
      }
      if (ctx.state !== 'running' && !document.hidden) {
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

  // 録音素材の音（16k の playUiSound）。読み込む前は false → 下の電子音
  const sampled = (name) => typeof playUiSound === 'function' && ensureContext() !== null && playUiSound(name);

  return {
    unlock() { ensureContext(true); },
    getContext() { return ctx; },   // まだ作っていなければ null（10b・16k が同じものを使う）
    isEnabled() { return enabled; },
    setEnabled(flag) { enabled = Boolean(flag); },
    playLock() {
      if (sampled('lock')) return;
      playTone('sine', 1320, 1320, 0.055, 0.07, 0);
      playTone('sine', 1760, 1760, 0.075, 0.08, 0.06);
    },
    playHit(shield = false) {
      if (sampled(shield ? 'hitShield' : 'hitArmor')) return;
      playTone('triangle', 980, 420, 0.05, 0.06);
    },
    playPlayerDamage(isLowArmor) {
      if (isLowArmor) {
        const now = performance.now();
        if (now - lastLowArmorBeep > 420) {
          lastLowArmorBeep = now;
          if (sampled('warn')) return;
          playTone('square', 880, 880, 0.07, 0.06, 0.05);
          playTone('square', 660, 660, 0.07, 0.06, 0.14);
        }
      }
    },
    playOverheat() {
      if (sampled('warn')) return;
      playTone('sawtooth', 520, 240, 0.14, 0.09, 0);
      playTone('sawtooth', 520, 240, 0.14, 0.09, 0.16);
    },
    playUiClick() {
      if (sampled('ui')) return;
      playTone('sine', 840, 1120, 0.04, 0.05);
    }
  };
})();

// 画面のどこに触れても、音を使えるようにする（起動画面の注意・スタジオ名のタップも含む。タイトルから曲を流すため。16m-bgm.js）
for (const t of ['click', 'touchend']) window.addEventListener(t, () => MechAudio.unlock(), { capture: true, passive: true });
