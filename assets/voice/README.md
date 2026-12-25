# ボイス

## shion.mp3（シオン。試作）
- 音声合成: AivisSpeech、モデル「AI Maid K2-3481」1.0.0（制作者 uezo、ライセンス ACML 1.0。クレジット表記は任意）。
- 24本: 数字や方向が入らない21本と、「背後から被弾」3本（声では倍率の数字を省く）。
- 話し方: ふだん speedScale 1.12・pauseLengthScale 0.75。背後から被弾だけ speedScale 1.3・intonationScale 1.5・tempoDynamicsScale 1.3・pauseLengthScale 0.5。
- 高さ: 合成したままの声を、2半音低く・少し太くしてある（`tools/voice/pack.py` の `LOWER`・`FORMANT`）。話す速さは同じ。元の高さの声は `git show 7290a88:assets/voice/shion.mp3`。
- 作り直すとき: 台詞ごとの WAV（例 `kill_1.wav`）を1つのフォルダに入れて `python3 tools/voice/pack.py <フォルダ>`。
