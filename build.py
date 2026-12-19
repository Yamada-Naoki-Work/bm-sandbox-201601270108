#!/usr/bin/env python3
"""
BallisticMessiah: 分割ソース -> 単一HTML ビルド

使い方:
    python build.py                       # dist/BallisticMessiah.html を出力
    python build.py path/to/output.html   # 出力先を指定

やること:
  - index.html の <link rel="stylesheet" href="css/style.css"> を <style> に展開
  - index.html の <script src="js/..."></script> を、その位置にインラインで展開
  - js/90-boot.js の GAME_PARTS に並んだゲーム本体(js/game/*.js)を、順に連結して
    <script type="text/plain" id="bm-game-bundle"> に同梱（three.js 読込後に実行される）
  - index.html の robots / googlebot meta（noindex・noai 等）が揃っていなければ失敗する
  - css/style.css と js/05-palette.js で同じ名前の色の値が食い違っていたら失敗する

ロジックの書き換えは一切しません（ファイルの中身をそのまま並べるだけ）。
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def die(msg):
    sys.exit(f"[ERROR] {msg}")


def read(rel):
    p = ROOT / rel
    if not p.is_file():
        die(f"ファイルが見つかりません: {rel}")
    return p.read_text(encoding="utf-8")


def check_inline_safe(rel, code):
    if re.search(r"</script", code, re.I):
        die(f"{rel}: '</script' を含むためHTMLに埋め込めません")
    if "<!--" in code:
        die(f"{rel}: '<!--' を含むためHTMLに埋め込めません")


# 検索エンジン・AI学習向けクローラーによる自動取得（インデックス・キャッシュ・画像収集・学習利用）を防ぐための必須指定。
# README の「ルール」にも書いてあります。外す場合は意図して build.py を書き換えてください。
_SEARCH_TOKENS = ("noindex", "nofollow", "noarchive", "noimageindex")
# name -> 必須トークン（noai / noimageai は AI 学習向けクローラーへの opt-out）
ROBOTS_REQUIRED = {
    "robots": _SEARCH_TOKENS + ("noai", "noimageai"),
    "googlebot": _SEARCH_TOKENS,
}


def check_robots_meta(html):
    for name, required in ROBOTS_REQUIRED.items():
        m = re.search(r'<meta\s+name="%s"\s+content="([^"]*)"' % name, html, re.I)
        if not m:
            die(f'index.html に <meta name="{name}"> がありません（検索エンジン・AI学習向けクローラーによる自動取得の防止指定）')
        tokens = {t.strip().lower() for t in m.group(1).split(",")}
        missing = [t for t in required if t not in tokens]
        if missing:
            die(f'<meta name="{name}"> に {", ".join(missing)} が足りません')


def parse_css_palette(css):
    pal = {}
    for m in re.finditer(r"--c-([a-z0-9-]+):\s*(\d+),\s*(\d+),\s*(\d+)", css):
        pal[m.group(1)] = (int(m.group(2)) << 16) | (int(m.group(3)) << 8) | int(m.group(4))
    return pal


def check_palette_sync(css):
    """css/style.css と js/05-palette.js のパレットを突き合わせる。"""
    js = read("js/05-palette.js")
    body = re.search(r"const BM_PALETTE = \{(.*?)\n\};", js, re.S)
    if not body:
        die("js/05-palette.js に BM_PALETTE が見つかりません")
    js_pal = {m.group(1): int(m.group(2), 16) for m in re.finditer(r"'([a-z0-9-]+)':\s*0x([0-9a-fA-F]{6})", body.group(1))}
    css_pal = parse_css_palette(css)
    for name, val in js_pal.items():
        if name in css_pal and css_pal[name] != val:
            die(f"色 '{name}' の値が CSS(#{css_pal[name]:06x}) と JS(#{val:06x}) で食い違っています")
    # JS 内で使っている色名が、パレットに存在するか
    for path in ["index.html"] + [str(p.relative_to(ROOT)) for p in sorted((ROOT / "js").rglob("*.js"))]:
        text = read(path)
        for m in re.finditer(r"bm(?:Hex|Css|Rgba)\('([^']+)'", text):
            if m.group(1) not in js_pal:
                die(f"{path}: 未定義の色名 '{m.group(1)}'（js/05-palette.js に追加してください）")


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist" / "BallisticMessiah.html"
    html = read("index.html")
    check_robots_meta(html)

    # --- CSS ---
    link = '<link rel="stylesheet" href="css/style.css">'
    if html.count(link) != 1:
        die("index.html に css/style.css の <link> が1個ありません")
    css = read("css/style.css")
    check_palette_sync(css)
    if "</style" in css.lower():
        die("css/style.css に '</style' が含まれています")
    html = html.replace(link, "<style>\n" + css.rstrip("\n") + "\n  </style>")

    # --- ゲーム本体バンドル ---
    boot = read("js/90-boot.js")
    m = re.search(r"const GAME_PARTS = \[(.*?)\];", boot, re.S)
    if not m:
        die("js/90-boot.js に GAME_PARTS が見つかりません")
    parts = re.findall(r"'(js/game/[^']+\.js)'", m.group(1))
    if not parts:
        die("GAME_PARTS が空です")
    chunks = []
    for rel in parts:
        code = read(rel)
        check_inline_safe(rel, code)
        chunks.append(code.rstrip("\n") + "\n")
    bundle = "\n".join(chunks)

    # --- <script src> のインライン展開 ---
    seen_boot = False

    def inline(match):
        nonlocal seen_boot
        rel = match.group(1)
        code = read(rel)
        check_inline_safe(rel, code)
        tag = "<script>\n" + code.rstrip("\n") + "\n  </script>"
        if rel == "js/90-boot.js":
            seen_boot = True
            return ('<script type="text/plain" id="bm-game-bundle">\n' + bundle + "  </script>\n  " + tag)
        return tag

    html = re.sub(r'<script src="(js/[^"]+)"></script>', inline, html)
    if not seen_boot:
        die("index.html に js/90-boot.js の <script> がありません")

    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding="utf-8")
    print(f"OK -> {out}  ({len(html.splitlines())} lines, game parts: {len(parts)})")


if __name__ == "__main__":
    main()
