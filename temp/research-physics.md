# KinDrive: physics engine, vehicle model and crash ejection

Research thread: physics. Written 2026-12-11. Every source below was checked on **2026-12-11** unless a different date is given.

Floor device: Intel UHD 620 laptop with an 8th-gen Core i5, 8 GB RAM, Chrome or Edge on Windows. Up to 8 players, up to 4 seats per car, 40 to 100 AI traffic cars near the players, ragdoll ejection on a hard crash.

How evidence is marked:
- **[measured]**: I ran it myself (npm tarballs, Node scripts). The method is described where it appears.
- **[docs]**, **[changelog]**, **[source]**, **[repo]**, **[npm]**: primary sources, with the URL given.
- **[forum]**: a community post. Treat it as an anecdote.
- **unverified**: I could not confirm it from a primary source.

Quoted text in "quotes" was read verbatim from the raw file, curl output or the npm tarball. Statements without quote marks are paraphrased; some came through a summarising fetcher or a search snippet, and those are flagged where it matters.

---

## 0. TL;DR

- **Engine: Rapier, `@dimforge/rapier3d` 0.21.0 (2026-09-25).** Use the plain build. Switch to `-deterministic` only if you ever need lockstep.
  - It has a JS-native TypeScript API and needs no manual `destroy()` for bodies.
  - It has the features this game leans on: kinematic position-based bodies, `setBodyType`, persistent sleeping islands, 16-bit collision and solver groups, dominance groups, contact-force events with thresholds, contact-filter hooks, a built-in ray-cast vehicle, auto-CCD against static geometry, and a snapshot API.
  - It runs in a Web Worker with no SharedArrayBuffer, and in Node.
- **Runner-up: Jolt, `jolt-physics` 1.1.2 (2026-11-21).**
  - It has the better built-in vehicle (slip-ratio and slip-angle friction curves, engine, gearbox, differentials, anti-roll bars) and the better ragdoll tooling (Skeleton, RagdollSettings, SwingTwist cone limits, pose motors).
  - Its binary is smaller.
  - The costs: manual C++-style memory management (`Jolt.destroy`, ref counts), a fixed 128 MB heap by default, and a multithreaded build that needs COOP/COEP and doesn't work with JS callbacks.
  - Choose Jolt if you want a "real" tyre and drivetrain out of the box and accept the C++ ergonomics.
- **Vehicle model:**
  - One rigid-body chassis with 4 suspension raycasts: the Rapier controller, which is a Bullet `btRaycastVehicle` port.
  - Add a thin arcade layer each tick: steer angle reduced by speed, downforce proportional to v², anti-roll forces, a low centre of mass, a yaw-rate clamp or damping, and a slip-angle grip curve on the rear axle for handbrake drifts.
  - This is what Unity, Unreal and browser indie projects do.
- **Hard crash:**
  - Trigger on a chassis contact (a contact-force event whose force direction is mostly horizontal) **and** a horizontal velocity change over a 100 ms window of ≥ ~9 m/s.
  - Against promoted, equal-mass traffic that means a closing speed of about 65 km/h or more [measured].
  - Don't use per-tick g. Rigid contacts resolve in one tick, so per-tick g reads 50 to 180 g even for moderate hits.
  - With ray-cast wheels, a curb produces no chassis contact and 0 horizontal Δv [measured].
- **Ejection:**
  - Spawn a pooled ragdoll at each seat with the chassis' **pre-impact** velocity plus a seeded random kick.
  - Exclude the own car through collision groups or a contact hook for about 300 ms.
  - Show the windshield break as visuals only.
  - Despawn the ragdoll on sleep or after 6 s, and respawn the car in ghost mode.
- **Traffic:**
  - Kinematic position-based bodies on lane splines, created only inside a physics bubble around players.
  - Promote a car to dynamic **before** contact (proximity plus closing speed), because kinematic bodies act as infinite mass.
- **Biggest risks:**
  - The Rapier-over-Jolt pick rests on API, features and ergonomics. **Jolt's step cost was not measured**, and neither engine was measured on the floor CPU.
  - Rapier's wasm grew from 584 KB gzip (0.19.3) to 1,169 KB gzip (0.21.0) when soft bodies and FEM were added.
  - The 0.x API breaks often.
  - Ragdoll cost on the floor CPU is unmeasured.
  - Spherical joint limits are only reachable through the raw API.

---

## 1. Engines, one by one

### 1.1 Rapier (`@dimforge/rapier3d` and its variants)

**Version and maintenance**
- [npm] `@dimforge/rapier3d` and the `-compat`, `-simd`, `-simd-compat`, `-deterministic` and `-deterministic-compat` variants are all at **0.21.0**, published **2026-09-25** (`npm view @dimforge/rapier3d time`). https://www.npmjs.com/package/@dimforge/rapier3d
- [changelog] JS 0.21.0 is dated "24 September 2026". Its headline is soft bodies (`World.createSoftBody`, FEM solver), and "the npm builds enable `fem`". It is a breaking release: `PhysicsPipeline.step`, `RigidBodySet.remove` and the `World` constructor all take a new `SoftBodySet`. https://github.com/dimforge/rapier/blob/master/bindings/typescript/CHANGELOG.md
- [changelog] JS 0.20.0 (08 August 2026) moved to Rapier 0.35, with these changes:
  - "rewritten sleeping (persistent islands)";
  - "a sweep-based CCD that is now enabled by default against fixed colliders";
  - "a reworked narrow-phase/solver and a broad phase tuned for large mostly-static worlds".
  - It also moved the `-compat` package files into `dist/`.
  Same URL as above.
- [repo] The old `dimforge/rapier.js` repo was archived on **2026-07-12**. The bindings now live in `bindings/typescript` of `dimforge/rapier`, which was last pushed 2026-11-01, has 6,270 stars and 129 open issues (GitHub API). https://github.com/dimforge/rapier.js and https://github.com/dimforge/rapier
- [repo] An open PR from 2026-11-13, "fix: spin up and lock vehicle wheels from engine and brake", shows the vehicle controller is still being worked on. https://github.com/dimforge/rapier/pull/1076
- Licence: Apache-2.0 (package.json).

**1. Vehicle controller**
- [source] `DynamicRayCastVehicleController` is "ported and modified from Bullet's `btRaycastVehicle`". https://github.com/dimforge/rapier/blob/master/src/control/ray_cast_vehicle_controller.rs
- [source] The friction model is simple:
  - The side impulse comes from a bilateral constraint, scaled by `side_friction_stiffness` (default 1.0).
  - The forward impulse is clamped by `max_imp = wheel_suspension_force * dt * friction_slip` (default `friction_slip` 10.5).
  - Over that clamp, a `sliding` flag kicks in.
  - There is no slip-angle or slip-ratio curve, no engine, no gearbox, and no anti-roll bar. `roll_influence` is fixed at 0.1 with a "TODO: make this public?" comment.
  Same file.
- [measured] The JS API in 0.21.0 (`control/ray_cast_vehicle_controller.d.ts`) has:
  - per-wheel setters for suspension stiffness, compression, relaxation, max force and travel, `frictionSlip`, `sideFrictionStiffness`, `engineForce`, `brake` and `steering`;
  - read-back of `wheelSuspensionForce`, `wheelForwardImpulse` and `wheelSideImpulse`, `wheelIsInContact`, `wheelGroundObject` and `currentVehicleSpeed()`.
  - API wart: the forward-axis setter is literally named `setIndexForwardAxis` (a setter property). `indexForwardAxis` is getter-only.
- [changelog] Rapier 0.35.0 (08 Aug 2026) fixed two things:
  - Braking friction is now bounded: the controller "no longer has unlimited braking friction when a wheel's side impulse is exactly zero".
  - Wheel rotation is now accumulated correctly.
  https://github.com/dimforge/rapier/blob/master/CHANGELOG.md
- Real use:
  - [repo] Bruno Simon's folio-2025 (three.js) depends on `@dimforge/rapier3d ^0.19.3` and uses `world.createVehicleController`. Its tuning: `frictionSlip 0.9`, `sideFrictionStiffness 3`, `suspensionStiffness 25`, `suspensionCompression 10`, `suspensionRelaxation 2.7`, `maxSuspensionForce 150`, `maxSuspensionTravel 2`. It also adds torque impulses for flips and air control. https://github.com/brunosimon/folio-2025/blob/main/sources/Game/Physics/PhysicsVehicle.js
  - Caveat: this project steps with a **variable** dt (`world.timestep = this.game.ticker.deltaScaled`) on pre-0.20 Rapier, so don't copy its loop. https://github.com/brunosimon/folio-2025/blob/main/sources/Game/Physics/Physics.js
  - [forum] "M / DRIVE" (2026-10-30) is a three.js arcade racer built on "Rapier raycast vehicles". It gives no version or perf data. https://discourse.threejs.org/t/m-drive-a-three-js-arcade-racer-with-rapier-physics-nitro-and-cinematic-stunts/96147
- Verdict: the controller is fine as a suspension and contact layer. Expect to write your own grip, steering and stability layer on top (section 4).

**2. Ragdoll support**
- [measured, 0.21.0 typings] Joint types: fixed, spherical, revolute, prismatic, generic (axis mask), rope, spring.
  - `setLimits(min,max)` and motors exist on revolute and prismatic (`UnitImpulseJoint`).
  - `SphericalImpulseJoint` exposes per-axis **motors** only. The changelog for 0.20.0 / 0.18.2 says spherical motors were exposed with a `JointAxis` enum.
  - The high-level API has **no limits setter for spherical joints**. There is no cone or swing-twist type.
- [measured] Per-axis angular limits on a spherical joint **do work** through the raw API: `world.impulseJoints.raw.jointSetLimits(joint.handle, RAPIER.JointAxis.AngX|AngY|AngZ, min, max)`.
  - Test: a spherical-jointed bar was spun hard for 240 steps.
  - Unlimited: max swing 3.118 rad, max twist 6.263 rad.
  - With ±0.3 rad on all three angular axes: max swing 0.321 rad, max twist 0.303 rad.
  - Script: `scratchpad/bench/scripts/rapier_spherical_limits.mjs`. Node 24.16, `@dimforge/rapier3d-compat` 0.21.0.
  - The same test gives identical results on `@dimforge/rapier3d-compat` **0.20.0**.
  - These are per-axis (box-shaped) limits, not an elliptical cone. That is adequate for comedic ejection ragdolls.
- [changelog] Rapier 0.35.0 made two relevant changes:
  - Angular limits "are no longer restricted to (-π, π)".
  - Joint limit corrections are capped by `max_corrective_velocity`, so "a deep limit violation recovers over a few steps instead of catapulting the bodies". That helps ragdolls spawned in awkward poses.
  https://github.com/dimforge/rapier/blob/master/CHANGELOG.md
- Multibody (reduced-coordinate) joints are also in the JS package (`dynamics/multibody_joint.d.ts`). I did not test them for ragdolls.
- [docs] Rapier's joint guide describes spherical joints as typical for ragdoll shoulders. https://rapier.rs/docs/user_guides/rust/joints
- Cost: see the benchmark in section 2.

**3. Web Worker and SharedArrayBuffer**
- [measured] `rapier_wasm3d_bg.js` (0.21.0) has 0 references to `SharedArrayBuffer`, `new Worker` or `crossOriginIsolated`. It is a plain single-threaded wasm-bindgen module, so it can be loaded in a dedicated worker with no COOP/COEP. The docs say nothing about workers either way.
- [changelog] Multithreading (`parallel`, rayon) exists only in the Rust crate. The npm builds are single-threaded. https://github.com/dimforge/rapier/blob/master/CHANGELOG.md

**4. Size and init time**
- [measured] Sizes from npm tarballs, `gzip -9` and `brotli -q 11`:

  | Build | wasm raw | wasm gzip | wasm brotli |
  |---|---|---|---|
  | rapier3d 0.21.0 | 3,082,103 B | **1,168,722 B** | 852,125 B |
  | rapier3d-simd 0.21.0 | 3,292,228 B | 1,147,293 B | 836,316 B |
  | rapier3d-deterministic 0.21.0 | 3,105,893 B | 1,173,038 B | 855,167 B |
  | rapier3d **0.20.0** | 2,021,200 B | 760,396 B | 558,066 B |
  | rapier3d **0.19.3** | 1,570,176 B | 583,511 B | 429,605 B |

  - The JS glue (`rapier_wasm3d_bg.js`) adds 33,757 B gzip.
  - The `-compat` builds base64-embed the wasm, so their unpacked size is about 15 MB.
  - The growth in 0.21.0 lines up with soft bodies and FEM being enabled in the npm builds (changelog above).
  - Option: pin 0.20.0 and save about 400 KB gzip. You keep the 0.35 solver, sleep and CCD rewrite and give up only soft bodies.
- [measured] Init time is `await RAPIER.init()` in Node 24.16 on a Ryzen 7 4800H whose CPU was at about 100% from other processes:
  - 0.21.0-compat: 108 to 290 ms typical, with outliers at 0.58 s, 1.33 s and 3.2 s;
  - 0.20.0-compat: 94 to 127 ms.
  - These include base64 decoding. Not representative of the floor laptop.

**5. Determinism. There is a documentation conflict.**
- [npm README, verbatim] The main build "does **not** guarantee cross-platform determinism of the physics simulation (but it is still locally deterministic, on the same machine)". `-deterministic` is "A less optimized build but with a guarantee of a cross-platform deterministic execution". https://www.npmjs.com/package/@dimforge/rapier3d (README inside the 0.21.0 tarball)
- [docs source, verbatim] "The WASM/Typescript/JavaScript version of Rapier is fully cross-platform deterministic … creating a snapshot of the `World` with `world.takeSnapshot()` and taking a MD5 hash … will return the exact same hash on different machines". Caveat from the same page: "`Math.sin, Math.cos` are not cross-platform determinism". https://github.com/dimforge/rapier/blob/master/website/docs/user_guides/templates/determinism.mdx (rendered at https://rapier.rs/docs/user_guides/javascript/determinism)
- **Takeaway:** if KinDrive ever relies on cross-machine determinism, use `@dimforge/rapier3d-deterministic`, which is the package that explicitly guarantees it. The recommended netcode (owner-authoritative cars, closed-form traffic, local cosmetic ragdolls) doesn't need physics determinism.

**6. Node**
- [measured] `@dimforge/rapier3d-compat` 0.21.0 and 0.20.0 load and simulate in Node 24.16 (all the scripts in this report ran there).

**7. Licence and ecosystem**
- [docs] three.js ships a `RapierPhysics` addon. It loads Rapier from a CDN. https://threejs.org/docs/pages/RapierPhysics.html
- [repo] `pmndrs/react-three-rapier`: MIT, pushed 2026-10-12. https://github.com/pmndrs/react-three-rapier

### 1.2 Jolt Physics via JoltPhysics.js (`jolt-physics`)

**Version and maintenance**
- [npm] **1.1.2**, published **2026-11-21**. Earlier releases: 1.1.1 on 2026-10-23, 1.1.0 on 2026-07-11, 1.0.1 on 2026-07-03, 1.0.0 on 2025-12-28. https://www.npmjs.com/package/jolt-physics
- [repo, release API] Release notes:
  - 1.1.0 "Updates to Jolt 5.6.0".
  - 1.1.1 "Exposed the `EstimateCollisionResponse` function" and "Removed `PhysicsSettings.mDeterministicSimulation`".
  - 1.1.2 fixes a JobSystemThreadPool starvation bug.
  https://github.com/jrouwe/JoltPhysics.js/releases
- [repo] JoltPhysics.js was pushed 2026-11-21 and has 2 open issues. Native JoltPhysics was pushed 2026-12-10 and has 13,036 stars. Both are MIT. https://github.com/jrouwe/JoltPhysics.js and https://github.com/jrouwe/JoltPhysics

**1. Vehicle**
- [docs] `VehicleConstraint` plus `WheeledVehicleController`. There are also motorcycle and tracked controllers: the demos list Wheeled, Motorcycle and Tank. https://jrouwe.github.io/JoltPhysics.js/
- [docs] `WheelSettingsWV` has:
  - `mLongitudinalFriction`: a LinearCurve of friction against slip ratio;
  - `mLateralFriction`: a LinearCurve of friction against slip angle in degrees;
  - `mMaxSteerAngle`, `mMaxBrakeTorque` (default 1500 Nm), `mMaxHandBrakeTorque` (default 4000 Nm), and wheel inertia and damping.
  https://jrouwe.github.io/JoltPhysics/class_wheel_settings_w_v.html
- [docs] `VehicleConstraintSettings` has:
  - `mAntiRollBars`;
  - `mMaxPitchRollAngle`, which keeps the car from going upside down.
  - The model is "largely based on *Car Physics for Games* by Marco Monster" (paraphrased from the page).
  https://jrouwe.github.io/JoltPhysics/class_vehicle_constraint_settings.html
- [docs] `VehicleConstraint` has:
  - a pluggable collision tester (ray or shape cast);
  - pre-step, post-collide and post-step callbacks for steering and air control;
  - a known issue: light rubble under a heavy car can make the body dip, because of solver mass ratios.
  https://jrouwe.github.io/JoltPhysics/class_vehicle_constraint.html
- Verdict: the most complete built-in car of any web engine here.

**2. Ragdoll**
- [docs] `RagdollSettings` with `Skeleton`, `Stabilize()`, `DisableParentChildCollisions()` (which auto-creates a `GroupFilterTable`) and `CreateRagdoll()`. https://jrouwe.github.io/JoltPhysics/class_ragdoll_settings.html
- [docs] `SwingTwistConstraintSettings`: `mNormalHalfConeAngle`, `mPlaneHalfConeAngle`, `mTwistMinAngle` / `mTwistMaxAngle`, swing and twist motors, and `mMaxFrictionTorque`. https://jrouwe.github.io/JoltPhysics/class_swing_twist_constraint_settings.html
- [repo] 0.36.0 added `Ragdoll::DriveToPoseUsingMotors` for hinges. 1.0.0 added `RagdollSettings::CalculateConstraintPriorities`. https://github.com/jrouwe/JoltPhysics.js/releases
- [measured] `Jolt.RagdollSettings`, `Jolt.SwingTwistConstraintSettings` and `Jolt.WheeledVehicleControllerSettings` all exist in the 1.1.2 wasm-compat build.

**3. Worker and SharedArrayBuffer**
- [source] Single-threaded builds use `-s ENVIRONMENT=web,node,worker`. Multithreaded builds add `-pthread … -s SHARED_MEMORY` and `PTHREAD_POOL_SIZE=16`. https://github.com/jrouwe/JoltPhysics.js/blob/main/CMakeLists.txt
- [source, verbatim] The CMake option says multithreading "doesn't work in Safari nor with any JS callbacks currently". Same file.
- [measured] `jolt-physics.multithread.wasm.js` references `SharedArrayBuffer` and `new Worker`. The single-threaded `jolt-physics.wasm.js` references neither.
- [docs] Emscripten pthreads need SharedArrayBuffer, and browsers are "gating it behind Cross Origin Opener Policy (COOP) and Cross Origin Embedder Policy (COEP) headers". The code "will not work in deployed environment unless these headers are correctly set". https://emscripten.org/docs/porting/pthreads.html
- [docs] The required headers are `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. Third-party resources then need CORP or CORS. https://web.dev/articles/coop-coep
- Implications:
  - The multithreaded build is out if you use contact listeners in JS, which a crash detector needs.
  - A 4-thread i5 gains little anyway.
  - Use the single-threaded build in a worker.

**4. Size and init time**
- [measured] Sizes from the 1.1.2 tarball:

  | File | raw | gzip | brotli |
  |---|---|---|---|
  | `jolt-physics.wasm.wasm` | 2,027,832 B | **747,158 B** | 511,895 B |
  | `jolt-physics.wasm.js` (glue) | 970,094 B | 136,270 B | 95,044 B |
  | `jolt-physics.multithread.wasm.wasm` | 2,469,718 B | 714,965 B | 471,173 B |

  - Single-threaded total ≈ **883 KB gzip**, against Rapier 0.21.0 ≈ 1,202 KB gzip.
- [source] The default heap is fixed: `ALLOW_MEMORY_GROWTH` OFF and "Default initial memory size is 128*1024*1024 = 128MB". https://github.com/jrouwe/JoltPhysics.js/blob/main/CMakeLists.txt
- [measured] The heap after init is 134,217,728 B.
- [measured] Init time of the wasm-compat build in Node 24.16 on the loaded Ryzen: 190 ms and 684 ms across two runs, including base64 decoding.
- **Not measured: Jolt's step cost** for vehicles, kinematic traffic or ragdolls. I benchmarked Rapier only (section 2). The engine choice in section 9 is therefore not a speed comparison.

**5. Determinism**
- [docs source, verbatim] "If you want cross platform determinism then please turn on the CROSS_PLATFORM_DETERMINISTIC option in CMake. This will make the library approximately 8% slower". https://github.com/jrouwe/JoltPhysics/blob/master/Docs/Architecture.md
- [source] In JoltPhysics.js, `option(CROSS_PLATFORM_DETERMINISTIC … OFF)`, and `build.sh` doesn't turn it on, so the npm builds are not cross-platform deterministic. You would need a custom emscripten build. https://github.com/jrouwe/JoltPhysics.js/blob/main/CMakeLists.txt and https://github.com/jrouwe/JoltPhysics.js/blob/main/build.sh

**6. Node**
- [source] The `ENVIRONMENT` flag includes `node`.
- [measured] The 1.1.2 wasm-compat build initialised in Node 24.16.

**7. Ergonomics**
- [repo README] "everything you newed with `new Jolt.XXX` needs to be destroyed by `Jolt.destroy(...)`". Many classes are ref-counted and need `AddRef()` / `Release()`. https://github.com/jrouwe/JoltPhysics.js
- The API mirrors C++. The docs are the C++ docs. https://jrouwe.github.io/JoltPhysics/
- This matters for a beginner: leaks inside a fixed 128 MB heap turn into aborts, not GC.

### 1.3 Havok (`@babylonjs/havok`)
- [npm] **1.3.14**, published **2026-07-29**. Before that: 1.3.13 on 2026-06-22, 1.3.12 on 2026-03-16, 1.3.11 on 2025-12-11. https://www.npmjs.com/package/@babylonjs/havok
- [measured, tarball LICENSE] **MIT**, "Copyright (c) 2023 Babylon.js".
- [docs] Babylon's docs say Havok "is available free to use under the MIT license". https://doc.babylonjs.com/features/featuresDeepDive/physics/havokPlugin
- [measured, `HavokPhysics.d.ts`] The API is a flat C-style `HP_*` function set:
  - `HP_World_Step`, `HP_Body_SetMotionType` (STATIC, KINEMATIC, DYNAMIC);
  - 6-DoF constraints with per-axis limits and motors (`HP_Constraint_SetAxisMinLimit`/`MaxLimit`/`MotorTarget`…);
  - collision events (STARTED, CONTINUED, FINISHED).
  - 0 matches for "vehicle", "wheel" or "ragdoll". **No vehicle controller.**
- [measured] Size: wasm 2,094,563 B raw, **658,471 B gzip**, 501,493 B brotli. The JS glue is 13,314 B gzip.
- Outside Babylon:
  - The README shows direct use: `const havokInterface = await HavokPhysics()`.
  - [forum] A three.js port of Babylon's Havok plugin was posted 2025-07-27. https://discourse.threejs.org/t/i-ported-babylon-jss-havok-physics-plugin-to-three-js/85539
- [forum] Havok runs in a Web Worker once `locateFile` points at the wasm. A 2024 user benchmark of about 1,000 boxes on an older laptop went from about 50 to about 130 FPS when moved to a worker. It did not need SharedArrayBuffer, though that demo used one. https://forum.babylonjs.com/t/can-we-run-havok-inside-a-web-worker/45037
- [repo] `BabylonJS/havok` was pushed 2026-07-27 and has 39 stars. The source is closed (binary only). https://github.com/BabylonJS/havok
- Determinism, Node: no documentation found (**unverified**).
- Verdict: the smallest binary and a solid solver. But you would build the vehicle, ragdoll helpers, worker glue and three.js glue yourself, and the engine is a black box.

### 1.4 ammo.js (Bullet)
- [repo] `kripken/ammo.js`: pushed **2026-09-22**, 177 open issues. The latest commit is "Default to a 16MB heap that grows on demand (#449)".
  - There are **no GitHub releases**; only tags 0.0.2 and 0.0.3. Builds are committed to the repo.
  https://github.com/kripken/ammo.js
- [npm] The `ammo.js` npm package is **0.0.10, from 2016-04-17**. It is not the maintained artefact. https://www.npmjs.com/package/ammo.js
- [source] `ammo.idl` exposes `btRaycastVehicle`, `btConeTwistConstraint`, `btGeneric6DofSpringConstraint` and `btKinematicCharacterController`. https://github.com/kripken/ammo.js/blob/main/ammo.idl
- Same manual memory model as Jolt (emscripten WebIDL).
- Verdict: alive but release-less, older solver, and no advantage over Jolt. Skip it.

### 1.5 cannon-es
- [npm] **0.20.0, published 2022-08-12**. No release since. https://www.npmjs.com/package/cannon-es
- [repo] `pmndrs/cannon-es` was last pushed **2024-01-06** (a docs commit) and has 63 open issues. https://github.com/pmndrs/cannon-es
- [measured] Pure JS: `cannon-es.js` is 74,520 B gzip. Its typings include `RaycastVehicle`, `RigidVehicle`, `ConeTwistConstraint` and `HingeConstraint`.
- Verdict: tiny and easy, but unmaintained, and pure JS is slower than wasm for 100+ bodies. Fine for a prototype, not the shipping engine.

### 1.6 PhysX (`physx-js-webidl`)
- [npm] **2.9.1, 2026-10-24** (PhysX 5.12.0). 2.8.0 was 2026-09-27. Active. https://www.npmjs.com/package/physx-js-webidl and https://github.com/fabmax/physx-js-webidl/releases
- [repo README] Covers all joint types (including D6), articulations, **vehicles** and character controllers. The demos are in Kotlin (kool engine). https://github.com/fabmax/physx-js-webidl
- [measured] The biggest binary: wasm 5,407,752 B raw, **1,614,151 B gzip**. JS glue 353,595 B gzip.
- Determinism: PhysX is not deterministic for netcode purposes. The Gaffer and Unity examples in the netcode thread chose state sync for that reason (**unverified** for this binding).
- Verdict: capable, but the heaviest download, a single maintainer, and the PhysX C++ API on top. Not recommended for a UHD 620 laptop on a home connection.

---

## 2. My benchmark (indicative only)

Setup:
- Script: `scratchpad/bench/scripts/rapier_bench.mjs`.
- Rapier 0.21.0-compat, Node 24.16, AMD Ryzen 7 4800H.
- **The host CPU was at ~100% from other processes** during every run. In the baseline scene, max step and init times varied 10x between identical runs.
- Medians are fairly stable. **p95 and p99 are not meaningful.** Treat these numbers as relative costs, and don't scale them to the i5.

Scene, all at 60 Hz:
- a 6 km static road slab;
- 8 dynamic chassis with `DynamicRayCastVehicleController` (4 wheels each, engine force on);
- 80 traffic boxes on 4 lanes, moving forward each tick;
- 600 measured steps after a 60-step warm-up.

| Scenario | Bodies | Joints | Median step (ms) | Mean (ms) |
|---|---|---|---|---|
| base: 80 **kinematic** traffic | 88 | 0 | 0.22 to 0.32 | 0.58 to 0.74 |
| dyntraffic: 80 **dynamic** traffic driven by `setLinvel` | 88 | 0 | 0.97 | 1.41 |
| ragdolls: base plus 8 ragdolls × 13 bodies, 12 joints each, flung at 30 m/s into traffic | 192 | 96 | 1.6 to 2.1 | 2.5 to 8.0 |
| ragdolls with CCD off and ragdolls colliding only with the road | 192 | 96 | 1.5 to 1.7 | 1.9 to 12 |

Readings:
- Kinematic traffic is roughly **3 to 4x cheaper** than dynamic traffic.
- 8 simultaneous ragdolls add roughly **1.4 to 1.8 ms** median on this host.
- Spikes of tens of ms showed up in the ragdoll runs, but also in the baseline runs (one max of 721 ms). I can't tell host noise from engine spikes here.
- **Open item:** rerun the same script in Chrome on an actual UHD 620 / i5-8250U laptop (or similar) before committing. Budget about 4 ms for physics per 16.7 ms frame.

---

## 3. Fixed timestep, interpolation, sub-steps and CCD

- **Loop.** Use Glenn Fiedler's accumulator pattern. https://gafferongames.com/post/fix_your_timestep/
  - The renderer "produces time" and the simulation "consumes it in discrete dt sized steps".
  - Clamp the frame time (the article's sample uses 0.25 s) to avoid the "spiral of death".
  - Render by blending the previous and current physics state with `alpha = accumulator / dt`. Use slerp for rotations.
- **Concrete settings for KinDrive:**
  - `world.timestep = 1/60`. That is the Rapier default per its docs. https://rapier.rs/docs/user_guides/javascript/integration_parameters
  - Run at most 3 steps per rendered frame. If more are owed, drop the excess time: brief slow motion is better than a death spiral on the i5.
  - Keep the previous and current transform for every rendered body. Interpolate in the render loop, with three.js `Vector3.lerp` and `Quaternion.slerp`.
  - Cameras follow the **interpolated** chassis, never the raw physics pose. Otherwise the first-person cockpit judders.
  - Never feed a variable dt to `world.step()`. Fixed dt is also a precondition of any determinism.
- **Solver sub-steps.**
  - [measured typings] `numSolverIterations` defaults to 4 and is documented as "aka. substeps". `numInternalPgsIterations` defaults to 1.
  - [changelog 0.35] `RigidBody.setAdditionalSolverIterations` "now adds whole solver substeps for the body's constraint-connected component". Use it on **player cars only**, not the whole world, if the suspension or contacts feel soft at speed.
  - [changelog 0.36 / JS 0.21] `setAdditionalPgsIterations` was added.
  - Sources: https://github.com/dimforge/rapier/blob/master/CHANGELOG.md and https://github.com/dimforge/rapier/blob/master/bindings/typescript/CHANGELOG.md
- **Speed versus tick.**
  - At 50 m/s (180 km/h), a car moves 0.83 m per 60 Hz tick.
  - The ray-cast wheels sample the road once per tick, so road features shorter than about 1 m can be skipped at top speed. For a smooth highway that's acceptable.
  - The PhysX vehicle docs recommend small timesteps mainly against low-speed "sticky tyre" problems. https://nvidia-omniverse.github.io/PhysX/physx/5.4.1/docs/Vehicles.html
  - If high-speed handling feels coarse, try `timestep = 1/90` (1.5x the cost) before anything fancier.
- **CCD** [changelog 0.35]:
  - "Fast dynamic bodies now always run CCD against fixed colliders". `ccd_enabled` upgrades a body to a "bullet" that also sweeps kinematic and dynamic bodies.
  - Bodies are capped at 400 units/s linear and about 45° of rotation per step.
  - Rapier docs: "A dynamic rigid-body with CCD enabled (aka. a **bullet**) is swept against the **kinematic and dynamic** bodies as well. This is more expensive, therefore it is disabled by default". https://rapier.rs/docs/user_guides/javascript/rigid_bodies (source: `website/docs/user_guides/templates/rigid_body_ccd.mdx`)
  - So: call `enableCcd(true)` on the 8 player chassis, which are fast relative to traffic and other cars. Rely on the automatic CCD against the road and guard rails for ragdoll parts and wreck debris. Don't make every ragdoll limb a bullet.
  - Soft CCD (`setSoftCcdPrediction`) is the cheaper predictive-contact option for moderately fast bodies.

---

## 4. Arcade-but-physical car handling

**The usual route.** One rigid body plus per-wheel raycasts (or short shape casts) plus your own force model. Evidence:
- Rapier's controller is exactly this: a btRaycastVehicle port (section 1.1).
- Sergey Makeev's "Arcade Car Physics" for Unity lists the parts:
  - "Speed Curve (instead of complicated engine settings)", "Stable Suspension", "Stablizier Bar Forces", "Ackermann Steering", "Downforce", "Normalized Tire laterial friction", "Handbrakes", "In-flight vehicle stabilization".
  - Its reading list includes the Space Dust Racing UE4 arcade vehicle tour, Marco Monster's *Car Physics for Games*, Bullet's vehicle and Edy's anti-roll bar and Pacejka articles.
  - The repo was last pushed 2020, but it's a design reference.
  https://github.com/sergeymakeev/arcadecarphysics
- Jolt's built-in vehicle is also a ray or shape-cast wheel model with friction curves (section 1.2).
- [docs] Slow Roads, an endless procedural browser driving game built on three.js, "uses a custom, minimal physics engine which takes every short-cut available". It ignores off-road collisions and uses the road midline for fast road and guard-rail collision. It also says lightweight devices without a GPU are its hardest audience. https://web.dev/case-studies/slow-roads
- [forum, secondary] Toyful Games' "Very Very Valet" talk describes one rigid body with per-tyre suspension, traction and acceleration forces. This is a third-party summary only, **unverified** against the video. https://opentools.ai/youtube-summary/making-custom-car-physics-in-unity-for-very-very-valet

**Recommended KinDrive model.** Build on Rapier's controller and add the following, all applied before `world.step()` each tick:
1. **Suspension.** Use Rapier's per-wheel suspension. Read back `wheelSuspensionForce(i)` as the tyre load `Fz` for the grip model.
2. **Longitudinal.** Use a speed curve (`engineForce = maxForce * curve(v / vmax)`) instead of an engine and gearbox. Brakes go through `setWheelBrake`.
3. **Lateral grip curve.**
   - Keep Rapier's side friction for the front axle.
   - On the rear axle, scale `sideFrictionStiffness` by a curve of slip angle, rising to a peak at about 6 to 8° and then falling to about 70% of the peak.
   - This mirrors Jolt's `mLateralFriction` LinearCurve (friction against slip angle in degrees). https://jrouwe.github.io/JoltPhysics/class_wheel_settings_w_v.html
   - Wikipedia's slip-angle article: lateral force rises roughly linearly over the first few degrees, peaks, then decreases. This is from a search snippet; I didn't fetch the page. https://en.wikipedia.org/wiki/Slip_angle
   - Handbrake: drop rear grip to about 40%, then ramp it back over about 0.3 s. Snapping grip back at speed is a classic flip trigger. That last point is **unverified** as a cited fact; it's a design recommendation.
4. **Steering assist at speed.**
   - Reduce the maximum steer angle with speed, for example 35° at 0 km/h down to 6° at 150 km/h.
   - The PhysX docs: "filter the steer angles passed to the car at run-time to generate smaller steer angles at larger speeds". https://nvidia-omniverse.github.io/PhysX/physx/5.4.1/docs/Vehicles.html
   - Add input smoothing, and auto-centre when there is no input.
5. **Downforce.** `F = -up * k * v²`, applied at the chassis centre of mass. It adds high-speed grip and stability (Makeev, above). EA's handling-tuning notes describe downforce as adding traction at high speed and stability in corners. This is paraphrased from a search snippet. https://www.ea.com/en-gb/news/handling-tuning
6. **Anti-roll.**
   - Per axle, apply `k * (compressionL - compressionR)` as opposing vertical forces at the wheel hardpoints.
   - The PhysX docs: anti-roll bars "reduce the roll that naturally occurs when cornering". Stiffening the rear bar reduces understeer. Same PhysX URL.
   - Jolt has this built in (`mAntiRollBars`).
7. **Low centre of mass and stable inertia.**
   - Use Rapier `setAdditionalMassProperties` or a low, heavy invisible collider.
   - A centre of mass at about 0.3 m above the ground prevents the "tip over when weaving" problem.
8. **Yaw-rate clamp or damping.**
   - Clamp angular velocity about up to a speed-dependent maximum.
   - Add mild angular damping when there is no steering input.
   - A Forza handling developer described clamping and scaling how much yaw torque can act on a spinning car. This is paraphrased from a search snippet; I didn't fetch the page. https://www.pcgamer.com/the-secrets-behind-the-exquisite-handling-of-forza-motorsport/
9. **In-air stabilisation and anti-flip.**
   - When no wheel is in contact (`wheelIsInContact`), apply a gentle torque to level the car (Makeev).
   - Optionally cap pitch and roll, like Jolt's `mMaxPitchRollAngle`.
10. **Lane-weaving feel.**
    - Lateral grip near 1.0 g. A road tyre gives about "1.0 - 1.1 G" of lateral grip. https://vehiclephysics.com/advanced/misc-topics-explained/
    - Quick but damped steering, and strong straight-line stability.
    - Traffic weaving rewards precise, predictable response more than drift depth.

---

## 5. Detecting a "hard crash"

**Calibration probe.** Script: `scratchpad/bench/scripts/rapier_crash_probe.mjs`, Rapier 0.21.0.
- A 1,000 kg chassis on 4 `DynamicRayCastVehicleController` wheels is launched into obstacles at 60 Hz.
- The results are deterministic simulation outputs and don't depend on host load.

| Obstacle | Speed | Peak chassis contact force | Peak per-tick horizontal "g" | Peak 100 ms horizontal Δv |
|---|---|---|---|---|
| Fixed wall | 29 km/h | 495 kN | 50.5 g | 8.25 m/s |
| Fixed wall | 54 km/h | 896 kN | 91.5 g | 15.2 m/s |
| Fixed wall | 108 km/h | 1,790 kN | 183 g | 30.9 m/s |
| **Kinematic** car ahead at 40% speed (rear-end) | 29 km/h | 344 kN | 35.2 g | 5.75 m/s |
| Kinematic car ahead | 54 km/h | 564 kN | 57.5 g | 9.4 m/s |
| Kinematic car ahead | 108 km/h | 1,120 kN | 114 g | 18.7 m/s |
| **Dynamic 1,000 kg** car ahead at 40% speed (promoted traffic) | 29 km/h | 156 kN | 15.9 g | 2.64 m/s |
| Dynamic 1,000 kg car ahead | 54 km/h | 284 kN | 28.9 g | 4.73 m/s |
| Dynamic 1,000 kg car ahead | 108 km/h | 561 kN | 57.2 g | **9.35 m/s** |
| **Dynamic 1,500 kg** car ahead at 40% speed | 29 km/h | 187 kN | 19.0 g | 3.16 m/s |
| Dynamic 1,500 kg car ahead | 54 km/h | 339 kN | 34.6 g | 5.65 m/s |
| Dynamic 1,500 kg car ahead | 108 km/h | 671 kN | 68.4 g | **11.19 m/s** |
| Barrier at a 15° glancing angle | 108 km/h | 244 kN | 27.8 g | 5.1 m/s |
| **15 cm curb** across the road | 29 to 108 km/h | **0 (no chassis contact)** | **0** | **0** (vertical 1.2 to 1.3 g only) |

What this shows:
- **Per-tick g is useless as a threshold.** A rigid contact is resolved in one or two ticks, so even a 29 km/h wall hit reads 50 g. The value also scales with the timestep.
- **Windowed Δv works.** It matches closing speed and is roughly timestep-independent. It is also the quantity real crash sensors use.
  - NHTSA describes frontal airbag deployment for crashes "equivalent to hitting a solid, fixed barrier at 8 to 14 mph or higher" (paraphrased from search; the nhtsa.gov page returned 403 to my fetcher). https://www.nhtsa.gov/vehicle-safety/air-bags
  - IIHS: a front airbag typically deploys for the equivalent of a rigid-wall impact at 10 to 12 mph for unbelted occupants, and about 16 mph for belted ones (paraphrased through the fetcher; curl couldn't confirm the text). https://www.iihs.org/topics/airbags
- **Curbs can't false-trigger** with ray-cast wheels. The ray never hits the curb face. The chassis only sees a 1.2 g vertical bump.
  - The flip side: a car can mount a kerb that a real wheel would hit. Add the chassis lower collider and road-edge barriers if you need that.
- **Kinematic traffic acts as infinite mass.** Rapier: "A non-dynamic rigid-body is always considered as being part of a dominance group greater than any dynamic rigid-body." https://rapier.rs/docs/user_guides/javascript/rigid_bodies
  - So a rear-end on kinematic traffic loses the **whole** closing speed: 18.7 m/s at 108 km/h against a car at 43 km/h.
  - A promoted, dynamic car of the same mass halves it to 9.35 m/s [measured]; a 1,500 kg car gives 11.19 m/s. That matches the momentum estimate `Δv_player ≈ v_closing × m_traffic / (m_player + m_traffic)`.
  - This is why traffic must be promoted before contact (section 7). It is also why the thresholds below are calibrated on the **dynamic** rows.

**Detector design (per player car, on the owner's client, every physics tick):**
```
// state per car: ring buffer of horizontal chassis velocity for the last 7 ticks (100 ms at 60 Hz),
//                lastChassisContactTick, lastImpactDir, graceUntilTick
// collider setup: chassis collider gets ActiveEvents.CONTACT_FORCE_EVENTS and
//                 setContactForceEventThreshold(mass * 9.81 * 15)   // ~15 g pre-filter, cheap
eventQueue.drainContactForceEvents(e => {
  if (e involves this chassis && other collider is not any ragdoll / own wreck part) {
    const d = e.maxForceDirection()           // world-space unit vector
    if (Math.abs(d.y) < 0.7) {                // mostly horizontal = wall, car, barrier; not road surface
      lastChassisContactTick = tick           // works even if a road chunk bundles barriers with the surface
      lastImpactDir = d
    }
  }
})
dvWindow = |vH(now) - vH(now - 6 ticks)|      // horizontal only: excludes landings and suspension
if (!latched && tick > graceUntilTick && tick - lastChassisContactTick <= 6) {
  if (dvWindow >= 9 m/s)       -> HARD_CRASH (eject), latched = true   // ~32 km/h lost in 100 ms
  else if (dvWindow >= 4 m/s)  -> HARD_HIT (shake, sound, damage, no eject; rate-limit to once per 0.5 s)
}
also: if (upDot < 0.2 && speed > 15 m/s && airborne > 0.3 s) -> HARD_CRASH (rollover at speed)
```

Notes on the detector:
- **Thresholds.** 4 m/s is about the airbag-equivalent 9 mph. 9 m/s means "clearly violent". These are starting values; tune them in play-tests. With the probe numbers:
  - a wall hit ejects from about 33 km/h (29 km/h gives 8.25 m/s, 54 km/h gives 15.2 m/s);
  - a 108 km/h glancing scrape at 15° doesn't (5.1 m/s);
  - a rear-end on promoted traffic ejects only at large closing speeds: about 65 km/h closing for a 1,000 kg car (9.35 m/s), less for heavier traffic (1,500 kg: 11.19 m/s);
  - a 54 km/h rear-end at 32 km/h closing doesn't (4.7 to 5.7 m/s, a HARD_HIT).
- **Gameplay consequence.** Normal weaving mistakes (closing at 20 to 40 km/h) give a hard hit, not an ejection. Barriers, stopped vehicles and big speed differences eject. If ejection should be more frequent, lower the threshold to about 7 m/s, or give trucks a higher mass (more Δv for the player).
- **Contact-force-event API.** Use `ActiveEvents.CONTACT_FORCE_EVENTS`, `setContactForceEventThreshold`, `drainContactForceEvents`, `totalForceMagnitude()`, `maxForceMagnitude()` and `maxForceDirection()`. Verified in the 0.21.0 typings `pipeline/event_queue.d.ts` and `geometry/collider.d.ts`.
  - The docs say the threshold compares "the sum of the magnitude of all the contacts between the two colliders" (paraphrased). https://rapier.rs/docs/user_guides/javascript/advanced_collision_detection
  - [changelog 0.35.0] The reported impulses were corrected to "the total impulse applied during the step". The Rust `ContactForceEvent::started` flag is **not** in the JS 0.21.0 typings.
- **Grace periods.** No detection for 2 s after spawn or respawn. Ignore contacts with any ragdoll and with the car's own wreck parts.
- **Jolt alternative.** `EstimateCollisionResponse` (exposed in JoltPhysics.js 1.1.1) predicts the impulses of a contact inside the contact listener, which would let you classify a crash on the first contact tick. https://github.com/jrouwe/JoltPhysics.js/releases

---

## 6. Ejecting occupants

**Flow** (also matches the netcode thread's "crash = one timestamped event plus an RNG seed; every client simulates ragdolls locally"; see `research-netcode.md`):

1. **Event.** The car owner detects HARD_CRASH at tick T. It broadcasts `{carId, tick T, chassis pose at T, preImpactVelocity = vH(T-6) + vY(T-6), impactDir, seed}`.
2. **Spawn, on every client.** For each occupied seat `s`:
   - Take a ragdoll from a **pre-allocated pool**: about 8 to 12 rigs, created at load and kept disabled with `RigidBody.setEnabled(false)`. This avoids allocation hitches and wasm heap growth mid-crash.
   - Pose it at `chassisPose * seatLocalTransform`, sitting.
   - Set every part's `linvel = preImpactVelocity + ω_chassis × r_part + kick`.
   - `kick` is drawn from the shared seed: a 3 to 7 m/s vector inside a cone around `-impactDir` (forward through the windshield in a frontal crash), biased upward. Add a small random angular velocity to the torso.
   - Use the **pre-impact** velocity, not the post-impact chassis velocity. An unrestrained occupant keeps moving at the speed the car had; that's the whole point of ejection.
3. **Self-collision filtering.**
   - Ragdoll parts get collision group `RAGDOLL`. Their filter includes `WORLD | TRAFFIC | CAR`, and excludes `RAGDOLL` (cheap, and avoids limb tangles) or not, as you prefer.
   - Format: 16-bit membership in the high bits, 16-bit filter in the low bits. Prefer `collision_groups` over `solver_groups`: the docs say the former "skips more computations". https://rapier.rs/docs/user_guides/javascript/colliders
   - For the first about 300 ms, or until the pelvis AABB clears the car AABB, the ragdoll must not touch **its own** car, because it spawns inside the chassis collider. Two options:
     - (a) The simple way: exclude the `CAR` group entirely for 300 ms, then restore it.
     - (b) The precise way: set `ActiveHooks.FILTER_CONTACT_PAIRS` on those ragdoll colliders and pass a `PhysicsHooks` object whose `filterContactPair(c1,c2,b1,b2)` returns `null` for `(ragdoll_i, car_i)` pairs.
     - The hook API is in `pipeline/physics_hooks.d.ts` and `world.step(eventQueue, hooks)` (0.21.0 typings). Hooks call into JS per candidate pair, so only enable them on the fresh ragdolls.
   - [changelog 0.35] Contact defaults changed and depenetration speed is capped (`normalized_max_corrective_velocity` 3.0), so a residual overlap pushes out gently instead of exploding.
4. **Windshield.**
   - Don't model a breakable physical windshield.
   - At ejection, swap the glass to a shattered mesh or decal, spawn a glass-particle burst, and play the sound.
   - The ragdoll passes "through" because it is filtered from its own car (step 3).
   - For side and rear crashes, the same effect on the nearest window to the exit path (raycast from the seat along the kick direction).
5. **Joints.**
   - Revolute with limits for knees, elbows and ankles.
   - Spherical with raw per-axis limits for hips, shoulders, neck and spine (section 1.1). Add light damping motors (`configureMotorVelocity(axis, 0, factor)`) so the limbs aren't noodles.
   - 11 to 13 box or capsule parts per ragdoll.
6. **CCD.** Rapier's automatic CCD against fixed colliders protects against the road and barriers. Optionally `enableCcd(true)` on pelvis and chest only.
7. **Camera.** The driver's and passengers' cameras switch to a chase camera on the interpolated ragdoll pelvis. Others keep their own view.
8. **Cleanup and despawn.**
   - Despawn when the ragdoll is asleep (`isSleeping()`) for more than 1 s, or 6 s after ejection, or when it falls out of the physics bubble.
   - Fade the mesh, then disable the bodies with `setEnabled(false)` and return them to the pool.
   - [changelog 0.35] Sleep now defaults to `time_until_sleep` 0.5 s on persistent islands, so settled ragdolls stop costing CPU quickly.
   - The pool cap is a **hard** limit: if all are in use, recycle the oldest.
9. **Wreck.**
   - The crashed car stays dynamic with no input and brakes locked, then sleeps.
   - Despawn it once it's behind all players and outside the bubble.
10. **Respawn.**
    - After the ragdoll despawns (or on a "respawn" key after 2 s), spawn a fresh car for the driver in the nearest free lane next to the group, at the local traffic speed.
    - Ghost it for 3 s: translucent, and the collision filter excludes `CAR | TRAFFIC`.
    - Re-seat the same passengers.
    - Crash detection stays in grace for 2 s after ghosting ends.

---

## 7. AI traffic: cheap kinematic, dynamic only on impact

**Engine features this relies on** (Rapier, verified):
- `RigidBodyDesc.kinematicPositionBased()` and `setNextKinematicTranslation` / `setNextKinematicRotation`. These "let the physics pipeline compute the fictitious velocity of the position-based kinematic body", so dynamic cars hitting them get correct contact velocities. https://rapier.rs/docs/user_guides/javascript/rigid_bodies
- "By default, collision-detection is completely disabled between two colliders when both are attached to non-dynamic bodies". Kinematic traffic costs nothing against the static road or against other kinematic traffic. https://rapier.rs/docs/user_guides/javascript/colliders
- `setBodyType(type, wakeUp)` switches a body between kinematic and dynamic at runtime (0.21.0 typings, `dynamics/rigid_body.d.ts`).
- Dominance: non-dynamic bodies always dominate dynamic ones, as cited in section 5.
- Sleeping is persistent and island-based (changelog 0.35).
- [changelog] "Kinematic rigid-bodies will no longer fall asleep if they have a nonzero velocity", so moving traffic is always awake and costs something each tick. Keep the count in the bubble bounded. https://github.com/dimforge/rapier/blob/master/CHANGELOG.md
- The broad phase was "reworked for large, mostly-static worlds" with "near-zero per-step broad-phase cost" for static colliders (changelog 0.35). That helps the streamed road chunks.
- Jolt equivalents:
  - `EMotionType` Static, Kinematic and Dynamic; `BodyInterface::MoveKinematic` ("Set velocity of body such that it will be positioned at inTargetPosition/Rotation in inDeltaTime seconds"), and `SetMotionType`.
  - Islands and sleeping.
  - `ObjectLayer` and `GroupFilter` filtering.
  https://jrouwe.github.io/JoltPhysics/class_body_interface.html and https://jrouwe.github.io/JoltPhysics/index.html

**Design:**
1. **Traffic is a pure function of (seed, time).** It is evaluated identically on all clients (see `research-netcode.md`). Every traffic car has a render transform every frame. Only cars inside a **physics bubble** (for example 120 m around any local player car) get a Rapier body.
   - Create kinematic bodies from a pool on bubble entry; disable them on exit.
   - Expect about 20 to 40 bodies in the bubble rather than all 100.
2. **Inside the bubble, still kinematic.** Each tick, call `setNextKinematicTranslation` / `setNextKinematicRotation` from the spline at `t + dt`.
   - Collision groups: membership `TRAFFIC`, filter `CAR | RAGDOLL | DEBRIS`. No traffic-to-traffic or traffic-to-road checks.
3. **Promote before contact, not after.** A kinematic car is a moving wall (section 5).
   - Each tick, for traffic within about 12 m of a player car with closing speed above about 3 m/s, or with a predicted time-to-contact under about 0.25 s:
     - `setBodyType(Dynamic, true)`;
     - **widen its collision filter to `WORLD | TRAFFIC | CAR | RAGDOLL | DEBRIS`**. As a kinematic body it skipped the road, but as a dynamic body it would fall through the road without `WORLD`;
     - set `linvel` and `angvel` to the spline's current velocity;
     - give it a realistic mass;
     - keep driving it with a velocity controller toward its lane until a contact-force event above a small threshold arrives;
     - then stop driving it and let physics take over (spin-out).
   - The netcode thread calls this the client "claiming" the car on contact or about-to-contact.
4. **Demote or despawn.**
   - If a promoted car was never hit and is clear again, blend it back onto its spline, set it back to kinematic, and narrow its filter again.
   - If it was hit, it stays dynamic, sleeps, and despawns once it is outside all bubbles and behind all players. It is removed from the deterministic schedule on all clients.
5. **Cost check.** In my benchmark, 80 kinematic boxes were about 3 to 4x cheaper per step than 80 dynamic ones (section 2, indicative). Combined with the bubble, traffic physics should be a small fraction of the budget. Ragdolls and the 8 vehicles dominate.

---

## 8. Comparison table

| | **Rapier 0.21.0** | **Jolt (JoltPhysics.js 1.1.2)** | Havok 1.3.14 | ammo.js | cannon-es 0.20.0 | PhysX (physx-js-webidl 2.9.1) |
|---|---|---|---|---|---|---|
| Last release | 2026-09-25 | 2026-11-21 | 2026-07-29 | no releases; repo pushed 2026-09-22 | 2022-08-12 | 2026-10-24 |
| Licence | Apache-2.0 | MIT | MIT (binary only) | zlib (Bullet) per repo, **unverified** | MIT | MIT bindings, PhysX BSD-3 (**unverified**) |
| Built-in vehicle | ray-cast (btRaycastVehicle port), simple friction clamp | WheeledVehicleController: slip curves, engine, gearbox, differential, anti-roll | **none** | btRaycastVehicle | RaycastVehicle, RigidVehicle | PhysX vehicles |
| Ragdoll joints | revolute and prismatic limits; spherical limits via the raw API only; motors | SwingTwist cone and twist limits, RagdollSettings, Skeleton, pose motors | 6-DoF per-axis limits and motors | ConeTwist, 6-DoF | ConeTwist, Hinge | D6, articulations |
| Worker without SAB | yes (no SAB in glue) [measured] | yes, single-threaded build (no SAB in glue) [measured] | yes [forum] | likely, **unverified** | likely (pure JS), **unverified** | **unverified** |
| Multithreaded in browser | no (npm builds single-threaded) | yes, needs COOP/COEP; no JS callbacks | **unverified** (no SAB in glue) | **unverified** | no (pure JS) | not checked |
| Step cost measured here | yes, Rapier only (section 2, noisy host) | **no** | no | no | no | no |
| wasm gzip | 1,169 KB (+34 KB JS); 760 KB in 0.20.0 | 747 KB (+136 KB JS) | 658 KB (+13 KB JS) | not measured | 75 KB JS | 1,614 KB (+354 KB JS) |
| Cross-platform determinism | `-deterministic` package; docs claim all JS builds | custom build flag (~8% slower); npm builds off | not documented | no | JS floats: **unverified** | no |
| Node | yes [measured] | yes [measured] | **unverified** | likely, **unverified** | likely (pure JS), **unverified** | likely (ENVIRONMENT_IS_NODE in glue), **unverified** |
| Memory model | JS handles; wasm heap grows | manual `destroy`, ref counts, **fixed 128 MB heap** | flat handles | manual `destroy` | GC | manual `destroy` |
| Beginner fit | **best** | medium | low (no helpers) | low | high, but unmaintained | low |

---

## 9. Recommendation

**Use Rapier**: `@dimforge/rapier3d` (not `-compat`) with Vite and `vite-plugin-wasm`, or `-compat` if bundling fights you. Run it in a dedicated Web Worker with a fixed 60 Hz loop, and transfer pose arrays to the main thread (Transferable `Float32Array`, no SAB needed).

Why Rapier:
1. **The game's hard parts map onto features Rapier exposes directly in JS:**
   - kinematic position-based traffic with fictitious velocities, `setBodyType` promotion, no kinematic-vs-static collision cost, dominance;
   - contact-force events with per-collider thresholds and a max-force direction, for crash detection;
   - contact-pair filter hooks and 16-bit groups, for ejection filtering;
   - persistent sleeping islands, for settled ragdolls and wrecks;
   - automatic CCD against static geometry;
   - a deterministic build if ever needed.
2. **The vehicle model will be custom either way.** The established route (section 4) is one rigid body plus raycasts plus your own grip and stability layer. Jolt's richer built-in vehicle is a smaller advantage than it looks for a traffic-weaving arcade feel.
3. **Ergonomics for a beginner.** A TypeScript API, no manual memory management, a three.js addon, the largest web community of the wasm engines (react-three-rapier and others), and a fast-moving maintainer.
4. **No COOP/COEP headaches.**

What this choice is **not** based on: speed. Only Rapier was benchmarked. Before locking in, run the Jolt port of the benchmark on the floor device (risk 0 in section 10).

**Pin the version.**
- Start on **0.21.0**. If download size matters, use 0.20.0, which saves about 400 KB gzip and has no soft bodies.
- Budget a day for each minor-version upgrade: 0.20 and 0.21 both broke APIs.

**Runner-up: Jolt (JoltPhysics.js).** Switch to it if either of these becomes true:
- (a) play-testing shows you need a real tyre and drivetrain model (slip curves, differentials, anti-roll), and you don't want to write it;
- (b) the raw-API spherical limits in Rapier aren't good enough for ragdolls.
Accept in return: manual `destroy` and ref counts, a fixed 128 MB heap by default (rebuild with `ALLOW_MEMORY_GROWTH` if needed), and no JS callbacks in the multithreaded build. It is the smaller download (883 KB against 1,202 KB gzip).

**Not recommended:**
- Havok: no vehicle, no ragdoll helpers, closed binary.
- ammo.js: release-less, older Bullet.
- cannon-es: unmaintained since 2022, pure JS.
- PhysX: 2 MB gzip, Kotlin-centric demos.

---

## 10. Open risks and next checks

0. **Jolt's speed was never measured.** The Rapier pick rests on API, features and ergonomics, not on a speed comparison, even though weak CPU is the hard constraint.
   - Action: port `rapier_bench.mjs` to Jolt (same scene, single-threaded build) and run both on the floor device.
   - If Jolt is clearly faster there (for example ≥ 30% on the ragdoll scene), reconsider.
1. **Floor-device CPU budget is unmeasured.** My host was saturated, so the tail latencies are unknown.
   - Action: run `rapier_bench.mjs` (base, ragdolls, dyntraffic) in Chrome inside a worker on a real i5-8250U / UHD 620 class laptop.
   - Gate: physics ≤ 4 ms median and ≤ 8 ms p99 with 8 cars, 30 kinematic traffic cars in the bubble and 8 ragdolls.
   - If it misses, cut ragdoll parts to 9 to 11, cap simultaneous ragdolls at 4 to 6, and shrink the bubble.
2. **Rapier binary growth.** 0.19.3 → 0.21.0 doubled the wasm size (584 → 1,169 KB gzip). Watch future releases. Consider pinning 0.20.0.
3. **Spherical joint limits come from the raw API** (`world.impulseJoints.raw.jointSetLimits`), which isn't part of the documented high-level API and could change between versions. Verified working on 0.20.0 and 0.21.0. Wrap it in one helper and cover it with a test (the probe script works as one).
4. **The determinism docs conflict.** The README says only `-deterministic` guarantees cross-platform determinism; the docs say all JS builds do. Design the netcode not to need it, which the netcode thread already does.
5. **The vehicle controller is still evolving.** PR #1076 is open, and 0.35 changed braking friction and wheel rotation. Expect tuning drift across upgrades.
6. **Ray-cast wheels ignore curb faces.** No false crashes, but also no "hit the kerb" feel. Use road-edge barriers as colliders, and a lower chassis collider if needed.
7. **Kinematic-to-dynamic promotion timing** is a design guess (12 m, 0.25 s time-to-contact). Tune it in play-tests.
   - A late promotion means a wall-like hit: Δv doubles against equal-mass traffic (18.7 against 9.35 m/s measured), which would cause ejections the thresholds didn't intend.
   - The 9 m/s eject threshold is calibrated on promoted (dynamic) traffic and one chassis mass (1,000 kg). Retune it if car masses change.
8. **Not verified:** Havok's Node and determinism status; the PhysX binding's worker behaviour; the ammo.js and PhysX licence specifics; the Toyful talk details (secondary summary only); the NHTSA page text (403; IIHS verified).

---

## 11. Sources (all checked 2026-12-11)

- Rapier npm (versions and dates via `npm view`): https://www.npmjs.com/package/@dimforge/rapier3d
- Rapier repo and changelogs: https://github.com/dimforge/rapier, https://github.com/dimforge/rapier/blob/master/CHANGELOG.md, https://github.com/dimforge/rapier/blob/master/bindings/typescript/CHANGELOG.md
- Rapier archived JS repo: https://github.com/dimforge/rapier.js
- Rapier vehicle source: https://github.com/dimforge/rapier/blob/master/src/control/ray_cast_vehicle_controller.rs
- Rapier vehicle PR: https://github.com/dimforge/rapier/pull/1076
- Rapier determinism doc: https://rapier.rs/docs/user_guides/javascript/determinism (source: https://github.com/dimforge/rapier/blob/master/website/docs/user_guides/templates/determinism.mdx)
- Rapier docs:
  - https://rapier.rs/docs/user_guides/javascript/rigid_bodies
  - https://rapier.rs/docs/user_guides/javascript/colliders
  - https://rapier.rs/docs/user_guides/javascript/advanced_collision_detection
  - https://rapier.rs/docs/user_guides/javascript/integration_parameters
  - https://rapier.rs/docs/user_guides/javascript/getting_started_js
  - https://rapier.rs/docs/user_guides/rust/joints
- three.js RapierPhysics addon: https://threejs.org/docs/pages/RapierPhysics.html
- react-three-rapier: https://github.com/pmndrs/react-three-rapier
- folio-2025:
  - https://github.com/brunosimon/folio-2025/blob/main/package.json
  - https://github.com/brunosimon/folio-2025/blob/main/sources/Game/Physics/PhysicsVehicle.js
  - https://github.com/brunosimon/folio-2025/blob/main/sources/Game/Physics/Physics.js
- M / DRIVE: https://discourse.threejs.org/t/m-drive-a-three-js-arcade-racer-with-rapier-physics-nitro-and-cinematic-stunts/96147
- JoltPhysics.js:
  - https://github.com/jrouwe/JoltPhysics.js
  - https://github.com/jrouwe/JoltPhysics.js/releases
  - https://github.com/jrouwe/JoltPhysics.js/blob/main/CMakeLists.txt
  - https://github.com/jrouwe/JoltPhysics.js/blob/main/build.sh
  - https://jrouwe.github.io/JoltPhysics.js/
  - https://www.npmjs.com/package/jolt-physics
- Jolt docs:
  - https://jrouwe.github.io/JoltPhysics/index.html
  - https://github.com/jrouwe/JoltPhysics/blob/master/Docs/Architecture.md
  - https://jrouwe.github.io/JoltPhysics/class_wheel_settings_w_v.html
  - https://jrouwe.github.io/JoltPhysics/class_vehicle_constraint_settings.html
  - https://jrouwe.github.io/JoltPhysics/class_vehicle_constraint.html
  - https://jrouwe.github.io/JoltPhysics/class_ragdoll_settings.html
  - https://jrouwe.github.io/JoltPhysics/class_swing_twist_constraint_settings.html
  - https://jrouwe.github.io/JoltPhysics/class_body_interface.html
- Havok:
  - https://www.npmjs.com/package/@babylonjs/havok
  - https://doc.babylonjs.com/features/featuresDeepDive/physics/havokPlugin
  - https://github.com/BabylonJS/havok
  - https://discourse.threejs.org/t/i-ported-babylon-jss-havok-physics-plugin-to-three-js/85539
  - https://forum.babylonjs.com/t/can-we-run-havok-inside-a-web-worker/45037
- ammo.js: https://github.com/kripken/ammo.js, https://github.com/kripken/ammo.js/blob/main/ammo.idl, https://www.npmjs.com/package/ammo.js
- cannon-es: https://github.com/pmndrs/cannon-es, https://www.npmjs.com/package/cannon-es
- PhysX: https://github.com/fabmax/physx-js-webidl, https://github.com/fabmax/physx-js-webidl/releases, https://www.npmjs.com/package/physx-js-webidl
- PhysX 5 vehicle docs: https://nvidia-omniverse.github.io/PhysX/physx/5.4.1/docs/Vehicles.html
- SharedArrayBuffer, COOP and COEP:
  - https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer
  - https://web.dev/articles/coop-coep
  - https://emscripten.org/docs/porting/pthreads.html
- Fixed timestep: https://gafferongames.com/post/fix_your_timestep/
- Arcade handling:
  - https://github.com/sergeymakeev/arcadecarphysics
  - https://web.dev/case-studies/slow-roads
  - https://vehiclephysics.com/advanced/misc-topics-explained/
  - https://www.pcgamer.com/the-secrets-behind-the-exquisite-handling-of-forza-motorsport/
  - https://www.ea.com/en-gb/news/handling-tuning
  - https://en.wikipedia.org/wiki/Slip_angle
  - https://opentools.ai/youtube-summary/making-custom-car-physics-in-unity-for-very-very-valet (secondary)
- Crash thresholds: https://www.iihs.org/topics/airbags, https://www.nhtsa.gov/vehicle-safety/air-bags (403 to the fetcher; text via search snippet)
- My scripts (Node 24.16, Ryzen 7 4800H, host CPU saturated):
  - `C:\Users\armaa\AppData\Local\Temp\claude\00b532230e728499\158c56e5-a977-46f7-8beb-de54a715bcf5\scratchpad\bench\scripts\rapier_bench.mjs`
  - `…\rapier_crash_probe.mjs`
  - `…\rapier_spherical_limits.mjs`
  - `…\jolt_init.mjs`
  - These live in the session scratchpad, so copy them into the repo if you want to keep them.
