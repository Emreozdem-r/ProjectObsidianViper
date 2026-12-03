# PROJECT: OBSIDIAN VIPER

A browser 3D stealth-action and spy-car game: Vite + TypeScript + Three.js, with **no external assets except the music track** (public/audio/theme.mp3, supplied by the user). All geometry, canvas textures and sound effects are generated in code.

## Run
- `npm install && npm run dev`, then open http://localhost:5173
- `npm run build` runs `tsc --noEmit` and then `vite build`
- `npm run typecheck`

## Architecture (`src/`)
| Dir | Files | Role |
|---|---|---|
| engine/ | Game.ts | Fixed 60 Hz loop. States: MENU, PLAYING_FPS, PLAYING_VEHICLE, PAUSED, MISSION_COMPLETE, GAME_OVER. Owns every system. Builds `playerInfo`, which is what the AI perceives. |
| | Physics.ts | Custom collision world: yaw-rotated boxes plus a spatial hash. Circle push-out, ground and ceiling height, ray-vs-OBB, ray-vs-sphere and ray-vs-cylinder. Floors are boxes too, so bridges, stairs and the vault work. |
| | Input.ts, Particles.ts, Textures.ts, Mission.ts, MathUtil.ts | Input edges and pointer lock; point-sprite particles, smoke LOS spheres, skids, tracers and debris; canvas textures; objective flow; math helpers. |
| player/ | FPSController.ts | WASD, sprint, crouch (with stand-up check), jump, head-bob, fall damage, footstep noise. |
| | Viewmodel.ts, Watch.ts | Viewmodel is drawn in its own scene (no wall clipping). Unbranded steel dive watch on the left wrist with a live dial and a sonar mode. |
| | Arsenal.ts | PPK hitscan (headshots; can shoot cameras and lights), tranq darts with drop, coins, EMP, fists. |
| stealth/ | Disguise.ts, Interactions.ts, Noise.ts | Zone permissions for SUIT, GUARD and OFFICER, plus the compromised state. Takedown, hold-E disguise, drag/hide bodies, free hostage. Noise bus. |
| ai/ | Guard.ts, GuardManager.ts | Guard states PATROL → SUSPICIOUS → ALERT → COMBAT. Vision cone + LOS + light + stance; hearing; body discovery; cover. Enforcers (white dot) see through disguises. |
| | SecurityCamera.ts | Sweeping cameras with visible cones. Can be shot or EMPed. |
| | Companion.ts | Vera: hostage, then sidekick (follow/hold, cover fire, ×2 hack speed, rides in the car for faster missile reloads). |
| | EnemyVehicles.ts | Interceptor jeeps with gunners, turrets, lock-on targets. |
| | Humanoid.ts | Procedural rigs. |
| vehicle/ | SpyCar.ts, CarModel.ts, VehicleWeapons.ts | Arcade drift physics, suspension, afterburner, chase/hood camera, safe-exit check. Autocannons, homing missiles, smoke, oil/EMP mines. |
| world/ | LevelBuilder.ts, Zones.ts, NavGraph.ts, Environment.ts, Destructible.ts | Highway, tunnel, checkpoint, bridge, fortress, villa, vault, vent duct. Batched static meshes. Zones; auto-generated nav graph with A*; sky, ocean, rain and lightning; barricades and gate. |
| audio/ | SoundEngine.ts | Every sound synthesized: positional one-shots, engine and boost voices, siren, ambience. |
| ui/ | HUD.ts, Menu.ts | DOM HUD (objectives, suspicion arcs, disguise and zone badges, markers, vehicle panel, hack bar) and the title, pause, debrief and failure screens. |

## Level layout (x east, z south, −z = north)
- Start z≈316, next to the car north of the Extraction Tunnel (z 330–380). Extraction is at z > 392.
- Highway: checkpoint at (40, 240); chasm with bridge at z 100–140; fortress gate at z = 40.
- Fortress x ±60, z 40…−130:
  - Courtyard (PUBLIC)
  - Staff yard (TRESPASS); the vent duct starts at (−44, −90) and needs a crouch
  - Villa: lobby, hall, kitchen, archive (TRESPASS); security office, holding room, lounge, stairwell (HOSTILE)
  - Vault (HOSTILE, y = −6) behind the electronic blast door, with the mainframe at (0, −84)

## Controls
- **On foot:** WASD, Shift sprint, C crouch, Space jump, LMB fire/throw/punch, **RMB aim down iron sights** (EMP on slot 3), **Q/E lean**, R reload, 1–4 weapons. **F** takedown / interact / enter car, **hold F** disguise or free hostage, G drag/hide body, T watch sonar, **B summon the Spy-Car**, H Vera Lune follow/hold, M music on/off, Esc pause.
- **Car:** W/S, A/D, Space handbrake, Shift afterburner, Q smoke, E oil/EMP mine, Tab or RMB combat mode, LMB cannons, R missiles, V view, F exit.

## Update 2
- Brighter grade: exposure 1.5, stronger moon and ambient, thinner fog, 6× point-light gain. Sky PMREM reflections give a wet look. Lamp halos, road puddles, 3.5k instanced grass and shrubs (2 draw calls), lighthouse beam.
- `ai/Humanoid.ts`: detailed rigs (capsule limbs, faces, gear, role headgear). Parts on each joint are merged into one vertex-coloured mesh, about 12 draw calls per character.
- `ai/Weapons.ts`: enemy roles are rifleman, smg, heavy (helmet absorbs the first headshot), sniper (stationary on the towers, red laser telegraph) and officer. Each role has its own weapon profile.
- `GuardManager.fireAtPlayer`: every round is a ray with a random cone, tested against the player's capsule. Accuracy improves while a shooter keeps tracking you, gets worse when you move or are far away, and the cone widens when your health is low. Near misses play a whizz sound.
- `player/FPSController` + `Viewmodel`: ADS (FOV zoom, steadier bob, lower sensitivity and spread, real sight posts) and wall-limited lean (camera offset + roll; the AI sees your leaned head).
- `audio/Music.ts`: original adaptive spy-jazz score with stealth / alert / action layers.

## Phase status
- [x] Phase 1: scaffolding, engine, FPS controller, viewmodel and watch
- [x] Phase 2: multi-zone level
- [x] Phase 3: stealth, disguise, AI, cameras, bodies, arsenal
- [x] Phase 4: spy-car, gadgets, interceptors, turrets
- [x] Phase 5: mission loop, HUD, procedural audio, Vera Lune companion
- [x] Phase 6: build verified (tsc + vite). Flow smoke-tested in the browser by stepping the sim from JS.

## Debug
`window.game` is exposed in the console. Example: `game.player.teleport(x, y, z, yaw)`.

## Update 3
- Rain particles are **off by default** for performance (title/pause menu → "RAIN PARTICLES"). The rain/surf ambience audio, wet reflections, puddles and lightning stay on.
- Companion renamed **Vera Lune**: long black-to-electric-blue hair, black velvet halter top with peplum, denim shorts, silver bracelet, winged liner. Stylised procedural model, not a face scan.
- Soldiers: fabric/grain texture + bump, plate-carrier straps, backpacks, headsets, NVG on heavies, shoulder patches, elbow pads.
- Spy-car: clear-coat physical paint, glossy glass, splitter, diffuser fins, mirrors, roof scoop, spoked rims with tread and red calipers, headlight/tail glow sprites, cyan underglow.

## Update 4
- **Music** (`audio/Music.ts`): loops `public/audio/theme.mp3`. Adaptive mix instead of stems: stealth = low-passed and quieter, alert = filter opens, action = full range. M toggles.
- **Checkpoints** (`engine/Checkpoint.ts`): saved at Fortress courtyard, Vera Lune rescued, Underground vault, Data extracted (lockdown) and Getaway, stored in sessionStorage. Retry reloads the page, shows a CONTINUE screen, then re-applies phase, player/car/Vera positions, downed guards (`Guard.removeFromPlay`), disguise, inventory and stats. Buttons on the failure and pause screens.
- **Weapon pickups** (`player/Pickups.ts`): downed guards drop their gun beside them (officers drop PPK ammo). F picks up (tap F next to a body = gun, hold F = uniform). One scavenged long gun in slot 5: rifle (auto), suppressed SMG (auto, quiet), shotgun (9 pellets), marksman rifle (full-screen scope, FOV 18). Profiles in `PLAYER_GUNS` (Arsenal.ts). Loud guns emit `gunshot` noise. Recoil via `FPSController.addRecoil`.
- **Gun models** (`world/GunModels.ts`): one merged vertex-coloured geometry per kind, shared by guards, pickups and the viewmodel. `MUZZLE_Z`, `SIGHT_Y` and `SUPPORT` drive the muzzle, ADS alignment and the left-hand grip.
- **Viewmodel**: arms further forward; fingers, cuffs, cufflinks; the left hand rests in a low-ready pose so the watch is always visible; two-handed hold for long guns; RoomEnvironment reflections.
- **Post**: half-res UnrealBloom (menu "GLOW / BLOOM", about +0.5 ms) and a CSS vignette. The viewmodel is drawn after the composer.
## Update 5
- **Black-block fix:** `shaderCone` (searchlight beams) clamped `vUv.y` before `pow()`; MSAA edge samples extrapolated it below 0 → NaN, which UnrealBloom smeared into huge black rectangles. A scrub pass (NaN/Inf → 0, HDR clamp 64) now sits between RenderPass and bloom (`Game.ts`). Dark-metal texture and world metalness were also lowered so steel no longer renders pitch black.
- **Spy-Car summon (B):** `Game.summonCar()` builds a road-polyline route (plus courtyard waypoints `PARK`, `GATE_OUT`) and `SpyCar.summon()` drives the empty car with a pure-pursuit autopilot (corner/stop speed control, reverse when stuck, hop to waypoint after 14 s wedged). With a sealed gate on the route it afterburns from 140 m out and rams it (`apGateIdx`). Stops 7 m short of the agent on the road, or parks at (−14, 14) in the courtyard. Engine audio fades with distance (`setEngine(..., vol)`).
- **Ratings:** DOUBLE-O (0 kills, 0 bodies found, spotted ≤ 1 before lockdown), BLUNT INSTRUMENT (≥ 10 kills, or ≥ 5 kills and spotted ≥ 4), otherwise LICENSED TO KILL. `stats.spottedBeforeLockdown` is frozen when the lockdown starts.

## Update 6 – campaign + Operation II: Coral Harbour
- **Campaign** (`engine/Missions.ts`): `MissionId` 1 | 2. The world is built per page load, so `launchMission(id)` stores `ov-mission` (sessionStorage) plus a briefing flag and reloads. Unlocks and best ratings live in localStorage `ov-progress` (Op II opens after Op I). Checkpoint key is per mission (`ov-checkpoint-<id>`).
- **Menu**: title = operation cards (locked state, best rating); briefing screen (outfit line, per-mission controls); debrief has NEXT OPERATION / OPERATIONS; pause and failure screens have OPERATIONS.
- **Op II level** (`world/HarbourBuilder.ts`, extends LevelBuilder, whose helpers are now `protected`): sunny harbour plaza with Café Marina (start (0, 47)); five flat roofs at z −30…−20 (x −38…−78, 2 m alleys, exterior stair at x −28.6); scaffold walkway to a two-storey site frame (x −120…−94, L1 5.4, roof 10.8); tower crane (mast (−108, −56), jib walkway top 14.4 to z +2); pier x −63…−57 with the speedboat; extraction (−58.2, 0, −72). Site = TRESPASS.
- **Day mode**: `Environment.setDay(seaY)` (day sky, sun with a camera-following 2048 shadow map, calm turquoise sea, no storm), `renderer.shadowMap` + cast/receive traverse, exposure 1.2, weak bloom, `lightLevel` daylight baseline, `sound.daytime` (no rain bed). Spy-Car (`car.enabled = false`) and Vera (`companion.disable()`) are off.
- **Courier** (`role: 'courier'`, civilian outfit, unarmed): a Guard with `spec.runner` waypoints. `Guard.updateRunner` sits until he bolts (within 13 m, aimed gun / crime within 26 m, a bodyguard down, or any alert), then runs the route with rubber-band speed (6.3 / 5.9 / 5.0 / 3.2 by distance), parabolic jumps between roofs, cornered at the jib tip. Killing him fails the mission. Bodyguards (`role: 'bodyguard'`, softer pistol) engage when he bolts.
- **Flow** (`engine/HarbourMission.ts`, implements `MissionLogic`): APPROACH (find) → INFILTRATE (chase) → RETURN_TO_CAR (carry) → DONE. Checkpoint "Courier subdued" restores him unconscious beside you.
- **Shoulder carry** (`Interactions.pickUp/putDown`, Humanoid pose `'shoulder'`): G lifts the courier; speed ×0.5, no sprint (`canSprint`), no jump (`FPSController.canJump`), weapon holstered and Arsenal blocked.
- **Viewmodel**: the left arm is parked out of frame at the hip and appears for the pistol/tranq ADS grip, long guns and the watch (T). `setCasual(true)` (Op II) = bare forearms and short linen sleeves, no cuff or cufflink, watch kept; disguises still show uniform sleeves.
- HUD.ts double-encoded UTF-8 (`Â·`) was repaired.

## Update 7 – Operation III: White Summit (campaign finale)
- `MissionId` 1 | 2 | 3; Op III unlocks after Op II. `ratingRank()` in Missions.ts.
- **Level** (`world/SummitBuilder.ts`): snowy plateau at y = 0. Cable-car top station (start (−36, 156), public, indoors), ski village z > 89 (public), restricted pine ridge (trespass), Aurora compound x ±60 z −130…20 (trespass; gate at z 20, breach in the west wall at z −101…−97), observatory drum r 15 at (0, −88) (hostile; south door, low west crawl vent needs crouch, dome = `summit.dome`). Road polyline `ROAD` from the courtyard park (6, −14) to the extraction tunnel (146, −146) in the east cliff.
- **Dawn** (`Environment.setSnow`): dawn sky texture, low pink sun from the east with shadows, cold fog, point-sprite snowfall, no sea. Exposure 1.0. Guards wear arctic palettes (`applyArcticPalettes`), the agent a white parka with gloves (`Viewmodel.setParka`). Own-clothes HUD label is `disguise.ownLabel`.
- **Footprints** (`stealth/Footprints.ts`, hooked via `FPSController.onTrack`): sprint steps, jump take-offs and landings leave instanced prints; walking and crouching do not. Prints fade over 110 s. Patrols that see fresh suspicious prints (restricted ground, own clothes) within 13 m investigate the newest print of that trail.
- **Flow** (`engine/SummitMission.ts`): APPROACH (reach the compound) → INFILTRATE (Hale, role `boss`) → RETURN_TO_CAR (Hale down = dead-man switch: 150 s self-destruct, lockdown, 2 garage interceptors, Vera drives the Spy-Car from the tunnel by road autopilot (`Game.roadRoute`, `SpyCar.onArrive`), then slides to the passenger seat) → ESCAPE (2 more interceptors ahead via `EnemyManager.spawnAt`; all must be destroyed, then reach extraction) → DONE. Staying within 85 m of the observatory at detonation fails. Checkpoints: Aurora compound, Hale neutralised, Getaway. For Op III, `Checkpoint.apply` restores the phase before placing the car.
- **Finale** (`Menu.showFinale`): Op III debrief plus a campaign dossier with all three best ratings and a typewriter letter from the Director. Tone: all DOUBLE-O = legend; two or more BLUNT INSTRUMENT = blunt; otherwise balanced. The P.S. depends on whether Hale was taken alive.

## Update 8 – rig facing + summit tunnel
- `Humanoid.animate`: the rig faces −Z, so +x rotation swings a limb forward and −x bends a knee back. The limb poses (aim, walk, crouch, sit) were mirrored and pointed backwards; they are now flipped. `orientGun()` sets the weapon's quaternion so it points straight ahead of the body, lowered at low ready, whatever the arm pose.
- Op III extraction: the tunnel is now a real portal in a solid north cliff at the end of the east road (x 141…151, face z −158). The road runs straight in to z −172, and there are "EXTRACTION ↑" signs. The trigger is inside the tunnel (z < −161). The car starts at (146, −168). The east cliff and the rim rocks are now solid, and rocks near the road are skipped.
