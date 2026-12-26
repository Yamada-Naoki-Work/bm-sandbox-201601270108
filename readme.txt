Ver.1.02.00534.20261227_05-39-38
- Replay / live spectating with 3 or more players: the score banner no longer overlaps long names with the clock (names are shortened and the sides widen a little), and everyone not shown in the banner is listed below it with rank, name and points. In AI free-for-alls the first AI is also numbered (Nameless Actor 1).

Ver.1.02.00533.20261227_03-05-26
- New main theme "De Profundis" (women's choir and orchestra, 146 BPM), replacing the previous battle music on every map.
- The theme also plays on the title screen and continues into the main menu. Starting a battle restarts it from the choir entrance.
  - Browsers do not allow sound before the first touch: tap during the notice or studio logo to hear it from the title.
- The BGM: ON/OFF button covers both.

Ver.1.02.00532.20261227_02-42-04
- If an image fails to load, it is now retried instead of opening the error log. The log also names the file that failed.

Ver.1.02.00531.20261227_01-21-37
- Versus AI: choose the number of AIs (1-5, up to 6 mechs with you) before the battle. With 2 or more AIs it is a free-for-all with the same rules as 3+ device versus: AIs also target each other (whoever shot them recently, otherwise the nearest), AI bullets, grenades and ATR blasts hit other AIs, points go to whoever landed the last hit (self-destructs score nothing), and the top bar / result screen show ranks. Extra AIs get their own number, color and emblem. Replays reproduce these matches. With 1 AI the match is the classic one-on-one.

Ver.1.02.00530.20261227_00-01-01
- Fixed: on iPhone, main menu buttons could need two taps while the background match was playing. The background is now cleaned up after the tap is accepted, not at the moment the finger touches the screen.

Ver.1.02.00529.20261226_23-50-58
- Replay and LIVE: the remaining time and scores are now always shown at the same place in every camera view, even if the timer was moved, dimmed or put behind other parts in the HUD editor.
- Replay and LIVE: name plates in the Dramatic view also show that player's points.
- LIVE with 3 or more fighters: names and points from 3rd place on are listed under the score bar.

Ver.1.02.00528.20261226_23-45-11
- Replay transition: the black screen now cross-fades into the battle instead of opening with bands.
- The same transition, with "-LIVE-", now plays when a host starts spectating a match.

Ver.1.02.00527.20261226_23-11-45
- VS Player with 3 or more devices: the network log can now be recorded too. Turn on "Record network log" on the host's ready screen as before.
- The host collects the logs of all players in one text, aligned to the host's clock. The other devices can copy their own events only.
- State traffic and normal frames are summarized once per second so the text stays short enough to paste.

Ver.1.02.00526.20261226_23-01-51
- VS Player (local): when the network log is being recorded, the result screen now has a "Copy network log" button on both devices.
- Recording stops when the match is decided, so the last 30 seconds of the match stay available on the result screen, even after waiting or if the opponent leaves.

Ver.1.02.00525.20261226_19-14-24
- Versus (local): host spectating. With 2 or more players joined, the host can turn on "Spectate (don't play)" on the ready screen. The host then does not take part, and their screen shows the battle live the same way as a replay: LIVE tag, Dramatic view (or free view), weapons-only info, controls minimized. The top bar shows the 1st and 2nd places, the result screen says "Spectated" with everyone's rank, and "End spectating" ends the battle for everyone. Remote human players are no longer labelled "AI" in the replay/live focus line.

Ver.1.02.00524.20261226_18-54-14
- Versus (local): battles with 3 to 7 devices (free-for-all). In these battles each device moves its own Messiah, and hits are decided by the device that fired and sent to the player who was hit (the host relays everything between players). The host decides time, scores and the winner; the top bar shows your rank and the current leader, and the result screen lists everyone's rank. If a player leaves, their machine disappears and the others keep playing. 2-device battles are unchanged.

Ver.1.02.00523.20261226_18-34-41
- Versus (local): up to 7 devices can now connect (host + 6). After the first player joins, the host gets "+ Invite one more", which shows the invite QR for the next seat. The ready screen lists everyone with emblem hide / remove buttons, and one player leaving no longer disconnects the others. Battles with 3 or more devices are not playable yet (the start button explains this); 2 devices play exactly as before.

Ver.1.02.00522.20261226_18-23-41
- Replay (and the upcoming live spectating) now starts in the Dramatic view, shows equipped weapons only, and keeps the controls minimized by default. The weapon display choice is stored under a new key, so every device starts from "weapons only".

Ver.1.02.00521.20261226_18-21-15
- VS Player (local) matches are now saved to the Replay viewer on both devices. Each device keeps the match as it was seen there, with the opponent's name, emblem and color.
- VS replays can be played from the main menu after leaving the match. Everything received during the match is stored with its timing and played back without a connection.
- Banning a player also removes replays of matches with them.
- Replay data moved to larger storage. Replays saved earlier can still be opened.
- Fixed: in VS Player, the joining device could freeze when the opponent took cover.

Ver.1.02.00520.20261226_18-15-54
- Title and main menu: the background grid is much wider now (20px instead of 4px, same hairline), and both screens share it.

Ver.1.02.00519.20261226_18-12-27
- Synchronize (finger tuning, js/game/16e-finger-tune.js): choosing Test mode now asks first whether to run it. Synchronize, skip to the battle setup, or cancel. Finishing or quitting it leads to the Test mode setup.
- New step: look up, then look down. The view moves exactly as in battle, then a window asks whether the vertical direction is right. "Invert and try again" flips the setting (saved at once) and repeats the step. It also says so if you moved the opposite way first.
- The entry in Controls is now called Synchronize and has the same new step.
- Smoke 163 added.

Ver.1.02.00518.20261226_18-06-36
- Replays now show "REPLAY" in the top-left corner.
- Added a "LIVE" tag for a host who is spectating a network match. It stays hidden for now, because spectating is not in the game yet.

Ver.1.02.00517.20261226_18-03-25
- Rival AI now uses corner cover: it runs to a nearby corner, fires around it with arm-mounted guns for a few seconds, then dashes out.
- Tapping while in corner cover now slips you out past the corner and straight into a forward dash.
- A "TAP / Dash out" arrow guide appears when that dash is available, in the same style as the vault guide.

Ver.1.02.00516.20261226_17-58-35
- Title screen: a past battle now plays in the background, as on the main menu, dimmed and under a hairline grid. It carries on into the menu when you tap.
- Right after launch, the background uses the newest saved battle that matches the current area and weather. With none, it shows the city picture.

Ver.1.02.00515.20261226_17-57-28
- Melee attacks now step in close enough for the blade to visibly connect, from any distance.
- After a hit, your mech slides forward a little with its momentum. It no longer runs past an enemy dashing towards you.

Ver.1.02.00514.20261226_17-48-48
- The main menu now has a default background: an aerial view of the ruined city, shown when there is no replay to play.

Ver.1.02.00513.20261226_17-42-55
- The studio name at the bottom of the title screen is now a copyright line: (c) 2027 STUDIO APOPTOSIS. All Rights Reserved.

Ver.1.02.00512.20261226_17-38-19
- New "Replay viewer" on the main menu. VS AI, 120s and Test matches are now saved on the device automatically (up to 20) and can be played back later, even after closing the app.
- Tap "Keep" to protect a match from automatic removal (up to 10). Delete needs a second tap.
- Matches cannot be played after weapon or mech stats change. Matches from an older version can be played, and a notice appears if the playback no longer matches the recording.
- Replaces "Replay last match" on the main menu. The replay button on the result screen is unchanged.
- Replay transition: thinner lines, matching the new reticle.

Ver.1.02.00511.20261226_17-36-21
- Battle area and weather are now chosen after picking a mode: at the top of the setup window for Test Mode and VS AI, and on the host's ready screen for VS (local).

Ver.1.02.00510.20261226_17-33-59
- Added a STUDIO APOPTOSIS screen before the title. Tap to skip it. The studio name is also shown at the bottom of the title screen.

Ver.1.02.00509.20261226_17-27-33
- Added corner cover: touch a tall obstacle within 3.5 m of its corner while facing past it to tuck in behind the edge. Arm-mounted guns can be fired from around the corner; the camera shifts to the open side. Melee and back-mounted weapons cannot. Tap or flick to leave.

Ver.1.02.00508.20261226_17-25-46
- Replays no longer show subtitles or play voices from anyone, including command and enemies.

Ver.1.02.00507.20261226_17-21-45
- Replay, Dramatic view: the mech being followed now has the same name tag and emblem as its opponent, and close-ups are pulled back so the whole mech fits.
- The replay transition logo no longer has the Japanese line.

Ver.1.02.00506.20261226_17-18-53
- Main menu: removed the 120-Second Mode button. Test Mode is now a smaller button below VS AI and VS (local).

Ver.1.02.00505.20261226_17-13-52
- Reticle is easier to see without thicker lines: brighter line cores, a tight glow in each state color, a dark halo behind, higher opacity, and slightly longer ticks and brackets.

Ver.1.02.00504.20261226_17-02-02
- The main menu now shows dramatic shots from your last battle in the background, very dark. It starts a few seconds after you return to the menu.
- Touch the screen and the shot freezes while you use the menu; it starts moving again after a while.

Ver.1.02.00503.20261226_17-00-24
- New reticle: the corner brackets and tick ring from the launch animation now stay on screen as the reticle, drawn with much thinner lines.
- Brackets show the lock (they close in while capturing, then frame the target in red). Ticks light up as a lock is captured, then show each weapon's aim on its own side.
- Out of range is still orange and moves outward; yellow still means you can tap to strike.

Ver.1.02.00502.20261226_16-52-27
- Replay: pilot emblem and Messiah name are shown next to the pilot name (lower left and above each Messiah in the Dramatic view).
- Replay: the I.D.O.L. partner no longer speaks, and her subtitles are hidden.
- Replay: a new transition plays at the start, on restart and on every repeat. Orange logo bands wipe the screen, the title logo is framed by the reticle boot-up parts, then the bands open on the first scene.

Ver.1.02.00501.20261226_16-38-55
- The normal (all-around) shield now uses the same honeycomb pattern as the front shield: hits, recharge and the shield-break pulse. The cells wrap around the sphere and are also visible in front of the Messiah.
- Visual only: size, timing, colors and damage are unchanged.

Ver.1.02.00500.20261226_16-31-57
- The dash that comes with a melee attack no longer uses the boost gauge.

Ver.1.02.00499.20261226_16-28-15
- Replay "Dramatic" view: wide shots now show every mounted weapon of the focused Messiah and its lock-on target, plus the range circles of the weapons in use. Weapons not in use are dimmed.
- New button on the replay bar: Weapons + range / Weapons only / No info. The choice is remembered.
- The focused player's total battle time (versus matches, only while in control) and total kills (all battle modes) are shown. Counting starts with this version.
- Benchmark view "Dynamic" is now called "Dramatic".

Ver.1.02.00498.20261226_16-22-41
- 3D resolution now has four levels: LOW 40%, NORMAL 60% (default), HIGH 80% and ULTRA 100%.
- On HIGH and ULTRA, resolution still drops automatically when the game runs slowly, but never below NORMAL.

Ver.1.02.00497.20261226_16-16-25
- Brighter effects: explosions, muzzle flashes, blade trails and slashes, pile bunker, and shields (hit, recharge, break, front guard).
- Muzzle flashes and shields now have a soft halo. Heavy guns, shield hits and shield breaks light up the surroundings for a moment (only when a spare light is free, so explosions keep theirs).
- Blade slashes also glow above and below the blade path, so they no longer look like a thin line from behind.
- When the "Glow" screen effect is on, the extra brightness is reduced automatically to avoid washing out to white.
- Visual only: damage and timing are unchanged. The boost ignition effect is unchanged.

Ver.1.02.00496.20261226_16-10-12
- Benchmark (Main menu > Share / Other > Benchmark): the City map at night with 6 Messiahs. Your Messiah is flown by AI too (aims at the nearest enemy Messiah, locks on with line of sight, moves with the rival AI's decisions). Runs 6 s warm-up + 60 s, then shows average fps, lowest second, 1% low, frame time, average render scale, render size and the look settings. Fixed seed; no replay is kept; the previous area and options are restored afterwards.
  - Not a true free-for-all: the game has two sides, so the 5 AI rivals all target your Messiah (1 vs 5). Draw load and projectile / explosion volume are close to a free-for-all.
  - View option (saved on the device): "Player" (the normal chase view; the camera is not replaced) or "Dynamic" (the same automatic wide / close cuts as the replay "Dramatic" view; the camera is swapped just before drawing and restored right after; cut choices use a fixed random sequence so they are the same every run; kill look-ahead cuts are skipped because there is no recording).
  - createRivalUnit accepts { id, spawn } for extra rivals; the replay director also runs for the benchmark and skips kill look-ahead when there is no recording.

Ver.1.02.00495.20261226_16-02-59
- New options in Settings > General: 60 or 30 fps, and motion blur on or off.
- Motion blur streaks the background as the camera moves; your mech and nearby enemies stay sharp. It is off by default.

Ver.1.02.00494.20261226_15-59-15
- Death motions now use IK against the visible ground. A fallen body lies along the slope, the torso settles onto the ground, and each arm and leg follows the terrain on its own.
- Feet keep contact while a destroyed mech slides over uneven ground.
- Visual only. Time from destruction to explosion is unchanged (2 seconds).

Ver.1.02.00493.20261226_15-50-00
- Replay:
  - New view "Dramatic": automatic cuts that follow each Messiah in turn. High shots show the mech and its lock-on target together (with markers and names), mixed with tilted low-angle close-ups. Kills are anticipated: shooter first, then the victim until the explosion.
  - The replay now repeats by default (Repeat button to turn it off).
  - The controls can be minimized to a small button at the bottom right.

Ver.1.02.00492.20261226_15-45-12
- Trial: screen finishing pass (post effect) on all maps and viewers. The 3D picture is drawn to an off-screen image, bright areas are blurred at quarter size and added back (glow), and the corners are darkened slightly (vignette). The HUD is not affected. Cost: one more full-screen fill plus five quarter-size fills (6 more draw calls, no extra triangles); on WebGL2 the off-screen image keeps 4x anti-aliasing.
  - Settings drawer: test button "Glow: On / Off" (default On, not saved). New file js/game/02j-post-fx.js (wraps renderer.render for the game scene only).

Ver.1.02.00491.20261226_15-35-06
- Boost ignition is much bigger and brighter (new file js/game/14f-boost-fx.js). At the moment the thrust changes, every firing nozzle shoots a long white-hot jet with a star flash. A fireball and shock rings are left behind at the start point, sparks fly out, the blast lights up the surroundings, and dust on the ground is blown away along the exhaust.
- The size follows how much the velocity changed. The rival and the network opponent show the same effect.
- When the jet points at the camera (forward boost) it thins out within a few frames so that it does not hide the player's mech.
- Visual only: speed and boost consumption are unchanged.
- Fixed: the effect viewer kept the sway of the mech from the previous playback, so rewinding did not give exactly the same picture.

Ver.1.02.00490.20261226_15-31-21
- Fixed the cover entry animation sometimes playing twice when approaching a wall at an angle.

Ver.1.02.00489.20261226_15-29-14
- Startup notice: now drawn in the same style as the I.D.O.L.'s dialogue window (small heading, thin rule, yellow text and glow).

Ver.1.02.00488.20261226_15-27-55
- Startup notice: the heading now reads "CAUTION" and uses the same yellow as the I.D.O.L.'s lines.

Ver.1.02.00487.20261226_15-20-59
- Replay: watch the match you just played (Test Mode, 120-second mode, VS AI). Open it from the result screen or "Replay last match" in the main menu.
  - Play / pause, speed (0.25x to 4x), restart, and two views: as played, or free (drag to orbit, pinch to zoom).
  - Only the commands given to your mech are kept, not finger positions. The match is recomputed from them. Kept in memory only: it is gone when the app closes.
  - Not available for local VS, or for matches reset partway. No rewind yet.
- Lock-on is now judged with the gameplay camera, not with the shaken camera of the last drawn frame. Smoke 153 added.

Ver.1.02.00486.20261226_15-17-42
- City (test map): buildings rebuilt in the same heavy-destruction style as Tokyo. Layout unchanged (same 27 positions and footprints, same 18 waist-high covers, same terrain).
  - 15 of 27 buildings are collapsed two-step ruins (a low side broken down to a lower floor and a high side; about half also have their upper floors torn off, with column stumps, wall remnants, rebar and debris).
  - Collision now matches the ruined shape (two boxes per collapsed building, no rooftop boxes), so the old look-only notches with invisible walls are gone. Obstacles 99 -> 84.
  - City map triangles per frame: 54k-100k (limit 150k).

Ver.1.02.00485.20261226_15-16-54
- Map objects now have their own sounds (Tokyo, Kawasaki):
  - Cars and vans: the body crumples, then a dedicated blast with breaking glass, burning fuel and falling panels.
  - Street lamps: struck at the base, creak, then hit the road.
- Fixed: explosions were hard to hear. They faded with distance as fast as footsteps, and were skipped when many other sounds were playing. Now they carry much further and are not skipped in heavy fire (all explosions, heavy rifles and collapses).

Ver.1.02.00484.20261226_15-10-30
- Match rules for VS (local) and the new VS AI mode (js/game/15k-vs-match.js), one on one for now:
  - Length 2, 5 or 10 minutes (host's choice; default 5). Higher score wins when time runs out; a tie goes to overtime, where the next kill wins.
  - 100 points per kill. Kill streaks without dying add +10 / +15 / +20 / +25 (2nd / 3rd / 4th / 5th and later). Ending a streak adds 10 x its length. Falling to your own blast or a crash counts as the opponent's kill.
  - Score and clock at the top, a breakdown for each kill, and the streak next to a locked opponent's name from 3 up.
  - Result screen with the breakdown, loadout and length selection, and rematch without reconnecting. If the opponent leaves there, the result stays.
  - The coin amount is display only until the shop exists.
- VS AI: pick the length and both loadouts from the main menu.
- VS (local): both phones need this version. The Reset button no longer works during a match (it desynced the two phones).
- Smoke 151 and 152 added.

Ver.1.02.00483.20261226_15-07-18
- Fixed: harsh crackling in the sound effects (introduced in 00480). The sounds had been pushed far past their limit and then flattened, and one main gunshot recording was already clipped.
  - Every effect was rebuilt without flattening its peaks; clipped spots in recordings are redrawn; very low rumble that only rattles a phone speaker was removed.
  - Music, voice and effects now stay well below the limit even when everything plays at once. The audio buffer is slightly larger, to avoid drop-outs when drawing is heavy.
- New: shield recharge sounds. A relay clicks in, a hum rises in pitch as the shield fills, and glass rings when it is full. It stops if you are hit on the way.

Ver.1.02.00482.20261226_14-58-42
- Moving along cover, or drifting into it, now stops before your body slides past the end of the wall. If you enter cover partly exposed, you are pulled back behind it.
- Sliding again from the end of the wall still takes you out of cover.

Ver.1.02.00481.20261226_14-58-24
- Heavier destruction (Tokyo, Kawasaki):
  - Tokyo: about half of the buildings (111 of 226, was 14) are now collapsed. Each one picks its own collapse side, how much is gone and how many floors remain; many have their upper floors torn off (stumps of columns, broken wall remnants, rebar and debris on the exposed floor). Collision matches the two-step shape, so collapsed steps can be climbed. Half of the high-rises are broken too. Collapsed buildings now switch to a lighter mesh beyond 130 m.
  - Kawasaki: 4 of 8 storage tanks are burnt out (was 1), 3 of 5 distillation towers are snapped with the upper part bent over, one furnace stack is snapped, sheds and warehouses have torn walls and scorched roofs, and the east half of one warehouse has collapsed (collision is two low steps).
  - Tokyo map triangles per frame: 85k-126k (limit 150k).

Ver.1.02.00480.20261226_14-38-55
- Sound effects rebuilt from the ground up: real recordings, exaggerated like a movie.
  - New main sources: real gunshots recorded at 96 kHz, naval cannon hits, real thunder, car gears, workshop steel. Low-quality (22 kHz) game samples were removed.
  - Each big sound now has a sharp crack, a slowed-down giant body, a low punch, machinery, and a natural tail (echo, thunder, debris). Tails were cut very short before.
  - Stereo instead of mono. Loudness is ordered by how the ear hears it: footsteps < rifle < shotgun < cannon, explosions, pile bunker.
- Beeps replaced with recordings: hitting an enemy (different sounds for armor and shield), lock-on, low-armor and overheat warnings, buttons, siren, sparks, wind, joint motors, engine idle.

Ver.1.02.00479.20261226_14-26-38
- Photoreal direction, sky / light / screen tone:
  - Sky (City, Tokyo, Kawasaki): clouds are shaded (brighter where thin toward the light, darker where thick and on the far side) and the sky glows softly around the light direction, in all three weathers.
  - Light wrap (map surfaces): sky light is about 20% stronger on faces turned toward the light side of the sky and weaker on faces turned away; lower parts of walls get a little bounce from the ground (half strength at 4 m).
  - Screen tone: a film-like curve on all 3D materials (map, mechs, enemies, effects; not the HUD or the sky). Highlights above 0.75 roll off instead of clipping (1.0 -> about 0.93), shadows are slightly deeper, mid-tones unchanged. Lighting is still computed as before (not converted to linear space).
  - Settings drawer: test button "Film tone: On / Off" (default On, not saved).

Ver.1.02.00478.20261226_14-05-49
- Portrait HUD defaults updated from the HUD editor: own gauge, boost and weapon names are now always at 80% opacity, and the gauge, weapon names, SWAP, cover text, out-of-range text and action notice have moved.
- Long action notices stop at the screen edge instead of being cut off.

Ver.1.02.00477.20261226_14-01-44
- HUD editor: Weapon names > All now lets you drag each of the six weapon names on its own. These positions apply only while all weapons are shown (after launch and redeploy) and are separate from the usual two names.

Ver.1.02.00476.20261226_13-55-18
- Portrait HUD defaults updated from the HUD editor: timer (y -70), SWAP (y -18) and top-right buttons (y -33) sit higher.
- The top-right buttons never leave the top of the screen, even where the top margin is smaller.

Ver.1.02.00475.20261226_13-26-56
- Up/down swipes are reversed in the destroyed and kill cameras: swipe down to look from above, up to look from below. Normal aiming is unchanged.

Ver.1.02.00474.20261226_13-23-05
- The camera sits about 20% farther from its subject, both after you are destroyed and in the kill camera.

Ver.1.02.00473.20261226_13-13-57
- From the moment HP hits 0 the camera focuses on your own Messiah, and during the kill camera on the one that beat you. In both, swipe to orbit freely. The kill camera still opens on its usual shot. Smoke 147 added.

Ver.1.02.00472.20261226_13-01-55
- Photoreal direction, steps 2-4:
  - Shapes (Tokyo): cars and vans are lofted from cross-sections (sloped windscreen, cabin narrowing toward the roof, rounded nose and tail, pillars, door mirrors, 10-sided wheels) instead of extruded boxes. Shrubs are a dark core with about 26 leaf cards each instead of spheres.
  - Facades (Tokyo; City buildings share the window pattern): each street face may get windowless bays (left end, right end or every third), so buildings sharing a texture no longer look identical; the pattern is the same at every detail level. Nearby buildings (within 70 m) get wall-mounted AC units under about 1 in 6 windows with a pipe, and all non-far meshes get a rain pipe at one end of each street face.
  - Light (City, Tokyo, Kawasaki): more atmospheric haze (fog density 0.0024-0.0029 -> 0.0036-0.0038) and stronger baked corner / enclosure darkening (ground 0.7 -> 0.85, walls 0.45 -> 0.62).
  - Tokyo map triangles per frame: 74k-94k (limit 150k).

Ver.1.02.00471.20261226_12-52-49
- HUD editor: weapon names are now picked by slot (L arm top, L arm bottom, L back, and the same on the right), and each slot has its own position. Size, opacity and layer are still shared.

Ver.1.02.00470.20261226_12-44-33
- First step toward a more photoreal look (City, Tokyo, Kawasaki): organic variation in the map textures.
  - Cloud-like multi-scale mottling (tileable value noise) is multiplied into the facade atlas, road, sidewalk and soil textures, replacing the look of flat fills with rectangular stains. Road and soil also get it in the relief.
  - Grime blotches now follow the same cloud-like shapes instead of round blobs.
  - The 10% darkening of the colour fade was removed to offset the darker textures.

Ver.1.02.00469.20261226_12-22-50
- Tokyo: roadside trees removed (trunks, branches, leaves and their baked shadows). Shrubs and weeds stay.

Ver.1.02.00468.20261226_12-17-29
- Muted, faded colours on the maps (City, Tokyo, Kawasaki):
  - All map materials (walls, signs, shopfronts, roads, plants, cars, lamps) are desaturated to 42% and pulled toward a dusty grey, 10% darker. Glowing parts (lit windows, signs at night), window interiors and reflections are desaturated to 60%.
  - Computed in the shader without extra texture reads; applies at both Map detail levels. Units, effects and the sky are unchanged so targets stay easy to read.

Ver.1.02.00467.20261226_11-59-16
- More ground relief (this changes the walkable ground, not only the look):
  - City (VOXEL_CITY): added 25-70 m swells, craters are 2.2x deeper with 1.6x higher rims, height range -3.6 m to +6 m (was -1.2 to +3.6). Roads, the centre and the spawn area are still calmer, and the damping now fades over 9-14 m so no step exceeds the 1.25 m climb limit (largest step between cells 1.2 m).
  - Tokyo: 23 road heaves (asphalt pushed up 0.7-1.4 m, about 4 m across, with broken slabs) on the avenue, the two streets and the secondary roads. They use the rubble-mound system, so they are part of the height grid: units climb over them and they block low shots. Kept away from junctions, the sunken road, vehicles, containers, barriers, enemy start points and launch paths.

Ver.1.02.00466.20261226_11-43-17
- Tokyo: a little nature (visual only, no collision):
  - About half of the roadside trees keep leaves (4-5 low-poly clumps; one clump at distance; leaf shadows are baked). Overgrown shrubs in the avenue planting strips. Weed tufts along curbs, on the medians and around rubble piles (not drawn beyond 90 m).
- Grime on vehicles and signs:
  - Cars, vans, street lamps and utility poles get the world-space grime (streaks, blotches, mud on the lower body). Unit models are not affected.
  - Sign textures: rust and dirt drips from the top edge, dirt gathered at the bottom, faded patches, rusty corner fixings and an overall dull wash (colour only; night glow unchanged).
  - Tokyo map triangles per frame: 64k-84k (limit 150k).

Ver.1.02.00465.20261226_11-23-14
- Weathering (City, Tokyo, Kawasaki; Map detail: High):
  - World-space grime on all map materials: rain streaks running down walls, large blotches, splash dirt up to about 2.5 m above the ground, and stains on roofs, roads and barrier tops. It is placed by world position, so buildings sharing a facade texture weather differently and nothing repeats. Glass gets 30%.
  - Facade texture: drips under every window sill and soot above broken windows.
  - Test switch "Grime: On/Off" in the settings drawer (default On, not saved) to compare fps on a device. Cloud estimate: about +35% draw time per frame (two extra texture reads per map pixel).
  - Large-scale road mottling no longer shows enlarged patch outlines.

Ver.1.02.00464.20261226_10-03-39
- Ground, finer again (City, Tokyo, Kawasaki):
  - Repeating ground textures (road, sidewalk, soil) use the device's maximum anisotropic filtering (up to 16x, was 4x), so they stay sharp at shallow viewing angles.
  - A second, 7x enlarged sample of the same texture adds metre-scale mottling on roads, sidewalks and soil (no flat look at mid distance, less visible tiling).
  - Soil texture 256 -> 512 px and one tile per 6 m (was 9 m), with fine sand grains.

Ver.1.02.00463.20261226_09-43-56
- Step height: a mech can now walk up ground steps of 1.25 m or less, as intended. From ground lower than about 1.5 m the limit used to be up to 2.7 m above street level, so touching the wall of the sunken road in Tokyo (6 m deep) or the canal in Kawasaki (3.2 m deep) put you straight back on the street. Use the ramps, or jump, to get out.
- Rival (AI): when it is at the bottom of such a hole and its target is above, it now jumps out toward the target.

Ver.1.02.00462.20261226_09-42-01
- Ground looks finer (Tokyo; the finer road and sidewalk textures also apply to City and Kawasaki):
  - Road texture 512 px per 18 m -> 1024 px per 12 m (about 3.5 cm -> 1.2 cm per pixel) with finer aggregate, wheel-path stains and fewer repeating repair patches. Sidewalk texture 256 -> 512 px with 2 px joints and surface speckle.
  - Tokyo: concrete gutter strips along the curbs, drain grates every 20 m, and manhole covers about every 30 m in the lanes (flat geometry, no collision).
  - Tokyo map triangles per frame: 60k-81k (was 50k-64k; limit 150k).

Ver.1.02.00461.20261226_09-09-42
- No guard in mid-air: the front shield only opens on the ground. If the press is held through a landing, it opens the moment the feet touch down.

Ver.1.02.00460.20261226_02-27-48
- The front shield now starts opening the instant a long press is recognised in every situation, including in mid-air and right after a jump, and is fully open in 0.13 s instead of 0.3 s.

Ver.1.02.00459.20261226_02-22-53
- Tokyo map: windows of nearby buildings are now real geometry (trial).
  - Within 70 m, street-facing windows on floors 2-8 are recessed 0.16 m with reveals and a sill instead of a flat picture. Buildings now switch between three meshes (3D windows under 70 m, normal under 130 m, light beyond).
  - Map triangles per frame: 50k-64k (was 38k-59k; limit 150k). Collision unchanged.

Ver.1.02.00458.20261226_02-17-41
- Voice: if loading the voice file stalls (weak signal, returning from the background), the game now gives up after 20 seconds and loads it again. Before, a stalled load was never retried and the voice stayed silent until the page was reloaded.
- Voice button: also shows Loading / Failed. Turning it ON plays one short line so you can check that it works.

Ver.1.02.00457.20261226_02-11-58
- Locked-on enemy Messiahs now show the same shield and armor ring gauge as your own mech (percentages, hit flashing and low-armor warning included) instead of the two bars. Other enemies keep their bar.
- HUD editor: new part "Enemy gauge".

Ver.1.02.00456.20261226_02-05-22
- Test switches in the settings drawer (temporary, for measuring on a real device):
  - "Normal maps: On/Off" (default Off, saved on the device; needs Map detail: High). On: wall, road, sidewalk and soil materials read a normal map and compute sun and sky light per pixel instead of per vertex with relief baked into the texture. Works in City, Tokyo and Kawasaki; collision is unchanged.
  - "FPS readout: ON/OFF": shows fps, frame time (ms) and the current render scale at the top left. The render scale drops automatically when the frame is slow, so compare it together with fps.

Ver.1.02.00455.20261226_00-26-22
- Fewer draw calls for the box units (ground enemy mechs and drones):
  - Parts that share a material are merged into one skinned mesh per material (js/game/05b-rig-batch.js, batchRigMeshes). The original parts stay in the scene as bones, so existing code that moves, scales or hides them keeps working; they are no longer drawn themselves. The picture is pixel-identical.
  - Transparent rig materials (thruster flames, blade glow) are skipped while their opacity is 0 (skipClearMaterials).
  - Draw calls per frame: city 414 -> about 250, Tokyo 252 -> about 215 (enemies 196 -> 43 in the city view).

Ver.1.02.00454.20261225_23-36-55
- Unit shadows, lighter again:
  - The mech's joint boxes are merged into one skinned shadow mesh (1 draw call). Back weapons cast shadows only from their large parts (turret, barrel, support; mortar yoke, plate, tube), each as a box.
  - The shadow map is redrawn every 2nd frame (shadowUpdateEvery = 2 in js/game/05d-shadow-proxy.js); the other frames reuse it, so moving shadows can lag by one frame.
  - Shadow pass for the player mech: about 3.9k triangles / 38 draw calls -> about 420 triangles / 13 draw calls, drawn on half of the frames.

Ver.1.02.00453.20261225_20-56-53
- Default HUD layout in portrait, continued: the enemy's name now sits above the target instead of beside it, and the enemy's weapon names are a little lower.

Ver.1.02.00452.20261225_20-54-33
- New default HUD layout in portrait: weapon names (with the reload bars) sit lower, slightly larger and in front of everything else; the mech gauge is a little smaller; the melee cue is a little larger, fainter and behind the other parts. Layouts you saved yourself are kept.

Ver.1.02.00451.20261225_20-49-43
- Your own weapon names and reload bars now stay visible while the enemy's weapon names are shown after a lock-on.

Ver.1.02.00450.20261225_20-48-32
- Unit shadows: the player mech and its weapons now cast shadows through shadow-only boxes (one per large joint / weapon part) instead of the full meshes.
  - Shadow pass: about 55k-58k triangles -> about 4k per frame; shadow draw calls 16-18 -> about 38. The boxes are visible only while the shadow map is drawn; the real meshes still receive shadows.
  - Small parts (thrusters, neck, pilot, moving weapon parts) no longer cast their own shadow. New file js/game/05d-shadow-proxy.js.
- Map shadows are baked as a rule (user decision): Tokyo cars, vans and roadside trees no longer cast per-frame shadows; their shadows are baked from simple boxes (cars axis-aligned, trees trunk only). Street lamps cast no shadow. A wrecked car keeps its baked shadow.

Ver.1.02.00449.20261225_20-39-18
- Fixed: sonic boom rings could stay frozen on screen during the kill camera. The rings were only updated together with the player's own mech, which stops after its wreck explodes. They now update on every step.

Ver.1.02.00448.20261225_20-37-07
- Tokyo map: detail now drops with distance (visual only; collision unchanged). Kawasaki rubble piles use the same switch.
  - Buildings: beyond 130 m a lighter mesh without awnings, pilasters, parapets, rooftop units and sign frames (walls, roof, sign faces and penthouse stay).
  - Rubble piles: beyond 150 m only the pile surface (no fragments). Roadside trees: 40 m blocks, beyond 110 m trunk and thick branches only (only the near mesh casts shadows).
  - Utility poles / signals: 123 m blocks, beyond 170 m simple posts; wires are not drawn beyond 150 m. Sidewalks, lane lines and curbs are split into 246 m blocks so off-screen blocks are skipped.
  - Map triangles per frame: 47k-68k (was 83k-104k). Draw calls rise by roughly 30-50 in some views.

Ver.1.02.00447.20261225_20-32-56
- Removed the left and right reload arcs, their L / R letters and the READY / RELOADING tags around the reticle. Reload is now shown only by the bar under each weapon name. OUT OF RANGE stays.
- HUD editor: "Weapons" is replaced by "Out of range", which moves that warning.

Ver.1.02.00446.20261225_17-56-18
- City map (VOXEL_CITY): ground detail now drops with distance (visual only; collision unchanged).
  - The ground is split into 86.4 m blocks; each switches between a 1.2 m, 2.4 m and 4.8 m mesh by camera distance to the block centre (under 110 m / under 200 m / beyond). Flat areas and road/sidewalk edges are the same at every level.
  - Rubble pieces are split per block and not drawn beyond 170 m.
  - Map triangles per frame: 37k-59k (was 60k-113k). Draw calls about the same.

Ver.1.02.00445.20261225_17-49-46
- A reload bar now sits right under the name of each weapon in use. It fills in red while reloading and turns green when the weapon can fire, matching the arcs around the reticle.

Ver.1.02.00444.20261225_17-48-06
- When you lock on to an enemy Messiah, only the two weapons it is currently using are named. The full list still appears on the KILLED BY camera.

Ver.1.02.00443.20261225_16-34-08
- City map (VOXEL_CITY): buildings now look half-destroyed (visual only; collision boxes are unchanged, so the missing corners still block movement and shots).
  - About 85% of the buildings with 2+ floors lose a corner or one side of their upper 1-3 floors (bigger toward the top), never under the rooftop collision boxes.
  - Ragged wall remains, exposed room openings and floor slabs, bent rebar, a hanging slab, rubble on the exposed floors and at the foot (visual only). Signs/awnings only on undamaged faces.
  - Map triangles 60k-113k per frame (limit 150k). js/game/02h-city-look.js (cityLookBreak).

Ver.1.02.00442.20261225_16-32-32
- The front shield now has its own break effect: it shatters into hex shards with a shockwave straight ahead, instead of the all-round blue pulse.
- That burst deals no damage, only force: anyone close in front is hurled away (GUARD_BREAK_*). It replaces the separate throw on melee guards.

Ver.1.02.00441.20261225_16-23-32
- The front shield now opens the moment a long press is recognised, even while still sliding, instead of after the anchors are set.
- Melee guard: a slash or pile strike into the open front shield breaks the shield but does no armor damage, and hurls the attacker away (GUARD_REPEL_SPEED / GUARD_REPEL_LIFT). Smoke 140 added.

Ver.1.02.00440.20261225_15-10-56
- Vault guide: while you are in cover, arrows around your mech now show every direction you can vault right now, with the input to use. Cover ahead = TAP, cover behind you (camera side) = flick down, cover beside you = flick left or right toward it. Blocked directions are not shown.
- The arrows can be moved, resized and dimmed in the HUD editor.

Ver.1.02.00439.20261225_15-04-14
- Landing no longer shakes the camera. Dust, sparks and cracks on landing are unchanged.

Ver.1.02.00438.20261225_15-00-05
- A hairline now separates arm weapons from back-mounted weapons wherever all weapon names are listed: on sortie and redeploy, in the SWAP menu, and in the list shown when you lock on to an enemy Messiah.

Ver.1.02.00437.20261225_14-36-11
- Side vault: while in cover, flick left/right toward the cover beside you to leap over it and keep sliding. Flicks along the cover are still ordinary slides. Smoke 138 added.

Ver.1.02.00436.20261225_13-06-46
- Melee hit stop: when a blade or pile lands, only the attacking Messiah freezes for a moment (0.1 s, pile 0.14 s, 1.3x on a combo follow-up). The target, bullets, effects and camera keep moving.
- Same for the rival and in versus matches. A flick or retro thrust breaks out of it. New parameter MELEE_HIT_STOP (0 turns it off). Smoke 137 added.

Ver.1.02.00435.20261225_12-52-08
- Fixed: the previous build's index.html contained leftover merge markers, so scripts could load twice.

Ver.1.02.00434.20261225_12-50-11
- Lighter map rendering: buildings, roads and ground no longer compute lighting per pixel. Sun/sky light is computed per vertex, surface relief and metal tint are painted into the textures once, and window reflections and the rooms behind windows are read from pre-drawn images.
- Same camera, "Map detail: High": about 40-45% less draw time in our software renderer (not measured on phones yet). Glints on rough walls and wet-looking bumps are weaker than before.

Ver.1.02.00433.20261225_12-46-46
- The names of the two weapons in use no longer dodge the reticle or the mech gauge. They always stay at the same height next to your mech, for both hands and both orientations.

Ver.1.02.00432.20261225_12-45-45
- The rival now swaps weapons during a match, using the same EQUIP command as the player.
- It alternates between closing in (blade, pile bunker, shotgun) and keeping its distance (rifle, grenade, cannon), and drops a weapon that is out of range. It never swaps while firing or in a melee attack.
- It only uses the weapons it carries. It holds a longer distance while using a back weapon. Swap timing is in docs/mech-params.md (RIVAL_SWAP_MIN, RIVAL_SWAP_MAX).

Ver.1.02.00431.20261225_12-37-14
- Release notes of 00430 corrected; internal clean-up of the weapon name layout.

Ver.1.02.00430.20261225_12-34-57
- The names of the two weapons in use now sit close to the vertical centre of your mech: the one on the outer side of the screen slightly above the centre line, the inner one slightly below. They still avoid the reticle and the mech gauge.

Ver.1.02.00429.20261225_12-29-35
- New: when you are in cover and the cover is on the camera side (behind your view), a down flick vaults over it toward the camera and takes cover on the other side. Works for the rival and in versus matches too.
- If the other side is blocked, at a different height, or the cover is thicker than 4 m, the down flick stays a normal back boost. New parameter VAULT_BACK_SPEED. Smoke 135 added.

Ver.1.02.00428.20261225_12-29-23
- The HUD start-up animation now plays on every sortie and every redeploy, on all maps. It is no longer tied to the catapult launch, so matches that start on the ground show it too.

Ver.1.02.00427.20261225_11-52-52
- The HUD start-up animation now also plays on the opening catapult launch of a match, not only when you redeploy. Maps that start on the ground are unchanged.

Ver.1.02.00426.20261225_11-39-25
- New setting "3D resolution" (Settings > General): HIGH 100% / NORMAL 50% / LOW 25% of the device resolution per side. The default is now NORMAL. The HUD always stays at full resolution.
- The automatic resolution drop on slow frames only applies to HIGH; NORMAL and LOW stay at the chosen value. Smoke 134 added.

Ver.1.02.00425.20261225_11-35-37
- Wind pressure effect: removed the white streaks of air on the ground and on walls. The dust and the water spray stay.

Ver.1.02.00424.20261225_11-34-49
- Melee camera now keeps the enemy on screen. When a pass, a dodge or a flanking move would push the target out of view, the camera dollies back and sideways to frame both machines instead of losing it. The turn-speed cap against motion sickness stays as it was. The maximum pull-back is MELEE_CAM_DOLLY (16 m) in the parameter editor.

Ver.1.02.00422.20261225_11-29-52
- Death motions now hit and scrape the ground: every way of going down kicks up the same landing impact (dust, debris, sparks, pressure ring, cracks by ground material) where the body touches, and friction sparks / dust come from the parts being dragged.
- A Messiah that crumples on the spot now slows by ground friction (FATAL_KNEEL_DECEL). Smoke 133 added.

Ver.1.02.00421.20261225_11-25-19
- The aiming reticle, gauges, weapon names, enemy markers and the SWAP button now disappear the moment you are shot down.
- They come back during the catapult launch with a start-up animation: the reticle assembles, the arcs and the shield/armor gauges fill up, lines grow out to the weapon names, and "-ENGAGE-" closes it. This is visual only; HP and control timing are unchanged.

Ver.1.02.00420.20261225_11-21-31
- Destroyed Messiahs no longer float: a fallen body is fitted to the visible ground (slopes and rubble too), after links and arms are posed. Leftover step/landing lift now settles.
- Death motions no longer freeze: limp flailing while falling, rocking while sliding, and twitching until the explosion. Time to explosion is unchanged. Smoke 131 added.

Ver.1.02.00419.20261225_11-11-26
- 120s mode: choose your loadout before launching (two arm weapons and one back weapon per side). "Retry" starts again with the same loadout.
- Versus (local): both players can choose a loadout on the ready screen. It is sent to the other phone, so both see the right weapons, including which slot is in use.
- Your loadout is shared by test mode, 120s mode and versus. The pile bunker and the right-arm blade can now be used in every mode.
- Versus: the packet format changed. Both phones need this version.

Ver.1.02.00418.20261225_11-04-07
- HUD editor: hold two fingers and drag to move the whole view, so parts hidden behind the control panel can be reached. "Reset view" or closing the editor puts it back. HUD values are not changed.
- HUD editor: the layer order of every HUD part can be changed (Bottom, Down, Up, Top). Up and Down jump past the next part that overlaps.
- HUD editor: parts that switch sides with your hand (mech gauge and melee cue; also SWAP and the name plate in landscape) can be fixed to one side.

Ver.1.02.00417.20261225_11-03-37
- Leg IK now follows the visible ground: each foot finds its own height and the sole tilts with ramps, rubble, curbs and uneven terrain.
- If a foot would hang over an edge it cannot reach, it is pulled in under the hips to solid footing.
- Visual only. Collision, movement and hit detection are unchanged.

Ver.1.02.00416.20261225_10-59-40
- Weapon swap menu: shows only the weapons attached to the mech, up to six (upper arm, lower arm and shoulder on each side). Spare weapons that are not in a slot (left pile bunker, right blade) no longer appear outside test mode loadouts.

Ver.1.02.00415.20261225_10-58-03
- Calmer lock-on camera in melee: turn speed is capped (MELEE_CAM_TURN / MELEE_CAM_PITCH) while slashing and when the target is within 7 m, so passing or dodging no longer whips the view.
- Combo starts no longer snap the player view. Smoke 129 added; smoke 85 runs without drawing.

Ver.1.02.00414.20261225_10-49-36
- Weapon swap menu redesigned to match the in-game HUD. While you hold SWAP, the camera eases your mech to the center and every weapon you carry is listed around it, each tied to the weapon on the mech by a keyed line.
- The two weapon names already on screen slide into the menu and back again, so the HUD turns into the menu without a cut.
- The controls are the same: hold SWAP, slide toward a weapon, release. The weapon you are pointing at is ringed in blue; weapons in use are dimmed and marked "in use".
- The crosshair, shield / armor gauge and enemy name step aside while the menu is open. Aiming and the simulation are not affected.

Ver.1.02.00413.20261225_10-47-36
- Comms: I.D.O.L. lines are now yellow (#FDE047), the same color as the cue shown when a tap will trigger a melee attack.

Ver.1.02.00412.20261225_10-28-14
- City map (VOXEL_CITY): visuals rebuilt with the Tokyo stage system; collision is unchanged (same 1.2 m height grid, same 99 obstacle boxes incl. rooftop boxes and 18 waist-high covers).
  - Ground: smooth surface through the grid corners (asphalt roads, paved sidewalks, soil/rubble with scorched craters and grass blended by vertex colour) instead of stepped voxels. Lane dashes, crosswalks and stop lines follow the terrain.
  - Buildings: 27 mixed-use buildings with the Tokyo facade atlas (shopfronts, signs without text, window rooms, rooftop penthouse/equipment at the exact collision size). Covers: concrete barriers at the exact collision size.
  - Baked building shadows and corner darkening, 50 m realtime shadow range, weather reflections, street lamps (visual only) with night glow, ember glow in craters, distant city blocks outside the arena.
  - No breakable props were added (gameplay unchanged). Setting renamed: "Map detail: High/Low" (applies to City, Tokyo, Kawasaki).
  - Map triangles 60k-110k per frame (limit 150k). New file js/game/02h-city-look.js; createObstacle gained opts.bare (collision only).

Ver.1.02.00411.20261225_10-22-36
- HUD: removed the faint weapon name tags (BLADE, 3BURST and so on) on both sides of the crosshair. The weapon names drawn next to the mech already show the same thing. READY / reload tags are unchanged.

Ver.1.02.00410.20261225_10-21-25
- Tapping during a left/right slide (or while still drifting sideways) with a cover right in front now stops the mech on the spot and sticks it to the cover, for fine position adjustments. A tap in settled cover still vaults over.
- The yellow melee "TAP" cue is hidden while a tap would vault or stick to cover instead.

Ver.1.02.00409.20261225_10-08-34
- New melee cue near your thumb. Melee weapons never fire on their own, so a round yellow "TAP" sign now appears whenever a tap will start an attack, including combo follow-ups. Out of range it shows how many meters are left, and while reloading it shows "Not ready". For the first three attacks it also says that you can tap anywhere.
- The orange dashed lock-on circle is gone. Yellow now always means "tap to strike" (circle, aim marker and line), and orange always means "out of range".
- The cue can be moved, resized and dimmed in the HUD editor.

Ver.1.02.00408.20261225_10-06-21
- When a destroyed mech is being thrown, rolling or sliding and an obstacle stops it, it now slams into the wall and crumples there.
- Four new viewer motions: back into wall, front into wall, thrown into wall, rolling into wall.
- Time from destruction to explosion is unchanged (2 seconds). Wreck parts fly away from the wall.

Ver.1.02.00407.20261225_10-05-05
- Comms: I.D.O.L. lines are now a much more vivid orange (#FF7800), with slightly bolder letters and a soft orange glow. Phones with a wide-gamut (P3) display show it even more saturated.

Ver.1.02.00406.20261225_10-04-08
- Test mode: the loadout screen now follows the weapon slots. Each side takes up to two arm weapons (top and bottom of the forearm, duplicates allowed) and one back weapon, for you and for the rival.
- Tap a slot to choose what goes in it. The lit weapon is the one you start with. The SWAP menu and the mech show only the weapons you brought.
- The 1VS1 button was removed from the main menu. Use test mode with "Rival only" instead.

Ver.1.02.00405.20261225_10-02-06
- Melee: new impact sounds that play only when the attack connects (three takes each, built from real recordings).
  - Blade: a hard clash, the edge grinding through armor, then sparks, hot metal and debris.
  - Pile bunker: the stake punches through the armor, a blast inside the target, then torn plates and debris.
- The swing and firing sounds no longer contain the impact, so a miss now clearly sounds like a miss. The second hit of a combo is a little louder.

Ver.1.02.00404.20261225_09-53-45
- New landing effects (js/game/14e-move-fx.js). The strength follows the falling speed, and the contents follow the ground material:
  concrete and asphalt (dust, chunks, a few sparks, and cracks that stay for 6 seconds after a hard landing), metal (a burst of sparks), soil (a tall cloud of dirt) and water (a water column and ripples).
- New wind pressure effects. A mech moving at 15 m/s or faster close to the ground pushes dust and streaks of air out in a V behind it, or spray on water. Close to a wall, the air also streams along the wall and peels dust off it.
- A hard landing shakes the camera of the player's own mech. The rival and the network opponent show the same effects.
- The effect viewer has one landing entry per material (weak, then strong).
- Visual only: movement, collision and damage are unchanged.

Ver.1.02.00403.20261225_09-51-32
- Comms: the orange of I.D.O.L. lines is more vivid (#FF8E00, same hue as the title logo).

Ver.1.02.00402.20261225_09-49-46
- Comms: I.D.O.L. lines (name, rule and text) now use the same orange as the title logo (#EB8C14).

Ver.1.02.00401.20261225_09-43-10
- Voice: Shion now speaks a little lower (two semitones, with a slightly fuller tone). The lines and the speaking speed are unchanged.

Ver.1.02.00400.20261225_09-30-34
- Tapping while in cover now vaults over the cover: one hand plants on the top edge, the legs swing over, and the mech launches straight into a front boost on the far side. Works for the player, the rival and versus opponents.

Ver.1.02.00399.20261225_09-15-55
- Melee combos: when both arms hold a melee weapon, tap again during an attack to continue with the other arm. The follow-up starts right after the first swing passes and turns to where the target is at that moment. The left arm goes first when both are ready.
- New combo motions. Blade: a backhand half-spin into a low jump, then the unfolded blade is brought down from overhead. Pile Bunker: a deep wind-up and a twisting thrust. Hit area, timing and damage stay the same as each weapon's normal attack.
- The right arm can now equip the Plasma Blade (new slot in the SWAP menu). Its first swing mirrors the left arm's spinning slash.
- Melee attacks against a MESSIAH that is being blown away now aim at where it will be, so the follow-up connects.

Ver.1.02.00398.20261225_08-32-32
- Comms: a very short electronic tone now plays just before each line appears. The tone depends on the speaker: I.D.O.L. (three clear rising notes), ENEMY (a rough falling buzz), FRIEND (two short radio beeps).
- The text and the voice appear 0.15 s later, right after the tone. With SE off there is no tone and no delay.

Ver.1.02.00397.20261225_03-27-16
- All weapon models are now 70% of their previous size (one value: WEAPON_SIZE in 05i-weapon-models.js). Damage, range and reload are unchanged.
- Melee: the area hit by the plasma blade and the pile bunker is shorter to match (forward reach 3.9 -> 3.1 m, side reach 0.5 -> 0.35 m).
- Melee effects (crescent, slash, muzzle blast, shock rings, sparks) are scaled down by the same rate.

Ver.1.02.00396.20261225_03-24-48
- The game now starts with Hraesvelgr, the armored mech, instead of the bare inner frame. The solo opponent uses the same mech as you, so it changes too. You can still pick the inner frame in Settings > Battle.

Ver.1.02.00395.20261225_03-21-58
- New finishing-blow pattern for medium impact. The MESSIAH stays on its feet, skids away from the hit, then trips as if it caught a foot on a step, falls and explodes.
  - Hit from the front: it is driven backward with flailing arms and falls on its back.
  - Hit from the left or right: it staggers sideways, twists toward the attacker, then falls the same way.
  - Hit from behind: it skids forward with its body arched far back and falls face down.
- Destruction now has three levels by impact: collapse on the spot (weak), skid and fall (medium), blown away and rolling (strong). The time to the explosion is 2 seconds for all of them.

Ver.1.02.00394.20261225_03-17-39
- Cover: aiming takes 1.5x as long and shots spread 10% wider while in cover (multiplied with the stable fire bonuses when both are active).

Ver.1.02.00393.20261225_02-54-16
- Cover now gives two benefits only: firing over the cover, and firing at sub-targets. Halved aim time, tighter grouping, bracing and the shoulder zoom are gone.
- Stable fire mode: the upper body can turn only 45 degrees up/down/left/right from the front of the lower body. A target that moves outside is released and cannot be shot.
- Stable fire mode: the front shield is 30% larger.

Ver.1.02.00392.20261225_02-49-14
- Finishing blow: the hit that takes a unit's HP to 0 now has double impact.
- If that blow knocks a MESSIAH off its feet, it loses consciousness: it somersaults, crashes and keeps rolling limply, then explodes while still moving (about 24 m from where it was hit).
- When a destroyed MESSIAH explodes, its head, torso, arms and legs now fly apart, keeping the momentum of the roll.
- The time from destruction to explosion is always 2 seconds, whichever way it falls.

Ver.1.02.00391.20261225_02-47-04
- Heavier sound effects: stronger low punch with overtones that phone speakers can reproduce, and a slightly lower pitch overall.
- Echo in the open-air areas: gunfire, explosions, pile bunker, anchor and other loud sounds come back four times from the distance, each time quieter and duller (SOUND_SPACES.echo, SOUND_ECHO in js/10b-sound-engine.js). The indoor standard arena has no echo.

Ver.1.02.00390.20261225_02-34-16
- HUD editor: added the enemy name, enemy weapon names and SHOOT FROM COVER text as movable parts (shown as samples while selected). Weapon displays can now be checked one weapon at a time; the mech switches to that weapon while you look, and your loadout comes back when you close the editor.
- The size of the enemy weapon names is now set separately from your own weapon names.

Ver.1.02.00389.20261225_02-20-29
- Fixed: starting the game right after an update could mix old and new files, which left the screen black, or restart the page in the middle of loading. The latest version is now checked before the game files are read.
- Loading: all game files are fetched in parallel with a percentage; a file that stops responding is cut off and retried, and if loading still fails the menu says so and can be tapped to reload.

Ver.1.02.00388.20261225_02-14-09
- Sound effects rebuilt from real recordings (all CC0): gunshots, cannon fire, explosions, a rocket engine and heavy steel impacts, layered per sound. Replaces the fully synthesized effects for weapons, explosions, thrusters, landings, anchor, melee, hits and most ambient events.
- 1 to 4 takes per sound with slight pitch changes, so repeated sounds differ. Heavy sounds push down whatever is still ringing. Effects dip slightly while Shion speaks.
- Audio in assets/sfx/, recipe in tools/sfx/. If the file cannot be loaded, the previous synthesized effects are used.

Ver.1.02.00387.20261225_02-03-21
- Trial voice for the partner I.D.O.L. (Shion): 24 combat lines are now spoken when their text appears (new file js/game/16n-voice.js, audio in assets/voice/).
- Lines containing numbers or directions stay text only, except "hit from behind", which is spoken without the damage multiplier.
- Text stays until the line has been spoken, a new call cuts the previous voice, and the BGM is lowered while she speaks. New "VOICE: ON/OFF" button next to BGM.
- Synthesized with AivisSpeech, model "AI Maid K2-3481" by uezo (ACML 1.0).

Ver.1.02.00386.20261225_01-39-04
- Heavy hits: a MESSIAH struck by a strong impact is now blown off its feet, somersaults about 10 m, crashes, slides and gets back up. There are separate motions for being thrown backward, forward, left and right.
- The Plasma Blade, Pile Bunker and direct hits from the ATR cannon always do this (impact raised: BL 18.5 to 60, ATR 19 to 60, PB 60 to 90). Rifle and shotgun fire never does.
- You cannot act while tumbling, but in the second half a flick recovers at once. For 1 second after getting up you cannot be blown away again.

Ver.1.02.00385.20261225_01-13-04
- Much stronger melee effects for the plasma blade and the pile bunker (new file js/game/14d-melee-fx.js).
  - Blade: a large glowing crescent races along the swing from lower left to upper right, the plasma edge and trail are wider and brighter, and molten sparks fly off the tip. A hit adds a cut flash, a red-hot slash mark, a burst of sparks and light on the surroundings.
  - Pile bunker: firing blows out a fireball, three shock rings, exhaust to the rear and dust at the feet, even on a miss. A hit punches a jet of flame and sparks out of the target's back, with a shock wave, armor debris and dust.
  - The camera of the attacker shakes on a hit. The opponent's attacks show the same effects.
- The effect viewer has "Blade hit", "Pile bunker hit" and the pile bunker motion.
- Visual only: damage, range and timing are unchanged.

Ver.1.02.00384.20261225_00-58-56
- Fixed: being destroyed in the middle of a blade / pile bunker attack left its swing timer running, so the attack motion played by itself right after redeploying (player and rival).

Ver.1.02.00383.20261225_00-51-43
- The action message bar above the reticle is now hidden by default. Turn it on in Settings > General ("Action messages").
- Errors, "restoring 3D" and results of buttons you pressed (log copied, could not save) still appear for a few seconds.

Ver.1.02.00382.20261225_00-45-25
- Locking on to a Messiah shows the names of all its mounted weapons for 2 seconds, in front of the other HUD; the player's own weapon names are hidden meanwhile.
- The kill camera shows the names of all the killer's weapons until the player redeploys.

Ver.1.02.00381.20261225_00-21-01
- Stable Burst Mode, new front shield: once anchored, the shield becomes a golden plate that covers 45 degrees up, down, left and right of where you aim. Damage it takes is cut by 66.6%. Hits from outside that area pass the shield and reach the armor. Blades still ignore the shield.
- The golden shield unfolds with a flash when the mode starts, stays faintly visible, and lights up when hit. The opponent has the same shield. The effect viewer has "Front shield deploy".
- Stable Burst Mode stance: the feet stay wide apart, but the lower legs and toes now turn toward the front of the mech.
- New parameters: SHIELD_GUARD_ANGLE, SHIELD_GUARD_CUT.

Ver.1.02.00380.20261225_00-14-30
- The rival no longer starts a blade / pile bunker dash when a wall or cover is in the way; it slides around or jumps instead.
- After destroying the player, the rival backs out of the wreck's blast, then taunts in front of the kill camera with quick side boosts, jumps and forward/back boosts until the player redeploys.
- The kill camera follows the moving rival with a slight delay so the motion reads on screen.

Ver.1.02.00379.20261225_00-11-03
- Weapon slots: each side now has three slots, from top to bottom: upper face of the forearm, lower face of the forearm, and shoulder (back). The swap menu follows the same order.
  - Left: M-42 / plasma blade (and pile bunker) / grenade launcher. Right: M-42 / shotgun / cannon. The slot of each weapon is the new "mount" row in docs/weapons.md.
- Weapons that are not selected stay visible on the mech. For testing, a slot may hold a spare weapon (the pile bunker); it is shown only while it is selected.
- The grenade launcher GM-08 and the heavy rifle ATR-99 use the shoulder slots. While one of them is selected, the arm keeps its weapons and stays in the carry pose. Where shots start, damage and range are unchanged.
- Cover: when a shoulder weapon fires, the arm stays down; when the rifle on top of the forearm fires, the mech rises a little more so that the muzzle clears the wall.

Ver.1.02.00378.20261225_00-04-20
- The background music now plays on every stage (the same piece). Changing stages does not download it again.

Ver.1.02.00377.20261224_23-57-38
- While all weapon names are shown (the 2 seconds after a launch or redeploy), the labels no longer dodge the reticle or the armor gauge, and are drawn on their own canvas in front of every other HUD element. Menus and dialogs still cover them.

Ver.1.02.00376.20261224_23-48-43
- Arms: when not locked on, both arms are held a little closer to the body (guns open about 20 degrees outward instead of 28). Aiming, shooting and cover poses are unchanged.

Ver.1.02.00375.20261224_23-47-12
- Home screen: the app icon is now the orange emblem from the title logo on black (with a maskable version for Android), and the app name is "Ballistic Messiah". Icons added earlier keep the old look until they are removed and added again.

Ver.1.02.00374.20261224_23-45-35
- Tokyo stage music is louder, its quiet opening is raised, and a match now starts closer to the melody (about 5 seconds in).
- The BGM button now shows why there is no music: OFF, no track for this map, loading, or failed. A failed download is retried after a few seconds.
- Music now also starts when SE is off.
- Sound effects and music share a limiter so they do not distort together.

Ver.1.02.00373.20261224_23-42-52
- New weapon labels: a key-shaped connector from each weapon model in use shows its category, model number and name.
  - Normally only the left and right weapons in use are labelled (40% opacity; 80% for a moment after a swap).
  - On sortie and on respawn, every weapon mounted on the mech, including those folded on the back, is labelled for 2 seconds.
  - Labels avoid the reticle and the mech gauge, and hide while the SWAP wheel is open or the mech is destroyed.
- HUD editor: added "Weapon names" (position, size, opacity).

Ver.1.02.00372.20261224_23-40-20
- Test mode: the launch window now lets you choose the left/right weapons of your mech and the rival (including "None"), with Default and Melee-only presets. The choice is remembered.
- The loadout applies to test mode only; your previous weapons come back when you return to the menu or start another mode.
- A rival without guns closes in to blade / pile bunker range and circles while its weapon reloads.

Ver.1.02.00371.20261224_23-27-12
- GM-08 grenade launcher (GR): added its own model, a mortar on the left back mount of the player, the rival and the versus opponent (both frames).
  - Folded upright on the back until selected. Selecting it tilts the tube forward, extends it and loads a finned shell from the open magazine: a claw carries the shell over the muzzle and drops it in. It reloads the same way between shots, and the four-shell magazine refills when empty.
  - The tube points along the real launch angle of the grenade. Firing recoils the tube with a muzzle flash; the grenade and aim line are drawn from the muzzle.
  - Weapon stats, arc, actual launch origin and hit detection are unchanged.
- Model viewer: added "Weapon GM-08 (Mortar)" with a deploy / load / fire / stow motion.

Ver.1.02.00370.20261224_23-12-45
- Fixed: feet of the new-frame mechs (Frame and Hraesvelgr, player and opponent) now stand properly on the ground. While braking, the front foot rested on its heel with the toes up; during boosts, slides and landings a foot could tilt or sink into the floor.
- A foot on the ground now always keeps its sole flat (or the toes flat when the heel is raised), and no part of it goes below the floor.
- New automatic check: every mech and every motion in the model viewer is measured for floating, sinking and tilted feet. Movement, damage and hit areas are unchanged.

Ver.1.02.00369.20261224_23-11-24
- Radio calls: the faint dark haze behind the text was removed. The dark glow around the letters now follows the brightness of the scene behind them: strong over bright backgrounds, faint over dark ones.

Ver.1.02.00368.20261224_23-07-24
- Plasma blade range extended from 10 m to 25 m; the dash now accelerates enough (cap 34 -> 80 m/s) to connect from the edge.
- Melee attacks are about 1.35x faster overall (blade 0.54 -> 0.40 s, pile bunker 0.42 -> 0.31 s to impact, recovery included).
- After a miss the leftover dash speed is capped (MELEE_MISS_SPEED 30 m/s) so long dashes do not overshoot too far.
- Rival mech reaction time to melee shortened to match (0.13-0.27 s).

Ver.1.02.00367.20261224_23-03-33
- Cars and vans (Tokyo and Kawasaki) now also blow up when a bullet hits them directly. Any unit's bullet counts, and one hit is enough.
- Bullets pass through the car and keep flying, so cars still do not work as cover. Shots that skim just over the roof (within 0.45 m) count as hits.

Ver.1.02.00366.20261224_22-53-35
- ATR-99 anti-tank heavy rifle: added its own model, mounted on the right back mount of the player, the rival and the versus opponent (both frames).
  - Folded on the back until selected. Selecting it raises the turret, swings the barrel forward and extends the breech; swapping away folds it again.
  - The barrel slides out 90 cm as aiming progresses. Firing recoils the breech and barrel, opens the top hatch and ejects a shell casing.
  - The turret stays level regardless of the body lean, and tilts only toward targets above or below.
  - Tracer and aim line are drawn from the muzzle. Weapon stats, actual shot origin and hit detection are unchanged.
- Model viewer: added "Weapon ATR-99" with a deploy / fire / stow motion.

Ver.1.02.00365.20261224_22-41-12
- Slide into cover, with sharper timing: the mech drops into the slide at once and stretches out low while it is fast, raises its body slightly as it slows down, slams its shoulder into the cover and crumples for a moment, then settles into the waiting pose.
- Fix: when the mech crouched extremely low, the leg solver could push the body far below the ground for a moment, so the mech disappeared. The hips now have a lower limit.

Ver.1.02.00364.20261224_22-07-45
- New slide into cover: when a dash is going to reach waist-high cover, the mech turns side-on, throws the leading leg forward and slides in low, then flows straight into the cover pose. Before, it stayed facing forward until it touched the wall and then turned.
- Hitting the cover at full speed no longer leaves the mech standing for a moment before it crouches. Movement, cover rules, damage and hit areas are unchanged.

Ver.1.02.00363.20261224_22-04-07
- The title logo is now 70% of its previous size.

Ver.1.02.00362.20261224_21-59-47
- New weapon model: the shotgun SG-12 (SG), worn under the right forearm by the player, the opponent and network rivals. A short heavy barrel with a vented heat shield, a pump and a drum magazine; no grip and no sight, like the other arm weapons.
- After each shot the pump slides back and forward by itself, with matching sounds.
- Model viewer: "Weapon SG-12" with a fire-and-pump motion.
- Fixed: the "ATHEAVY RECOIL" message no longer appears for weapons with a light recoil. It is now shown only for the heavy rifle.
- Range, damage and reload time are unchanged.

Ver.1.02.00361.20261224_21-56-59
- Kawasaki stage (prototype): more cover. Obstacles 180 -> 264 (waist-high 28 -> 63).
  - Full cover: 17 single containers, 16 small vertical vessels (5.5 m), 7 horizontal tanks on saddles (4.2 m), 8 concrete blast walls (4 m).
  - Waist-high cover: 16 drum stacks, 9 ground-level pipe runs, 10 more concrete barriers (including a chicane on the bridge).
  - A half-sunk barge in the west basin of the canal (a step for getting out of the water) with a container on its deck.
  - Enemy KAWASAKI-06 moved to x=76 so its patrol circle is clear. Catapult lanes, spawn points and patrol circles were checked against the new objects.

Ver.1.02.00360.20261224_21-48-51
- New battle area: Kawasaki industrial zone (prototype). Same size as the Tokyo stage (492 m circle). Main menu and Settings > Battle: "Kawasaki (prototype)", or ?area=kawasaki.
  - js/game/02g-arena-kawasaki.js. Layout tables (KAWA_*) at the top of the file. Meshes, materials, baked shadows and breakable props reuse the Tokyo stage code (02e / 02f).
  - North: storage tanks (one burnt out) with waist-high dikes. Centre: pipe racks you can walk under and stand on (one span collapsed), distillation towers, a furnace, sheds, a control building, spherical tanks, a red-and-white chimney, a flare stack with a live flame. South: warehouses, a container yard, a quay crane straddling the road, a canal 3.2 m deep with a bridge, two slipways, a pipe bridge and a moored cargo ship whose deck can be reached, plus a fallen chimney you can climb.
  - Lights on the equipment come on at dusk and night. Weather (day / dusk / night) is shared with the city maps. No lettering or real company names anywhere.
  - Six ground enemies, three drones, a rival spawn and six catapult launch points along the roads.
  - Map triangles per frame: about 20k (limit 150k).
  - Shared helpers: TokyoMesher.cyl takes a texture region, new TokyoMesher.sphere, addTokyoBarrier, buildTokyoRubble(mats, list), three new texture cells (steel plate, pipe bundle, lamp). "Tokyo detail: High / Low" applies to this map too.
  - Smoke test item 86.

Ver.1.02.00359.20261224_21-45-19
- Cover: the waiting pose is back to the one from 00356 (side-on to the cover, very low). The shooting pose from 00357 is kept.

Ver.1.02.00358.20261224_21-41-04
- Hraesvelgr: removed the "TA-17" marking from the chest (its own model number is not decided yet).
- Removed the Blender motion playback (viewer row, player, data file, build step, tools/blender). It only worked with the old box-model player mechs, which are gone.

Ver.1.02.00357.20261224_21-29-43
- Cover: the mech now leans its back closer to the cover and opens its chest toward the camera, so its front can be seen while it waits. The upper body is more upright, still low behind the cover.
- When shooting, the hips and chest turn back toward the enemy and only the firing arm goes over the top, as before. Rules, damage and hit areas are unchanged.

Ver.1.02.00356.20261224_20-51-00
- Cover: the mech now crouches much lower behind cover (head height on the standard arena's cover: about 2.5 m -> 1.7 m), with the legs spread wider and the upper body bent forward. It stays this low whatever the height of the cover.
- When shooting, it rises only as far as the raised arm needs to clear the cover. On low cover the gun now also rests above the edge. Rules, damage and hit areas are unchanged.

Ver.1.02.00355.20261224_20-42-18
- Tokyo stage (prototype): rooms behind the windows now come in four kinds, at the same cost (no geometry, High detail only): office (desks, door, ceiling panels), shop (shelves with goods, bright ceiling, tiled floor; used for ground-floor shopfronts), home (warm walls, a picture, low furniture, wooden floor, round lamp) and ruined (dark, broken walls, rubble; about 16% of rooms, its lights are nearly out). The mix depends on the wall type. Each room's look is fixed by its bay, floor and wall, so it no longer changes inside one window.

Ver.1.02.00354.20261224_20-03-16
- New player mech "Hraesvelgr" (fully armored, faceted design). Select it in Settings > Battle > Player frame. It shares the skeleton, motions and weapons of the New Frame; stats are unchanged.
- Mech colors work on Hraesvelgr too, with its own standard colors. In local versus, each player now sees the mech the opponent actually picked.
- Removed the two old box-model player mechs (VANGUARD and TA-17 Raiden) from the frame selection and the model viewer. Ground enemy mechs still use the box models.
- The Blender motion row in the viewer no longer appears, because it only worked with the removed mechs.

Ver.1.02.00353.20261224_19-54-24
- The rival mech now watches for your melee attacks and boosts out of the way, sideways into open space or sometimes backward. It can fail to notice, react too late, or be out of boost.
- New parameters: RIVAL_DODGE_CHANCE, RIVAL_REACT_MIN, RIVAL_REACT_MAX.

Ver.1.02.00352.20261224_19-40-16
- New cover motion: the mech presses the back of one shoulder against the cover, turns its chest slightly toward the camera and watches what is beyond the cover. The shoulder depends on which side of the screen the mech is shown (left side: left shoulder, right side: right shoulder).
- Shooting from cover: only the arm that fires is raised over the top of the cover, and it is pulled back after the shots. Arms with melee weapons stay hidden. On tall cover the forearm is turned over so the gun rests above the edge.
- Applies to the player, the rival and online opponents. Cover rules, damage, hit areas and where bullets come from are unchanged.

Ver.1.02.00351.20261224_19-36-09
- Background music for the Tokyo stage: an original piece in D minor for four-part mixed choir and orchestra (32 bars, about 83 seconds, loops without a gap).
- New "BGM: ON/OFF" button next to the SE button. The setting is saved on the device.
- The music fades out in menus and viewers, and restarts from the top in the next match. Other maps have no music yet.
- Strings, brass and percussion use VSCO 2: Community Edition (CC0). The choir is synthesized. Score and render tools are in tools/bgm/.
- Game values are unchanged.

Ver.1.02.00350.20261224_19-32-54
- New: "Mech colors" on the main menu. Paint your mech while looking at the real model (drag to orbit, pinch to zoom).
  - Six parts: main, sub, frame, accent, weapons (AR, plasma blade, pile bunker) and the camera glow.
  - 8 preset schemes, 24 swatches (12 for the glow), hue / saturation / brightness sliders, a #RRGGBB field (RGBA is accepted, alpha is ignored), undo, random and a night preview.
  - Saved on the device. In local versus, your colors are sent when connecting and the opponent sees them; opponents who keep the standard colors look as before.
  - Very dark colors are raised to a minimum brightness so mechs do not vanish at night. The rim light (sky = you, amber = opponent) cannot be changed.
  - Applies to the current frame only, not to the old VANGUARD / IRONCLAD mechs or the models in design.

Ver.1.02.00349.20261224_19-29-18
- Melee attacks now commit to a direction: the mech dashes at where the target was when you tapped and no longer turns to follow it. The camera and lock-on still track.
- Because of that, a boost made before the blade or pile arrives dodges the attack. Damage lands only if the target is in front and in reach at that moment.
- New attack motions that carry the weight of the dash: the blade spins low and forward into a rising cut, and the pile bunker charges shoulder first and stops hard to drive the pile in.
- The pile bunker now fires 0.42 s after the tap (was 0.2 s), the blade lands at 0.54 s. Flicking cancels an attack before it lands.
- New parameters: MELEE_WINDUP, MELEE_REACH, MELEE_HIT_WIDTH, MELEE_STOP_DIST.

Ver.1.02.00348.20261224_19-28-10
- Remove a player from your device: available in the C.A.R.N.E.T. details (map and list) and on the ready screen of Local VS. Name, emblem, social accounts, record and match history are deleted, and only the ID and the date are kept so the player never comes back through list exchange. Connecting to a removed player in Local VS is closed at once without showing the name.
- "Removed players" at the bottom of the C.A.R.N.E.T. list lets you undo it (deleted data is not restored). The other player is not notified.

Ver.1.02.00347.20261224_19-23-02
- Title logo: the letters are now in front of the orange artwork (the order was reversed).

Ver.1.02.00346.20261224_19-20-08
- The title screen now shows the title logo artwork from the project proposal, on a plain black background.

Ver.1.02.00345.20261224_19-17-06
- Tokyo stage (prototype): baked corner darkening and rooms behind the windows. No triangles added (the contact-shadow strips were removed: about 1,200 fewer).
  - Corner darkening: the bake texture gets a third channel for the ground (darker next to walls and in narrow alleys; it dims sky light only), and the same value is written into wall vertex colors when the stage is built. Bake texture is now 1280px RGB (1024px on Low).
  - Rooms behind windows (High detail only): for glass pixels the wall shader traces a 3.5 m deep box room per window bay (back wall, side walls, floor, ceiling with a light panel). Lit windows show the room at dusk and night; by day the room is faintly visible behind the reflection.

Ver.1.02.00344.20261224_18-59-10
- Tokyo stage (prototype): real-time shadows (mechs, cars, street lamps, trees) now cover 50 m around the player instead of 95 m. Building shadows are baked, so the same shadow map is spent on a smaller area and mech shadows are sharper. Other areas keep 95 m.

Ver.1.02.00343.20261224_18-53-52
- Plasma blade: damage and knockback now land when the blade reaches the target (0.47 s after the tap) instead of at the tap.
- The blade dash now stops about 3 m in front of the target, so the mech no longer runs through it before the blade arrives.
- The slash misses if the target is more than 6 m away (horizontally) at that moment, and is cancelled if the attacker is destroyed or swaps the weapon.
- AI rivals finish the slash before choosing the next move.
- Both distances are in docs/mech-params.md and the parameter editor. The pile bunker is unchanged.

Ver.1.02.00342.20261224_18-51-22
- Tokyo stage (prototype): building shadows are now baked.
  - Shadows of buildings and static cover (containers, buses, trucks, barriers, the toppled buildings) are computed once when the stage is built, from the collision boxes and the sun direction, into one texture (1536px, 1024px on Low detail). Materials dim only the sun light with it, so it multiplies correctly with the real-time shadows of mechs and cars.
  - Baked shadows cover the whole map (real-time ones only reached about 95 m around the player) and have soft edges.
  - Mechs and enemies darken when they stand in a building's shadow (their materials get the same lookup while in this stage).
  - Real-time shadow casters left in the map: cars, street lamps, roadside trees. Map triangles per frame: 83k-104k (was 91k-111k; limit 150k).
  - If the sun direction in 14-simulation.js changes, TOKYO_BAKE.lx / lz in 02f-tokyo-look.js must follow (smoke test 72 checks this).

Ver.1.02.00341.20261224_18-45-01
- Tokyo stage: cars and vans now blow up in a small explosion when they are destroyed (touched by a mech, or caught in another blast).
- The blast has a 3.5 m radius and deals 60 damage with a light push to every unit in range, including the one that broke the car. Units are not thrown into the air.
- Cars next to each other can set each other off. Burnt cars turn dark and are restored when the match restarts.
- New parameters: CAR_BLAST_RADIUS, CAR_BLAST_DAMAGE, CAR_BLAST_IMPACT (docs/mech-params.md). The effect viewer has a new entry, "Car blast".

Ver.1.02.00340.20261224_18-36-18
- New weapon: PB-06 pile bunker for the left arm (a sixth weapon; the plasma blade stays). Lock on within 8 m and tap: the mech steps in, thrusts its arm, and the pile fires 0.2 s later for 700 damage with a strong knockback, ignoring shields like the blade. Reload is 2.6 s. All numbers are provisional.
- The weapon swap menu now has four slots on the left side.
- Added the pile bunker sound, muzzle flash and shock wave, and a motion in the model viewer.

Ver.1.02.00339.20261224_18-19-23
- New weapon model: the plasma blade VB-01 (BL). It is worn under the left forearm by the player, the opponent and network rivals, and replaces the plain orange bar.
- The blade is folded back 180 degrees along the outside of the arm until you attack.
- New slash motion for the left arm: the mech spins once clockwise (seen from above), the blade is fully open when it faces 10 o'clock (0 = direction of travel), and the momentum carries it up to the upper right. The left arm then swings down to the lower right while the blade folds, and returns to the ready pose.
- The plasma edge, a light trail and the blade sound now appear when the blade swings. The old orange ring is only used when the blade model is not shown.
- Model viewer: "Weapon VB-01" with an unfold / plasma / fold motion.
- Visual only: damage, range, dash and timing of the hit are unchanged.

Ver.1.02.00338.20261224_18-05-48
- Map triangle budget: 150,000 per frame (main pass + shadow pass, excluding mechs, enemies and effects). Decided by the owner on 2026-12-24.
  - Tokyo stage (prototype) now draws 91k-111k (was about 135k-165k in the main pass plus about 140k in the shadow pass).
  - Faces that can never be seen (bottoms on the ground, backs against walls, inner ends) are no longer generated (TokyoMesher.boxC "skip").
  - Building shadows are cast by one merged set of simple boxes (same boxes as the colliders) instead of the detailed meshes. Rubble, utility poles and signals no longer cast shadows.
  - Fewer rubble fragments (60%), lighter trees, wires, vehicles, roof equipment and far-background buildings.
  - Smoke test 72 now measures both city maps and fails above 150k.
  - Correction to the 00335 note: the triangle figures there did not include the shadow pass (renderer.info does not count it).

Ver.1.02.00337.20261224_17-59-01
- Sounds are clearer and less boomy: every impact now starts with a sharp attack, low frequencies are shorter and tighter (between Ver.1.02.00328 and 00330), and tails no longer run into the next sound.
- Reverb is shorter and brighter, and low frequencies are kept out of it. Thruster, scraping and servo loops have less low end.
- Only the sound itself changed. Game values are unchanged.

Ver.1.02.00336.20261224_17-15-45
- Ground enemy mechs are now the same scale as you (about 1.5 times larger than before), including their hit area, muzzle height, collision size and wreck blast radius. Practice dummies grew too. Their HP, speed and attacks are unchanged. Drones keep their size.
- Waist-high cover is taller to match: 1.85 m to 2.7 m in the Test Arena, 1.42 m to 2.1 m in the old city. A standing mech can hide behind it again, and can still shoot over it while in the cover state.
- Tokyo is unchanged.

Ver.1.02.00335.20261224_17-12-17
- Tokyo stage (prototype): richer meshes and materials.
  - Signs no longer carry any text (colors and simple shapes only).
  - New file js/game/02f-tokyo-look.js: one texture set (color / normal / roughness+metalness / emissive) for walls, shopfronts, signs and props; road and sidewalk sets with patches, cracks and puddles; a per-weather reflection image (PMREM, rebuilt only when the weather changes).
  - Buildings: 4 wall types (tile, metal panel, exposed concrete, windowless party wall), pilasters, cornices, balconies, colored awnings, vending machines, roof sheets, AC units, panel water tanks, antennas, box signs with brackets, soft contact shadows at the base.
  - Street: utility poles and sagging wires on local roads, traffic signals at major intersections (visual only, no collision), street-lamp light pools at dusk/night, worn road markings.
  - Vehicles rebuilt (shaped bodies, wheels, lights). Containers and barriers are textured.
  - Settings > "Tokyo detail: High / Low". Low drops normal maps, roughness maps and reflections; shapes and collisions are identical, so match results do not depend on it. Saved per device (bm.envDetail.v1).
  - Cost in the cloud (portrait): draw calls 226-352 (old city 353-509), triangles 209k-240k incl. shadow pass (was 164k-179k). GPU cost on real phones is not measured.

Ver.1.02.00334.20261224_17-00-39
- Catapult launch is about 1.5x stronger (up to 135 m/s) and lands much further in.
- After landing the mech skids a long way with constant friction, in a deep braking stance with sparks and dust. Any move command ends the skid.
- The launch point is now chosen by testing the whole path (flight, landing and skid) with the real collision code, up to 16 candidates.
- New parameters: CATAPULT_POWER, CATAPULT_SKID_DECEL (docs/mech-params.md).

Ver.1.02.00333.20261224_16-43-46
- The barrel of the M-42 rifle in front of the handguard is now half as long (whole gun 3.0 m -> 2.4 m).
- New weapon model in the model viewer: a pile bunker for melee, with a motion that fires the pile. It cannot be equipped in battle yet.

Ver.1.02.00332.20261224_16-26-43
- Touching the edge of the battle area now sends ripples across the blue boundary wall. Faster impacts make stronger ripples, and sliding along the wall leaves smaller ones.

Ver.1.02.00331.20261224_16-16-56
- Mechs (you, the opponent and network rivals) are now real size: 3.33 m tall, about 1.5 times larger than before, matching the scale of the Tokyo stage.
- Everything tied to the body grew with them: hit area, shield, collision with obstacles, muzzle positions, thruster flames, anchors, blade arc, wreck blast radius and sonic boom.
- The camera moves back by the same ratio, so the mech looks the same size on screen while the city looks correctly scaled. The camera distance slider now ranges from 11.2 to 24 m.
- Standing mechs can now see and shoot over waist-high cover (1.8 m). You and the opponent take hits more easily.
- Tokyo: the gap under the leaning building was adjusted so that a real-size mech can pass through.
- Control test: the size switch was removed, since mechs are always real size.
- Speeds, jump height, weapon stats, and the size of ground enemies and drones are unchanged.

Ver.1.02.00330.20261224_15-12-56
- Sounds are now much heavier. Every heavy sound is built from a low impact with added harmonics (so it also reads on small phone speakers), a burst, armor that rings a moment later, and a long low tail. Joints, thrusters and scraping are pitched down.
- Weapon shots, blade, grenades, explosions, the shield pulse and hits on the player were rebuilt in the same style. Explosions now get quieter and duller with distance.
- Heavy impacts briefly lower the ambience and engine sounds, and the reverb is longer and darker.
- Lock-on, hit confirmation, low armor warning and UI sounds are unchanged. Game values are unchanged.

Ver.1.02.00329.20261224_15-07-10
- The barrel of the M-42 rifle is now half as thick, closer to a real rifle. Its length and the rest of the gun are unchanged.
- Fixed missing faces on the barrel next to the handguard.

Ver.1.02.00328.20261224_14-24-32
- New sounds for mech movement (prototype), synthesized in the browser: thrust bursts, jump, retro thrust, catapult launch, landing (scales with fall speed), footsteps, ground scraping, joint servos, wind at speed, anchors, overheat, wall crash and the collapse of a destroyed mech. They follow the same values as the visuals.
- The opponent mech can be heard too, with distance and left/right position.
- New ambient sounds per area: wind that rises with height, distant city, far artillery and gunfire, creaking metal, falling rubble and broken wires (Tokyo), ventilation (Test Arena), and a hum near the blue boundary wall. Each area has its own reverb.
- The SE button also turns these sounds off. They stop in menus and when the app is in the background.
- Weapon, lock-on, explosion and UI sounds are unchanged. Game values are unchanged.

Ver.1.02.00327.20261224_14-11-23
- When a shield breaks, it collapses quickly and then releases a pulse.
- The pulse damages and knocks back every nearby unit, friend or foe, except the unit whose shield broke. It reaches twice the shield radius and pushes a standing unit about 4 m.

Ver.1.02.00326.20261224_14-08-23
- Tokyo (prototype): a few high-rises (10 to 18 stories) now stand among the small buildings, inside the area and in the surrounding city.
- A broken Tokyo Skytree, folded over just above its first observation deck, stands in the distance to the north, beyond the main avenue. A few red warning lights are still on. It is scenery only.

Ver.1.02.00325.20261224_14-05-38
- When no enemy is locked on, the mech (player and rival) now carries its arm weapons with the forearms opened outward, so that the shape of each weapon can be recognized from behind. The weapons keep this angle while boosting, sliding, jumping and landing.
- Aiming at a locked target, damage and where bullets come from are unchanged.

Ver.1.02.00324.20261224_14-02-30
- Thruster flames now have the same soft bloom as the cameras: it follows each flame's color, length and strength, and grows larger and denser in the dark.
- Braking by friction on the ground (coasting to a stop, retro thrust, hard brake) and landing now sink much deeper: one leg braces, the other folds, then the mech rises slowly. Added a separate pose for stopping while sliding backward.
- Jumping and flying: the legs are stretched further, with only the front knee slightly raised and the rear leg trailing.
- While jumping, landing or braking with the M-42, the elbow bends so that the muzzle stays toward the front instead of swinging backward.
- Visual only: speed, hit areas and bullets are unchanged.

Ver.1.02.00323.20261224_13-59-04
- Tokyo (prototype): roads now follow Japanese road standards (urban class 4 roads). Building to building: main avenue 29 m (four 3.25 m lanes, median, parking lanes, sidewalks with trees), trunk roads 22 m, two-lane streets 14 m, back streets 6 m.
- Lane lines, stop lines, crosswalks, curbs and sidewalks are drawn to the standard sizes, for left-hand traffic. Vehicles are placed in lanes and parking lanes.
- Narrower roads leave room for about 225 buildings. Roofs can still be reached with roughly one jump per story.

Ver.1.02.00322.20261224_13-56-26
- Radio calls: I.D.O.L. lines are now a lighter orange.

Ver.1.02.00321.20261224_13-53-49
- Radio calls: the outline and strong shadows from Ver.1.02.00319 were removed. Instead, a faint dark haze that fades out to both sides sits behind the text and follows its width.

Ver.1.02.00320.20261224_13-51-30
- The M-42 rifle is now 70% of its previous size (3.0 m long at actual size). No change to damage or where bullets come from in battle.

Ver.1.02.00319.20261224_13-50-31
- Radio calls are easier to read over any background: a crisp dark outline, a drop shadow below the letters and a soft dark glow around the whole message. No panel was added behind the text.

Ver.1.02.00318.20261224_13-43-34
- Tokyo (prototype) was rebuilt: the high-rise office district is now a half-destroyed downtown of small mixed-use buildings.
- All roads are much wider (main avenue 40 to 64 m, cross avenues 28 to 48 m, side streets 18 to 36 m, alleys 8 to 14 m or more).
- Buildings are one to seven stories (3 m per story), mostly four or fewer, so you can jump onto the roofs: about one jump per story. Shipping containers, single-story shops and half-collapsed buildings work as steps.
- A toppled building lies across half of the main avenue and can be climbed; another leans over an alley and you can pass under it. Shop signs and some windows light up at dusk and night.

Ver.1.02.00317.20261224_13-41-01
- The M-42 rifle is now visible in battle: the player mech and the rival carry the real model on any arm that has it equipped (it replaces the small placeholder gun).
- The M-42 is about twice as large: 4.3 m long at actual size, with a much longer and thicker barrel, a big curved magazine and tan/black colors, so that it can be recognized on a phone screen from behind the mech.
- Arms carrying the M-42 are held further out and keep the barrel level when not aiming; the muzzle no longer sinks into the floor.
- Speed, damage, hit areas and where bullets come from in battle are unchanged. Other weapons still use the placeholder gun.

Ver.1.02.00316.20261224_13-32-36
- Shion, your I.D.O.L. partner, now comments on the battle: start, kills, being shot down, enemies entering search range, low or empty boost, weapon swaps (name, type, max range), hits (direction and distance), shield low / down / recharging, and armor damage (direction and multiplier). Hits from behind trigger urgent warnings. Only the most important line is spoken at a time.
- The line under a speaker name now stretches to match the length of the text.
- A line for a downed ally is ready but not used in battle yet, because there are no allies. It can be seen in Settings > Dev > call debug.

Ver.1.02.00315.20261224_13-16-41
- Radio calls: the speaker category (ENEMY, FRIEND or I.D.O.L.) is now shown in small text above the speaker name.

Ver.1.02.00314.20261224_13-14-54
- The mech frame now has a weapon-aiming camera beyond each wrist: a gimbal with a main lens, a small rangefinder lens and an illuminator. It turns toward the target on its own, separately from the arm, and looks around when idle.
- The head camera now glows strongly. The darker the surroundings (weather, area, or the shadow of a building), the larger and denser the bloom, with a horizontal streak. It flickers out when the mech is destroyed.
- The glow color is a single value per mech, ready for future customization.
- Model viewer (developer): a "Dark" button to check the glow in the dark.

Ver.1.02.00313.20261224_13-12-55
- Japanese dialogue: the everyday names アイドル, ファン and カルネ now automatically show their English short forms (I.D.O.L., F.A.N., C.A.R.N.E.T.) as small text above. No brackets needed. A sample was added to Settings > Dev > call debug.

Ver.1.02.00312.20261224_13-10-58
- Text rules (developer): dialogue lines may now use the everyday names for idols, fans and Carnet directly in Japanese. The formal names still need their brackets. No change to play.

Ver.1.02.00311.20261224_12-14-04
- The player mech is now the new inner frame by default. Its base stance is an exaggerated, wide, half-crouched pose, and every motion was rebuilt around it: gliding, side slides, cutbacks, braking, jumping, landing, cover, anchored fire, slashes, shooting recoil and being destroyed.
- New motions: falling, flying forward/back/sideways, aiming up and down, staggering when hit from the front, back or side, and stepping the feet around when turning on the spot. Knees and ankles never bend past the limits of the design.
- The rival mech is a copy of the same frame (slightly darker plates, orange rim light).
- Speed, hit areas, damage and where bullets come from are unchanged. The previous mechs can still be chosen in Settings.
- Model viewer (developer): the new frame, the rival copy and the new motions are listed. Test drives use the same motions as battle, including the armored design with the M-42.

Ver.1.02.00310.20261224_12-06-07
- New prototype battle area: "Tokyo Office District", a half-destroyed high-rise district (492 m across, same size as Battle City), laid out for the 3.33 m mech. Select it in the main menu or in Settings.
- A leaning tower spans the main avenue and you can pass under it; a collapsed section of the avenue drops 6 m into the subway and has ramps on both ends. Buses, trucks and concrete barriers give cover. Cars and street lights break when touched or caught in an explosion (visual only).
- Day, dusk and night weather also apply to this area. Launches start from the ends of the streets.
- Model viewer "Test drive": if Tokyo is the selected area, the test takes place there at actual size.
- Battle City and the Standard Arena are unchanged.

Ver.1.02.00309.20261224_11-57-23
- Model viewer (developer): the first weapon model, the M-42 3-round burst rifle, is in. View it on its own (still or firing), or mounted under both forearms of the new IRONCLAD.
- Test drive with the new IRONCLAD: the M-42 appears on whichever arm has it equipped, points its muzzle at the target, fires from the muzzle and kicks back with each shot. Swapping weapons shows or hides it. Other weapons have no model yet. The mechs used in battle are unchanged.

Ver.1.02.00308.20261224_10-52-08
- Model viewer (developer): a new "Test drive" button takes the selected model into the arena, where you can move and shoot with it. Five indestructible dummy targets are placed (still, moving and floating); they never attack and only show damage numbers. The new IRONCLAD design is posed from its own animations while you move (gliding, braking, jumping, cover, anchored fire), and its size can be switched between in-game and actual (3.33 m). "Back to viewer" restores your previous settings.

Ver.1.02.00307.20261224_10-49-08
- Radio messages with ruby: more space below the speaker name, and less space between the two lines.

Ver.1.02.00306.20261224_10-43-50
- Japanese text: the ruby above the Japanese formal name of I.D.O.L. is now its English formal name.

Ver.1.02.00305.20261224_10-31-11
- Japanese text: story terms such as I.D.O.L. are now enclosed in double angle brackets, with their reading shown as ruby. The reading is taken from one term list, so it is always the same.
- The I.D.O.L. label on the record card follows the same style.

Ver.1.02.00304.20261224_10-19-56
- Radio messages from I.D.O.L.s are now shown in orange. Messages from humans stay white.
- Radio messages can now show ruby (small reading text above words), in Japanese only.

Ver.1.02.00303.20261224_10-17-26
- Model viewer (developer): added the new IRONCLAD design (inner frame + armor) as three entries: armored, with placeholder weapons, and inner frame only, with 14 poses including the anchored firing stance. The data (about 4 MB) is loaded only when you select it. View only; the mechs used in battle are unchanged.

Ver.1.02.00302.20261224_09-48-45
- Releasing the lock-on by swiping now depends on how long you keep moving, not how far or how fast. From 0.1 seconds after locking on, about 0.25 seconds of continuous finger movement releases it.

Ver.1.02.00301.20261224_09-33-36
- When a swipe releases the lock-on, the reticle now returns to the center with the speed and direction of your finger, curving into place instead of moving in a straight line.

Ver.1.02.00300.20261224_09-09-21
- Fixed: if the lock-on engaged while your finger was still swiping, continuing the same swipe never released it. Now moving about 32 px further releases the lock and the view keeps turning.

Ver.1.02.00299.20261224_02-17-24
- Swiping while locked on now moves the view right away. The lock-on is kept, and the reticle follows the target, until the movement is certain to be a swipe; then the lock is released and the view keeps moving. If it turns out to be a flick, the lock-on stays and the view returns to the target.

Ver.1.02.00298.20261224_00-34-34
- Record screen (prototype): the Story tab now lists each mission with sorties, clears, kills, accuracy (all weapons) and evasion. Only missions you have flown are listed. Mission names and numbers are placeholders.

Ver.1.02.00297.20261224_00-23-04
- Flicks are much less likely to be read as swipes. A flick is now decided when you lift your finger, from the whole movement; time spent resting your finger before moving no longer counts. If the view had started to turn, it turns back.
- Shorter, slower and more curved flicks are accepted.
- A short swipe no longer drops your lock-on. Move your finger clearly (about 60 px) to release it.

Ver.1.02.00296.20261224_00-17-23
- Versus hotspot setup (iPhone): the join QR screen now tells the host to open Settings → Personal Hotspot and stay there until the other player joins, because an iPhone hotspot is only visible to others while that screen is open (this caused "could not join" after scanning the Wi-Fi QR with the camera). Added troubleshooting steps under the QR, a note that the network name must match exactly, and a "Check what I typed" toggle for the password field (the password is still never shown on the QR card).

Ver.1.02.00295.20261224_00-06-33
- The shield gauge now shrinks toward the armor ring as the shield goes down, instead of being cut away like a clock. It grows back when the shield recovers.

Ver.1.02.00294.20261224_00-02-51
- Prototype: a Record screen ("戦績" in the main menu) with fictional numbers. Story and versus are counted separately, versus also by rule (placeholder rules). Shows sorties, wins, kills, evasion, total play time, assembly, I.D.O.L., social accounts, the six most used weapons (by equipped time) and the accuracy of every weapon.
- Players you have met directly have a "View record" button in C.A.R.N.E.T. (versus record, accuracy, evasion, weapons, assembly and I.D.O.L. as of your last meeting). Friends of friends show only sorties, wins and kills.
- Losses and deaths are no longer shown or stored in player cards.

Ver.1.02.00293.20261223_23-44-48
- The shield gauge fades out over a shorter distance from its edge, and the armor gauge is now a solid ring with no gradient.

Ver.1.02.00292.20261223_23-39-22
- The armor gauge is ring-like again: it fades out toward its center, the same way as the shield. Sizes are unchanged.

Ver.1.02.00291.20261223_23-29-22
- The armor circle is smaller, so more of the shield circle is visible.
- The gauge now shows the words SHIELD and ARMOR.
- HUD editor: the two percentages and the two words can each be moved, resized and faded separately.

Ver.1.02.00290.20261223_23-03-35
- New look for the shield and armor gauge: the outer circle is filled with the current shield color and fades toward the center, and a slightly smaller solid circle inside shows armor (emerald, blinking red below 30%).
- Shield and armor percentages now sit on the bottom edge of the circle.
- The gauge is 40% opaque at rest and 80% while a value is changing.

Ver.1.02.00289.20261223_22-50-40
- The line from your mech to the shield and armor gauge now starts closer to the center of the body, and it always bends once.

Ver.1.02.00288.20261223_22-38-17
- Prototype: social accounts. In the actor registration window you can add your IDs for X, Instagram, YouTube, TikTok, Twitch, Bluesky and Discord. Everything is private until you set it to Public one by one.
- Public IDs are given only to players you have met directly and are never relayed to friends of friends. They appear in the C.A.R.N.E.T. map and list details; tapping one asks for confirmation and then opens the profile outside the game (Discord: copy only). Fictional players' IDs cannot be opened.

Ver.1.02.00287.20261223_22-32-22
- VS (local) sync, second pass from the 00285 device log: send intervals are now exact (snapshots 50 ms x554, aim ~33 ms) and median position correction fell from 0.11 m to 0.08 m, but three kinds of long-lasting errors remained
- Velocity is now reconciled too: the guest compares the host's velocity with its own at the same step and applies 60% of the difference (over 0.5 m/s). Knockback that happened only on the host (melee hit, blast) previously left a 1-1.3 m error for 0.5-1 s because only the position was nudged
- Step mapping drift: when either phone drops simulation steps (the guest had a 136 ms frame), the host now detects it from the median of the step differences in aim packets (2+ steps moved) and shifts the mapping. Before, a 0.37 m error lasted about 1 s until the next command. New log code S
- During a VS match, a slow frame catches up to 15 steps (0.25 s) instead of 5, so the two phones' steps stay aligned
- tests/smoke.js: section 34 adds host-only knockback reaching the guest and the step-mapping drift detection

Ver.1.02.00286.20261223_22-21-11
- Prototype: a firing lesson in Controls, which also follows straight on from "Fit to your fingers". Your mech fires by itself when it can, so the lesson teaches how to make that happen, in four short scenes: lock on by looking, get within range, clear the line of fire, and keep moving because hits push the sights back.
- Shion only says why the mech cannot fire yet and what to do. You cannot be shot down, and every scene can be finished.

Ver.1.02.00285.20261223_22-15-22
- VS (local) sync tuned from the device log (iPhone x2, 30 s): RTT 6 ms median, but some packets arrive 25-39 ms late every 1-2 s
- Snapshots are now sent every 3 simulation steps (exactly 20 Hz) instead of by milliseconds (the log showed a 50/67 ms mix), and at once when a mech is destroyed or respawns (respawn reached the guest 62 ms late before). Aim packets every 2 steps (exactly 30 Hz; they were effectively 20 Hz)
- Snapshots carry the host step number. The guest interpolates the opponent on the host's step timeline (mapped to the local clock from the earliest-arriving packets) instead of arrival time, so late packets no longer distort the opponent's speed (39 times in the log, up to x3.6). The interpolation delay adapts to the arrival jitter (98th percentile + 56 ms, 66-130 ms)
- Own-mech reconciliation: the guest sends its step number with commands; the host returns which guest step each snapshot corresponds to, and the guest compares it with its own position at that step (3 s history) instead of its current position. The constant 0.1-0.26 m pull-back after every snapshot (236 corrections in 30 s) is gone; real errors are blended in at 20% per step
- Host smooths the guest's aim (30 Hz) toward the received direction; command batches still apply the exact direction
- Frame steps: frame intervals within 1.2 ms of the step length (or half of it) count as exactly that, removing the alternating 0-step / 2-step frames (about 30 per 30 s on the host)
- Packet sizes: snapshot 67 bytes, aim 12 bytes, command header 10 bytes. Not compatible with older versions (both phones must update)
- tests/smoke.js: section 34 updated (positions agree after the mech stops, step mapping known, adaptive delay in range)

Ver.1.02.00284.20261223_22-14-49
- "Fit to your fingers": removed the "stop and brace" (long press / stable burst) step. It now asks for looking, moving forward, dodging, jumping and falling back only. Long press keeps its standard timing, and is lengthened only for players who tap slowly.

Ver.1.02.00283.20261223_21-32-48
- The armor pie chart now fades out toward its center.

Ver.1.02.00282.20261223_21-32-11
- The shield ring now drains the other way round: it empties clockwise from the top. The armor pie is unchanged.

Ver.1.02.00281.20261223_21-20-14
- Prototype: "Fit to your fingers" in Controls. Your partner Shion asks for an action (look around, move forward, dodge, jump, fall back, stop) without naming the gesture, and the way you respond becomes the setting for taps, flicks, swipes and holds.
- It learns flick time, length, speed and tilt, tap wobble and hold time, within safe limits. At the end it compares the standard settings with yours, and you choose whether to apply them.
- Portrait and landscape are tuned separately and saved on the device. You can go back to the standard settings at any time. Nothing changes unless you apply it.

Ver.1.02.00280.20261223_21-16-29
- The shield ring around the armor pie chart is about three times thicker.

Ver.1.02.00279.20261223_20-59-38
- The armor gauge next to your mech is now a pie chart instead of a ring. The shield stays as the outer ring.

Ver.1.02.00278.20261223_20-52-07
- The inside of the shield and armor rings is now deep blue at 30% opacity (it was orange at 80%).

Ver.1.02.00277.20261223_20-45-06
- Motions made in Blender can now be played in the game. Export from the new "BM" tab in Blender, then load the file with the "Blender motion" button in the motion viewer.
- A loaded motion can replace an action in battle (idle, boost, slide, jump, brakes, stable fire, cover, landing, shots, blades). It blends in smoothly and is saved on this device. Only the look changes; hits, muzzle position and movement stay the same.
- Mechs now have elbow, wrist, ankle and toe joints. The normal motions look the same as before.

Ver.1.02.00276.20261223_20-27-44
- Renamed to match the story: "Community" is now "C.A.R.N.E.T." and pilots are now called "actors" (registration, name field and default name).
- The menu button has a short description: the people you have fought.
- The rival in single player is now shown as "NAMELESS ACTOR" instead of "Crow". Saved names and emblems are unchanged.

Ver.1.02.00275.20261223_20-15-02
- New developer tool (tools/blender): exports the current mechs to Blender with the standard Rigify humanoid skeleton, a control rig and all 22 game motions. The game itself has not changed.

Ver.1.02.00274.20261223_20-03-38
- The inside of the shield and armor rings is filled with orange at 80% opacity. The armor percentage is now white so it stays readable.

Ver.1.02.00273.20261223_19-57-49
- The shield and armor rings now trail slightly behind your mech and the camera on a spring, and swing back into place. The connector line stays attached to the mech and stretches.

Ver.1.02.00272.20261223_19-49-34
- New developer tool: HUD editor. Open it from the main menu (Share & more) or from Settings, Dev tab. The game is paused while it is open and the real HUD stays on screen.
- 13 parts can be adjusted: weapons, boost, lock text, mech gauge, compass, action notice, radio, timer, SWAP, name and emblem, top buttons, respawn countdown, killer info. Drag to move, pinch or use the slider to resize, and set the resting opacity between 20% and 80%.
- Portrait and landscape have separate layouts. Parts that switch sides with the playing hand are mirrored.
- Changes are saved on the device and take effect in the game at once. Undo, reset one part, reset all, and copy the values as text.
- The default layout has not changed.

Ver.1.02.00271.20261223_19-47-11
- The shield and armor rings, their connector line and the armor percentage are now always shown at 80% opacity.
- While a value is changing, its ring blinks rapidly with a red glow.

Ver.1.02.00270.20261223_19-42-17
- The shield effect is easier to see: more opaque when hit and while recovering, for both your own mech and opponents.

Ver.1.02.00269.20261223_19-14-54
- New developer tool: effect viewer. Open it from the main menu (Share & more), from Settings, Dev tab, or with the tab at the top of the model and motion viewer.
- Explosions, shots, hits, the shield, and the effects that come with each mech movement (thruster flames and spray, sonic boom, friction sparks, trails). They are produced by the game's own code on flat ground.
- Same free camera, pause, frame step, scrub and copy as the model viewer. Stepping back shows exactly the same picture. Slowest playback is now x0.05.
- Switches for the ground (hard: sparks, earth: dust), the backdrop (dark, bright) and the random shape of the effect.

Ver.1.02.00268.20261223_19-05-41
- The shield and armor gauges moved from above the reticle to a double ring that hangs off your mech on a keyed connector line: the outer ring is the shield, the inner ring is the armor, and the number in the center is the armor in percent.
- The ring appears on the side opposite to the hand you are playing with, and slides over when you switch hands.

Ver.1.02.00267.20261223_18-55-23
- New developer tool: model and motion viewer. Open it from the main menu (Share & more) or from Settings, Dev tab. The game is paused while it is open.
- Shows every mech in the game (player, rival, ground enemies, drone) with 22 motions for Messiahs, 4 for ground enemies and 5 for the drone. Motions run on the same movement values and pose code as the game, including values changed in the parameter editor. World effects such as dust and sparks are not shown; thruster flames are.
- Free camera: one finger orbits, two fingers pan and zoom (mouse: left, right, wheel), plus front / side / back / top buttons.
- Pause, step one frame forward or back (hold to repeat), scrub, slow playback (x0.5, x0.25, x0.1) and loop.
- While paused, drag a joint handle or use the X / Y / Z sliders to pose the model. Poses are kept per frame until the page is reloaded, with undo, mirror to the other side and reset.
- Copy the model name, the motion name, or everything (model, motion, frame and changed joint angles) to the clipboard.

Ver.1.02.00266.20261223_18-31-26
- The shield is a true sphere again (it was stretched vertically). Radius 1.35 m, the same as the mech's hit area, centered on the mech.

Ver.1.02.00265.20261223_18-24-32
- The shield is much smaller (radius 2.5 m to 1.1 m): it now wraps the mech's range of motion, and the gun muzzles stick out through it.
- Because of this, shots that narrowly miss the mech no longer hit the shield. The hit area is the same as the mech's, in and out of cover.

Ver.1.02.00264.20261223_16-43-40
- Two-layer HP for Messiahs (you, the rival and your opponent in versus). Ground enemies and drones are unchanged.
- Ballistic Shield (400): a sphere slightly larger than the mech that takes hits first. Normally invisible; it shows for a moment when hit and while recovering, and changes smoothly from blue to red as it runs out. Recovery starts 4 seconds after the last hit and takes 1.5 seconds from empty to full. Damage beyond what is left of the shield does not reach the armor. While in cover the shield shrinks to the shape of the mech.
- Armor (800, was HP 1000): does not recover; at 0 the mech is destroyed. Direct hits and the blade are multiplied by direction, smoothly from x1 in front through x1.5 at the side to x3 from behind. Explosions and collisions are always x1.
- The blade ignores the shield and hits the armor directly.
- A direct hit from the anti-tank rifle uses the direction multiplier; its blast on others is x1.
- HUD: a thin shield gauge just outside the armor gauge, and a shield bar above the armor bar of a locked Messiah. Damage numbers are light blue on a shield and red on hits from behind.
- All values are in docs/mech-params.md and the parameter editor.

Ver.1.02.00263.20261223_15-57-16
- The armor (HP), boost and reload gauges are thinner again, about half of the previous version.

Ver.1.02.00262.20261223_15-33-10
- The armor (HP), boost and reload gauges are now thinner, a little over half of their former width. They still get slightly thicker while their value changes.

Ver.1.02.00261.20261223_15-31-06
- HUD elements that show a value are now 20% opaque (was 40%) while the value is not changing. They are still 80% opaque while it changes.

Ver.1.02.00260.20261223_15-27-01
- HUD elements that show a value are now all 40% opaque while the value is not changing (it was 24% to 68% depending on the element), and 80% while it changes. This covers the armor, boost and weapon gauges, the armor percentage, the L / R labels, the weapon names, the compass, the out-of-range display (brackets, half diamond, half circle) and aim markers that are waiting to fire.

Ver.1.02.00259.20261223_15-24-29
- HUD elements are now drawn at 80% opacity while the value they show is changing, and return to their normal opacity shortly after it settles. New or stronger for: left / right weapon gauges (also right after firing), the lost part of the armor and boost gauges, the armor percentage at low armor, the weapon name for 1.2 s after a swap, the out-of-range brackets while the distance changes, and the compass while the heading changes.

Ver.1.02.00258.20261223_15-18-06
- The range circles around your mech are now an option and are off by default (Settings, General tab: Range circles). The choice is saved on the device. The button was moved there from the HUD row at the top right. The circle that spreads out right after a weapon swap is still always shown.

Ver.1.02.00257.20261223_15-12-18
- The out-of-range brackets now have a very small triangle. Too far: inside the bracket, pointing inward. Too close: outside the bracket, pointing outward. The brackets start slightly farther from the lock-on circle to make room for it.

Ver.1.02.00256.20261223_15-05-24
- The lock-on circle no longer has its top (11 to 1 o'clock) and bottom (5 to 7 o'clock) parts, so it reads as two separate arcs for the left and right weapon. This applies before and after lock-on. The area where enemies can be locked is unchanged.

Ver.1.02.00255.20261223_14-58-59
- The lock-on circle is now also split by weapon side while locked on: the left half follows the left weapon and the right half the right weapon. The half of a weapon that is out of range turns semi-transparent orange, including its glow.

Ver.1.02.00254.20261223_14-55-19
- New out-of-range display while locked on, judged separately for the left and right weapon. When the target is too close or too far for a weapon, that side's half of the center diamond turns semi-transparent orange, and an orange bracket - "(" for the left arm, ")" for the right arm - appears outside the lock-on circle. The farther the target is from the weapon's range, the farther the bracket moves away from the circle.

Ver.1.02.00253.20261223_14-40-45
- Swapping to a shorter-range weapon now releases the lock-on if the locked target was within reach before the swap and is beyond the maximum range of both arms after it. The view stays where it is. The same target is not locked again by itself; it can be locked once it is in range, after the reticle has been moved off it, or after swapping back to a weapon that reaches it.

Ver.1.02.00252.20261223_14-33-43
- Lock-on now prefers enemies within the range of an equipped weapon (either arm, from its minimum to its maximum range) over enemies that are closer to the reticle but out of range. Among enemies in range, the one closest to the reticle is chosen as before. If no enemy in the reticle is in range, one out of range can still be locked.

Ver.1.02.00251.20261223_14-32-36
- Search range (SEARCH_RANGE) changed from 500 m to 300 m.

Ver.1.02.00250.20261223_14-30-53
- New value: search range (SEARCH_RANGE, 500 m for now). Enemies farther away than this no longer show a frame, a gray diamond or a distance. The locked target and a target being fired at in alert fire are always shown. Lock-on distance is unchanged. The value is in docs/mech-params.md and the in-game parameter editor, and is meant to become an individual I.D.O.L. parameter later.

Ver.1.02.00249.20261223_12-47-10
- Camera shake when your mech is hit is about 1.4 times stronger for every kind of hit (also when you are slammed into an obstacle). It still scales with the impact and lasts the same time. Aiming is not affected.

Ver.1.02.00248.20261223_11-13-28
- Aim markers changed shape from ( ) to < >. The left arm is "<" and the right arm is ">"; when both are on target they frame the red diamond. Colors, the center dot, L / R and the motion are unchanged.

Ver.1.02.00247.20261223_11-11-29
- Aim markers stay solid during recoil (while they are kicked outward and return). They become semi-transparent only after the recoil ends, for example while reloading.

Ver.1.02.00246.20261223_11-01-55
- Cover: while you can fire over your cover, the outline of that cover object is highlighted in green and an angled connector line leads to the label "SHOOT FROM COVER". It fades in and out quickly and disappears as soon as you leave the cover.

Ver.1.02.00245.20261223_10-32-13
- Fix: a long tap sometimes did not lead to Stable Burst Mode. If the finger drifted about 14 px while braking, the hold was silently dropped; this happened most with high speed or when braking in the air. Once the long tap has started, it now lasts until the finger is lifted. Small finger tremor no longer cancels a long tap before it starts.
- Fix: in Stable Burst Mode, an arm did nothing when the main target was out of its range. It now fires at a sub target in range, as it already did when the line of fire was blocked.
- Alert fire no longer restarts aiming because of momentary changes: an arm switches between main and sub targets after the change has lasted 0.25 s, and keeps its current sub target unless another one is at least 8 m closer.

Ver.1.02.00244.20261223_10-06-47
- Startup: the screen is completely black for the first 0.5 seconds, then the notice fades in (0.3 s). The notice accepts a tap once it is fully shown, stays for 3 seconds and fades out to the title as before.

Ver.1.02.00243.20261223_10-04-22
- Startup: the notice screen no longer fades in; it is shown from the first frame and accepts a tap right away. It still stays for 3 seconds and fades out to the title.

Ver.1.02.00242.20261223_10-01-08
- A completed (red) aim marker is now semi-transparent while the weapon cannot fire yet for another reason: out of range, line of fire blocked, reloading, recoil, or lock progress not finished. It becomes solid when every condition is met, stays solid during a burst, and fades back in 0.2 s after the shot. Firing rules are unchanged.

Ver.1.02.00241.20261223_09-57-22
- Aim markers turn red when aiming is complete (after the white flash). While aiming they keep the side colors (left = sky blue, right = orange). If a hit pushes the aim back, the side color returns.

Ver.1.02.00240.20261223_09-52-02
- Aiming display reworked. When a lock-on is made, one marker per arm appears a little away from the red diamond and drifts in with a natural hand sway (breathing, heartbeat, fine tremor). Aiming is complete when the marker reaches the center of the diamond: it flashes white, turns bold and stops swaying. Markers always start at the same distance, so weapons with a shorter aiming time move in faster.
- The two sides can be told apart at a glance: left arm = sky blue, left half of a scope, "L", coming from the left; right arm = orange, right half, "R", coming from the right (same colors as the weapon wheel).
- Being hit pushes the marker back outward smoothly. Recoil still kicks it outward. The same markers are used on sub targets during alert fire. Aiming times and firing rules are unchanged.

Ver.1.02.00239.20261223_09-28-22
- Community map: friends inside a group are now arranged evenly around the center of the circle, with friends of friends evenly spaced outside them. People who know each other sit next to each other as much as possible, and your deepest bonds sit on your side. Names move above or beside the icon when there is no room below.

Ver.1.02.00238.20261223_09-14-47
- Community map: links between groups are easier to read. The bands now run from rim to rim, go around you and other groups, and thin lines lead from the band to the players who actually played each other. The number on a band is the number of pairs. Tap a band to see who played whom.

Ver.1.02.00237.20261223_02-50-42
- VS (local), ad hoc connection: scanning the host's Wi-Fi QR with the in-game "Join" scanner no longer dead-ends with a notice. It opens a "join the Wi-Fi" screen showing the network name and two ways to join: (A, recommended) scan the host's QR with the phone's standard camera app and tap the notification, or (B) tap "Copy password" and paste it in Settings > Wi-Fi > the host's network. The password is copied but never shown. "Joined: scan the invite QR" returns to the same invite scanner
- Host side: a note above "Next (show the invite QR)" asks to press it only after the other player has joined the Wi-Fi (an invite made before that may lack a route the guest can use)
- Other scanners (e.g. the host reading the reply QR) still show the short Wi-Fi notice and keep scanning
- tests/smoke.js: section 51 updated (Wi-Fi QR in the join scanner opens the join screen, password not shown, copy available, WIFI: escapes parsed, then the invite QR is read)

Ver.1.02.00236.20261223_02-43-29
- Emblem editor: create your own emblem by layering up to 16 parts (54 parts, 16 colors) from the pilot registration window. Drag to move, two fingers to resize and rotate, sliders for fine adjustment, mirror copy, undo and random. The emblem is stored as numbers, not an image, so it fits in the signed player card. Loading image files is intentionally not supported.
- You can hide the emblem of a specific player: from the community map / list details, or from the ready screen of Local VS. A neutral mark is shown instead. The setting stays on your device and is not sent to anyone.

Ver.1.02.00235.20261223_02-27-47
- Community map: new layout. Players are grouped into separate "islands" by who plays with whom, instead of being lined up on rings (which turned into one big circle with many players). Islands with your deepest bonds are closest to you.
- Matches between groups are drawn as one band between the islands: thicker = stronger ties, color = the most common relationship. Lines from you are fainter for shallow bonds. Selecting a player shows that player's individual lines.
- Names that would cover other players' icons are hidden until you zoom in, and the header and buttons stay readable when the map is zoomed.

Ver.1.02.00234.20261223_02-16-33
- Community map: friends of friends who have played each other are now connected even when you know them through different friends. Groups gather into visible clusters, and the lines between clusters show how groups are linked.
- The ID of a player the receiver may not know is sent only as a salted hash that changes every time; it can be matched only by someone who already observes that player, and is discarded otherwise.

Ver.1.02.00233.20261223_02-07-04
- Community: bond levels are removed. The bond is now shown only by the line thickness and the distance from the center, which change continuously. The list and the details show the same line instead of "Lv".

Ver.1.02.00232.20261223_02-03-34
- Community: bond Lv5 now needs 500 points instead of 300, so that only the deepest bonds reach it.

Ver.1.02.00231.20261223_01-53-56
- Community simulation: fictional players now meet for a day and play 3-10 matches in a row with mostly the same members (before, every match was on a different day, so bonds grew too fast). "1 match" plays one match; "Play a day" plays the rest of the day at once.

Ver.1.02.00230.20261223_01-44-11
- Community: new player list (Map / List switch at the top). Shows each observed player's name, mech, record, relationship and bond (or who they are known through) and last update date. Sort by bond, update or name; filter by met / friends of friends / changes from the last match; search by name or mech. Tap a row for details and "Show on map".
- "Play a match" also works while the list is open: new, played and updated players are marked, so the merge can be followed.

Ver.1.02.00229.20261223_01-27-04
- Community: the range is now limited to friends of friends. Players beyond that are no longer shown, and data about them is no longer sent or stored (the unnamed points and lines are removed).
- Community map: the "farthest player" number is replaced by the number of players met and the number of friends of friends.

Ver.1.02.00228.20261223_01-18-51
- Community map: the background rings are true circles, and the outermost ring always fits on screen.
- Community map: players who know each other directly are placed close together, and players who do not are spread around the circle. Existing points keep their direction as much as possible between matches.
- Community map: less empty space above the title in the iPhone home screen app.

Ver.1.02.00227.20261223_01-03-43
- Local VS: QR codes could not be read. The in-game scanner used to silently ignore anything that was not a VS code; a Wi-Fi QR (shown by a host using the ad hoc connection) now gets a message to scan it with the phone's own camera app first, then the host's invite QR here. Other QRs get "this is not a VS invite or reply QR". Scanning continues in both cases.
- Invite and reply QRs use error correction L instead of M (fewer, larger modules) and are shown larger (up to 320 px / 84% of the width).
- The camera asks for 1920x1080 (the default was often 640x480). Frames are read alternately as a whole and as the center 70% square in more detail, with an inverted-colors attempt every third frame; photos try all of these. The scan view shows a centered guide frame and a hint (about 20-30 cm away).
- In a browser comparison with simulated camera frames (QR 22-60% of the frame height, tilted, blurred), the old reading missed about 1 in 4 small tilted codes and the new reading read all of them. Very small, out-of-focus codes still fail either way.
- tests/smoke.js: new section 51 (fake camera: a Wi-Fi QR shows the guidance and is not taken as an invite, then a small, tilted, blurred invite QR is read).

Ver.1.02.00226.20261223_00-43-25
- New "Community" button in the main menu: a prototype of the community map. You are at the center; players you met, friends of friends, and unnamed players beyond them spread out in rings. Line thickness is the bond, color is the relationship (comrade / rival / mixed) and brightness is how recently you met. "Play a match" simulates a match and the list exchange with fictional players, and "Replay growth" replays how the community spread. Tap a point for details.
- Social data foundation: player ID with a signing key, signed player cards, per-pair contact records, merging, bond and relationship calculation, first-observed dates, and export/import functions. Not connected to Local VS yet.

Ver.1.02.00225.20261222_15-46-11
- Hotspot screen: once the join QR is shown, the steps and the name/password fields are hidden; a "Change network name and password" button brings them back (the password must be re-entered).
- The hotspot option is renamed "Ad hoc connection (this phone is the host)", and the network name label reads "Network name (device name)".

Ver.1.02.00224.20261222_15-37-08
- Hotspot connection: the password is no longer displayed (the guest joins by scanning the Wi-Fi QR with the standard camera, no typing needed). The password field is masked. Warning and join texts updated.

Ver.1.02.00223.20261222_15-20-44
- Local VS: on a phone, the host first chooses "Connect via this phone's hotspot" or "Connect on the same Wi-Fi". The hotspot option asks for confirmation with a warning that the password will be visible, then shows the steps to turn the hotspot on (iPhone / Android), fields for the network name and password, a large display of both and a Wi-Fi join QR the other player can scan with the camera. A web page cannot turn the hotspot on or check it, so the player turns it on in Settings. Only the network name is remembered; the password is cleared.

Ver.1.02.00222.20261222_15-11-55
- Local VS: every effect caused by the opponent's actions is now shown on both devices. The rival / opponent mech now has working thruster flames, jet spray, thrust "kick", sonic booms, arm recoil, blade glow and melee swing (also for the AI rival). Snapshots carry the visual state (Stable Burst phase, cover, retro thrust, melee swing, thrust kick serial/strength/direction; 57 bytes per snapshot), so the client sees the opponent's anchors, alert stance, cover pose and boosts. Crash effects of your own mech are sent to the other device.

Ver.1.02.00221.20261222_14-58-56
- Local VS fix: HP in snapshots is rounded up, so a mech that is still alive with a fractional HP below 0.5 (area blast falloff, crash damage) no longer shows HP 0 on the client.
- The armor percentage never shows 0.00% while HP is above zero (minimum 0.01%).

Ver.1.02.00220.20261222_14-31-50
- Local VS: the host can turn on "Record network log" in the ready screen. Both devices then record every action timing in ms (frames, commands queued/executed, sends/receives, replayed shots, damage, kills, respawns, client corrections, extrapolation, RTT/clock offset). Nothing is shown on screen; a "📋 LOG" button at the top right copies the last 30 s of both devices' logs, merged on the host clock, to the clipboard.

Ver.1.02.00219.20261222_14-10-07
- Fixed an animate loop error in the rival mech update (a speed variable removed in 1.02.00218 was still used for its trails).

Ver.1.02.00218.20261222_14-02-51
- Heel anchor impact effect now stays visible: the starburst lasts 0.1 s, the white-hot streaks live 0.2-0.4 s, and two follow-up spark bursts come 0.05 s apart.
- Removed the walking stride swing while the mech merely slides on inertia (legs no longer flutter back and forth).
- Ground boost / high-speed pose: knees bend slightly instead of the shins bending forward (the left foot no longer sticks out forward). Same for the rival mech.

Ver.1.02.00217.20261222_13-52-37
- Alert fire entry: each foot (left, then right) is lifted high with the weight shifted to the other side, swung out past shoulder width and stamped down; the pelvis dips from the impact and dust puffs up.
- Heel anchor impact effect is bigger and sharper: a sharp starburst flash and long white-hot streaks flying out along the ground.
- The entry motion now takes about 0.6 s (visual only; the mode and firing timing are unchanged).

Ver.1.02.00216.20261222_13-46-36
- Messiah half stance (outside alert fire) now weakens as forward/backward speed grows, and is gone at HALF_STANCE_FADE_SPEED (20 m/s).
- Ground lateral braking: when sliding sideways and slowing down, the mech banks away from the slide like a ski hockey stop (feet drawn together, inside knee bent deep, feet stay on the ground). Tunable in docs/mech-params.md (BRAKE_BANK_MAX, BRAKE_BANK_FULL_DECEL). Visual only.

Ver.1.02.00215.20261222_13-38-12
- Alert fire entry motion: left foot opens to shoulder width, then right foot, then the pelvis lowers while the heel anchors deploy; small sparks fly from the ground when the anchors bite.
- Alert fire stance (shoulder width, anchors, lowered pelvis) is released the moment the mech is destroyed.

Ver.1.02.00214
- Messiah stance reworked: shoulder-width feet only in alert fire (Stable Burst Mode anchored). Otherwise on the ground the feet are slightly narrower and the mech always stands slightly bladed (lower body turned right, left foot forward; upper body still faces the aim; fixed regardless of the landscape handedness setting).
- In the air, the legs now react to the strength and direction of inertia: they trail behind when moving forward, swing forward when moving backward, flow to the opposite side when drifting sideways (with a slight body bank), tuck up while rising and spread to brace while falling. Visual only.

Ver.1.02.00213
- Messiah mechs (yours and the rival's) now stand with feet at shoulder width in every motion: thighs angled outward, shins brought back nearer vertical, pelvis lowered so the feet stay on the ground. Visual only.

Ver.1.02.00212
- Startup screens: taps are accepted only after each screen has fully faded in (notice 0.3 s, title 0.6 s), so rapid tapping no longer makes the title flash in and out as if the transition replayed.

Ver.1.02.00211
- Alert fire range marker: its dashes and tick marks now rotate continuously at a constant speed.
- Stable Burst Mode no longer zooms the camera (over-the-shoulder zoom) when entering alert fire; the zoom remains only in cover.

Ver.1.02.00210
- Alert fire: on entering, the alert range ring grows from the lock-on ring (46 px) to its full size (138 px) over 0.35 s.
- While no main target is locked in alert fire, the alert range becomes the lock-on capture range: its ring gets the same glow as the lock-on ring, and the reticle's lock-on ring loses its glow. Once locked, the ring returns to the dashed, glowless look.

Ver.1.02.00209
- Stable Burst Mode / cover no longer fire at a locked main target beyond the weapon's max range (the out-of-range firing rule is removed). The OUT OF RANGE display is unchanged.

Ver.1.02.00208
- Alert fire: sub-targets beyond the weapon's max range are no longer fired at (even in Stable Burst Mode), and among valid sub-targets the one closest to your mech is chosen first.

Ver.1.02.00207
- Stable Burst Mode: alert fire. While anchored, an alert-fire range (3x the lock-on capture radius, dashed ring around the reticle) is shown. Enemies inside it other than the main target become sub-targets with their own corner-bracket markers and distances. If an arm has no clear line of fire to the main target, it fires at the nearest sub-target in range with a clear line instead; switching targets restarts the aim-in time from zero. While firing at a sub-target, the main target's diamond turns orange and semi-transparent and the attacked sub-target's marker turns red (with that arm's aim chevron).

Ver.1.02.00206
- Crash damage for all units (you, the rival, ground mechs, drones): when at least half of the current horizontal momentum comes from outside (hits, blasts) rather than your own movement, hitting an obstacle or the map wall at 12 m/s or more deals damage scaled by speed (40 + 8 per m/s over 12) and plays a violent destruction effect at the contact surface (sparks, wall debris, dust, shock ring). Landings are excluded. Tunable in the parameter editor (CRASH_*).
- Removed the no-lock (manual) firing from Stable Burst Mode / cover: weapons fire only at a locked target. The MANUAL FIRE display and its texts are gone.

Ver.1.02.00205
- Mechs (yours and the rival's) now bend their knees when stepping up/down ledges (scaled by step height) and when landing from a height (scaled by fall speed, 8-30 m/s), then straighten over CROUCH_RECOVER_TIME (0.35 s at full bend). Visual only. Tunable in the parameter editor.

Ver.1.02.00204
- Stepping up/down ledges: the mech model (yours and the rival's) now rises/drops smoothly over STEP_LIFT_TIME (0.12 s) instead of snapping. Visual only: position, hit detection and muzzle positions are unchanged. Tunable in the parameter editor.

Ver.1.02.00203
- Fixed the "reinstall the Home Screen icon" notice appearing by mistake after rotating between portrait and landscape. The old-icon check now runs only once at launch in portrait (or on the first switch to portrait), needs two stable readings 0.5 s apart, and never opens the notice during battle.

Ver.1.02.00202
- Camera: sudden position jumps not caused by velocity (stepping up ledges, wall push-out, the camera floor lift) are absorbed by a critically damped spring (vertical 0.25 s, horizontal 0.12 s, max 1.5 m). Visual only: applied just for rendering, camera direction unchanged, so aiming, sync and the behavior fingerprint are unaffected. Tunable in the parameter editor (CAM_JUMP_*).

Ver.1.02.00201
- Landscape killer camera: the killer is framed larger (about 78% of the screen height when fully zoomed) and closer to the center, overlapping the UI if needed for impact.

Ver.1.02.00200
- Respawn screen: the countdown digits are scaled to the same width as "-ENGAGE READY-" (both orientations).
- Portrait: the ENGAGE READY block moves above the action notice so it no longer covers the killer.
- Landscape: the KILLED BY info is 1.5x larger and centered in the right half (emblem left, text left-aligned); the killer is framed in the center of the left half.

Ver.1.02.00199
- Respawn screen (landscape): ENGAGE READY and the countdown move to the top left, the KILLED BY info to the top right (below the top-right buttons); the killer is framed in the open area below. The SWAP button is hidden while the respawn screen is shown (both orientations).

Ver.1.02.00198
- Respawn screen layout unified for portrait and landscape: ENGAGE READY sits right below the action notice; in landscape the KILLED BY info moves to the bottom center (SWAP and your name are at the sides), so the killer is framed in the gap between them.

Ver.1.02.00197
- Respawn screen now appears 1 s after your mech explodes (explosion 2 s after destruction), then counts down 3 s; respawn is 6 s after destruction (rival too).
- Killer camera: the killer is framed between the ENGAGE READY countdown and the KILLED BY info (centered in that gap, camera backs off so it fits).
- Obstacles between the killer camera and the killer turn semi-transparent.

Ver.1.02.00196
- Killer camera: the killer's weapon is shown by name only (no "Finisher:" prefix), and the camera now aims at the vertical middle of the killer's model so it sits at the screen's vertical center.

Ver.1.02.00195
- Removed the lock-on distance below the reticle circle (the same distance is already shown under the target frame). The MANUAL / CAPTURING tags still appear there.

Ver.1.02.00194
- Title screen: the logo is now a single white line "BALLISTIC MESSIAH" in the standard UI font; logo mark removed.
- The action notice (e.g. "Altitude 10 m: controls online") is always shown (no longer hidden while the HUD is minimized) and sits above the reticle, where the lock-on distance used to be.
- Lock-on distance moved to just below the outer edge of the central reticle circle.

Ver.1.02.00193
- New startup flow: a notice screen (#050505 background, header "注意" in #FFCC88, prototype / do-not-distribute message) fades in over 0.3 s and fades out after 3 s or on tap; then the title screen fades in with the BALLISTIC MESSIAH logo, a slowly blinking "TAP TO START" and the version at the in-game position; tapping fades out to the main menu. Shown only at launch; the main menu keeps loading in the background.

Ver.1.02.00192
- Main menu tidied: removed the "MAIN MENU" title; play modes in a 2x2 grid with shorter descriptions; Pilot registration and Controls side by side; Add to Home Screen, share QR, network test QR and error log moved under a "Share & more" toggle.

Ver.1.02.00191
- Parameter editor: new "Texts" tab. Every screen text in docs/texts.md (ja / en) can be edited in-game by section or search; changes apply at once, are saved on the device, and are included in "Export tables" in the docs/texts.md format. Warns about text that would stop the build (vertical bar, empty, placeholder mismatch, call text length).
- Text edits stay active during online VS (they only affect your own screen).

Ver.1.02.00190
- Removed enemy unit names from the HUD (reticle, lock label, toasts).
- Enemy Messiah info: when locking on a Messiah (rival / other player), its emblem, pilot name and Messiah name appear next to the model with an elbow connector at 80% opacity.
- "-LOCK ON-" (red) appears on the target at lock-on; kills now show "-TARGET NEUTRALIZED-" (teal) instead of "DESTROYED!".
- City stage weather: overcast night / dusk / day, chosen in the main menu before battle; synced to the host in network VS.
- Respawn: 3-second wait with "-ENGAGE READY-" and a countdown. If killed by a Messiah, a dramatic camera shows the killer from the front with its pilot, Messiah name, emblem and finishing weapon.

BallisticMessiah リリースノート
================================
更新のたびに、一番上へ新しいバージョンを追記します（形式は README.md の「ルール」を参照）。
画面に出るバージョン表記は index.html の #buildVersionFooter（メインメニューにも同じ値を表示）。
ベースライン: BallisticMessiah_Prototype_202612181311_3.html

[Ver.1.02.00189.20261222_01-53-05]
- Online VS: shots are now decided only by the device that controls the mech, then replayed on the other device, so grenades land at the same time and place on both screens (and bullets fly the same). Before, each device decided on its own when the opponent fired (lock timing, line of fire), so shots and grenade impacts drifted apart or were missing
  - When you fire, the muzzle position and every bullet direction (all shotgun pellets) are sent; for a grenade, its start and impact points. Each message carries the sender's clock time
  - The receiving device no longer fires the opponent's guns by itself. It re-fires the received shots with exactly those positions/directions and advances them by the time the message took to arrive (up to 0.15 s), so impacts line up. Blade attacks still come through the TAP command as before
  - Round-trip time and the clock difference between the two devices are measured with a ping every second (netMatch.rttMs / clockOffsetMs)
  - HP is still decided by the host
- Test item 40 rewritten (both sides fire GR and AR at each other: same number of shots and same impact points on both pages, impact times within 0.05 s, shots sent = shots received, HP agrees)

[Ver.1.02.00188.20261222_01-35-49]
- Fix (online VS): the guest's GR grenades did not appear on the host's screen (and never exploded there). On the host the guest's mech is the rival, and its GR line-of-fire check was done as a straight bullet path, so any obstacle between the two mechs (e.g. waist-high cover) made it "unable to fire" and the host never launched the grenade. Grenades from the rival / opponent are now checked along the real arc, like the local player's, so the host launches them and they explode and deal damage there. The same applies to the host's grenades on the guest's screen and to the single-player rival
- Test item 40 (two pages: guest fires GR, host shows the grenade and explosion and takes damage)

[Ver.1.02.00187.20261222_01-23-14]
- Fix: the explosion fireball was hard to see. Its sprites were drawn before the blast dust (render order) so the grey dust covered them, and since the sprites sit at the blast centre they were also hidden by the target mech, debris and ground in front. The fireball now draws after the dust and each layer is moved toward the camera by its radius (with its size compensated), like the near surface of a sphere
- Fix (online VS and single-player rival): explosions from the opponent's shots were never drawn. Only the local player's ATR rounds exploded; the rival's / opponent's ATR rounds just disappeared, and their GR was fired as a plain bullet. Now the opponent's ATR rounds explode on impact and deal blast damage to you (falloff to 55% at the edge), and their GR is a real arcing grenade with the danger marker that explodes and damages you (impact scale 0.25, same as yours). In online VS the host still decides HP; the guest now sees the same explosions
- Test item 39

[Ver.1.02.00186.20261222_00-57-14]
- Explosions now light up their surroundings: 2 point lights are always in the scene (intensity 0 while idle, no shadows) so adding light never forces shaders to be rebuilt mid-game. Each explosion takes a free light (or the oldest) that flashes up within 0.03 s and cools from white-hot to orange-red as it fades over 0.6 s; reach is 5x the blast radius (at least 24 m). A soft additive glow disc is also drawn on the ground under the blast (no light cost)
- Dev tab: "💡 Explosion light: ON/OFF" removes the two lights from the scene for performance comparison on device (saved on this device). Turning it on or off rebuilds shaders once at that moment
- Explosion fireballs are now soft-edged sprites (same look as the 00181 gradient) instead of a custom ShaderMaterial. In the cloud test environment that shader occasionally failed to link on the first explosion
- Explosion materials are compiled at load time so the first explosion does not hitch
- Test item 38; fingerprint updated (particle counts only)

[Ver.1.02.00185.20261221_23-49-34]
- In-game Settings (⚙) reorganised into tabs so it no longer runs off the bottom of the screen: General (120-second mode record / High scores / Menu, Controls), Handling (swipe sensitivity, ground inertia, boost thrust, camera distance, spring camera, reset all), Battle (enemy attacks, rival, weapon specs, battle area, mech frame), Dev (parameter editor, comms debug, enemy invincibility). The old "Developer ▸" fold-out is gone. The last tab used stays selected when Settings is reopened
- The Settings panel height is now fitted to the real visible area below it (measured from where it opens, using visualViewport, not vh which is too tall on iPhone home-screen apps). Anything longer scrolls inside the panel, with the tab row pinned at the top. Re-fitted on resize and rotation
- Tests 27 and 35 updated

[Ver.1.02.00184.20261221_23-41-47]
- Fix: the muzzle flash was almost never visible. It aged inside the same simulation step it was fired in, so by the time the frame was drawn it had already faded (AR to about 10% brightness), and when a frame ran two simulation steps (frame drops, 30 fps phones) it disappeared before ever being drawn. Its lifetime now starts counting only after it has been drawn once (markMuzzleFlashesRendered right after renderer.render), so the first drawn frame always shows it at full size and brightness. The muzzle streaks likewise keep their lifetime until first drawn

[Ver.1.02.00183.20261221_23-12-01]
- Muzzle flash doubled in size: the star burst and the forward flame tongue are now 2x (MUZZLE_FLASH_SCALE in js/game/07-ground-friction.js). Duration, brightness and streaks are unchanged, and it still scales with the shot's impact force

[Ver.1.02.00182.20261221_23-05-46]
- Muzzle flash reworked into a sharp, instant ignition: a star-shaped burst (white-hot core with pointed rays fading to yellow and orange), a flame tongue that shoots forward along the barrel, and a few short streaks that fly straight out. Nothing falls under gravity any more (the streaks ignore gravity and drag, and their tails never stretch back behind the muzzle). It is brightest and largest on the first frame and gone within 1-2 frames (about 0.025 s for AR, 0.04 s for ATR). Size, tongue length and streak count still scale with the shot's impact force
- Removed the weapon-coloured square particles that were thrown out at the muzzle on every shot with recoil kick (AR, GR, SG, ATR) and fell under gravity
- Fingerprint updated (particle counts only)

[Ver.1.02.00181.20261221_22-56-48]
- Smoother explosion fire gradient: the three fireball layers now use a soft-edged shader. Each layer goes from a hot centre colour to an edge colour and fades smoothly to transparent towards its silhouette (outer: orange to dark red, middle: yellow-orange to orange, core: white to pale yellow), so the layers blend without visible steps (makeAreaFireMat in js/game/07b-area-explosion.js)
- Brighter bullets and bullet trails: the core is whitened more (player/rival weapons 0.55 -> 0.75, enemy shots 0.25 -> 0.42), the glow layer is stronger (opacity 0.42 -> 0.78) and a wide soft halo layer was added. Bullet trails are now additive (glowing) with higher opacity (0.26 -> 0.62, enemy 0.28 -> 0.55) and a slightly whitened colour. Grenade shells get the same brighter body
- Fingerprint updated (particle counts only)

[Ver.1.02.00180.20261221_22-50-07]
- Explosions now have a sonic boom: a spherical shock wave races out from the blast faster than the fireball (to 2.6x the blast radius in 0.3 s), drawn as a camera-facing white/pale blue ring (same ring pattern as the thruster sonic boom) with a fainter inner ring slightly behind (js/game/07b-area-explosion.js)
- New muzzle flash for every solid-projectile shot (player, rival, ground enemy mechs, drones): a white-hot flash coloured on the flame temperature scale (white centre fading to yellow and orange) plus a short forward plume and bright streaks. Its size, length and number of streaks scale with the shot's impact force (strength = sqrt(impact / 19), so ATR is the biggest), and it is visible only for an instant (about 0.04 s for AR, 0.055 s for ATR). Replaces the weapon-coloured square particles at the muzzle (spawnMuzzleFlash in js/game/07-ground-friction.js). Grenade launches are unchanged
- Catapult launch now checks the flight path 50 m ahead (horizontal) of the launch point, including the sides of the mech, for obstacles before launching. If blocked, it re-rolls the launch point up to 3 times (circular map: new random point on the rim; square map: shift along the same edge). If every candidate is blocked, it launches from the one with the longest clear distance
- Fingerprint updated (particle counts only)
- Test item 37

[Ver.1.02.00179.20261221_22-38-42]
- Fix: when a mech was destroyed, its thruster flames, jet sprays and vapor trails froze in place. They now keep updating and die out (thrust stops at destruction; the flames fade at the normal fall-off rate)
- From destruction until the wreck explodes, mechs (player, rival, ground enemy mechs) now collapse onto one knee and hang their heads: the legs give way (about 0.5 s, with a small bounce as the knee hits the ground), then the upper body slumps forward, the arms hang limp with the guns drooping and the head drops. The kneeling side alternates between wrecks. In the air the collapse progresses slowly. Visual only (js/game/05-mech-rig.js applyWreckCollapsePose / clearWreckCollapsePose)
- New bone "head" in the mech rig (VANGUARD: head; IRONCLAD: sensor nose). docs/rig-spec.md updated
- Fingerprint updated (particle counts only, from the new bone object)
- Test item 36

[Ver.1.02.00178.20261221_22-23-28]
- New developer tool "Parameter editor" (Settings > Developer > 🛠 Parameter editor): change weapon numbers (docs/weapons.md) and mech movement numbers on the spot. Changes apply immediately and are saved on this device (localStorage bm.paramOverrides.v1, differences only). "Export tables" outputs the changed rows in the docs table format plus a list of changes. Changed items are highlighted with their default value and a reset button. During online VS both devices use the docs values and the editor is locked (js/21-param-editor.js)
- Mech movement numbers moved out of the code into docs/mech-params.md (generated js/06b-mech-params-data.js, read as MECH_PARAMS): boost / slide / jump / brake / back speeds and boost costs, gravity and drag, boost gauge recovery, stable burst and cover constants. Values unchanged (behaviour fingerprint unchanged)
- build.py also outputs WEAPON_PARAM_LABELS (labels of the weapon table) for the editor
- Catapult launch now uses the mech gravity and air drag from MECH_PARAMS (same values as before)
- Test item 35 (parameter editor)

[Ver.1.02.00177.20261221_22-07-20]
- New main menu mode "VS (local)": two phones on the same Wi-Fi (or the host's tethering) connect by scanning each other's QR codes (no server) and play 1 vs 1. Host: "Host (show QR)", then scan the reply QR. Guest: "Join (scan QR)", then show the reply QR. When connected, the host presses "Start battle". QR reading uses the camera or "Read from photo" (js/20-net-link.js, js/lib/jsQR.js)
- Match sync is host-authoritative (js/game/15b-net-match.js). Both phones start the same DUEL match from the host's seed; on each phone you are your own mech and the other player is the rival mech (its AI is switched off)
  - Guest -> host: TAP / FLICK / RETRO / EQUIP commands batched once per frame on the reliable channel, each batch led by the mech's absolute facing and lock-on state; when there are no commands, facing and lock-on go every 1/30 s on the unreliable channel (8 bytes). Aim rotation deltas are not sent, because lock-on camera tracking changes the facing without commands
  - Host -> guest: 20 Hz snapshot of both mechs (position 1/64 m, velocity 1/128 m/s, facing, pitch, HP, flags, state, boost, weapons) packed into 22 bytes per mech, 47 bytes per packet
  - Guest: the other player is interpolated 80 ms behind (extrapolated by velocity up to 150 ms when a snapshot is late); your own mech moves immediately on your input (prediction) and is snapped to the host position when off by more than 4 m, otherwise nudged 25% per snapshot
  - HP, kills and respawns are decided by the host. On the guest, hits still show sparks and shake but no longer reduce HP (damageEnemy / damagePlayer); destruction and respawn follow the host's flags (new onEnemyHpDepleted / destroyPlayerMech, split out of the damage functions)
  - Measured in the two-page test: host sends about 0.9 KB/s, guest about 0.23 KB/s
  - Returning to the main menu ends the match on both phones; a lost connection returns to the menu with a notice
- Behavior fingerprint unchanged (single-player game values identical)
- tests/smoke.js: new section 34 (two pages connect through the menu and QR contents, start the match, same placement, the guest's boost and facing reach the host, HP decided by the host, kill and respawn synced, traffic size, leaving returns both to the menu)

[Ver.1.02.00176.20261221_21-48-35]
- Network test page: connection info is now exchanged by QR code only (camera, or "Read from photo"). The digit code under the QR (96-125 digits), the manual code entry field and the copy/paste boxes are removed
- The ICE ufrag/pwd replacement (bmSetLocalWithDerivedIce), which existed only to shorten the digit code, is removed; the QR carries the browser's own values
- Candidates that other devices cannot reach (192.0.0.x used inside iPhones for mobile data, 169.254.x.x, 127.x, ::1, fe80:) are left out of the QR, making it a little smaller. If no other candidate exists they are kept
- tests/smoke.js: section 30 rewritten (no digit code or paste UI remains; two pages connect by reading each other's QR back with jsQR; unreachable candidates are dropped)

[Ver.1.02.00175.20261221_21-40-22]
- Preparation for replacing the box models with Blender models (and later UE5). New docs/rig-spec.md: gameplay sizes vs visuals, coordinate systems and units (three.js / Blender / UE5), bone names, sockets and material slots
- Gameplay no longer measures the visual model: the size used for the wreck explosion damage radius is now a fixed value per frame (MECH_BOUND_RADIUS: VANGUARD 2.37 m, IRONCLAD 2.45 m) and for drones (DRONE_BOUND_RADIUS 1.72 m), the same values that were measured from the box models until now. Swapping models will no longer change explosion damage. The shot origin offsets are now named constants (MUZZLE_SIDE_OFFSET / MUZZLE_UP_OFFSET / MUZZLE_FWD_OFFSET in js/game/09-player-camera.js), still independent of the model
- Rig parts now carry bone names modeled on the UE5 standard humanoid skeleton (root, pelvis, spine_01, thigh_l/r, calf_l/r, upperarm_l/r, plus wing_l/r on VANGUARD), and every rig has a named socket map (rig.sockets: core, muzzle, blade, back/shoulder/calf thrusters, heel anchors, trail points). The vapor trails now look up their start points by socket name
- Behavior fingerprint updated: only visual particle counts changed (new marker objects take random numbers for their IDs); positions, HP and all other game values are identical
- tests/smoke.js: new section 33 (all bones and sockets exist on both frames, socket positions follow the spec, sizes are fixed even if the visual model changes, values match the previous measurements)

[Ver.1.02.00174.20261221_21-03-21]
- Network test page, after the first real-device test (two iPhones, iOS 18.7 Safari: connected, round trip 12.5 ms average / 32 ms at 95%, jitter 8.4 ms, no loss; Safari also accepted the shortened ICE values):
  - The connected route no longer shows "undefined ⇄ undefined". Safari does not reveal candidate addresses in its statistics, so the route now shows the address when available, otherwise the candidate type (host, prflx, ...) and port; it also retries for up to about 1.5 s right after connecting (readRoute)
  - Digit code: the iPhone offered 192.0.0.2, an address used only inside the phone for mobile data (464XLAT) that other devices cannot reach, and the digit code picked it. Such addresses (192.0.0.x, 169.254.x.x, 127.x) are now skipped, and global IPv6 addresses are supported. Order: private IPv4, then global IPv6, then mDNS name, then other IPv4. An IPv6 code is 125 digits
  - Digit code header reorganized to make room for the IPv6 type (setup now takes 1 bit, since an invite is always actpass). Codes from 00168-00173 cannot be read by this version (both phones need to reload)
- tests/smoke.js: section 30 now also checks the iPhone case (192.0.0.2 + IPv6 picks the IPv6 and decodes back with slot and setup) and that a private IPv4 is preferred

[Ver.1.02.00173.20261221_20-49-19]
- Drone machine gun, corrected per request: the rate of fire within a burst is back to 0.08 s between rounds (00172 had slowed it to 0.16 s). Instead, the pause after each burst is doubled (DRONE_MG_PAUSE 1.3-2.2 s -> 2.6-4.4 s), so bursts come about half as often. Rounds per burst stay at 7 (from 00172)
- A burst is now 7 rounds over about 0.56 s, then 2.6-4.4 s of rest (before 00172: 14 rounds over about 1.1 s, then 1.3-2.2 s)
- Behavior fingerprint updated (fewer drone hits than before 00172, e.g. HP at the end of the idle-combat check 257 -> 547)

[Ver.1.02.00172.20261221_20-43-42]
- Drone machine gun toned down: half as many rounds per burst (DRONE_MG_BURST 14 -> 7) and half the rate of fire (DRONE_MG_INTERVAL 0.08 s -> 0.16 s between rounds, i.e. 12.5 -> 6.25 rounds/s). A burst still lasts about 1.1 s; the pause between bursts (1.3-2.2 s) and the damage per round (8) are unchanged, so drone damage over time is roughly halved
- Behavior fingerprint updated (game values changed as intended: the player takes fewer drone hits, e.g. HP at the end of the idle-combat check 257 -> 516, and positions shift slightly after hits)

[Ver.1.02.00171.20261221_20-11-39]
- Calf thrusters moved from the outer side of each shin to directly behind the calf, centered left-right, just behind the calf armor (both frame designs; addCalfThrusters / addSideThruster kind 'calf' in js/game/05-mech-rig.js)
- Because they now sit behind the leg, they fire backward and downward instead of forward/outward, so the flame never goes through the leg: they light up with forward boosts (exhaust backward) and with jumps and other upward thrust (exhaust downward). They never point forward (at least THRUSTER_CALF_MIN_BACK backward) and turn at most THRUSTER_CALF_MAX_SIDE to the sides (js/game/14-simulation.js). The shoulder thrusters are unchanged
- Visual only: the behavior fingerprint was updated because only the particle counts changed (positions, HP, kills and all other game values are identical)
- tests/smoke.js: new section 32 (calf thrusters centered behind the calf on both frames, dark when idle, lit and pointing backward during a forward boost)

[Ver.1.02.00170.20261221_20-05-16]
- Main menu > Network test page QR: the URL under the QR code is now a link, so tapping or clicking it opens the network test page on this device (a short hint below says so). The game QR window keeps its URL as plain text
- Network test page: new "← Back to game" link at the top, since the Home Screen app has no browser back button

[Ver.1.02.00169.20261221_19-42-30]
- Network test page (tools/net-spike/): on a desktop PC (Windows, Mac or Linux) with a camera connected, the invite QR screen now shows "📷 Read with camera (desktop PC)". It opens the PC's webcam so the reply QR on the phone can simply be held up to it. The preview is mirrored like a mirror (easier to aim with a front-facing webcam), a higher resolution is requested, and a camera picker appears when there are two or more cameras. Phones do not show the button. A desktop PC joining as a client also uses this webcam mode to read the invite QR
- The camera needs a secure page (https or localhost), so it works on the public GitHub Pages copy
- tests/smoke.js: new section 31 (a fake webcam showing a reply QR: the PC button appears, the QR is read and applied, the preview is mirrored, and phones do not get the button). Test asset: tests/assets/fake-answer-qr.png

[Ver.1.02.00168.20261221_19-33-31]
- Main menu: pressing Test Mode now opens a small window before the battle. Choose enemy attacks (on / off) and which enemies appear: rival only, everything but the rival (the previous test mode, and the default), or everything. Press Launch to start, or Cancel to go back. The choice is remembered on this device (localStorage bm.testBattle.v1) and also updates the Enemy attack and Rival buttons in the settings panel (applyEnemyOptions in js/game/16-app-ui.js; testRivalOnly in js/game/11e-rival.js). Restarting the test battle keeps the same enemies
- 120-second mode and 1VS1 started from the menu always use the standard setup (enemy attacks on, no extra rival), so test settings do not carry over into scored play
- Network test page (tools/net-spike/): every invite and reply screen now also shows a digits-only code under the QR, for when a camera cannot be used. The other phone types it into the input on the scan screen (spaces optional; a live digit count helps), and a 2-digit check (ISO 7064 mod 97) catches typos before connecting. Pasting the old BM1 text still works
- The digit code holds only what a serverless connection needs: the DTLS certificate fingerprint (32 bytes) and one connection candidate (an mDNS name when the camera was not allowed, otherwise a private IPv4 address and port). The ICE username/password are replaced with values derived from the fingerprint before the local description is set, so they do not need to be sent. Result: 125 digits with an mDNS name, 96 with an IPv4 address. If a browser refuses the replacement, the real ICE values are included instead (about 51 more digits) and it still connects
- tests/smoke.js: existing tests confirm the new test-mode window; new section 29 (test mode options, remembered choice, 120-second mode not affected) and section 30 (connect two pages on the network test page with digit codes only, typo detection, and the fallback when ICE values cannot be replaced)

[Ver.1.02.00167.20261221_19-23-24]
- The default battle area is now the city map (VOXEL_CITY): the game starts there, and the main menu and the settings panel show it as selected (DEFAULT_BATTLE_AREA in js/game/02a-arena-state.js). The standard arena can still be chosen from the main menu as before
- For development and tests, the starting area can be chosen with ?area= in the URL (TEST_ARENA / VOXEL_CITY, or test / city)
- tests/smoke.js: pages are opened with ?area=TEST_ARENA so the existing tests keep starting in the standard arena; new section 28 opens without it and checks that the city is the default and that a match starts with the catapult launch

[Ver.1.02.00166.20261221_19-19-23]
- Options cleaned up. The in-game settings panel (⚙) now shows only the 120-second mode record (High scores / Menu), a new "🎮 Controls" button and a "🐞 Developer ▸" button. Everything for debugging and tuning (enemy attacks, rival, weapon specs, battle area, player frame, the tuning sliders, reset all, comms debug, invincible enemies) moved inside the Developer section, which opens only when pressed and folds again when the settings panel is closed. All the moved controls work as before
- New Controls window (js/19-controls-settings.js), opened from the main menu ("Controls") and from the in-game settings panel. Its only item is "Invert vertical input": when ON, swiping up and down moves the view and aim the opposite way. Saved on this device (localStorage bm.controls.v1)
- The inversion is applied only where a swipe is turned into an AIM command (enqueueSwipeDelta). The finger trail display (touch visualization) still follows the real finger movement. Since the AIM command carries the already-inverted value, other devices in VS see the same result
- tests/smoke.js: new section 27 (controls window from the menu and in game, saved setting, developer section hidden by default and folded on close, only the vertical aim is inverted, finger display unaffected)

[Ver.1.02.00165.20261221_19-15-24]
- Main menu: new "Network test page QR" button. It opens the same QR window, showing a QR code for the VS-mode network test page (tools/net-spike/), so every participating phone can scan it and open the page. The window title and description change to match; Copy URL and Send with another app work for this URL too
- The test page URL is built from the site root: the folder the game is opened from, with a trailing dist/ removed so the single-HTML build also points at the right place. From file:// or localhost it uses the public GitHub Pages URL
- tests/smoke.js: section 26 also decodes the network test page QR and checks that the game QR goes back to the game URL afterwards

[Ver.1.02.00164.20261221_18-10-00]
- Main menu: new "Share via QR code" button (js/18-share-qr.js). It opens a window with a QR code of the game's URL, so other people can scan it with their phone camera and play. Also shows the URL, a "Copy URL" button and, on devices that support it, a "Send with another app" button (system share sheet)
- The shared URL is the page currently open, without query or hash (so the ?r= reload marker is dropped). When opened from file:// or localhost it uses the public GitHub Pages URL instead, since other phones cannot open those
- The QR code is drawn as an SVG (white background, 4-module quiet zone, error correction M) using js/lib/qrcode.js (Kazuhiko Arase, MIT; same library as tools/net-spike)
- tests/smoke.js: section 26 opens the window, decodes the shown QR code with jsQR and checks it reads back as the URL

[Ver.1.02.00163.20261221_17-54-49]
- City map catapult: the launch point is now a fully random spot on the outer ring (random angle, simRandom so it stays deterministic per match seed), for both battle start and respawn, for the player and the rival. Units are shot toward the map center; at the top launch speed they land about 95 m inside the ring. The square test arena keeps the old rule (edge in line with the spawn point)
- Test 25 now checks distance from the center (circle), that the launch heads to the center, and that 12 launches give 12 different angles covering all four quadrants

[Ver.1.02.00162.20261221_17-48-47]
- City map: a translucent blue wall now marks the circular boundary (addArenaBoundaryField). Each point of the wall fades by its horizontal distance from the player: fully clear beyond 45 m, rising to 30% opacity within 8 m (BOUNDARY_FIELD_*), so only the part near you shows. It also fades with height above the player, and has a faint 4 m grid with brighter lines (still capped at 30%). Visual only; the boundary itself is unchanged

[Ver.1.02.00161.20261221_17-30-55]
- City map weather: overcast night. Dimmer, bluish moonlight through clouds (directional 0.42), cooler sky light with a warm bounce from the city below, and a little more haze (fog 0.0029, color 0x1a1d24)
- New night sky for the city (addCityNightSky): a dome that follows the camera, dark at the top and hazy at the horizon, with a slowly drifting cloud layer whose underside is lit warm by the city near the horizon. Clouds use a seamless noise texture made from cellHash (no Math.random)
- Outskirts buildings now show scattered lit windows (warm, white and pale blue) on their sides; roofs stay dark (createCityWindowTexture)
- Area cleanup now also frees emissive maps and textures passed to shader materials

[Ver.1.02.00160.20261221_17-19-12]
- City map: looking out from the edge, the city now seems to continue. The ring wall is now a low rim (about 1.5 m above the ground instead of 12 m; CITY_RIM_WALL_HEIGHT) so you can see past it; the playable area is still limited to the circle. Beyond it, a flat ground ring with the same surface pattern reaches 1,100 m out, the four main avenues continue straight on, and about 420 buildings of varied size stand between 262 m and 900 m, taller ones further out, fading into the fog (addCityOutskirts in js/game/02c-arena-voxel-city.js; drawn as one instanced mesh, visual only, no collisions)

[Ver.1.02.00159.20261221_16-55-42]
- City map: the ground and debris outside the circle are drawn again, so the streets continue beyond the ring wall. The playable area and the ring wall stay circular (only the terrain trimming from 00158 was removed)

[Ver.1.02.00158.20261221_16-40-56]
- The city map (VOXEL_CITY) is now round instead of square: the existing layout is simply cut to a circle of radius 246 m (the old half size) around the center. Nothing inside the circle moved, and all buildings lie inside it. Terrain cells outside the circle are not drawn and get no debris, and the square border walls are replaced by a ring wall around the circle (addArenaCircleWall in js/game/02b-arena-obstacles.js; trimming with VOXEL_VOID_MAT in js/game/02c-arena-voxel-city.js)
- The map boundary is now handled by shape: ARENA_CIRCLE (true on the city map), clampArenaXZ and isOutsideArena in js/game/02a-arena-state.js. The player and rival slide along the circular edge, and ground enemies, drones, wrecks, grenade targets and out-of-bounds checks for bullets use the circle. The catapult launch point is on the circle. The standard arena stays square
- tests/smoke.js: section 25 checks that the city is round (running toward a corner stops at the circle)

[Ver.1.02.00157.20261221_16-33-33]
- On the city map (VOXEL_CITY), the start of a battle is now also a catapult launch from 30 m above the map edge toward the spawn point, for the player and, in 1VS1, the rival mech (BATTLE_START_CATAPULT_AREAS in js/game/16-app-ui.js; startMode). The standard arena still starts on the ground at the spawn point
- tests/smoke.js: new section 25 checks the ground start in the standard arena and the catapult start and landing on the city map

[Ver.1.02.00156.20261221_16-28-05]
- Redeploying after being destroyed is now a catapult launch: the mech appears 30 m above the map edge (on the line from the map center through its spawn point, 4 m inside the edge), facing the spawn point, and is flung toward it with a strong push (4 m/s upward plus a horizontal speed chosen so that, with air drag and gravity, it lands near the spawn point; limited to 40-90 m/s). The launch fires the full thruster "blast" and a sonic boom. Controls stay locked until the mech is 10 m above the ground, as before. Applies to the player and the rival mech (catapultLaunch and CATAPULT_* in js/game/14-simulation.js; used by updatePlayerRespawn and respawnRivalUnit). Ground enemies and drones still drop from above. The start of a match is unchanged
- tests/smoke.js: section 11 checks the launch position at the map edge 30 m up, the speed and direction toward the spawn point, and landing within 20 m of the spawn point

[Ver.1.02.00155.20261221_16-21-24]
- Landscape: the weapon swap (SWAP) button is now placed like in portrait, measured from the side of the operating hand. In portrait it sits in the middle, half the portrait width from the hand's edge; in landscape it is now half the current height (the portrait width) from the edge on the hand's side, so the thumb reaches it the same way (was about 13% of the width, 84-162 px). Its height above the bottom edge is now the same as in portrait (applyHandedSwapButtonPosition in js/game/12-touch-input.js; .center-swap-btn.handed-positioned in css/style.css)
- tests/smoke.js: section 22 checks the landscape SWAP position for both hands and its height

[Ver.1.02.00154.20261221_16-17-11]
- Portrait: the emblem and names are now centered horizontally at the bottom, stacked as emblem, pilot name, mech name from top to bottom, with the bottom edge still resting on the version label. The emblem can overlap the lower part of the SWAP button; the badge ignores touches, so the button still works. Landscape is unchanged
- tests/smoke.js: section 22 checks the centered position and that the emblem is above the pilot name

[Ver.1.02.00153.20261221_16-13-24]
- The pilot and mech names in the bottom badge are no longer cut off with "…" while there is room: the width limit that kept the portrait badge clear of the SWAP button was removed (the badge sits below the button, and overlapping is acceptable). Names are only shortened if they would run past the screen width (portrait and landscape)
- tests/smoke.js: section 22 uses a 13-character pilot name and checks that the names are not cut off

[Ver.1.02.00152.20261221_16-11-45]
- New: automatic update on launch. At startup the game fetches version.json (written by build.py with the current version) bypassing the cache, and if it differs from the running version it reopens the page once with ?r=<latest version> so that the browser or home screen app gets the newest files; the parameter is removed from the address after loading. Each new version triggers at most one reload, so an outdated cache cannot cause a reload loop. Because home screen apps are often resumed rather than restarted, the check also runs when the app comes back to the foreground while the main menu is shown (never during play). Nothing happens in the single-file build or when version.json cannot be read (js/17-version-check.js)
- Checked with a local server: no reload when the versions match; exactly one reload, then the clean address, when they differ

[Ver.1.02.00151.20261221_16-09-06]
- The emblem and names (bottom dock) are now positioned on the same basis as the version label at the bottom (position: fixed instead of inside the game area), so they stay on screen together with the version label even when the browser reports the game area size wrongly, including in Safari outside full screen. The screenshot of the problem was taken on 00149, where the game area was taller than the visible area; 00150 had already pinned the game area to the visible area

[Ver.1.02.00150.20261221_16-05-54]
- Fixed the emblem and names disappearing in portrait in the iPhone home screen app. The game area used 100lvh for its height, which iOS reports larger than the real visible area for home screen apps that do not draw behind the status bar (a known WebKit problem), so the bottom of the game area, where the badge now sits, was off screen. The game area is now pinned to the visible area on all four sides instead (top / right / bottom / left 0 on #viewport). This also brings the SWAP button and other bottom UI back up from the screen edge

[Ver.1.02.00149.20261221_16-02-51]
- Withdrew 00148 (moving the emblem and names up by 24 px in portrait)
- In portrait, the emblem with the pilot and mech names now sits at the bottom left, moved straight down from its top-left position: its bottom edge rests on the top edge of the version label at the bottom of the screen. Its width is limited so it does not reach the SWAP button in the middle (.pilot-badge-dock.portrait in css/style.css; syncPilotBadge in js/15-pilot-profile.js now always uses the bottom dock). Landscape is unchanged
- tests/smoke.js: section 22 checks the new portrait position (bottom left, resting on the version label, clear of SWAP)

[Ver.1.02.00147.20261221_15-51-23]
- iPhone home screen app, portrait only: iOS also blurs the top edge of the page, so the top UI except the compass (pilot badge column, TIPS / HUD buttons, communication text, timer, ERR LOG) is moved down by 52 px (--ui-top-extra). The compass stays where it is
- iPhone home screen app, portrait only: the bottom UI, including the weapon swap (SWAP) button, is moved up by 36 px so it is no longer right at the screen edge and is easier to press (--ui-bottom-extra on .hud-bottom)
- tests/smoke.js: section 24 checks both shifts and that the compass does not move

[Ver.1.02.00146.20261221_15-44-21]
- iPhone home screen icons added before 00144 keep the old "black-translucent" status bar setting (iOS stores it when the icon is added), so the page still starts under the status bar: the top edge is blurred and the bottom strip cannot be drawn into. The game now detects this (home screen launch, portrait, a top safe area greater than 0; detectTranslucentStatusBar in js/16-home-install.js) and then:
  - shows once per launch a note asking to delete the home screen icon and add it again from Safari (new text home.reinstall)
  - lays out the portrait top so nothing is blurred: the compass sits just below the status bar blur (top safe area + 11 px; COMPASS_TRANSLUCENT_GAP_PX in js/game/15-overlay2d.js) and the top UI row below the compass (--ui-top-extra 92 px, portrait only)
  The bottom strip itself can only be removed by adding the icon again
- With an icon added from 00144 on, the page starts below the status bar: nothing is blurred, no strip remains, and the top UI and compass keep their normal positions
- tests/smoke.js: section 24 checks the layout for old icons (top UI 92 px lower, compass 11 px below the safe area)

[Ver.1.02.00145.20261221_15-34-47]
- Pilot registration can now be confirmed with the names left blank (only names longer than 13 full-width characters block it). A note in the window says the fields are optional. Blank names are shown in play as "名無しのパイロット" / "NAMELESS PILOT" and "バリスティック・メサイア" / "BALLISTIC MESSIAH" (pilotDisplayName in js/15-pilot-profile.js)
- New texts: pilot.default_pilot, pilot.default_mech, pilot.optional
- tests/smoke.js: section 22 now expects blank names to be accepted and checks the default names in the badge

[Ver.1.02.00144.20261221_15-31-59]
- Fixed the black strip at the bottom of the screen in the iPhone home screen app (portrait). It is a known WebKit problem with home screen web apps that draw behind the status bar ("black-translucent"): the page is laid out shorter than the screen by the status bar height and the strip below it cannot be drawn into by the page at all, so the earlier CSS workarounds could not fill it. The status bar style is now "black": the page starts below the status bar and reaches the bottom of the screen. Because the page no longer sits under the status bar, its blur no longer covers the top UI, so the extra 44 px shift of the top UI is removed (--ui-top-extra is 0) and the screen-height workaround (--ios-app-h) was removed
- Note: iOS remembers the status bar style when the icon is added. Remove the home screen icon and add it again to get the new layout
- tests/smoke.js: section 24 now checks the status bar style and that the top UI is not shifted

[Ver.1.02.00143.20261221_15-28-28]
- In landscape the compass ring is no longer lowered in iPhone full screen: it sits right at the top edge as in a normal browser (the status bar blur only affects portrait). COMPASS_TOP_LIFT_PX in js/game/15-overlay2d.js

[Ver.1.02.00142.20261221_15-23-58]
- iPhone full screen (started from the home screen): the page height is reported shorter by the status bar height, which left an empty band at the bottom of the screen even without rotating. The game area, the main menu and the full-screen windows now use the real screen height (--ios-app-h, set from screen size and orientation in js/16-home-install.js and updated on resize and rotation)
- The version label at the bottom is now right at the bottom edge of the visible area (2 px; previously it kept clear of the home bar safe area)
- In portrait, the compass ring now sits higher, 64 px above the lowered top UI (COMPASS_TOP_LIFT_PORTRAIT_PX; landscape stays at 20 px) so it no longer overlaps the top UI row. The normal browser view is unchanged
- tests/smoke.js: section 24 checks the full-height layout with a longer real screen and the new compass position

[Ver.1.02.00141.20261221_15-17-56]
- The compass ring now sits 20 px higher than the other top UI when the top UI is moved down (iPhone full screen from the home screen): it is lowered by the top safe area plus 24 px instead of plus 44 px (COMPASS_TOP_LIFT_PX in js/game/15-overlay2d.js). The normal browser view is unchanged

[Ver.1.02.00140.20261221_15-10-03]
- Fixed a black band at the bottom of the screen after turning the iPhone from landscape back to portrait when started full screen from the home screen. The game area used height: 100%, which kept the old height after rotating; it is now fixed to the whole screen (position: fixed, height 100lvh with 100vh as fallback; #viewport in css/style.css). After a rotation the size is measured again a little later as well (80 / 300 / 700 ms, since iOS reports the new size late), the page shift is reset, and changes of the visible area also trigger a re-measure (js/game/16-app-ui.js)
- tests/smoke.js: section 24 checks that after landscape and back to portrait the game area and canvas reach the bottom of the screen

[Ver.1.02.00139.20261221_15-01-55]
- Fixed main menu buttons reacting above where they were touched on iPhone (seen when started full screen from the home screen). Typing in the pilot registration window opens the keyboard, iOS shifts the whole page up, and the page could stay shifted after the keyboard closed, so the drawn buttons and their touch areas no longer matched. The page is now put back (scroll reset to 0) when leaving a name field, when the window closes, when the visible area changes (keyboard closing, rotation) and whenever the page gets scrolled while no field is being edited (resetPageScroll in js/15-pilot-profile.js)
- tests/smoke.js: the pilot registration test checks that a shifted page is put back after leaving a name field

[Ver.1.02.00138.20261221_14-49-37]
- When the game is started full screen from the iPhone / iPad home screen, iOS blurs the area under the status bar at the top, which hid the top UI. In that case the top UI is now moved down by 44 px more (--ui-top-extra in css/style.css; html.ios-fullscreen is set from navigator.standalone in js/16-home-install.js): the top-left HUD column with the pilot badge, the top-right buttons, the communication text, the 120-second mode timer, the ERR LOG badge, and the compass ring (which now also follows the top safe area; getCompassTopOffset in js/game/15-overlay2d.js). In a normal browser nothing changes
- tests/smoke.js: new section 24 checks the 44 px shift of the top UI and compass in full screen, that the normal view is unchanged, and that navigator.standalone turns it on

[Ver.1.02.00137.20261221_14-43-25]
- The startup watchdog (BOOT_WATCHDOG, "startup of the main script could not be confirmed") no longer pops up the error log. When loading takes more than 1.8 s, which is normal on a slow connection or when starting from the home screen, it is now only written to the log: the log window does not open, the "ERR LOG" badge does not appear and it is not counted as an error. Real loading failures are still reported as errors (js/00-error-log.js)
- tests/smoke.js: new section 19b delays three.js by 2.6 s and checks that the watchdog note is only recorded, not shown

[Ver.1.02.00136.20261221_14-18-15]
- Fixed the "Add to Home Screen" button not appearing in in-app browsers (pages opened inside LINE, X, Instagram, Gmail and similar apps). Those browsers can report the same display mode as a home screen app, so the button was hidden as if the game were already installed. In-app browsers are now detected (detectInAppBrowser in js/16-home-install.js) and the button is always shown there
- In-app browsers cannot add pages to the Home Screen themselves, so the button now explains how to reopen the page in Safari (iPhone / iPad) or Chrome (Android). In LINE an "Open in external browser" button reopens the page in the phone's browser (openExternalBrowser=1); everywhere in-app a "Copy URL" button copies the address to paste into the browser
- New texts: home.guide_inapp_ios, home.guide_inapp_android, home.open_external, home.copy_url, home.copied
- tests/smoke.js: new section 23 checks the button and the guidance with a LINE user agent

[Ver.1.02.00135.20261221_14-10-22]
- New: "Add to Home Screen" button in the main menu. On browsers that support installing web apps (such as Chrome on Android), it opens the browser's install prompt. On iPhone / iPad Safari, which cannot add from a button, it shows how to do it from the Share button. Elsewhere, or if the prompt cannot be shown, it explains how to use the browser menu. The button is hidden when the game was started from the home screen (js/16-home-install.js)
- Added a web app manifest (manifest.webmanifest: name, fullscreen display, dark theme) and home screen icons (icons/icon-192.png, icons/icon-512.png, icons/apple-touch-icon.png; the Winged Blade emblem on a dark background), plus the iOS home screen meta tags in index.html. The single-file build only shows the instructions, since it has no manifest or icon files next to it
- New texts: menu.home_btn, home.*
- tests/smoke.js: the startup test checks the button, the instructions window and the manifest link

[Ver.1.02.00134.20261221_13-57-24]
- New: pilot registration. The first time the main menu appears, a floating window asks for a pilot name and a Ballistic Messiah (mech) name and lets you choose one of 8 mech emblems (Winged Blade, Halo Cross, Eye of Judgment, Thunder Chevron, Iron Crown, Star Sigil, Raven, Aegis Lance). Names may use Japanese and are limited to 13 full-width characters (half-width characters count as half, so up to 26); the confirm button stays disabled while a name is empty or too long, and a counter shows the length. The entries are saved in the browser (localStorage) and can be changed later with the new "Pilot registration" button in the main menu (js/15-pilot-profile.js)
- The pilot name, mech name and emblem are always shown during play, at 0.8 opacity: in portrait at the top left (at the head of the top-left HUD column), in landscape at the bottom on the side away from the operating thumb (bottom left when playing right-handed, bottom right when left-handed). The emblem sits on the side nearest the screen edge, with the pilot name on the first line and the mech name, one size larger, on the second line (syncPilotBadge, called every frame from js/game/17-main-loop.js)
- New texts: menu.pilot_btn, pilot.*, emblem.1-8
- tests/smoke.js: the test page now starts with a registered pilot; new section 22 checks the first-time window, the length limits (13 full-width / 26 half-width), saving, and the badge position in portrait and in landscape for both hands

[Ver.1.02.00133.20261221_13-42-56]
- Each hit now pushes aiming back much harder: aiming restarts from the beginning at impact 20 instead of 50 (AIM_SETBACK_FULL_FORCE in js/game/11-combat.js). One enemy bullet (6.5) now pushes back 33% of the aiming time (was 13%), melee (18.5) 93%, and grenade blasts restart aiming. Hits still add up until aiming is back at the start
- tests/fingerprint.json: re-baselined. This change affects play: in the scripted combat the player's shots come later after being hit, so positions, HP and enemy HP and positions change

[Ver.1.02.00132.20261221_13-38-52]
- The "ERR LOG (n)" badge at the top of the screen is now hidden while there are no errors. Previously opening the log from the main menu ("Show error log") made the badge appear even with 0 errors and it stayed. The log panel can still be opened from the menu; the badge appears as soon as an error is recorded (js/00-error-log.js)
- tests/smoke.js: the startup test checks that the badge stays hidden with 0 errors, also after opening the log

[Ver.1.02.00131.20261221_13-35-42]
- Area explosions now throw their flame particles and sparks evenly in every direction, so their vertical spread matches the spherical blast radius (AREA_EXPLOSION_DEBRIS_VERTICAL 0.4 to 1.0 in js/game/07b-area-explosion.js; the explosion sparks no longer get the upward reduction). Other sparks (wreck, ground friction, burst particles) and smoke are restored further, to x0.8 of their original upward speed (FX_SPARK_UP_SCALE / FX_SMOKE_UP_SCALE). Visual only
- tests/fingerprint.json: re-baselined (only the visual particle counts changed; all game values are identical)

[Ver.1.02.00130.20261221_13-31-59]
- Partly restored the upward rise of sparks and blast smoke, which looked unnatural when held down too much: sparks x0.35 to x0.6, smoke x0.3 to x0.55 of their original upward speed (FX_SPARK_UP_SCALE / FX_SMOKE_UP_SCALE in js/game/06-world-effects.js). Visual only
- tests/fingerprint.json: re-baselined (only the visual particle counts changed; all game values are identical)

[Ver.1.02.00129.20261221_13-25-46]
- Getting hit now pushes aiming back: the aiming progress of each locked-on arm (the time left until the first shot, lockDuration) is increased in proportion to the hit's impact force, up to a full restart at impact 50 (AIM_SETBACK_FULL_FORCE). For reference: enemy bullets 6.5 = 13% of the aiming time, melee 18.5 = 37%, grenade blasts about 27-48 = 54-96%. Arms that are not locked on are not affected. Applies to the player and the rival mech (applyAimSetbackOnHit in js/game/11-combat.js; each arm now remembers its aimDuration in js/game/13-combat-update.js)
- tests/smoke.js: the aiming-time test (3b) now checks that hits push aiming back in proportion to the impact, at most to a full restart, and do nothing when not locked on
- tests/fingerprint.json: re-baselined. This change affects play: in the scripted combat the player is hit while aiming, so shots come a little later and positions, HP and enemy positions shift slightly

[Ver.1.02.00128.20261221_13-19-49]
- Sparks and smoke no longer shoot up as much: only the upward part of their speed is scaled down (sparks x0.35, smoke x0.3; FX_SPARK_UP_SCALE / FX_SMOKE_UP_SCALE in js/game/06-world-effects.js). Covers explosion sparks, wreck sparks, ground-friction sparks, the generic burst particles, ground-friction dust and explosion smoke
- Hit effects are now small sparks: when a bullet hits the player, an enemy or the rival mech, short thin streaks of light scatter from the hit point, biased to bounce back from the bullet and not flying up much (spawnHitSparks in js/game/07-ground-friction.js). They replace the colored square particles. HIT_FX_SCALE was removed
- When the player is hit, the camera shakes in proportion to the impact force (impact 40 = strength 1; enemy bullets about 0.16, melee about 0.46, grenade blasts about 0.7-1.2, any hit at least 0.08; fades in about 0.1 s), and the whole reticle HUD turns red and flickers on and off rapidly (about every 0.035 s) for 0.22 s plus up to 0.3 s more for strong hits (triggerHitFeedback / applyHitFeedbackBeforeRender in js/game/09-player-camera.js; .reticle-box.hit-red / .hit-off in css/style.css). The shake is added just before rendering and removed right after, so aiming and the simulation are not affected
- tests/fingerprint.json: re-baselined (only the visual particle counts changed; all game values are identical)

[Ver.1.02.00127.20261221_12-16-20]
- New: sonic boom. When a tap or flick produces a sudden burst of thrust (velocity change of about 13.5 m/s or more), a white to blue-white shock ring appears around the mech's torso, at right angles to the thrust. It stays where it was made while the mech is flung away from it, expands quickly (0.7 m to up to 3 m) and fades out within about 0.3 s. A second, smaller ring slightly behind it gives it a cone-like shape. Size and brightness follow the strength of the burst; retro thrust (braking) does not make one, and at most one appears every 0.15 s (SONIC_BOOM_* and spawnSonicBoom / updateSonicBooms in js/game/14-simulation.js). Player mech only. Visual only
- tests/fingerprint.json: re-baselined (only the visual particle counts changed; all game values are identical)

[Ver.1.02.00126.20261221_12-09-56]
- More contrast in thruster flame thickness: while cruising the flames are now much thinner (base width 0.7 to 0.45, cruise growth 0.2 to 0.1), and at sudden thrust changes they get much thicker (blast width growth 0.6 to 1.3, split-second swell up to 3.6x wider, was 2.6x). THRUSTER_BASE_WID / THRUSTER_CRUISE_WID / THRUSTER_KICK_WID / THRUSTER_FLASH_WIDTH in js/game/14-simulation.js. Applies to the back verniers and the small thrusters. Visual only

[Ver.1.02.00125.20261221_12-03-35]
- Stronger contrast between steady thrust and sudden thrust changes in the thruster effects. While thrust is held (cruising), the flames are now shorter, thinner, dimmer and warmer (amber instead of near-white; THRUSTER_CRUISE_* in js/game/14-simulation.js). At the instant thrust changes sharply, they jump much bigger and hotter: the split-second swell is now up to 3x longer and 2.6x wider (was 2.3x / 2.1x), the color jumps to white and blue-white (THRUSTER_FLASH_TEMP), and the brightness comes mostly from the change itself. The "blast" after the swell settles faster (0.13 to 0.09 s), so the peak reads as a distinct hit before the flames drop back to cruising. Applies to the back verniers and the small thrusters. Visual only
- tests/fingerprint.json: re-baselined (only the visual particle counts changed; all game values are identical)

[Ver.1.02.00124.20261221_11-54-59]
- For a split second when thrust starts (tap, flick or retro thrust), every thruster effect swells to show the mech being knocked away by the sudden thrust: the cone flames become up to 2.3x longer and 2.1x wider, and the radial jet spray throws out several times more particles with a wider spread. The swell follows the strength of the velocity change and fades within about 0.1 s (thrusterFlash, set in execMechCommand in js/game/11b-mech-commands.js; THRUSTER_FLASH_* in js/game/14-simulation.js). It is weakened along with the back flames when they hit their swivel limit, and applies to the small thrusters in proportion to their share of the thrust. Visual only
- tests/fingerprint.json: re-baselined (only the visual particle counts changed; all game values are identical)

[Ver.1.02.00123.20261221_11-49-03]
- The radial jet spray at the root of the thruster flames now starts right at the nozzle exit instead of at the base of the cone flame (which sits 0.04 m farther out), and its outward speed along the exhaust is a little lower (5.5 to 4.5 m/s), so it stays close to the thruster model (JET_SPRAY_BACKSET, JET_SPRAY_SPEED in js/game/14-simulation.js). The cone flames are unchanged. Visual only

[Ver.1.02.00122.20261221_11-45-12]
- When the player creates upward thrust (jumps, and the small hop of a boost), the arm-root and calf thrusters now fire downward. Their strength now also counts the downward share of the exhaust (measured against world up/down so the leg angle does not matter), and they may now point fully downward (was limited to about 37 degrees below horizontal). Visual only

[Ver.1.02.00121.20261221_11-39-33]
- Thruster flames start a little farther from the nozzle exit (0.04 m gap, THRUSTER_MOUTH_GAP), and the cone flames now fade out toward their root: they are transparent at the base and reach full strength about a third of the way along (vertex colors on the cone, THRUSTER_ROOT_FADE and makeThrusterConeGeometry in js/game/05-mech-rig.js). Applies to every back vernier and small thruster
- New: small thrusters on the outer side of both calves, working exactly like the ones at the arm roots (firing forward and outward for thrust from the front or the side). They are mounted on the shins, so they follow the leg animation, and their direction is worked out in the shin's own frame. Each leg has its own jet spray (addSideThruster / addCalfThrusters in js/game/05-mech-rig.js). They are added after the model size is measured, so the wreck blast radius is unchanged. Visual only
- tests/fingerprint.json: re-baselined (only the visual particle counts changed; all game values are identical)

[Ver.1.02.00120.20261221_11-33-50]
- The cone-shaped thruster flames no longer overlap the vernier nozzles: the flame (outer flame and core) now starts at the nozzle's exit instead of at the nozzle's middle. The nozzle still swivels around its center, and the flame base follows the exit every frame (placeThrusterAtMouth in js/game/14-simulation.js; pivot / mouth on each thruster in js/game/05-mech-rig.js). Applies to the back verniers and the shoulder thrusters. Visual only

[Ver.1.02.00119.20261221_11-27-57]
- Thruster flames now have a jet spray right at the nozzle: small glowing particles shoot out of each back vernier and shoulder thruster in the exhaust direction and fan out radially, then vanish within about 0.05-0.14 s, so the area just behind the nozzle reads as a spreading jet. The amount follows the thrust strength (including the swivel-limit weakening), and the color follows the flame's color temperature (JET_SPRAY_* and emitJetSpray / updateJetSpray in js/game/14-simulation.js; createJetSpray in js/game/05-mech-rig.js). It uses its own small particle pool (one THREE.Points per mech, up to 384 particles), separate from the explosion particles. Visual only
- tests/fingerprint.json: re-baselined (only the visual particle counts changed, because the spray uses the visual random sequence; all game values are identical)

[Ver.1.02.00118.20261221_11-20-37]
- When the back verniers hit their swivel limit, their flames now weaken in proportion to how far the wanted exhaust direction goes past the limit (85 degrees from straight back): no weakening within the limit, down to 0.2x when the exhaust would have to point straight forward (THRUSTER_BACK_LIE_SCALE). Length, width, brightness and color temperature (toward red) are all reduced, scaled by the horizontal part of the thrust. Previously the flames started shrinking as soon as the exhaust pointed forward of sideways, independent of the limit. Visual only

[Ver.1.02.00117.20261221_11-17-00]
- Moved the shoulder thrusters to the roots of the arms: they now sit on the outer side of each arm joint (at the arm pivot height) instead of on top of the shoulders, for both frame styles (addShoulderThruster calls in js/game/05-mech-rig.js). Their behavior is unchanged. Visual only

[Ver.1.02.00116.20261221_11-08-06]
- The back verniers now swivel with the thrust the player creates: the nozzle and its flame turn around the nozzle so the exhaust points opposite to the thrust (forward boost: straight back; slides: to the side; jumps: downward). The direction of the "blast" is the velocity change of the tap, flick or retro thrust (thrusterKickDir), and the flames snap to it instantly; sustained thrust follows the boost, slide or jump direction, and retro thrust is opposite to the current velocity
- When the exhaust would have to point forward (back steps, braking, retro thrust while moving forward), the back verniers would shoot through the mech, so they cheat: they swivel no further forward than 5 degrees behind straight sideways (THRUSTER_BACK_MAX_YAW, 85 degrees from straight back), each opens to its own side, and their flames shrink (down to 0.3x, THRUSTER_BACK_LIE_SCALE)
- New: small shoulder thrusters on both shoulders. They fire forward and outward to show thrust coming from the front or the side (back steps, braking, retro thrust, slides), so the player and other players can read which way the mech is being pushed. Each shoulder only fires forward or to its own outer side, with the same color temperature as the back flames (addShoulderThruster in js/game/05-mech-rig.js; updateThrusterFlames in js/game/14-simulation.js). They are added after the model size (boundRadius) is measured, so the wreck blast radius is unchanged. Visual only
- tests/fingerprint.json: re-baselined (only the visual particle counts changed, because creating the new meshes shifts the visual random sequence; positions, HP, kills and all other game values are identical)

[Ver.1.02.00115.20261221_10-51-55]
- Main menu loading state: right after launch, until every game script has loaded, the battle area buttons and the three mode buttons are greyed out and cannot be pressed, and "NOW LOADING…" is shown with a spinning ring icon. When loading finishes (js/90-boot.js, finishMenuLoading), the indicator disappears and the buttons become active. If a script fails to load, the buttons stay disabled and the error is shown as before. The error log button works during loading
- New text: menu.loading

[Ver.1.02.00114.20261221_10-48-19]
- Fixed an "animate loop error" in updateThrusterFlames on the published (GitHub Pages) version right after an update. The browser had loaded the new js/game/14-simulation.js together with a cached old js/game/05-mech-rig.js, so the new flame core material did not exist. Every css/js file is now loaded with ?v=<version> so new and old files can no longer mix: build.py writes the version into the <link> and <script src> tags of index.html, and js/90-boot.js adds the same value when it loads the game parts (getBuildCacheKey). The single-file build is unaffected

[Ver.1.02.00113.20261221_10-43-45]
- The boost flames on the back now follow the thrust the player actively creates. They burn while boosting, sliding, rising in a jump, dashing into melee or using retro thrust, and go out when the mech is only coasting on inertia (previously they also burned whenever the mech moved faster than 14 m/s)
- When a tap, flick or retro thrust changes the velocity sharply, the flames blast out for an instant: up to about 3x longer and wider, whiter, then settle within about 0.15 s. The strength follows the size of the velocity change (thrusterKick, measured in execMechCommand in js/game/11b-mech-commands.js; visual only, never read by the simulation)
- The flame color follows the thrust like a color temperature: weak thrust is red-orange, then yellow and white, and the strongest blasts turn blue-white. Each flame now has an outer flame and a hotter, whiter core, drawn with additive blending, and grows from the nozzle (updateThrusterFlames and THRUSTER_* in js/game/14-simulation.js; addThrusterFlame in js/game/05-mech-rig.js)
- tests/fingerprint.json: re-baselined (only the visual particle counts changed; positions, HP, kills and all other game values are identical)

[Ver.1.02.00112.20261221_10-36-52]
- Corrected the previous change: only the size of each individual particle is reduced (0.5x) for hit sparks and vernier jet particles. Their spread, speed and count are back to how they were before 00111, and the boost flame cones on the back are back to their original size and shape (HIT_FX_SCALE / VERNIER_FX_SCALE in js/game/06-world-effects.js now only scale the particle size; the sixth argument of spawnParticles is now size). Visual only

[Ver.1.02.00111.20261221_10-34-32]
- Smaller hit effects: the sparks shown when a bullet hits the player, an enemy or the rival mech are now 0.5x in particle size, spread and speed (HIT_FX_SCALE in js/game/06-world-effects.js). Impact sparks on walls and the ground, destruction and explosion effects are unchanged
- Smaller vernier (thruster) effects: the jet particles of the tap dash, slides, jumps, back steps and retro thrust, and the boost flames on the back, are now 0.5x (VERNIER_FX_SCALE). The flame cones now grow and shrink from the nozzle instead of from their middle, so they stay attached when short. spawnParticles takes a new scale argument (default 1). Visual only

[Ver.1.02.00110.20261221_10-30-07]
- All projectiles are thinner: the tracer thickness of every bullet and grenade (core and glow) is now 0.5x, while the length stays the same (TRACER_THICKNESS_SCALE in js/game/11-combat.js). The far-distance widening, trails, impact sparks and explosion effects are unchanged. Visual only

[Ver.1.02.00109.20261221_10-27-58]
- tests/smoke.js: added --only=<ids> (for example --only=18,21) to run only the listed test sections, numbered as in the '// --- N.' headers, so routine changes can be checked in seconds instead of about 5 minutes. Each section now prints how long it took, and the run prints the total time. The fingerprint (--update) is only checked or rewritten when section 4 is included. Game behavior is unchanged

[Ver.1.02.00108.20261221_03-17-38]
- Projectile bodies are now 0.6x their previous size (tracer thickness and length for every bullet and grenade; TRACER_BODY_SCALE in js/game/11-combat.js). The far-distance widening, trails, impact sparks and explosion/blast effects are unchanged. Visual only

[Ver.1.02.00107.20261221_02-29-13]
- Drones now fly over buildings smoothly. Previously a drone flew into a building's footprint while still too low, and the "do not sink into the surface" clamp then lifted it onto the roof in a single step (a warp of up to about 19 m). Now each drone looks ahead along its path (1.4 s of travel, at least 6 m; getDroneLookaheadSurfaceY in js/game/11d-drone.js), slows down so it can finish climbing before it arrives, and never moves horizontally over a surface it is not high enough to clear (DRONE_ENTER_CLEARANCE 1.4 m); blocked moves slide along the wall on the free axis. The hover reference height (e.baseY) rises quickly and falls slowly, so the altitude no longer jumps at roof edges, and vertical speed is limited (climb 8 m/s, descent 4 m/s)
- New look for all projectiles: every bullet and grenade is drawn as a tracer that points the way it is flying (thick, rounded, bright head tapering to a thin tail), with a whitened core and an additive glow in the shot's color. Length grows with bullet speed (0.014 x speed, 1.3-3.0 m). Enemy mech and drone rounds are thicker (0.12 m) and keep a red/orange core; the ATR round is 1.7x thicker and shotgun pellets 0.75x. Tracers farther than 22 m from the camera widen (up to 3.2x) so they stay visible on a phone screen. Grenades (player and enemy) are short tracer shells that turn to follow their arc instead of tumbling spheres. Bullet trails are slightly stronger and longer. Materials are shared per color instead of one per bullet (TRACER_* and createTracerMesh / updateTracerMesh in js/game/11-combat.js). Visual only: hit detection and motion are unchanged
- tests/smoke.js: added a drone test in the city that places a drone low in front of a tall building with the player on the other side, and checks that it crosses over without any per-step jump above 0.35 m and without sinking into a surface

[Ver.1.02.00106.20261221_02-02-56]
- Changed the friction-resistance effect of Stable Burst Mode and the cover state. Hits and blasts whose impact force is below BRACED_IMPACT_THRESHOLD (25) are now ignored completely: the unit is neither pushed nor lifted and does not move at all. Previously they were reduced (push x0.25, lift x0.35). Strong impacts such as grenade blasts (about 27-48) or a rival's grenade round (115) are taken in full: Stable Burst anchors are torn out, and in cover the unit is pushed away so the cover ends once contact is lost (resolveBracedImpact in js/game/14-simulation.js; used by applyImpactImpulseToPlayer, applyImpactImpulseToEnemy for the rival mech, and liftMech). For reference: enemy bullets 6.5, drone guns 0.5, melee 18.5, heavy rifle shells 19, wreck explosions about 1-12
- In Stable Burst Mode and in cover, the unit's own weapon recoil no longer moves it at all, including the ATR (was x0.2). The camera kick is kept for feel
- tests/smoke.js: updated the Stable Burst and cover tests for the new rule (no movement just below the threshold, small blasts do not lift, ATR recoil does not move the unit, strong impacts push it and tear the anchors or end cover)

[Ver.1.02.00105.20261221_01-41-24]
- Cover state now also deploys the heel anchors and aims with the upper body only, like Stable Burst Mode. On entering cover, the anchors drive in at the same speed as Stable Burst Mode, with heel sparks, the anchor clank and haptics, unless Stable Burst Mode already has them in. The legs keep the direction they had on entering cover while only the torso turns to aim (cover.baseYaw; updateLegYawPose in js/game/05-mech-rig.js). On leaving cover, the anchors retract and the legs turn to catch up. The improved friction resistance (high ground drag, knockback x0.25, recoil x0.2, reduced blast lift) already applied in cover
- tests/smoke.js: added checks that the anchors deploy and the legs stay fixed while the torso aims in cover, and that the anchors retract on leaving cover. The Stable Burst release test now runs away from the waist-high cover, since a tap dash into it now redeploys the anchors. Re-baselined the behavior fingerprint (only visual particle counts changed: the scripted dash reaches the cover and the anchor sparks appear)

[Ver.1.02.00104.20261221_01-20-17]
- New: Cover state. While a unit touches a waist-high obstacle (within 0.3 m of its edge, grounded, not boosting, sliding, jumping or in melee), it is in cover (js/game/14-simulation.js, updateCoverState). Dashing into cover and stopping puts the unit straight into cover. Cover ends when contact is lost for 0.15 s, on a tap or flick, when airborne, destroyed or respawning. It applies to the player and the rival mech (both use the shared mech state); ground enemy mechs and drones do not use it
- In cover, the unit's line of fire goes over the obstacle it is touching: its own bullets and grenades pass through that obstacle, and its line-of-fire check, lock-on capture line of sight and manual-fire aim ray ignore it (ignoreObs in segmentFirstTerrainHitT / spawnProjectile / traceGrenadeArc / hasLineOfSight). Enemy fire is still blocked by the cover as before
- All other rules are the same as an anchored Stable Burst Mode (shared helpers isFiringStance / isBracedStance): aim time halved, spread halved, knockback x0.25, recoil x0.2, blast lift x0.35 (small blasts held), high ground drag, manual fire while a finger is long-tapping or swiping, firing beyond maximum range, the shoulder zoom and the warning circles. The status badge shows COVER (emerald)
- Cover visuals: the unit crouches (thighs forward, shins back so the feet stay flat, hips lowered about 0.2 m, torso leaning forward) and stands back up for a moment (0.4 s) each time it fires (applyCoverPose in js/game/05-mech-rig.js)
- Stable Burst Mode visuals: the lower body (legs) keeps the direction it had when the anchors went in, and only the upper body turns to aim. When the mode ends, the legs quickly turn to catch up (updateLegYawPose in js/game/05-mech-rig.js; the torso rotates Y then X so its lean follows its facing)
- New text: fb.cover_in
- tests/smoke.js: added cover tests (entering by contact, crouch, Stable Burst rules, firing over the cover with bullets passing through it, standing up when firing, leaving by moving away or tapping) and a test that the legs stay fixed while only the torso turns in Stable Burst Mode; adjusted the Stable Burst test so its "not anchored" comparison happens away from the waist-high cover

[Ver.1.02.00103.20261221_00-50-18]
- Removed the light-blue ring that was drawn on the ground under the locked-on target (lockGroundRing in js/game/06-world-effects.js and its updates in js/game/13-combat-update.js). It only marked which enemy was locked, which the reticle, the name/distance tag and the aim lines already show
- tests/smoke.js: re-baselined the behavior fingerprint (only the visual particle counts changed)

[Ver.1.02.00102.20261221_00-23-33]
- Weapon swapping is now allowed from the moment the mech is destroyed until it is back in action, including the respawn descent. Removed: dimming and disabling the weapon swap button while destroyed, closing an open weapon menu on destruction (js/game/14-simulation.js), the destroyed check on the swap button (js/game/12-touch-input.js), and the .destroyed-dim style. During the descent, EQUIP commands are now accepted alongside aiming (js/game/11b-mech-commands.js)
- tests/smoke.js: the destroyed test now checks that the swap button works and the weapon can be changed while destroyed and during the respawn descent

[Ver.1.02.00101.20261221_00-07-12]
- Aim lines and line of fire now follow the actual trajectory everywhere, not only in manual fire (computeShotPath in js/game/13-combat-update.js). For each arm, the shot that would be fired now is simulated:
  - Direct-fire bullets: the gravity-affected path (reduced gravity within lock range). The weapon fires only if the bullet reaches the target before hitting the ground or a building (for a target beyond maximum range in Stable Burst Mode: if nothing blocks it within maximum range). Hitting another enemy first also counts as clear, since the shot would hit that enemy
  - GR grenades: the fixed-height arc. A grenade is not fired if its arc would hit a ceiling or building before reaching the aimed impact point (within 1.5 m counts as reaching it). It can be fired over obstacles even when there is no straight line of sight
  - The same result is used for the aim lines (drawn along the trajectory while locked on too; lines blocked by an obstacle are drawn faint) and for the Stable Burst warning circles. It is computed once per arm per step
- Grenades (player and enemy) now collide with buildings, ceilings and the ground during flight and explode at the point of contact; before, they flew through buildings (traceGrenadeArc / segmentFirstTerrainHitT in js/game/11-combat.js)
- Enemy mechs now throw a grenade only when its arc is clear (retrying after 0.6 s), and can throw over obstacles without a straight line of sight. Enemy mech and drone guns still use their line-of-sight check
- Removed hasBulletPathClear (the old straight-line check, now unused)
- tests/smoke.js: added tests for the trajectory-based line of fire (wall: direct fire blocked but grenades fly over; ceiling: grenades blocked but direct fire passes under), trajectory-shaped and faint-when-blocked aim lines while locked on, and grenades exploding where they hit a ceiling; re-baselined the behavior fingerprint (which shots and grenades fire changed)

[Ver.1.02.00100.20261220_23-36-39]
- Fix: opening the share sheet or "Add to Home Screen" in Safari on iPhone popped up the on-screen error log with "Script error. @ inline:0:0". This is an error from Safari's own script that runs inside the page when the share sheet opens. The browser hides its details (no file, no line, no error object), so the game cannot act on it. Such opaque errors are now only noted in the error log as "external (ignored)": they do not open the log panel or the runtime error overlay, and they do not count towards ERR LOG (n) (js/00-error-log.js, isOpaqueExternalError; js/02-runtime-error.js). Errors from the game's own scripts always carry a file name and are shown as before
- three.js is now loaded from the CDN with crossorigin="anonymous", so a real error inside three.js shows its details instead of the hidden "Script error." (the CDNs allow cross-origin loading, so loading itself is unchanged; js/90-boot.js)
- New text: errlog.external_ignored
- tests/smoke.js: added a test that an opaque "Script error." stays hidden while a real game error is still shown; the test's three.js stub now sends a CORS header (needed for crossorigin loading)

[Ver.1.02.00099.20261220_22-41-54]
- Fix: the JUMP state was not cleared on most landings (38 of 40 jumps in a test). Landings caught by the hard-floor check (when the mech dips below the floor within a step) set the mech grounded but left JUMP set. The mech then kept the airborne leg pose and hovering bob (looking like stepping in place) until the next dash. It also could not enter Stable Burst Mode: holding a long tap only showed BRAKE. All landing paths now go through endJumpOnLanding (js/game/10-movement-routing.js), with a safety reset in updateActionStateTimer. This also fixes entering Stable Burst Mode by holding the long tap straight from BRAKE
- Stable Burst Mode: manual fire (shooting at the reticle without a lock) now works only while a finger is long-tapping or swiping (isStableBurstAiming). The mode itself still stays on after release, and firing while locked on is unchanged
- Stable Burst Mode: while a finger is long-tapping or swiping, the camera moves in over the shoulder for precise aiming. Camera distance is x0.58, the shoulder offset x1.12 and the field of view x0.62, blended smoothly (springCam.stableZoom; constants STABLE_ZOOM_* in js/game/09-player-camera.js). Swipe turning becomes finer to match the narrower view
- Stable Burst Mode: in manual fire the aim lines now follow the actual trajectory. Direct-fire bullets show their gravity-affected path up to the impact point; GR grenades show their arc (computeArmTrajectoryPoints in js/game/13-combat-update.js)
- tests/smoke.js: added tests for the jump-landing fix, the shoulder zoom, manual fire only while the finger is down (the mode stays on, locked firing continues), and trajectory-shaped aim lines; existing manual-fire tests now hold a finger down; re-baselined the behavior fingerprint (the scripted scenario no longer keeps JUMP after landing)

[Ver.1.02.00098.20261220_22-09-57]
- Bullet gravity: every bullet now falls under gravity (js/game/11-combat.js, getBulletGravityAt). From the firing point out to the maximum lock range (for the player and the rival mech, the weapon's maximum range; for ground enemies their 135 m engagement range; for drones their 85 m gun range), gravity is reduced to 0.1x (0.98 m/s2), so bullets barely drop. Beyond that distance, full gravity (9.8 m/s2) applies and they fall. Shooters aim slightly higher to cancel the reduced-gravity drop (compensateBulletDrop), so shots within lock range land where they are aimed; beyond lock range they fall short. Player bullets tilt along their flight path. The grenade launcher keeps its fixed arc
- Stable Burst Mode: shots now fire even when the locked target is beyond the weapon's maximum range (the minimum range still applies). The OUT OF RANGE display still shows, because those shots switch to full gravity partway and may fall short
- Stable Burst Mode: for weapons that deal area damage where they land (ATR heavy rifle shells, GR grenades), a warning circle of the blast radius is shown at the predicted impact point for each arm, using the current aim (locked target or reticle point). The ATR point comes from simulating the shell's flight, including gravity, against the ground, buildings and enemies (spread is not included). The GR point is the end of its arc. Each circle uses its weapon's colour and pulses, and the circles disappear when the mode ends (js/game/13-combat-update.js, updateStableImpactPreview)
- tests/smoke.js: added tests for bullet gravity (0.1x within lock range, full beyond), landing at the aimed height within lock range and falling short beyond it, firing beyond maximum range only in Stable Burst Mode, and the ATR and GR warning circles; re-baselined the behavior fingerprint (bullet paths changed; HP values are unchanged)

[Ver.1.02.00097.20261220_21-24-21]
- Stable Burst Mode now stays on after the finger is released. The long tap is only needed to enter it; the mode ends only on a tap or flick (or when the mech is blown off the ground, destroyed, respawns or a match starts). Releasing the finger no longer ends it (js/game/14-simulation.js, updateStableBurstMode). While it stays on without a finger down, a new swipe turns the view as usual (and releases a lock as usual), and a new long tap does nothing extra
- tests/smoke.js: the release test now checks that the mode stays anchored after the finger is released and ends on a tap

[Ver.1.02.00096.20261220_21-08-38]
- Stable Burst Mode, aiming additions:
  - Moving the long-tap finger now turns the view while staying in Stable Burst Mode (the long tap counts as held however far the finger moves; js/game/12-touch-input.js, handleStableBurstSwipe). While locked on, the reticle keeps tracking the target; small finger movements are ignored, and once the finger has moved 1.5 x LONG_TAP_MAX_DRIFT the lock is released as with a normal swipe and the view moves freely (the mode continues)
  - Without a lock, the arms now fire at the point under the reticle (manual fire) while anchored. The aim timer is skipped, and range and line-of-fire checks are not applied. The point is found by casting a ray from the camera through the reticle against buildings, enemies and the ground, ignoring anything between the camera and the mech; if nothing is hit, a point 400 m ahead is used (js/game/13-combat-update.js, updateReticleAimPoint / freeAimTarget). Melee weapons do not fire. The reticle tag shows "MANUAL <distance>m" and the prediction lines point at the aim point. Auto-capture lock-on still works and takes over when it locks
  - Arcing weapons (GR grenade launcher): in manual fire the grenade's arc now ends exactly at the point the crosshair shows, including building walls and rooftops, which sets the launch angle. If the crosshair points at the sky or beyond the maximum range, the grenade lands on the ground at maximum range in that direction. The danger marker is drawn at the impact height
  - The aim point uses this device's camera, so in PvP it will need to be sent with the commands (only the local mech uses it for now)
- tests/smoke.js: added tests for manual fire (fires within 3 steps of anchoring without a lock, toward the reticle point in front of the mech), turning the view with the long-tap finger, lock kept for small movements and released for large ones, and the grenade landing on the crosshair point

[Ver.1.02.00095.20261220_20-09-01]
- New: Stable Burst Mode. After the mech has almost stopped on the ground, keeping the long tap held drives anchors from both heels into the ground (js/game/14-simulation.js, updateStableBurstMode). It engages when the long tap (retro thrust) is still held, the mech is grounded and its horizontal speed has stayed under 1.2 m/s for 0.12 s; while the mech is still moving, the long tap keeps working as the retro brake first. The anchors take 0.28 s to drive in (DEPLOYING), then the mech is ANCHORED
- While anchoring and anchored: the retro thrust stops (the boost gauge recovers), ground drag becomes very large (14/s), knockback from hits and blasts is x0.25, the mech's own weapon recoil is x0.2, and upward blast lift is x0.35; if the reduced lift is 3 m/s or less the anchors hold and the mech stays on the ground, otherwise the anchors are torn out and the mech is blown away as usual
- While anchored: aim time (the lock-on aim timer shown by the < > HUD) is halved (it counts down twice as fast) and shot spread is halved
- It ends when the finger is released (no long-tap command for 0.12 s), on a tap or flick, when the mech leaves the ground, on destruction, on respawn and when a match starts
- Visuals and sound: a metal strut swings down from the back of each calf and sticks into the ground behind the heel (both frames; js/game/05-mech-rig.js, applyStableBurstAnchorPose), with sparks at the heels, a metallic clank (MechAudio.playAnchor), a small camera dip and haptics. The status badge shows STABLE (amber). New texts: fb.stable_mode / fb.stable_release / fb.stable_torn
- tests/smoke.js: added Stable Burst Mode tests (retro brake first while moving, anchoring, boost recovery, aim time and spread, knockback, small vs. large blasts, release, flick, reset on restart); re-baselined the behavior fingerprint (only the visual particle counts changed)

[Ver.1.02.00094.20261220_18-31-16]
- Rendering optimization (the game had become heavy to draw). Measurements showed the frame time was spent almost entirely in 3D drawing (game logic: 1-2 ms per frame), scaling with the number of pixels drawn, plus many draw calls in the ruined city and during explosions
- Automatic 3D resolution: the 3D view's pixel ratio now adapts to the frame rate (js/game/01-scene-setup.js, renderScale / trackRenderScale). When the average frame time over 0.5 s exceeds 21 ms (below ~48 fps) it steps down by 0.25 (from the device ratio, capped at 2, down to 1.0); after 4 s of smooth frames (under 17.8 ms) it steps back up, but not back to a level that was just too heavy for 30 s. The HUD (overlay2d) always stays at the device resolution, so text and lines stay sharp. Visual only; the simulation is unaffected
- Removed preserveDrawingBuffer from the WebGL context (nothing reads the canvas back; it forces an extra copy every frame on phones)
- Explosion and thruster particles are now drawn as one InstancedMesh (MAX_PARTICLES = 720) instead of one Mesh per particle (an explosion used to add 100+ draw calls and create/discard as many objects). Fading uses color x remaining life, which looks the same with additive blending. Instance data is written once per frame just before rendering (syncParticleInstances)
- Explosion dust: puffs that have faded below 2.5% opacity are removed early (DUST_PUFF_CULL_OPACITY). Large, almost invisible dust sprites overlapping on screen were making frames several times slower after each explosion. The blast dust ring/column now use fewer puffs (20+7 instead of 30+10), each slightly denser, so the look stays about the same
- Ruined city buildings: the window bands, pillars and rebar of each building are merged into one vertex-colored mesh, and the blocks and stripe of each wreck cover likewise (buildMergedBoxGeometry in js/game/02b-arena-obstacles.js). Fading buildings that block the camera still works (the merged material is in the occluder's extraMats)
- Result in the test renderer (same resolution): draw calls in the city 409 -> 319 idle and 538 -> 319 during explosions; the explosion-dust peak frame time down by about 36%. On top of that, dropping the 3D resolution from 2 to 1.5 cuts the drawing cost by about a third
- tests/smoke.js: added tests for the particle batching, dust culling, automatic resolution (opens at device pixel ratio 2) and merged building parts; openPage accepts a dpr option; re-baselined the behavior fingerprint (only the visual particle count changed, because the dust change shifts the visual-only random sequence)

[Ver.1.02.00093.20261221_01-00-00]
- Explosion impacts now always launch units upward: every area explosion (wreck explosions, enemy grenades, player grenades, heavy-shell blasts) adds an upward velocity on top of the horizontal push, so anything caught in it is blown into the air as a rule (applyBlastLift in js/game/11c-wreck-explosion.js; lift = 8 + 0.3 x horizontal push, up to 16 m/s). This also applies in the air and to units destroyed by the blast (their wrecks fly too). Ground enemy mechs that are blown up stop their AI and fly with the momentum until they land; drones are knocked upward and then recover. The old enemy-grenade lift (only when grounded, 4.2-7.6 m/s) was replaced by this
- Explosion fragments (flame particles) and sparks now spread much less vertically (vertical speed x0.4, AREA_EXPLOSION_DEBRIS_VERTICAL in js/game/07b-area-explosion.js), and the dirt clods thrown by the ground dust rise far less (upward speed lowered and capped), so they no longer fly too high
- tests/smoke.js: added tests for the blast lift (player and ground mech) and the vertical spread of fragments; the page load timeout was raised to 120 s because loading sometimes takes over 30 s on slow machines; re-baselined the behavior fingerprint (an enemy grenade now launches the player)

[Ver.1.02.00092.20261221_00-30-00]
- New enemy on every map: flying drones (2 in the test arena, 3 in the city). They hover 5-10 m above the highest surface below them (ground or rooftop), slowly changing height, circle around the player at about 30 m, and fire a rapid machine gun with low damage per round (8 per round, 14-round bursts every 0.08 s, then a 1.3-2.2 s pause, range 85 m). Destroyed drones fall while sparking and explode like other units (js/game/11d-drone.js, DRONE_* constants)
- New rival mech with exactly the same performance as the player's mech (js/game/11e-rival.js): it is built with createMechState and moves with the same simulateMech physics, driven by an AI that only uses the same commands a player can (TAP, FLICK, AIM, RETRO); same HP, hit collision, respawn time and the player's starting loadout (BL blade + AR rifle) with the same aiming time, reload and range rules (fireArmShot / updateArmWeapon now take the shooting mech). Its lock-on needs the player in front with a clear line for the same time the player's reticle capture takes
- Top menu: new 1VS1 mode (the rival only, no other enemies) for testing whether PvP mind games work; settings drawer: Rival ON/OFF button that adds the rival to the current match (it stays after restarting until turned off)
- All units now respawn by free-falling from 20 m above the ground; they can only be controlled (and fire) once they are 10 m or lower (player and rival: movement and weapons are locked, aiming still works; ground mechs and drones start their AI at 10 m, drones regain lift there)
- Debug: Invincible enemies ON/OFF button in the settings drawer (enemy HP never drops below 1)
- Unit hit radii are now per unit (hitRadius); tests/smoke.js: added drone, respawn drop, invincibility and rival tests; re-baselined the behavior fingerprint (the drones were added to the test arena)

[Ver.1.02.00091.20261221_00-00-00]
- New shared area-explosion effect for every explosion that deals area damage (js/game/07b-area-explosion.js, spawnAreaExplosion): a fireball that swells in all directions from the center (outer flame, inner flame and white-hot core, additive), flame particles and spark streaks flying evenly in every direction (down as well as up), a large flash, and when the blast sphere reaches the ground a shockwave ring and dust on the circle where they meet. Used by wreck explosions, enemy grenades, player grenades and heavy-shell blasts (accent color per weapon); the old grenade blast effect was removed
- Brighter sparks and explosions across the game: all particles are now drawn additively (they glow), friction sparks are wider with brighter tails, the spark flash is larger and stronger, and the wreck warning sparks are thicker
- Wreck explosion radius is now the radius of the sphere enclosing the model x 3 (about 7.0 m for the player mech, 7.4-7.9 m for enemies)
- Wreck explosion damage raised to make chain explosions likely: max(100, 50 x diameter), so radius 10 m = 1000 (about 710-790 for the current mechs); the blast push was lowered relative to damage (0.012 x damage, about 8.5 m/s) so it stays close to before
- tests/smoke.js: updated the explosion tests (radius = model sphere x 3, new damage formula), added a test that grenades use the shared effect and that the fire spreads in all directions; re-baselined the behavior fingerprint (mech and enemy state unchanged; only the particle count during an enemy grenade blast differs)

[Ver.1.02.00090.20261220_23-30-00]
- Wreck explosion radius is now based on the exploding unit's hit collision (the radius bullets hit within) instead of the model size: radius = hit radius x 2, so 2.7 m for player mechs (hit radius 1.35 m) and 3.1 m for enemies (1.55 m); damage stays max(100, 25 x diameter), so about 135 / 155 now. A target is hit when the blast sphere overlaps its hit sphere. The hit radii are now named constants (PLAYER_HIT_RADIUS / ENEMY_HIT_RADIUS, each unit's hitRadius) instead of numbers written in the bullet hit test
- Ground dust no longer depends on whether the wreck is grounded: if the blast sphere reaches the ground (or a rooftop) below it, dust rises on the circle where the sphere meets the ground, smaller and weaker the higher the blast is
- Warning sign before the explosion: a wreck now spits strong bursts of sparks at irregular intervals until it explodes (thicker, faster and longer than friction sparks, with a flash), and the bursts come faster and bigger as the explosion gets close
- The momentum from the killing blow now lasts until the explosion: wrecks slide with much lower drag (ground 0.6/s, air 0.35/s; enemy wrecks also move now), throwing friction sparks and dust, so a heavy hit can send a sparking wreck flying into another unit and set off a chain explosion
- Removed the model-size measurement added in the previous version (no longer used); tests/smoke.js: updated the explosion tests (radius from hit radius, warning sparks, dust when the sphere reaches the ground in the air, wreck sliding from the killing blow, chain explosion after sliding)

[Ver.1.02.00089.20261220_23-00-00]
- Destroyed mechs (enemy or player) now stay as a wreck for 2 seconds and then explode; a wreck destroyed in the air keeps falling under gravity until it explodes
- Explosion: a sphere whose radius is twice the model size (the radius of the sphere that encloses the model; about 4.7 m for the player mech and 5.0-5.3 m for enemies); every other mech it reaches takes the same damage, proportional to the sphere's diameter: max(100, 25 x diameter), so radius 10 m = 500 and the minimum is 100 (about 240-260 for the current mechs); it also knocks them back a little (0.03 x damage); a mech destroyed by the blast explodes 2 seconds later too (chain explosion)
- If the wreck is on the ground when it explodes, a dust burst rises from the ground: based on the dust kicked up by friction on soil (same texture, surface colors and motion), with a ring that surges out along the ground, a rising column and clods thrown in all directions, all scaled by the blast radius
- The explosion sound and the large fire particles now play at the explosion instead of the moment of destruction; respawn timing is unchanged (player 2.6 s, enemies 6.5 s after destruction, never before the wreck has exploded)
- New js/game/11c-wreck-explosion.js (WRECK_* constants); each rig now records its model size (boundRadius); tests/smoke.js: added explosion tests (timing, radius, damage formula, damage to nearby mechs, chain explosion, dust only when grounded, falling wreck)

[Ver.1.02.00088.20261220_22-30-00]
- HUD glow unified: every HUD glow now uses the same blur (gradient) and opacity as the red reticle ring during lock-on (one layer, 16 px blur, 80% opacity); only the color differs per HUD. Applies to the reticle ring (idle, converging, locked), armor/boost/arm arc gauges, armor percentage, damage-drain flash, overheat blink, low-boost alert, reload tag, 120-second penalty notice, radial weapon menu (cursor, highlighted slot, guide line), swap button while selecting, long-tap gauge and the touch visualizer
- Stacked glows were reduced to that single layer (for example the white inner glow on highlighted radial slots and the yellow inner glow on the overheat alert), and the dim phase of the overheat blink now has no glow
- Shared values: --hud-glow-blur / --hud-glow-alpha in css/style.css, HUD_GLOW_BLUR_PX / HUD_GLOW_ALPHA with hudGlowFilter() / applyHudGlow() in js/07-hud-alpha.js; build.py now stops if a HUD glow is written with literal values
- Not changed: the main menu and result screens (not HUD), the dark outline of the comms text (kept for readability on bright backgrounds), and offset drop shadows under panels

[Ver.1.02.00087.20261220_22-00-00]
- Lock-on HUD < >: before aiming starts they are now blue (the same color as the square shown before lock-on) instead of white; while aiming, the red that grows from the tip has a small white dot at the border between blue and red (radius 1 px, LOCK_CHEVRON_EDGE_DOT_RADIUS); fully red when aiming is complete

[Ver.1.02.00086.20261220_21-30-00]
- Removed the landing stop while a long-tap is held (applyLandingLongTapInertiaDamping): landing during a long-tap used to cut the horizontal speed to almost zero at once and cancel boost/slide/jump; now the reverse-thrust brake simply keeps working through the landing and slows the mech down smoothly
- This also removes the last place where the simulation read this phone's touch state directly, which would have made results differ between phones in VS mode

[Ver.1.02.00085.20261220_21-00-00]
- Lock-on HUD redesigned as < diamond >: the diamond is now only the lock-on indicator (drawn in a thin red line, like the other HUD lines, as soon as the lock is established; dashed when the target is hidden) and no longer shows the aiming progress or blinks
- New < and > on the left and right of the diamond for the left and right arm: white before aiming starts, turning red from the tip (vertical center) toward the top and bottom ends as the aiming time (lockDuration) passes, fully red when aiming is complete; each arm is handled separately
- On recoil, the arm's < or > is knocked horizontally outward from the diamond (up to 8 px, in the first 15% of the recoil time) and comes back to its place exactly when the recoil ends (sizes and timing are the LOCK_* constants in js/game/15-overlay2d.js)
- tests/smoke.js: added a test for the recoil kick timing

[Ver.1.02.00084.20261220_20-30-00]
- Reverse-thrust brake now works on the ground as well as in the air: long-tap anywhere to damp horizontal inertia in any state (boost, slide, idle, airborne); landing no longer cancels an active brake, so holding the long-tap keeps braking through the landing
- The brake strength is one constant for ground and air (RETRO_BRAKE_RATE = 2.1 per second, added on top of normal drag, in js/game/14-simulation.js); the BRAKE state badge and thruster exhaust now also show on the ground
- Renamed the command AIR_BRAKE to RETRO (triggerRetroThrust / execRetroThrust) and the feedback text fb.airbrake to fb.retro_brake; updated the long-tap tip
- Fixed: the cut-back slide and chain back-boost windows could trigger right after starting a new match, because the previous match's timestamps were kept while the match clock restarted at 0; they are now cleared when a match starts
- tests/smoke.js: added a test that the brake damps speed on the ground during a back boost and a slide

[Ver.1.02.00083.20261220_20-00-00]
- Removed moving to cover from the spec: long-tapping a wall or the ground no longer starts an automatic move (route line, target ring and obstacle outline removed); long-tap in the air (reverse-thrust brake) is unchanged
- Removed the COVER state that only that move could reach: crouching, reduced damage (x0.45), reduced knockback, faster boost regen, wider spread, the cover camera dolly, the cover reticle style and the COVER/AUTO_MOVE state badge
- Removed the MOVE_TO command, the auto-move state of each mech, the route and cover texts (fb.route_*, fb.arrived_*), and updated the long-tap tip
- tests/smoke.js: the behavior fingerprint now starts the match with a fixed seed (starting from the button derived the seed from the visual random stream, which shifts whenever the number of three.js objects created at startup changes); re-baselined (mech and enemy state are identical to the previous version under the same seed; only visual particle counts differ)

[Ver.1.02.00082.20261220_19-30-00]
- VS mode groundwork: separated input from simulation. Touch input now only decides what the player wants and queues a command on the mech (TAP, FLICK, AIM, MOVE_TO, AIR_BRAKE, EQUIP; plain data that can be sent over the network, screen-only info such as the tap position is kept apart in cmd.ui); the mech state is changed only when the fixed step runs the commands (new js/game/11b-mech-commands.js, called at the start of updateSimulation)
- The command handlers take the target mech and only do camera kicks, sounds, feedback text and touch visuals for the local mech; aim smoothing (applySmoothSwipe) now runs per mech in simulateMech
- Each mech now has its own command queue, aim accumulator, equipped weapons and lock-state reference (the local mech still uses equippedArms and lockSystem)
- The cut-back slide window (0.75 s) and the chain back-boost window (0.62 s) are now measured in simulation time instead of real time
- No behavior change (the behavior fingerprint is unchanged); tests/smoke.js: added a test that sends every command type as JSON to a second, non-local mech and checks that it moves exactly like the local mech

[Ver.1.02.00081.20261220_19-00-00]
- VS mode groundwork 1/3 (mechs as a list): mech state is now created by createMechState() and kept in mechs[] (mech is still the local player's mech); per-mech simulation functions take the target mech as their last argument (simulateMech runs them for every mech), and screen/input/camera side effects only happen for the local mech (m.isLocal). No behavior change (verified with the behavior fingerprint before the other steps)
- VS mode groundwork 2/3 (fixed timestep): the simulation now always advances in fixed 1/60 s steps, independent of the display refresh rate (60/120 Hz) or frame drops (up to 5 steps per frame, the rest is dropped); touch-input timing (long tap, radial hold) runs once per frame outside the steps; the match clock (simTime) restarts at 0 when a mode starts
- VS mode groundwork 3/3 (seeded random numbers): new js/08-rng.js with simRandom() (anything that affects the outcome, seeded per match; startMode(mode, { seed }) for VS) and fxRandom() (visual-only effects, comms line choice, audio noise); build.py now stops if Math.random() is used directly
- tests/smoke.js: added a determinism test (same seed and inputs give identical results at 60 Hz and 120 Hz and with a different visual random stream); re-baselined the behavior fingerprint (enemy motion now follows the match clock instead of time since page load, and the step is exactly 1/60 s)

[Ver.1.02.00080.20261220_18-30-00]
- Added a network test page for the planned VS mode (tools/net-spike/, not part of the game): connects phones with WebRTC data channels and no server, by exchanging QR codes both ways (host shows an invite QR, the client reads it and shows a reply QR, the host reads that); measures round-trip time, jitter and packet loss while sending VS-sized traffic (20 snapshots/s of 6 mechs from the host, 20 inputs/s from each client); up to 6 clients
- tools/net-spike/sdp-pack.js packs the connection info (SDP) into about 100 characters so the QR stays small (37x37); it is the part to be moved into the game later
- Bundled QR libraries in tools/net-spike/lib/ (qrcode-generator, MIT; jsQR, Apache-2.0)

[Ver.1.02.00079.20261220_18-00-00]
- Comms HUD: made the dark glow around the speaker name and lines denser (less transparent) so it stays readable over white backgrounds

[Ver.1.02.00078.20261220_17-30-00]
- Fixed the spring camera being kicked in an unintended direction when firing: the recoil kick was handed to the spring in world axes although the spring works in camera-local axes; it is now rotated by the mech yaw, and its strength is proportional to recoilKick (full strength at 27.5 or more), so small-recoil weapons such as the burst rifle no longer shake the camera

[Ver.1.02.00077.20261220_17-00-00]
- Comms HUD in landscape: anchored to the bottom of the screen (bottom 34px) instead of the top, so it fits any screen height

[Ver.1.02.00076.20261220_16-30-00]
- Comms HUD in landscape: moved down below the lower end of the reticle arcs (top 290px) so it no longer overlaps the reticle; portrait is unchanged

[Ver.1.02.00075.20261220_16-00-00]
- Comms HUD: when a line appears, the glow starts white and settles into the normal dark glow in about 0.2s
- Debug: added a Comms debug button at the bottom of the settings drawer; when ON, all lines are played at random every 3 seconds (while playing)

[Ver.1.02.00074.20261220_15-30-00]
- Comms: HQ lines at the start of Test Mode and 120-second mode (call.hq_start_test / call.hq_start_120); 8 guerrilla lines (fear and envy toward the strong player) played at random, never the same one twice in a row, each time an enemy is destroyed (call.guerrilla_kill_1..8, speaker callname.guerrilla); replaced the sample call

[Ver.1.02.00073.20261220_15-00-00]
- Comms HUD: made the speaker name and the lines slightly larger (ja 12px to 14px, en 9px to 10.5px; the box width follows); added a very short fade-out (0.18s) when the text disappears

[Ver.1.02.00072.20261220_14-30-00]
- Comms HUD: its horizontal center now follows the crosshair center line (it moves with the reticle when the layout shifts it, such as in landscape)

[Ver.1.02.00071.20261220_14-00-00]
- Added a Reset all settings button at the bottom of the settings drawer: sensitivity, ground inertia, boost power, camera distance and spring camera return to their defaults (TUNING_DEFAULTS in js/14-weapons-config.js)
- Camera distance slider range changed to 7.6-16.4 m so that the default 11.2 m is exactly on its step grid (it was snapped to 11.1 before)

[Ver.1.02.00070.20261220_13-30-00]
- Comms HUD: made the rule under the speaker name very thin (0.5px, one physical dot on high-density phone screens)

[Ver.1.02.00069.20261220_13-00-00]
- Comms HUD restyle: white text with a thin dark glow around the glyphs, centered; no background and no border; a white rule between the speaker name and the body, as long as the name plus two full-width characters on each side

[Ver.1.02.00068.20261220_12-30-00]
- Comms HUD: added the speaker name, shown on the top edge of the text box at the horizontal center in a smaller font; one line only, same per-line limits as the body (callname.* keys in docs/texts.md; showComms(key, seconds, vars, speakerKey)); build.py checks them

[Ver.1.02.00067.20261220_12-00-00]
- Added the comms text HUD (top center): up to 2 lines, 22 full-width characters per line in Japanese; texts are the call.* keys in docs/texts.md, shown with showComms(key, seconds, vars); a sample call is shown when Test Mode starts
- build.py now checks call.* texts: more than 2 lines, a Japanese line over 22 full-width characters, or an en line over 60 characters stops the build (60 is the planned German-based limit)

[Ver.1.02.00066.20261220_11-30-00]
- Added firing vibration (Vibration API): each shot vibrates the phone for the per-weapon length vibrate (ms) in docs/weapons.md; added a vibration ON/OFF button next to the SE button; shown as N/A on devices without support (such as iPhone Safari)

[Ver.1.02.00065.20261220_11-00-00]
- Lock-on marker: an unlocked enemy is shown as a blue square; once locked it becomes a smaller red diamond
- The diamond also shows the aiming-time progress (lockDuration): the left half fills for the left arm and the right half for the right arm, top to bottom; when both arms are ready the diamond lights up and blinks

[Ver.1.02.00064.20261220_10-30-00]
- Implemented lockDuration (aiming time): the remaining time starts at lockDuration when a lock is established, counts down only while locked and reloaded, and the weapon cannot fire until it reaches 0; it is discarded when the lock is lost or the weapon is swapped
- Added lockDuration tests to tests/smoke.js; re-baselined the behavior fingerprint (weapon numbers in docs/weapons.md were also changed by hand)

[Ver.1.02.00063.20261220_10-10-00]
- Added tests/smoke.js (Playwright smoke test and behavior fingerprint)
- Reduced per-frame allocations: route line geometry is updated in place, particle materials are pooled, removed temporary vectors
- Split the 500-line updateSimulation into per-stage functions (behavior unchanged, verified by the fingerprint)
- Removed unused buildCircleLoopPoints

[Ver.1.02.00062.20261220_09-50-00]
- Made the test arena floor grid easier to see: 5 m minor lines plus brighter 20 m major lines

[Ver.1.02.00061.20261220_09-40-00]
- Release notes moved out of index.html into readme.txt; js/01-release-notes.js removed (it was not used by the game)
- Added the version label to the main menu

[Ver.1.02.00060.20261220_07-30-00]
- On-screen text now lives in docs/texts.md as a ja/en table; build.py generates js/03-texts-data.js
- index.html uses data-i18n attributes and the code uses tx(key); language switch UI is not added yet

[Ver.1.02.00059.20261220_09-30-00]
- All HUD opacity is now limited to 20 to 80 percent (0 = hidden only); no fully opaque HUD
- Added js/07-hud-alpha.js; build.py now rejects out-of-range HUD opacity values

[Ver.1.02.00058.20261220_09-10-00]
- Made the whole compass semi-transparent (opacity 0.5)

[Ver.1.02.00057.20261220_09-00-00]
- Added a compass at the top of the screen: a 3D ring floating overhead with 60 ticks (large: N/E/S/W, medium: 12 directions, small: 60 directions), projected in perspective so the direction at the top of the view is readable, with a heading marker and degree readout

[Ver.1.02.00056.20261220_08-40-00]
- Boost and armor gauges now show a loss trail: the moment the gauge decreases, the lost amount is flashed white for about 0.42 s, then shrinks down to the current value

[Ver.1.02.00055.20261220_08-20-00]
- Redesigned the armor (HP) gauge: it is now the boost gauge flipped upside down (same radius and span, drawn at the top), its normal color is orange (red when below 30%), and the damage animation follows the boost gauge rules (opaque, thicker line and glow for 0.45 s after damage); the white damage segment, red ring and drain animation were removed

[Ver.1.02.00054.20261220_08-00-00]
- Armor gauge hit glow now uses the same translucent glow as the boost gauge (drop-shadow on the gauge itself, thicker line while changing), only in red; the separate red ring was removed

[Ver.1.02.00053.20261220_07-45-00]
- Armor gauge hit feedback: for about 0.42 s after taking damage the whole gauge glows red while the lost segment blinks white, and the gauge / percentage are shown more clearly (less translucent) while it is changing

[Ver.1.02.00052.20261220_07-30-00]
- Fixed the armor gauge damage animation: a stray dot (round cap of a zero-length dash) stayed at the start of the arc while the damage segment was shown; the lost-HP segment is now drawn as a single dash at the exact position

[Ver.1.02.00051.20261220_07-15-00]
- The left-arm / right-arm grouping in the weapon-select menu is now drawn as arc-shaped tracks (sky blue / orange) centered on the crosshair, matching the radial layout, instead of rectangular frames

[Ver.1.02.00050.20261220_07-00-00]
- The weapon-select button can no longer be pressed from the moment the player's armor reaches 0 until respawn (an open menu is closed when the player is destroyed)
- While the weapon-select menu is open, the status HUD around the reticle (READY / RELOADING / OUT OF RANGE / LOW BOOST / armor %) is faded out
- The weapon slots in the weapon-select menu are now grouped by arm: the left-arm slots sit in a sky-blue frame and the right-arm slots in an orange frame

[Ver.1.02.00049.20261220_06-40-00]
- The weapon slots in the weapon-select menu are now larger (wider, taller, bigger weapon names)
- The weapon-select button turns semi-transparent from the moment the player's armor reaches 0 until respawn

[Ver.1.02.00048.20261220_06-20-00]
- The equipped weapon name tags next to the reticle now sit at the position of the slot of that weapon in the weapon-select menu (e.g. upper-left of the reticle when the upper-left weapon is equipped); they are hidden while the menu is open

[Ver.1.02.00047.20261220_06-05-00]
- Reverted Ver.1.02.00046: the OUT OF RANGE alert is back at its original position below the reticle

[Ver.1.02.00046.20261220_05-55-00]
- The OUT OF RANGE alert near the reticle now appears at the same position as the READY tag (the two never show together; FIRE / RELOADING keep priority)

[Ver.1.02.00045.20261220_05-40-00]
- Removed the extra small labels (e.g. "10h · L-ARM", "9h · L-EQUIP") above the weapon names in the weapon-select radial menu

[Ver.1.02.00044.20261220_05-25-00]
- Weapon, equipment and enemy-grenade parameters now live in docs/weapons.md as the single source of truth; build.py parses its tables and generates js/06-weapons-data.js (the game reads the generated data, values unchanged)
- build.py validates the weapon tables and stops with a clear message on a missing item, a non-numeric value, an unknown color name, and similar mistakes

[Ver.1.02.00043.20261220_05-05-00]
- Added docs/weapons.md, a readable reference of all weapon parameters (WEAPONS, enemy grenade) and what each one does in the code

[Ver.1.02.00042.20261220_04-55-00]
- Moved color literals in the JS (three.js colors, Canvas 2D and inline styles) into a shared palette in js/05-palette.js with the same names as the CSS palette; displayed colors are unchanged
- build.py now fails the build if a color name is undefined or its value differs between css/style.css and js/05-palette.js

[Ver.1.02.00041.20261220_04-12-00]
- Added the noai / noimageai opt-out to the robots meta tag (AI training crawlers), and build.py now requires it

[Ver.1.02.00040.20261220_04-05-00]
- Documented the rule that robots/googlebot noindex meta tags must stay in place (README), and build.py now fails the build if they are missing or incomplete

[Ver.1.02.00039.20261220_03-55-00]
- Split the single HTML into index.html + css/style.css + js/ (game code in js/game/01-17, with the arena split into 02a-02d); behavior is unchanged
- Fixed the broken error-log panel markup, the triplicated build-version footer id, and a reference to the nonexistent window.mech
- Vapor trails now reuse a preallocated line buffer, and enemy visibility checks are cached for a short time to cut raycasts
- Tidied the CSS: merged duplicate radial rules, added section banners, and moved all colors into CSS variables
- Unified the radial weapon slot (.selectable) background opacity to 0.22

[Ver.1.02.00038.20261219_02-50-00]
- Made ground-friction sparks smaller and slightly brighter, and shifted their spawn origin behind the movement direction

[Ver.1.02.00037.20261219_02-25-00]
- Toned down ground-friction spark ribbons, arc flashes, dust plumes, and dirt clods to keep combat sightlines clean

[Ver.1.02.00036.20261219_02-20-00]
- Amplified ground-friction effects with wide camera-facing incandescent spark ribbons, foot-contact arc flashes, high-volume rooster-tail dust clouds, and flying soil/gravel clods

[Ver.1.02.00035.20261219_02-16-00]
- Fixed animate loop ReferenceError in updateParticlesAndEffects by restoring floatingLabels, hitIndicators, destroyFlashTimer, and addWorldLabel declarations

[Ver.1.02.00034.20261219_02-11-00]
- Added ground-friction proportional effects for all player and enemy mechs
- Emits bouncing incandescent sparks on metal, asphalt, concrete, and rooftops, and expanding dust smoke plumes on soil and sandy terrain

[Ver.1.02.00033.20261219_01-55-00]
- Widened landscape camera shoulder dolly (1.56m -> 1.92m), reticle/radial-menu offset (3.8% -> 6.5%), and swap button edge inset while maintaining identical sightline angle for natural dashes

[Ver.1.02.00032.20261219_01-25-00]
- Slightly pulled back the landscape camera (0.65x -> 0.71x distance scale) with proportional height and shoulder dolly to match portrait apparent mech size

[Ver.1.02.00031.20261219_01-18-00]
- Brought the landscape camera closer (~0.65x distance scale) with tuned height and shoulder dolly so the player mech renders larger
- Synced effective camera distance across lock-release aim preservation and spring axial lag limits

[Ver.1.02.00030.20261219_01-12-00]
- Added smartphone landscape layout with handedness-linked camera dolly and reticle view-offset matching the weapon swap button rule
- Tuned landscape camera sightline parallelism and dash FOV scaling so forward and lateral dashes match portrait feel

[Ver.1.02.00029.20261219_00-58-00]
- Restored map switching from the HUD menu (areaQuickBtn and tuning drawer area buttons) and fixed #viewport tag nesting
- Moved equipped weapon tags away from reload status labels, added enemy attack toggle, and fixed READY state when AUTO FIRE is OFF

[Ver.1.02.00028.20261219_00-35-00]
- Added camera-facing range ring triangles and guarded rebuildWeaponRangeVisuals references
- Updated curved HUD gauge visibility during changes and added FIRE / RELOADING… / READY tags
- Improved boost gauge consumption and natural recovery visibility detection

[Ver.1.02.00027.20261218_23-33-00]
- Reduced enemy grenade usage frequency to roughly 30% of the previous rate (reloadTime: 6.2s -> 20.6s)

[Ver.1.02.00026.20261218_23-05-00]
- Forced error log panel open on errors, hid ERR LOG trigger during normal play, and added an error log button in the main menu

[Ver.1.02.00025.20261218_23-00-00]
- Added a deterministic on-screen error-log surface with ERR LOG trigger, console.error hook, and boot watchdog

[Ver.1.02.00010.20261218_15-01-00]
- Updated HVY (ATR) projectiles to detonate on any contact with a 7m spherical blast radius and area damage

[Ver.1.02.00009.20261218_14-52-00]
- Updated AR range to 5-150m
- Updated SG range to 0-40m
- Updated BL range to 0-10m and totalDamage to 500
- Updated GR totalDamage to 400
- Updated ATR hudName to HVY

[Ver.1.02.00008.20261218_14-41-00]
- Unified player GR flight trajectory, ground danger marker, shockwave blast, and grounded upward impulse with enemy grenades
- Set GR effective range to 50m-300m
