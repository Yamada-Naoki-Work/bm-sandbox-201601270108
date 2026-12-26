#!/bin/sh
# 使い方: GODOT=<Godot 4.8 の実行ファイル> ./build-web.sh → build/web/ に一式ができる
set -eu
mkdir -p build/web; touch build/.gdignore
"$GODOT" --headless --path . --import
"$GODOT" --headless --path . --export-release Web build/web/godot.html
cp web/index.html web/three.html web/three-scene.js web/three.min.js web/bench.js web/bench.css build/web/
cp web/pixel.html web/pixel-scene.js build/web/; mkdir -p build/web/pixel; cp pixel/*.png pixel/layout.json build/web/pixel/
