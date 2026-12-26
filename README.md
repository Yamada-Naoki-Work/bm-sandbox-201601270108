# BallisticMessiah（分割ソース版）

単一HTMLを、ロジックを一切変えずに複数ファイルへ分割したものです。

## 開き方

```
cd BallisticMessiah_src
python3 -m http.server 8000      # → ブラウザで http://localhost:8000/
```

`index.html` をダブルクリック（file://）でも動きますが、ゲーム部分でエラーが起きたとき、
ブラウザがメッセージを隠して「Script error.」としか表示しません（どのファイルかはログに出ます）。
開発中はローカルサーバー経由をおすすめします。three.js は従来どおり CDN から読み込みます（要ネット接続）。

## 単一HTMLに戻す

```
python3 build.py                 # → dist/BallisticMessiah.html
```

ファイルの中身をそのまま並べるだけです。`dist/` には作成済みのものが入っています。

## 構成

```
index.html                  マークアップと <script> の並び（読み込み順＝実行順）
css/style.css               スタイル
js/00-error-log.js          画面上エラーログ（最初に動く）
js/02-runtime-error.js      ランタイムエラーのオーバーレイ
js/05-palette.js            JS側の色パレット（bmHex / bmCss / bmRgba）
js/03-texts-data.js         画面表示テキスト ja/en と tx()（自動生成。元は docs/texts.md）
js/03b-ruby.js              用語の《》とルビ（用語は docs/terms.md。日本語表示だけ）
js/06-weapons-data.js       武器・装備・敵榴弾の数値（自動生成。元は docs/weapons.md）
js/06b-mech-params-data.js  機体の動きの数値 MECH_PARAMS（自動生成。元は docs/mech-params.md）
js/07-hud-alpha.js          HUD透明度の範囲（20〜80%）と補正関数 hudAlpha()
js/07b-hud-layout.js        HUDの部品ごとの位置・大きさ・濃さ（正本は HUD_LAYOUT_BASE。縦画面・横画面で別々）
js/08-rng.js                乱数（simRandom: 勝敗に関わる・試合のシードで決まる / fxRandom: 見た目だけ）
js/10-audio.js              効果音（ロックオン・命中・アーマー低下の警告・UI）
js/10b-sound-engine.js      機体・武器・爆発・環境の音を鳴らす（録音素材。読み込めないときは SOUND_RECIPES で合成。音量 SOUND_MIX）
js/10c-sound-samples.js     効果音の MP3 の中の位置（自動生成。音は assets/sfx/、作り方は tools/sfx/）
js/11-dom-refs.js           DOM要素の参照
js/12-mode-state.js         120秒モード・ハイスコア
js/13-hud-arcs.js           円弧HUD・曲面レティクルHUD・自機の円環ゲージの値（位置は 15-overlay2d.js）
js/14-weapons-config.js     武器名の表示補助・チューニング値・トースト表示
js/14b-emblem.js            エンブレムのデータ（パーツ・色・数値と文字列の変換）と描画
js/14c-mech-paint.js        機体カラーのデータ（塗る場所・配色の見本・色と文字列の変換・保存）
js/15-pilot-profile.js      アクター登録（アクター名・機体名・エンブレム8種）とインゲームの常時表示
js/16-home-install.js       メインメニューの「ホーム画面に追加」（manifest.webmanifest・icons/ を使う）
js/17-version-check.js      起動時に最新版（version.json）と比べ、古ければ読み直す
js/lib/qrcode.js            QRコード生成ライブラリ（Kazuhiko Arase, MIT。tools/net-spike と同じもの）
js/18-share-qr.js           メインメニューの「QRコードで遊んでもらう」「通信検証ページのQR」（URL を QR コードで表示）
js/lib/jsQR.js              QRコード読み取りライブラリ（jsQR 1.4.0, Apache-2.0。jsQR.LICENSE.txt）
js/20-net-link.js           対人VS（ローカル通信）: メニューのウィンドウ・QR往復の WebRTC 接続・送受信（BMNet）
js/21-param-editor.js       パラメータエディタ（開発者向け）: 武器・機体の数値をその場で変え、端末に保存し、表を書き出す
js/19-controls-settings.js  操作設定（上下入力の反転。メインメニューとインゲームの設定から開く。localStorage に保存）
js/19b-finger-profile.js   指の癖に合わせた操作の判定の値と学習（標準の値は FINGER_DEFAULTS。縦画面・横画面別々に localStorage）
js/23-social-data.js        ソーシャル機能の土台（プレイヤーID・署名・カード・接触記録・マージ・絆と関係の計算・引き継ぎ用の書き出し）
js/23b-social-sns.js        SNS のID（種類・入力の整形・URL の組み立て・署名つきの記録。直接会った相手だけに渡す）
js/23c-record-data.js       戦績の定義と計算（出撃・勝利・撃破・命中率・回避率・武器使用率）と、会った人に渡す公開分
js/23d-battle-totals.js     この端末の累積（対戦の戦闘時間・敵の撃破数。localStorage）
js/24-social-demo.js        カルネのマップの試作用の架空プレイヤー（対人VS とつないだら削除する）
js/25-social-map.js         カルネのマップ（自分を中心にしたつながりの表示・広がりの再生）
js/26-social-list.js        プレイヤーリスト（カルネの画面の「リスト」。並べ替え・絞り込み・検索・今回の変化）
js/27-emblem-editor.js      エンブレムエディタ（パーツを最大16枚重ねて作る）
js/28-sns-window.js         SNS のIDの登録と、開く前の確認
js/30-ban-window.js         プレイヤーを消す（バン）の確認と、消したプレイヤーの一覧
js/29-record-window.js      戦績の画面（自分・会った人）
js/90-boot.js               three.js の読込 → game/*.js の読込 → 起動
js/game/01-scene-setup.js   シーン・カメラ・レンダラー・ライト
js/game/01b-replay.js       リプレイ（直前の1試合の命令を記録し、同じ計算をやり直して見せる。視点・速さの操作）
js/game/01c-replay-director.js リプレイの視点「ドラマチック」（俯瞰と接写を自動で切り替える。長さや画角は REPLAY_CUT）
js/game/01d-replay-info.js  リプレイの俯瞰に重ねる武器の名前・射程円と、累積の戦闘時間・撃破数
js/game/01e-replay-transition.js  リプレイの始まりに挟む画面の切り替わり（ロゴの帯とレティクルの立ち上がり）
js/game/01f-title-replay.js メインメニューの背景に、直前の試合の途中をドラマチックな視点で暗く流す
js/game/01g-replay-library.js  リプレイビューワー（残した試合の一覧・保護・削除・記録とのずれの検査）
js/game/01h-replay-net.js   対人VS のリプレイ（届いた通信を刻みと一緒に残し、同じ刻みに入れ直す）
js/game/02a-arena-state.js        エリア定義・アリーナ状態・地形/接地クエリ
js/game/02b-arena-obstacles.js    障害物生成・外壁・テストアリーナ構築
js/game/02c-arena-voxel-city.js   ボクセル市街地（地形生成・テクスチャ・レイキャスト）
js/game/02e-arena-tokyo.js        東京・繁華街の雑居ビル街（半壊。試作）。街区と階数の決まり・ビル・陥没・瓦礫・壊れる小物（車・街灯）
js/game/02f-tokyo-look.js         東京ステージの質感。模様（色・凹凸・つや・発光）・映り込み・材質・質感の設定（高／低）。看板に文字は入れない
js/game/02g-arena-kawasaki.js     川崎・臨海の工業地帯（半壊。試作）。タンク・パイプラック・蒸留塔・煙突・クレーン・運河と貨物船。形と質感の仕組みは東京と共通
js/game/02h-city-look.js          市街地の見た目（当たり判定は 02c のまま。なだらかな地面・雑居ビル・遮蔽物・外の街並みを東京と同じ仕組みで作る）
js/game/02i-map-light.js          マップの軽い質感。光は頂点ごと、凹凸の陰影・映り込み・窓の奥の部屋は作るときに絵にしておく（画素ごとの計算を減らす）
js/game/02j-post-fx.js            画面の仕上げ（後掛け）。明るい所の光のにじみ・周辺を少し暗く。renderer.render を包む。設定に計測用の切り替え
js/game/02d-arena-environment.js  バトルエリア環境の適用と初期化
js/game/03-range-visuals.js 射程リング・グロー・パルス
js/game/04-weapon-radial.js 武器換装の選択（指の向き）・射程表示の再構築
js/game/05c-frame-data.js   新しい機体（内部フレーム）の形のデータ（造形のスクリプト packf.py が書き出したもの。手で直さない）
js/game/05c-hraesvelgr-data.js フレースヴェルグ（装甲つきの機体）の形のデータ（造形のスクリプト pack7.py が書き出したもの。手で直さない）
js/game/05d-frame-solver.js 新しい機体の姿勢の計算（腰・足・腕の置き場所から、脚と腕の関節を決める）
js/game/05h-weapon-ar.js    武器 M-42 の形のデータ（造形のスクリプト pack_ar.py が書き出したもの。手で直さない）
js/game/05h-weapon-bl.js    プラズマブレードの形のデータ（pack_bl.py が書き出したもの。手で直さない）
js/game/05h-weapon-atr.js   対戦車重ライフル ATR-99 の形のデータ（pack_at.py が書き出したもの。手で直さない）
js/game/05h-weapon-gr.js    迫撃砲 GM-08 の形のデータ（pack_gr.py が書き出したもの。手で直さない）
js/game/05h-weapon-pb.js    パイルバンカーの形のデータ（pb01.py が書き出したもの。手で直さない）
js/game/05h-weapon-sg.js    ショットガン SG-12 の形のデータ（sg01.py が書き出したもの。手で直さない）
js/game/05b-rig-batch.js     箱の機体（地上の敵メカ・ドローン）を、同じ材質の部品をまとめて少ない回数で描く
js/game/05d-shadow-proxy.js  機体と武器の影を、影専用の箱で落とす（影の描画を軽くする。箱は影を描くあいだだけ見える）
js/game/05i-weapon-models.js 腕の武器のモデル（色・付ける位置・反動。武器を足すときは DESIGN_WEAPONS）
js/game/14f-boost-fx.js     ブーストに点火した瞬間のエフェクト（14e の後に読み込む）
js/game/14e-move-fx.js      着地の衝撃（材質別）と、高速移動の風圧のエフェクト（14d の後に読み込む）
js/game/14d-melee-fx.js     近接攻撃のエフェクト（ブレードの三日月・命中の一閃、杭の発射と命中。14 の後に読み込む）
js/game/05j-blade-weapon.js プラズマブレードの見た目（刀身の折り畳み・プラズマ・斬撃の軌跡。動きの時間は 05f の FRAME_SPIN）
js/game/05e-frame-body.js   新しい機体の見た目（1つのメッシュ＋関節。色。大きさは 02a の MESSIAH_SIZE＝実寸 3.33m）
js/game/05f-frame-motion.js 新しい機体のモーション（ポーズの表 FRAME_POSES・ばね・足の踏み替え・狙い・反動・被弾・撃破）
js/game/05g-frame-glow.js   新しい機体のカメラの発光とにじみ（暗いほど強い。色は setFrameGlowColor の1か所）
js/game/05-mech-rig.js      機体モデル（既定は FRAME。今までの箱の機体を見えない骨組みとして使い、弾の出る位置・噴射はそこで決まる）
js/game/06-world-effects.js 予測線・ロックオンリング・蒸気トレイル・パーティクル
js/game/07-ground-friction.js 接地摩擦エフェクト・爆発の砂煙
js/game/07b-area-explosion.js ゲーム共通の範囲爆発エフェクト（spawnAreaExplosion。残骸・手榴弾・重砲弾の爆発すべて）
js/game/08-line-of-sight.js 視線・視認判定
js/game/09-player-camera.js 機体状態（createMechState / mechs / mech）・ロックオン・スプリングカメラ
js/game/10-movement-routing.js 入力状態・衝突解決・長押し（逆噴射ブレーキ）
js/game/11-combat.js        敵・手榴弾・ダメージ・弾丸
js/game/11b-mech-commands.js 機体への操作コマンド（TAP/FLICK/AIM/RETRO/EQUIP）の実行。入力とシミュレーションの境目
js/game/11c-wreck-explosion.js 再出撃の自由落下（高度20m・10m以下で操作可）、撃破された機体の残骸と爆発（予兆の火花・とどめの勢いで滑る残骸・2秒後に爆発・範囲ダメージ・誘爆・地面の砂煙）
js/game/11d-drone.js        敵: 空中浮遊ドローン（全マップ。浮遊高度 5〜10m・連射機銃）
js/game/11e-rival.js        敵: ライバル機（自機と同じ性能。テストモード・対人VS と設定の「ライバル機」）
js/game/11i-shield-guard.js 安定射撃モードの正面シールド（上下左右45度だけ・受けるダメージを減らす・金色の展開）
js/game/11j-knockdown.js 強い衝撃の吹っ飛び（約10m飛んで転がる・後半はフリックで抜ける・とどめなら気を失って爆発まで転がる）
js/game/11k-wreck-scatter.js メサイアの爆発四散（頭・胴・手足がばらばらに飛び散る）
js/game/11m-corner-cover.js 角撃ちカバー（背の高い遮蔽物の角の陰に隠れ、腕だけ角から出して撃つ）
js/game/11n-rival-corner.js ライバル機の AI: 角へ駆け込んで角撃ちカバーから撃つ
js/game/12-touch-input.js   スワイプ/タップ/フリックの判定（コマンドに変換して積む）とポインタイベント
js/game/13-combat-update.js 射撃・ロックオン・敵/弾/エフェクト更新
js/game/14-simulation.js    機体リグ更新と物理シミュレーション（simulateMech / updateSimulation）
js/game/15-overlay2d.js     2Dオーバーレイ描画
js/game/15e-weapon-labels.js 自機の武器のモデルから引き出す武器名とカテゴリ名（15d の後に読み込む）
js/game/15f-melee-cue.js     近接攻撃の合図（親指の近くの丸。TAP・あと何m・準備中）
js/game/15g-swap-menu.js     武器換装メニューの見た目（機体を中央へ寄せ、武器から線を引いた名前を並べる）
js/game/15h-hud-boot.js      出撃・再出撃のときに、照準・ゲージ・武器の HUD を順番に立ち上げる演出
js/game/15i-vault-guide.js   カバー中に、乗り越えられる向きを矢印と入力の名前で示す
js/game/15j-foe-gauge.js     ロックオンした敵メサイアの、自機と同じシールド・アーマーの円環
js/game/15k-reticle.js       レティクル（かぎ括弧＝ロックオン、目盛り＝左右の武器の照準）
js/game/15k-vs-match.js     対戦のルール（制限時間・スコア・連続撃破・延長・結果画面）。対人VS と対AI戦で共通
js/game/15b-net-match.js    対人VS の試合中の同期（ホスト権威・コマンド/向き/スナップショット・補間と補正）
js/game/16-app-ui.js        リサイズ・リセット・メニュー/ボタン配線
js/game/16b-model-viewer.js モデル・モーションビューワー（開発者向け。フリーカメラ・コマ送り・ポーズ・名前のコピー）
js/game/16c-effect-viewer.js エフェクトビューワー（開発者向け。ゲームの関数でエフェクトを出し、コマ送りで見る）
js/game/16d-hud-editor.js   HUDエディタ（開発者向け。本物の HUD を指で動かし、値を書き出す）
js/game/16e-finger-tune.js  シンクロ＝指の癖の調整（試作。操作設定と、テストモードを選んだときの確認から。上下の反転もここで確かめる。シオンの頼みに答える動きを見本に、判定の値を合わせる）
js/game/16p-comms-glow.js   通話の文字の光彩を、後ろの景色の明るさに合わせる（明るいほど濃く）
js/game/16j-idol-calls.js   機体の状況に応じた相棒（シオン）の通話（場面・優先度・間隔。言葉は docs/texts.md の call.idol_*）
js/game/16k-mech-sounds.js  機体の動きの音と環境音を、いつ・どの強さで鳴らすか（MECH_SOUND・ENV_SOUND）
js/game/05l-back-weapon.js  背部の武器 ATR-99（畳む・開く・砲身の伸び・後退・薬莢。05j の後に読み込む）
js/game/05m-mortar.js       左の背部の迫撃砲 GM-08（GR）の動き（畳む・装填・発射。05l の後に読み込む）
js/game/05k-mech-paint.js   機体カラーを自機・対人VS の相手・腕の武器に塗る（05g の後に読み込む）
js/game/16l-paint-editor.js 機体カラーの画面（ビューワーの場面を借りる。16d の後に読み込む）
js/game/16m-bgm.js          マップごとの BGM（BGM_TRACKS。曲は assets/bgm/、作り方は tools/bgm/）
js/game/16n-voice.js        通話の声（VOICE_CLIPS。声は assets/voice/、まとめ方は tools/voice/）
js/game/16q-comms-ring.js   通話の着信音（セリフの直前。COMMS_RINGS: I.D.O.L.・敵・味方で別の音）
js/game/16r-benchmark.js    ベンチマーク（市街地にメサイア 6 機。自機も AI が操縦し、fps の平均・最低を出す。メニューの「共有・その他」）
js/game/16f-fire-lesson.js  射撃の練習（試作。指の癖の調整の続き。ロックオン・射程・射線・被弾の4場面）
js/game/16g-viewer-design-model.js ビューワーで見る設計中のモデル（新 IRONCLAD。装甲つき・仮の武器つき・内部フレーム。試合の機体には使っていない）
js/game/16i-design-weapons.js ビューワーで武器だけを見る（置いて見る・撃つ）
js/game/16h-control-test.js 操作テスト（ビューワーのモデルをアリーナで操作。壊れないダミー・設計中のモデルも試合と同じモーション）
assets/ui/title-logo.webp   タイトル画面のロゴ（企画書のロゴ。build.py が単一HTMLに埋め込む）
assets/models/*.js          設計中のモデルのデータ（造形のスクリプトから書き出したもの。手で直さない。選んだときに読み込む）
js/game/17-main-loop.js     メインループ（固定ステップ 1/60秒）・起動
tools/net-spike/              対人VS の通信検証ページ（開発用。ゲーム本体・dist には含まれない）
readme.txt                    リリースノート（バージョン履歴。新しい順）
docs/weapons.md               武器パラメータの元データ（表を編集して python build.py）と、各項目の説明
docs/mech-params.md           機体の動き（ブースト・スライド・ジャンプ・抵抗・ゲージ・安定射撃・カバー）の数値の元データ
tests/smoke.js                スモークテストと挙動の指紋（fingerprint.json）
docs/rig-spec.md              機体リグの取り決め（骨の名前・ソケット・座標と単位・ゲームの値と見た目の分離）。Blender・UE5 のモデルもこれに合わせる
docs/texts.md                 画面表示テキストの元データ（キー｜ja｜en の表。編集して python build.py）
```

各ファイルの先頭に、そのファイルが定義している主な名前を書いてあります。

## ルール（重要）

- **足の接地は必ず確かめる（全機体・全モーション共通のルール）。** 床にある足は、足裏を床と平行にして着け、浮かせない・めり込ませない。かかとを上げるときは、つま先を床に平らに残す。計算側では `05f-frame-motion.js` の `FRAME_CONTACT` と `poseFrameBody` が合わせる。`FRAME_POSES` の床に着くポーズで、つま先を上げる `toe` や足裏を傾ける `rol` は使わない。**ポーズ・モーション・機体・足の形を足す／変えるときは `node tests/smoke.js --only=90`**（ビューワーの全モーションと `FRAME_BODIES` の全機体を自動で測る）を通し、画像でも足元を見る。
- **全ファイルが1つのスクリプトスコープを共有します。** どのファイルで定義した
  `const` / `let` / `function` も、他のファイルから直接見えます（import/export は不要）。
  同じ名前を2か所で定義すると SyntaxError になります。
- **読み込み順が実行順です。** 読み込み時に実行される文（`spawnEnemies();` や
  `addEventListener(...)` の登録など）は、使う `const` や関数が「前のファイル」で定義済みである必要があります。
  関数宣言は、同じファイル内ならどこに書いても使えます。
- ファイルを足すときは、`js/game/` なら `js/90-boot.js` の `GAME_PARTS`、それ以外なら
  `index.html` の `<script>` に追記します（`build.py` もこの2か所を見ます）。
- 新しいファイルの先頭には `'use strict';` を書いてください。
- **更新のたびにバージョン表記を1つ上げ、リリースノートを追記します。** 変更するのは次の2か所です。
  1. `index.html` の `#buildVersionFooter`（画面下とメインメニューに表示されるバージョン）
  2. `readme.txt` の先頭に新しい `[Ver…]` と変更点を追記（リリースノートはここだけに書きます）

  形式は `Ver.1.02.<連番5桁>.<YYYYMMDD>_<HH-MM-SS>`（例: `Ver.1.02.00039.20261220_03-55-00`）。
  変更後は `python build.py` で `dist/` も作り直します。
- **通話テキスト（`call.*`）は最大2行、日本語は1行が全角22文字以内、ドイツ語基準で1行60文字以内です。** `docs/texts.md` に書き、`build.py` が超過を検出して止まります。話者名（`callname.*`）は1行のみ、1行の上限は本文と同じです（上限は `build.py` の `COMMS_*` と `css/style.css` の `--comms-ja-chars`）。
  I.D.O.L. の話者名のキーは `callname.idol`・`callname.idol_*`（黄色で出る）。用語は `docs/terms.md` に足し、台詞では `《用語》` と括る（ルビは表から付く）。呼び名（アイドル・ファン・カルネ）は括らずに書き、ルビ（I.D.O.L. など）が自動で付く。ほかのルビは `[文字:よみ]`（`js/03b-ruby.js`）。
- **HUDの透明度は 0（非表示）または 0.2〜0.8 の範囲に限ります。完全不透明なHUDは作りません。** CSSは `--hud-alpha-min/max`、JSは `HUD_ALPHA_MIN/MAX` と `hudAlpha()` を使います。親子の値は掛け算で効くので、ルート要素にも上限 0.8 を付けます。範囲外の値は `build.py` が検出して止まります（メニュー画面の `.mode-btn-desc` は対象外）。
- **HUDの光彩（グロー）は全HUD共通のぼかし幅と透明度を使います。** CSS は `0 0 var(--hud-glow-blur) rgba(var(--c-色名), var(--hud-glow-alpha))`、
  JS は `hudGlowFilter(色)`（style.filter 用）と `applyHudGlow(ctx, 色)`（Canvas 用）を使い、色だけを変えます（基準はロックオン中の照準リング）。
  重ね掛けはしません。`build.py` が直書きを検出して止まります（メニュー・リザルト画面と通話テキストの暗い縁取りは対象外）。
- **範囲ダメージを伴う爆発の見た目は `spawnAreaExplosion(爆心, 半径, { accentHex })` を使います**（`js/game/07b-area-explosion.js`）。爆発ごとに独自の演出を作らず、差し色だけを変えます。
- **乱数は `Math.random()` を直接使いません。** 勝敗に関わるもの（弾のばらつき、敵AI、ダメージなど）は `simRandom()`、
  見た目だけのもの（パーティクル、砂煙、効果音、通話の選択など）は `fxRandom()` を使います（`js/08-rng.js`）。
  見た目の処理で `simRandom()` を使うと、描画の有無で消費数が端末ごとに変わり、対人VS で結果がずれます。`build.py` が `Math.random()` を検出して止まります。
- **シミュレーションは固定ステップ（`SIM_DT` = 1/60秒）で進みます。** `updateSimulation(dt)` の中で `performance.now()` などの実時間を使わず、
  経過時間は `dt` か `simTime` を使います。実時間で判定するタッチ入力（長押しなど）は `updateLocalInput(now)` に置きます。
- **機体ごとの処理は、対象の機体を引数 `m` で受け取ります**（省略時は自機 `mech`）。新しく書くシミュレーション処理は `mech` を直接触らず `m` を使い、
  画面表示・入力・カメラに関わる処理は `if (m.isLocal)` の中に書きます。
- **タッチ入力は機体の状態を直接変えず、コマンドを積みます。** 入力側（`12-touch-input.js` など）は画面座標・カメラ・実時間から
  「何をしたいか」を決めて `queueMechCommand(mech, { type: ... })` を呼ぶだけにし、機体を動かす処理は `11b-mech-commands.js` の `exec*` に書きます。
  コマンドは数値と文字列だけにします（通信でそのまま送るため）。タップ位置など画面演出だけに使う値は `cmd.ui` に入れます（通信では送らない）。
- **機体の姿勢の計算は `applyPlayerRigPose`・`applyRivalRigPose`・`applyGroundEnemyLegPose`・`updateDroneRigVisual` に書きます。** モデル・モーションビューワー（`16b-model-viewer.js`）が同じ関数を使うので、直した動きはビューワーにもそのまま出ます。動きの種類を足したら `VIEWER_MESSIAH_MOTIONS` などにも1行足します。
- **エフェクトの種類を足したら、エフェクトビューワーの `VIEWER_EFFECTS`（`16c-effect-viewer.js`）にも1行足します。** 場面に置いたままにする部品（使い回しの枠）を増やしたときは `isViewerFxPart` と `clearViewerFx` にも足します。
- **HUD の位置・大きさ・ふだんの濃さは `js/07b-hud-layout.js` の `HUD_LAYOUT_BASE` で変えます**（HUDエディタの書き出しをそのまま貼る）。HUD の部品を足したら `HUD_PARTS` に1行足し、`HUD_ORDER`（重ね順）にも入れ、濃さは css の `var(--hud-a-<キー>, 元の値)` か `hudIdleAlpha('<キー>')` を使います。
- **マップの三角形は 1 画面あたり 15万まで**（画面の描画と影の描画の合計。機体・敵・エフェクトは除く。テスト項目72 が東京と市街地で見張る）。地面や壁に付いて見えない面は作らず（`TokyoMesher.boxC` の `skip`）、東京ステージの建物・遮蔽物の影は焼き込みです（`02f-tokyo-look.js` の `bakeTokyoShadows`。当たり判定の箱と光の向きから、ステージを作るときに 1 回だけ計算）。**光の向き（`14-simulation.js` の `dirLight` の (35, 68, 25)）を変えるときは `TOKYO_BAKE` の `lx`・`lz` も合わせます**（テスト項目72 が見張ります）。`renderer.info.render.triangles` に影の描画は入らないので、測るときは `tests/smoke.js` のやり方（`shadowMap.render` の前後の差）を使います。
- **頭上に張り出していて下をくぐれる障害物は、`obstacles` に `passUnder: true` と `hitMinY`（弾が当たる下端）を付けます**（`02e-arena-tokyo.js` の `addTokyoCollider`）。平面だけで見る当たり（敵の移動など）からは外れます。箱がいくつかで1つの建物になるものは、`occluders` に `parts` を付けて1件だけ登録します。
- 使わなくなった `.js` は削除します（`GAME_PARTS` / `<script>` からも外す）。
- **武器の数値は `docs/weapons.md` の表を編集して変更します**（`js/06-weapons-data.js` は自動生成なので直接編集しません）。
  編集したら `python build.py` を実行してください（`js/06-weapons-data.js` と `dist/` が作り直されます）。
- **機体の動きの数値は `docs/mech-params.md` の表を編集して変更します**（ゲームは `MECH_PARAMS.<項目名>` で読む。`js/06b-mech-params-data.js` は自動生成）。新しく調整したい数値を足すときは、表に行を足し、build.py の `MECH_PARAM_KEYS` にも足します。
- ゲーム内のパラメータエディタ（⚙ 設定 →「🐞 開発者向け」）で試した値は、この端末にだけ保存されます。正本に入れるときはエディタの「表を書き出す」の内容を docs の表に反映します。
  表の書式が崩れていると、`build.py` が場所を示して止まります。
- **画面に出る文字列は `docs/texts.md` の表（キー｜ja｜en）を編集して変更します**（`js/03-texts-data.js` は自動生成）。
  コードでは `tx('キー', { name: 値 })`、HTML では `data-i18n="キー"`（HTMLを含む文は `data-i18n-html`、title属性は `data-i18n-title`）を使い、文字列を直接書きません。
  HTML 内の日本語は初期値で、起動時に表の値へ置き換わります。キーの不足や ja/en の `{}` の不一致は `build.py` が検出します。
  開発者向けの `throw new Error(...)` と、readme.txt（リリースノート）、武器データ（`docs/weapons.md`）は対象外です。
- **`index.html` の css/js の読込には `?v=<バージョン表記>` が付きます**（`build.py` が書き戻す。ゲーム本体は `js/90-boot.js` が同じ値を付ける）。公開版でキャッシュにより新旧のファイルが混ざるのを防ぐためなので、手で消さないでください。
- **起動の順番（00389〜）**: 公開中の版の確認（`js/17-version-check.js` の `versionCheckReady`、最長4秒。違えば読み直す。同じ版へは2回まで）
  → `js/90-boot.js` の `prefetchGameParts` で全パートを並行に取り寄せ → 順番に実行。返事の止まったファイルは切って4回まで試し、だめならメニューに「タップで読み込み直す」を出す。
  理由: 公開の直後に古い `index.html` と新しい `js/game` が混ざると、1コマも描かれず真っ黒になる。テスト項目102。
  iPhone と同じ系統のエンジンでの確認は、`apt-get install webkit2gtk-driver gir1.2-webkit2-4.1 python3-gi xvfb`（`/usr/bin/python3.12` で動かす）。
- **撃破の動きは、浮かせない・止めない（ユーザーの指示 2026-12-25 11:03）**: 倒れた体は `fitFrameToFloor`（05f）で床に合わせる。測る前にダンパーの位置を `updateFrameLinks` で今の姿勢に合わせ、腕の向きを直した（`levelFrameGuns`）あとにもう一度合わせる。崩れ終わったあとは `addFrameThroes` で爆発までびくつかせる。床への衝撃は `emitBlowImpact`（11j。着地と同じ `spawnLandingImpact`）、摩擦は `emitMechGroundFriction` で、どちらも体が床に触れている所（`m.wreckTouch`）から出す（ユーザーの指示 同 11:26。テスト項目133）。新しい倒れ方を足すときも同じにする。テスト項目131。
- **撃破されてからのカメラ（ユーザーの指示 2026-12-26 13:07）**: HP が 0 になった瞬間から自機に、キルカメラ中は撃破者にフォーカスする。どちらもスワイプでまわりを回せる（15c の `downCam`。上下はふだんの視点と逆。同 13:26）。キルカメラの始めの見え方は変えない。指を離さず再出撃したら、続きはふだんの視点のスワイプ（`resumeInputAfterDown`）。テスト項目147。
- **近接攻撃の踏み込みはブーストゲージを使わない（ユーザーの指示 2026-12-26 16:31）**: 連続技の2撃目・ライバル機も同じ。攻撃のあいだはゲージは減りも回復もしない。`MELEE_COST` は廃止。テスト項目85。
- **読み込み失敗の記録（2026-12-27 02:40 の報告「[error] [object Event]」から）**: 画像・スクリプトの読み込み失敗は、種類とファイルの場所を残す（00-error-log.js の `onResourceError`）。画像は最大3回読み直し、だめでもエラー画面は出さない。無いと動かないファイルだけ画面に出す。テスト項目190。
- **近接攻撃の間合いと滑り（ユーザーの指示 2026-12-26 17:51）**: 踏み込みは、刃が届き始める瞬間に相手まで `MELEE_STOP_DIST` 2.3m になるように合わせる。届くと決まったのに離れていれば、3刻みまで詰めてから当てる（11h の `closeMeleeGap`）。当てたあとは勢いの一部で前へ滑り（`MELEE_SLIDE`）、相手が残っていれば手前で止まる（`limitMeleeSlide`）。テスト項目161。
- **近接攻撃のカメラ（ユーザーの指示 2026-12-25 10:30「目まぐるしく回転して目が回る」）**: 追尾は切らず、近接攻撃のあいだと相手が 7m 以内のあいだは、回る速さを `MELEE_CAM_TURN`（左右）・`MELEE_CAM_PITCH`（上下）で抑える（09 の `calmLockTurn`、値は docs/mech-params.md「カメラ（近接攻撃）」）。向き直り終わるまで続く。自機の `m.yaw` を近接の開始で相手へ飛ばさない（向きは `m.melee.yaw`）。テスト項目129。
- **メインメニューの背景（ユーザーの指示 2026-12-26 16:54）**: 直前の試合の途中を、リプレイの「ドラマチック」でとても暗く流す（01f-title-replay.js。撃破の6秒前から。暗さ `TITLE_REPLAY.DIM`）。触ったらその場面の静止画にして、リプレイは片づけてからメニューの操作を通す。音・HUD・振動は出さず、30fps・解像度 LOW で描く。記録が無いときと最初の早送りのあいだは、市街地の俯瞰の画像 `assets/ui/title-bg.webp`（2026-12-26 17:45 の指示。1400角。縦横どちらでも中央を切り取って出す）。テスト項目158。
- **スタジオ名「STUDIO APOPTOSIS」（ユーザーの指示 2026-12-26 17:30）**: 起動時、注意とタイトルのあいだに真っ黒の中央へ白文字でフェード表示（2秒。タップで飛ばせる）。タイトル画面の下部は「© 2027 STUDIO APOPTOSIS. All Rights Reserved.」（`intro.copyright`。リリースは2027年。2026-12-26 17:40 の指示）。22-intro.js。テスト項目43。
- **リプレイでは通話を出さない（ユーザーの指示 2026-12-26 17:24）**: 司令部・相棒・敵、どの字幕・着信音・声も出さない（`showComms` の先頭で止める。新しい通話も自動で対象になる）。テスト項目153。
- **リプレイの「ドラマチック」（ユーザーの指示 2026-12-26 17:14）**: 俯瞰では、追っている機体にも相手と同じ札（エンブレム・アクター名・メサイア名）を付ける。接写は機体全体が収まる距離まで引く（`REPLAY_CUT.NEAR_HALF`）。切り替わりのロゴは日本語の読みの無い `assets/ui/title-logo-en.webp`（起動のタイトルは今までのロゴ）。テスト項目153。
- **3Dの解像度（ユーザーの指示 2026-12-26 16:12）**: LOW 40% / NORMAL 60%（既定）/ HIGH 80% / ULTRA 100%（`RENDER_QUALITY`、01-scene-setup.js。画素密度2を100%とする縦横の割合）。重いとき自動で下げるのは HIGH・ULTRA だけで、NORMAL まで。テスト項目134。
- **なめらかさとモーションブラー（ユーザーの指示 2026-12-26 15:50）**: 設定「一般」。なめらかさは 60 / 30fps（既定 60。`frameRate`・`isFrameDue`、01-scene-setup.js。描く回数だけが変わり、ゲームの進みは同じ。120Hz の画面でも 60 が上限）。モーションブラーは既定 OFF（`MOTION_BLUR`・`setMotionBlur`、02j-post-fx.js。カメラの動きの分だけ背景を流し、自機と近い敵はぼかさない）。どちらも端末に保存。テスト項目156。
- **カバーと安定射撃モードの決まり（00393。ユーザーの指示 2026-12-25 02:40。引継ぎメモの「カバーのルールは安定射撃と同じ」「肩越しズーム」「警戒射撃はカバー中は対象外」は古い）**:
  - カバー: ①遮蔽物越しに撃てる ②サブターゲットを撃てる（警戒射撃）の2つだけ。代わりに照準時間 1.5倍・ばらつき 1.1倍（`COVER_AIM_TIME_MUL`・`COVER_SPREAD_MUL`。ユーザーの指示 2026-12-25 03:14）。踏ん張りは無い（例外: 自分の射撃の反動では動かない。動くと撃つたびにカバーが解けるため）。肩越しズームは削除。
  - **角撃ちカバー（ユーザーの指示 2026-12-26 17:01）**: 背の高い遮蔽物（足元から 3m 超・腰高でない）の角から `CORNER_COVER_RANGE` 3.5m 以内で壁に触れ、視点が壁の向こうを向いていると発動（`js/game/11m-corner-cover.js`、`m.cover.corner`）。角から 1.9m 内側へ寄って止まり、腕の武器（近接・背部を除く）の弾を角の外から出す。照準時間・ばらつき・サブターゲットは腰高カバーと同じ。弾は壁を素通ししない。タップで角の外へ飛び出して前ダッシュ（`startCornerDash`。近接攻撃より優先。指示 2026-12-26 17:38）。ライバル機は自分から角へ走って撃つ（`11n-rival-corner.js`、値は `RIVAL_CORNER_*`。指示 17:34）。`m.cover.active` は腰高と共通なので、腰高だけの処理は `getCoverIgnoreObstacle(m)` で見分ける
  - **カバーからの乗り越え（ユーザーの指示 2026-12-25 09:21）**: カバー中のタップで遮蔽物を越えて前ダッシュ（`js/game/11l-vault.js`、`m.vault`。近接攻撃より優先）。登り `VAULT_CLIMB_TIME` のあいだだけ、その遮蔽物との当たりを見ない。向きが壁から外れている・頭上がふさがっているときはふだんの前ブースト（`getVaultPlan`）。姿勢は 05f の `addFrameVaultPose`（`VAULT_G/K/O`）。テスト項目109。モーションビューワーには未登録。
  - **横の遮蔽物の乗り越え（ユーザーの指示 2026-12-25 14:33）**: カバー中に遮蔽物のある側へ左右フリックすると、越えてそのまま横スライドが続く（11l の `getSideVaultPlan`・`m.vault.side`）。向きが壁の正面から約44度（`VAULT_SIDE_FACE`）より外れていれば、ふだんの横スライド。テスト項目138。
  - **横滑りからのカバー（ユーザーの指示 2026-12-25 10:03）**: 左右のスライド中（惰性で滑っているあいだも）のタップで、正面 `COVER_SNAP_RANGE` 2.5m 以内に腰高の遮蔽物があれば、その場で0.1秒で止まって張り付く（11l の `getCoverSnapPlan`・`m.coverSnap`。乗り越え・近接攻撃・前ブーストより優先）。テスト項目119。
  - **端の補正（ユーザーの指示 2026-12-26 14:54）**: カバー中の横スライド・カバーに入ったときの惰性では、体（`MECH_RADIUS`）が遮蔽物の端から出ない所で止める。はみ出していれば引き戻す（11l の `planCoverEdge`・`updateCoverEdge`・`m.coverEdge`）。もう端にいて（残り `COVER_EDGE_OUT` 0.6m 未満）その向きへスライドすれば、ふだんどおり外へ出る。並んだ腰高の遮蔽物は1つの続きとみなす。テスト項目149。
  - **カバー開始の動きは1回だけ（ユーザーの指示 2026-12-26 15:19）**: 壁に斜めに当たって流れているあいだも滑り込みの姿勢（05f の `updateFrameCover` の `rub`）を保ち、カバーに入ったときに1回だけ肩を当てる。端の外へ抜けそうな角度では滑り込みを始めない。テスト項目150。
  - **盾の展開と近接ガード（ユーザーの指示 2026-12-25 16:19）**: 正面シールドは、長押しが成立した瞬間から開いて効く（`m.guardHold`・`isShieldGuardUp`。滑っていてもよい。約0.13秒で開ききる。宙では開かず＝ガード不可で、押したままなら着地した瞬間から開く（ユーザーの指示 2026-12-26 02:25・09:09）。モードに入る前に離せば閉じる）。正面から斬り込まれると、シールドは一撃で 0 になるが、アーマーは無傷（11i の `guardMeleeStrike`）。正面シールドが割れたとき（弾でも近接でも）は、全周のパルスではなく専用の破裂で、ダメージの無い衝撃だけを正面へ放ち、相手を吹き飛ばす（`breakShieldGuard`、`GUARD_BREAK_*`。同 16:28）。テスト項目95・140。
  - 安定射撃モード: 正面シールド・サブターゲットへの射撃・安定性（照準時間半減・集弾・踏ん張り）。上半身（視点）は下半身の正面から上下左右 `STABLE_BURST_TURN_LIMIT` 45度まで（`clampStableAim`）。外の相手はロックオンが外れ、撃たない（`isInStableArc`）。
  - カバー中に長押しすれば安定射撃モードにも入れ、両方が効く（照準時間・ばらつきは掛け合わせる）。正面シールドの大きさは `SHIELD_GUARD_SIZE`（効く角度 `SHIELD_GUARD_ANGLE` とは別）。テスト項目21・95・104。
- **変更後は `python build.py` のあと `node tests/smoke.js` を実行します**（要 `npm i playwright`）。起動・操作・武器メニュー・撃破/復帰・各モード・挙動の指紋・決定性（同じシードと入力なら 60Hz/120Hz でも結果が一致）・コマンドの分離（JSON で受け取った別の機体が同じ動きになる）を確認します。
  オフラインでは環境変数 `THREE_JS` に three.min.js のパスを渡します。挙動を意図して変えたときだけ `--update` で指紋を更新します
  （乱数の消費順が変わる変更でも指紋は変わります）。
  ふだんの更新では、直した部分に関係する項目だけを `--only=18,21` のように流して速さを優先します（項目番号は smoke.js の `// --- N.`。各項目と合計の秒数が出ます）。指紋の `--update` は 4 を含めたときだけ効きます。
- **検索エンジン・AI学習向けクローラーによる自動取得を防ぐ指定を外しません。** `index.html` の `<head>` に次の2行を必ず置きます。
  ```html
  <meta name="robots" content="noindex, nofollow, noarchive, noimageindex, noai, noimageai">
  <meta name="googlebot" content="noindex, nofollow, noarchive, noimageindex">
  ```
  新しい HTML ページを足すときも同じ2行を入れます。`build.py` は、この指定が欠けているとビルドを失敗させます。
  `noai` / `noimageai` は AI 学習利用の opt-out を示す非公式の指定で、従うかどうかは各クローラー次第です。
  GPTBot・CCBot・Google-Extended などの個別指定は meta では効かず、サイト直下の `robots.txt` で行います（公開先が決まったら検討）。
  meta は「行儀のよいクローラー」への依頼で、アクセス自体を止めるものではありません。
  公開先を限定したい場合は、ホスティング側の認証や `X-Robots-Tag` ヘッダーを併用してください。

## 起動時のバトルエリア

既定は市街地（`js/game/02a-arena-state.js` の `DEFAULT_BATTLE_AREA`）。開発・テスト用に、URL に `?area=TEST_ARENA`（または `test` / `city` / `tokyo`）を付けると起動時のエリアを変えられます。`tests/smoke.js` は標準アリーナ前提のテストが多いため、`?area=TEST_ARENA` を付けて開きます（`openPage(browser, { area: null })` で既定のまま）。

## 武器の数値を変えるとき

1. `docs/weapons.md` を開き、表の数値を書き換えます（武器の一覧、装備、敵の榴弾、敵の通常弾）。
2. `python build.py` を実行します。表を読み取って `js/06-weapons-data.js` を作り直し、`dist/` も更新します。
3. 開発用の分割版（`index.html`）を開くときは、手順2のあとに開いてください。ビルドしないと、変更がゲームに反映されません。

色は、`js/05-palette.js` のパレットの色名で書きます。武器を足す・消す場合も、表の列と「武器の説明」の行を揃えれば反映されます
（コード側で武器ごとに分岐している箇所がある場合は、別途の修正が必要です）。

## 色を変えるとき

`css/style.css` の先頭にカラーパレット（`:root` の `--c-*` 変数）があり、CSS内の色はすべてここを参照しています。
色は `r, g, b` の3値で定義し、使う側では `rgb(var(--c-sky-400))`（不透明）、
`rgba(var(--c-sky-400), 0.36)`（透明度つき）と書きます。色を変えたいときは、パレットの3値だけを書き換えれば、
全体に反映されます。色名は Tailwind CSS のパレット名に一致するものはその名前、独自色は役割名です。

### JS側の色

three.js の色（`0xRRGGBB`）・Canvas 2D・インラインスタイルの色は、`js/05-palette.js` のパレットを使います。

- `bmHex('sky-400')` … three.js 用の数値（`0x38bdf8`）
- `bmCss('sky-400')` … `'#38bdf8'`
- `bmRgba('sky-400', 0.42)` … `'rgba(56, 189, 248, 0.42)'`

色名は CSS のパレットと同じ命名で、同じ名前は必ず同じ値にします（食い違うと `build.py` がビルドを止めます。
存在しない色名を書いたときも同様です）。新しい色が必要なときは、先に `js/05-palette.js`（CSSでも使うなら
`css/style.css` も）に追加してから使います。役割が不明な1回限りの色は、各ファイルに直接書いても構いません。
エラー表示と起動処理（`js/00`・`js/02`・`js/90`）は、パレットが読めなくても動くよう、色を直接書いています。

## 対人VS 通信検証（tools/net-spike/）

サーバーを使わず、QRコードの往復だけでスマホ同士を WebRTC でつなぐ検証ページです（ゲーム本体には含まれません）。

1. 全員が同じWi-Fi、またはホスト端末のテザリングにつなぐ（公衆Wi-Fiは端末間通信が遮断されていることが多い）
2. 各端末で `tools/net-spike/index.html` を開く
3. ホスト:「ホストになる」→「参加者を追加」で招待QRを表示
4. クライアント:「クライアントで参加」→ 招待QRを読む → 返事QRが出る
5. ホスト:「クライアントの返事QRを読む」→ 接続。3〜5を最大6人まで繰り返す
6. 接続後、各端末に往復時間・揺れ・欠落が出る。「計測結果とログをコピー」で結果を共有する

- デスクトップPC（Windows など）でカメラがつながっていれば、招待QRの画面に「📷 カメラで読み取る（デスクトップPC）」が出ます。スマホの返事QRを PC のカメラに向けると読み取れます。
- カメラは HTTPS か localhost でないと使えません。スマホから http で開いた場合は「写真で読む」で読み取れます。
- `sdp-pack.js` が接続情報（SDP）を約100文字に詰める部品です。対戦本体では `js/net/` に移す予定です。
- 接続情報の受け渡しは **QR だけ**です（カメラか「写真で読む」）。数字のコード・貼り付け・コピーは 00176 で廃止しました。
- 画面の文字列は開発用のため `docs/texts.md` を通していません（本体へ移植するときに移します）。

## 検証したこと

- 分割前後で、ソースのトークン列が完全に一致する（空白とコメント以外は1文字も変えていない）。
- 実ブラウザ（Chromium + WebGL）で同じ操作列（エリア選択、120秒モード開始、タップ・フリック・
  長押し・スワイプ、設定操作、敵攻撃、機体切替、リセット）を再生し、3D描画・2Dオーバーレイ・
  HUD文字が、分割前と全11地点で完全一致する（開発用の分割版・単一HTML版とも）。
- 未確認: 実機（特にスマートフォン）での操作感と負荷。
