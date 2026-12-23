# KinDrive build plan

Version of 2026-12-11. Research notes with a source URL for every claim are in `temp/research-engine.md`, `research-physics.md`, `research-netcode.md`, `research-perf-assets.md` and `research-hosting.md`. Benchmark and crash-probe scripts are in `temp/bench/`. Anything labelled **design, untested** is my proposal, not a cited practice.

## Short answers

**Engine.** Keep three.js and use its `WebGLRenderer`.
- On integrated graphics the picture is limited by fill rate and by what you draw, not by the engine. three.js, Babylon.js and PlayCanvas all render the same WebGL2 features.
- three.js wins on download: about 185 KB gzipped with its loaders, against about 630 KB for Babylon.js.
- The three.js manual recommends `WebGLRenderer` for WebGL2. It calls the newer `WebGPURenderer` "experimental".
- It has the biggest community, and PolyTrack, a browser racer, is built on it.
- Babylon.js is the runner-up if you want physics bundled in. Godot and Unity web builds start at 3-9 MB before any game content.

**Physics.** Rapier 0.21.0, a Rust engine compiled to WebAssembly. Car handling uses its ray-cast vehicle plus an arcade tuning layer. Crash ejection uses its ragdoll joints.

**Multiplayer.** Car positions go directly between friends' browsers. One small Cloudflare "room" object per lobby runs the lobby, connection setup, the shared clock and the run rules.

**Free hosting, no card.**
- **Estimated from Cloudflare's published free limits** (not load-tested, and resting on assumed ping rates and session lengths): from P5 on, the lobby and connection side carries about 110 players around the clock, or about 660 during a 4-hour evening peak. 100 players is about 13 lobbies of 8.
- **Before P5,** car state still goes through the server, and the free tier covers about one 8-player lobby for 3.5 hours a day. That is enough to build the game and play with friends.
- **Whether every friend can connect is not confirmed.** About 20% of players need a relay (TURN), and it's unclear whether Cloudflare's free TURN needs a card. With TURN, 100 players fit for about 22 hours a day. Without it, some players on strict networks can't connect to some friends (§6.6).
- The 10-minute test that settles this is first under Next.

**Backend language.** TypeScript. 100 players send the server about 12 messages a second, and Node handles tens of thousands per core. Cloudflare bills by request count, so a faster language saves nothing.

**Server busy.**
- A lobby rejects a 9th player; that comes in P2.
- A global gatekeeper turns new players away with a countdown when the free budget runs low. It is built in the "open to strangers" part of the launch phase, P8.

**Several free servers.** It can work, but it's too early. Build it only when the busy screen starts turning real players away (§6.5).

---

## 1. What KinDrive is

**Building:** a browser game where up to 8 friends join a lobby with a code or link.
- **Choosing a role:** each friend picks either their own car or a passenger seat in a friend's car. A car holds 4 people, the driver plus 3 passengers.
- **Runs:** everyone starts a run together on an endless highway, weaving through the same AI traffic.
- **Views:** first-person cockpit, close chase or wide chase.
- **Crashes:** a hard crash throws the driver and every passenger out through the glass as ragdolls, each in a different random direction, and every friend sees the same launch. A crash takes that car out for the rest of the run; there is no respawn. Everyone who was in it either rides in a friend's car that still has a free seat, or spectates any player still driving, with no control and the same three camera choices.
- **End and restart:** the run ends when no car is left driving. A new run starts only when every connected player has pressed restart.

**Reference point:** [Quickdrive](https://store.steampowered.com/app/5643690/Quickdrive/) on Steam, released 10 Dec 2026.
- **How it plays:** up to 12 players race the same road through the same traffic, and the first to finish wins. Player cars pass through each other, clipping traffic ends your run, and passengers can ride along without steering.
- **What KinDrive borrows:** shared traffic, player cars that pass through each other, ride-alongs, and a crash ending your driving for the run.
- **What is different:** a co-op cruise instead of a race, ragdoll ejection, spectating with camera choice, a chase view, and the browser.
- **What stays original:** the name, map, cars, art and UI.

---

## 2. Targets every phase is measured against

| | Floor PC | Mainstream laptop |
|---|---|---|
| GPU | Intel UHD 620 (8th-gen i5 laptop, 8 GB RAM, Chrome/Edge) | Intel Iris Xe, Radeon Vega 8 / 680M or newer |
| Frame rate | Stable 30 fps at about 720p internal resolution | 60 fps at 1080p, with dynamic resolution, capped at 60 on high-refresh screens |
| Draw calls, all passes | ≤ 150 | ≤ 300 |
| Triangles, all passes | ≤ 400-500k | ≤ 1-1.5M |
| Texture memory | ≤ 256 MB | ≤ 512 MB |
| JS heap | ≤ 300 MB | ≤ 500 MB |
| Physics step | ≤ 4 ms median, ≤ 8 ms p99 | same |
| Network per player | about 150 kbps up and down | same |
| First download | ≤ 20 MB | same |

**Where the numbers come from:**
- The per-device numbers are **estimates**. No one publishes WebGL budgets for these chips, so P1 measures them on real hardware.
- **Download:** CrazyGames caps games at 50 MB and wants 20 MB for its mobile homepage. Poki says each extra MB loses "a couple percent of players".
- **Chips:** the UHD 620 has 24 execution units, about 384 GFLOPS. Iris Xe (96 EU) has about 4.4-5.6 times that.

**Traps to test for:**
- **Single-channel RAM:** a laptop with one RAM stick runs well below a typical UHD 620. An Iris Xe on single-channel RAM reports itself as "UHD Graphics".
- **Energy Saver:** Chrome's Energy Saver can halve the frame rate.
- **Display scaling:** Windows laptops often run at 125-150% scaling, which means a device pixel ratio of 1.25-1.5.
- **Coverage:** P1 also tests an older desktop with integrated graphics, and a laptop on battery.

---

## 3. Stack

| Layer | Choice | Version checked | Why | Rejected |
|---|---|---|---|---|
| Language | TypeScript everywhere | | One language for client and server | |
| Build | Vite + `vite-plugin-wasm` | not checked | Standard for three.js plus wasm | |
| Rendering | three.js `WebGLRenderer`, plain TS, no React in the game loop | r187 (npm 0.187.0, 2026-10-30) | About 185 KB gzip with glTF, KTX2 and meshopt loaders. WebGL2 works on every target iGPU. No COOP/COEP headers needed. | Babylon.js 9.39 (about 633 KB), PlayCanvas 2.24 (531-736 KB), Godot 4.8 web (WebGL2 only, about 6.3 MB empty), Unity 6.7 web (3-9 MB empty), Bevy (Rust), React Three Fiber (React in the hot loop) |
| Physics | Rapier `@dimforge/rapier3d`, on the main thread first | 0.21.0 (2026-09-25) | See below the table | Jolt 1.1.2 (runner-up: better built-in tyres and ragdoll joints, smaller download, but manual memory management and a fixed 128 MB heap). Havok (no vehicle). cannon-es (last release 2022). ammo.js (no releases). |
| Netcode | Own small wrapper over native WebSocket and `RTCPeerConnection` | | Libraries add little at this size | simple-peer (last release 2022) |
| Server and hosting | Cloudflare Worker with static assets + one Durable Object per room | see §6 | Game files and API share one origin and deploy together. Rooms hibernate between messages. | Colyseus Cloud ($15/month minimum), Nakama (far more than needed) |
| Assets | Blender → glTF → meshopt geometry + KTX2 textures | | KTX2 uses 4-8× less GPU memory. meshopt decodes far faster than Draco (3.7 against 169 ms in one native test). | Uncompressed PNG/JPEG |

**Why Rapier:**
- A built-in ray-cast vehicle.
- Kinematic traffic that can switch to dynamic.
- Contact-force events for crash detection.
- Collision groups and filter hooks for ejection.
- Sleeping islands.
- It runs without SharedArrayBuffer, and in Node.

**Notes on the stack:**
- **Rapier version.** 0.21.0 stays because every crash threshold and step cost in this plan was measured on it. 0.20.0 would save about 400 KB gzip, 2% of the download budget, but the crash probe (`temp/bench/rapier_crash_probe.mjs`) would have to be rerun on it. Pin the version, and budget a day per upgrade: 0.20 and 0.21 both broke the API.
- **Built-in materials only.** Keep three.js code on its built-in materials. Avoid `ShaderMaterial`, `onBeforeCompile` and `EffectComposer` in v1, so moving to `WebGPURenderer` later stays cheap.
- **WebGPU later.** Chrome's own guide says an instanced draw "is one call in both APIs", so this scene gains little from WebGPU today.

---

## 4. Architecture

```
 PLAYER'S BROWSER (one per friend)
 ┌────────────────────────────────────────────────────────────────┐
 │ Main thread                                                    │
 │  input → physics step (Rapier, fixed 60 Hz) → render (three.js)│
 │  closed-form traffic f(seed, t)   audio (Web Audio)            │
 │  netcode: send own car, interpolate/extrapolate others         │
 │  (physics moves to a Web Worker only if P1 measurements say so)│
 └──────┬──────────────────────────────┬──────────────────────────┘
        │ car state 20 Hz, events      │ lobby, signalling, clock,
        │ via the room DO (P2-P4),     │ seats, run state, traffic
        │ peer-to-peer from P5         │ claims (WebSocket, hibernating)
        ▼                              ▼
 OTHER PLAYERS' BROWSERS        CLOUDFLARE (one account)
  (full mesh, ≤ 7 peers)         Worker: game files (static assets),
        ▲                          /api/status, /api/join, /api/turn
        │ only when direct fails   Room DO, one per lobby
        └──── Cloudflare TURN ◄──  Gatekeeper DO, global budget (P8)
```

There are no cycles. A client's car state goes out to peers and never comes back to it. The room DO only orders events and stores lobby state; it never runs physics.

---

## 5. Systems

### 5.1 The endless highway
- **Generation:** a seeded spline of straights, gentle curves (radius of 600 m or more) and mild elevation, generated in 100 m chunks. About 8 chunks are alive at once. On the Low tier, about 250 m is visible, with fog hiding the edge.
- **Each chunk is three things:**
  - one merged mesh for road, shoulder and barrier;
  - one merged mesh for a terrain strip;
  - `InstancedMesh` props (lamp posts, signs, card trees).
- **Recycling:** chunks come from a pool and their geometry buffers are rewritten in place.
- **Collision:** each chunk adds static Rapier colliders for road and barriers. Rapier's broad phase was reworked for large, mostly static worlds, so these cost almost nothing per step.
- **Oncoming traffic:** the other carriageway, behind a median barrier, carries render-only instanced traffic with no physics.
- **Floating origin:** each client rebases its local origin every 2 km. Network positions are absolute 32-bit centimetres (±21,474 km), so rebasing is local.

### 5.2 Car physics
**What "full driving physics" means here.** Each car is a real rigid body.
- It has per-wheel suspension raycasts and tyre grip curves.
- Weight transfer and momentum come out of the physics.
- The powertrain is simplified: a speed curve instead of a simulated engine and gearbox.
- A few stability aids keep 150 km/h lane changes controllable with a keyboard.
- A gearbox can be added later; it isn't needed for traffic weaving.

**Base:** Rapier's `DynamicRayCastVehicleController`, a port of Bullet's `btRaycastVehicle`. One 1,000-1,400 kg chassis with four suspension rays.

**Arcade layer,** applied every tick before the physics step:
1. a speed curve for engine force;
2. a rear grip curve that peaks at a 6-8° slip angle and falls to about 70%;
3. a steering limit that shrinks with speed, from 35° when stopped to 6° at 150 km/h;
4. downforce that grows with the square of speed;
5. per-axle anti-roll forces;
6. a centre of mass about 0.3 m above the ground;
7. a speed-dependent yaw-rate clamp;
8. levelling torque while airborne;
9. a handbrake that drops rear grip to 40%, then ramps it back over 0.3 s.

Target about 1.0 g of lateral grip.

**Timestep:**
- Fixed 60 Hz, using Glenn Fiedler's accumulator.
- At most 3 steps per rendered frame; the rest is dropped.
- The renderer blends the last two physics states, and cameras follow the blended pose.
- CCD (continuous collision detection) on player chassis only.

**Tuning:** `lil-gui` ships inside three.js (`examples/jsm/libs`), so no new dependency.

**Remote player cars:** they get no physics. Player cars pass through each other, so each client simulates only its own car.

### 5.3 Input
- **Keyboard:**
  - steering ramps in over about 0.15 s and auto-centres;
  - throttle and brake are digital;
  - handbrake on Space;
  - camera switch on C;
  - free-look while holding the right mouse button.
- **Gamepad:** through the browser Gamepad API, with analog stick steering, analog triggers, and the right stick for free-look.
- **Optional mouse steering:** horizontal mouse position steers, using pointer lock. Free-look then moves to a held key so the two never fight.
- **Steering wheels:** many report through the Gamepad API, but support varies by model and browser. This is unverified, so treat wheels as a bonus.

### 5.4 AI traffic: "conveyor lanes" (design, untested)
**Traffic is a pure function of (seed, time),** so every client computes identical traffic with zero bandwidth. A player joining mid-run, or a passenger viewing slightly in the past, just evaluates it at a different time.
- Simulating traffic with a car-following model (IDM/MOBIL) would need replaying from the start, and it drifts between browsers. That approach is rejected.

**How a lane works:**
- Each lane has a fixed speed, for example 80, 100 and 120 km/h from right to left.
- Lane `l` is an endless conveyor of slots `spacing_l` metres apart.
- Slot `j` holds a car unless a seeded integer hash skips it. That gives gaps and an irregular pattern.
- A car's position is `x = j·spacing_l + v_l·t`, plus a small seeded wobble bounded to a quarter of the spacing.
- Finding the cars near position X at time t is direct arithmetic: `j ≈ (X − v_l·t) / spacing_l`.
- Different lane speeds make cars pass each other across lanes, while cars in one lane never overtake each other.

**Lane changes:**
- A lane change hands a car from its slot in the old lane to a slot in the new lane that the hash leaves empty on purpose.
- During the 3 s manoeuvre the car blends its speed from the old lane's to the new lane's along a polynomial curve, timed so it arrives exactly in the reserved slot.
- It stays a pure function of time, and nothing else ever occupies that slot.
- Slot spacing must exceed the speed difference × 3 s plus one car length, so the car never closes on its old neighbours while it changes.
- If this proves fiddly, ship v1 without lane changes. Different lane speeds already make the weaving.

**Same answer on every browser:**
- Anything that decides a discrete outcome (skip a slot, start a lane change) uses only + − × ÷, `sqrt` and an integer PRNG.
- `Math.sin`, `exp` and `pow` can differ slightly across browser engines, so they appear only in cosmetic code (wheel spin, wobble rendering).

**Density ramp (assumed default):** the skip probability is keyed to the slot index and falls slowly as the index grows.
- Players drive faster than the traffic, so the slots they reach have ever higher indexes, and traffic thickens as the run goes on.
- Each car is present or absent for its whole life, so nothing pops in or out.
- Without the ramp, one careful driver could keep a run going for ever while crashed friends wait.

**Physics bubble:**
- Only traffic within 120 m of the local car gets Rapier bodies, about 20-40 at a time.
- They are kinematic bodies moved along their curves.
- Kinematic bodies don't collide with the road or with each other, so they are cheap.

**Promote before contact:**
- When a traffic car is within 12 m and closing faster than 3 m/s, or time-to-contact drops under 0.25 s, the client makes it a dynamic body with real mass. It is still driven along its lane, and the road is added to its collision filter.
- A kinematic body behaves like infinite mass. In the probe, rear-ending kinematic traffic cost 18.7 m/s of speed, against 9.35 m/s for a dynamic car of equal mass.
- A promoted car that isn't hit goes back to kinematic silently. It never left its curve, so nothing diverges.

**Claim on contact:**
- On real contact, the client sends a claim to the room DO, and the first claim wins.
- The owner simulates the hit car and streams it at 10 Hz until it rests.
- On every other client, the hit car and every wreck are **ghosts**: drawn but not collidable. They despawn 6 s after resting.
- A client that loses a claim race keeps the bump its own car already took, and turns its copy of the traffic car into a ghost that follows the winner's stream.
- Traffic that would run into a ghost fades through it.

**Mix:** 5-6 models (hatchback, sedan, SUV, van, truck, bus), 1,000-12,000 kg.

### 5.5 Crash, ejection and runs
**Detector,** on the car owner's client every tick:
- A contact-force event pre-filter fires at about 15 g.
- The contact must be mostly horizontal (`|dir.y| < 0.7`).
- Then the car's horizontal speed change over the last 100 ms decides:
  - **≥ 9 m/s: hard crash,** and everyone in the car is ejected.
  - **4-9 m/s: hard hit,** with shake, sound and a cracked windshield, but the car keeps going.
- Rolling over at speed also counts as a hard crash.
- Detection is off for 2 s after the run starts.

**Calibration,** from simulated crashes with a 1,000 kg car on Rapier 0.21.0:
- A wall hit ejects from about 33 km/h.
- A 108 km/h glancing scrape at 15° does not.
- Rear-ending a traffic car ejects at about 65 km/h closing speed.
- A 15 cm curb triggers nothing.
- Per-tick g-force is useless as a threshold: a 29 km/h wall hit reads 50 g. Airbag sensors also use speed change (IIHS).

**Eject event:** sent reliably to everyone: `{carId, tick, pose, preImpactVelocity, impactDir, seed, occupants}`.
- Other clients snap their copy of that car to the crash pose with a 100 ms blend. Their extrapolated copy may have run slightly past the obstacle.

**Ragdolls,** spawned on every client, spectators included, since ragdolls are cosmetic and local:
- They come from a pool of 8-12 rigs created at load and kept disabled, so a crash never allocates memory.
- Each is posed in its seat.
- Each part gets the pre-impact velocity, plus a seeded kick of 3-7 m/s inside a cone around the impact direction, biased upward. Each friend flies a different way, but starts identically on every screen.
- They ignore their own car for 300 ms.
- **Windshield:** a visual swap to a shattered mesh, plus glass particles and sound. Side windows break the same way in side impacts.
- **Build:** 11-13 parts. Revolute knees and elbows. Spherical hips, shoulders and neck, whose limits come from Rapier's raw API; wrap that in one helper with a test.
- **Divergence:** after a few hundred milliseconds the ragdolls differ slightly between screens. Valve's client-side ragdolls behave the same way.
- **Cost:** 8 ragdolls added about 1.5 ms per step on a loaded Ryzen (indicative).
- **Low-tier cap:** at most 4 ragdolls with 9-11 parts. Over the cap, the oldest ragdoll that no local camera follows is recycled; your own is never recycled.

**Wreck:** the crashed car stays dynamic with brakes locked, then sleeps and despawns once it is behind every player.

**Crash menu,** after about 3 s of camera on your own ragdoll (skippable). Everyone who was in the car picks:
1. **Ride with…** a list of drivers still going, with free seats shown. The room DO grants seats one at a time. If the car fills first, the list refreshes.
2. **Spectate…** a list of everyone still driving (§5.9).

If every remaining car is full, only Spectate is offered. Riders and spectators can switch between the two from the pause menu. Nobody drives again until the next run.

**Run states,** kept by the room DO: lobby → countdown → running → results.
- **End:** when no car is left driving, everyone watches the last crash, then a results screen with each car's distance and survival time.
- **Restart:**
  - A new run starts when every connected player has pressed restart. The button works mid-run too, but does nothing until everyone has pressed it.
  - Presses can be taken back, and the screen shows who hasn't pressed.
  - Disconnected players don't count.
  - The room leader can remove a player, so one idle friend can't block the room for ever (design).
- **Traffic per run:** each run gets a new traffic seed. A lobby option to keep the same traffic every run, as Quickdrive does, costs one setting.
- **Late joiners:** a player who joins mid-run can only ride or spectate until the next run.

**A driver who disconnects or hides the tab** (design):
- The car brakes to a stop and turns ghost. Hidden tabs throttle timers and stop animation frames, so the car can't keep driving.
- If the driver is back within 15 s, the car carries on, and its collisions return after 3 s.
- Otherwise the car counts as out, and its passengers get the crash menu without being ejected.
- No passenger ever takes the wheel, so nobody who crashed or joined late can end up driving.

### 5.6 Cameras and the car interior
**Three camera modes for everyone,** cycled with one key: cockpit, close chase and wide chase.
- **Chase cameras:** a spring-damped follow on the blended car pose, with field of view widening slightly with speed. The wide chase sits higher and further back.
- **Cockpit camera:**
  - fixed to the blended car;
  - free-look;
  - small head sway from filtered acceleration.

**The cockpit is drawn in its own pass.** The world renders with a near plane of 0.5 m. The depth buffer is cleared, and then the cockpit renders with near 0.03 m and far 5 m. A single pass from 0.05 m out to 600 m would make distant road markings and barriers flicker (z-fighting).

**The full interior is built only for the car the camera is in:** your own car, the one you ride in, or the one you spectate in cockpit mode.
- **Budget:** about 15-25k triangles (estimate), one 2048² KTX2 atlas, and a 1024² texture for gauges.
- **Lighting:** baked ambient occlusion only, tinted by the current sky's ambient colour, so it still looks right under each sky and time-of-day preset. No real-time lights inside.
- **Animated parts:** gauge needles are separate rotating meshes. The digital display is a small canvas texture updated at 10 Hz. The steering wheel turns with input, with simple arms posed to it.

**One shared cockpit model in v1** for all player cars, varied by colour and trim, so switching cars costs no download.
- No free game-ready car interior exists; the only CC0 car with an interior found has 2.9M triangles. The cockpit gets modelled in Blender.

**Mirrors cost an extra render pass each:**
- **Low:** a static blurred texture.
- **Mid:** one combined 256×128 render target, updated every third frame, showing only cars and road.
- **High:** updated every frame.

**Glass:** one transparent layer, with reflections from a small environment cubemap on High only.

**Friends in cars:**
- Inside a car you see friends as low-poly avatars, with head direction synced at 10 Hz (3 bytes each).
- Other cars use exterior LODs (estimates: about 10k, 2k and 300 triangles) with tinted opaque windows.
- Friends' cars also show seat blocks and avatar heads.

### 5.7 Rendering on integrated graphics (ranked by impact)
1. **Dynamic resolution:** a render scale of 0.5-1.0, chosen from measured render cost.
   - Base the scale on physical pixels: on 125-150% Windows scaling, Low caps the device pixel ratio at 1 first.
   - Cap the frame rate at 60 on 120/144 Hz panels, which would otherwise double the GPU load.
2. **Instancing:** one `InstancedMesh` per traffic model, LOD and part, sharing one atlas material. That turns about 600 draws into about 27.
3. **Shadows:** none from shadow maps on Low; a blob quad under each car instead. On Mid and High, one 1024 directional shadow map covering about 40 m around the camera's car. No shadow-casting point lights, since each would cost 6 extra scene renders.
4. **Road:** merged, pooled chunks, fog, and a 250 m draw distance on Low.
5. **Textures:** KTX2 everywhere.
6. **Interior detail:** full only for the car the camera is in, LODs everywhere else.
7. **Materials:** Lambert or Matcap for traffic, props and road. Road chunks get vertex-colour shading, since procedural geometry can't be lightmap-baked. MeshStandardMaterial only on player car exteriors on Mid and High.
8. **HUD:** minimal and opaque. On an Intel UHD, one developer found a translucent HTML overlay was the real cost, and a depth pre-pass halved GPU time (Babylon forum, 2025).

**Quality tiers (Low, Mid, High):**
1. **Context check:** create the context with `failIfMajorPerformanceCaveat`. If that fails, the browser is software-rendering, so show "Turn on hardware acceleration in your browser settings" instead of a slideshow.
2. **Starting tier:** the GPU name only picks a starting tier, because Firefox and Safari hide or bucket it.
3. **Benchmark:** a 2-3 s run of the real scene behind the loading screen picks the tier.
4. **Governor:** keeps running, lowering resolution first, then features.
   - It watches render work time, from GPU timer queries where available or else CPU frame time, not just the gap between frames.
   - With vsync, an overloaded GPU also drops to exactly half rate. So a halved frame rate with low work time means Energy Saver, and gets a "plug in or turn off Energy Saver" hint. A halved rate with high work time means overload, and gets a lower resolution.
5. **Manual override** in settings.

### 5.8 CPU and memory
- **Physics starts on the main thread,** behind a small `step(input) → poses` interface.
  - This is the simplest setup, and it adds no input lag; a worker round trip adds up to one frame.
  - The budget at 30 fps is 33 ms: about 2-4 ms of physics plus 3-8 ms of rendering work (estimates).
  - If P1 shows the main thread over budget, the same module moves to a Web Worker. Poses then travel in two `Float32Array` buffers passed back and forth, so nothing is allocated per frame. No SharedArrayBuffer and no COOP/COEP headers either way.
- **No per-frame allocations:**
  - preallocated vectors and quaternions;
  - typed arrays;
  - pools for chunks, traffic instances, ragdolls, particles and network packets (a `DataView` over a reused `ArrayBuffer`).
- **Rapier's wasm heap only grows,** so the ragdoll pool is created at load.
- **Download:** engine about 0.2 MB, Rapier about 1.2 MB, assets the rest of the 20 MB. High-tier textures load later.

### 5.9 Multiplayer
**Lobby flow:**
1. **Create:** a 6-character room code without 0, O, 1 or I. The share link is `/r/CODE`.
2. **Join:** with a nickname. A random client ID kept in `sessionStorage` gets your seat back after a reload.
   - The room stores the build version of whoever created it, and a joiner on a different build gets "Your friend is on a different version; reload".
   - The room DO never runs traffic code, so it only compares builds; it has no version of its own.
   - Vite's hashed file names plus an uncached `index.html` make a reload fetch the new build.
3. **Pick a role:** "my own car" or "seat N in X's car". The DO enforces 3 passenger seats per car, and frees the passengers if their driver switches to a seat.
4. **Start:** everyone readies up. The DO sets the seed and a start time 3 s ahead.
5. **Joining mid-run:** a snapshot of roster, seats, seed, start time, run state and claimed traffic. You ride or spectate until the next run.
6. **Disconnects:** a passenger's or spectator's seat is held for 60 s. Drivers follow the 15 s rule in §5.5.

**Room state must survive hibernation.**
- Durable Objects drop their memory when they hibernate or get evicted. Roster, seats, run state, seed and restart presses live in the DO's SQLite storage, with per-socket identity stored through `serializeAttachment`.
- Timers (`setTimeout`, `setInterval`) are banned, because they stop hibernation.
- Expiries such as the 60 s seat hold are checked lazily whenever a message arrives, with a DO alarm only where something must happen with nobody talking. Each alarm counts as one storage write.
- Deploys: Cloudflare restarts running objects onto new code within minutes. I haven't re-checked the exact timing. So deploy when `/api/status` shows nobody playing.

**Car state:** 33 bytes plus a 5-byte header, 20 times a second.
- Fields: position in centimetres, orientation packed into 4 bytes, linear and angular velocity, steering, throttle, brake and flags.
- On the wire that is about 149 kbps per player each way with 7 peers.
- A car more than 300 m from a peer goes to that peer at 10 Hz. Any car that peer is riding in or spectating always gets 20 Hz.

**Two timelines:**
- **Drivers** see remote cars extrapolated to the present.
  - The error is roughly 5-10 cm in normal driving, and up to about 30 cm in hard weaving at 1 g.
  - Interpolating instead would put them 6-12 m off.
  - Extrapolation is capped at 250 ms, after which the car freezes and fades as "connection lost".
- **Passengers and spectators** see the **whole** world 80-250 ms in the past: the car, other cars, traffic and events.
  - The delay adapts to network jitter. Motion is smoothed with Hermite interpolation over a 3-4 snapshot buffer, and the clock stretches by up to 2% instead of jumping.
  - They have no controls, so the delay can't be felt. Mixing a delayed car with present-time traffic would put them 6 m apart, and a near miss would look like a crash.

**Clock:** NTP-style pings to the room DO, 8 at join and then one every 10 s, keeping the lowest-round-trip sample.
- The accuracy target is under 20 ms, which is 0.6 m of traffic at 30 m/s.
- Corrections under 50 ms are slewed rather than jumped.

**Player cars pass through each other,** as in Quickdrive. Two owners would otherwise disagree about a collision, the hardest problem in this kind of netcode. Rocket League solves it with a paid authoritative server and up to 24 frames of re-simulation per correction, too heavy for weak laptops.

**Spectators:** a third role next to driver and passenger, stored as `{role: spectator, target, camera}`. Spectators count toward the 8-player cap.
- **What they run:** the passenger timeline, with no seat, no avatar, no controls and no car physics. They do run cosmetic ragdolls.
- **Cockpit camera:** puts you at the target driver's head, following their synced head direction. Hold the mouse button to look around.
- **Changing target:** next and previous player keys, or click a name.
- **When the target is gone:** if the target crashes, the camera follows their ragdoll for a few seconds, then moves to the next driver. A target who leaves is handled the same way.
- **Cost:** no extra bandwidth, because every client already receives every car's state.

**Passenger extras:** horn and hazard lights, as tiny reliable events.

**Voice:** Discord in v1. In-game voice later would go through Cloudflare's SFU (about 0.81 GB per 8-player room-hour), not an 8-way mesh.

### 5.10 Audio
- **Engine:** 3-4 looped samples per engine type for different RPM bands, crossfaded with equal power and pitched by RPM. Google's Racer case study chose samples over synthesis for CPU reasons.
- **Other sounds:** tyre squeal and wind scaled by speed; a traffic whoosh using `playbackRate`; crash and glass one-shots.
- **Limits:** `equalpower` panning, a cap of about 24 voices, and engine loops only for the 3 nearest remote cars.
- **Sources:** sound sources weren't researched, so check each file's licence.

### 5.11 Assets
| Need | Source | Licence (checked on the page unless noted) |
|---|---|---|
| Traffic car exteriors | Kenney Car Kit; Quaternius Cars Pack | CC0; CC0 |
| Occupants and ragdolls | Kenney Animated Characters; Quaternius Universal Base Characters | CC0; CC0 per search snippet only, so verify before use |
| Textures, sky HDRIs | ambientCG; Poly Haven | CC0; CC0 |
| Misc props | Poly Pizza | Per model, mostly CC-BY (credit required) |
| Cockpit | Model it in Blender | Yours |

Avoid Mixamo: its terms forbid redistributing raw files, and serving models to every browser may count.

**Pipeline:** Blender → glTF → meshopt + KTX2 → a budget script that fails the build if a model exceeds its triangle, draw-call or texture-memory limit.

---

## 6. Hosting

### 6.1 Free setup, no card
| Piece | Host | Free limit | Card |
|---|---|---|---|
| Game files and API, one origin | Cloudflare Worker with static assets | Static asset requests are "free and unlimited". API: 100,000 Worker requests/day. | Product pages say "no credit card required" |
| Rooms and gatekeeper | Cloudflare Durable Objects, Free plan | 100,000 requests/day, 13,000 GB-s/day, reset 00:00 UTC. Incoming WebSocket messages count 1 per 20. | Same |
| Direct connection setup (STUN) | Cloudflare STUN | Free and unlimited | No |
| Relay for players who can't connect directly (TURN) | Cloudflare Realtime TURN | 1,000 GB/month. Billed only for data Cloudflare sends to the relayed player. $0.05/GB after. | **Unclear** (§6.6) |

**Why one origin:** game files and API deploy together in one command, so they never mismatch, and there's no CORS setup. Cloudflare's docs say static asset requests don't run the Worker. Whether they keep serving once the Worker's daily quota is gone isn't documented. The client covers that case anyway: if the page loads but the API doesn't answer, it shows the "busy until midnight UTC" message.

**Disqualified, as of 2026-12-11:**
- **Koyeb and Fly.io** need a card.
- **Hugging Face** server Spaces need a paid plan.
- **Deno Deploy** shuts down around April 2027.
- **Oracle, Google Cloud and Azure** need a card, and AWS's free plan ends after 6 months.
- **Vercel** closes WebSockets after 300 seconds, so it can't host rooms. It could host only the game files.

### 6.2 How many players and lobbies
Each player costs about 33 billed Durable Object requests per hour: clock pings, lobby messages and connection setup. Car state never touches the server from P5 on.

| | With TURN working | Without TURN |
|---|---|---|
| 100 players at once (about 13 lobbies of 8, or 25 of 4) | About 22 hours a day. TURN's monthly 1,000 GB runs out first; requests stay under 82% of the daily quota even at 24 hours. | 24 hours a day on the server side, but some players can't connect to some friends |
| Around the clock, every day | About 94 players | About 110 players (requests) |
| Everyone plays in one 4-hour evening | About 560 players (about 70 lobbies) | About 660 players |
| P2-P4, with car state relayed through the room | One 8-player lobby for about 3.5 hours a day, or 100 players for about 17 minutes | same |

- **Lobbies are not a limit of their own.** Each lobby is its own Durable Object, and the number of objects is unlimited.
- **The relay setup in P2-P4 is enough for building and playing with your friends.** Opening the game to strangers needs P5 (direct connections) and P8 (gatekeeper, rate limits) first.
- **One timer in the room code** keeps every room awake and drops capacity to about 226 player-hours a day.
- **Assumptions behind these figures:**
  - a 22% relay share (a 2016 measurement; P5 measures the real one);
  - 30-minute sessions;
  - estimated packet overhead;
  - only one side of each relayed pair needing TURN.

### 6.3 Backend language: TypeScript
- **"JavaScript uses a lot of CPU" doesn't apply to this server.** 100 players send it about 12.5 messages a second in total. In a 2026 single-core benchmark, Node with the `ws` library handled 45,000 round trips a second, against 54,000 for a C implementation (Lemire, 2026-10-10).
- **Cloudflare bills by request count and running time,** at a fixed 128 MB per object. A leaner language saves nothing there.
- **The heavy CPU work runs in the players' browsers:** rendering and physics. The physics engine is Rust compiled to WebAssembly, so the hottest code already isn't JavaScript.
- **Rust also runs on Cloudflare** through `workers-rs`, including hibernation. It would gain nothing here, cost learning time, and stop you sharing types with the game code.
- **On a paid VPS one day,** with tens of thousands of connections, use Node or Bun with uWebSockets (about 5.4 KB per idle connection in a vendor benchmark), or Go.

### 6.4 "Server busy" handling (built in P8)
One mechanism per failure:

| Failure | What stops it | What the player sees |
|---|---|---|
| Lobby full (from P2) | The room rejects a 9th player | "This lobby is full (8/8)" |
| Too many players for today's request budget | The gatekeeper DO keeps a live count. Each room reports its own billed requests (WebSocket messages ÷ 20, HTTP and RPC calls × 1) whenever a message arrives and 5 minutes have passed. Rooms that stop reporting for 10 minutes drop off the count, so a vanished room can't fake "busy". | No new lobbies at 85% of the daily budget, no new joins at 95%: "KinDrive is full right now" plus a countdown |
| Relay allowance running out | A Worker cron job every 15 minutes reads month-to-date TURN usage from Cloudflare's analytics. Relay credentials pause when today's share (remaining GB ÷ days left in the month) is used, and fully at 900 GB. | Only players whose network needs a relay: "Your network needs a relay, and today's relay allowance is used up. Try another network, such as a phone hotspot." |
| Daily quota actually exhausted (00:00 UTC reset) | Nothing on our side; Cloudflare returns errors | "Today's free capacity is used up. Back at 05:30", converted to local time, checked again every few minutes |
| Out-of-date build | Room build check | "Reload to get the latest version" |

**Joins go through a normal web request first** (`POST /api/join`), because browsers hide why a WebSocket connection failed.
- The answer is a room ticket, or HTTP 503 with `Retry-After` and a typed reason: `SERVER_BUSY`, `DAILY_QUOTA`, `ROOM_FULL` or `VERSION_MISMATCH`.
- **Retries** are at least 60 s apart, with random jitter on top, and stop after 3. After that the player gets a "Try again" button, so a queue of waiting players can't eat the quota it is waiting for.

**Abuse limits:**
- **Rate limits:** per IP and per client ID on create, join and relay credentials. Cloudflare's rate-limiting binding is unverified for the free plan; if it's unavailable, counters live in the gatekeeper.
- **Relay credentials:** issued only with a valid room ticket, and short-lived (1 hour, renewed while in a room).
- **Relay fallback:** the P5 fallback of sending a peer's car state through the room server switches off past 50% of the daily budget, because one relayed room costs about 8 billed requests a second.

**Running games** are protected by keeping the last 5-15% of the budget for them. If the quota still runs out, those rooms drop too, and players see the quota message.

**Status check:** `GET /api/status` returns `{players, maxPlayers, state, resetAt}`, cached for 30 s. The menu checks it before "Create lobby". `maxPlayers` starts at 100 as a safety cap and gets raised once real usage is measured. There is no separate room cap.

### 6.5 Several free servers with overflow: possible, too early
**How it would work:**
- A redirect from a Vercel page can't move a game connection, because browsers refuse to follow redirects on WebSockets (WHATWG spec). So the game client chooses.
- The game ships a list of server addresses and asks each for `/api/status`, with a 2 s timeout so a sleeping free server doesn't stall the menu.
- It picks a server at random, weighted by free slots, so everyone doesn't pile onto the same one. It moves to the next on a 503.
- The first letter of the room code names the server, so friends with the same code reach the same server.
- AWS GameLift and Microsoft PlayFab clients also work from a fixed list of regions; their final placement happens on their own servers.

**The rules that limit it:**
- **One free account per provider.** Railway says "one account per person". Supabase is explicit too. Cloudflare's terms forbid use "intended to circumvent … usage limits, quotas", and Vercel and Render have similar clauses. Several Cloudflare accounts risks losing all of them.
- **One account each on different providers** was not found to be against any terms. The no-card candidates are Railway Free ($5/month of usage credit) and Render Free (5 GB/month outbound, sleeps after 15 minutes idle).
  - Neither runs Durable Object code, so the room logic would need a Node `ws` version beside the Cloudflare one.
- **Extra servers add lobby capacity and keep the game up through one provider's outage.** They don't lift the relay ceiling, because every server would still hand out credentials from the same Cloudflare TURN account.

**Verdict: wait.**
- Rooms are temporary and nothing is stored, so the server letter, the server list and the second adapter can all be added later without migrating anything.
- One Cloudflare account already covers about 100 players at once for most of each day.
- Build overflow when the gatekeeper's logs show real players getting the busy screen.

### 6.6 Open question: does Cloudflare TURN need a card?
**The evidence is mixed:**
- Cloudflare's product pages carry a site-wide "no credit card required" footer.
- A community report describes a billing screen when setting up TURN.
- One project (streamlit-webrtc) removed its own "no credit card" claim for Cloudflare TURN in September 2026.

**Test now** (Next, item 1): create a TURN key on a Cloudflare account with no card.

**If it needs a card, pick one branch:**
- **(a) Add a card.**
  - Usage stays $0 under 1,000 GB a month, and the gatekeeper paces relay use below 900 GB.
  - The remaining risk is small: credentials handed out before a cap kicks in stay valid for up to an hour.
- **(b) Stay card-free.**
  - The lobby side keeps the "Without TURN" capacity in §6.2.
  - Connection failures happen per pair of players: someone on a strict network may reach some friends but not others.
  - **Peer forwarding (design, untested):** a friend whose browser reaches both players carries their car state. That costs the friend about 2.7 KB/s of upload per forwarded direction.
  - It can't help a player whose network blocks all UDP, such as some school and office networks. Only TURN over port 443 works there.
  - Metered's free TURN gives only 500 MB a month, about 4 relayed player-hours.
  - Hugging Face reportedly offers TURN with 10 GB/month free. That is unverified and its terms weren't checked.

---

### 6.7 India routing (found after the P2 deploy, 2026-12-11)
Measured from the owner's connection in India (`loc=IN`):

| Destination | Result |
|---|---|
| Cloudflare's own sites | Served from Delhi (DEL), 20-80 ms connect |
| The KinDrive Worker (free plan) | Served from Paris (CDG), 306-660 ms connect, 1.1 s to first byte |
| Car update relayed through the room | 1.2 s median, 2.8 s p95, gaps up to 2 s |
| AWS Mumbai (ap-south-1) | about 75-80 ms connect |
| AWS Singapore, AWS Paris | 250-325 ms, 220-350 ms |
| Vercel edge | Mumbai (bom1), about 20 ms connect |

- Cloudflare chooses the data center for free-plan traffic; no free setting moves it to India. Other players' ISPs may route differently (check `https://kindrive.kindrive.workers.dev/cdn-cgi/trace`, line `colo=`).
- Vercel (connections cut after 300 s on Hobby, no shared state between instances), Netlify Server (Ohio or Frankfurt only) and Render (no India region; nearest Singapore) cannot host the room server in India.
- Options with servers in India: AWS EC2 in Mumbai (Free plan: no charges, ends after 6 months or when the $100-200 credits run out; 100 GB/month free egress; about 25 MB per player-hour with batched car states), Oracle Always Free in the home region (2 OCPU / 12 GB Ampere, 10 TB/month egress, idle instances reclaimed), Azure for Students (needs a college email).
- Decision: direct connections between players in P5, with the room-server relay as fallback and a Mumbai relay added only if many pairs need it. The room logic (`server/room.ts`) is platform-independent, so a Node.js host needs only a new adapter.

## 7. Phases

Each phase ships something people can play. Effort assumes one person working part-time; durations are rough guesses. Phases were reordered on 2026-12-11: settings dialog added to P3, direct connections moved up to P5, new physics (P6) and graphics and weather (P7) phases, and opening to strangers moved into the launch phase (P8).

### P1: Solo drive in traffic (6-8 weeks) - DONE
**Status (2026-12-11):** built, 13 commits. Still to check by the owner: the UHD 620 floor-laptop exit checks, older desktop and battery spot checks, Firefox and Safari.
**Update (2026-12-22):** reviewed again with phases 2-4 (temp/review-phases-1-4.md, 26 findings) and fixed: a solo start on the shoulder, pause and look-back behaviour, quality switching, frame pacing, nearby traffic. The low tier was measured on an AMD integrated GPU, not on an Intel Iris Xe.

**First task:** port `temp/bench/rapier_bench.mjs` to Jolt and run both on a UHD 620-class laptop in Chrome.
- The scene is 8 vehicles, 30 bubble traffic cars and 8 ragdolls.
- Only Jolt's init script exists so far, so its vehicle and ragdoll scene has to be written.
- Choose the engine before any car handling is built. If Jolt is at least 30% faster there, switch.

**Then:**
- Vite + TypeScript project.
- Physics on the main thread behind the `step()` interface.
- One player car with the arcade layer, and keyboard and gamepad input.
- Endless highway chunks.
- Conveyor-lane traffic with the bubble and promotion.
- Render-only oncoming traffic.
- Chase, wide and cockpit cameras, using a cockpit built to the real triangle and texture budget (not a placeholder).
- Speed HUD, quality tiers, the governor, and a performance overlay (`renderer.info`, frame and physics timings).

**Exit check:**
- **On a UHD 620 laptop:** p90 frame time ≤ 33 ms at 720p internal, in the cockpit view, with 60 traffic cars.
- **Physics:** ≤ 4 ms median and ≤ 8 ms p99 in the benchmark scene. If the main thread misses its budget, move physics to the worker now.
- **On Iris Xe:** p90 ≤ 16.7 ms at 1080p, render scale ≥ 0.75.
- **Spot checks:** one older desktop with integrated graphics, and one laptop on battery.
- **Download:** first load ≤ 20 MB.
- **Memory:** no garbage-collection pause over 5 ms in a 5-minute drive.

**Ships as:** a single-player browser game.

### P2: Friends online, everyone in their own car (3-5 weeks) - DONE
**Status (2026-12-11):** built by 4 parallel workstreams, reviewed once, fixed; 649 tests. Live at https://kindrive.kindrive.workers.dev (Cloudflare free plan).
**Update (2026-12-22):** away rule for hidden tabs in every phase and role, a limit on fast presses, rooms adopt a new build when empty, the clock survives a sleeping computer, the leader can remove a player. Protocol version 4.
- Passed locally: 30-minute 8-bot soak with injected delay, jitter and stalls; final 8-bot run (worst remote-car correction 0.94 m per frame at 15 fps, 0.77 m at 60 fps); restart rule, 15 s rule, away rule, lobby full, version check; two-player Brave check.
- Not verified: 2 humans on different networks for 30 minutes; Firefox and Safari traffic match.
- Found after deploy: from India, Cloudflare's free plan serves the Worker from Paris (section 6.7). Car updates arrive about 1.2 s late. Fixed by P5.
- Left for later: reloading mid-run puts the car back at its spawn slot (fix in P3, must land before P4 or it becomes a free respawn); traffic hits are only on the hitter's screen; smaller review items (duplicate tab, socket-cap message, room build from first joiner, leave holds the seat, late frames after an early restart, clock after sleep, per-address rate limits).

**Scope:**
- Worker with static assets, and a room DO with SQLite-backed state and no timers.
- Codes and links, roster, ready and start, seed and start time, clock sync.
- Car state relayed through the room's WebSocket at 20 Hz, with remote cars extrapolated and passing through each other.
- The all-connected-players restart, with a new seed each run.
- Joining mid-run: the newcomer waits in the lobby screen until the next run, since riding and spectating arrive in P3.
- The 15 s driver-disconnect and hidden-tab rule, the build check, and lobby full.
- A headless bot client (Node, the same netcode, scripted driving), so 8-player tests don't need 8 people.

**Exit check:**
- 8 clients (bots plus 2 humans on different networks) in one room for 30 minutes.
- With injected delay, jitter and 200 ms stalls on the WebSocket, remote cars never jump more than 1 m outside crashes. Packet loss shows up on TCP as stalls, so stalls are what to inject here.
- Traffic matches within 1 mm across Chrome, Firefox and Safari at the same session time, and discrete decisions (slots, lane changes) match exactly.
- A restart with one player not pressed does nothing; their press starts the run everywhere.

**Ships as:** friends driving together in the same traffic.

### P3: Passenger seats, spectating and the settings dialog (3-4 weeks) - DONE
**Status (2026-12-12):** built by 5 parallel workstreams, reviewed once, fixed; 1049 tests.
**Update (2026-12-22):** the passenger and spectator delay can grow to 3 s (it was capped at 1 s, and judged too low from countdown states), and the view waits for late data instead of guessing.
- Passed: 7-bot scenario against the local room server, 42/42 checks (roles and seats, refused seat, leave car, standing roles across restarts, mid-run joiner rides, rejoin restores the car 0.0 m from its last position, horn to all, head relay and keepalive); passenger view of the host car vs the driver's pose p95 0.07-0.15 m (limit 0.3); passenger and spectator per-frame jumps at most 0.4 m (limit 0.5); three-player Brave check (driver, passenger, spectator, hazards from the back seat, run menu, reload mid-run); solo 60 fps in all cameras.
- Decisions: the lobby choice is a standing role; mid-run riding or spectating lasts one run; playback delay 80-3000 ms (bad links get a longer buffer); traffic hits only on real impacts; a fixed 10 s minimum gap between run starts per room (storage-write budget).
- Fixed on the way: traffic could be driven through (promoted traffic floated); the connection dropped role refusals and horn events; car states stamped with a stale run time after a clock snap; a viewer's first frames jumped.
- Not verified: Firefox and Safari; the UHD 620 floor laptop; players on different networks.
- Left for later: traffic hits are only on the hitter's screen (P4 shares them); the standing role isn't shown after a reload, and a mid-run joiner stands as a driver by default; horn timing relative to the car on bad links; head direction drawn at present time on the playback timeline; "Leave car" during the 3 s countdown does nothing; the lobby can sit up to 10 s with everyone ready during the run-start gap.

**Scope:**
- Seat picker.
- The passenger and spectator timeline.
- Free-look.
- Avatars with head-direction sync.
- Horn and hazards.
- The spectator role: target picker and the three cameras.
- Pause-menu switching between riding and spectating. A driver's "leave car" counts as out for the run.
- Mid-run joiners can now ride or spectate.
- The room server keeps each slot's last car state and sends it on join and rejoin. Mid-run joiners see every car at once, and a reload mid-run puts your car back where it was instead of at the start (P2 leftover; must land before P4).
- **Settings button** in the top-right corner, on the menu and during a run. It opens a settings dialog:
  - Graphics: quality tier (auto, low, mid, high), resolution scale, shadows, view distance, frame-rate cap.
  - Controls: key list, steering sensitivity, gamepad dead zone, invert look.
  - Camera: default view, field of view, mouse-look sensitivity.
  - Display: speed in km/h or mph, show or hide the HUD and hints.
  - Audio: master, engine, effects and UI volume. The section shows "Sound arrives in a later update" until P8.
  - Saved in the browser. Opening it during a multiplayer run does not pause the run. Esc closes it. F4 still cycles quality.

**Exit check:**
- No judder in the passenger or spectator view at 20 Hz with 150 ms jitter.
- A driver's near miss also looks like a near miss from the back seat.
- A spectator cycles all three cameras and every target with 5 drivers on the road, and has no control over any car.
- A player who reloads mid-run comes back in the same place, as a ghost for 3 s.
- Every setting applies immediately, survives a reload, and the dialog never drops the frame rate below the tier target on the floor laptop.

### P4: Crash, ejection and run rules (3 weeks) - DONE
**Status (2026-12-14):** built by 5 parallel workstreams, reviewed once, then fixed together with an independent audit (bug-report/bug-report-2026-12-12-1318.pdf, 15 findings: 14 fixed, BUG-006 room-creation rate limit moved to P8); 1433 tests.
**Update (2026-12-22):** wrecks coast from the real motion after the impact, late joiners and reloaders get this run's crashes and hit cars, a driver who is out stays out after a room restart, held keys no longer press buttons in panels that just opened. Saving every out at once costs at most 18 writes for 3 runs with 4 players (it was 12); a script that loops start and everyone out can reach 24 a minute with 2 drivers and 60 with 8. 7-bot runs: 71 of 71 checks after a fix in the scenario (it read a bot one frame too early); in one of two runs the 15 fps bot saw a car on a faulty link move 1.03 m too far in one frame (limit 1 m, the same known 0.9 m correction cap as above, still open).
- Passed: probe tests (29 km/h wall: hard hit only, Δv 8.0-8.5 m/s; 54 km/h wall: ejection, Δv about 15 m/s; 15 degree scrape at 108 km/h: no ejection, at most 7.9 m/s; 15 cm curb: nothing), on the real median and guardrail as well as test walls; same launch for every occupant on every client; 8 ragdolls on this PC: step p99 1.8 ms (0.9 ms without), viewer ragdoll-only step p99 1.3 ms; Low cap of 4 engages; crash frame 1.5-2.4 ms with the warm-up (21-44 ms without it); three-player Brave check (crash of a driver with a passenger, crash menu with Ride with, results on every client, no console errors).
- 7-bot scenario against a local room server (71 checks, Phase 2-4): 4 of 6 runs passed every check (3 by workstream D, 1 on the merged main). One run failed "near miss from the back seat" (rider view p95 0.94 and 2.12 m, max 18 m, limit 0.3 m; the first run after a cold server start; its full log was not kept, cause not found). One run failed the remote-car jump check with 1.14 m (limit 1 m; the known 0.9 m per-frame correction cap on a faulty link).
- Decisions: barriers are tapered convex blocks, not the road mesh (scrapes slide, square-on hits still eject); remote ragdolls never collide with cars; claims at most 32 per driver per run and only within 60 m of the claimer's last frame; crash reports checked against the car's last relayed frames; result distance at most 100 m/s of run time; at most 4 sockets without a hello; a run end with results is saved at once (write bound: run loops 19 a minute, 4-player evening 12 for 3 runs).
- Not verified: Firefox and Safari; the UHD 620 floor laptop (8-ragdoll p99 target 8 ms); players on different networks.
- Left for later: the rider-view outlier above; the 29 km/h square-on margin is thin (0.47-0.98 m/s under the 9 m/s threshold); claims still queued when the link is down at the crash are dropped; claimed ids are kept in memory only, so after a wake an id can be relayed twice; deliberate bot median crashes occasionally slide along the barrier in real time (the ram fallback covers it); POST /api/rooms has no rate limit (P8, with the other per-address limits).

**Scope:**
- Crash detector and hard-hit effects.
- Eject event and crash-pose snap.
- Ragdoll pool and seeded launch.
- Windshield shatter and ragdoll camera.
- Traffic claims, with ghosts for non-owners.
- Wreck despawn.
- The crash menu (ride or spectate).
- Run states and the end-of-run results screen.

**Exit check:**
- The probe cases pass as automated tests:
  - 29 km/h into a wall: no ejection.
  - 54 km/h into a wall: ejection.
  - A 15 degree scrape at 108 km/h: no ejection.
  - A curb: nothing.
- With 4 occupants, every client shows the same launch directions.
- With 8 ragdolls, physics p99 stays at or under 8 ms on the floor laptop, or the Low caps engage.
- No frame over 50 ms at the moment of a crash.
- **In a 5-car run:**
  - A crashed driver lands in a free seat through "Ride with".
  - Two players racing for the last seat end with exactly one seated.
  - A crashed player can never drive again that run.
  - The last crash brings up results on every client.

### P5: Direct connections between players (3-4 weeks) - DONE, friends test open
**Status (2026-12-22):** built in 9 steps (temp/handoff-phase-5.md), reviewed once (12 findings, none critical: 11 fixed, one half documented as a known limit); 1730 tests. Protocol version 5. Live as build 1d449cc254, checked there with driving and a crash. No TURN, no Mumbai relay, no new package for players (`werift` only for the bots).
- Passed on this PC: 3 Brave windows direct 0.06 s after joining, 5 positions a second to the room while everybody is direct and 20 when not; a friend sees a crash after 34 ms with the room 1 s behind, played once, same ragdolls; 7 bots with real WebRTC and 1-3% loss (21 of 21 pairs direct, largest jump 0.57 m at 15 fps, 0.26 m at 60 fps); the same bots without links (0.90 and 0.51 m); network code with 7 peers 0.07 ms a frame on average at 144 fps (about 0.16 ms a frame at 60 fps), p99 0.66 ms, one frame of 2.5 ms.
- Relayed pair on the live site from India: 145 ms one way in this test (the room ran in Europe). The 1.2 s of section 6.7 did not show up that evening.
- Clocks: up to 100 ms apart right after joining. In two runs with 7 bots on this PC at most 18 ms after 7 s, and 26 ms after 10 s but 7 ms after 19 s (target 20 ms). On the live site two windows were 27 ms apart in one run. No correction was built; between real networks this is unproven, and the console prints it.
- Not verified: 8 players across 3 networks, the delay p95 between two players in India, the real share of relayed pairs (each needs the friends; the browser console prints all three), Firefox and Safari, 1 ms per frame on the floor laptop.
- Found on the way: with many drivers the lobby was taller than a small screen and "I'm ready" out of reach; it scrolls now.
**Why:** from India, every car update now goes through Cloudflare's Paris data center and arrives about 1.2 s late (section 6.7). Sent straight from browser to browser, it should arrive in tens of milliseconds between friends in India (estimate, to be measured here).

**Scope:**
- WebRTC full mesh, with signalling (introductions) through the room server.
- An unreliable, unordered `state` channel for car states and a reliable `events` channel for crashes, seats and claims.
- Free STUN (Cloudflare or Google).
- A green, yellow or red link light per player in the lobby, showing direct or relayed and the delay.
- Fallback for pairs that cannot connect directly: the existing relay through the room server. If many pairs need the fallback, add a relay in Mumbai (AWS EC2, section 6.7) running the same room code under Node.js.
- TURN stays off unless the owner decides otherwise (section 6.6).

**Exit check:**
- 8 players across at least 3 networks, including a phone hotspot, all connect directly or through the fallback, and see which in the lobby.
- Between two players in India with a direct connection, car-state delay p95 is measured and logged, and the remote car's per-frame correction stays under 1 m.
- The share of direct and relayed connections is logged through `getStats()`.
- With 1-3% injected loss on the data channels, motion stays smooth.
- Network work stays at or under 1 ms per frame on the floor laptop with 7 peers.

### P6: Real driving physics and better ragdolls (4-6 weeks)
**Goal:** handling with the depth of a driving simulator at highway speed, the feel players know from traffic-weaving servers such as No Hesi, while staying drivable on a keyboard.

**Plan reviewed 2026-12-22, before building.** Added: measured starting point, targets per car, build order, what must not break, what is left out.

**Starting point (measured, `temp/tools/p6car.ts`, flat road):** 0-100 km/h in 5.1 s, top 187 km/h, braking 100-0 in 32 m, full lock at 100 km/h gives 1.10 g with a slide angle of 0.6 degrees, handbrake plus steering for 1 s at 80 km/h turns the car 28 degrees with 1 degree of slide. So the car runs on rails: grip never runs out, whatever the player does.

**Scope:**
- Tyre model per wheel: grip from slip (sideways and lengthwise together), a peak and a fall behind it, less grip per kilo on a heavily loaded wheel. It replaces the grip of Rapier's vehicle controller; the controller keeps the suspension. A grip factor per step is built in for the wet roads of P7.
- Weight transfer under braking, acceleration and cornering, from forces that act at the road and a centre of mass at a real height; suspension tuned per car.
- Drivetrain: engine torque curve, gears (automatic by default, manual in the settings), rev limiter, engine braking; wheels that can spin and lock. Handbrake and drifts follow from the tyres, not from special rules.
- Air drag and downforce that grow with speed.
- Three cars with the same body: hatchback, sedan (default), sports car. Mass stays close to 1,200 kg, so a hit against traffic costs about the same speed as today.
- Assists, all on by default, each with a switch in the settings: ABS, traction control, stability control, steering help (the front wheels never turn further than the tyres can use, and follow the slide).
- Gear and revs in the HUD and on the cockpit's rev counter (today that one is made up from the speed).
- Ragdolls: body tension that goes limp on impact and fades, less stiff tumbling in the air, sliding with a believable stopping distance, no visible gaps in the joints at speed. (Joint limits and collisions with traffic and the road edge exist since P4.)

**Targets per car** (assists on, flat dry road; the tests hold these ranges):

| | Hatchback | Sedan | Sports car |
|---|---|---|---|
| 0-100 km/h | 7.5-9.5 s | 5.5-7 s | 3.8-5 s |
| Top speed | 180-200 km/h | 205-225 km/h | 230-245 km/h |
| 100-0 km/h, ABS on | 34-42 m | 32-40 m | 29-37 m |
| Sideways grip at 100 km/h | 0.85-1.05 g | 0.9-1.1 g | 1.0-1.25 g |

(The stopping distances were 2 m longer in the first version of this table; that would have made the sedan brake worse than today's car, 32 m.)

**Steps:**
1. Measuring tool and the numbers of today's car (done, above).
2. Tyres, engine and gearbox as plain functions, tested without a physics world.
3. The new car on top of them, with the three cars and the four assists.
4. Everything around it: crash thresholds, pause, ghost, reload in the middle of a run, reverse, wrecks, viewers; the bots drive the new car.
5. Settings, keys for the manual gearbox, HUD and cockpit.
6. Ragdolls.
7. Cost, checks in Brave, README, one review, fixes. Deploy only with the owner's approval.

**What must not break:**
- A new player on a keyboard, assists on, has it no harder than today: a lane change at 130, 150 and 200 km/h ends straight and in the next lane or two; holding full lock slides wide but does not spin.
- Low speed: the car stands still on a slope, does not creep or shake, and reverses with S.
- The crash rules of P4: 29 km/h into a wall is a hard hit, 54 km/h an ejection, a 15 degree scrape at 108 km/h nothing. Hard braking, kerbs and drifts never count as a crash.
- Rooms: no change to the protocol or the server. The choice of car is the player's own setting and applies from the next run; other players see the same car body as today.
- No allocation per step in the car code; the car costs at most 50 microseconds a step on the development PC (today 7).

**Exit check:**
- The targets above, as tests, plus a lane change at 150 km/h with assists on that does not spin the car, and one with all assists off that can.
- The P4 crash tests and the 7-bot scenario pass, with and without direct links.
- Physics stays at or under 4 ms median and 8 ms p99 on the floor laptop in the benchmark scene (owner's laptop; on the development PC the step is measured before and after).
- Keyboard and gamepad feel controllable in a 10-minute test drive (owner).

**Left out on purpose:** different car bodies and friends seeing which car you drive (P7, with the new models), engine and tyre sounds (P8), tyre smoke and skid marks (P7), damage that changes the handling, a clutch pedal, steering-wheel hardware.

### P7: Graphics and weather (7A weather and light, 7B models)
**Goal:** a highway with mood: changing weather and light, busy traffic, wet roads at night. The look is KinDrive's own; other games are references for mood and features, not something to copy.

**Decisions of the owner (2026-12-22):** weather and time are random, or picked (solo: in the menu; in a room: by the leader). Models: free ready-made ones (CC0), checked, improved and optimised before they go into the game. One deploy, at the very end. Settings that run on a normal PC, and a High that is smooth with friends on a PC with a graphics card.

**Measured before (dense traffic, 1080p; median GPU time chase / cockpit):** AMD Radeon in the processor: Low 0.7 / 1.1 ms, Mid 1.2 / 1.9 ms. RTX 3050 Laptop: Mid 2.3 / 3.4, High 2.5 / 3.5. CPU 1.1 to 1.5 ms. 29 to 73 draw calls. Tool: `temp/tools/p7perf.mjs`.

**Budgets, worst weather (heavy rain at night), dense traffic, cockpit, p90 of GPU and of CPU time:**
| Level | For | Target | On this PC |
|---|---|---|---|
| Low | weak laptop (UHD 620 class) | 30 fps, 720 rows | AMD at most 5 ms (a UHD 620 is about 3.5 times slower) |
| Mid | normal PC, graphics in the processor | 60 fps, 1080 rows | AMD at most 11 ms |
| High | PC with a graphics card | 60 fps, up to the screen's rate | RTX 3050 at most 9 ms alone, 11 ms with 8 players |
CPU at most 5 ms everywhere. First download at most 20 MB. No stutter when the weather changes: nothing is compiled or built during a drive.

#### 7A: weather and light (code only)
1. **Plan and measuring tool** (this section, `p7perf.mjs`).
2. **Conditions:** `src/world/conditions.ts`, a pure function of (run seed, choice, run time): cloud, rain, fog, wetness, hour. Same on every screen, any run time can be asked for (riders see the past). Random runs change weather every few minutes with slow blends, the clock moves; a picked weather or time stays. The room keeps the leader's choice (`sky`) and copies it into the run; protocol 6. Also in protocol 6: every player's car, for 7B. Pickers in menu and lobby.
3. **Light and sky:** sky dome shader (gradient, sun, moon, stars, clouds), sun, sky light and fog colours from the conditions, one tone curve on every level. Streetlights and headlights are worked out in the shader of road, roadside and cars (no light objects, no recompiles): lamps repeat every 50 m, so any number costs the same. Glows for lamps, head and tail lights; brake lights.
4. **Picture:** Mid and High draw into an HDR target with anti-aliasing, then glow (bloom) and tone curve in one last pass. Low draws straight to the screen.
5. **Rain and wet road:** falling rain, spray behind cars, dark shiny road with puddles, light reflections (Mid: stretched lights; High: a mirrored picture of cars, lamps and sky), lightning in heavy rain. Wet grip through the tyre model (own car only; same for everyone in a run).
6. **Cockpit:** drops on the windshield, wipers that clear them, night interior with lit gauges.
7. **Skids:** tyre smoke and skid marks, own car and friends.
8. **Settings:** what Low, Mid and High mean in words, switches for reflections, glow, anti-aliasing and rain amount; frame rate up to the screen's. The start-up test measures the new worst case.

#### 7B: models
1. **Get and check** the free models: licence of each file, triangles, materials, size, faults. Written down in the repo.
2. **Improve and bake:** a script turns them into one small file per model: right size for our physics, wheels, glass and lights apart, smoothed and rounded where it shows, paint that takes the player's colour, fewer triangles further away, unseen parts removed. A test fails when a model breaks its budget.
3. **Traffic** cars, trucks and buses; then the **three player cars** with their own bodies, also as wrecks. Friends see which one you drive.
4. **Cockpit**, new. 5. **Roadside:** trees, bushes, signs, gantries, bridges, buildings far off.
6. **Rounds of improvement:** look at other three.js driving games, compare pictures side by side, fix the weakest thing first, measure again.

**Must not break:** same traffic, crash and seat positions as before (physics boxes and wheel positions stay); no allocation per frame; other players' names never as HTML; crash effects compiled ahead; old settings still load.

**Exit check:** budgets held on both chips; two browsers in one room show the same weather at the same run time; bots pass with and without links; first load at most 20 MB. Not checkable here: a real UHD 620 or Iris Xe laptop, Firefox, Safari.

**Left out on purpose:** snow, seasons, sound of rain (P8), damage you can see on the bodywork, traffic that slows down in rain (its positions are a formula of time that every client shares).

### P8: Sound, launch and opening to strangers (4-6 weeks)

**Status (2026-12-23):** built, not live. What was built and what is still open: `temp/phase-8-plan.md`.
**Prepared 2026-12-23: `temp/phase-8-plan.md` replaces this part where the two differ,** and corrects the player numbers of section 6.2: a driver costs about 920 requests an hour, not 33.

**Scope:**
- Audio: engine sound per car class (rev and load), tyres, wind, rain, crashes, horn, UI. The settings dialog's audio section goes live.
- Final cockpit, car LODs, mirrors per tier.
- Loading screen with the benchmark.
- Asset budget script in the build.
- Opening to strangers: the gatekeeper, the TURN decision (section 6.6), rate limits, `/api/join`, `/api/status` and the busy screens (section 6.4).
- Deploy.

**Exit check:**
- The verification list (section 9) passes on both reference laptops.
- First load at or under 20 MB.
- A test that pushes the counted budget past 85% and 95% shows the busy screens.
- A test that floods `/api/join` from one address gets rate-limited without affecting other players.

**Ships as:** the full game, safe to share publicly and able to stay free.

### Later (only if wanted)
- A race mode with a finish line, closer to Quickdrive.
- A strict mode where any traffic contact ends your drive.
- Bumper mode: car-to-car collisions using the dynamic proxy and impulse-message design in `research-netcode.md`, tested under injected latency first.
- Several servers with overflow (§6.5).
- In-game voice through the SFU.
- Traffic that reacts to wrecks.
- More road types.
- `WebGPURenderer`.
- Mobile.

---

## 8. Accounts, services and dependencies

| Item | Why | Notes |
|---|---|---|
| Cloudflare account | Worker, static assets, Durable Objects, TURN | Free plan. Workers and DOs are sold as no-card; TURN may ask for one (§6.6). |
| Cloudflare TURN key | Relay for players who can't connect directly | Worker secret. Browsers only get 1-hour credentials. |
| Cloudflare API token (analytics read) | The 15-minute TURN usage check (P8) | Worker secret |
| Domain (optional) | A nicer link than `*.workers.dev` | Not needed |
| Blender | Cockpit and car models | Free |
| npm packages | `three` 0.187.0, `@dimforge/rapier3d` 0.21.0, `jolt-physics` 1.1.2 (benchmark only), `vite`, `vite-plugin-wasm`, `typescript`, `wrangler`, glTF-Transform CLI | Each needs your approval before install |

---

## 9. Verification

- **Happy path:**
  - A room with 8 joins, mixed cars and seats, and a 30-minute run.
  - A crash with 4 occupants, who split between riding and spectating.
  - The last car crashes, results show, and everyone restarts.
- **Performance:** frame and physics timings within §2 on both reference laptops, an older desktop iGPU, and a laptop on battery.
- **Network faults:**
  - Delay, jitter and stalls on the relay; loss on data channels (in the netcode layer, because DevTools throttling doesn't affect WebRTC).
  - A player dropping mid-crash.
  - A driver vanishing for 10 s (car carries on) and 20 s (car out).
  - A seat hold expiring.
  - TURN-only networks.
- **Server limits:**
  - Lobby full; budget gates at 85% and 95%.
  - The relay allowance paused.
  - A simulated quota error.
  - A build mismatch.
  - A join flood from one address.
- **Determinism:** traffic within tolerance across Chrome, Firefox and Safari. The crash probe cases run as automated tests.
- **Regressions:** draw calls, triangles and texture memory logged per build. The asset budget script fails the build when over.

---

## 10. Rollback

No player data is stored; rooms are temporary and accounts don't exist. A bad release is undone by redeploying the previous build: Wrangler keeps past versions and can roll back, so check the exact command in its docs at setup. Deploy and roll back when `/api/status` shows nobody playing, because running rooms restart onto the new code. From P5 on, peer-to-peer transport can be switched off with one flag, falling back to the room relay.

---

## 11. Fragile assumptions

1. **The floor PC can run rendering, physics and networking together at 30 fps.** Nothing has been measured on a UHD 620; the physics benchmark ran on a loaded Ryzen.
   - If P1 fails, Low drops to render scale 0.5, a 20-car bubble, 4 ragdolls and no mirrors, and physics moves to a worker.
   - If it still fails, the floor rises to Iris Xe-class laptops (about 2020 and newer). That gives up most older integrated-graphics PCs, and the landing page has to say so.
2. **Every friend can connect.** This depends on TURN being available without a card, and on the relay share being near 22% (old data, range 0-50%). §6.6 lays out both branches.
3. **Seven WebRTC connections are cheap on a weak CPU.** This is unmeasured. If they are too expensive, car state stays on the room relay, and free capacity falls to the P2-P4 row in §6.2.

---

## 12. Not doing in v1

- **Mobile or touch.** The floor device is a laptop, and touch driving is its own design problem.
- **An open city map.** A streamed highway is the cheapest world that delivers traffic weaving.
- **Soft-body car damage.** Too heavy for the CPU target. Cracked glass and the ejection carry the crash.
- **Player-to-player collisions.** They are the hardest netcode problem, so they come later as a toggle.
- **A finish line or race scoring.** Your rules define a co-op run; a race mode is listed under Later.
- **Respawning.** Your rule.
- **Built-in voice.** Discord is free, and friends already use it.
- **Accounts, progression, cosmetics.**
- **Anti-cheat.** Friends' lobbies; abuse limits only protect the free quota.
- **The WebGPU renderer** until P1's numbers say otherwise.
- **A server that runs physics.** It costs money, and correction rollbacks are too heavy for weak laptops.
- **Several servers** until the busy screen turns real players away.
- **React Three Fiber, Godot or Unity web export.**
- **Copying Quickdrive's name, art or UI.**

---

## 13. Unknowns

- **Whether Cloudflare TURN needs a card.** Owner: you. Settled by the 10-minute test, then branch (a) or (b) in §6.6.
- **A UHD 620-class laptop for testing.** Owner: you. P1 can't finish without one; a friend's will do.
- **Rapier against Jolt speed.** Settled by P1's first task.
- **The real relay share.** Measured in P5.
- **How the passenger delay feels.** Play-tested in P3.

## 14. Assumed (not confirmed by you)

- **Floor PC:** an Intel UHD 620 laptop at 30 fps and 720p. Mainstream: Iris Xe at 60 fps.
- **World:** an endless highway, not a city.
- **Lobby size:** up to 8 players. 4 people per car: the driver plus 3 passengers.
- **Platform:** desktop only, keyboard and gamepad first.
- **Handling:** arcade-leaning car handling on real rigid-body physics, with a simplified powertrain.
- **Eject threshold:** a 9 m/s speed change in 100 ms (a wall at about 33 km/h). Smaller hits don't end your drive.
- **Density ramp:** traffic thickens with distance, so runs end.
- **Run end:** when no car is left driving.
- **Restart:** counts connected players only, and the room leader can remove an idle player.
- **Driver drops:** a driver who disconnects or hides the tab for more than 15 s is out for the run, and passengers never take the wheel.
- **Traffic seed:** new traffic every run.

## 15. Key sources

- **Quickdrive store page:** https://store.steampowered.com/app/5643690/Quickdrive/
- **three.js `WebGPURenderer` manual** (experimental status, `WebGLRenderer` recommended for WebGL2): https://threejs.org/manual/en/webgpurenderer.html
- **Chrome large-scene rendering guide:** https://developer.chrome.com/docs/modern-web-guidance/guides/performance/large-scene-rendering.md.txt
- **WebGPU implementation status:** https://github.com/gpuweb/gpuweb/wiki/Implementation-Status
- **Rapier:**
  - changelog: https://github.com/dimforge/rapier/blob/master/bindings/typescript/CHANGELOG.md
  - rigid bodies: https://rapier.rs/docs/user_guides/javascript/rigid_bodies
  - determinism: https://rapier.rs/docs/user_guides/javascript/determinism/
- **JoltPhysics.js:** https://github.com/jrouwe/JoltPhysics.js
- **Slow Roads case study:** https://web.dev/case-studies/slow-roads
- **Arcade car physics reference:** https://github.com/sergeymakeev/arcadecarphysics
- **PhysX vehicles:** https://nvidia-omniverse.github.io/PhysX/physx/5.4.1/docs/Vehicles.html
- **IIHS airbags:** https://www.iihs.org/topics/airbags
- **Gaffer on Games:**
  - Fix Your Timestep: https://gafferongames.com/post/fix_your_timestep/
  - Snapshot Interpolation: https://gafferongames.com/post/snapshot_interpolation/
  - Networked Physics in VR: https://gafferongames.com/post/networked_physics_in_virtual_reality/
- **Gabriel Gambetta, Entity Interpolation:** https://www.gabrielgambetta.com/entity-interpolation.html
- **Rocket League GDC 2018 slides:** https://media.gdcvault.com/gdc2018/presentations/Cone_Jared_It_Is_Rocket.pdf
- **Cloudflare pricing and limits:**
  - Durable Objects: https://developers.cloudflare.com/durable-objects/platform/pricing/
  - Workers: https://developers.cloudflare.com/workers/platform/pricing/
  - Workers limits: https://developers.cloudflare.com/workers/platform/limits/
  - Realtime pricing: https://developers.cloudflare.com/realtime/pricing/
  - TURN FAQ: https://developers.cloudflare.com/realtime/turn/faq/
  - DO WebSockets: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
  - Static assets: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- **TURN usage share:** https://webrtchacks.com/usage-stats/
- **Lemire WebSocket benchmark (2026):** https://lemire.me/blog/2026/10/10/websocket-servers-in-javascript-node-js-bun-and-deno-in-2026/
- **WebSocket redirects:** https://websockets.spec.whatwg.org/
- **Railway accounts:** https://docs.railway.com/access/accounts
- **Render acceptable use:** https://render.com/acceptable-use
- **Portal requirements:**
  - CrazyGames: https://docs.crazygames.com/requirements/technical/
  - Poki: https://developers.poki.com/guide/requirements-quality
- **Intel UHD optimisation thread (Babylon forum):** https://forum.babylonjs.com/t/need-ideas-on-optimizing-simple-scene-for-intel-uhd/58428
- **Chrome Energy Saver:** https://developer.chrome.com/blog/memory-and-energy-saver-mode
- **Asset licences:**
  - Kenney Car Kit: https://kenney.nl/assets/car-kit
  - Quaternius FAQ: https://quaternius.com/faq.html
  - ambientCG: https://docs.ambientcg.com/license/
  - Poly Haven: https://polyhaven.com/license
  - Mixamo FAQ: https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html
