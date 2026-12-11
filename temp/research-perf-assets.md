# KinDrive research: performance budget, rendering techniques, assets

Thread: perf/assets. Researched 2026-12-11. All URLs were checked on 2026-12-11 unless marked otherwise.

## How to read the evidence tags

| Tag | Meaning |
|---|---|
| **[F]** | I fetched and read the page myself. |
| **[S]** | Search-result snippet only. The page returned 403, redirected, or was never opened, so treat it as weaker evidence. |
| **[E]** | My estimate or inference. It is not sourced, and each one comes with a way to measure it. |
| **[M]** | Measured locally by me, with the conditions stated. |

**Headline caveat:** I found no published, per-device budget for WebGL in Chrome on UHD 620 or Iris Xe covering draw calls, triangles, fill rate, shadow cost or post-processing cost. That includes forum posts from engine maintainers, benchmarks and talks. The sourced material consists of:
- raw GPU specs
- general draw-call guidance from PlayCanvas and React-Three-Fiber, written for low-end mobile and the web generally
- portal download limits
- texture-memory arithmetic
- two forum threads about Intel UHD

Every per-device number in the budget table is therefore an **[E]** starting point and comes with a way to measure it. Expect to re-tune those numbers after the first test on a real UHD 620 laptop. Section 9 gives the test protocol.

---

## 1. Hardware facts (floor vs mainstream)

| | Intel UHD 620 (floor) | Intel Iris Xe G7 96EU (mainstream) | AMD Radeon 680M (upper mainstream) |
|---|---|---|---|
| Architecture | Gen9.5 GT2, 14 nm [F] notebookcheck | Xe-LP (Gen12), 10 nm SuperFin [S] notebookcheck | RDNA2, 6 nm [S] |
| EUs / ALUs | 24 EU [F] Intel oneAPI table (Gen9: 3 subslices × 8 EU); 192 shaders [F] technical.city | 96 EU [F] Intel oneAPI; 768 shaders [F] technical.city | 12 CU / 768 shaders [S] |
| Clock | 300–1000 MHz (1150 on some SKUs) [F] notebookcheck, technical.city | 400 MHz base, boost 1100 MHz (i5-1130G7) to about 1340 MHz (i7-1185G7) [S] notebookcheck | 2.2–2.4 GHz [S] |
| FP32 peak (theoretical) | **384 GFLOPS** at 1.0 GHz [F] technical.city (0.384 TFLOPS). Notebookcheck prints "442 TFLOPS", which is a units typo for GFLOPS at 1.15 GHz. | **1.69 TFLOPS** at 1.1 GHz [F] technical.city, up to 2.15 TFLOPS at about 1.4 GHz [S] TechPowerUp. Intel gives 1536 FP32 FLOPs/clock [F]. | 3.4–3.7 TFLOPS [S] |
| TMUs / ROPs | 24 / 3 [F] technical.city. Database convention; Intel does not publish "ROPs". | 48 / 24 [F] technical.city | – |
| Geometry rate | 1 primitive/clock for Gen9.5 [S] AnandTech Xe-LP deep dive (Aug 2020; page now redirects to the forum, so not re-read) | 2 primitives/clock [S] same source | – |
| Memory | Shared DDR4/LPDDR3, 2×64-bit [F] notebookcheck. Graphics can use up to half of system RAM ("Limited by OS to one-half of System Memory") [S] Intel FAQ 000020962. | Shared. **Iris Xe needs dual-channel RAM**; on single-channel machines it shows up as "UHD Graphics" [S] Intel 000094617, Dell KB 000203922. | Shared |
| Performance class | "between a GeForce 910M and 920M"; 3DMark Fire Strike avg 1063; Wild Life avg 2844 [F] notebookcheck | "keeps pace with a GeForce MX350, sometimes beats MX450"; performance depends on TDP and cooling [S] notebookcheck | – |
| Power | 15 W class U-series [F] technical.city, [S] notebookcheck | 15–28 W [S] notebookcheck | 15–28 W [E] |

Ratio Iris Xe vs UHD 620 **[E, arithmetic]**: about 4.4–5.6× the FP32 throughput, 2× the texture units, 2× the geometry rate, and 8× the "ROPs" figure. Expect about 3–5× in practice, because both share system-RAM bandwidth with the CPU.

**Single-channel RAM is a serious risk for the floor device.**
- Many cheap 8 GB laptops ship with one 8 GB stick.
- One UHD 620 test (Dell Inspiron 5570, stock single 8 GB stick) reported game-category average gains of 7.2%, 12.0% and 33.2% across three RAM upgrades [F] mattgadient.com (2018). Three caveats:
  - The text does not say which gain belongs to which configuration. Reading them in listed order puts 33.2% on 2×16 GB dual-channel, but that is my inference.
  - The upgrades also changed capacity and timings, so channel count is not isolated.
  - GLmark2 gained +102.5% in the 2×16 GB configuration [F].
- Treat "UHD 620 with a single 8 GB stick" as the real floor.

Sources:
- https://www.notebookcheck.net/Intel-UHD-Graphics-620-GPU-Review-Benchmarks-and-Specs.239936.0.html [F]
- https://technical.city/en/video/UHD-Graphics-620 [F]
- https://technical.city/en/video/Iris-Xe-Graphics-G7-96EU [F]
- https://www.intel.com/content/www/us/en/docs/oneapi/optimization-guide-gpu/2023-0/intel-iris-xe-gpu-architecture.html [F]
- https://www.techpowerup.com/gpu-specs/uhd-graphics-620-mobile.c2909 [S, 403]
- https://www.techpowerup.com/gpu-specs/iris-xe-graphics-g7-96eu.c3677 [S, 403]
- https://www.intel.com/content/www/us/en/support/articles/000020962/graphics.html [S]
- https://www.intel.com/content/www/us/en/support/articles/000094617/graphics.html [S]
- https://www.dell.com/support/kbdoc/en-ca/000203922/intel-iris-xe-graphics-shows-as-intel-uhd-graphics-on-a-dell-desktop-or-laptop [S]
- https://mattgadient.com/faster-gaming-on-intel-uhd-620-kaby-lake-r-by-upgrading-ram [F]
- https://www.notebookcheck.net/Iris-Xe-G7-96EUs-vs-GeForce-MX450_10364_10349.247598.0.html [S]
- https://www.techpowerup.com/gpu-specs/radeon-680m.c3871 [S]
- https://www.anandtech.com/show/15973/the-intel-xelp-gpu-architecture-deep-dive-building-up-from-the-bottom/3 [S] (now redirects)
- https://www.notebookcheck.net/Iris-Xe-G7-96EUs-vs-Iris-Plus-Graphics-655-vs-UHD-Graphics-617_10364_8828_9356.247598.0.html [S] (Iris Xe clocks and TDP range)
- https://www.ultrabookreview.com/54099-amd-radeon-680m-rnda2-benchmarks/ [S] (680M clock)

---

## 2. Budget table (Chrome/Edge on Windows, ANGLE on D3D11)

Frame budgets are simple arithmetic: 33.3 ms per frame at 30 fps and 16.7 ms at 60 fps. Pixel counts are 1280×720 = 0.92 Mpx and 1920×1080 = 2.07 Mpx, a 2.25× difference.

| Budget item | UHD 620: 720p internal, 30 fps | Iris Xe / Vega 8: 1080p, 60 fps, dynamic resolution | Status | How to measure |
|---|---|---|---|---|
| Draw calls per frame (all passes, shadows included) | **≤ 150** | **≤ 300** | [E], anchored on PlayCanvas: "100-200 draw calls is a rough target for low end mobile devices", "High end desktop machines… thousands" [F]. R3F docs: "no more than 1000 as the very maximum, and optimally a few hundred or less" [F]. Neither source is about Intel iGPUs. | Read `renderer.info.render.calls`, with `autoReset=false` if you use post-processing [F three.js docs]. Then stress-test N unique meshes and record CPU frame time in the DevTools Performance panel on the real laptop. |
| Triangles per frame (all passes) | **≤ 400–500k** | **≤ 1–1.5M** | [E]. The theoretical rate of 1 primitive/clock at about 1 GHz is far above this, but vertex shading on 24 EUs and the shared bandwidth dominate. | Read `renderer.info.render.triangles`. Sweep an InstancedMesh triangle count at a fixed tiny resolution, so the test is geometry-bound, until the frame time breaks budget. |
| Pixels shaded | 0.92 Mpx × average overdraw ≤ 2.5 | 1.4–2.07 Mpx (render scale 0.8–1.0) × overdraw ≤ 2.5 | [E] | Halve the canvas size: if fps nearly doubles, you are fill-bound. A Babylon user with "Intel UHD" found fill-rate symptoms, and the real cause was semi-transparent HTML UI over the canvas [F]. |
| Texture GPU memory | **≤ 256 MB** | **≤ 512 MB** | [E]. Graphics is capped at half of system RAM [S], and Chrome may lose the WebGL context under memory pressure on Intel iGPUs [S]. | Sum width × height × bytes-per-pixel × 1.333 (mipmaps) in your own asset manifest [F McCurdy formula]. Cross-check in Windows Task Manager under "Shared GPU memory". |
| Shadow maps | **None**: blob shadows only | 1 directional light, 1024², casters limited to nearby cars | [E]. PlayCanvas: "For each omni light that casts shadow, the scene must be rendered 6 times into a shadow map" [F]. A directional or spot light adds one extra scene render (each caster is one more draw call) [F NotBlox PERFORMANCE.md, a hobby project, not maintainer guidance]. three.js defaults to mapSize 512 [F]. | Time the shadow pass with a GPU timer query (stats-gl `trackGPU`). Budget **≤ 2 ms** on Xe [E]. |
| Post-processing | **None**, or 1 merged pass (tonemap + vignette), no MSAA | 1 merged EffectPass: tonemap + FXAA/SMAA, optional half-res bloom | [E]. pmndrs/postprocessing merges effects into one pass and uses a fullscreen triangle [F]. | GPU timer query. Budget **≤ 1.5 ms** on UHD 620 and **≤ 3 ms** on Xe [E]. |
| Main-thread CPU per frame | ≤ 12 ms (render submission + game + interpolation) | ≤ 8 ms | [E] | DevTools Performance panel on the real device. DevTools CPU throttling does **not** throttle the GPU process [S] Chrome blog. |
| JS heap (main + workers) | **≤ 300 MB** | ≤ 500 MB | [E]. CrazyGames disables games on ChromeOS that "do not work smoothly on a 4GB RAM device" [F]. | DevTools Memory panel; `performance.measureUserAgentSpecificMemory()` (needs cross-origin isolation) [S MDN/web.dev]. |
| First-load download (to first drive) | **≤ 20 MB target, 50 MB hard cap** | same | [F] CrazyGames: initial download "≤ 50MB", "≤ 20MB" for mobile homepage eligibility, total "250MB"; QA checks the "time it takes to reach gameplay (≤ 20 seconds)". [F] Poki: "Players tend to move to another game if loading takes more than 10 seconds" and "For every extra megabyte… you're going to lose a couple percent of players". Poki 5 MB initial / 8 MB total figures are **[S] only**; the live pages I fetched no longer state an MB number. | DevTools Network panel with cache disabled, counting from navigation to the first-drive event. |
| AI traffic sim (IDM + MOBIL, 100 cars) | ≤ 0.1 ms per 60 Hz step | same | [M]: **7.1 µs/step** (MOBIL staggered every 0.5 s) and **19 µs/step** (MOBIL every step, worst case) for 100 cars, 3 lanes. Measured on Ryzen 7 4800H, Node 24, typed arrays. The floor i5-8250U will be slower, but the cost stays far below budget. Physics bodies and rendering for those cars are **not** included. | Re-run the Appendix script (Section 6) in a Worker on the floor laptop. |

### Draft 33 ms frame on UHD 620 [E]

| | Main thread (CPU) | GPU |
|---|---|---|
| Work | Input and interpolation 1 ms; scene update and culling 3 ms; three.js render submission 6 ms (≤150 calls); HUD 1 ms | Opaque pass about 18 ms; transparent and glass 3 ms; post 1.5 ms |
| Headroom | about 20 ms for GC, audio and throttling | about 10 ms |

The physics worker runs on a separate core with a target ≤ 4 ms per 60 Hz step [E]. Verify this on the device; a 4-core/8-thread U-series CPU throttles all cores together under a 15 W budget [E].

Sources:
- https://developer.playcanvas.com/user-manual/optimization/guidelines/ [F]
- https://r3f.docs.pmnd.rs/advanced/scaling-performance [F]
- https://threejs.org/docs/pages/WebGLRenderer.html [F]
- https://threejs.org/docs/pages/LightShadow.html [F]
- https://github.com/pmndrs/postprocessing [F]
- https://forum.babylonjs.com/t/need-ideas-on-optimizing-simple-scene-for-intel-uhd/58428 [F] (May 2025)
- https://www.donmccurdy.com/2024/02/11/web-texture-formats/ [F]
- https://docs.crazygames.com/requirements/technical/ [F]
- https://developers.poki.com/guide/requirements-quality [F]
- https://poki.com/blog/building-web-browser-games-2026 [F] (5 Jun 2026)
- https://developers.poki.com/guide/easy-access [F] (no MB figure on the page)
- https://developers.poki.com/guide/web-game-engines [S] (snippet: "initial download should not exceed 5MB and 8MB in total")
- https://defold.com/extension-poki-sdk/best-practices [S] (attributes the 5 MB initial limit to Poki)
- https://github.com/iErcann/NotBlox/blob/main/PERFORMANCE.md [F] (hobby repo: shadow pass counts)
- https://github.com/cornerstonejs/cornerstone3D/issues/453 [S] (Intel iGPU context loss)
- https://developer.chrome.com/blog/devtools-grounded-real-world [S]
- https://web.dev/articles/monitor-total-page-memory-usage [S]
- https://developer.mozilla.org/docs/Web/API/Performance/measureUserAgentSpecificMemory [S]

---

## 3. Techniques, ranked by expected impact for KinDrive

| # | Technique | Expected saving | Evidence |
|---|---|---|---|
| 1 | **Dynamic resolution driven by frame time.** Floor: 720p internal (render scale about 0.67 on a 1080p panel, allowed to drop to 0.5). Mainstream: 0.75–1.0. | Fill cost scales with pixels: 1080p → 720p is −56% pixels [arithmetic]. Capping DPR at 2 does **nothing** on the floor device, whose DPR is already 1–1.25, so budget in pixels and let the scale go below 1. | R3F: "multiply `current` with the pixel ratio to cut down on resolution"; PerformanceMonitor fires callbacks when average fps crosses bounds, "as long as you stay within that margin nothing will trigger" [F]. Floor fill-rate symptom [F] Babylon UHD thread. Implement in three.js with `renderer.setPixelRatio(scale * baseDpr)` or by rendering to a smaller render target and upscaling. |
| 2 | **Instancing for traffic.** InstancedMesh per (car model × LOD × part), all sharing one atlas material. | Naive: 100 cars × about 6 meshes (body, glass, 4 wheels) ≈ 600 draws, plus 600 per shadow pass. Instanced: about 3 parts × 3 models × 3 LODs ≈ 27 draws [arithmetic]. | InstancedMesh culls only as a whole, via one bounding sphere, so call `computeBoundingSphere()` after moving instances [S] forum/PR #25591. BatchedMesh supports different geometries in one material, per-object frustum culling and sorting [F three.js docs] and uses WEBGL_multi_draw, which is 92–93% supported [F web3dsurvey]. Mixed field reports on BatchedMesh speed [S]. In one 2026 benchmark (RTX 5070 Ti, three.js 0.186), BatchedMesh with 1k static objects showed renderer counters of 1 call on classic WebGL versus 1,001 on native **WebGPU**. The author notes these are renderer counters, "not direct API-call counts" [F]. **Recommendation:** InstancedMesh per LOD bucket, rebuilt each frame from a culled list; try BatchedMesh only if model variety grows. |
| 3 | **No real-time shadows on the floor tier; blob shadows everywhere.** One instanced dark quad per car. | Removes an extra scene pass for each shadow light: up to about −50% draw calls with one directional light [E]; omni shadows cost 6 renders [F PlayCanvas]. Blob shadows cost about 1 instanced draw for all cars. | [F] PlayCanvas (omni ×6), [F] NotBlox hobby repo (directional = 1 extra render), [F] three.js LightShadow (mapSize 512 default; `autoUpdate=false` with `needsUpdate` for static shadows). Mainstream tier: one 1024² directional light that follows the player, with `castShadow` only on cars within about 50 m [E]. |
| 4 | **Merged, pooled road chunks.** Each streamed chunk = 1–3 merged meshes (road, barriers/props, terrain) sharing an atlas; recycle via an object pool. Use fog plus a short far plane. | 2–3 draws per chunk × 6–10 visible chunks = 12–30 draws, versus hundreds of props [arithmetic]. The pool avoids GPU buffer re-allocation and GC. | `BufferGeometryUtils.mergeGeometries` (three.js addon). Fog is free-ish and hides the far plane; floor far plane about 250–300 m, mainstream about 500 m [E]. web.dev object pools: reuse reduces "the work the garbage collector has to do" [S]. |
| 5 | **KTX2 / Basis Universal textures** (ETC1S for colour, UASTC for normals and the interior). | GPU memory and upload **4–8× smaller** than PNG/JPEG [F McCurdy]. Example: 4096² with mips "consumes 90 MB… regardless of how small the original file". Per 2048² texture with mips: RGBA8 = 22.4 MB, 8 bpp (BC7/ASTC 4×4) = 5.6 MB, 4 bpp (BC1/ETC1) = 2.8 MB [arithmetic]. ETC1S files are about JPEG-sized; UASTC files are 1–2× JPEG [F]. | McCurdy 2024 [F]; Khronos KTX artist guide [S]. Note: transcoding runs on the CPU (three.js KTX2Loader uses a worker), so preload during the loading screen. A Babylon "Intel UHD" scene (four 2048² + one 512² KTX2 textures, 8 draw calls) ran 60 fps at 1080p and 45–50 fps at 1440p. Its bottleneck was a translucent HTML overlay, not the textures [F]. |
| 6 | **LOD + interior only for your own car.** First person: a full interior (about 10–20k triangles [E]) only for the car the local player occupies. Remote player cars: LOD0 body and a simple low-poly interior silhouette behind tinted glass. Traffic: LOD0 about 3–6k, LOD1 about 1k, LOD2 about 200–300 triangles with opaque tinted windows [E]. | Triangle count dominated by own car + near cars; 100 traffic cars at a mixed LOD of about 1k average ≈ 100k triangles [arithmetic]. Opaque windows remove the transparent sort and blending for most cars. | [E]. Use `THREE.LOD` or manual bucket selection feeding the instanced buckets from #2. |
| 7 | **Baked lighting.** Lightmap and AO map for car interiors and road chunks. Cheap materials: MeshLambert or MeshMatcap for traffic and props; MeshStandard only for the own car and HUD-near items. One directional light + hemisphere/ambient light. | Removes per-pixel PBR lighting on most surfaces and keeps one light [E]. | three.js `lightMap` / `aoMap` / `MeshMatcapMaterial`. A UHD 620 forum poster used baked lightmaps as base colour; it was still slow because of other causes, and no maintainer answer was given [F]. Measure with a GPU timer: swap Standard → Lambert on traffic and compare. |
| 8 | **Physics in a Web Worker, fixed step + render interpolation.** | Moves vehicle, ragdoll and traffic physics off the render thread. Interpolation keeps motion smooth when the render rate (30) ≠ the sim rate (60). | Fiedler "Fix Your Timestep!": "the renderer produces time and the simulation consumes it in discrete dt sized steps"; `alpha = accumulator / dt`; cap steps to avoid "the spiral of death" [F]. Transfer transforms with `postMessage` + transferable `Float32Array` (100 cars × 8 floats ≈ 3.2 KB per step [arithmetic]), or a SharedArrayBuffer ring buffer. SAB needs COOP `same-origin` + COEP `require-corp` [S web.dev]. itch.io has an **experimental** SharedArrayBuffer toggle under Embed/Frame options, with mixed user reports incl. Safari failing [S]. Design for postMessage first and treat SAB as an optimization. |
| 9 | **Kill translucent DOM over the canvas; consider a depth pre-pass.** | In the Babylon UHD case: the overlay was the main cost; a depth pre-pass "roughly halved GPU frame time"; disabling logarithmic depth saved about 1.5 ms [F]. | Babylon forum May 2025 [F]. Draw the HUD in WebGL, or keep DOM HUD elements opaque and small. Avoid `logarithmicDepthBuffer` in three.js; tune near/far instead [E, by analogy]. |
| 10 | **Zero per-frame allocation + object pools.** | Avoids GC pauses. I found no sourced pause length; measure GC events in the DevTools Performance panel on the floor laptop [E]. | web.dev "Static memory javascript with object pools": reuse reduces "the work the garbage collector has to do" [S]. Use module-scope scratch `Vector3`/`Matrix4`, preallocated typed arrays for traffic state, no closures in the loop [S]. three.js `dispose()` for GPU resources of recycled chunks [S three.js manual]. |
| 11 | **meshopt (EXT_meshopt_compression) rather than Draco for geometry.** | Decode: meshopt 3.71 ms vs Draco 169 ms on Sponza (262k triangles), with similar size (645 KB with zstd vs 699 KB Draco). Native C++ on an i7-8650U by the meshopt author [F]. One field test in browsers: 0.42 s vs 1.05 s decode on a laptop, with Draco 11% smaller [S]. | zeux gist [F] (old CPU, native code, not a browser test). Pipeline: the glTF-Transform CLI has separate `meshopt`, `etc1s` and `uastc` (KTX2/Basis) commands, and an `optimize` command whose doc example is `--compress draco --texture-compress webp` [F gltf-transform.dev/cli]. Check `gltf-transform optimize --help` for the current meshopt/KTX2 flag values (unverified). |
| 12 | **OffscreenCanvas rendering in a worker** (optional, later). | Frees the main thread from WebGL submission, but input and DOM HUD must be proxied. Lower priority than #8. | Supported in Chrome 69+, Edge 79+, Firefox 105+, Safari 17+; 96.48% global [F caniuse, WebGL context]. |
| 13 | **Battery / thermal awareness.** | Avoids "60 fps for two minutes, then 35". | Chrome Energy Saver "reduc[es] the display refresh rate"; a loop assuming 16.67 ms runs "twice as slow", so always use rAF timestamps [F Chrome blog]. Edge recommends excluding gaming sites from efficiency mode [S Microsoft support]. Windows "Battery saver reduces performance" [S]. Iris Xe performance "depends on the TDP settings… and the used cooling" [S notebookcheck]. Intel Endurance Gaming (30/40/60 fps caps on battery) applies **only** to Core Ultra and Arc [F Intel], so it does not affect the floor or Xe devices. Design: tune to a 10-minute soak, not a cold start; run the dynamic-resolution governor continuously; detect a rAF interval change and drop target fps. |

Sources:
- https://threejs.org/docs/pages/BatchedMesh.html [F]
- https://web3dsurvey.com/webgl2/extensions/WEBGL_multi_draw [F]
- https://discourse.threejs.org/t/how-to-choose-between-instancedmesh-and-batchedmesh/81221 [S]
- https://discourse.threejs.org/t/how-to-do-frustum-culling-with-instancedmesh/22633 [S]
- https://discourse.threejs.org/t/three-js-plant-instancing-benchmark-240-desktop-samples-csv-json-and-a-standalone-harness/95719 [F] (22 Oct 2026)
- https://github.com/KhronosGroup/3D-Formats-Guidelines/blob/main/KTXArtistGuide.md [S]
- https://gist.github.com/zeux/b48678a44944187c16f55ad6cca45e78 [F]
- https://elf3d.pages.dev/blog/blog-25-008.html [S]
- https://gltf-transform.dev/cli [F]
- https://github.com/iErcann/NotBlox/blob/main/PERFORMANCE.md [F] (hobby repo)
- https://gafferongames.com/post/fix_your_timestep/ [F] (2004)
- https://web.dev/articles/coop-coep [S]
- https://itch.io/t/2025776/sharedarraybuffer-enabled [S]
- https://web.dev/articles/speed-static-mem-pools [S]
- https://threejs.org/manual/en/how-to-dispose-of-objects [S]
- https://caniuse.com/mdn-api_offscreencanvas_getcontext_webgl_context [F]
- https://developer.chrome.com/blog/memory-and-energy-saver-mode [F]
- https://support.microsoft.com/en-gb/topic/learn-about-performance-features-in-microsoft-edge-7b36f363-2119-448a-8de6-375cfd88ab25 [S]
- https://www.windowscentral.com/amd-laptops-reduce-system-performance-better-battery-life [S]
- http://www.intel.com/content/www/us/en/support/articles/000097679/graphics.html [F]
- https://discourse.threejs.org/t/three-js-performance-on-intel-uhd-620-graphics/24676 [F]

---

## 4. Quality tiers and auto-detection

### What the browsers expose (as of these sources)

- **Chrome and Edge on Windows.** A Feb 2025 fingerprinting article lists ANGLE renderer strings, which ANGLE produces "used in Chrome and Edge on Windows", including the PCI device ID. Examples:
  - `ANGLE (Intel, Intel(R) UHD Graphics (0x00008A56) Direct3D11 vs_5_0 ps_5_0, D3D11)`
  - `ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6) Direct3D11 …)`

  Source: [F] Castle blog, **Feb 2025**. The article does not explicitly label these as `UNMASKED_RENDERER_WEBGL` output; that is the usual source of such strings, but treat it as my inference. I could not re-check live in Chrome, because no local Chrome is installed for automation. Check on the test laptop. MDN marks the extension as widely available and notes it "might only be available to privileged contexts or not work at all" depending on privacy settings [F].
- **Firefox.** Since v92 the plain `RENDERER` returns a **sanitized, bucketed** string; e.g. an RTX 3070 is reported as "GeForce GTX 980"-class. Using the debug extension logs a deprecation warning [S Bugzilla 1722113, 1730846, 1897537]. With `privacy.resistFingerprinting` the extension is disabled [F MDN]. Bug 1916271 proposes disabling it by default; this is a proposal, not shipped [S].
- **Safari.** Returns hard-coded strings. Mozilla bug 1916271 is titled "…webkit and blink return hardcoded strings for all users" [F, as quoted on bug 1941847]. The specific values "Apple Inc." / "Apple GPU" come from a search snippet of a Mozilla bug I could not identify [S].
- **WebGPU.** `adapter.info` is a synchronous attribute (Chrome 127+); `requestAdapterInfo()` was removed (deprecated Chrome 130, removed 137) [S Chrome blog / blink-dev]. Fields: `vendor`, `architecture`, `device`, `description`, each of which "Returns an empty string if it is not available" [S MDN]. The spec tells browsers to keep identifiers "as broad as possible while still being useful" and allows not reporting them at all [F W3C WebGPU spec].
- **WebGPU availability on the floor device is unverified.** Poki says "Older phones and graphics drivers remain the biggest limitation" for WebGPU, and "devices with WebGPU support account for around 68% of players on Poki" (June 2026) [F]. Check `chrome://gpu` on the real UHD 620 laptop [S Chrome troubleshooting doc]. **Ship WebGL2 as the baseline.**

### Why the renderer string cannot be the main signal

- Intel names are generic ("Intel(R) UHD Graphics"), so you would need a device-ID table.
- An Iris Xe on single-channel RAM reports itself as **UHD Graphics** [S Intel].
- Firefox buckets the string and Safari masks it entirely.
- The same GPU in a 15 W chassis on battery with Energy Saver on performs very differently from one plugged in.

### Recommended approach: benchmark first, string as a hint, runtime governor always on

1. **Context creation.** Try WebGL2 with `failIfMajorPerformanceCaveat: true`. If that fails, the browser is on software rendering (blocklisted driver or hardware acceleration off). Tell the user to enable hardware acceleration or update drivers, and offer the lowest tier [F MDN usage note on `failIfMajorPerformanceCaveat`].
2. **Hint.** Read the unmasked renderer (if available) and `adapter.info` (if WebGPU is present). Use them only to choose the *starting* tier for the benchmark and for telemetry/bug reports:
   - "Intel … UHD/HD" → start Low
   - "Iris Xe" / "Radeon(TM) Graphics" / "680M"/"780M" → start Medium
   - discrete NVIDIA/AMD → start High
3. **Startup benchmark (about 2–3 s, behind the loading screen).**
   - Render the *real* first highway chunk with 40 instanced traffic cars and the cockpit at the candidate tier's resolution.
   - Discard the first 30 frames (shader compile, uploads), then record about 90 frames.
   - Use the rAF timestamp delta and, if `EXT_disjoint_timer_query_webgl2` exists, GPU time. That extension is available on 85% of Windows reports [F web3dsurvey].
   - If p90 is over budget, drop a tier and repeat once.
4. **Runtime governor (always on).**
   - Dynamic resolution first: change the scale every 0.5–1 s in steps of 0.05–0.1, with hysteresis.
   - Then step tier features down: shadows off → post off → draw distance −25% → traffic LOD bias.
   - Step up only after about 10 s of headroom.
   - Watch for the rAF interval doubling (Energy Saver) [F Chrome blog].
5. **Manual override** in settings (Low / Medium / High, render scale slider, fps cap 30/60). Persist it in `localStorage` wrapped in try/catch. Cache the benchmark result keyed by renderer string + UA. Re-run the benchmark after a browser update or once a week [E].

### Tier contents [E]

| | Low (UHD 620 floor) | Medium (Iris Xe, Vega 8) | High (680M+, discrete GPUs) |
|---|---|---|---|
| Target | 30 fps, 720p internal (scale 0.5–0.67) | 60 fps, scale 0.75–1.0 of 1080p | 60+ fps, native res |
| AA | none / FXAA in final pass | FXAA or SMAA | MSAA 4× or SMAA |
| Shadows | blob only | 1 directional 1024², near cars only | 2048² or 2-cascade CSM |
| Post | tonemap only | 1 merged pass (+ half-res bloom) | full |
| Draw distance / fog | about 250 m | about 500 m | about 800 m |
| Visible traffic | 40, LOD-biased | 70 | 100 |
| Materials | Lambert/Matcap + baked maps; Standard only on own interior | Standard on near cars | Standard everywhere, env map |
| Textures | KTX2, max 1024² (own interior 2048²) | max 2048² | max 2048² |

Sources:
- https://castle.io/blog/the-role-of-webgl-renderer-in-browser-fingerprinting [F] (12 Feb 2025)
- https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_debug_renderer_info [F]
- https://bugzilla.mozilla.org/show_bug.cgi?id=1722113 [S]
- https://bugzilla.mozilla.org/show_bug.cgi?id=1730846 [S]
- https://bugzilla.mozilla.org/show_bug.cgi?id=1897537 [S]
- https://bugzilla.mozilla.org/show_bug.cgi?id=1916271 [S]
- https://bugzilla.mozilla.org/show_bug.cgi?id=1941847 [F] (links 1916271: WebKit/Blink return hard-coded strings)
- https://developer.chrome.com/blog/new-in-webgpu-127 [S]
- https://groups.google.com/a/chromium.org/g/blink-dev/c/HxOgGf4NzQ4 [S]
- https://developer.mozilla.org/en-US/docs/Web/API/GPUAdapterInfo [S]
- https://www.w3.org/TR/webgpu/ [F] (§2.2.6 Adapter Identifiers)
- https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips [S]
- https://web3dsurvey.com/webgl2/extensions/EXT_disjoint_timer_query_webgl2 [F]

---

## 5. Memory and download budgets

**System context [E].** On an 8 GB Windows laptop, Windows plus Chrome with a few tabs already use a large share of RAM. Graphics memory comes out of the same pool, capped at half of RAM by the OS [S Intel]. CrazyGames requires games to run smoothly on 4 GB ChromeOS devices [F].

| Budget | Low tier | Medium tier | Notes |
|---|---|---|---|
| GPU textures | ≤ 256 MB | ≤ 512 MB | KTX2 makes this easy: about 45 × 2048² BC7-class textures fit in 256 MB [arithmetic] |
| GPU geometry + render targets | ≤ 128 MB | ≤ 256 MB | A 720p RGBA8 + depth target is about 7 MB; 1080p is about 16 MB, plus post targets [arithmetic] |
| JS heap (all threads) | ≤ 300 MB | ≤ 500 MB | Includes the physics wasm heap. Rapier/Jolt wasm memory grows and does not shrink [E] |
| Audio decoded PCM | ≤ 40 MB | ≤ 60 MB | AudioBuffer is "32-bit floating point" [F MDN] = 192 KB/s per mono channel at 48 kHz [arithmetic] |
| First-load download | ≤ 20 MB (to first drive) | same | CrazyGames ≤ 50 MB hard cap, ≤ 20 MB for mobile homepage [F]; Poki's guidance is qualitative [F]; 5 MB/8 MB is [S] only |
| Total streamed content | ≤ 150 MB | ≤ 250 MB | CrazyGames total cap 250 MB, file count ≤ 1500 [F] |

**First-load plan [E].**
- Engine + three.js + physics wasm about 3–5 MB compressed.
- Own car with interior about 3 MB.
- 3 traffic models about 1 MB.
- Road kit + atlas about 3 MB.
- Engine audio about 2 MB.
- HDRI/sky about 1 MB (a 1k–2k KTX2 or low-res HDR).

That totals about 13–15 MB. Stream everything else after the first drive.

**Coverage gaps.**
- **itch.io:** staff mention default HTML5 project size limits that can be lifted on request, but give no numbers in what I found [S].
- **web.dev:** I found no download-size target for games. The firm public numbers are CrazyGames'.

Sources:
- https://itch.io/post/11593871 [S]
- https://itch.io/t/2025776/sharedarraybuffer-enabled [S]

Sources:
- https://docs.crazygames.com/requirements/technical/ [F]
- https://developer.mozilla.org/en-US/docs/Web/API/AudioBuffer [F]
- https://www.intel.com/content/www/us/en/support/articles/000020962/graphics.html [S]

---

## 6. AI traffic simulation cost (IDM + MOBIL)

**Models (primary sources).**
- **IDM:** M. Treiber, A. Hennecke, D. Helbing, "Congested Traffic States in Empirical Observations and Microscopic Simulations", *Phys. Rev. E* 62, 1805–1824 (2000), arXiv cond-mat/0002177 [F]. The free-road term is a[1 − (v/v0)^δ], with δ typically 4 [F traffic-simulation.de].
- **MOBIL:** A. Kesting, M. Treiber, D. Helbing, "General lane-changing model MOBIL for car-following models", *Transportation Research Record* (2007), pp. 86–94 [S, via MovSim refs / TU Dresden]. Its two tests:
  - **Safety:** the new follower's braking must stay above −b_safe, typically 4 m/s².
  - **Incentive:** own gain must exceed the politeness-weighted loss to others plus a threshold. Politeness p is typically 0–0.5 and a_thr is about 0.2 m/s² [F traffic-simulation.de MOBIL page].
- **Reference implementation in JS:** movsim/traffic-simulation-de, GPL-3.0. **Do not copy the code into a non-GPL game**; read it for understanding only [S GitHub].

**Cost.** Per car per step, IDM is a few multiplications, one `sqrt` and a squared ratio (δ=4 → r²·r²). MOBIL is 3 extra IDM evaluations per candidate lane plus a binary search in the sorted lane list.

**Local measurement [M]** (script reproduced in the Appendix at the end of this file; Ryzen 7 4800H, Node 24.16, typed arrays, no per-step allocation, 36,000 steps at 60 Hz after warm-up, uneven spacing so lane changes actually fire):

| Cars / lanes | MOBIL schedule | µs per step | µs per car per step | Lane changes (10 sim-min) |
|---|---|---|---|---|
| 100 / 3 | each car every 0.5 s (staggered) | **7.1** | 0.07 | 200 |
| 100 / 3 | every car every step (worst case) | **19.0** | 0.19 | 343 |
| 300 / 4 | every car every step | 101 | 0.34 | 68 |

**Conclusion.** Even at 5–10× slower on a throttled i5-8250U [E], 100 IDM/MOBIL cars cost **< 0.2 ms per step**, which is negligible.

The real traffic costs lie elsewhere:
1. Physics bodies. Keep traffic **kinematic**, driven along lane splines by IDM, and switch a car to a dynamic rigid body only when it is hit near a player [E].
2. Matrix updates and instanced buffer uploads, about 100 × 64 B [arithmetic].
3. Draw calls (Section 3, #2).

In multiplayer, run traffic on the host or server and send compact states; that question belongs to the netcode thread.

Sources:
- https://arxiv.org/abs/cond-mat/0002177 [F] (IDM, Phys. Rev. E 62, 1805, 2000)
- https://traffic-simulation.de/info/info_IDM.html [F]
- https://traffic-simulation.de/info/info_MOBIL.html [F]
- https://fis.tu-dresden.de/portal/en/publications/modeling-lanechanging-decisions-with-mobil(ba8d3782-d462-4da9-90c8-da96007748f4).html [S]
- https://github.com/movsim/movsim [S] (reference list citing the TRR 2007 MOBIL paper)
- https://github.com/movsim/traffic-simulation-de [S] (GPL-3.0 JS implementation)

---

## 7. Engine and tyre audio on low-end CPUs

- **Google's Racer case study** chose **samples over synthesis**: "A generated sound would be the most responsive but would tax the processing power of the device". The "most common approach for console games would be to have a layer of multiple sounds", but "The crosspitching can't be too wide or it will sound very synthetic". They found five or six files per layer disappointing and shipped 3 files (accel/shift, decel, idle loop) with sample-accurate looping [F web.dev].
- **Crossfades:** use equal-power curves; loops of equal length stay aligned [F web.dev webaudio-games].
- **Granular synthesis:** a 2012 W3C list post warns "a naive granular engine implementation is very inefficient" [S]. I found no browser benchmark comparing granular and sample-based engines, so measure in an AudioWorklet before committing to one.
- **Spatialization:** HRTF panning is CPU-heavy; Firefox changed its default to equalpower partly for CPU reasons, and even equalpower trig showed up at about 20% of one benchmark [S Bugzilla 1128494, 1851758].

**Recommendation [E].**
- **Own car (full quality):**
  - 4 RPM-band loops under load and 2–3 off-load, crossfaded two at a time with equal-power gains.
  - `playbackRate` limited to about ±15% within each band.
  - Plus a tyre-squeal loop (gain from slip), road/wind loops (gain from speed), and one-shots for shifts and impacts.
- **Other player cars:** 1–2 loops each, pitched by networked RPM.
- **Traffic:** only the nearest 6–8 cars get a single shared loop, with the `PannerNode` set to `equalpower`; everything else is silent or folded into one ambient traffic bed.
- **Voice cap:** about 24 simultaneous `AudioBufferSourceNode`s.
- **Memory:** 6 loops × 3 s × 48 kHz mono × 4 B ≈ 3.5 MB decoded per engine type [arithmetic].
- **Delivery:** ship as Opus/OGG or AAC to keep the download small.

**Measure [E]:** play the game on the floor laptop with all voices active and listen for crackles (buffer underruns). Compare main-thread time with audio on and off in the DevTools Performance panel.

Sources:
- https://web.dev/case-studies/racer-sound [F]
- https://web.dev/articles/webaudio-games [F]
- https://lists.w3.org/Archives/Public/public-audio/2012AprJun/0118.html [S]
- https://lists.w3.org/Archives/Public/public-audio/2014JulSep/0033.html [S]
- https://bugzilla.mozilla.org/show_bug.cgi?id=1128494 [S]
- https://bugzilla.mozilla.org/show_bug.cgi?id=1851758 [S]
- https://developer.mozilla.org/en-US/docs/Web/API/AudioBuffer [F]

---

## 8. Assets: sources and verified licences

**Car interiors: no free, permissive source I found advertises a game-ready car interior.**
- Kenney Car Kit and Quaternius Cars Pack pages do not mention interiors [F]. I did not open the model files.
- The only CC0 car with a full interior I found is "Lotus 7 (CC0)" on Sketchfab at about 2.9M triangles: far too heavy, and marked not game-ready [S].
- Free low-poly cars with simple interiors exist on CGTrader under CGTrader's royalty-free licence, not CC0, and some exclude AI use [S].

**Plan [E]:**
- Model the KinDrive cockpit yourself in Blender: about 10–20k triangles for dashboard, wheel, seats and pillars, with gauges as textures or emissive maps.
- Bake AO and a lightmap.
- Use CC0 exteriors as a base, or as style reference only, for traffic.

| Source | Licence (verified where marked) | Useful for | Interiors? |
|---|---|---|---|
| **Kenney** (kenney.nl), Car Kit | **CC0** [F] page "CC0 License"; v3.1, 2 Apr 2026; 45 assets. itch listing: OBJ/FBX/glTF, "attribution is not required" [S] | Traffic cars (toy style), wheels; Racing Kit, City kits for props | Not mentioned [F] |
| **Kenney** Animated Characters 1 | **CC0** [F] | Simple ragdoll bodies (rig not stated on the page; check the files) | – |
| **Quaternius** (quaternius.com) | **Per pack: CC0 or "QAL"**, where "The only difference is that QAL does not allow direct reselling"; "no need for attribution in commercial… projects" [F FAQ]. Check each pack's details panel. | | |
| – Cars Pack | **CC0** [F]; 8 cars, FBX/OBJ/Blend | Traffic | Not mentioned [F] |
| – Universal Base Characters | CC0 [S] (itch + pack page snippet); humanoid rig, glTF listed [S] | Ragdoll characters (best candidate) | – |
| – Modular Streets, Downtown City MegaKit, Nature packs | Check each [F listing only] | Roadside props, trees | – |
| **Poly Pizza** (poly.pizza) | **Per model**, mostly CC-BY with some CC0 [S, secondary guide]. Google-Poly-origin models were CC-BY 3.0, attribution required [S Google help]. Home page shows no licence info [F]; `/terms` returned 404. | Props | Rare; check each |
| **ambientCG** | **CC0 1.0**: "even for commercial purposes"; you "can include the raw files in your project, for example a video game"; credit optional [F] | Asphalt, concrete, metal, grass PBR textures | – |
| **Poly Haven** | **CC0**: "Our assets are all licensed as CC0"; "You do not need to give credit" [F]. Logos, renders and text are not CC0; the ToS forbids scraping [F]. They removed gun models over real-design rights [S FAQ]. | HDRIs (sky/lighting), textures, some props | – |
| **Mixamo** (Adobe) | Royalty-free for commercial games; **may not distribute raw character/animation files**; may not be used to train ML [S helpx (403) / F community FAQ 2022, re-affirmed by a Community Expert Nov 2026] | Animations for driver/passenger idle, get-in/out | – |
| **Sketchfab** | Per model (CC-BY, CC0, etc.); some models forbid generative-AI use [S] | Reference only unless CC0 | Some |

**Licence notes.**
- **Real car designs.** A CC0 file does not clear trademark or trade-dress rights on recognizable real cars [E, by analogy with Poly Haven removing CC0 gun models over real-design rights, S FAQ]. KinDrive needs original car designs anyway.
- **Mixamo risk.** A web game serves every model file to every client. Nothing I found says whether that counts as "distributing raw files". A user asked about a browser-based commercial service in Nov 2026 and got no direct answer [F community FAQ]. **Default to CC0 rigged characters (Quaternius UBC, Kenney)** and treat Mixamo as an open legal risk.
- **Attribution.** Keep a `CREDITS.md` with every asset, its source URL, its licence and the download date. CC-BY needs it; CC0 makes it a courtesy.

Sources:
- https://kenney.nl/assets/car-kit [F]
- https://kenney-assets.itch.io/car-kit [S]
- https://kenney.nl/assets/animated-characters-1 [F]
- https://quaternius.com/faq.html [F]
- https://quaternius.com/packs/cars.html [F]
- https://quaternius.com/ [F]
- https://quaternius.itch.io/universal-base-characters [S]
- https://quaternius.com/packs/universalbasecharacters.html [S]
- https://poly.pizza/ [F]
- https://app.cinevva.com/guides/free-3d-model-sites [S]
- https://support.google.com/poly/answer/7418679 [S]
- https://docs.ambientcg.com/license/ [F]
- https://polyhaven.com/license [F]
- https://polyhaven.com/faq [S]
- https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html [S, 403]
- https://community.adobe.com/questions-696/mixamo-faq-licensing-royalties-ownership-eula-and-tos-589400 [F]
- https://sketchfab.com/3d-models/lotus-7-cc0-fb54f03709894f31897b228391449cf5 [S]
- https://www.cgtrader.com/free-3d-models/car/car/stylized-cartoon-micro-car-free [S]

---

## 9. Profiling tools and real-device testing

**Tools.**
- **`renderer.info`** (three.js): `render.calls`, `render.triangles`, `memory.geometries`, `memory.textures`. With post-processing, set `info.autoReset = false` and call `info.reset()` once per frame [F]. Log these on screen in a debug HUD.
- **stats-gl:** FPS, CPU and GPU panels. GPU timing is optional (`trackGPU`) and "requires extension support"; on Safari it needs a WebKit feature flag. Supports WebGPU timestamp queries [F GitHub]. `EXT_disjoint_timer_query_webgl2` is available on 85% of Windows reports and 80% of Chromium [F web3dsurvey].
- **Spector.js:** captures one WebGL frame (commands, state, shaders); Chrome and Firefox extension [F]. Use it to count and verify draw calls per pass and find redundant state changes.
- **Chrome DevTools Performance panel:** main thread, workers, GC and the GPU track. CPU throttling calibration arrived in Chrome 134, but **it does not throttle the GPU process** [S Chrome blog]. A fast dev PC cannot emulate UHD 620 GPU limits, so you need the real hardware.
- **`chrome://gpu`:** confirm "Hardware accelerated" for WebGL, WebGL2 and WebGPU, plus driver version and ANGLE backend [S Chrome WebGPU troubleshooting].
- **Windows Task Manager:** Performance → GPU (shared GPU memory, 3D engine %) and Memory ("Slots used" shows single vs dual channel) [E].

**Real UHD 620 test protocol [E].**
1. **Get the machine.** Use a used 8th-gen Core i5 laptop (i5-8250U/8265U) with **one 8 GB stick** as the worst case. Optionally add a second stick later to measure dual-channel.
2. **Fix the environment.** Latest Intel driver. Chrome and Edge stable. Windows power mode "Balanced". Test both plugged in and on battery, and with Chrome Energy Saver both on and off. Use the panel's native resolution with OS scaling at 100% and at 125%.
3. **Run a scripted benchmark route.** A deterministic replay of a 3-minute drive at peak traffic, in both first-person and chase cam, with a crash/ragdoll event.
4. **Log every frame.** Record the rAF delta, GPU time (if available), `renderer.info`, render scale and tier. Report **p50 / p95 / p99 frame time** and the count of frames over 50 ms. Run a cold start and again after a **10-minute soak**, which shows thermal throttling.
5. **Pass criteria.** Low tier holds p95 ≤ 33 ms after the soak, plugged in. Note the battery results, but use them only to tune the governor.
6. **Repeat on Iris Xe.** Also check whether Task Manager shows it as "Iris Xe" (dual channel) or "UHD" (single channel); treat single-channel Xe as an intermediate tier.
7. **Collect telemetry in beta.** Gather the renderer string, chosen tier, average render scale and p95 per session to recalibrate the tier table.

Sources:
- https://threejs.org/docs/pages/WebGLRenderer.html [F]
- https://github.com/RenaudRohlinger/stats-gl [F]
- https://spector.babylonjs.com/ [F]
- https://developer.chrome.com/blog/devtools-grounded-real-world [S]
- https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips [S]
- https://web3dsurvey.com/webgl2/extensions/EXT_disjoint_timer_query_webgl2 [F]

---

## 10. Open risks and unknowns

1. **No measured WebGL budgets exist for UHD 620 or Iris Xe.** Every per-device number above is an estimate until the floor-laptop test runs. This is the biggest risk; schedule the hardware test in week 1–2 with a throwaway highway + 100 instanced cars prototype.
2. **Single-channel RAM floor devices** may perform well below a "typical" UHD 620 [F mattgadient, confounded].
3. **CPU-side ANGLE/D3D11 draw-call overhead on a 15 W quad-core** is unquantified; I found no current µs-per-draw figure [S]. Measure it.
4. **Physics engine cost** (Rapier/Jolt vehicles + ragdolls + up to 8 player cars + kinematic traffic) is not covered here; that is the engine thread. The IDM numbers exclude it.
5. **WebGPU on Gen9 Intel in Chrome** is unverified. Keep WebGL2 as the floor path.
6. **The Chrome renderer string format was last confirmed Feb 2025** [F Castle]; re-check on the test laptop.
7. **Mixamo in a web game** is a licence grey area; prefer CC0 rigs.
8. **No free car interiors**: budget artist time for one original cockpit.
9. **Poki's MB targets** are unconfirmed on live pages; CrazyGames' 50/20 MB rules are the firm public numbers.
10. **Battery / Energy Saver can halve frame rate mid-session**, so the runtime governor is required, not optional.

---

## Appendix: IDM + MOBIL micro-benchmark used in Section 6

Run with `node idm_bench.mjs [cars] [lanes] [mobilEveryStep 0|1]`. To run it in a browser Worker, replace `process.argv` with constants and `console.log` with `postMessage`.

Implementation notes:
- MOBIL here uses the simplified incentive form from traffic-simulation.de: own gain > p × (new follower's loss) + a_thr.
- Lane lists are rebuilt and insertion-sorted every step, which costs about O(n²) per lane, roughly 33 cars per lane. That is a pessimistic choice.

```js
// Micro-benchmark: IDM car-following + MOBIL lane changes for N cars on a multi-lane ring road.
const N = +(process.argv[2] ?? 100);
const LANES = +(process.argv[3] ?? 3);
const MOBIL_EVERY_STEP = (process.argv[4] ?? '0') === '1';
const ROAD = 2000; // ring length (m)
const DT = 1 / 60;
const v0 = new Float64Array(N), T = new Float64Array(N);
const S0 = 2, A = 1.0, B = 1.5, LEN = 4.5;
const pos = new Float64Array(N), vel = new Float64Array(N), acc = new Float64Array(N);
const lane = new Int32Array(N);
const laneLists = Array.from({ length: LANES }, () => new Int32Array(N));
const laneCount = new Int32Array(LANES);
let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
for (let i = 0; i < N; i++) {
  lane[i] = i % LANES;
  pos[i] = ((i / N) * ROAD * 0.6 + rnd() * 15) % ROAD;   // clustered, uneven spacing
  vel[i] = 15 + rnd() * 15;
  v0[i] = (i % 5 === 0) ? 22 : 30 + rnd() * 8;           // every 5th car is a slow "truck"
  T[i] = 1.0 + rnd() * 0.8;
}
function idm(i, v, gap, vLead) {                           // IDM, delta = 4
  const dv = v - vLead;
  const sStar = S0 + Math.max(0, v * T[i] + (v * dv) / (2 * Math.sqrt(A * B)));
  const r = v / v0[i], r2 = r * r, q = sStar / Math.max(gap, 0.1);
  return A * (1 - r2 * r2 - q * q);
}
function buildLanes() {
  laneCount.fill(0);
  for (let i = 0; i < N; i++) { const l = lane[i]; laneLists[l][laneCount[l]++] = i; }
  for (let l = 0; l < LANES; l++) {
    const arr = laneLists[l], n = laneCount[l];
    for (let k = 1; k < n; k++) {
      const x = arr[k], px = pos[x]; let j = k - 1;
      while (j >= 0 && pos[arr[j]] > px) { arr[j + 1] = arr[j]; j--; }
      arr[j + 1] = x;
    }
  }
}
function upper(l, p) {
  const arr = laneLists[l]; let lo = 0, hi = laneCount[l];
  while (lo < hi) { const m = (lo + hi) >> 1; if (pos[arr[m]] > p) hi = m; else lo = m + 1; }
  return lo;
}
function gapTo(from, to) { let g = pos[to] - pos[from]; if (g < 0) g += ROAD; return g - LEN; }
function idmStep() {
  for (let l = 0; l < LANES; l++) {
    const arr = laneLists[l], n = laneCount[l];
    for (let k = 0; k < n; k++) {
      const i = arr[k];
      if (n === 1) { acc[i] = idm(i, vel[i], 1e6, vel[i]); continue; }
      const lead = arr[(k + 1) % n];
      acc[i] = idm(i, vel[i], gapTo(i, lead), vel[lead]);
    }
  }
}
let laneChanges = 0;
const P = 0.2, ATH = 0.2, BSAFE = 4;
function mobil(i) {
  for (let d = -1; d <= 1; d += 2) {
    const tl = lane[i] + d; if (tl < 0 || tl >= LANES) continue;
    const n = laneCount[tl]; if (n === 0) continue;
    const arr = laneLists[tl], u = upper(tl, pos[i]);
    const lead = arr[u % n], back = arr[(u - 1 + n) % n];
    const gapFront = gapTo(i, lead), gapBack = gapTo(back, i);
    if (gapFront < 0 || gapBack < 0) continue;
    const accBackNew = idm(back, vel[back], gapBack, vel[i]);
    if (accBackNew < -BSAFE) continue;                     // safety criterion
    const accSelfNew = idm(i, vel[i], gapFront, vel[lead]);
    const accBackOld = idm(back, vel[back], gapTo(back, lead), vel[lead]);
    if (accSelfNew - acc[i] > P * (accBackOld - accBackNew) + ATH) { lane[i] = tl; laneChanges++; return; }
  }
}
function integrate() {
  for (let i = 0; i < N; i++) {
    let v = vel[i] + acc[i] * DT; if (v < 0) v = 0;
    pos[i] += v * DT; if (pos[i] >= ROAD) pos[i] -= ROAD;
    vel[i] = v;
  }
}
const STEPS = 60 * 600, MOBIL_PERIOD = 30;                 // 10 sim-minutes; MOBIL every 0.5 s
function run(steps) {
  for (let s = 0; s < steps; s++) {
    buildLanes(); idmStep();
    if (MOBIL_EVERY_STEP) { for (let i = 0; i < N; i++) mobil(i); }
    else { for (let i = s % MOBIL_PERIOD; i < N; i += MOBIL_PERIOD) mobil(i); }
    integrate();
  }
}
run(3000); laneChanges = 0;                                // JIT warm-up
const t0 = performance.now(); run(STEPS); const t1 = performance.now();
const msPerStep = (t1 - t0) / STEPS;
console.log(JSON.stringify({ cars: N, lanes: LANES, mobilEveryStep: MOBIL_EVERY_STEP,
  usPerStep: +(msPerStep * 1000).toFixed(2), usPerCarPerStep: +((msPerStep * 1000) / N).toFixed(3), laneChanges }));
```
