# 画面表示テキスト（ja / en）

画面に出る文字列の**元データ**です。ここを編集して `python build.py` を実行すると、
`js/03-texts-data.js`（自動生成。直接編集しない）が作り直されます。

- 表の列は `キー | ja | en` です。キーを変えるときは、コードの `tx('キー')` と HTML の `data-i18n="キー"` も揃えてください。
- `{name}` のような波かっこは、実行時に値が入る場所です。ja と en で**同じ名前**を使います（build.py が検査します）。
- セルの中に `|` は書けません。改行したいときは `\n` と書きます（2文字で、改行になります）。
- キーが `call.` で始まる文言は、通話テキストHUDに出ます。**最大2行**で、日本語は**1行が全角22文字以内**（半角は0.5文字）、en（将来のドイツ語も）は**1行が60文字以内**です。超えると `build.py` が止まります。
- キーが `callname.` で始まる文言は、通話の**話者名**です（通話本文の枠の上辺・左右中央に出ます）。**1行だけ**で、1行の上限は本文と同じです。
- **話者の色**: 話者名のキーが `callname.idol`・`callname.idol_*`（例 `callname.idol_stay`）なら I.D.O.L. として**黄色**（`#FDE047`。近接攻撃をタップで出せるときの色と同じ）、それ以外は人間として白で出ます。
- **話者のカテゴリ**: 名前の上に ENEMY・FRIEND・I.D.O.L. のどれかが小さく出ます（`comms.cat_*`）。ゲリラ兵（`callname.guerrilla`）と `callname.enemy_*` は ENEMY、`callname.idol`・`callname.idol_*` は I.D.O.L.、ほかは FRIEND です。
- **用語とルビ**: 台詞の ja の欄では、`docs/terms.md` の用語を `《積層型観測知性》` のように括ります。《》ごと画面に出て、ルビは表から自動で付きます。呼び名の「アイドル」「ファン」「カルネ」は括らずに書き、ルビ（I.D.O.L. など）が自動で付きます。
- 用語ではない言葉のルビは `[撃墜:げきつい]` と書きます（`[` `:` `]` は画面に出ません）。《》は文字数に数え（全角2文字分）、ルビの文字は本文の 0.55 倍で、本文より長くなる所はルビの幅で数えます。どれも日本語表示のときだけです。
- 表示言語は `js/03-texts-data.js` の `BM_LANG`（既定 `ja`）で決まります。切替UIはまだありません。
- 武器名などの数値データは `docs/weapons.md` にあります。
- 開発者向けの例外メッセージ（`throw new Error(...)`）は対象外です。

## 共通

| キー | ja | en |
|---|---|---|
| common.copy | コピー | Copy |
| common.copied | コピー済 | Copied |
| common.close | 閉じる | Close |
| common.close_x | ✕ 閉じる | ✕ Close |

## エラー表示

| キー | ja | en |
|---|---|---|
| errlog.empty | エラーは記録されていません。 | No errors recorded. |
| errlog.external_ignored | ブラウザまたは外部スクリプトのエラー（中身が伏せられているため表示しません） | Error from the browser or an external script (details hidden, not shown) |
| errlog.watchdog | メインスクリプトの起動完了が確認できませんでした（構文エラーまたは読み込み停止の可能性）。 | Startup of the main script could not be confirmed (possible syntax error or stalled loading). |
| errlog.show | エラーログを表示 | Show error log |
| runtimeerr.copy_btn | エラー詳細をコピー | Copy error details |
| runtimeerr.copied | コピーしました | Copied |
| runtimeerr.copy_failed | コピー不可 | Copy failed |
| runtimeerr.title | ⚠ RUNTIME ERROR DETECTED | ⚠ RUNTIME ERROR DETECTED |

## 起動

| キー | ja | en |
|---|---|---|
| boot.loading_3d | 3Dエンジンを読み込み中... | Loading 3D engine... |
| boot.cdn_switch | 予備CDN ({n}/{total}) へ切替中... | Switching to backup CDN ({n}/{total})... |
| boot.waiting | 通信待機中... 自動で再試行します | Waiting for network... retrying automatically |
| boot.error | 起動エラー: {msg} | Startup error: {msg} |
| boot.file_hint | （file:// で開くとブラウザがメッセージを隠します。ローカルサーバー経由で開くと詳細が表示されます） | (Browsers hide the message when opened via file://. Open through a local server to see details.) |
| boot.part_failed | {url} の実行中に例外が発生しました: {msg}{hint} | An exception occurred while running {url}: {msg}{hint} |
| boot.done | システム起動完了・メインメニュー待機中 | System ready - waiting at the main menu |
| boot.runtime_error | 実行エラー: {msg} | Runtime error: {msg} |
| webgl.waiting | WebGLコンテキスト待機中... | Waiting for WebGL context... |
| webgl.restored | WebGLコンテキスト復帰完了 | WebGL context restored |
| toast.initial | 左右腕独立武装・曲線HUD稼働中 | Independent left/right arm weapons and curved HUD online |

## 起動画面（注意・タイトル）

| キー | ja | en |
|---|---|---|
| intro.notice_title | CAUTION | CAUTION |
| intro.notice_body | このアプリは現在開発中のプロトタイプであり、ILCA社員以外への配布は控えてください。 | This app is a prototype under development. Please do not distribute it to anyone outside ILCA. |
| intro.studio | STUDIO APOPTOSIS | STUDIO APOPTOSIS |
| intro.copyright | © 2027 STUDIO APOPTOSIS. All Rights Reserved. | © 2027 STUDIO APOPTOSIS. All Rights Reserved. |
| intro.tap_to_start | TAP TO START | TAP TO START |

## メインメニュー

| キー | ja | en |
|---|---|---|
| menu.subtitle | プレイモードを選択してください | Select a play mode |
| menu.loading | NOW LOADING… | NOW LOADING… |
| menu.load_failed | 通信が不安定です。タップで読み込み直す | Connection is unstable. Tap to reload |
| menu.more | 共有・その他 | Share & more |
| menu.pilot_btn | アクター登録 | Actor registration |
| menu.home_btn | ホーム画面に追加 | Add to Home Screen |
| menu.controls_btn | 操作設定 | Controls |
| menu.community_btn | カルネ | C.A.R.N.E.T. |
| menu.community_desc | 戦った相手との\nつながり | The people you have fought |
| menu.share_btn | QRコードで遊んでもらう | Share via QR code |
| menu.netspike_btn | 通信検証ページのQR | Network test page QR |
| share.title | QRコードで遊んでもらう | Share via QR code |
| share.desc | 相手のスマホのカメラでこのQRコードを読むと、ゲームが開きます | Scan this QR code with another phone's camera to open the game |
| share.net_title | 通信検証ページ | Network test page |
| share.net_desc | 対人VS の通信を試すページです。参加する全員のスマホのカメラで読んで開いてください | A page for testing VS-mode networking. Scan it with every participating phone to open it |
| share.net_open_hint | ↑ タップするとこの端末で検証ページを開きます | ↑ Tap to open the test page on this device |
| share.share_btn | ほかのアプリで送る | Send with another app |
| home.title | ホーム画面に追加 | Add to Home Screen |
| home.guide_ios | Safari の画面下（iPad は右上）の<b>共有ボタン</b>（四角から上向きの矢印）をタップし、<b>「ホーム画面に追加」</b>を選んでください。<br>見つからないときは共有メニューを下へスクロールしてください。 | Tap the <b>Share</b> button (a square with an up arrow) at the bottom of Safari (top right on iPad), then choose <b>"Add to Home Screen"</b>.<br>If you cannot find it, scroll down the share menu. |
| home.guide_inapp_ios | アプリの中で開いたページ（LINE・X・Gmail など）からは、ホーム画面に追加できません。<br><b>Safari で開き直して</b>から、もう一度このボタンを押してください。<br>画面の右下や右上の <b>⋯ や共有ボタン</b>から「Safari で開く」を選ぶか、下のボタンで URL をコピーして Safari に貼り付けてください。 | Pages opened inside an app (LINE, X, Gmail, etc.) cannot be added to the Home Screen.<br><b>Reopen this page in Safari</b>, then press this button again.<br>Choose "Open in Safari" from the <b>⋯ or Share</b> button, or copy the URL below and paste it into Safari. |
| home.guide_inapp_android | アプリの中で開いたページ（LINE・X・Gmail など）からは、ホーム画面に追加できません。<br><b>Chrome で開き直して</b>から、もう一度このボタンを押してください。<br>画面の <b>︙ メニュー</b>から「ブラウザで開く」を選ぶか、下のボタンで URL をコピーして Chrome に貼り付けてください。 | Pages opened inside an app (LINE, X, Gmail, etc.) cannot be added to the Home Screen.<br><b>Reopen this page in Chrome</b>, then press this button again.<br>Choose "Open in browser" from the <b>︙ menu</b>, or copy the URL below and paste it into Chrome. |
| home.reinstall | ホーム画面のアイコンが古い設定のままです。そのため画面の下に黒い帯が出たり、上端の表示がぼやけたりします。<br><b>ホーム画面のアイコンを削除</b>し、Safari でこのページを開いて<b>もう一度ホーム画面に追加</b>してください。 | The Home Screen icon still uses old settings, which causes a black band at the bottom and a blurred top edge.<br><b>Delete the Home Screen icon</b>, open this page in Safari and <b>add it to the Home Screen again</b>. |
| home.open_external | 外部ブラウザで開く | Open in external browser |
| home.copy_url | URLをコピー | Copy URL |
| home.copied | コピーしました | Copied |
| home.guide_other | ブラウザのメニュー（︙ や ≡）を開き、<b>「ホーム画面に追加」</b>または<b>「アプリをインストール」</b>を選んでください。 | Open the browser menu (︙ or ≡) and choose <b>"Add to Home Screen"</b> or <b>"Install app"</b>. |
| menu.test.title | テストモード | Test Mode |
| menu.test.desc | 挙動・武装・カメラを自由に試す | Try movement, weapons and camera freely |
| menu.vsai.title | 対AI戦 | VS AI |
| menu.vsai.desc | 対人VSと同じルールでAIと1対1 | One on one against the AI, same rules as VS |
| menu.netvs.title | 対人VS（ローカル） | VS (local) |
| menu.netvs.desc | 同じWi-Fiの2台でQRを読み合って対戦 | Two phones on the same Wi-Fi, connect by QR |

## 対人VS（ローカル通信）

| キー | ja | en |
|---|---|---|
| net.title | 対人VS（ローカル） | VS (local) |
| net.desc | 2台とも同じWi-Fi（またはホストのテザリング）につないでください | Connect both phones to the same Wi-Fi (or the host's tethering) |
| net.host | ホストになる（QRを出す） | Host (show QR) |
| net.join | 参加する（QRを読む） | Join (scan QR) |
| net.mode_desc | つなぎ方を選んでください | Choose how to connect |
| net.mode_hotspot | 📶 アドホック接続（このスマホが親機） | 📶 Ad hoc connection (this phone is the host) |
| net.mode_wifi | 🛜 同じWi-Fiでつなぐ | 🛜 Connect on the same Wi-Fi |
| net.hs_confirm | インターネット共有をオンにしてよいですか？ | Turn on the personal hotspot? |
| net.hs_warn | ⚠ 次の画面に、パスワード入りの接続用QRを表示します。QRを読んだ人は、共有がオンのあいだ、いつでもこのスマホの回線を使えます。相手以外にQRを読まれないよう注意し、対戦が終わったらインターネット共有をオフにしてください（気になる場合はパスワードを変更してください） | ⚠ The next screen shows a join QR that contains the password. Anyone who scans it can use this phone's connection while the hotspot is on. Do not let others scan it, and turn the hotspot off after the battle (change the password if you are concerned) |
| net.hs_note | ブラウザのアプリからはインターネット共有を自動でオンにできないため、許可するとオンにする手順を出します | A web app cannot turn the hotspot on by itself, so allowing shows the steps to turn it on |
| net.hs_allow | 許可して手順を見る | Allow and show the steps |
| net.hs_steps_ios | ① 設定 → インターネット共有 を開く\n② 「ほかの人の接続を許可」をオン\n③ そこに出ている「Wi-Fiのパスワード」と、ネットワーク名（設定 → 一般 → 情報 → 名前）を下に入力。名前は記号・空白まで同じにする（長押しでコピーして貼ると確実） | 1. Open Settings → Personal Hotspot\n2. Turn on "Allow Others to Join"\n3. Enter the Wi-Fi password shown there and the network name (Settings → General → About → Name) below. The name must match exactly, including symbols and spaces (copy and paste it to be safe) |
| net.hs_steps_android | ① 設定 → ネットワークとインターネット → アクセス ポイントとテザリング → Wi-Fi アクセス ポイント を開く\n② 「Wi-Fi アクセス ポイントの使用」をオン\n③ そこに出ている「アクセス ポイント名」と「パスワード」を下に入力 | 1. Open Settings → Network & internet → Hotspot & tethering → Wi-Fi hotspot\n2. Turn on "Use Wi-Fi hotspot"\n3. Enter the hotspot name and password shown there below |
| net.hs_ssid | ネットワーク名（端末名） | Network name (device name) |
| net.hs_edit | ネットワーク名とパスワードを変更 | Change network name and password |
| net.hs_pass | パスワード | Password |
| net.hs_show | 表示する | Show |
| net.hs_need | ネットワーク名とパスワードを入れてください | Enter the network name and password |
| net.hs_join_desc | 相手はスマホの標準のカメラでこのQRを読み、出てきた通知をタップしてつないでから（パスワードの入力は不要）、ゲームの「参加する」を押してください | The other player scans this QR with the phone's standard camera and taps the notification to join (no password typing), then taps "Join" in the game |
| net.hs_join_desc_ios | 相手はスマホの標準のカメラでこのQRを読みます。通知が出たら、相手がタップする前に、このスマホで 設定 → インターネット共有 の画面を開き、相手がつながるまでその画面のまま待ってください（iPhoneはこの画面を開いているあいだしか、ほかの人から見えません）。つながったらゲームに戻って「次へ」を押し、相手はゲームの「参加する」を押します | The other player scans this QR with the phone's standard camera. When the notification appears, before they tap it, open Settings → Personal Hotspot on this phone and stay on that screen until they join (an iPhone is only visible to others while that screen is open). Then come back to the game and tap "Next"; the other player taps "Join" in the game |
| net.hs_trouble_ios | 「接続に失敗しました」と出たとき: ①このスマホで インターネット共有 の画面を開いたまま、相手にもう一度通知をタップしてもらう ②だめなら「ほかの人の接続を許可」をオフ→オンにしてすぐ試す ③ネットワーク名とパスワードが1文字も違わないか、「変更」から「👁 入力を確かめる」で見直す ④相手の機種が古いときは「互換性を優先」をオン | If it says it could not join: 1) keep Personal Hotspot open on this phone and have the other player tap the notification again 2) if that fails, turn "Allow Others to Join" off and on and try right away 3) check that the network name and password match exactly ("Change", then "👁 Check what I typed") 4) for older phones, turn on "Maximize Compatibility" |
| net.hs_trouble_android | 「接続に失敗しました」と出たとき: ①Wi-Fi アクセス ポイントがオンのままか確かめる ②ネットワーク名とパスワードが1文字も違わないか、「変更」から「👁 入力を確かめる」で見直す ③相手の機種が古いときは、アクセス ポイントの帯域を 2.4GHz にする | If it says it could not join: 1) check that the Wi-Fi hotspot is still on 2) check that the network name and password match exactly ("Change", then "👁 Check what I typed") 3) for older phones, set the hotspot band to 2.4 GHz |
| net.hs_pass_peek | 👁 入力を確かめる | 👁 Check what I typed |
| net.hs_pass_hide | 🙈 隠す | 🙈 Hide |
| net.hs_next | 次へ（招待のQRを出す） | Next (show the invite QR) |
| net.offer_desc | ① 相手にこのQRを読んでもらう | 1. Let the other player scan this QR |
| net.scan_answer_btn | ② 相手の返事QRを読む | 2. Scan the reply QR |
| net.scan_invite | ホストの画面のQRを読んでください | Scan the QR on the host's screen |
| net.scan_answer | 相手の画面の返事QRを読んでください | Scan the reply QR on the other screen |
| net.answer_desc | ホストにこのQRを読んでもらう | Let the host scan this QR |
| net.photo | 写真で読む | Read from photo |
| net.cancel | やめる | Cancel |
| net.creating | 準備中… | Preparing... |
| net.wait_host_scan | ホストが読み取ると自動でつながります | Connects automatically when the host scans it |
| net.connecting | 接続中… | Connecting... |
| net.connected | {name} と接続しました | Connected to {name} |
| net.start | 対戦開始 | Start battle |
| net.loadout_btn | 武装を選ぶ | Choose loadout |
| net.wait_start | ホストが対戦を始めるのを待っています | Waiting for the host to start |
| net.err_full | 席がいっぱいです（参加は{n}人まで） | No seats left (up to {n} players can join) |
| net.err_old_answer | 前に出した招待への返事です。いま出している招待QRを読んでもらってください | This answer is for an earlier invite. Have them scan the invite QR shown now |
| net.invite_more | ＋ もう1人招待（いま {n}/{max} 台） | + Invite one more ({n}/{max} devices now) |
| net.players | 参加 {n}/{max} 台 | {n}/{max} devices |
| net.host_tag | ホスト | Host |
| net.offer_back | 参加者の一覧へ戻る | Back to the player list |
| net.party_soon | 3台以上の対戦は次の更新で遊べます（いまは接続まで） | Battles with 3 or more devices come in the next update (connecting only for now) |
| net.peer_left_lobby | 参加者が1人抜けました | A player left |
| net.party_left | {name} が抜けました | {name} left |
| net.observe_off | 👁 自分は観戦する: OFF | 👁 Spectate (don't play): OFF |
| net.observe_on | 👁 自分は観戦する: ON | 👁 Spectate (don't play): ON |
| net.observe_note | あなたは戦わず、試合をリプレイと同じ見せ方でリアルタイムに観戦します（LIVE） | You will not play; you watch the battle live, shown the same way as a replay (LIVE) |
| net.log_on | 📝 通信ログを記録する: ON | 📝 Record network log: ON |
| net.log_off | 📝 通信ログを記録する: OFF | 📝 Record network log: OFF |
| net.log_btn | 📋 LOG | 📋 LOG |
| net.log_result_btn | 📋 通信ログをコピー | 📋 Copy network log |
| net.log_result_btn_own | 📋 通信ログをコピー（この端末の分。全員分はホスト） | 📋 Copy network log (this device; host has all) |
| net.log_copied | 通信ログ（過去30秒・{n}件）をコピーしました | Network log copied (last 30 s, {n} events) |
| net.log_copy_fail | 通信ログをコピーできませんでした | Could not copy the network log |
| net.close | 切断して閉じる | Disconnect and close |
| net.cam_unavailable | この接続（http）ではカメラを使えません。「写真で読む」で相手の画面のQRを撮ってください | The camera is not available on this connection (http). Use "Read from photo" to take a picture of the QR |
| net.cam_error | カメラを起動できません（{name}）。「写真で読む」を使ってください | Cannot start the camera ({name}). Use "Read from photo" |
| net.scan_hint | QRを枠の中に大きく入れてください（20〜30cm ほど離すとピントが合います） | Fit the QR inside the frame (hold it about 20-30 cm away to focus) |
| net.hs_next_note | 相手が Wi-Fi につないだのを確かめてから押してください（つなぐ前に出した招待QRには、相手が使える経路が入らないことがあります） | Press this after the other player has joined the Wi-Fi (an invite QR made before that may not include a route they can use) |
| net.wifi_read | ホストの Wi-Fi の接続用QRを読みました。ゲームからは Wi-Fi に直接つなげないので、次のどちらかでつないでください | You scanned the host's Wi-Fi QR. The game cannot join Wi-Fi by itself, so join in one of these ways |
| net.wifi_way_camera | Ⓐ おすすめ: ホームに戻り、スマホの標準のカメラアプリでホストのQRを読んで、出てきた通知をタップ（パスワードの入力は不要） | A (recommended): go to the home screen, scan the host's QR with the phone's standard camera app and tap the notification (no password typing) |
| net.wifi_steps_ios | Ⓑ 下の「パスワードをコピー」を押してから、設定 → Wi-Fi →「{ssid}」を選び、パスワード欄に貼り付けて「接続」 | B: tap "Copy password" below, then Settings → Wi-Fi → choose "{ssid}", paste into the password field and tap Join |
| net.wifi_steps_android | Ⓑ 下の「パスワードをコピー」を押してから、設定 → ネットワークとインターネット → Wi-Fi →「{ssid}」を選び、パスワード欄に貼り付けて「接続」 | B: tap "Copy password" below, then Settings → Network & internet → Wi-Fi → choose "{ssid}", paste into the password field and tap Connect |
| net.wifi_copy | 🔑 パスワードをコピー | 🔑 Copy password |
| net.wifi_copied | パスワードをコピーしました（画面には出しません） | Password copied (not shown on screen) |
| net.wifi_copy_fail | コピーできませんでした。Ⓐ の標準のカメラアプリでつないでください | Could not copy. Join with the standard camera app (A) |
| net.wifi_then | つないだら（Wi-Fi のマークがホストの名前になったら）ゲームに戻り、ホストに「次へ（招待のQRを出す）」を押してもらってから、下のボタンで招待QRを読んでください | After joining (when the Wi-Fi shows the host's name), come back to the game, ask the host to press "Next (show the invite QR)", then scan the invite QR with the button below |
| net.wifi_resume | つないだので招待QRを読む | Joined: scan the invite QR |
| net.scan_wifi_qr | これは Wi-Fi の接続用のQRです。先にスマホの標準のカメラアプリで読んで Wi-Fi につないでから、ここでホストの招待QRを読んでください | This is a Wi-Fi QR. First scan it with the phone's own camera app to join the Wi-Fi, then scan the host's invite QR here |
| net.scan_wrong_qr | 対人VS の招待・返事のQRではありません。相手の画面の「対人VS」のQRを読んでください | This is not a VS invite or reply QR. Scan the VS QR on the other screen |
| net.photo_fail | 写真からQRを読み取れませんでした。QR全体が大きく写るように撮り直してください | Could not read a QR from the photo. Retake it with the whole QR large in the frame |
| net.lost | 相手との接続が切れました | The connection to the other player was lost |
| net.peer_left | 相手が対戦をやめました | The other player left the battle |
| net.err_no_candidate | 接続に使える経路がありません。Wi-Fi かテザリングにつないでください | No usable network route. Connect to Wi-Fi or tethering |
| net.err_not_code | BallisticMessiah の対戦用QRではありません | This is not a BallisticMessiah battle QR |
| net.err_need_invite | これは返事のQRです。ホストの画面のQRを読んでください | This is a reply QR. Scan the QR on the host's screen |
| net.err_need_answer | これは招待のQRです。相手の画面の返事QRを読んでください | This is an invite QR. Scan the reply QR on the other screen |
| fb.net_start | 対人VS 開始！ {area} | VS battle start! {area} |

## カルネ（C.A.R.N.E.T.。つながりのマップとリスト）

| キー | ja | en |
|---|---|---|
| social.title | カルネ | C.A.R.N.E.T. |
| social.people | 人を観測 | observed |
| social.met | 会った人 | Met |
| social.fof | 友人の友人 | Friends of friends |
| social.demo | 試作: 表示しているのは架空のプレイヤーです | Prototype: the players shown are fictional |
| social.match | 1試合 | 1 match |
| social.day | 1日遊ぶ | Play a day |
| social.replay | 広がりを再生 | Replay growth |
| social.replay_stop | 再生を止める | Stop replay |
| social.reset | 最初から | Start over |
| social.note_match | 今日{m}戦目、{n}人と。 | Match {m} today with {n}.  |
| social.note_day | {m}戦、{n}人と。 | {m} matches with {n}.  |
| social.note_new | 新しく{m}人を観測 | {m} new players observed |
| social.note_same | 新しい人はいません | No new players |
| social.you | あなた | You |
| social.with_me | 友軍 {ally}　敵 {enemy}　乱戦 {ffa}　観戦 {observe} | Ally {ally} / Enemy {enemy} / FFA {ffa} / Watched {observe} |
| social.versus | 敵としての勝敗: あなた {w} − {l} 相手 | Head to head: you {w} - {l} them |
| social.via | {name} の知り合い | Known through {name} |
| social.via_more | {name} ほか{n}人の知り合い | Known through {name} and {n} more |
| social.last_met | 最後に会った月 {date}　会った日数 {n} | Last met {date} / Days met {n} |
| social.tab_map | マップ | Map |
| social.tab_list | リスト | List |
| social.filter_all | 全員 | All |
| social.filter_changed | 今回の変化 | Changes |
| social.sort_bond | 絆の深い順 | Deepest bond |
| social.sort_updated | 更新順 | Recently updated |
| social.sort_name | 名前順 | Name |
| social.search | 名前・機体名で検索 | Search name or mech |
| social.badge_new | 新規 | New |
| social.badge_met | 対戦 | Played |
| social.badge_observed | 観戦 | Observed |
| social.badge_updated | 更新 | Updated |
| social.row_record | 出撃 {n}　勝利 {w} | {n} sorties, {w} wins |
| social.emblem_hide | この人のエンブレムを隠す | Hide this emblem |
| social.emblem_show | この人のエンブレムを表示 | Show this emblem |
| social.show_on_map | マップで見る | Show on map |
| social.list_empty | まだ誰も観測していません。対戦すると、相手とその友人がここに並びます | No one observed yet. Play a match to see opponents and their friends here |
| social.list_none | 当てはまる人はいません | No matching players |
| social.record | 出撃 {n}　勝利 {w}　撃破 {k} | Sorties {n} / Wins {w} / Kills {k} |
| social.updated | 最終更新 {date} | Last updated {date} |
| social.rel_comrade | 戦友 | Comrade |
| social.rel_rival | ライバル | Rival |
| social.rel_nemesis | 天敵 | Nemesis |
| social.rel_prey | 得意な相手 | Favorable matchup |
| social.rel_mixed | 腐れ縁 | Old ties |
| social.rel_acquaintance | 顔見知り | Acquaintance |
| social.legend_foe | ライバル・天敵 | Rival / Nemesis |
| social.legend_band | 集団どうしの対戦（組の数） | Pairs linking two groups |
| social.group_of | {name}の集まり | {name}'s group |
| social.bridge_count | 対戦したことのある組 {n} | {n} pairs have played |
| social.bridge_more | ほか{n}組 | {n} more pairs |
| social.legend_bond | 太いほど深い絆 | Thicker = deeper bond |

## エンブレムエディタ

| キー | ja | en |
|---|---|---|
| emblemed.title | エンブレム | Emblem |
| emblemed.make | エンブレムを作る | Create an emblem |
| emblemed.edit | 作ったエンブレムを編集 | Edit your emblem |
| emblemed.mine | 自分で作ったエンブレム | Your emblem |
| emblemed.cancel | やめる | Cancel |
| emblemed.undo | 戻す | Undo |
| emblemed.random | おまかせ | Random |
| emblemed.layers | 重ね順（右ほど手前） | Order (right = front) |
| emblemed.count | {n} / {max}枚 | {n} / {max} |
| emblemed.layer | {n}枚目 | Layer {n} |
| emblemed.part | パーツ{n} | Part {n} |
| emblemed.color | 色{n} | Color {n} |
| emblemed.down | 奥へ | Back |
| emblemed.up | 手前へ | Front |
| emblemed.flip | 反転 | Flip |
| emblemed.dup | 複製 | Duplicate |
| emblemed.mirror | 対称に複製 | Mirror copy |
| emblemed.del | 削除 | Delete |
| emblemed.tab_part | パーツ | Parts |
| emblemed.tab_color | 色 | Color |
| emblemed.tab_adjust | 調整 | Adjust |
| emblemed.size | 大きさ | Size |
| emblemed.rot | 回転 | Rotate |
| emblemed.x | 左右 | X |
| emblemed.y | 上下 | Y |
| emblemed.w | 横幅 | Width |
| emblemed.h | 高さ | Height |

## プレイヤーを消す

| キー | ja | en |
|---|---|---|
| ban.btn | このプレイヤーを消す | Remove this player |
| ban.title | この端末から消しますか？ | Remove from this device? |
| ban.desc | 名前・エンブレム・SNS・戦績・対戦の記録をすべて消し、今後もこの端末に入らないようにします。この人だけを通じて知った人も消えます | Their name, emblem, social accounts, record and match history are deleted and will not come back to this device. People you only knew through them are removed too |
| ban.desc_net | 接続を切り、この人の情報をすべて消します。今後は、つながってもすぐに切ります | Disconnects and deletes everything about this player. Future connections are closed at once |
| ban.note | 相手には知らされません。ほかの人の端末からは消えません | They are not notified. They are not removed from other people's devices |
| ban.ok | 消す | Remove |
| ban.cancel | やめる | Cancel |
| ban.done | 消しました | Removed |
| ban.net_done | 消して、接続を切りました | Removed and disconnected |
| ban.net_refused | 消したプレイヤーだったので、接続を切りました | Disconnected: this is a player you removed |
| ban.list_btn | 消したプレイヤー（{n}） | Removed players ({n}) |
| ban.list_title | 消したプレイヤー | Removed players |
| ban.list_desc | 名前などは残していないので、消した日とIDの一部だけを表示します。取り消しても、消したデータは戻りません | Names are not kept, so only the date and part of the ID are shown. Undoing does not restore deleted data |
| ban.undo | 取り消す | Undo |
| ban.none | いません | None |

## 機体カラー

| キー | ja | en |
|---|---|---|
| paint.title | 機体カラー | Mech colors |
| paint.part_main | 主装甲 | Main |
| paint.part_sub | 副装甲 | Sub |
| paint.part_frame | 骨格 | Frame |
| paint.part_accent | 差し色 | Accent |
| paint.part_weapon | 武器 | Weapons |
| paint.part_glow | カメラの光 | Camera |
| paint.hue | 色合い | Hue |
| paint.sat | 鮮やかさ | Saturation |
| paint.val | 明るさ | Brightness |
| paint.p_std | 標準 | Standard |
| paint.p_olive | 軍用緑 | Olive |
| paint.p_rosso | 赤 | Red |
| paint.p_sand | 砂色 | Sand |
| paint.p_snow | 雪原 | Snow |
| paint.p_navy | 濃紺 | Navy |
| paint.p_black | 黒 | Black |
| paint.p_violet | 紫 | Violet |
| paint.save_fail | 機体カラーを保存できませんでした | Could not save the mech colors |

## 戦績

| キー | ja | en |
|---|---|---|
| record.title | 戦績 | Record |
| record.demo | 試作: 数字は架空です | Prototype: the numbers are fictional |
| record.open | 戦績を見る | View record |
| record.tab_vs | 対戦 | Versus |
| record.tab_story | ストーリー | Story |
| record.sorties | 出撃 | Sorties |
| record.wins | 勝利 | Wins |
| record.kills | 撃破 | Kills |
| record.evasion | 回避率 | Evasion |
| record.total_time | 総プレイ時間 | Total play time |
| record.hm | {h}時間{m}分 | {h}h {m}m |
| record.m | {m}分 | {m}m |
| record.as_of | 前に会ったときの内容（{date}） | As of your last meeting ({date}) |
| record.asm_frame | フレーム | Frame |
| record.asm_left | 左腕 | Left arm |
| record.asm_right | 右腕 | Right arm |
| record.idol | 《I.D.O.L.》 | I.D.O.L. |
| record.idol_default | シオン | Shion |
| record.by_rule | ルール別 | By rule |
| record.by_rule_note | ルールは仮の2種類です | Two placeholder rules |
| record.rule_ffa | フリーフォーオール | Free-for-all |
| record.rule_team | チーム戦 | Team battle |
| record.clears | クリア | Clears |
| record.hit_rate | 命中率 | Accuracy |
| record.by_mission | 任務別 | By mission |
| record.by_mission_note | 出撃した任務だけを表示します。任務の名前は仮です | Only missions you have flown are shown. Mission names are placeholders |
| record.ch_ki | 起{n} | 1-{n} |
| record.ch_sho | 承{n} | 2-{n} |
| record.m_ki1 | はじめまして | Nice to meet you |
| record.m_ki2 | 撃て | Fire |
| record.m_ki3 | 名前は？ | Your name? |
| record.m_sho1 | 踏ん張れ | Hold your ground |
| record.m_sho2 | 隠れろ | Take cover |
| record.m_sho3 | 逃げろ | Run |
| record.m_sho4 | 遊べ | Play |
| record.m_sho5 | 帰るぞ | Let's go home |
| record.m_sho6 | 待ってろ | Wait for us |
| record.m_sho7 | 聞こえてる | I hear you |
| record.m_sho8 | 行ってこい | Off you go |
| record.usage | 武器使用率 トップ{n} | Most used weapons (top {n}) |
| record.usage_note | 装備していた時間の割合（左右の腕の合計） | Share of equipped time (both arms combined) |
| record.accuracy | 武器の命中率 | Weapon accuracy |
| record.accuracy_note | 1回の発射で1発でも当たれば命中。発射{n}回未満は「—」 | A trigger pull counts as a hit if any round lands. Under {n} shots shows "—" |
| record.evasion_note | 回避率: 自分を狙った攻撃のうち、当たらなかった割合。遮蔽物で防いだ分も含みます | Evasion: share of attacks aimed at you that did not hit, including those stopped by cover |

## SNS

| キー | ja | en |
|---|---|---|
| sns.title | SNS | Social accounts |
| sns.setup | SNSを登録（任意） | Add social accounts (optional) |
| sns.setup_n | SNSを登録（公開中 {n}） | Social accounts ({n} public) |
| sns.desc | 「公開」にしたものだけが、直接対戦した相手に渡ります。友人の友人には届きません | Only accounts set to Public are given to players you have met. Friends of friends never receive them |
| sns.warn | 公開をやめても、次に会うまでは相手の端末に残ります | If you stop sharing, the ID stays on their device until you meet again |
| sns.placeholder | ID または URL | ID or URL |
| sns.public | 公開 | Public |
| sns.private | 非公開 | Private |
| sns.bad | このIDは使えません | This ID cannot be used |
| sns.copy_only | 開けないため、IDのコピーだけになります | Cannot be opened; copy only |
| sns.cancel | やめる | Cancel |
| sns.own_note | 会った相手に見えるSNS | Accounts shown to players you have met |
| sns.leave_note | ゲームの外に移動します。IDは本人の申告で、持ち主かどうかは確認していません | You are leaving the game. The ID was entered by the player and ownership is not verified |
| sns.copy_note | このSNSはIDから開けません。コピーしてアプリで検索してください | This service cannot be opened from an ID. Copy it and search in the app |
| sns.demo_note | 架空のプレイヤーのIDなので開けません。自分のSNSを登録すると、開く動きを試せます | This is a fictional player, so it cannot be opened. Add your own account to try the link |
| sns.open | 開く | Open |
| sns.copy | IDをコピー | Copy ID |
| sns.copied | コピーしました | Copied |
| sns.copy_fail | コピーできませんでした | Could not copy |

## アクター登録

| キー | ja | en |
|---|---|---|
| pilot.title | アクター登録 | ACTOR REGISTRATION |
| pilot.desc | アクター名と機体名を入力し、エンブレムを選んでください | Enter your actor name and mech name, then choose an emblem |
| pilot.name_label | アクター名 | Actor name |
| pilot.mech_label | バリスティック・メサイア名 | Ballistic Messiah name |
| pilot.name_ph | 例：カナタ | e.g. KANATA |
| pilot.mech_ph | 例：アーク・ゼロ | e.g. ARC ZERO |
| pilot.count | {n}/13 | {n}/13 |
| pilot.too_long | 全角13文字（半角26文字）以内で入力してください | Use up to 13 full-width (26 half-width) characters |
| pilot.emblem_label | エンブレム | Emblem |
| pilot.ok | 決定 | CONFIRM |
| pilot.default_pilot | 名無しのアクター | NAMELESS ACTOR |
| pilot.default_mech | バリスティック・メサイア | BALLISTIC MESSIAH |
| pilot.optional | 未入力でも始められます | You can leave these blank |
| emblem.1 | 翼剣 | Winged Blade |
| emblem.2 | 光輪十字 | Halo Cross |
| emblem.3 | 審判の眼 | Eye of Judgment |
| emblem.4 | 雷鳴の山形 | Thunder Chevron |
| emblem.5 | 鉄の王冠 | Iron Crown |
| emblem.6 | 星の印章 | Star Sigil |
| emblem.7 | 鴉 | Raven |
| emblem.8 | 盾と槍 | Aegis Lance |

## バトルエリア

| キー | ja | en |
|---|---|---|
| area.test.label | TEST ARENA (1x) | TEST ARENA (1x) |
| area.test.short | 標準 | Standard |
| area.test.btn | 標準アリーナ (1x) | Standard Arena (1x) |
| area.city.label | 戦場市街地 (5x) | Battle City (5x) |
| area.city.short | 市街地5x | City 5x |
| area.city.btn | 戦場市街地 (5x) | Battle City (5x) |
| area.tokyo.label | 東京・繁華街（試作） | Tokyo Downtown (prototype) |
| area.tokyo.short | 東京 | Tokyo |
| area.tokyo.btn | 東京（試作） | Tokyo (prototype) |
| area.kawasaki.label | 川崎・工業地帯（試作） | Kawasaki Industrial Zone (prototype) |
| area.kawasaki.short | 川崎 | Kawasaki |
| area.kawasaki.btn | 川崎（試作） | Kawasaki (prototype) |
| area.quick_btn | 🗺 エリア: {area} | 🗺 Area: {area} |
| area.select | バトルエリア選択 | Battle area |
| fb.area_switch_city | バトルエリア切替: 戦場市街地 (5倍広域・1.2m高精細ボクセル) | Battle area changed: Battle City (5x wide, 1.2 m high-detail voxels) |
| fb.area_switch | バトルエリア切替: {area} | Battle area changed: {area} |
| fb.reset_done | リセット完了 ({area}) | Reset complete ({area}) |
| fb.mode120_start | 120秒モード開始 ({area})！ 撃破ペナルティ -10秒 | 120-second mode started ({area})! Death penalty -10 s |
| fb.test_start | テストモード開始 ({area}) | Test mode started ({area}) |
| fb.duel_start | 1VS1開始 ({area})！ 相手は自機と同じ性能のライバル機 | 1VS1 started ({area})! Your rival has the same performance as you |
| fb.rival_on | ライバル機が出撃（自機と同じ性能） | Rival deployed (same performance as yours) |
| fb.rival_off | ライバル機を撤収 | Rival withdrawn |
| fb.drop_control | 高度10m：操作可能 | Altitude 10 m: controls online |
| fb.mode120_reset | 120秒モード リセット | 120-second mode reset |

## 対戦のルールと結果（対人VS・対AI戦）

| キー | ja | en |
|---|---|---|
| vs.length | 試合の長さ | Match length |
| vs.minutes | {n}分 | {n} min |
| vs.me | 自分 | You |
| vs.foe | 相手 | Foe |
| vs.party_me | 自分 {n}位 | You #{n} |
| vs.party_top | {name} | {name} |
| vs.party_rank | {n}位 | #{n} |
| vs.party_watch | 観戦 | Spectated |
| vs.party_row | {n}位　{name} | #{n}  {name} |
| vs.party_kd | {k}撃破 / {d}被撃破 | {k} K / {d} D |
| vs.ai_count | AIの数 | Number of AIs |
| vs.ai_count_duel | 1対1（今までの対AI戦） | One-on-one (classic) |
| vs.ai_count_ffa | {n}機の乱戦（全員が全員と戦う。対人VSの3台以上と同じルール） | {n}-mech free-for-all (everyone fights everyone, same rules as 3+ device versus) |
| vs.streak | {n}連続 | {n} streak |
| vs.overtime | 延長 | OVERTIME |
| vs.overtime_note | 次に撃破した側の勝ち | Next kill wins |
| vs.finish | 試合終了 | FINISH |
| vs.feed_kill | 撃破 +{p} | Kill +{p} |
| vs.feed_killed | 相手の撃破 +{p} | Foe's kill +{p} |
| vs.feed_streak | {n}連続撃破 +{p} | {n}-kill streak +{p} |
| vs.feed_stop | {n}連続を阻止 +{p} | Ended a {n} streak +{p} |
| vs.result_tag | {min}分の対戦 | {min}-minute match |
| vs.result_tag_ot | {min}分の対戦（延長で決着） | {min}-minute match (overtime) |
| vs.win | 勝利 | WIN |
| vs.lose | 敗北 | LOSE |
| vs.row_kills | 撃破 | Kills |
| vs.row_kills_val | {n}機 {p} | {n} / {p} |
| vs.row_streak | 連続撃破ボーナス | Streak bonus |
| vs.row_stop | 阻止ボーナス | Shutdown bonus |
| vs.row_best | 最多連続 | Best streak |
| vs.coins | 獲得予定 {n}（基本 {base} ＋ ボーナス {bonus}）\n※ショップができるまでは表示だけです | Will earn {n} ({base} + bonus {bonus})\nShown only until the shop opens |
| vs.rematch | もう一度 | Rematch |
| vs.wait_rematch | ホストが再戦を始めるのを待っています | Waiting for the host to start a rematch |

## 120秒モード・リザルト・ハイスコア

| キー | ja | en |
|---|---|---|
| m120.kills_label | 撃破 | Kills |
| m120.penalty_notice | ⚠ 自機撃破ペナルティ -{sec}秒 | ⚠ Player destroyed: penalty -{sec} s |
| result.kills_label | 倒した敵の総数 | Enemies defeated |
| result.deaths_label | 撃破された回数 | Times destroyed |
| result.retry | ↻ リトライ | ↻ Retry |
| result.menu | メインメニュー | Main Menu |
| cast.replay | REPLAY | REPLAY |
| cast.live | LIVE | LIVE |
| cast.cut_live | -LIVE- | -LIVE- |
| cast.live_exit | 観戦を終える（対戦も終了） | End spectating (ends the battle) |
| replay.watch | ▶ リプレイ | ▶ Replay |
| replay.lib_open | ▶ リプレイビューワー | ▶ Replay viewer |
| replay.lib_title | リプレイビューワー | Replay viewer |
| replay.lib_desc | 古い順に消えます。残したい試合は「保護」 | Oldest are removed first. Tap "Keep" to save one |
| replay.lib_count | {n} / {max}件 | {n} / {max} |
| replay.lib_empty | まだ試合がありません。対AI戦・対人VS・テストモードを遊ぶと、自動でここに残ります | No matches yet. VS AI, VS Player and Test matches are saved here automatically |
| replay.lib_min | {n}分 | {n} min |
| replay.lib_net | 対人VS | VS Player |
| replay.lib_m120 | 120秒モード | 120s mode |
| replay.lib_quit | 途中で終了 | Not finished |
| replay.lib_kills | 撃破 {n} | {n} kills |
| replay.lib_stats | 撃破 {k}・被撃破 {d} | {k} kills, {d} deaths |
| replay.lib_keep | 保護 | Keep |
| replay.lib_kept | 保護中 | Kept |
| replay.lib_delete | 削除 | Delete |
| replay.lib_delete_ask | 消す？ | Sure? |
| replay.lib_stale | 武器や機体の数値が変わったため、再生できません | Weapon or mech stats changed. Cannot be played |
| replay.lib_old | 前の版の試合。内容がずれることがあります | Recorded on an older version. May not match |
| replay.lib_broken | 記録を読み込めないため、一覧から外しました | Could not read this replay. Removed from the list |
| replay.drift | ゲームが変わったため、記録した試合とずれています | The game has changed. This no longer matches the recorded match |
| replay.restart | 最初から | Restart |
| replay.play | 再生 | Play |
| replay.pause | 一時停止 | Pause |
| replay.exit | 終了 | Exit |
| replay.view_play | プレイ時 | As played |
| replay.view_drama | ドラマチック | Dramatic |
| replay.view_orbit | 自由視点 | Free |
| replay.repeat | リピート | Repeat |
| replay.info_full | 武器+射程円 | Weapons + range |
| replay.info_weapon | 武器のみ | Weapons only |
| replay.info_off | 表示なし | No info |
| replay.totals | 累積戦闘時間 {time}　累積撃破 {kills} | Battle time {time}  Kills {kills} |
| replay.totals_ai | AI（累積の記録なし） | AI (no career record) |
| replay.points | {n} pt | {n} pt |
| replay.cut_word | -REPLAY- | -REPLAY- |
| replay.minimize | 操作を最小化 | Minimize controls |
| replay.rotate | プレイ時の視点は、画面を記録と同じ向きにすると見られます | Rotate the screen to match the recording to use the as-played view |
| replay.changed | 武器や機体の数値を変えたため、この試合は再生できません | Weapon or mech values were changed, so this match cannot be replayed |
| hs.title | 🏆 120秒モード ハイスコア記録 | 🏆 120-Second Mode High Scores |
| hs.best_kills_label | 最大撃破: | Most kills: |
| hs.best_deaths_label | 最小被撃破: | Fewest deaths: |
| hs.empty | まだ120秒モードの記録はありません | No 120-second mode records yet |
| hs.none | 記録なし | None |
| hs.summary_kills | {n}撃破 | {n} kills |
| hs.times | {n}回 | {n} |
| hs.item_kills | 撃破 {n} | Kills {n} |
| hs.item_meta | 被撃破 {deaths}回 / {at} | Deaths {deaths} / {at} |
| fb.mode120_end | 120秒モード終了！ 撃破 {kills} / 被撃破 {deaths} | 120-second mode over! Kills {kills} / Deaths {deaths} |
| fb.death_penalty | 自機撃破ペナルティ：残り時間 -{sec}秒 | Player destroyed: remaining time -{sec} s |

## ツールバー・設定ドロワー

| キー | ja | en |
|---|---|---|
| tips.toggle_title | 操作TIPSの表示／非表示 | Show / hide control tips |
| tips.on | TIPS: ON | TIPS: ON |
| tips.off | TIPS: OFF | TIPS: OFF |
| hud.toggle_title | 上部HUDの展開／最小化 | Expand / minimize top HUD |
| btn.touch_on | 👆 入力表示 | 👆 Touch input |
| btn.touch_off | 👆 入力:OFF | 👆 Input: OFF |
| btn.bgm_on | 🎵 BGM: ON | 🎵 BGM: ON |
| btn.bgm_off | 🎵 BGM: OFF | 🎵 BGM: OFF |
| btn.bgm_load | 🎵 BGM: 読込中 | 🎵 BGM: Loading |
| btn.bgm_fail | 🎵 BGM: 読込失敗 | 🎵 BGM: Failed |
| btn.voice_on | 🗣 ボイス: ON | 🗣 VOICE: ON |
| btn.voice_off | 🗣 ボイス: OFF | 🗣 VOICE: OFF |
| btn.voice_load | 🗣 ボイス: 読込中 | 🗣 VOICE: Loading |
| btn.voice_fail | 🗣 ボイス: 読込失敗 | 🗣 VOICE: Failed |
| btn.vibe_on | 📳 振動: ON | 📳 Vibration: ON |
| btn.vibe_off | 📳 振動: OFF | 📳 Vibration: OFF |
| btn.vibe_na | 📳 振動: 非対応 | 📳 Vibration: N/A |
| btn.range_on | ◎ 射程円の表示: ON | ◎ Range circles: ON |
| btn.range_off | ◎ 射程円の表示: OFF | ◎ Range circles: OFF |
| btn.toast_on | 💬 行動の通知: ON | 💬 Action messages: ON |
| btn.toast_off | 💬 行動の通知: OFF | 💬 Action messages: OFF |
| btn.reset | ↺ リセット | ↺ Reset |
| btn.settings | ⚙ 設定 | ⚙ Settings |
| drawer.hs_record | 120秒モード記録 | 120-second mode record |
| drawer.highscore | 🏆 ハイスコア | 🏆 High scores |
| drawer.menu | ☰ メニュー | ☰ Menu |
| drawer.enemy_ai | 敵AIの攻撃動作 | Enemy AI attacks |
| drawer.enemy_atk_on | 敵の攻撃: ON | Enemy attack: ON |
| drawer.enemy_atk_off | 敵の攻撃: OFF | Enemy attack: OFF |
| fb.enemy_ai_on | 敵AIの攻撃動作: ON | Enemy AI attacks: ON |
| fb.enemy_ai_off | 敵AIの攻撃動作: OFF（射撃・榴弾停止） | Enemy AI attacks: OFF (shooting and grenades stopped) |
| drawer.frame_title | 自機フレーム（デザイン切替） | Player frame (design switch) |
| frame.new.val | 新フレーム（内部フレーム） | New frame (inner frame) |
| frame.new.btn | 新フレーム | New frame |
| frame.hraesvelgr.val | フレースヴェルグ（装甲つき） | Hraesvelgr (armored) |
| frame.hraesvelgr.btn | フレースヴェルグ | Hraesvelgr |
| drawer.sens | スワイプ感度（2.0x基準） | Swipe sensitivity (2.0x baseline) |
| drawer.inertia | 地上慣性（低いほど滑走） | Ground inertia (lower = more slide) |
| drawer.boost_power | ブースト推力 | Boost thrust |
| drawer.cam_dist | カメラ引き距離 | Camera distance |
| drawer.comms_debug_off | 🐞 通話デバッグ: OFF | 🐞 Comms debug: OFF |
| drawer.comms_debug_on | 🐞 通話デバッグ: ON（全セリフを自動再生） | 🐞 Comms debug: ON (auto-plays all lines) |
| drawer.rival_off | 🤖 ライバル機: OFF | 🤖 Rival: OFF |
| drawer.rival_on | 🤖 ライバル機: ON（自機と同じ性能） | 🤖 Rival: ON (same performance as yours) |
| drawer.invincible_off | 🐞 敵無敵: OFF | 🐞 Invincible enemies: OFF |
| drawer.explosion_light_on | 💡 爆発の光: ON | 💡 Explosion light: ON |
| drawer.explosion_light_off | 💡 爆発の光: OFF | 💡 Explosion light: OFF |
| drawer.res | 3Dの解像度（HUDは除く） | 3D resolution (HUD excluded) |
| drawer.res_low | LOW 40% | LOW 40% |
| drawer.res_normal | NORMAL 60% | NORMAL 60% |
| drawer.res_high | HIGH 80% | HIGH 80% |
| drawer.res_ultra | ULTRA 100% | ULTRA 100% |
| drawer.fps | なめらかさ（1秒に描く枚数） | Frame rate |
| drawer.fps_60 | 60 fps | 60 fps |
| drawer.fps_30 | 30 fps | 30 fps |
| drawer.mblur_on | 🌀 モーションブラー: ON | 🌀 Motion blur: ON |
| drawer.mblur_off | 🌀 モーションブラー: OFF | 🌀 Motion blur: OFF |
| drawer.tokyo_look_high | 🏙 マップの質感: 高 | 🏙 Map detail: High |
| drawer.tokyo_look_low | 🏙 マップの質感: 低（軽い） | 🏙 Map detail: Low (fast) |
| drawer.normal_map_on | 🧪 ノーマルマップ: あり | 🧪 Normal maps: On |
| drawer.normal_map_off | 🧪 ノーマルマップ: なし | 🧪 Normal maps: Off |
| drawer.grime_on | 🧪 汚し: あり | 🧪 Grime: On |
| drawer.grime_off | 🧪 汚し: なし | 🧪 Grime: Off |
| drawer.film_on | 🧪 フィルム調: あり | 🧪 Film tone: On |
| drawer.film_off | 🧪 フィルム調: なし | 🧪 Film tone: Off |
| drawer.post_on | 🧪 光のにじみ: あり | 🧪 Glow: On |
| drawer.post_off | 🧪 光のにじみ: なし | 🧪 Glow: Off |
| drawer.perf_readout_on | 📊 fps表示: ON | 📊 FPS readout: ON |
| drawer.perf_readout_off | 📊 fps表示: OFF | 📊 FPS readout: OFF |
| bench.open_btn | 📊 ベンチマーク | 📊 Benchmark |
| bench.warmup | ベンチマーク 準備中 残り{sec}秒 | Benchmark warming up {sec}s |
| bench.running | ベンチマーク計測中 残り{sec}秒 | Benchmark running {sec}s |
| bench.stop | 中止 | Stop |
| bench.title | ベンチマーク結果（市街地・メサイア6機） | Benchmark result (City, 6 Messiahs) |
| bench.avg | 平均 | Average |
| bench.min | 最低（1秒ごと） | Lowest (per second) |
| bench.low1 | 下位1% | 1% low |
| bench.ms | 1枚の平均時間 | Average frame time |
| bench.worst | いちばん遅い1枚 | Slowest frame |
| bench.scale | 解像度の倍率（平均） | Render scale (average) |
| bench.size | 描いた大きさ | Render size |
| bench.settings | 設定 | Settings |
| bench.s_look | 質感 | Look |
| bench.s_glow | にじみ | Glow |
| bench.s_film | フィルム調 | Film |
| bench.s_grime | 汚し | Grime |
| bench.s_normal | ノーマルマップ | Normal map |
| bench.on | あり | On |
| bench.off | なし | Off |
| bench.high | 高 | High |
| bench.low | 低 | Low |
| bench.note | 計測60秒。 | 60 s measured. |
| bench.again | もう一度 | Run again |
| bench.start_title | ベンチマーク | Benchmark |
| bench.start_desc | 市街地（夜）でメサイア6機をAIが戦わせ、60秒のfpsを測ります。 | Six AI Messiahs fight in the City (night) and the fps is measured for 60 s. |
| bench.view | 視点 | View |
| bench.view_player | プレイヤー | Player |
| bench.view_dynamic | ドラマチック | Dramatic |
| bench.view_player_desc | 自機の後ろから追う、プレイ中と同じ視点。 | Follows your Messiah from behind, as in play. |
| bench.view_dynamic_desc | 俯瞰と接写を自動で切り替える視点（リプレイのドラマチックと同じ）。 | Cuts automatically between wide and close shots (same as the replay Dramatic view). |
| bench.start | 開始 | Start |
| bench.close | 閉じる | Close |
| drawer.invincible_on | 🐞 敵無敵: ON（敵のHPが1より減らない） | 🐞 Invincible enemies: ON (enemy HP never drops below 1) |
| drawer.controls | 🎮 操作設定 | 🎮 Controls |
| drawer.tab_general | 一般 | General |
| drawer.tab_tuning | 操作感 | Handling |
| drawer.tab_battle | バトル | Battle |
| drawer.tab_dev | 開発 | Dev |
| testopt.title | テストモード | Test mode |
| testopt.title_120 | 120秒モード：武装を選ぶ | 120s mode: choose loadout |
| testopt.title_ai | 対AI戦：出撃の設定 | VS AI: battle setup |
| testopt.title_net | 対人VS：武装を選ぶ | Versus: choose loadout |
| testopt.attack | 敵の攻撃 | Enemy attacks |
| testopt.attack_on | あり | On |
| testopt.attack_off | なし | Off |
| testopt.enemies | 出現する敵 | Enemies |
| testopt.rival_only | ライバル機のみ | Rival only |
| testopt.no_rival | ライバル機以外のみ | All but the rival |
| testopt.all | 全て出す | Everything |
| testopt.loadout | 武装 | Loadout |
| testopt.preset_default | デフォルト | Default |
| testopt.preset_melee | 近接限定 | Melee only |
| testopt.own | 自機 | You |
| testopt.rival | ライバル機 | Rival |
| testopt.loadout_note | 腕の武器は左右それぞれ2つまで（同じ武器も可）、背中は1つまで。光っている武器で始まります | Up to two arm weapons per side (duplicates allowed) and one back weapon. The lit weapon is used first |
| testopt.slot_upper | 腕（上） | Arm, top |
| testopt.slot_lower | 腕（下） | Arm, bottom |
| testopt.slot_shoulder | 背中 | Back |
| testopt.arm_l | 左 | L |
| testopt.arm_r | 右 | R |
| testopt.none | なし | None |
| testopt.start | 出撃 | Launch |
| testopt.decide | 決定 | OK |
| testopt.cancel | やめる | Cancel |
| controls.title | 操作設定 | Controls |
| controls.invert_y | 上下入力の反転 | Invert vertical input |
| controls.invert_y_desc | スワイプの上下で、視点と照準が逆向きに動きます | Swiping up and down moves the view and aim the opposite way |
| controls.on | ON | ON |
| controls.off | OFF | OFF |
| sync.ask_title | シンクロしますか？ | Synchronize? |
| sync.ask_desc | 指の癖に、機体の操作を合わせます。\n上下の向き（反転）もここで確かめます | Fits the controls to your fingers.\nYou also check the vertical direction here |
| sync.ask_yes | シンクロする | Synchronize |
| sync.ask_no | しないで進む | Skip |
| sync.invert_title | 上下の向きは、これでよいですか？ | Is this vertical direction right? |
| sync.invert_now_off | いま: 指を上へ滑らせると、上を向く | Now: slide up to look up |
| sync.invert_now_on | いま（反転）: 指を上へ滑らせると、下を向く | Now (inverted): slide up to look down |
| sync.invert_wrong | 先に、頼んだ向きとは逆へ動いていました | You moved the opposite way first |
| sync.invert_ok | これでよい | This is right |
| sync.invert_flip | 反転して、もう一度試す | Invert and try again |
| finger.label | シンクロ（試作） | Synchronize (prototype) |
| finger.desc | 指の癖と上下の向きに、操作を合わせます | Fits the controls to your fingers and vertical direction |
| finger.state | 縦画面: {p}　横画面: {l} | Portrait: {p} / Landscape: {l} |
| finger.tuned | 調整済み | Tuned |
| finger.standard | 標準 | Standard |
| finger.start | 始める | Start |
| finger.reset | 標準に戻す | Reset |
| finger.quit | やめる | Quit |
| finger.step | 観測 {n}/{all} | Observing {n}/{all} |
| finger.step_mix | 確認 | Check |
| finger.result_title | シンクロの結果 | Synchronization result |
| finger.result_say | 追従リンクの遊びを、あなたに合わせられます。\n合わせますか？ | The linkage can be adjusted to you.\nApply it? |
| finger.result_same | 標準のままで、あなたの動きに合っています | The standard settings already fit you |
| finger.score_std | 標準 | Standard |
| finger.score_you | あなた用 | Yours |
| finger.score | {n}/{all} | {n}/{all} |
| finger.apply | 合わせる | Apply |
| finger.keep | 標準のまま | Keep standard |
| finger.retry | やり直す | Retry |
| finger.copy | 結果をコピー | Copy result |
| finger.copied | コピーしました | Copied |
| finger.r_flick_time | フリックの時間 | Flick time |
| finger.r_flick_dist | フリックの長さ | Flick length |
| finger.r_flick_speed | フリックの速さ | Flick speed |
| finger.r_flick_dir | フリックの傾き | Flick tilt |
| finger.r_tap | タップのぶれ | Tap wobble |
| finger.r_hold | 長押しの時間 | Hold time |
| finger.u_sec_max | {v}秒まで | up to {v} s |
| finger.u_sec | {v}秒 | {v} s |
| finger.u_px_min | {v}px から | from {v} px |
| finger.u_px_max | {v}px まで | up to {v} px |
| finger.u_speed | 毎秒{v}px から | from {v} px/s |
| finger.u_tilt | 最大{v}度を補正 | corrects up to {v} deg |
| finger.u_none | 補正なし | none |
| lesson.label | 射撃の練習（試作） | Firing lesson (prototype) |
| lesson.desc | 機体が撃てる場所の作り方を、動いて覚えます | Learn by moving how to let your mech fire |
| lesson.step | 射撃 {n}/{all} | Firing {n}/{all} |
| drawer.reset_all | ↺ 設定をすべて初期値に戻す | ↺ Reset all settings to default |
| fb.settings_reset | 設定を初期値に戻しました | Settings reset to default |
| drawer.spring | ばねカメラ追従 | Spring camera follow |
| spring.soft | 柔らかめ | Soft |
| spring.normal | 標準 | Normal |
| spring.hard | 硬め | Firm |
| cam.auto | LOCK CAM: AUTO | LOCK CAM: AUTO |
| cam.free | LOCK CAM: FREE | LOCK CAM: FREE |
| autofire.on | AUTO FIRE: ON | AUTO FIRE: ON |
| autofire.off | AUTO FIRE: OFF | AUTO FIRE: OFF |

## 撃破〜再出撃の待機・敵メサイア

| キー | ja | en |
|---|---|---|
| respawn.engage_ready | -ENGAGE READY- | -ENGAGE READY- |
| respawn.killed_by | KILLED BY | KILLED BY |
| rival.pilot | 名無しのアクター | NAMELESS ACTOR |
| rival.pilot_n | 名無しのアクター {n} | Nameless Actor {n} |
| rival.mech | TA-17 雷電 | TA-17 RAIDEN |
| weather.night | 夜の曇天 | Overcast night |
| weather.dusk | 夕方の曇天 | Overcast dusk |
| weather.day | 昼の曇天 | Overcast day |

## パラメータエディタ（開発者向け）

| キー | ja | en |
|---|---|---|
| drawer.param_editor | 🛠 パラメータエディタ | 🛠 Parameter editor |
| drawer.param_editor_n | 🛠 パラメータエディタ（変更 {n}） | 🛠 Parameter editor ({n} changed) |
| param.title | パラメータエディタ | Parameter editor |
| param.desc | 値はすぐゲームに反映され、この端末に保存されます。正本（docs の表）に入れるときは「表を書き出す」 | Changes apply at once and are saved on this device. Use "Export tables" to put them into the docs tables |
| param.tab_weapons | 武器 | Weapons |
| param.tab_mech | 機体の動き | Mech movement |
| param.tab_texts | テキスト | Texts |
| param.text_search | 文字やキーで探す | Search text or key |
| param.text_changed | 変更したもの | Changed |
| param.text_hits | {n} 件 | {n} found |
| param.text_more | ほか {n} 件（絞り込んでください） | {n} more (narrow the search) |
| param.text_note | 画面の文字はすぐ変わります（表示し直したときに変わるものもあります）。改行はそのまま改行で入力 | Text changes at once (some update the next time they are shown). Type line breaks as-is |
| param.warn_pipe | 「縦棒」は表に書けないため、書き出した表はビルドで止まります | A vertical bar cannot go in the table, so the export will stop the build |
| param.warn_empty | 空欄の文言は、書き出した表はビルドで止まります | An empty text will stop the build |
| param.warn_vars | 差し込み {vars} が初期値と違います（ja と en で揃える） | Placeholders differ from the default {vars} (keep ja and en the same) |
| param.warn_comms | 通話の文言は {lines} 行まで・1行 全角{ja}文字（en は {en} 文字）までです | Call text is up to {lines} lines, {ja} full-width chars (en {en} chars) per line |
| param.warn_ruby | 用語の括りかルビの書き方が違います（docs/terms.md の用語だけ） | Wrong term brackets or ruby (see docs/terms.md) |
| param.changed_count | 変更 {n} 件 | {n} changed |
| param.default_val | 初期値 {v} | Default {v} |
| param.reset_item | この項目を初期値に戻す | Reset this item |
| param.reset_page | この画面を初期値に戻す | Reset this page |
| param.reset_all | すべて初期値に戻す | Reset everything |
| param.export | 表を書き出す | Export tables |
| param.export_none | 変更はありません（すべて docs の表の値です） | No changes (all values match the docs tables) |
| param.copy | コピー | Copy |
| param.copied | コピーしました | Copied |
| param.net_locked | 対人VS 中は変更できません（両方の端末で docs の表の値を使います） | Cannot edit during online VS (both devices use the docs values) |
| param.warn_range | 最小射程が最大射程より大きいと、書き出した表はビルドで止まります | Min range above max range will stop the build |
| param.warn_lock | ロック開始がロック完了より遅いと、書き出した表はビルドで止まります | Lock start after lock completion will stop the build |
| fb.param_reset | パラメータを初期値に戻しました | Parameters reset to default |

## 操作テスト（ビューワーのモデルをアリーナで操作）

| キー | ja | en |
|---|---|---|
| ctest.open | 🎮 操作テスト | 🎮 Test drive |
| ctest.title | 操作テスト | Test drive |
| ctest.quit | ビューワーへ戻る | Back to viewer |
| ctest.start | 操作テスト: {model} | Test drive: {model} |
| ctest.dummy | ダミー {n} | Dummy {n} |

## モデル・モーションビューワー（開発者向け）

| キー | ja | en |
|---|---|---|
| viewer.open_btn | 🧍 モデル・モーションビューワー | 🧍 Model & motion viewer |
| viewer.model | モデル | Model |
| viewer.motion | モーション | Motion |
| viewer.frame | コマ | Frame |
| viewer.copy_name | 📋 名前 | 📋 Name |
| viewer.copy_all | 📋 全部 | 📋 All |
| viewer.copied | コピーしました: {text} | Copied: {text} |
| viewer.copy_fail | コピーできませんでした | Could not copy |
| viewer.pose_head | ポーズ（変えた関節。角度 X, Y, Z 度、かっこ内は元の角度） | Pose (changed joints; X, Y, Z in degrees, original in brackets) |
| viewer.move | 移動 | moved |
| viewer.view_free | 斜め | Angle |
| viewer.view_front | 正面 | Front |
| viewer.view_side | 横 | Side |
| viewer.view_back | 背面 | Back |
| viewer.view_top | 上 | Top |
| viewer.follow | 追従 | Follow |
| viewer.night | 🌙 暗所 | 🌙 Dark |
| viewer.play | 再生 | Play |
| viewer.pause | 停止 | Pause |
| viewer.prev | ◀ 1コマ | ◀ Frame |
| viewer.next | 1コマ ▶ | Frame ▶ |
| viewer.loop | ループ | Loop |
| viewer.hint | 停止すると、関節を動かしてポーズを取れます | Pause to move the joints and pose the model |
| viewer.mode_rot | 回転 | Rotate |
| viewer.mode_pos | 移動 | Move |
| viewer.mirror | 反対側へ写す | Mirror |
| viewer.joints | 丸印 | Handles |
| viewer.undo | ↶ 戻す | ↶ Undo |
| viewer.reset_bone | この関節を元に | Reset joint |
| viewer.reset_pose | 全部を元に | Reset all |
| viewer.group_messiah | メサイア | Messiah |
| viewer.group_design | 設計中（まだ試合では使わない） | In design (not in battle yet) |
| viewer.model_design | 新 IRONCLAD | New IRONCLAD |
| viewer.model_design_ar | 新 IRONCLAD＋M-42 | New IRONCLAD + M-42 |
| viewer.model_weapon_ar | 武器 M-42（AR） | Weapon M-42 (AR) |
| viewer.model_weapon_atr | 武器 ATR-99（重ライフル） | Weapon ATR-99 (Heavy Rifle) |
| viewer.model_weapon_gr | 武器 GM-08（迫撃砲） | Weapon GM-08 (Mortar) |
| viewer.model_weapon_bl | 武器 VB-01（プラズマブレード） | Weapon VB-01 (Plasma Blade) |
| viewer.model_weapon_pb | 武器 パイルバンカー | Weapon: Pile Bunker |
| viewer.model_weapon_sg | 武器 SG-12（SG） | Weapon SG-12 (SG) |
| viewer.b_weapon | 武器 | Weapon |
| viewer.m_w_still | 置いて見る | Still |
| viewer.m_w_fire | 3点バースト | 3-round burst |
| viewer.m_w_shot | 撃つ・ポンプの往復 | Fire and pump |
| viewer.m_w_blade | 展開・プラズマ・折り畳み | Unfold, plasma, fold |
| viewer.m_w_deploy | 開く・伸ばす・撃つ・畳む | Deploy, extend, fire, stow |
| viewer.m_w_mortar | 開く・込める・撃つ・畳む | Deploy, load, fire, stow |
| viewer.m_w_pile | 杭を打つ | Fire the pile |
| viewer.model_design_armed | 新 IRONCLAD（仮の武器つき） | New IRONCLAD (placeholder weapons) |
| viewer.model_design_frame | 新 IRONCLAD 内部フレーム | New IRONCLAD inner frame |
| viewer.design_loading | モデルを読み込んでいます（約2MB） | Loading the model (about 2 MB) |
| viewer.design_loaded | 読み込みました | Loaded |
| viewer.design_fail | モデルを読み込めませんでした。通信を確かめて、選び直してください | Could not load the model. Check your connection and select it again |
| viewer.group_enemy | 地上の敵 | Ground enemies |
| viewer.group_drone | ドローン | Drone |
| viewer.model_frame | 自機 新フレーム | Player new frame |
| viewer.model_hraesvelgr | 自機 フレースヴェルグ | Player Hraesvelgr |
| viewer.model_rival_hraesvelgr | ライバル機 フレースヴェルグの写し | Rival copy of Hraesvelgr |
| viewer.model_rival_frame | ライバル機 新フレームの写し | Rival copy of the new frame |
| viewer.model_drone | ドローン | Drone |
| viewer.m_idle | 待機 | Idle |
| viewer.m_front_boost | 前ブースト | Front boost |
| viewer.m_re_boost | 再加速 | Re-boost |
| viewer.m_slide_r | 右スライド | Slide right |
| viewer.m_slide_l | 左スライド | Slide left |
| viewer.m_cutback | 切り返し | Cutback |
| viewer.m_jump | ジャンプ | Jump |
| viewer.m_jump_front | ジャンプ → 空中で前へ | Jump, then air boost |
| viewer.m_air_slide | ジャンプ → 空中で右へ | Jump, then air slide |
| viewer.m_fall | 落下 | Fall |
| viewer.m_catapult | カタパルト射出 | Catapult launch |
| viewer.m_back_boost | 後退 | Back boost |
| viewer.m_chain_back | 連続後退 | Chain back |
| viewer.m_hard_brake | 急ブレーキ | Hard brake |
| viewer.m_retro_brake | 逆噴射ブレーキ | Retro brake |
| viewer.m_stable_burst | 安定射撃 | Stable burst |
| viewer.m_cover | カバー | Cover |
| viewer.m_corner | 角撃ちカバー | Corner cover |
| viewer.m_shot_r | 射撃（右腕） | Shot (right) |
| viewer.m_shot_l | 射撃（左腕） | Shot (left) |
| viewer.m_aim | 狙う（正面） | Aim (level) |
| viewer.m_aim_up | 狙う（上） | Aim (up) |
| viewer.m_aim_down | 狙う（下） | Aim (down) |
| viewer.m_hit_front | 被弾（正面から） | Hit (from front) |
| viewer.m_hit_back | 被弾（背後から） | Hit (from behind) |
| viewer.m_hit_side | 被弾（左から） | Hit (from left) |
| viewer.m_blow_b | 吹っ飛び（前から） | Blown away (from front) |
| viewer.m_blow_f | 吹っ飛び（後ろから） | Blown away (from behind) |
| viewer.m_blow_r | 吹っ飛び（左から） | Blown away (from left) |
| viewer.m_blow_l | 吹っ飛び（右から） | Blown away (from right) |
| viewer.m_blow_cancel | 吹っ飛び（フリックで受け身） | Blown away (flick recovery) |
| viewer.m_slash_r | ブレード（右腕） | Blade (right) |
| viewer.m_slash_l | ブレード（左腕） | Blade (left) |
| viewer.m_pile_l | パイルバンカー（左腕） | Pile bunker (left) |
| viewer.m_combo_lr | 連続技（左ブレード→右ブレード） | Combo (left blade to right blade) |
| viewer.m_combo_rl | 連続技（右ブレード→左ブレード） | Combo (right blade to left blade) |
| viewer.m_combo_r_pile | 連続技（右ブレード→左の杭） | Combo (right blade to left pile) |
| viewer.m_combo_pile_r | 連続技（左の杭→右ブレード） | Combo (left pile to right blade) |
| viewer.m_step_up | 段差を上る | Step up |
| viewer.m_landing | 高所から着地 | Landing |
| viewer.m_turn | 旋回 | Turn |
| viewer.m_wreck_r | 撃破（右膝） | Destroyed (right knee) |
| viewer.m_wreck_l | 撃破（左膝） | Destroyed (left knee) |
| viewer.m_wreck_blow_b | 撃破（後ろへ吹き飛び転がる） | Destroyed (rolling backward) |
| viewer.m_wreck_blow_f | 撃破（前へ吹き飛び転がる） | Destroyed (rolling forward) |
| viewer.m_wreck_blow_r | 撃破（右へ吹き飛び転がる） | Destroyed (rolling right) |
| viewer.m_wreck_blow_l | 撃破（左へ吹き飛び転がる） | Destroyed (rolling left) |
| viewer.m_wreck_slide_b | 撃破（前から: 滑り下がって転倒） | Destroyed (hit from front: skid and fall) |
| viewer.m_wreck_slide_f | 撃破（後ろから: 反り返って転倒） | Destroyed (hit from behind: arch and fall) |
| viewer.m_wreck_slide_r | 撃破（左から: 捻って転倒） | Destroyed (hit from left: twist and fall) |
| viewer.m_wreck_slide_l | 撃破（右から: 捻って転倒） | Destroyed (hit from right: twist and fall) |
| viewer.m_wreck_wall_b | 撃破（背中から壁に激突して崩れ落ちる） | Destroyed (back into wall, slump) |
| viewer.m_wreck_wall_f | 撃破（正面から壁に激突して崩れ落ちる） | Destroyed (front into wall, crumple) |
| viewer.m_wreck_wall_air | 撃破（吹き飛んで壁に激突） | Destroyed (thrown into wall) |
| viewer.m_wreck_wall_low | 撃破（転がって壁に激突） | Destroyed (roll into wall) |
| viewer.m_walk | 歩行 | Walk |
| viewer.m_hover | 浮遊 | Hover |
| viewer.m_fly_forward | 前進 | Fly forward |
| viewer.m_fly_back | 後退 | Fly back |
| viewer.m_fly_right | 右移動 | Fly right |
| viewer.m_fly_left | 左移動 | Fly left |
| viewer.m_d_base | 基本姿勢 | Base stance |
| viewer.m_d_idle | 待機 | Idle |
| viewer.m_d_front | 安定射撃モード（アンカー） | Stable fire (anchors) |
| viewer.m_d_down | 下へ撃つ | Aim down |
| viewer.m_d_up | 真上へ撃つ | Aim up |
| viewer.m_d_run | 走る | Run |
| viewer.m_d_walk | 歩く | Walk |
| viewer.m_d_land | 着地 | Landing |
| viewer.m_d_brake | 横制動 | Side brake |
| viewer.m_d_kneel | 片膝 | Kneel |
| viewer.m_d_step | 段差に足をかける | Step up |
| viewer.m_d_point | 腕を前へ出す | Arm forward |
| viewer.m_d_look | 振り返る | Look back |
| viewer.m_d_wave | 腕を上げる | Arm raised |
| viewer.b_root | 全体 | Whole |
| viewer.b_pelvis | 腰 | Pelvis |
| viewer.b_spine_01 | 上半身 | Torso |
| viewer.b_head | 頭 | Head |
| viewer.b_thigh_l | 左もも | L thigh |
| viewer.b_thigh_r | 右もも | R thigh |
| viewer.b_calf_l | 左すね | L calf |
| viewer.b_calf_r | 右すね | R calf |
| viewer.b_upperarm_l | 左腕 | L arm |
| viewer.b_upperarm_r | 右腕 | R arm |
| viewer.b_wing_l | 左翼 | L wing |
| viewer.b_wing_r | 右翼 | R wing |
| viewer.b_foot_l | 左足 | L foot |
| viewer.b_foot_r | 右足 | R foot |
| viewer.b_ball_l | 左つま先 | L toes |
| viewer.b_ball_r | 右つま先 | R toes |
| viewer.b_lowerarm_l | 左ひじ | L elbow |
| viewer.b_lowerarm_r | 右ひじ | R elbow |
| viewer.b_hand_l | 左手 | L hand |
| viewer.b_hand_r | 右手 | R hand |
| viewer.open_fx_btn | 💥 エフェクトビューワー | 💥 Effect viewer |
| viewer.tab_motion | モデル・モーション | Model & motion |
| viewer.effect | エフェクト | Effect |
| viewer.ground_hard | 地面: 硬い | Ground: hard |
| viewer.ground_earth | 地面: 土 | Ground: earth |
| viewer.bg_dark | 背景: 暗い | Backdrop: dark |
| viewer.bg_bright | 背景: 明るい | Backdrop: bright |
| viewer.shape | 形 {n} | Shape {n} |
| viewer.eg_blast | 爆発 | Explosions |
| viewer.eg_shot | 射撃 | Shots |
| viewer.eg_hit | 命中・接地 | Hits |
| viewer.eg_shield | シールド | Shield |
| viewer.eg_move | 機体の動き | Mech movement |
| viewer.e_blast_atr | 重ライフル弾の着弾 | Heavy rifle impact |
| viewer.e_blast_grenade | 榴弾の爆発 | Grenade blast |
| viewer.e_blast_wreck | 機体の爆発 | Mech blast |
| viewer.e_blast_car | 車の小爆発 | Car blast |
| viewer.e_blast_air | 空中の爆発（ドローン） | Air blast (drone) |
| viewer.e_destroy | 撃破から爆発まで | Destroyed to blast |
| viewer.e_shot_ar | アサルトライフル | Assault rifle |
| viewer.e_shot_sg | ショットガン | Shotgun |
| viewer.e_shot_atr | 対戦車重ライフル | Anti-tank rifle |
| viewer.e_shot_enemy | 敵メカの砲 | Enemy cannon |
| viewer.e_shot_drone | ドローンの機銃 | Drone machine gun |
| viewer.e_grenade | 榴弾（発射から爆発まで） | Grenade (launch to blast) |
| viewer.e_hit_sparks | 被弾の火花 | Hit sparks |
| viewer.e_melee_hit_bl | ブレードの命中 | Blade hit |
| viewer.e_melee_hit_pb | パイルバンカーの命中 | Pile bunker hit |
| viewer.e_anchor_strike | アンカーの打ち込み | Anchor strike |
| viewer.e_land_concrete | 着地の衝撃（コンクリート。弱→強） | Landing on concrete (weak, strong) |
| viewer.e_land_asphalt | 着地の衝撃（アスファルト。弱→強） | Landing on asphalt (weak, strong) |
| viewer.e_land_metal | 着地の衝撃（金属。弱→強） | Landing on metal (weak, strong) |
| viewer.e_land_earth | 着地の衝撃（土。弱→強） | Landing on soil (weak, strong) |
| viewer.e_land_water | 着地の衝撃（水面。弱→強） | Landing on water (weak, strong) |
| viewer.e_crash | 障害物への激突 | Crash into an obstacle |
| viewer.e_shield_hit | シールドの被弾 | Shield hit |
| viewer.e_shield_break | シールド消失 | Shield down |
| viewer.e_shield_regen | シールドの回復 | Shield recovery |
| viewer.e_shield_guard_break | 正面シールドの破裂 | Front shield burst |
| viewer.e_shield_guard | 正面シールドの展開 | Front shield deploy |
| viewer.b_spine_lower | 腰の上 | Waist |
| viewer.b_neck | 首 | Neck |
| viewer.b_clavicle_l | 左肩の開き | L shoulder swing |
| viewer.b_clavicle_r | 右肩の開き | R shoulder swing |
| viewer.b_upperarm_twist_l | 左上腕のひねり | L arm twist |
| viewer.b_upperarm_twist_r | 右上腕のひねり | R arm twist |
| viewer.b_hip_l | 左股の開き | L hip swing |
| viewer.b_hip_r | 右股の開き | R hip swing |
| viewer.b_thigh_twist_l | 左もものひねり | L thigh twist |
| viewer.b_thigh_twist_r | 右もものひねり | R thigh twist |
| viewer.b_shin_l | 左膝 | L knee |
| viewer.b_shin_r | 右膝 | R knee |
| viewer.b_thruster_back_l | 左背中スラスター | L back thruster |
| viewer.b_thruster_back_r | 右背中スラスター | R back thruster |
| viewer.b_thruster_shoulder_l | 左肩スラスター | L shoulder thruster |
| viewer.b_thruster_shoulder_r | 右肩スラスター | R shoulder thruster |
| viewer.b_thruster_calf_l | 左ふくらはぎスラスター | L calf thruster |
| viewer.b_thruster_calf_r | 右ふくらはぎスラスター | R calf thruster |
| viewer.b_drone_body | 本体 | Body |

## 操作TIPS

HTML を含みます（`<b>` と色クラス）。

| キー | ja | en |
|---|---|---|
| tips.curved_hud | <b>曲線HUD:</b> 武器名の下の棒=リロード / 照準の下の弧=ブースト | <b>Curved HUD:</b> bar under a weapon name = reload / arc below the reticle = boost |
| tips.swap | <b>換装ボタン長押し:</b> 機体のまわりに全部の武器を表示 → 武器の方向へ指を滑らせて離すと換装 | <b>Hold swap button:</b> shows every weapon around your mech → slide toward one and release to swap |
| tips.tap | <b>タップ:</b> ブースト(再加速/硬直解除) / <b class="orange">近接武器を装備＆ロック中は接近攻撃</b> | <b>Tap:</b> boost (re-accelerate / cancel recovery) / <b class="orange">melee weapon equipped + locked: melee attack</b> |
| tips.flick | <b class="pink">左右フリック:</b> スライド＆直角回避 / <b>スワイプ:</b> 視点移動・ロック解除 | <b class="pink">Left/right flick:</b> slide and sidestep / <b>Swipe:</b> move view, release lock |
| tips.longtap | <b>ロングタップ:</b> 逆噴射ブレーキ（地上・空中で慣性を減衰） | <b>Long-tap:</b> reverse-thrust brake (damps inertia on the ground or in the air) |

## 戦闘HUD

| キー | ja | en |
|---|---|---|
| hud.overheat | OVERHEAT | OVERHEAT |
| hud.low_boost | LOW BOOST | LOW BOOST |
| hud.gauge_shield | SHIELD | SHIELD |
| hud.gauge_armor | ARMOR | ARMOR |
| hud.destroyed | DESTROYED | DESTROYED |
| lock.capturing_label | LOCK: CAPTURING | LOCK: CAPTURING |
| lock.scanning_label | LOCK: SCANNING | LOCK: SCANNING |
| lock.locked_label | LOCKED | LOCKED |
| hud.cover_shot | SHOOT FROM COVER | SHOOT FROM COVER |
| hud.corner_shot | SHOOT FROM CORNER | SHOOT FROM CORNER |
| hud.vault_up | TAP | TAP |
| hud.vault_down | 下フリック | Flick down |
| hud.vault_left | 左フリック | Flick left |
| hud.vault_right | 右フリック | Flick right |
| hud.vault_act | 乗り越える | Vault |
| hud.vault_dash | TAP | TAP |
| hud.corner_dash_act | 飛び出す | Dash out |
| hud.boot_engage | -ENGAGE- | -ENGAGE- |
| hud.melee_tap | TAP | TAP |
| hud.melee_bl | 斬り込む | Slash |
| hud.melee_pb | 打ち込む | Strike |
| hud.melee_combo | 続けて攻撃 | Follow up |
| hud.melee_left | あと{m}m | {m}m to go |
| hud.melee_wait | 準備中 | Not ready |
| hud.melee_anywhere | 画面のどこでもOK | Tap anywhere |
| lock.capturing_tag | CAPTURING {pct}% | CAPTURING {pct}% |
| fb.target_locked | TARGET LOCKED: {name} | TARGET LOCKED: {name} |
| fb.range_unlock | 射程外のためロックオン解除 | Lock released: target out of range |
| fb.swipe_unlock | スワイプ解除：フリー視点へ移行 | Swipe release: switched to free view |

## 武器換装・スペック表示

| キー | ja | en |
|---|---|---|
| arm.left | 左手 | Left arm |
| arm.right | 右手 | Right arm |
| fb.swap_done | {arm}換装完了: {weapon} | {arm} swap complete: {weapon} |
| swap.used | 使用中 | in use |
| fb.swap_cancel | 換装キャンセル（対象方向未選択） | Swap canceled (no direction selected) |
| spec.stats | ({min}〜{max}m / 威力{dmg} / 衝撃{imp}) | ({min}-{max} m / power {dmg} / impact {imp}) |
| spec.note | 左右別々に射程・ロック・リロードを独立演算します。 | Range, lock and reload are calculated independently for each arm. |

## 通話（通話テキストHUD）

| キー | ja | en |
|---|---|---|
| callname.hq | 司令部 | HQ |
| callname.guerrilla | ゲリラ兵 | Guerrilla |
| callname.idol | シオン | Shion |
| comms.cat_enemy | ENEMY | ENEMY |
| comms.cat_friend | FRIEND | FRIEND |
| comms.cat_idol | I.D.O.L. | I.D.O.L. |
| dir.front | 正面 | Front |
| dir.front_right | 右前方 | Front right |
| dir.right | 右 | Right |
| dir.back_right | 右後方 | Rear right |
| dir.back | 背後 | Rear |
| dir.back_left | 左後方 | Rear left |
| dir.left | 左 | Left |
| dir.front_left | 左前方 | Front left |
| wcat.bl | ブレード | Blade |
| wcat.ar | アサルトライフル | Assault rifle |
| wcat.gr | グレネードランチャー | Grenade launcher |
| wcat.sg | ショットガン | Shotgun |
| wcat.atr | 対戦車ライフル | Anti-tank rifle |
| wcat.pb | パイルバンカー | Pile bunker |
| call.idol_start_1 | 接続を、確認。\n戦闘支援を、開始します。 | Link confirmed.\nStarting combat support. |
| call.idol_start_2 | 全系統、正常。\n判断は、お任せします。 | All systems normal.\nThe decisions are yours. |
| call.idol_start_3 | 機体との同期、完了。\n索敵を、開始します。 | Sync with the mech complete.\nStarting the search. |
| call.idol_kill_1 | 撃破を、確認。 | Target down, confirmed. |
| call.idol_kill_2 | 目標、沈黙しました。 | The target has gone silent. |
| call.idol_kill_3 | 敵機の反応、消失。 | Enemy signal lost. |
| call.idol_down_1 | 機体、機能停止。\n脱出を、確認しま―― | Mech has shut down.\nEjection confir-- |
| call.idol_down_2 | 損傷、限界を超えました。\n射出―― | Damage beyond the limit.\nEjec-- |
| call.idol_down_3 | 機体を、維持できません。\n記録は、ここま―― | The mech cannot hold.\nThe record ends he-- |
| call.idol_spot_1 | 敵、{n}機。索敵範囲に入りました。\n最も近い敵は、{dir}、{dist}m。 | {n} hostile(s) in search range.\nNearest: {dir}, {dist} m. |
| call.idol_spot_2 | 敵性反応、{n}。\n{dir}、距離{dist}m。 | Hostile signals: {n}.\n{dir}, {dist} m. |
| call.idol_spot_3 | 索敵に、反応。敵、{n}機。\n近い敵は、{dir}、{dist}mです。 | Contact. {n} hostile(s).\nClosest: {dir}, {dist} m. |
| call.idol_ally_1 | 味方機の反応、消失。 | Friendly signal lost. |
| call.idol_ally_2 | 味方機、1機を失いました。 | We have lost a friendly. |
| call.idol_ally_3 | 味方機の撃破を、確認。\n周囲を、警戒してください。 | Friendly down, confirmed.\nPlease watch your surroundings. |
| call.idol_boost_low_1 | ブースト、残り{pct}%。 | Boost at {pct}%. |
| call.idol_boost_low_2 | ブースト残量、低下。\n残り{pct}%です。 | Boost is running low.\n{pct}% left. |
| call.idol_boost_low_3 | 残量{pct}%。\nブーストが、切れかけています。 | {pct}% left.\nBoost is about to run out. |
| call.idol_boost_out_1 | ブースト、枯渇。\n回復まで、推力が落ちます。 | Boost depleted.\nThrust is down until it recovers. |
| call.idol_boost_out_2 | ブーストゲージ、ゼロ。\n回復を、待ってください。 | Boost gauge at zero.\nPlease wait for recovery. |
| call.idol_boost_out_3 | 推進系、過熱。\n推力が、低下しています。 | Thrusters overheated.\nThrust is reduced. |
| call.idol_equip_1 | {arm}、{weapon}。\n{cat}。最大射程{range}m。 | {arm}: {weapon}.\n{cat}. Max range {range} m. |
| call.idol_equip_2 | {arm}に、{weapon}を装備。\n{cat}、最大射程は{range}m。 | {weapon} on the {arm}.\n{cat}, max range {range} m. |
| call.idol_hit_1 | {dir}から、被弾。\n敵との距離、{dist}m。 | Hit from: {dir}.\nEnemy at {dist} m. |
| call.idol_hit_2 | 被弾、{dir}。距離{dist}m。\nシールドで、受けました。 | Hit: {dir}, {dist} m.\nThe shield took it. |
| call.idol_hit_3 | 攻撃を、受けています。\n{dir}、{dist}mです。 | We are under fire.\n{dir}, {dist} m. |
| call.idol_shield_low_1 | シールド、残り{pct}%。\n限界が、近いです。 | Shield at {pct}%.\nIt is near its limit. |
| call.idol_shield_low_2 | シールド、低下。\n残り{pct}%です。 | Shield is dropping.\n{pct}% left. |
| call.idol_shield_low_3 | 残り{pct}%。\nシールドが、長く持ちません。 | {pct}% left.\nThe shield will not last long. |
| call.idol_shield_out_1 | シールド、消失。\n安全な場所へ、退避してください。 | Shield down.\nPlease withdraw to safety. |
| call.idol_shield_out_2 | シールドが、切れました。\n遮蔽物の陰へ、退避してください。 | The shield is gone.\nPlease fall back behind cover. |
| call.idol_shield_out_3 | シールド、ゼロ。\n射線から、離れてください。 | Shield at zero.\nPlease leave the line of fire. |
| call.idol_regen_1 | シールド、再充填を開始。 | Shield recharge started. |
| call.idol_regen_2 | シールドの回復が、始まりました。 | The shield is recovering. |
| call.idol_regen_3 | シールド、回復中。\n被弾を、避けてください。 | Shield recharging.\nPlease avoid being hit. |
| call.idol_armor_1 | {dir}から、アーマーに被弾。\nダメージ、{mul}倍です。 | Armor hit from: {dir}.\nDamage x{mul}. |
| call.idol_armor_2 | アーマー、損傷。{dir}から。\n倍率{mul}、残り{pct}%。 | Armor damaged. From: {dir}.\nx{mul}, {pct}% left. |
| call.idol_armor_3 | 直撃、{dir}。{mul}倍。\nアーマー、残り{pct}%です。 | Direct hit: {dir}. x{mul}.\nArmor at {pct}%. |
| call.idol_back_1 | 背後です！　ダメージ、{mul}倍！\nすぐに、振り向いてください！ | Behind you! Damage x{mul}!\nTurn around, now! |
| call.idol_back_2 | 後ろを、取られています！\n{mul}倍です！　離れてください！ | They are on your back!\nx{mul}! Get away! |
| call.idol_back_3 | 背後から、直撃！　{mul}倍！\nこのままでは、持ちません！ | Direct hit from behind! x{mul}!\nWe cannot take much more! |
| call.debug_ruby_human | 《A.C.T.O.R.》は、\n《積層型観測知性》の声を聞け。 | All A.C.T.O.R.s,\nlisten to your I.D.O.L. |
| call.debug_ruby_idol | 《C.A.R.N.E.T.》に、敵影なし。\n[撃墜:げきつい]数、更新しました。 | C.A.R.N.E.T. shows no enemies.\nKill count updated. |
| call.debug_ruby_name | 《I.D.O.L.》とは、\n《Intelligence Device Observation Layer》 | I.D.O.L. stands for\nIntelligence Device Observation Layer. |
| call.debug_ruby_nick | カルネで噂だぞ。\nお前、アイドルのファンか？ | Word on C.A.R.N.E.T. is,\nyou're a fan of your I.D.O.L. |
| call.hq_start_test | こちら司令部。\nテスト演習を開始する。 | HQ here.\nStarting the test drill. |
| call.hq_start_120 | 制限時間は120秒。\n一機でも多く撃墜しろ。 | Time limit: 120 seconds.\nTake down as many as you can. |
| call.tune_hello | はじめまして。\nあなたの動かし方を、教えてください。 | Nice to meet you.\nShow me how you move. |
| call.tune_look | 周りを、見てください。 | Please look around. |
| call.tune_look_up | 上を、向いてください。 | Please look up. |
| call.tune_look_down | 下を、向いてください。 | Please look down. |
| call.tune_near | 前へ、寄ってください。 | Please move forward. |
| call.tune_right | 右へ、避けてください。 | Please dodge right. |
| call.tune_left | 左へ、避けてください。 | Please dodge left. |
| call.tune_up | 上へ、跳んでください。 | Please jump up. |
| call.tune_down | 後ろへ、下がってください。 | Please fall back. |
| call.tune_hint_look | 画面の上で、\n指をゆっくり滑らせてください。 | Slide your finger\nslowly on the screen. |
| call.tune_hint_pitch | 画面の上で、指を縦に\nゆっくり滑らせてください。 | Slide your finger slowly,\nup or down the screen. |
| call.tune_hint_near | 画面を、軽く叩いてください。 | Tap the screen lightly. |
| call.tune_hint_flick | 行きたいほうへ、\n指で払ってください。 | Flick your finger\nthe way you want to go. |
| call.tune_mix | 覚えました。\n続けて、いくつか試します。 | Learned.\nLet us try a few more. |
| call.lesson_look | あの標的を、見てください。 | Please look at that target. |
| call.lesson_wait | 照準を、合わせています。\n重なれば、機体が撃ちます。 | Aligning the sights.\nWhen they meet, the mech fires. |
| call.lesson_far | ここからは、届きません。\n寄ってください。 | It is out of reach.\nPlease move closer. |
| call.lesson_near | 届きます。\nそのまま、待ってください。 | In range.\nPlease hold there. |
| call.lesson_wall | 壁に、遮られています。\n横へ、避けてください。 | The wall is in the way.\nPlease dodge to the side. |
| call.lesson_clear | 射線が、通りました。 | The line of fire is clear. |
| call.lesson_evade | 撃ってきます。\n横へ、避けてください。 | It is firing at you.\nPlease dodge to the side. |
| call.lesson_hit | 当たると、照準が戻されます。\n動き続けてください。 | Each hit pushes the sights back.\nPlease keep moving. |
| call.lesson_done | 撃破を、確認しました。 | Target down, confirmed. |
| call.lesson_end | 撃つのは、機体です。\n撃てる場所へは、あなたが。 | The mech does the firing.\nYou take it to where it can. |
| call.guerrilla_kill_1 | あいつ、化け物か……。\n一瞬で落とされた！ | Is he even human...?\nDown in a heartbeat! |
| call.guerrilla_kill_2 | なんでお前だけ、\nそんなに強いんだ……！ | Why is it only you\nwho gets to be that strong...! |
| call.guerrilla_kill_3 | くそっ、あの機体……\n俺にもあれがあれば！ | Damn that machine...\nIf only I had one like it! |
| call.guerrilla_kill_4 | 来るな、こっちに来るな！\nもう嫌だ、逃げたい！ | Stay back, stay away!\nI cannot take this, I want out! |
| call.guerrilla_kill_5 | 仲間がまた消えた……。\n次は俺の番か……？ | Another one of us gone...\nAm I next...? |
| call.guerrilla_kill_6 | 選ばれた者の力か……。\n悔しいが、勝てない。 | The power of the chosen...\nI hate it, but I cannot win. |
| call.guerrilla_kill_7 | 撃つな、頼む……！\nあれは人間じゃない！ | Do not fire, please...!\nThat thing is not human! |
| call.guerrilla_kill_8 | あいつだけ別格だ。\n妬ましいほどにな……。 | He is in a class of his own.\nI almost envy him... |

## アクション通知

| キー | ja | en |
|---|---|---|
| fb.overheat | OVERHEAT! 100%回復までブースト推力30%低下 | OVERHEAT! Boost thrust -30% until fully recovered |
| fb.boost_recovered | BOOST SYSTEM RECOVERED | BOOST SYSTEM RECOVERED |
| fb.retro_brake | RETRO BRAKE 逆噴射で水平慣性を減衰 | RETRO BRAKE: reverse thrust damps horizontal inertia |
| fb.stable_mode | STABLE BURST MODE 安定射撃モード：照準時間半減・集弾向上 | STABLE BURST MODE: anchored, aim time halved, tighter grouping |
| fb.stable_release | アンカー解除 | ANCHOR RELEASED |
| fb.stable_torn | アンカー破断 爆風で吹き飛ばされた | ANCHOR TORN: blown away by the blast |
| fb.melee_guard | GUARD 近接攻撃を弾き返した！ | GUARD: melee attack repelled! |
| fb.melee_repelled | 盾に弾き返された！ | Repelled by the shield! |
| fb.shield_down | SHIELD DOWN シールド消失 | SHIELD DOWN |
| fb.stable_arc | 上半身の旋回範囲外：ロックオン解除 | Lock released: beyond torso turn limit |
| fb.vault | VAULT 乗り越えて前進 | VAULT: over the cover |
| fb.vault_side | VAULT 乗り越えてスライド | VAULT: slide over the cover |
| fb.vault_back | VAULT 乗り越えて反対側でカバー | VAULT: cover on the other side |
| fb.cover_in | COVER 遮蔽物越しに射撃可能 | COVER: you can fire over the cover |
| fb.corner_in | CORNER 角から腕を出して射撃可能 | CORNER: you can fire around the corner |
| fb.reboost | RE-BOOST 連続加速！ | RE-BOOST: chained acceleration! |
| fb.frontboost | FRONT BOOST 前進加速 | FRONT BOOST: forward acceleration |
| fb.cutback_right | CUTBACK RIGHT 右切り返しスライド | CUTBACK RIGHT: right reversal slide |
| fb.cutback_left | CUTBACK LEFT 左切り返しスライド | CUTBACK LEFT: left reversal slide |
| fb.slide_right | RIGHT SLIDE 右高速スライド | RIGHT SLIDE: fast right slide |
| fb.slide_left | LEFT SLIDE 左高速スライド | LEFT SLIDE: fast left slide |
| fb.hardbrake | HARD BRAKE 急制動！ | HARD BRAKE! |
| fb.chainback | CHAIN BACK BOOST!! | CHAIN BACK BOOST!! |
| fb.backboost | BACK BOOST 後退回避 | BACK BOOST: backward dodge |
| fb.boost_jump | BOOST JUMP! | BOOST JUMP! |
| fb.pile_hit | {arm}パイルバンカー直撃！ ({target}) | {arm} pile bunker hit! ({target}) |
| fb.melee_miss | 近接攻撃：避けられた | Melee attack dodged |
| fb.melee_dodged | 近接攻撃を回避！ | Dodged a melee attack! |
| fb.melee_hit | {arm}ブレード斬撃ヒット！ ({target}) | {arm} blade slash hit! ({target}) |
| fb.atheavy_recoil | ATHEAVY RECOIL 重反動ノックバック！ | ATHEAVY RECOIL: heavy knockback! |
| fb.enemy_down | 撃破！視線保持のままロック解除 | Target destroyed! Lock released, view kept |
| fb.armor_critical | ARMOR CRITICAL - 緊急再展開中... | ARMOR CRITICAL - emergency redeploy... |
| fb.redeploy_done | 再展開完了・戦闘再開 | Redeploy complete - combat resumed |
| fb.enemy_grenade | ⚠ 敵の榴弾発射！着弾範囲 半径{r}m に警戒 | ⚠ Enemy grenade! Beware blast radius {r} m |
| fb.grenade_throw | GRENADE 投擲！着弾範囲 半径{r}m | GRENADE thrown! Blast radius {r} m |

## HUDエディタ（開発者向け）

| キー | ja | en |
|---|---|---|
| hudedit.open_btn | 📐 HUDエディタ | 📐 HUD editor |
| hudedit.title | HUDエディタ | HUD editor |
| hudedit.portrait | 縦画面 | Portrait |
| hudedit.landscape | 横画面 | Landscape |
| hudedit.hand_right | ✋ 右手 | ✋ Right |
| hudedit.hand_left | ✋ 左手 | ✋ Left |
| hudedit.preview | 👁 見る | 👁 View |
| hudedit.size | 大きさ | Size |
| hudedit.alpha | 濃さ | Opacity |
| hudedit.layer | 重ね順 | Layer |
| hudedit.layer_bottom | 最背面 | Bottom |
| hudedit.layer_down | 後ろへ | Down |
| hudedit.layer_up | 前へ | Up |
| hudedit.layer_top | 最前面 | Top |
| hudedit.swap_hand | 左右 | Hand |
| hudedit.swap_on | 利き手で入れ替える | Switches with hand |
| hudedit.swap_fix_right | 入れ替えない（右手の位置） | Fixed (right-hand side) |
| hudedit.swap_fix_left | 入れ替えない（左手の位置） | Fixed (left-hand side) |
| hudedit.swap_none | もともと入れ替わらない部品 | Never switches |
| hudedit.pan_reset | 画面の位置を戻す | Reset view |
| hudedit.pan_hint | 2本指で長押し → そのまま動かすと、画面ごと移動 | Hold two fingers, then drag to move the whole view |
| hudedit.reset | この部品を元に | Reset part |
| hudedit.reset_all | 全部を元に | Reset all |
| hudedit.copy | 📋 値をコピー | 📋 Copy values |
| hudedit.copied | コピーしました | Copied |
| hudedit.no_change | まだ何も変えていません | Nothing changed yet |
| hudedit.changes | 変更点 | Changes |
| hudedit.sample_name | 通話の相手 | Speaker |
| hudedit.sample_text | 通話の文字はここに出ます\n2行まで表示します | Radio messages appear here\nup to two lines |
| hudedit.p_oor | 射程外の文字 | Out of range |
| hudedit.p_boost | ブースト | Boost |
| hudedit.p_locktag | ロック中の文字 | Lock text |
| hudedit.p_gauge | 自機ゲージ | Mech gauge |
| hudedit.p_shield_pct | シールドの% | Shield % |
| hudedit.p_armor_pct | アーマーの% | Armor % |
| hudedit.p_shield_label | 文字 SHIELD | Word SHIELD |
| hudedit.p_armor_label | 文字 ARMOR | Word ARMOR |
| hudedit.p_wname | 武器の名前 | Weapon names |
| hudedit.p_wname_l_upper | 左腕武器(上) | L arm (top) |
| hudedit.p_wname_l_lower | 左腕武器(下) | L arm (bottom) |
| hudedit.p_wname_l_shoulder | 左背武器 | L back |
| hudedit.p_wname_r_upper | 右腕武器(上) | R arm (top) |
| hudedit.p_wname_r_lower | 右腕武器(下) | R arm (bottom) |
| hudedit.p_wname_r_shoulder | 右背武器 | R back |
| hudedit.p_wall_l_upper | 全武器表示 左腕武器(上) | All weapons: L arm (top) |
| hudedit.p_wall_l_lower | 全武器表示 左腕武器(下) | All weapons: L arm (bottom) |
| hudedit.p_wall_l_shoulder | 全武器表示 左背武器 | All weapons: L back |
| hudedit.p_wall_r_upper | 全武器表示 右腕武器(上) | All weapons: R arm (top) |
| hudedit.p_wall_r_lower | 全武器表示 右腕武器(下) | All weapons: R arm (bottom) |
| hudedit.p_wall_r_shoulder | 全武器表示 右背武器 | All weapons: R back |
| hudedit.p_foe_name | 敵の名前 | Enemy name |
| hudedit.p_foe_wname | 敵の武器の名前 | Enemy weapon names |
| hudedit.p_foe_gauge | 敵のゲージ | Enemy gauge |
| hudedit.p_cover | カバー射撃の文字 | Cover shot text |
| hudedit.p_vault | 乗り越えの矢印 | Vault arrows |
| hudedit.p_mcue | 近接の合図 | Melee cue |
| hudedit.w_active | 使用中 | In use |
| hudedit.w_all | 全部 | All |
| hudedit.p_compass | コンパス | Compass |
| hudedit.p_toast | 行動の通知 | Action notice |
| hudedit.p_comms | 通話 | Radio |
| hudedit.p_timer | 残り時間 | Timer |
| hudedit.p_swap | SWAP | SWAP |
| hudedit.p_badge | 名前とエンブレム | Name & emblem |
| hudedit.p_buttons | 右上のボタン | Top buttons |
| hudedit.p_engage | 再出撃の表示 | Respawn count |
| hudedit.p_killer | 撃破者の表示 | Killer info |
