const RELEASE_NOTES = [
  {
    version: 'Ver.1.02.00060.20261220_07-30-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'On-screen text now lives in docs/texts.md as a ja/en table; build.py generates js/03-texts-data.js',
      'index.html uses data-i18n attributes and the code uses tx(key); language switch UI is not added yet'
    ]
  },
  {
    version: 'Ver.1.02.00059.20261220_09-30-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'All HUD opacity is now limited to 20 to 80 percent (0 = hidden only); no fully opaque HUD',
      'Added js/07-hud-alpha.js; build.py now rejects out-of-range HUD opacity values'
    ]
  },
  {
    version: 'Ver.1.02.00058.20261220_09-10-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Made the whole compass semi-transparent (opacity 0.5)'
    ]
  },
  {
    version: 'Ver.1.02.00057.20261220_09-00-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Added a compass at the top of the screen: a 3D ring floating overhead with 60 ticks (large: N/E/S/W, medium: 12 directions, small: 60 directions), projected in perspective so the direction at the top of the view is readable, with a heading marker and degree readout'
    ]
  },
  {
    version: 'Ver.1.02.00056.20261220_08-40-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Boost and armor gauges now show a loss trail: the moment the gauge decreases, the lost amount is flashed white for about 0.42 s, then shrinks down to the current value'
    ]
  },
  {
    version: 'Ver.1.02.00055.20261220_08-20-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Redesigned the armor (HP) gauge: it is now the boost gauge flipped upside down (same radius and span, drawn at the top), its normal color is orange (red when below 30%), and the damage animation follows the boost gauge rules (opaque, thicker line and glow for 0.45 s after damage); the white damage segment, red ring and drain animation were removed'
    ]
  },
  {
    version: 'Ver.1.02.00054.20261220_08-00-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Armor gauge hit glow now uses the same translucent glow as the boost gauge (drop-shadow on the gauge itself, thicker line while changing), only in red; the separate red ring was removed'
    ]
  },
  {
    version: 'Ver.1.02.00053.20261220_07-45-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Armor gauge hit feedback: for about 0.42 s after taking damage the whole gauge glows red while the lost segment blinks white, and the gauge / percentage are shown more clearly (less translucent) while it is changing'
    ]
  },
  {
    version: 'Ver.1.02.00052.20261220_07-30-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Fixed the armor gauge damage animation: a stray dot (round cap of a zero-length dash) stayed at the start of the arc while the damage segment was shown; the lost-HP segment is now drawn as a single dash at the exact position'
    ]
  },
  {
    version: 'Ver.1.02.00051.20261220_07-15-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'The left-arm / right-arm grouping in the weapon-select menu is now drawn as arc-shaped tracks (sky blue / orange) centered on the crosshair, matching the radial layout, instead of rectangular frames'
    ]
  },
  {
    version: 'Ver.1.02.00050.20261220_07-00-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'The weapon-select button can no longer be pressed from the moment the player\'s armor reaches 0 until respawn (an open menu is closed when the player is destroyed)',
      'While the weapon-select menu is open, the status HUD around the reticle (READY / RELOADING / OUT OF RANGE / LOW BOOST / armor %) is faded out',
      'The weapon slots in the weapon-select menu are now grouped by arm: the left-arm slots sit in a sky-blue frame and the right-arm slots in an orange frame'
    ]
  },
  {
    version: 'Ver.1.02.00049.20261220_06-40-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'The weapon slots in the weapon-select menu are now larger (wider, taller, bigger weapon names)',
      'The weapon-select button turns semi-transparent from the moment the player\'s armor reaches 0 until respawn'
    ]
  },
  {
    version: 'Ver.1.02.00048.20261220_06-20-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'The equipped weapon name tags next to the reticle now sit at the position of the slot of that weapon in the weapon-select menu (e.g. upper-left of the reticle when the upper-left weapon is equipped); they are hidden while the menu is open'
    ]
  },
  {
    version: 'Ver.1.02.00047.20261220_06-05-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Reverted Ver.1.02.00046: the OUT OF RANGE alert is back at its original position below the reticle'
    ]
  },
  {
    version: 'Ver.1.02.00046.20261220_05-55-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'The OUT OF RANGE alert near the reticle now appears at the same position as the READY tag (the two never show together; FIRE / RELOADING keep priority)'
    ]
  },
  {
    version: 'Ver.1.02.00045.20261220_05-40-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Removed the extra small labels (e.g. "10h · L-ARM", "9h · L-EQUIP") above the weapon names in the weapon-select radial menu'
    ]
  },
  {
    version: 'Ver.1.02.00044.20261220_05-25-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Weapon, equipment and enemy-grenade parameters now live in docs/weapons.md as the single source of truth; build.py parses its tables and generates js/06-weapons-data.js (the game reads the generated data, values unchanged)',
      'build.py validates the weapon tables and stops with a clear message on a missing item, a non-numeric value, an unknown color name, and similar mistakes'
    ]
  },
  {
    version: 'Ver.1.02.00043.20261220_05-05-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Added docs/weapons.md, a readable reference of all weapon parameters (WEAPONS, enemy grenade) and what each one does in the code'
    ]
  },
  {
    version: 'Ver.1.02.00042.20261220_04-55-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Moved color literals in the JS (three.js colors, Canvas 2D and inline styles) into a shared palette in js/05-palette.js with the same names as the CSS palette; displayed colors are unchanged',
      'build.py now fails the build if a color name is undefined or its value differs between css/style.css and js/05-palette.js'
    ]
  },
  {
    version: 'Ver.1.02.00041.20261220_04-12-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Added the noai / noimageai opt-out to the robots meta tag (AI training crawlers), and build.py now requires it'
    ]
  },
  {
    version: 'Ver.1.02.00040.20261220_04-05-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Documented the rule that robots/googlebot noindex meta tags must stay in place (README), and build.py now fails the build if they are missing or incomplete'
    ]
  },
  {
    version: 'Ver.1.02.00039.20261220_03-55-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Split the single HTML into index.html + css/style.css + js/ (game code in js/game/01-17, with the arena split into 02a-02d); behavior is unchanged',
      'Fixed the broken error-log panel markup, the triplicated build-version footer id, and a reference to the nonexistent window.mech',
      'Vapor trails now reuse a preallocated line buffer, and enemy visibility checks are cached for a short time to cut raycasts',
      'Tidied the CSS: merged duplicate radial rules, added section banners, and moved all colors into CSS variables',
      'Unified the radial weapon slot (.selectable) background opacity to 0.22'
    ]
  },
  {
    version: 'Ver.1.02.00038.20261219_02-50-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Made ground-friction sparks smaller and slightly brighter, and shifted their spawn origin behind the movement direction'
    ]
  },
  {
    version: 'Ver.1.02.00037.20261219_02-25-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Toned down ground-friction spark ribbons, arc flashes, dust plumes, and dirt clods to keep combat sightlines clean'
    ]
  },
  {
    version: 'Ver.1.02.00036.20261219_02-20-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Amplified ground-friction effects with wide camera-facing incandescent spark ribbons, foot-contact arc flashes, high-volume rooster-tail dust clouds, and flying soil/gravel clods'
    ]
  },
  {
    version: 'Ver.1.02.00035.20261219_02-16-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Fixed animate loop ReferenceError in updateParticlesAndEffects by restoring floatingLabels, hitIndicators, destroyFlashTimer, and addWorldLabel declarations'
    ]
  },
  {
    version: 'Ver.1.02.00034.20261219_02-11-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Added ground-friction proportional effects for all player and enemy mechs',
      'Emits bouncing incandescent sparks on metal, asphalt, concrete, and rooftops, and expanding dust smoke plumes on soil and sandy terrain'
    ]
  },
  {
    version: 'Ver.1.02.00033.20261219_01-55-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Widened landscape camera shoulder dolly (1.56m -> 1.92m), reticle/radial-menu offset (3.8% -> 6.5%), and swap button edge inset while maintaining identical sightline angle for natural dashes'
    ]
  },
  {
    version: 'Ver.1.02.00032.20261219_01-25-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Slightly pulled back the landscape camera (0.65x -> 0.71x distance scale) with proportional height and shoulder dolly to match portrait apparent mech size'
    ]
  },
  {
    version: 'Ver.1.02.00031.20261219_01-18-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Brought the landscape camera closer (~0.65x distance scale) with tuned height and shoulder dolly so the player mech renders larger',
      'Synced effective camera distance across lock-release aim preservation and spring axial lag limits'
    ]
  },
  {
    version: 'Ver.1.02.00030.20261219_01-12-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Added smartphone landscape layout with handedness-linked camera dolly and reticle view-offset matching the weapon swap button rule',
      'Tuned landscape camera sightline parallelism and dash FOV scaling so forward and lateral dashes match portrait feel'
    ]
  },
  {
    version: 'Ver.1.02.00029.20261219_00-58-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Restored map switching from the HUD menu (areaQuickBtn and tuning drawer area buttons) and fixed #viewport tag nesting',
      'Moved equipped weapon tags away from reload status labels, added enemy attack toggle, and fixed READY state when AUTO FIRE is OFF'
    ]
  },
  {
    version: 'Ver.1.02.00028.20261219_00-35-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Added camera-facing range ring triangles and guarded rebuildWeaponRangeVisuals references',
      'Updated curved HUD gauge visibility during changes and added FIRE / RELOADING… / READY tags',
      'Improved boost gauge consumption and natural recovery visibility detection'
    ]
  },
  {
    version: 'Ver.1.02.00027.20261218_23-33-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Reduced enemy grenade usage frequency to roughly 30% of the previous rate (reloadTime: 6.2s -> 20.6s)'
    ]
  },
  {
    version: 'Ver.1.02.00026.20261218_23-05-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Forced error log panel open on errors, hid ERR LOG trigger during normal play, and added an error log button in the main menu'
    ]
  },
  {
    version: 'Ver.1.02.00025.20261218_23-00-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Added a deterministic on-screen error-log surface with ERR LOG trigger, console.error hook, and boot watchdog'
    ]
  },
  {
    version: 'Ver.1.02.00010.20261218_15-01-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Updated HVY (ATR) projectiles to detonate on any contact with a 7m spherical blast radius and area damage'
    ]
  },
  {
    version: 'Ver.1.02.00009.20261218_14-52-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Updated AR range to 5-150m',
      'Updated SG range to 0-40m',
      'Updated BL range to 0-10m and totalDamage to 500',
      'Updated GR totalDamage to 400',
      'Updated ATR hudName to HVY'
    ]
  },
  {
    version: 'Ver.1.02.00008.20261218_14-41-00',
    baseline: 'BallisticMessiah_Prototype_202612181311_3.html',
    changes: [
      'Unified player GR flight trajectory, ground danger marker, shockwave blast, and grounded upward impulse with enemy grenades',
      'Set GR effective range to 50m-300m'
    ]
  }
];
window.__RELEASE_NOTES__ = RELEASE_NOTES;
