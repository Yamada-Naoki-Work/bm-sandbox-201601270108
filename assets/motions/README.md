# 最初から入れておく動き

Blender から書き出した動きのファイル（`.json`、`tools/blender/bm_motion.py`）をここに置き、`python3 build.py` を実行すると、全員のゲームに入る。

- ファイルの中の `name`（Blender のアクション名）が `JUMP` などの動作の名前と同じなら、試合でその動作に使う。名前が違うときは `"slot": "JUMP"` を足す。
- 使える動作の名前は `js/game/05b-rig-motion.js` の `RIG_MOTION_SLOTS`。
- 端末で「試合で使わない」に変えた人には、その設定が優先される。
