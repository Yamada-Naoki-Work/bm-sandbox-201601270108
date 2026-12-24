# 機体リグの取り決め（Blender・UE5 へのモデル差し替え用）

今の箱で組んだ機体（`js/game/05-mech-rig.js`）と、これから Blender で作るモデルの共通の取り決め。
UE5 へ移るときも同じ名前を使う。名前は UE の標準の人型骨格（UE5 Manny）に寄せている。

## 1. ゲームの値と見た目を分ける

ゲームの判定に使う大きさ・位置は、見た目のモデルから測らない。モデルを差し替えても、次の値は変わらない。

| 値 | 定数 | 今の値 | 使い道 |
|---|---|---|---|
| 当たり判定の半径（自機・ライバル機） | `PLAYER_HIT_RADIUS` | 2.0 m | 弾が当たるか |
| 当たり判定の半径（地上の敵メカ） | `ENEMY_HIT_RADIUS` | 2.3 m | 弾が当たるか |
| 当たり判定の半径（ドローン） | `DRONE_HIT_RADIUS` | 1.1 m | 弾が当たるか |
| 機体を包む球の半径 | `MECH_BOUND_RADIUS`（箱の機体 VANGUARD 2.37 / IRONCLAD 2.45。自機・ライバル機は IRONCLAD と同じ。メサイアは × `MESSIAH_SIZE`）、`DRONE_BOUND_RADIUS` 1.72 | | 撃破時の爆発の範囲ダメージ |
| 胴の中心の高さ | 機体 `MESSIAH_CORE_Y`、ドローン `TORSO_CORE_Y` | 1.69 m・1.15 m | ロックオン・射線・敵の狙い |
| 弾の出る位置 | `MUZZLE_SIDE_OFFSET` 1.06 / `MUZZLE_UP_OFFSET` 0.21 / `MUZZLE_FWD_OFFSET` 1.69 | | 弾道・射線の判定 |

見た目のモデルの銃口（ソケット `muzzle_l/r`）は、マズルフラッシュなどの演出だけに使う。
新しいモデルの銃口が弾の出る位置と大きくずれると見た目が不自然なので、モデルの銃口はこの位置の近くに作る。

メサイア（自機・ライバル機・対人VS の相手）は全高 3.33m（実寸）。大きさの倍率は `02a-arena-state.js` の `MESSIAH_SIZE`（骨組みのリグは全高 約2.26m で作り、`buildMessiahRig` で拡大する）。胴の高さは `getUnitCoreY(u)`。地上の敵メカも同じ倍率（00333〜）。ドローンだけ元の大きさのまま。

## 2. 座標と単位

| | 上 | 前 | 単位 |
|---|---|---|---|
| three.js（今のゲーム） | +Y | −Z | m |
| Blender | +Z | −Y（「前」ビュー）| m |
| UE5 | +Z | +X | cm（1 m = 100） |

- 機体の原点（`root`）は足元の中心。機体は前（three.js の −Z）を向いた姿勢で作る。
- 縮尺は 1（Blender の 1 m = ゲームの 1 m）。UE へは書き出し時に換算する。
- ゲームのシミュレーションはメートルのまま。UE に移すときも、境目で 100 倍にする。

## 3. 骨（関節）

| 名前 | 今のモデルの部品 | 親 | 回転の中心（root からの高さの目安） |
|---|---|---|---|
| `root` | 機体全体 | ― | 足元 0 m |
| `pelvis` | 腰（pelvisGroup） | root | 0.84 m |
| `spine_01` | 上半身（torsoPivot） | pelvis | 約 0.97 m |
| `head` | 頭（VANGUARD は頭部、IRONCLAD はセンサーのある機首）。撃破のあと項垂れる | spine_01 | 約 1.55 m（首の付け根） |
| `thigh_l` / `thigh_r` | 腿の付け根（legPivot） | pelvis | 約 0.80 m |
| `calf_l` / `calf_r` | 膝から下（shinGroup） | thigh | 約 0.42 m |
| `foot_l` / `foot_r` | 足首から先 | calf | 足首 |
| `ball_l` / `ball_r` | つま先 | foot | つま先の付け根 |
| `upperarm_l` / `upperarm_r` | 腕の付け根（armGroup） | spine_01 | 約 1.35 m |
| `lowerarm_l` / `lowerarm_r` | ひじから先 | upperarm | ひじ |
| `hand_l` / `hand_r` | 手首から先。銃とブレードもここに付く | lowerarm | 手首 |
| `wing_l` / `wing_r` | 背中の翼（VANGUARD だけ） | spine_01 | |

- 左右は機体から見た左（`_l`）・右（`_r`）。
- ひじ・手首・足首・つま先（00277 で追加）は、Blender で作った動き（`js/game/05b-rig-motion.js`）だけが使う。計算で作る動きでは曲げない。
- 今の動き（照準で上半身を回す、脚の向き、カバーの姿勢、スライドの傾き、アンカー、撃破から爆発までの片膝を突いて項垂れる姿勢）はこれらの骨の回転で作っている。Blender のモデルも同じ骨で動くように作る。

## 4. ソケット（演出を付ける位置）

どちらのフレームにも必ずある（テスト項目33で確認）。Blender では同じ名前の Empty（UE の静的メッシュならば `SOCKET_` を前に付ける）として置く。

| 名前 | 付く骨 | 使い道 |
|---|---|---|
| `core` | root | 胴の中心 |
| `muzzle_l` / `muzzle_r` | hand | 銃口（演出用） |
| `blade_l` / `blade_r` | hand | ブレードの付け根 |
| `thruster_back_l` / `thruster_back_r` | spine_01 | 背部の主スラスターの噴射口。噴射炎は噴射口の向きの +Y 方向へ伸びる |
| `thruster_shoulder_l` / `thruster_shoulder_r` | spine_01 | 腕の付け根の小型スラスター |
| `thruster_calf_l` / `thruster_calf_r` | calf | 脹脛の真後ろの小型スラスター |
| `heel_anchor_l` / `heel_anchor_r` | calf | 安定射撃のアンカーの根元 |
| `trail_tip_l/r`・`trail_root_l/r` | spine_01（翼） | 航跡（蒸気の尾）の起点 |
| `trail_nozzle_l/r` | spine_01 | 背部の噴射口の航跡 |

コードでは `rig.sockets['名前']` で引く（航跡はすでにこの方式）。

## 5. マテリアルの枠

今のパレット（`PLAYER_PALETTES` などの `main` / `sub` / `accent` / `visor`）と同じ分け方で作る。
UE ではマテリアルインスタンスで色を変え、敵・味方・ライバル機の色分けに使う。

| 枠 | 今の使い方 |
|---|---|
| `main` | 装甲の主な色 |
| `sub` | 腕などの二番目の色 |
| `accent` | 差し色（肩・腰の装甲など） |
| `visor` | 目・センサー（発光） |
| `frame` | 関節・銃などの暗い部分 |

噴射炎・粒・航跡はモデルに含めない（ゲーム側のエフェクト）。

## 6. Blender の標準ヒューマノイドリグとの対応

今の機体は `tools/blender/` の道具で、Blender 標準の Rigify「Basic Human」の骨に付けた .blend / .glb に書き出せる。
Blender で作った動きは、JSON に書き出してゲームで再生できる（見た目だけ。当たり判定・弾の出る位置・移動は変わらない）。
骨の名前の対応、使い方、作り直し方は `tools/blender/README.md`。**骨や部品を変えたら、`make_blend.py` の `DRIVE`・`FIT` も合わせて直す。**
