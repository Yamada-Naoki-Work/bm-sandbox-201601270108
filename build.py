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
  - HUDの光彩（グロー）を共通の値（--hud-glow-* / hudGlowFilter・applyHudGlow）を使わずに直書きしていたら失敗する
  - js/ の中で Math.random() を直接使っていたら失敗する（simRandom / fxRandom を使う。js/08-rng.js だけ例外）
  - docs/weapons.md の表（武器の数値の元データ）を読み取り、js/06-weapons-data.js を自動生成する
    （書式の誤りや項目の不足があれば、場所を示して失敗する）

ロジックの書き換えは一切しません（ファイルの中身をそのまま並べるだけ）。
"""
import base64
import json
import re
import sys
import unicodedata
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


# ---------------------------------------------------------------------------
# 武器パラメータ: docs/weapons.md（元データ）-> js/06-weapons-data.js（自動生成）
# ---------------------------------------------------------------------------
WEAPONS_MD = "docs/weapons.md"
WEAPONS_JS = "js/06-weapons-data.js"
_NUM = r"-?\d+(?:\.\d+)?"
# (キー, 型)。出力もこの順に並べる。型: str / bool / num / int / hex / css / rgba
WEAPON_FIELDS = [
    ("hudName", "str"), ("name", "str"), ("isMelee", "bool"),
    ("minRange", "num"), ("maxRange", "num"),
    ("lockStartTime", "num"), ("lockCompletionTime", "num"), ("lockDuration", "num"),
    ("reloadTime", "num"), ("burstCount", "int"), ("burstInterval", "num"), ("pellets", "int"),
    ("spread", "num"), ("totalDamage", "num"), ("impactForce", "num"),
    ("recoil", "num"), ("recoilKick", "num"), ("vibrate", "num"), ("bulletSpeed", "num"),
    ("color", "hex"), ("cssColor", "css"), ("cssBg", "rgba"),
]
ENEMY_GRENADE_KEYS = ["minRange", "maxRange", "blastRadius", "flightTime", "arcHeight",
                      "reloadTime", "damage", "impactForce", "flashLeadTime"]


def md_section(lines, heading, src=WEAPONS_MD):
    """`## 見出し` / `### 見出し` の本文（次の同レベル以上の見出しまで）を返す。"""
    level = len(heading) - len(heading.lstrip("#"))
    start = None
    for i, ln in enumerate(lines):
        if ln.strip() == heading:
            start = i + 1
            break
    if start is None:
        die(f"{src}: 見出し '{heading}' が見つかりません")
    end = len(lines)
    for j in range(start, len(lines)):
        m = re.match(r"(#+)\s", lines[j])
        if m and len(m.group(1)) <= level:
            end = j
            break
    return lines[start:end]


def md_table(section, where, src=WEAPONS_MD):
    """セクション内の最初の表を、セルのリストの行リストで返す（見出し行・区切り行は除く）。"""
    rows, started = [], False
    for ln in section:
        s = ln.strip()
        if s.startswith("|"):
            started = True
            cells = [c.strip() for c in s.strip("|").split("|")]
            if all(re.fullmatch(r":?-{3,}:?", c) for c in cells):
                continue
            rows.append(cells)
        elif started:
            break
    if len(rows) < 2:
        die(f"{src}: '{where}' の表が見つかりません")
    return rows[1:], rows[0]


def row_key(cell, where, src=WEAPONS_MD):
    m = re.search(r"`([^`]+)`", cell)
    if not m:
        die(f"{src}: '{where}' の行 '{cell}' に、項目名（`バッククォート`で囲んだ名前）がありません")
    return m.group(1)


def js_str(s):
    return "'" + s.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "\\n") + "'"


def generate_weapons_data():
    text = read(WEAPONS_MD)
    lines = text.splitlines()
    pal = load_js_palette()

    # --- 装備 ---
    rows, _ = md_table(md_section(lines, "## 装備"), "装備")
    equip = {}
    for cells in rows:
        equip[row_key(cells[0], "装備")] = cells[1]
    pools, equipped = {}, {}
    for arm in ("LEFT", "RIGHT"):
        k = f"ARM_WEAPON_POOLS.{arm}"
        if k not in equip:
            die(f"{WEAPONS_MD}: '装備' の表に `{k}` の行がありません")
        pools[arm] = re.findall(r"`([A-Za-z0-9]+)`", equip[k])
        if not pools[arm]:
            die(f"{WEAPONS_MD}: `{k}` に武器コードがありません")
        k2 = f"equippedArms.{arm}"
        if k2 not in equip:
            die(f"{WEAPONS_MD}: '装備' の表に `{k2}` の行がありません")
        m = re.search(r"`([A-Za-z0-9]+)`", equip[k2])
        if not m:
            die(f"{WEAPONS_MD}: `{k2}` に武器コードがありません")
        equipped[arm] = m.group(1)

    # --- 武器の一覧 ---
    rows, header = md_table(md_section(lines, "## 武器の一覧"), "武器の一覧")
    codes = []
    for h in header[1:]:
        m = re.fullmatch(r"\*\*([A-Za-z0-9]+)\*\*", h)
        if not m:
            die(f"{WEAPONS_MD}: '武器の一覧' の見出し '{h}' は **コード** の形で書いてください")
        codes.append(m.group(1))
    if len(set(codes)) != len(codes):
        die(f"{WEAPONS_MD}: '武器の一覧' に同じ武器コードが重複しています")
    table = {}
    labels = {}
    for cells in rows:
        key = row_key(cells[0], "武器の一覧")
        labels[key] = re.sub(r"\s*`[^`]+`\s*", "", cells[0]).strip()
        if len(cells) != len(codes) + 1:
            die(f"{WEAPONS_MD}: '武器の一覧' の `{key}` の行の列数が、武器の数（{len(codes)}）と合いません")
        table[key] = cells[1:]
    known = {k for k, _ in WEAPON_FIELDS}
    for key in table:
        if key not in known:
            die(f"{WEAPONS_MD}: '武器の一覧' に未知の項目 `{key}` があります")
    for key, _ in WEAPON_FIELDS:
        if key not in table:
            die(f"{WEAPONS_MD}: '武器の一覧' に項目 `{key}` の行がありません")

    descs = {}
    for ln in md_section(lines, "### 武器の説明"):
        m = re.match(r"-\s+\*\*([A-Za-z0-9]+)\*\*\s*[:：]\s*(.+)$", ln.strip())
        if m:
            descs[m.group(1)] = m.group(2).strip()

    weapons = {}
    for ci, code in enumerate(codes):
        w = {}
        for key, typ in WEAPON_FIELDS:
            raw = table[key][ci].strip()
            where = f"武器 {code} の `{key}`"
            if typ == "str":
                v = raw.strip("`")
                if not v:
                    die(f"{WEAPONS_MD}: {where} が空です")
                if key == "hudName" and not re.fullmatch(r"[A-Za-z0-9]{1,8}", v):
                    die(f"{WEAPONS_MD}: {where} は英数字8文字以内で書いてください（'{v}'）")
                w[key] = js_str(v)
            elif typ == "bool":
                if raw not in ("はい", "いいえ"):
                    die(f"{WEAPONS_MD}: {where} は「はい」か「いいえ」で書いてください（'{raw}'）")
                w[key] = "true" if raw == "はい" else "false"
            elif typ in ("num", "int"):
                if not re.fullmatch(_NUM, raw) or float(raw) < 0:
                    die(f"{WEAPONS_MD}: {where} は0以上の数値で書いてください（'{raw}'）")
                if typ == "int" and (not re.fullmatch(r"\d+", raw) or int(raw) < 1):
                    die(f"{WEAPONS_MD}: {where} は1以上の整数で書いてください（'{raw}'）")
                w[key] = raw
            elif typ in ("hex", "css"):
                if raw not in pal:
                    die(f"{WEAPONS_MD}: {where} の色名 '{raw}' が js/05-palette.js にありません")
                w[key] = f"bmHex('{raw}')" if typ == "hex" else f"bmCss('{raw}')"
            elif typ == "rgba":
                m = re.fullmatch(r"([a-z0-9-]+)\s*/\s*(" + _NUM + r")", raw)
                if not m or m.group(1) not in pal or not (0 <= float(m.group(2)) <= 1):
                    die(f"{WEAPONS_MD}: {where} は「色名 / 不透明度(0〜1)」の形で、色名は js/05-palette.js にあるものを書いてください（'{raw}'）")
                w[key] = f"bmRgba('{m.group(1)}', {m.group(2)})"
        f = {k: float(table[k][ci]) for k in ("minRange", "maxRange", "lockStartTime", "lockCompletionTime")}
        if f["minRange"] > f["maxRange"]:
            die(f"{WEAPONS_MD}: 武器 {code} は minRange が maxRange より大きくなっています")
        if f["lockStartTime"] > f["lockCompletionTime"]:
            die(f"{WEAPONS_MD}: 武器 {code} は lockStartTime が lockCompletionTime より大きくなっています")
        if code not in descs:
            die(f"{WEAPONS_MD}: '武器の説明' に武器 {code} の説明（- **{code}**: ...）がありません")
        w["desc"] = js_str(descs[code])
        weapons[code] = w
    for code in descs:
        if code not in weapons:
            die(f"{WEAPONS_MD}: '武器の説明' に、'武器の一覧' にない武器 {code} があります")
    for arm in ("LEFT", "RIGHT"):
        for c in pools[arm]:
            if c not in weapons:
                die(f"{WEAPONS_MD}: `ARM_WEAPON_POOLS.{arm}` の {c} は、'武器の一覧' にありません")
        if equipped[arm] not in pools[arm]:
            die(f"{WEAPONS_MD}: `equippedArms.{arm}` の {equipped[arm]} が、その腕に装備できる武器に入っていません")

    # --- 敵の榴弾・通常弾 ---
    rows, _ = md_table(md_section(lines, "## 敵の榴弾"), "敵の榴弾")
    grenade = {}
    for cells in rows:
        key = row_key(cells[0], "敵の榴弾")
        m = re.match(_NUM, cells[1])
        if not m:
            die(f"{WEAPONS_MD}: '敵の榴弾' の `{key}` は数値で始めてください（'{cells[1]}'）")
        grenade[key] = m.group(0)
    for key in ENEMY_GRENADE_KEYS:
        if key not in grenade:
            die(f"{WEAPONS_MD}: '敵の榴弾' に項目 `{key}` の行がありません")
    for key in grenade:
        if key not in ENEMY_GRENADE_KEYS:
            die(f"{WEAPONS_MD}: '敵の榴弾' に未知の項目 `{key}` があります")
    rows, _ = md_table(md_section(lines, "## 敵の通常弾"), "敵の通常弾")
    impact = None
    for cells in rows:
        if row_key(cells[0], "敵の通常弾") == "ENEMY_PROJECTILE_IMPACT_FORCE":
            m = re.fullmatch(_NUM, cells[1])
            if not m:
                die(f"{WEAPONS_MD}: `ENEMY_PROJECTILE_IMPACT_FORCE` は数値で書いてください（'{cells[1]}'）")
            impact = cells[1]
    if impact is None:
        die(f"{WEAPONS_MD}: '敵の通常弾' に `ENEMY_PROJECTILE_IMPACT_FORCE` の行がありません")

    # --- 出力 ---
    out = []
    out.append("// ============================================================================")
    out.append("// 06-weapons-data.js  【自動生成ファイル。直接編集しないでください】")
    out.append("// 元データ: docs/weapons.md の表。変更はそちらを編集し、`python build.py` を実行します（このファイルが作り直されます）。")
    out.append("// 主な定義: WEAPONS, ARM_WEAPON_POOLS, equippedArms, ENEMY_PROJECTILE_IMPACT_FORCE, ENEMY_GRENADE_SPEC")
    out.append("// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は index.html の <script>）。")
    out.append("// ============================================================================")
    out.append("'use strict';")
    out.append("")
    out.append("// 各武器のインゲーム表示用名称（アルファベット最大8文字）")
    out.append("const WEAPONS = {")
    for ci, (code, w) in enumerate(weapons.items()):
        out.append(f"  {code}: {{")
        out.append(f"    code: {js_str(code)},")
        keys = [k for k, _ in WEAPON_FIELDS] + ["desc"]
        for ki, k in enumerate(keys):
            out.append(f"    {k}: {w[k]}" + ("," if ki < len(keys) - 1 else ""))
        out.append("  }" + ("," if ci < len(weapons) - 1 else ""))
    out.append("};")
    out.append("")
    out.append("const ARM_WEAPON_POOLS = {")
    out.append("  LEFT: [" + ", ".join(js_str(c) for c in pools["LEFT"]) + "],")
    out.append("  RIGHT: [" + ", ".join(js_str(c) for c in pools["RIGHT"]) + "]")
    out.append("};")
    out.append("")
    out.append("const equippedArms = {")
    out.append(f"  LEFT: {js_str(equipped['LEFT'])},")
    out.append(f"  RIGHT: {js_str(equipped['RIGHT'])}")
    out.append("};")
    out.append("")
    out.append("// 武器の一覧の各項目の説明（docs/weapons.md の表の左の列。パラメータエディタが表示に使う）")
    out.append("const WEAPON_PARAM_LABELS = {")
    lk = [k for k, _ in WEAPON_FIELDS]
    for ki, k in enumerate(lk):
        out.append(f"  {k}: {js_str(labels[k])}" + ("," if ki < len(lk) - 1 else ""))
    out.append("};")
    out.append("")
    out.append(f"const ENEMY_PROJECTILE_IMPACT_FORCE = {impact};")
    out.append("")
    out.append("const ENEMY_GRENADE_SPEC = {")
    for ki, k in enumerate(ENEMY_GRENADE_KEYS):
        out.append(f"  {k}: {grenade[k]}" + ("," if ki < len(ENEMY_GRENADE_KEYS) - 1 else ""))
    out.append("};")
    new = "\n".join(out) + "\n"
    target = ROOT / WEAPONS_JS
    if not target.is_file() or target.read_bytes() != new.encode("utf-8"):
        with open(target, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(new)
        print(f"generated {WEAPONS_JS}")


# ---------------------------------------------------------------------------
# 機体パラメータ: docs/mech-params.md（元データ）-> js/06b-mech-params-data.js（自動生成）
# ---------------------------------------------------------------------------
MECH_MD = "docs/mech-params.md"
MECH_JS = "js/06b-mech-params-data.js"
# 必須の項目（docs/mech-params.md の表に、これ以外があっても足りなくても止める）
MECH_PARAM_KEYS = [
    "TAP_BOOST_COST", "TAP_BOOST_SPEED", "REBOOST_SPEED", "LOW_HOP_SPEED",
    "MELEE_COST", "MELEE_DASH_MAX_SPEED", "MELEE_STOP_DIST", "MELEE_WINDUP", "MELEE_REACH", "MELEE_HIT_WIDTH",
    "SLIDE_COST", "SLIDE_SPEED", "CUTBACK_SPEED", "JUMP_COST", "JUMP_UP_SPEED", "JUMP_FWD_SPEED",
    "BRAKE_COST", "BRAKE_MIN_FWD_SPEED", "BRAKE_KEEP", "BACK_COST", "BACK_SPEED", "CHAIN_BACK_SPEED",
    "MECH_GRAVITY", "GROUND_DRAG", "SLIDE_DRAG", "BOOST_DRAG", "BRAKE_DRAG", "AIR_DRAG", "AIR_DASH_DRAG", "RETRO_BRAKE_RATE",
    "BOOST_REGEN_GROUND", "BOOST_REGEN_AIR", "OVERHEAT_RECOVER_GROUND", "OVERHEAT_RECOVER_AIR", "OVERHEAT_THRUST_MUL",
    "STABLE_BURST_ENTER_SPEED", "STABLE_BURST_SETTLE_TIME", "STABLE_BURST_DEPLOY_TIME", "STABLE_BURST_GROUND_DRAG",
    "STABLE_BURST_AIM_SPEED_MUL", "STABLE_BURST_SPREAD_MUL", "BRACED_IMPACT_THRESHOLD",
    "COVER_CONTACT_MARGIN", "COVER_LOST_GRACE", "COVER_POP_TIME",
    "CAM_JUMP_TIME_V", "CAM_JUMP_TIME_H", "CAM_JUMP_MAX", "STEP_LIFT_TIME", "CROUCH_RECOVER_TIME", "LAND_CROUCH_MIN_SPEED", "LAND_CROUCH_FULL_SPEED",
    "HALF_STANCE_FADE_SPEED", "BRAKE_BANK_MAX", "BRAKE_BANK_FULL_DECEL",
    "CRASH_EXT_RATIO", "CRASH_MIN_SPEED", "CRASH_DAMAGE_BASE", "CRASH_DAMAGE_PER_SPEED",
    "SEARCH_RANGE",
    "RIVAL_DODGE_CHANCE", "RIVAL_REACT_MIN", "RIVAL_REACT_MAX",
    "CATAPULT_POWER", "CATAPULT_SKID_DECEL",
    "ARMOR_MAX", "ARMOR_BACK_MUL", "SHIELD_MAX", "SHIELD_RADIUS", "SHIELD_REGEN_DELAY", "SHIELD_REGEN_TIME",
    "SHIELD_PULSE_RADIUS_MUL", "SHIELD_PULSE_DAMAGE", "SHIELD_PULSE_KNOCK",
    "CAR_BLAST_RADIUS", "CAR_BLAST_DAMAGE", "CAR_BLAST_IMPACT",
]


def generate_mech_params_data():
    lines = read(MECH_MD).splitlines()
    groups = []   # (見出し, [(key, label, value)])
    seen = {}
    for i, ln in enumerate(lines):
        m = re.match(r"##\s+(.+)$", ln)
        if not m or ln.startswith("###"):
            continue
        title = m.group(1).strip()
        rows, header = md_table(md_section(lines, ln.strip(), MECH_MD), title, MECH_MD)
        items = []
        for cells in rows:
            key = row_key(cells[0], title, MECH_MD)
            if len(cells) < 2 or not re.fullmatch(_NUM, cells[1]) or float(cells[1]) < 0:
                die(f"{MECH_MD}: '{title}' の `{key}` は0以上の数値で書いてください（'{cells[1] if len(cells) > 1 else ''}'）")
            if key in seen:
                die(f"{MECH_MD}: `{key}` が2回出てきます（'{seen[key]}' と '{title}'）")
            if key not in MECH_PARAM_KEYS:
                die(f"{MECH_MD}: 未知の項目 `{key}` があります（build.py の MECH_PARAM_KEYS にもありません）")
            seen[key] = title
            label = re.sub(r"\s*`[^`]+`\s*", "", cells[0]).strip()
            items.append((key, label, cells[1]))
        groups.append((title, items))
    for key in MECH_PARAM_KEYS:
        if key not in seen:
            die(f"{MECH_MD}: 項目 `{key}` の行がありません")

    out = []
    out.append("// ============================================================================")
    out.append("// 06b-mech-params-data.js  【自動生成ファイル。直接編集しないでください】")
    out.append("// 元データ: docs/mech-params.md の表。変更はそちらを編集し、`python build.py` を実行します（このファイルが作り直されます）。")
    out.append("// 主な定義: MECH_PARAMS（ゲームが読む値。パラメータエディタが書き換える）, MECH_PARAMS_DEFAULTS, MECH_PARAM_GROUPS")
    out.append("// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は index.html の <script>）。")
    out.append("// ============================================================================")
    out.append("'use strict';")
    out.append("")
    out.append("const MECH_PARAMS = {")
    flat = [it for _, items in groups for it in items]
    for ki, (k, _, v) in enumerate(flat):
        out.append(f"  {k}: {v}" + ("," if ki < len(flat) - 1 else ""))
    out.append("};")
    out.append("")
    out.append("// docs/mech-params.md の値（パラメータエディタの「初期値に戻す」と書き出しの基準）")
    out.append("const MECH_PARAMS_DEFAULTS = Object.freeze({ ...MECH_PARAMS });")
    out.append("")
    out.append("// 表の見出しと各項目の説明（パラメータエディタが表示・書き出しに使う）")
    out.append("const MECH_PARAM_GROUPS = [")
    for gi, (title, items) in enumerate(groups):
        out.append(f"  {{ title: {js_str(title)}, items: [")
        for ii, (k, label, _) in enumerate(items):
            out.append(f"    {{ key: {js_str(k)}, label: {js_str(label)} }}" + ("," if ii < len(items) - 1 else ""))
        out.append("  ] }" + ("," if gi < len(groups) - 1 else ""))
    out.append("];")
    new = "\n".join(out) + "\n"
    target = ROOT / MECH_JS
    if not target.is_file() or target.read_bytes() != new.encode("utf-8"):
        with open(target, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(new)
        print(f"generated {MECH_JS}")


def load_js_palette():
    js = read("js/05-palette.js")
    body = re.search(r"const BM_PALETTE = \{(.*?)\n\};", js, re.S)
    if not body:
        die("js/05-palette.js に BM_PALETTE が見つかりません")
    return {m.group(1): int(m.group(2), 16)
            for m in re.finditer(r"'([a-z0-9-]+)':\s*0x([0-9a-fA-F]{6})", body.group(1))}


def parse_css_palette(css):
    pal = {}
    for m in re.finditer(r"--c-([a-z0-9-]+):\s*(\d+),\s*(\d+),\s*(\d+)", css):
        pal[m.group(1)] = (int(m.group(2)) << 16) | (int(m.group(3)) << 8) | int(m.group(4))
    return pal


def check_palette_sync(css):
    """css/style.css と js/05-palette.js のパレットを突き合わせる。"""
    js_pal = load_js_palette()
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


# ---------------------------------------------------------------------------
# Blender の動き: assets/motions/*.json（tools/blender/bm_motion.py が書き出す）-> js/06c-rig-motions-data.js（自動生成）
# ---------------------------------------------------------------------------
MOTION_DIR = "assets/motions"
MOTION_JS = "js/06c-rig-motions-data.js"


def generate_rig_motions_data():
    items, names = [], {}
    for p in sorted((ROOT / MOTION_DIR).glob("*.json")):
        rel = f"{MOTION_DIR}/{p.name}"
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
        except ValueError as e:
            die(f"{rel}: JSON として読めません（{e}）")
        if d.get("format") != "bm-motion" or not d.get("name") or not d.get("bones"):
            die(f"{rel}: Blender の動きのファイルではありません（tools/blender/bm_motion.py で書き出してください）")
        if d["name"] in names:
            die(f"{rel}: 動きの名前 '{d['name']}' が {names[d['name']]} と重なっています")
        names[d["name"]] = rel
        items.append(json.dumps(d, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c"))
    out = ["// ============================================================================",
           "// 06c-rig-motions-data.js  【自動生成ファイル。直接編集しないでください】",
           f"// 元データ: {MOTION_DIR}/*.json（Blender から書き出した動き）。ファイルを置いて `python build.py` を実行します。",
           "// 主な定義: RIG_MOTION_DATA（05b-rig-motion.js が読む）",
           "// ============================================================================",
           "'use strict';", "", "const RIG_MOTION_DATA = ["] + [f"  {x}," for x in items] + ["];", ""]
    text = "\n".join(out)
    path = ROOT / MOTION_JS
    if not path.exists() or path.read_text(encoding="utf-8") != text:
        path.write_text(text, encoding="utf-8")


# --- HUDの透明度ルール（最小20%～最大80%。完全不透明なHUDは作らない） ---
HUD_ALPHA_MIN = 0.2
HUD_ALPHA_MAX = 0.8
HUD_ALPHA_JS_FILES = [
    "js/13-hud-arcs.js",
    "js/game/09-player-camera.js",
    "js/game/15-overlay2d.js",
    "js/game/16-app-ui.js",
]
# HUDではない画面（メインメニューなど）の CSS セレクタ。ここに載せたものだけ範囲チェックの対象外
HUD_ALPHA_CSS_EXEMPT = (".mode-btn-desc", ".boot-notice", ".title-screen", "@keyframes titleTapBlink")


def _bad_alpha(v):
    return v != 0 and not (HUD_ALPHA_MIN - 1e-9 <= v <= HUD_ALPHA_MAX + 1e-9)


def check_hud_alpha(css):
    """css と HUD 用 JS に書かれた固定の透明度が 0（非表示）か 0.2～0.8 に収まっているか確認する。"""
    tok = re.compile(r"([^{}]*)\{|\}")
    depth = []
    for m in tok.finditer(css):
        if m.group(0) == "}":
            if depth:
                depth.pop()
            continue
        depth.append(m.group(1).split("*/")[-1].strip())
        end = m.end()
        nxt = re.search(r"[{}]", css[end:])
        body = css[end:end + nxt.start()] if nxt else ""
        for d in re.finditer(r"((?:stroke-|fill-)?opacity)\s*:\s*([0-9.]+)", body):
            v = float(d.group(2))
            if _bad_alpha(v) and not any(x in " ".join(depth) for x in HUD_ALPHA_CSS_EXEMPT):
                line = css[:end + d.start()].count("\n") + 1
                die(f"css/style.css:{line}: {d.group(1)}: {d.group(2)} はHUDの透明度ルール"
                    f"（0.2～0.8）の範囲外です（{' > '.join(x for x in depth if x)[:60]}）")
    for rel in HUD_ALPHA_JS_FILES:
        for n, line in enumerate(read(rel).splitlines(), 1):
            if "style.opacity" in line and "=" in line:
                nums = re.findall(r"'([0-9.]+)'", line)
            elif "globalAlpha" in line and "=" in line:
                nums = re.findall(r"(?<![\w.])([0-9]+\.[0-9]+)(?![\w.])", line.split("=", 1)[1])
            else:
                continue
            for t in nums:
                if _bad_alpha(float(t)):
                    die(f"{rel}:{n}: 透明度 {t} はHUDの透明度ルール（0.2～0.8）の範囲外です")


# --- HUDの光彩ルール（ぼかし幅と透明度は全HUD共通。CSS は --hud-glow-blur / --hud-glow-alpha、JS は hudGlowFilter / applyHudGlow） ---
# 光彩 = 位置ずれなし（0 0）の色付きの影。ずれのある影（パネルの落ち影など）は対象外
# HUDではない画面（メインメニュー・リザルト）と、読みやすさのための暗い縁取り（通話テキスト）は対象外
HUD_GLOW_CSS_EXEMPT = (".title-screen", ".menu-area-btn", ".result-stat-num", ".comms-hud", "@keyframes commsGlowIn")
HUD_GLOW_JS_FILES = HUD_ALPHA_JS_FILES


def check_hud_glow(css):
    tok = re.compile(r"([^{}]*)\{|\}")
    depth = []
    literal = re.compile(r"(?:drop-shadow\(\s*)?\b0\s+0\s+[0-9.]+px\s+rgba?\(")
    for m in tok.finditer(css):
        if m.group(0) == "}":
            if depth:
                depth.pop()
            continue
        depth.append(m.group(1).split("*/")[-1].strip())
        end = m.end()
        nxt = re.search(r"[{}]", css[end:])
        body = css[end:end + nxt.start()] if nxt else ""
        for d in re.finditer(r"(box-shadow|text-shadow|filter)\s*:([^;]*);", body):
            if literal.search(d.group(2)) and not any(x in " ".join(depth) for x in HUD_GLOW_CSS_EXEMPT):
                line = css[:end + d.start()].count("\n") + 1
                die(f"css/style.css:{line}: HUDの光彩は var(--hud-glow-blur) と var(--hud-glow-alpha) を使ってください"
                    f"（{' > '.join(x for x in depth if x)[:60]}）")
    for rel in HUD_GLOW_JS_FILES:
        for n, line in enumerate(read(rel).splitlines(), 1):
            code = line.split("//", 1)[0]
            if re.search(r"shadowBlur\s*=\s*(?!0\b)[0-9]", code) or "drop-shadow(" in code:
                die(f"{rel}:{n}: HUDの光彩は hudGlowFilter() / applyHudGlow()（js/07-hud-alpha.js）を使ってください")


# ---------------------------------------------------------------------------
# 画面表示テキスト: docs/texts.md（元データ）-> js/03-texts-data.js（自動生成）
# ---------------------------------------------------------------------------
TEXTS_MD = "docs/texts.md"
TEXTS_JS = "js/03-texts-data.js"
TEXT_LANGS = ("ja", "en")
# 通話テキストHUD（キーが call. で始まる文言）の表示上限。css/style.css の --comms-ja-chars と揃えること
COMMS_MAX_LINES = 2          # 最大行数
COMMS_JA_LINE_WIDTH = 22     # 日本語: 1行あたりの全角文字数（半角は0.5文字として数える）
COMMS_DE_LINE_CHARS = 60     # ドイツ語基準の1行の最大文字数（スペース込み。en も同じ上限で検査する）


def _ja_width(s):
    return sum(1.0 if unicodedata.east_asian_width(c) in ("F", "W") else 0.5 for c in s)


# 用語（docs/terms.md）は《用語》と括り、ルビは表から付ける。ほかの言葉のルビは [文字:よみ]（js/03b-ruby.js とそろえる）
TERMS_MD = "docs/terms.md"
RUBY_RE = re.compile(r"《([^《》]+?)》|\[([^\[\]:]+?):([^\[\]:]+?)\]")
KATAKANA_RE = re.compile(r"[ァ-ヶー]+")   # 呼び名は、カタカナの続きがまるごと一致したときだけ
RUBY_SCALE = 0.55            # 本文に対するルビの文字の大きさ


def load_terms():
    """(用語, 呼び名) の2つの表を返す。呼び名は「## 呼び名」の見出しの下の表。"""
    terms, nicks = {}, {}
    table = terms
    for n, ln in enumerate(read(TERMS_MD).splitlines(), 1):
        if ln.startswith("## "):
            table = nicks if ln.startswith("## 呼び名") else terms
        if not ln.startswith("|"):
            continue
        cells = [c.strip() for c in ln.strip().strip("|").split("|")]
        if cells[0] in ("用語", "呼び名") or re.fullmatch(r":?-{3,}:?", cells[0]):
            continue
        if len(cells) != 2 or not all(cells) or cells[0] in terms or cells[0] in nicks or re.search(r"[《》\[\]:]", "".join(cells)):
            die(f"{TERMS_MD}:{n}: 「用語 | ルビ」の2列で、重複・空欄・記号（《》[]:）なしにしてください（ルビ無しは —）")
        if table is nicks and not KATAKANA_RE.fullmatch(cells[0]):
            die(f"{TERMS_MD}:{n}: 呼び名はカタカナだけにしてください")
        table[cells[0]] = "" if cells[1] in ("—", "-") else cells[1]
    return terms, nicks


TERMS, NICKNAMES = load_terms()


def is_ruby_key(key):
    return key.startswith(("call.", "callname.")) or key == "record.idol"


def ruby_error(line, allowed):
    """用語とルビの書き方の間違いを文で返す（無ければ空）。line は1行分。"""
    if not allowed:
        return "《》は通話の ja 欄だけで使えます" if re.search(r"[《》]", line) else ""
    for m in RUBY_RE.finditer(line):
        if m[1] and m[1] not in TERMS:
            return f"《{m[1]}》が {TERMS_MD} の表にありません"
    rest = RUBY_RE.sub("\n", line)
    if re.search(r"[《》\[\]]", rest):
        return "記号の書き方が違います（《用語》か [文字:よみ]）"
    for t in TERMS:
        if t in rest:
            return f"用語「{t}」を《》で括ってください"
    return ""


def _ja_width_ruby(s):
    """画面に出る幅。《》は数え、[ : ] は数えない。ルビのほうが長い所は、ルビの幅で数える。"""
    plain = RUBY_RE.sub("\n", s)
    w = _ja_width(plain.replace("\n", ""))
    for m in KATAKANA_RE.finditer(plain):
        w += max(0, _ja_width(NICKNAMES.get(m[0], "")) * RUBY_SCALE - _ja_width(m[0]))
    for m in RUBY_RE.finditer(s):
        body, ruby = (m[1], TERMS.get(m[1], "")) if m[1] else (m[2], m[3])
        pad = 2 if m[1] else 0   # 《》の中の長いルビは、前後の《》の上まではみ出してよい
        w += max(_ja_width(body) + pad, _ja_width(ruby) * RUBY_SCALE)
    return w


def check_comms_text(key, lang, value, where, max_lines=COMMS_MAX_LINES):
    """通話テキストHUDの文言が、行数・1行の文字数の上限に収まっているか確認する（\\n が改行）。"""
    lines = value.split("\\n")
    if len(lines) > max_lines:
        die(f"{where}: {key} ({lang}) は {len(lines)} 行です（最大{max_lines}行。改行は \\n）")
    for i, ln in enumerate(lines, 1):
        if lang == "ja":
            w = _ja_width_ruby(ln)
            if w > COMMS_JA_LINE_WIDTH:
                die(f"{where}: {key} (ja) の{i}行目が全角換算 {w:g} 文字です（上限{COMMS_JA_LINE_WIDTH}）: {ln}")
        elif len(ln) > COMMS_DE_LINE_CHARS:
            die(f"{where}: {key} ({lang}) の{i}行目が {len(ln)} 文字です（上限{COMMS_DE_LINE_CHARS}）: {ln}")


def generate_texts_data():
    lines = read(TEXTS_MD).splitlines()
    table = {}
    sections = []   # [(見出し, [キー...])]。パラメータエディタのテキスト欄の分類と書き出しに使う
    for n, ln in enumerate(lines, 1):
        s = ln.strip()
        if s.startswith("## "):
            sections.append((s[3:].strip(), []))
            continue
        if not s.startswith("|"):
            continue
        cells = [c.strip() for c in s.strip("|").split("|")]
        if all(re.fullmatch(r":?-{3,}:?", c) for c in cells) or cells[0] == "キー":
            continue
        if len(cells) != 3:
            die(f"{TEXTS_MD}:{n}: 列は「キー | ja | en」の3つです（セル内に | は書けません）: {s[:60]}")
        key, ja, en = cells
        if not re.fullmatch(r"[a-z0-9_]+(\.[a-z0-9_]+)+", key):
            die(f"{TEXTS_MD}:{n}: キー '{key}' は 小文字・数字・_ を . でつないだ形にしてください")
        if key in table:
            die(f"{TEXTS_MD}:{n}: キー '{key}' が重複しています")
        if not ja or not en:
            die(f"{TEXTS_MD}:{n}: キー '{key}' の ja / en が空です")
        pj, pe = sorted(set(re.findall(r"\{(\w+)\}", ja))), sorted(set(re.findall(r"\{(\w+)\}", en)))
        if pj != pe:
            die(f"{TEXTS_MD}:{n}: キー '{key}' の {{}} が ja と en で一致しません（ja={pj} en={pe}）")
        for ln_ja in ja.split("\\n"):
            why = ruby_error(ln_ja, is_ruby_key(key))
            if why:
                die(f"{TEXTS_MD}:{n}: キー '{key}' の {why}")
        if re.search(r"[《》]", en):
            die(f"{TEXTS_MD}:{n}: キー '{key}' の en に《》は書けません")
        if key.startswith("call."):
            check_comms_text(key, "ja", ja, f"{TEXTS_MD}:{n}")
            check_comms_text(key, "en", en, f"{TEXTS_MD}:{n}")
        elif key.startswith("callname."):   # 話者名: 1行のみ。1行の上限は本文と同じ
            check_comms_text(key, "ja", ja, f"{TEXTS_MD}:{n}", 1)
            check_comms_text(key, "en", en, f"{TEXTS_MD}:{n}", 1)
        table[key] = {"ja": ja.replace("\\n", "\n"), "en": en.replace("\\n", "\n")}
        if not sections:
            sections.append(("", []))
        sections[-1][1].append(key)
    if not table:
        die(f"{TEXTS_MD}: 表が見つかりません")

    # コード側で使われているキーを検査
    used = set()
    scan = [ROOT / "index.html"] + sorted((ROOT / "js").rglob("*.js"))
    for p in scan:
        if p.name in ("03-texts-data.js", "06-weapons-data.js"):
            continue
        t = p.read_text(encoding="utf-8")
        for m in re.finditer(r"""\b(?:tx|showComms)\(\s*['"]([a-z0-9_.]+)['"]""", t):
            used.add((m.group(1), p.relative_to(ROOT).as_posix()))
        for m in re.finditer(r"""['"]((?:callname|call)\.[a-z0-9_.]+)['"]""", t):
            used.add((m.group(1), p.relative_to(ROOT).as_posix()))
        for m in re.finditer(r'data-i18n(?:-html|-title)?="([a-z0-9_.]+)"', t):
            used.add((m.group(1), p.relative_to(ROOT).as_posix()))
    # tx(`viewer.m_${...}`) のように組み立てるキー: 頭が一致する行は使われているとみなす
    prefixes = tuple(m for p in scan if p.name != "03-texts-data.js" for m in re.findall(r"\b(?:tx|showComms)\(`([a-z0-9_.]+)\$\{", p.read_text(encoding="utf-8")))
    for key, where in sorted(used):
        if key not in table:
            die(f"{where}: テキストキー '{key}' が {TEXTS_MD} にありません")
    unused = sorted(k for k in set(table) - {k for k, _ in used} if not (prefixes and k.startswith(prefixes)))
    if unused:
        print("[WARN] 使われていないテキストキー: " + ", ".join(unused))

    out = ["// 03-texts-data.js  【自動生成ファイル。直接編集しないでください】",
           "// 元データ: docs/texts.md   再生成: python build.py",
           "'use strict';", "", "const BM_TEXTS = {"]
    for lang in TEXT_LANGS:
        out.append(f"  {lang}: {{")
        items = sorted(table)
        for i, k in enumerate(items):
            out.append(f"    {js_str(k)}: {js_str(table[k][lang])}" + ("," if i < len(items) - 1 else ""))
        out.append("  }" + ("," if lang != TEXT_LANGS[-1] else ""))
    out += ["};", "",
        "// docs/texts.md の見出しごとのキー（表の順）。パラメータエディタのテキスト欄で使う",
        "const BM_TEXT_SECTIONS = ["]
    secs = [(t, ks) for t, ks in sections if ks]
    for i, (t, ks) in enumerate(secs):
        out.append(f"  [{js_str(t)}, [" + ", ".join(js_str(k) for k in ks) + "]]" + ("," if i < len(secs) - 1 else ""))
    out += ["];", "",
        "// 《》で括る用語とルビ（元データ: docs/terms.md。ルビ無しは ''）",
        "const BM_TERMS = {" + ", ".join(f"{js_str(k)}: {js_str(v)}" for k, v in TERMS.items()) + "};",
        "const BM_NICKNAMES = {" + ", ".join(f"{js_str(k)}: {js_str(v)}" for k, v in NICKNAMES.items()) + "};", "",
        "// 表示言語（'ja' または 'en'）。切替UIは未実装",
        "let BM_LANG = 'ja';", "",
        "// キーから文字列を引く。{name} は vars の値で置き換える",
        "function tx(key, vars) {",
        "  const dict = BM_TEXTS[BM_LANG] || BM_TEXTS.ja;",
        "  let s = dict[key];",
        "  if (s === undefined) s = BM_TEXTS.ja[key];",
        "  if (s === undefined) return key;",
        "  if (vars) s = s.replace(/\\{(\\w+)\\}/g, (m, k) => (k in vars ? String(vars[k]) : m));",
        "  return s;",
        "}", "",
        "// index.html の data-i18n / data-i18n-html / data-i18n-title を反映する",
        "function applyStaticTexts() {",
        "  document.documentElement.lang = BM_LANG;",
        "  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = tx(el.dataset.i18n); });",
        "  document.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = tx(el.dataset.i18nHtml); });",
        "  document.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = tx(el.dataset.i18nTitle); });",
        "}",
        "applyStaticTexts();", ""]
    (ROOT / TEXTS_JS).write_text("\n".join(out), encoding="utf-8")


# 乱数は js/08-rng.js の simRandom（勝敗に関わる・試合のシードで決まる）か fxRandom（見た目だけ）を使う。
# Math.random() を直接使うと、対人VS で端末ごとに結果がずれる原因になるので止める。
RNG_FILE = "js/08-rng.js"


def check_no_math_random():
    bad = []
    for p in sorted((ROOT / "js").rglob("*.js")):
        rel = str(p.relative_to(ROOT)).replace("\\", "/")
        if rel == RNG_FILE:
            continue
        for no, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
            code = line.split("//", 1)[0]
            if "Math.random(" in code:
                bad.append(f"  {rel}:{no}: {line.strip()}")
    if bad:
        die("Math.random() は使わず、simRandom()（勝敗に関わる）か fxRandom()（見た目だけ）を使ってください（js/08-rng.js）:\n" + "\n".join(bad))


def stamp_cache_keys():
    """index.html の css/js の読込に ?v=<バージョン表記> を付けて書き戻す（キャッシュで新旧のファイルが混ざらないように）。
    ゲーム本体（js/game/*.js）は js/90-boot.js が同じ値を付けて読み込む。"""
    html = read("index.html")
    m = re.search(r'id="buildVersionFooter">([^<]+)<', html)
    if not m:
        die("index.html に #buildVersionFooter が見つかりません")
    key = m.group(1).strip()
    new = re.sub(r'(<script src="js/[^"?]+)(?:\?v=[^"]*)?(">)', lambda x: f"{x.group(1)}?v={key}{x.group(2)}", html)
    new = re.sub(r'(<link rel="stylesheet" href="css/style\.css)(?:\?v=[^"]*)?(">)', lambda x: f"{x.group(1)}?v={key}{x.group(2)}", new)
    new = re.sub(r'(src="assets/ui/[^"?]+\.webp)(?:\?v=[^"]*)?"', lambda x: f'{x.group(1)}?v={key}"', new)
    if new != html:
        (ROOT / "index.html").write_text(new, encoding="utf-8")
    # 公開版の最新バージョン（js/17-version-check.js が起動時に読み、表示中の版と違えば読み直す）
    vj = json.dumps({"version": key}, ensure_ascii=False) + "\n"
    if not (ROOT / "version.json").exists() or (ROOT / "version.json").read_text(encoding="utf-8") != vj:
        (ROOT / "version.json").write_text(vj, encoding="utf-8")
    return new


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist" / "BallisticMessiah.html"
    generate_weapons_data()
    generate_mech_params_data()
    generate_rig_motions_data()
    generate_texts_data()
    html = stamp_cache_keys()
    check_robots_meta(html)
    check_no_math_random()

    # --- CSS ---
    m_link = re.findall(r'<link rel="stylesheet" href="css/style\.css(?:\?v=[^"]*)?">', html)
    if len(m_link) != 1:
        die("index.html に css/style.css の <link> が1個ありません")
    link = m_link[0]
    css = read("css/style.css")
    check_palette_sync(css)
    check_hud_alpha(css)
    check_hud_glow(css)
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

    html = re.sub(r'<script src="(js/[^"?]+)(?:\?v=[^"]*)?"></script>', inline, html)
    if not seen_boot:
        die("index.html に js/90-boot.js の <script> がありません")

    # --- 画面の画像（assets/ui/*.webp）は data: で埋め込む ---
    def inline_img(match):
        p = ROOT / match.group(1)
        if not p.is_file():
            die(f"ファイルが見つかりません: {match.group(1)}")
        return 'src="data:image/webp;base64,' + base64.b64encode(p.read_bytes()).decode("ascii") + '"'

    html = re.sub(r'src="(assets/ui/[^"?]+\.webp)(?:\?v=[^"]*)?"', inline_img, html)

    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding="utf-8")
    print(f"OK -> {out}  ({len(html.splitlines())} lines, game parts: {len(parts)})")


if __name__ == "__main__":
    main()
