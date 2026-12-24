# 東京ステージの曲の書き出し
1. `git clone --depth 1 https://github.com/sgossner/VSCO-2-CE vsco`（CC0 の音源。約1GB。リポジトリには入れない）
2. `gcc -O3 -march=native -ffast-math -shared -fPIC choir.c -o choir.so -lm`
3. `python3 score.py`（和声の点検）→ `VSCO=./vsco python3 render.py`（約40秒。`mix.f32` ができる）
4. `ffmpeg -f f32le -ar 44100 -ac 2 -i mix.f32 -b:a 144k ../../assets/bgm/tokyo.mp3`

旋律と和音は `score.py`（`S` が旋律）。音量の釣り合いは `render.py` の `st`、合唱の人数は `cnt`、強弱は `DYN`。
小節数や速さを変えたら `js/game/16m-bgm.js` の `loop` も合わせる。
