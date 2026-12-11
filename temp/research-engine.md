# KinDrive: which rendering engine or framework?

Research thread: rendering engine choice. All sources checked on **2026-12-11** unless a different date is given. "Unverified" means I could not confirm it from a primary source. "My measurement" means I ran it myself in this session (method given below), so it is reproducible but not an official figure.

---

## 1. Short answer

**Use three.js (npm `three` 0.187.0 / r187) directly, with no React layer, and render with `WebGLRenderer` for v1.** Design the code so you can switch to `WebGPURenderer` later, and decide that switch with a one-day spike on a UHD 620 machine. Do not switch on faith. The switch is small if you stay on the built-in materials: change the import to `three/webgpu` and await `renderer.init()`. Any post-processing or custom shaders would have to be rewritten in TSL.

**Runner-up: Babylon.js 9.x.** Pick it instead if you want an all-in-one engine with an official physics plugin (Havok), an inspector, automatic WebGPU-to-WebGL selection (`EngineFactory.CreateAsync`), and a documented headless `NullEngine` for a server, and you accept about 2.4–3.4 times more engine JavaScript up front.

**Do not pick these for this project:** Godot web export (WebGL2-only Compatibility renderer, no C# on web, multi-MB wasm download), Unity Web (multi-MB runtime, C# toolchain), Bevy (Rust; you pick WebGL2 or WebGPU at build time), Babylon Lite (WebGPU-only, no WebGL fallback by design), Needle Engine (needs a commercial licence for commercial use), Wonderland Engine (built for WebXR, small community).

---

## 2. My own bundle-size measurement (2026-12-11)

**Method:**
- I fetched the npm tarballs with `npm pack`, so no install scripts ran.
- I bundled them with esbuild 0.25.10 (`bundle`, `minify`, `format=esm`, `target=es2022`, tree-shaking on).
- I compressed the output with Node 24 zlib: gzip level 9 and brotli quality 11.
- **Minimal scene:** a renderer, scene, camera, hemisphere and directional lights, a PBR material (`MeshStandardMaterial`, `StandardMaterial` or `PBRMaterial`), an InstancedMesh and an LOD.
- **"+ glTF":** adds the glTF loader with KTX2 and meshopt hooks.
- For Babylon I also ran a code-split build (`splitting: true`), because it lazy-loads its shaders through dynamic `import()`.
- **Not included:** the Basis transcoder wasm, the Draco decoder and physics wasm. You download those separately, and they are bigger than the gaps between the JS engines (see the physics row).

Package versions and publish dates come from the npm registry (`npm view <pkg> time`):
- three 0.187.0: 2026-10-30
- playcanvas 2.24.4: 2026-12-09
- @babylonjs/core and babylonjs 9.39.0: 2026-12-08
- @babylonjs/havok 1.3.14
- @dimforge/rapier3d 0.21.0

| Build | minified | gzip | brotli |
|---|---|---|---|
| three 0.187.0 `WebGLRenderer`, minimal scene | 530 KiB | **133 KiB** | 109 KiB |
| three 0.187.0 `WebGLRenderer` + GLTFLoader + KTX2Loader + MeshoptDecoder | 694 KiB | **185 KiB** | 152 KiB |
| three 0.187.0, whole library (`import *`) | 732 KiB | 187 KiB | 152 KiB |
| three 0.187.0 `WebGPURenderer` (`three/webgpu`), minimal scene | 805 KiB | **219 KiB** | 178 KiB |
| three 0.187.0 `WebGPURenderer` + glTF (addons aliased to `three/webgpu`) | 957 KiB | 268 KiB | n/m |
| playcanvas 2.24.4, minimal `Application` scene | 2,057 KiB | **531 KiB** | 410 KiB |
| playcanvas 2.24.4, prebuilt `playcanvas.min.mjs` | 2,829 KiB | 736 KiB | 571 KiB |
| @babylonjs/core 9.39.0, minimal scene, static (initial) chunks | 1,237 KiB | **314 KiB** | 264 KiB |
| + lazy GLSL shader chunks (all of them; a scene loads only a subset) | 291 KiB | 60 KiB | 51 KiB |
| + lazy WGSL shader chunks (only used on WebGPU) | 319 KiB | 63 KiB | 53 KiB |
| @babylonjs/core + loaders 9.39.0 + glTF, static chunks | 2,431 KiB | **633 KiB** | 540 KiB |
| babylonjs 9.39.0, prebuilt UMD `babylon.js` (everything) | 8,871 KiB | 1,928 KiB | 1,355 KiB |
| Physics: @babylonjs/havok 1.3.14 `HavokPhysics.wasm` | 2,045 KiB | 647 KiB | 490 KiB |
| Physics: @dimforge/rapier3d 0.21.0 `rapier_wasm3d_bg.wasm` | 3,010 KiB | 1,148 KiB | 832 KiB |

**What the table shows:**
- With a glTF loader, three.js `WebGLRenderer` ships about **185 KiB gzip** of engine JS.
- Babylon ships about **630 KiB or more**: 633 KiB of static chunks plus whichever lazy shader and extension chunks the scene loads.
- PlayCanvas ships about **530–740 KiB**.
- `WebGPURenderer` adds about **86 KiB gzip** over `WebGLRenderer` in a minimal scene.
- None of this is decisive on its own. A physics wasm (0.5–1.1 MB gzip) and the car and texture assets will dominate the first download whichever engine you pick.

For the non-JS engines, I took empty-project builds from a third-party test repo, not my own measurement. The repo does not say whether its sizes are compressed.
- **Godot web, release WebGL2:** 4.3.0 = 5.34 MB, 4.4.1 = 6.14 MB, 4.5.2 = 6.22 MB, 4.6.2 = 6.33 MB. The repo notes "Loading times are really long for godot (compared to unity)." Source: https://github.com/JohannesDeml/Godot-Web-LoadingTest
- **Unity 6 web:** Built-in RP WebGL2 = 3.34–3.76 MB and URP WebGL2 = 5.58–8.79 MB, for 6000.0 to 6000.6. Source: https://github.com/JohannesDeml/UnityWebGL-LoadingTest

---

## 3. WebGPU on integrated GPUs (Dec 2026)

- **Chromium (Chrome/Edge), Windows x86/x64:** WebGPU has shipped since version 113. The gpuweb Implementation Status wiki (last edited 2026-10-02) lists "✅ 113". Windows ARM64 is still behind a flag. Source: https://github.com/gpuweb/gpuweb/wiki/Implementation-Status
- **Windows needs Direct3D 12.** web.dev (2025-11-25) lists Chromium support as "Windows (requires Direct3D 12)". Source: https://web.dev/blog/webgpu-supported-major-browsers
- **Intel iGPU blocklist (Chromium source, `main`):** the D3D12 branch of `webgpu_blocklist_impl.cc` lets Intel through with no reason added. It blocks the **D3D11 backend** ("crbug.com/41479539: D3D11 backend not fully implemented"). It also has an entry for **x86 (32-bit) builds with SM 6.0+**. I found **no Intel Gen9 / UHD 620 / Kaby Lake entry and no Intel driver-version entry.** The live blocklist can also be changed by Finch or a command-line switch, so the effective state on a given machine is unverified. Source: https://chromium.googlesource.com/chromium/src.git/+/main/gpu/config/webgpu_blocklist_impl.cc
- **UHD 620 and DX12:** Intel's support article says the controller "supports DirectX* 12 and Shader Model 5.1". It does not state a feature level. This is via a search snippet; I did not open the page. Source: https://www.intel.com/content/www/us/en/support/articles/000056181.html
  - An Adobe forum post shows one UHD 620 system reporting "available feature level: 11.0", so driver and OS state matters (anecdotal). Source: https://community.adobe.com/t5/photoshop-ecosystem-discussions/photoshop-2023-quot-direct-x-11-0-available-feature-level-12-0-required-quot/m-p/14589649
  - **Conclusion:** WebGPU will *probably* be available on an up-to-date UHD 620 in Chrome/Edge, but you cannot rely on it. A WebGL2 path is mandatory anyway.
- **Compatibility mode (WebGPU on older APIs):** Chrome shipped it as opt-in, starting with Android/OpenGL ES 3.1. ChromeOS and Windows D3D11 are "being explored". Sources: https://developer.chrome.com/blog/new-in-webgpu-146 (2026-02-25) and https://groups.google.com/a/chromium.org/g/blink-dev/c/N3RlLGCOTJ4. I found no confirmation that D3D11 compatibility mode is in stable Chrome (unverified).
- **Firefox:**
  - Windows shipped in 141 (released 2025-07-22). Source: https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases/141
  - macOS Apple Silicon shipped in 145 (macOS 26+) and in 147 on all macOS versions. Linux is Nightly-only ("Mozilla expects to ship on Linux in 2026"). Android is off by default. Source: https://github.com/gpuweb/gpuweb/wiki/Implementation-Status
- **Safari:** 26 on macOS, iOS, iPadOS and visionOS: "WebGPU is supported and enabled by default". Source: same wiki.

---

## 4. Per-candidate findings

### 4.1 three.js — recommended

- **Version:** r187, npm 0.187.0, published 2026-10-30 (npm registry). The GitHub release page shows r187 as "Latest". Source: https://github.com/mrdoob/three.js/releases
- **What r187's release notes cover:**
  - **WebGPURenderer:** `ProxyNodeMaterial`; parallel pipeline compilation in `compileAsync()`.
  - **WebGLRenderer:** `FrustumArray` support and a PCF shadow-bias fix.
  - **BatchedMesh:** fixes for sort corruption, draw ranges and a memory leak.
  - Source: https://github.com/mrdoob/three.js/releases/tag/r187
- **WebGPURenderer status:** the official manual says:
  - "`WebGPURenderer` uses a WebGPU backend by default and a WebGL 2 backend as a fallback … the renderer can automatically fall back to using a WebGL 2 backend."
  - It has a `forceWebGL` option.
  - "The renderer itself is still in an experimental state although its maturity level has been greatly improved in the last years."
  - "`WebGLRenderer` is still maintained and the recommended choice for pure WebGL 2 applications."
  - "depending on your application and scene setup, you will encounter missing features or a better performance with `WebGLRenderer`."
  - There are no plans for larger new features in `WebGLRenderer`, because the focus is now `WebGPURenderer`.
  - `ShaderMaterial`, `RawShaderMaterial`, `onBeforeCompile()` and `EffectComposer` are not supported in `WebGPURenderer`. You must port them to node materials and TSL.
  - Source: https://threejs.org/manual/pages/webgpurenderer.html
- **TSL:** shader code written in JavaScript that "can be transpiled to WGSL or GLSL depending on the available backend". Source: the same manual page.
- **Maintainer comment (donmccurdy, 2025-10-29):** "WebGPURenderer is currently experimental, including the WebGL fallback/forcing feature. It is an entirely separate renderer and doesn't use WebGLRenderer internally." Source: https://discourse.threejs.org/t/webgpurenderer-forcewebgl-true-vs-webglrenderer/87805
- **Anecdote:** a user reported the WebGPURenderer WebGL fallback "runs terribly slow" in Chrome. No numbers were given. Source: https://discourse.threejs.org/t/three-webgpu-js-with-forcewebgl-webgl-in-chrome-slower-than-webgl-in-firefox/82593 (2025-05-14)
- **Instancing and batching:**
  - `InstancedMesh`: one draw call per car model per material.
  - `BatchedMesh`: "Use this class if you have to render a large number of objects with the same material but with different geometries or world transformations … reduce the number of draw calls". It supports per-object frustum culling and sorting. Source: https://threejs.org/docs/pages/BatchedMesh.html
  - I checked the r187 source: both `WebGLRenderer` (`src/renderers/WebGLRenderer.js` line 1321) and the WebGPURenderer WebGL backend have a code path for when `WEBGL_multi_draw` is missing. So BatchedMesh still works without the extension, just with more draw calls.
- **KTX2, meshopt, Draco and LOD:** the npm package ships these, verified by bundling them myself:
  - `examples/jsm/loaders/KTX2Loader.js`, `DRACOLoader.js` and `GLTFLoader.js`.
  - `libs/meshopt_decoder.module.js`, `libs/basis` and `libs/draco`.
  - The core `LOD` class.
  - GLTFLoader references `EXT_mesh_gpu_instancing`, `EXT_meshopt_compression` and `KHR_texture_basisu`.
- **Cross-origin isolation:** not needed. There are zero occurrences of `SharedArrayBuffer` or `crossOriginIsolated` in `three.module.js`, `three.webgpu.js` or `three.core.js` 0.187.0 (my grep).
- **Headless Node:** I ran `three.module.js` 0.187.0 under Node 24. Scene graph, `Mesh`, `BoxGeometry` and `Raycaster` all worked (a ray hit at distance 8, as expected). Rendering needs a GPU context, but simulation and geometry code can be shared with a Node host.
- **Physics:** three.js has no built-in physics. You pick one:
  - **Rapier:** wasm, 1.1 MB gzip measured above.
  - **Ammo.js / Bullet:** PolyTrack uses it.
  - **Havok:** its wasm is MIT-licensed (https://doc.babylonjs.com/features/featuresDeepDive/physics/havokPlugin). A Babylon forum reply says the team will not support using it outside Babylon. This is via a search snippet; I did not open the page. Source: https://forum.babylonjs.com/t/about-havok-feature/40253?page=2
- **Community:**
  - npm downloads, week of 2026-12-03 to 12-09: `three` 41,679,263; `@react-three/fiber` 9,214,693. This includes transitive and CI installs. Source: https://api.npmjs.org/downloads/point/last-week/three
  - GitHub stars: mrdoob/three.js 120,859. Source: GitHub API.
- **Shipped browser games:**
  - **PolyTrack** (Kodub), a racing and track-builder game. The developer wrote: "The game is written in TypeScript/JavaScript and uses Three.js for graphics and Ammo.js for physics." Source: https://itch.io/t/3293744/how-did-you-do-this
  - **Slow Roads**, an endless procedural driving game:
    - An attributions page on `slowroads-5j9.pages.dev` lists "Rendering library - three.js". The page is written in the developer's voice, but slowroads.io itself blocked my automated fetch with a Cloudflare challenge, so I count this as **likely, not fully verified**.
    - The web.dev case study does not name the library. It says Slow Roads "uses a custom, minimal physics engine which takes every short-cut available". It also says the players who need lower settings are "primarily those using lightweight devices which lack a GPU". Source: https://web.dev/case-studies/slow-roads
  - **Krunker.io:** three.js according to community forums only, so **unverified**. Sources: https://html5gamedevs.com/topic/42220-whats-the-simplest-javascript-multiplayer-fps-engine-some-thing-that-krunkerio-uses-mabye and https://discourse.threejs.org/t/what-are-other-awesome-first-person-games-made-with-three-js-besides-gorescript-and-xibalba/1655

### 4.2 React Three Fiber (R3F)

- **Version:** 9.8.2 is the `latest` tag. 10.0.0-beta.1 was published 2026-12-05 (npm registry).
- **The docs' own claims:**
  - "v10 is in alpha, bringing WebGPU support and a new frame-loop scheduler."
  - "Is it slower than plain Threejs? No. There is no overhead. Components render outside of React."
  - These are the project's own claims, with no benchmark on the page. Source: https://r3f.docs.pmnd.rs/getting-started/introduction
- **The pitfalls page:**
  - "Fast updates are carried out in `useFrame` by mutation."
  - "You might be tempted to setState inside `useFrame` but there is no reason to."
  - "creating objects can be expensive, think twice before you mount/unmount things!"
  - Source: https://r3f.docs.pmnd.rs/advanced/pitfalls
- **Verdict:** the per-frame cost is fine *if* you write the hot loop imperatively, which is what the docs tell you to do. But that means a beginner learns React's reconciler on top of three.js, and the game loop (physics, traffic, network) ends up imperative anyway. The v10 move to a new scheduler and WebGPU is a churn risk. **Use plain three.js for the game, and React only for the menus and lobby UI if you like React.** This is my judgement, not a measured result.

### 4.3 Babylon.js — runner-up

- **Version:**
  - 9.0 was announced on 2026-03-26. Source: https://blogs.windows.com/windowsdeveloper/2026/03/26/announcing-babylon-js-9-0
  - The current release is 9.39.0, published 2026-12-08 (npm registry).
- **WebGPU:**
  - You create a `WebGPUEngine` with `await initAsync()`. WebGL support "is maintained side by side for the foreseeable future". Source: https://doc.babylonjs.com/setup/support/webGPU
  - "Babylon cannot swap an existing WebGPU scene to WebGL", so the engine is chosen once, at startup (same page).
  - **An automatic fallback exists.** `EngineFactory.CreateAsync(canvas, options)` is described as a "Helper class to create the best engine depending on the current hardware". In `@babylonjs/core` 9.39.0 `Engines/engineFactory.js`, it tries `WebGPUEngine.IsSupportedAsync`, then `Engine.IsSupported` (WebGL), then `NullEngine` (my read of the package source).
- **Snapshot rendering (WebGPU only):** "recording the draw calls during one frame and by replaying this recording for all subsequent frames". "Only WebGPU supports it: activating this mode in WebGL has no effect." "adding or removing meshes won't work", and "the performance improvement is on the JavaScript side only." Source: https://doc.babylonjs.com/setup/support/webGPU/webGPUOptimization/webGPUSnapshotRendering
  - That makes it a poor fit for a streamed highway with traffic spawning and despawning. This is my inference.
- **Bundle:** see section 2. The minimal static part is 314 KiB gzip, and with glTF it is 633 KiB gzip. The prebuilt UMD is 1.93 MB gzip.
  - Community threads report tree-shaking pitfalls with barrel imports and the inspector. Sources: https://forum.babylonjs.com/t/babylon-bundle-size/48068 and https://forum.babylonjs.com/t/treeshaking-but-bundle-still-over-5mb/44370
- **Babylon Lite**, announced 2026-06-17:
  - "WebGPU-exclusive" and "There is no WebGL fallback by design". It claims "34 KB vs 675 KB gzipped" for one PBR scene.
  - "Lite is young and the API will keep evolving."
  - **It fails the WebGL2 requirement.** Source: https://forum.babylonjs.com/t/introducing-babylon-lite/63648
- **Instancing:** thin instances and glTF `EXT_mesh_gpu_instancing`. The extension ships in `@babylonjs/loaders` 9.39.0 (my file listing).
- **KTX2, meshopt, Draco and LOD:** the 9.39.0 loaders ship `KHR_texture_basisu`, `EXT_meshopt_compression`, `KHR_draco_mesh_compression` and `MSFT_lod`. Core ships `ktxTextureLoader` and `basisTextureLoader`, and has `Mesh.addLODLevel` (my file listing).
- **Physics:** an official Havok plugin. Havok "is available free to use under the MIT license". It "requires WebAssembly SIMD, which is not supported on iOS < 16.4". Source: https://doc.babylonjs.com/features/featuresDeepDive/physics/havokPlugin
  - The wasm is 647 KiB gzip (my measurement).
  - A forum reply says Havok is closed source and only the wasm usage is MIT. This is via a search snippet; I did not open the page. Source: https://forum.babylonjs.com/t/about-havok-feature/40253?page=2
- **Headless:** `NullEngine` "does not produce any rendering and can therefore be used in a Node.js or server-side environment". The docs list "Run a server-side version of your application or game" as a use. Limits: "some features cannot be used server-side", and you must supply an `XMLHttpRequest` implementation. Source: https://doc.babylonjs.com/setup/support/serverSide
- **Cross-origin isolation:** not needed. There are zero `SharedArrayBuffer` references in babylon.js 9.39.0 or `HavokPhysics_es.js` 1.3.14 (my grep).
- **Community:**
  - `@babylonjs/core`: 472,600 npm downloads in the week of 2026-12-03 to 12-09.
  - GitHub stars: 26,621.
- **Shipped games:**
  - The official showcase lists 55 games, including Shell Shockers and driving titles such as Twisted Retro Rally, Nitro Legends, TurboWave and Traffic Boss. Source: https://babylonjs.com/games/
  - Shell Shockers is a multiplayer web FPS. A 2018 post on html5gamedevs about the game describes server-side collision with Babylon's `NullEngine`, but I could not confirm the poster is on the Shell Shockers team. Source: https://html5gamedevs.com/topic/32697-shell-shockers

### 4.4 PlayCanvas

- **Version:** engine 2.24.4, published 2026-12-09. 2.25.0 betas were publishing daily as of 2026-12-11 (npm registry).
- **WebGPU and fallback:** the package description is "Open-source web graphics engine built on WebGPU and WebGL2". The `createGraphicsDevice` doc comment in 2.24.4 says: "If the specified array does not contain DEVICETYPE_WEBGL2, it is internally added to its end … Typically, you'd only specify DEVICETYPE_WEBGPU". So you get **automatic WebGL2 fallback** (from `build/playcanvas/src/platform/graphics/graphics-device-create.d.ts` in the npm package).
- **Bundle:** 531 KiB gzip for a minimal scene built on `Application`, and 736 KiB gzip for the full prebuilt module (section 2). `Application` registers every component system, so 531 KiB is an upper bound. A hand-built `AppBase` with only the systems you need would be smaller; I did not measure that.
  - Older claims of 147–338 KB are from the 1.x era and no longer hold. Sources: https://blog.playcanvas.com/playcanvas-versus-unity-webgl and https://forum.playcanvas.com/t/safe-cutting-of-modules/26730
- **KTX2, meshopt, Draco and LOD:** `playcanvas.mjs` 2.24.4 references `KHR_texture_basisu`, `EXT_meshopt_compression`, `KHR_draco_mesh_compression` and `EXT_mesh_gpu_instancing`, and has `lodDistances` (my grep).
- **Headless:** it exports a `NullGraphicsDevice` ("which renders nothing"), from `graphics-device-create.d.ts` in the npm package. I did not test it in Node.
- **Editor:** the visual editor is free for public projects. Private projects need the paid Personal plan. Sources: https://playcanvas.com/plans and https://playcanvas.com/products/editor. The exact price was garbled on the official page, and third parties say $15/month, so treat that figure as unverified.
- **Cross-origin isolation:** not needed (no `SharedArrayBuffer` in `playcanvas.mjs`, my grep).
- **Community:** 213,769 npm downloads in the week of 2026-12-03 to 12-09; 17,464 GitHub stars.
- **Shipped games:** **Venge.io**, a multiplayer web FPS. The forum user "commention" wrote on 2021-08-03: "This editor and game itself made with PlayCanvas Engine." The post is in the developer's voice, but I did not confirm the account belongs to the developer. Source: https://forum.playcanvas.com/t/venge-io-map-editor/21308
  - Poki reportedly cites more than 50 million plays of Venge on Poki. This is via a search snippet; I did not open the page. Source: https://poki.com/blog/meet-onrush-studio

### 4.5 Godot 4.x web export

- **Version:**
  - 4.7 was reported stable on 2026-06-18 (secondary source). Source: https://phoronix.com/news/godot-4.7-released
  - 4.8 RC 3 was posted on 2026-12-08: "the imminent stable release". Source: https://godotengine.org/article/release-candidate-godot-4-8-rc-3
  - **Current stable: Godot 4.8, released 2026-12-10.** The download page lists "Godot Engine 4.8" with that date. Sources: https://godotengine.org/download/windows/ and https://godotengine.org/releases/4.8/
  - 4.6 made Jolt the default for new 3D projects: "make Jolt the default physics engine for all new 3D projects". This is via a search snippet; I did not open the page. Source: https://godotengine.org/releases/4.6/
- **Renderer:** WebGL2 only. "Godot 4 can only target WebGL 2.0 (using the Compatibility rendering method)" and "Godot currently does not support WebGPU", per the web export docs (4.8 stable) linked above.
  - The 4.8 release adds Decal support to the Compatibility renderer, "finally provid[ing] a way to render decals on the Web platform". Source: https://godotengine.org/releases/4.8/
- **Threads and isolation:**
  - Single-threaded export has been the default since 4.3, and "is the preferred and now default way to export your games on the Web".
  - Threads require `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, which means "complete cross-origin isolation (meaning no ads, nor third-party integrations on the website hosting your game)".
  - Source: the web export docs above.
- **C#:** "Projects written in C# using Godot 4 currently cannot be exported to the web" (same docs).
- **Other web limits:** the tab pauses when it is in the background, so "networked games can disconnect". Low-level networking is not available; only HTTP, WebSocket client and WebRTC work (same docs).
- **Size:** empty release web builds are about 5.3–6.3 MB for 4.3 to 4.6.2 (JohannesDeml test repo, compression unspecified). Source: https://github.com/JohannesDeml/Godot-Web-LoadingTest
- **Headless:** Godot has a headless server mode, but that is a native binary, not Node. Sharing code with a JS server is not possible.
- **Verdict:** great editor and beginner ergonomics on desktop. The web build is the weak side, for this game:
  - It is WebGL2-only.
  - The download is several MB.
  - Background-tab pausing hurts multiplayer.
  - Threads force isolation headers.
  - I found no data on per-frame CPU cost of the single-threaded wasm on weak laptops (unverified).

### 4.6 Unity 6 Web

- **Version:** the current docs are Unity 6.7 (6000.7, labelled LTS).
- **WebGPU:**
  - "Unity doesn't automatically enable WebGPU, unlike WebGL2."
  - You order the Graphics API list. "If a browser doesn't support that API … Unity tries the next API on the list … as a fallback", so WebGPU first with WebGL2 second gives an automatic fallback.
  - Source: https://docs.unity.com/en-us/engine/current/manual/platform-specific/webgl/develop/graphics/web-gpu/enable
- **WebGPU limitations (6.6 docs):** no dynamic resolution, no async compute and no synchronous GPU readback. Unity "automatically falls back to compatibility mode if a device can't support the core WebGPU specifications". Source: https://docs.unity.com/en-us/engine/6000.6/manual/platform-specific/webgl/develop/graphics/web-gpu/limitations
- **Size:** empty builds are 2.9–3.8 MB with the Built-in RP and 4.5–8.8 MB with URP (Unity 6.0–6.6). Source: https://github.com/JohannesDeml/UnityWebGL-LoadingTest
- **Status not stated:** the 6.7 WebGPU pages do not say whether WebGPU is experimental or production-ready.
- **Load time:** I found no first-party Unity load-time figure.
- **Threads:** native multithreading needs SharedArrayBuffer, which means COOP/COEP headers and a secure context. This is via a search snippet; I did not open the page. Source: https://docs.unity.com/en-us/engine/6000.6/manual/platform-specific/webgl/develop/web-multithreading/intro
- **Verdict:** a heavy runtime and a C# toolchain. It is mature, and many web racing games use it, but I did not verify any specific ones. For example, the Smash Karts → Unity attribution comes from a third-party site only, so it is unverified. Source: https://shapes.inc/fandom/smash-karts

### 4.7 Bevy

- **Version:** 0.20 was released on 2026-10-08. Source: https://bevy.org/news/
- **Backend choice:** made at build time through Cargo features. In the 0.16 feature docs, `webgpu` "will override the `webgl2` feature and you won't be able to run Wasm builds with WebGL2, only with WebGPU". The 0.17.x feature list shows `webgl2` on by default. This is via a search snippet; I did not open the pages, and I did not check whether 0.20 changed it. Sources: https://docs.rs/crate/bevy/0.16.0/source/docs/cargo_features.md and https://docs.rs/crate/bevy/0.17.3/features
  - So getting both would mean two builds plus your own loader-side detection. This is my inference; I did not check newer versions.
- **Wasm size:** I found no official figure (unverified).
- **Verdict:** Rust with an ECS is a big ask for a solo beginner, and I verified no stable visual editor.

### 4.8 Needle Engine (brief)

- Built on three.js, with Unity and Blender export.
- npm `latest` is 6.0.0-alpha.7 and `stable` is 5.1.16 (npm dist-tags).
- "Commercial use of Needle Engine requires a valid license." Source: https://engine.needle.tools/docs/faq.html
- About 9k npm downloads a week.
- Only worth it if you already author in Unity or Blender. Otherwise it adds licence cost on top of three.js.

### 4.9 Wonderland Engine (brief)

- Version 1.6.1, published 2026-04-23 (npm `@wonderlandengine/api`).
- WebGL2 with a wasm runtime, its own editor, and a WebXR focus. Its site claims it "Renders tens of thousands of objects in less than 10 draw calls" (vendor claim).
- Licence: free up to $120,000 a year in revenue, then a 10% royalty. This came from a Netlify staging mirror, so verify it on the official site. Sources: https://feature-showcase-smoke-alarm-xr--wonderlandengine.netlify.app/royalty and https://feature-showcase-smoke-alarm-xr--wonderlandengine.netlify.app/about/features
- About 6k npm downloads a week: a small community.

---

## 5. CPU cost per frame and per draw call (criterion 2)

- **No independent cross-engine CPU benchmark found.** I searched and found none that compares three.js, Babylon, PlayCanvas, Godot web and Unity web per draw call on an integrated-GPU laptop. Treat any such claim as unverified.
- **What the platform guidance says** (Chrome's large-scene rendering guide):
  - "In WebGL 2, every object is a separate draw call that JavaScript issues and the browser validates again on every frame."
  - "an instanced draw is one call in both APIs, and the GPU does the same work". For identical meshes, WebGPU isn't faster.
  - WebGPU render bundles help when you have *many distinct* draws.
  - "The `WEBGL_multi_draw` extension, where available, draws several ranges with one call."
  - Source: https://developer.chrome.com/docs/modern-web-guidance/guides/performance/large-scene-rendering.md.txt
- **What that means for KinDrive:**
  - 60–100 traffic cars are a handful of car models, so they become a handful of `InstancedMesh` draws, or one `BatchedMesh` per material.
  - The road and scenery are streamed chunks, merged per material.
  - That keeps draw calls low (my estimate is under about 150), whatever the engine.
  - WebGPU's CPU advantage mostly does not apply. The CPU budget then goes to physics and JS game logic, which favours a lean engine and a single, carefully chosen physics wasm.
- **Engine-specific features:**
  - Babylon snapshot rendering is WebGPU-only (section 4.3).
  - R3F claims "no overhead" (section 4.2, their claim).

---

## 5b. Cross-origin isolation (COOP/COEP, SharedArrayBuffer) (criterion 6)

**The browser rule.** SharedArrayBuffer, which wasm threads need, is only available on cross-origin-isolated pages. That requires `Cross-Origin-Opener-Policy: same-origin` plus `Cross-Origin-Embedder-Policy: require-corp` or `credentialless`. Sources: https://developer.mozilla.org/docs/Web/HTTP/Reference/Headers/Cross-Origin-Embedder-Policy and https://developer.chrome.com/blog/enabling-shared-array-buffer (via search snippets).

**Which engines need it:**
- **No:** three.js, Babylon (with Havok) and PlayCanvas. Their 0.187.0, 9.39.0 / 1.3.14 and 2.24.4 builds contain no `SharedArrayBuffer` or `crossOriginIsolated` references (my grep). Rapier's 0.21.0 compat build has none either.
- **Only with threads on:**
  - **Godot:** threads need COOP/COEP, which means "complete cross-origin isolation (meaning no ads, nor third-party integrations on the website hosting your game)". The default single-threaded export avoids this. Source: https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html
  - **Unity:** native multithreading needs the same headers (section 4.6).

**What turning it on breaks, from itch.io staff** (https://itch.io/t/2025776/experimental-sharedarraybuffer-support, topic dated 2022-04-02, with later staff updates shown only as relative dates):
- **Opt-in:** it is a checkbox, "SharedArrayBuffer support", under Embed Options → Frame Options. Games are served from `html.itch.zone`.
- **Partial support:** the project page uses `Cross-Origin-Embedder-Policy: credentialless`, which staff called "a compromise". A later staff update says a separate window is no longer needed for Firefox, but "It's still required for Safari."
- **What breaks:** cross-domain requests "will fail by default". "any iframe embeds will not work" (for example YouTube in comments), and "every iframe on the page must participate in the same security headers", so widgets such as a Steam wishlist embed won't load.

**What this means for KinDrive:** stay single-threaded on the main thread, with optional plain Web Workers. Workers with `postMessage` do not need SharedArrayBuffer. That avoids all of the above.

---

## 6. Comparison table

| | three.js r187 | Babylon.js 9.39 | PlayCanvas 2.24 | Godot 4.8 web | Unity 6.7 Web | Bevy 0.20 |
|---|---|---|---|---|---|---|
| Engine download (gzip) | **133–185 KiB** WebGL; 219–268 KiB WebGPU (mine) | 314 KiB min, about 633 KiB with glTF, plus lazy shaders (mine) | 531 KiB (upper bound, `Application`) to 736 KiB full (mine) | about 5.3–6.3 MB empty (3rd-party) | about 2.9–8.8 MB empty (3rd-party) | unverified |
| Has a WebGL2 path (none tested on a UHD 620 here) | yes (`WebGLRenderer`, recommended for WebGL2 apps) | yes | yes | yes (only option) | yes (default) | yes (webgl2 build) |
| WebGPU + auto fallback to WebGL2 | yes in `WebGPURenderer` (experimental) | yes via `EngineFactory.CreateAsync` (WebGPU, then WebGL, then Null) | yes, automatic | no WebGPU | yes if WebGL2 kept in list | separate builds |
| Instancing / batching | InstancedMesh, BatchedMesh (multi-draw with fallback) | thin instances (`thinInstanceAdd` in core 9.39.0) | `setInstancing`, `BatchManager` (in 2.24.4 build) | MultiMesh (not researched) | GPU instancing (not researched) | yes (not researched) |
| KTX2 / meshopt / Draco / LOD | all yes (package files) | all yes (package files) | all yes (package grep) | not researched | not researched | not researched |
| Needs COOP/COEP? | no | no | no | only with threads | only with threads | not researched |
| Headless Node | yes for scene/math (tested) | `NullEngine` documented | `NullGraphicsDevice` exists (untested) | no (native headless only) | no | no |
| Physics | bring your own (Rapier, Ammo, etc.) | Havok plugin (official) | Ammo integration (not researched) | Jolt default since 4.6 | built-in (not researched) | third-party crates (not researched) |
| Editor | none (code) | Babylon Editor and Inspector v2 (9.0 blog: https://blogs.windows.com/windowsdeveloper/2026/03/30/part-2-babylon-js-9-0-tooling-updates-and-new-geospatial-features/) | full web editor (private projects paid) | full editor | full editor | none verified |
| Beginner ergonomics | huge community; you assemble the pieces | batteries included, good docs | editor-driven, smaller community | excellent editor, but web is second-class | big ecosystem, heavy web build | Rust + ECS, steep |
| Community (npm/wk; GitHub stars) | 41.7M; 120.9k | 473k; 26.6k | 214k; 17.5k | n/a; 121.9k | n/a | n/a; 50.4k |
| Verified shipped web games | PolyTrack (dev statement); Slow Roads (likely) | Babylon showcase incl. Shell Shockers | Venge.io (dev statement) | not researched | not verified | not researched |

---

## 7. Recommendation

**three.js r187, vanilla TypeScript, `WebGLRenderer` first.**

Why:
1. **Smallest engine download** of the serious options: about 185 KiB gzip including glTF, KTX2 and meshopt (my measurement). That is roughly 3.4 times smaller than the Babylon equivalent's static chunks and up to 2.9 times smaller than PlayCanvas's `Application`-based minimal scene (an upper bound). It leaves the load-time budget for car assets and the physics wasm.
2. **The WebGL2 floor is first-class.** three.js's own manual calls `WebGLRenderer` "the recommended choice for pure WebGL 2 applications" and says WebGPURenderer is "still in an experimental state". With UHD 620 as a hard floor, the stable renderer is the low-risk choice.
3. **WebGPU wins little for this scene.** Instanced draws cost the same in both APIs (Chrome guide), and traffic plus road chunks instance and batch well.
4. **No COOP/COEP needed** (grep of the builds). You can embed it on itch.io without the opt-in SharedArrayBuffer mode, and third-party iframes (YouTube, a Steam wishlist widget) keep working on your own page (section 5b). Babylon and PlayCanvas share this property. Godot and Unity lose it only if you turn threads on.
5. **The simulation code can run in Node** (tested), which helps if a host or server ever simulates anything.
6. **The biggest community and proven driving games:** PolyTrack (three.js + Ammo.js, developer statement) and probably Slow Roads.

**Runner-up: Babylon.js 9.x.** It wins if you would rather not assemble physics, an inspector and server tooling yourself:
- an official Havok plugin;
- a documented `NullEngine` server mode;
- `EngineFactory.CreateAsync` for automatic WebGPU-to-WebGL selection;
- one vendor-maintained stack.

The cost is about 2.4–3.4 times more engine JS (314 vs 133 KiB minimal; 633 vs 185 KiB with glTF). **PlayCanvas** is the pick if you want a visual web editor and automatic WebGPU-to-WebGL2 fallback built in. It had the largest measured JS of the three, though that figure is an upper bound.

**Migration path:** keep to the built-in PBR or Lambert materials, avoid `ShaderMaterial`, `onBeforeCompile` and `EffectComposer` in v1, and run a UHD 620 spike with 100 instanced cars. Measure four configurations:
- `WebGLRenderer`;
- `WebGPURenderer` on its WebGPU backend;
- `WebGPURenderer` with `forceWebGL`;
- all on Chrome and Edge.

Switch to `WebGPURenderer` only if it matches or beats `WebGLRenderer` on that machine.

---

## 8. Open risks

1. **No CPU benchmark exists for these engines on a UHD 620 class laptop.** Mitigation: a day-1 spike measuring frame time, main-thread JS time and draw calls.
2. **WebGPURenderer's WebGL fallback is experimental** (maintainer statement). One user report says it is slower in Chrome. Don't depend on it for the floor device.
3. **WebGPU on UHD 620 is uncertain.** Nothing in Chromium's source blocklist targets Intel D3D12, but the live config can differ, the D3D12 feature level depends on the driver and OS, and Firefox's behaviour on that GPU is unverified.
4. **three.js is moving its feature work to WebGPURenderer and TSL.** Future effects may land there first. Expect a migration at some point.
5. **Physics wasm dominates the download.** Rapier 0.21.0 is 1.1 MB gzip; Havok is 0.65 MB. Engine choice matters less than physics choice for load time, and that belongs in the physics research thread.
6. **Some game attributions are unverified.** Slow Roads' three.js attribution comes from a pages.dev host; Krunker's is community-sourced. The Wonderland licence terms came from a staging mirror. Several secondary claims are tagged "via search snippet, page not opened".

---

## 9. Measurement reproducibility

- Scripts and entry files are in my scratchpad (session-temporary): `C:\Users\armaa\AppData\Local\Temp\claude\00b532230e728499\158c56e5-a977-46f7-8beb-de54a715bcf5\scratchpad\tools\measure.cjs` (non-split sizes) and `C:\Users\armaa\AppData\Local\Temp\claude\00b532230e728499\158c56e5-a977-46f7-8beb-de54a715bcf5\scratchpad\tools\measure5.cjs` (the Babylon static and lazy split used in the table). Entries are in `C:\Users\armaa\AppData\Local\Temp\claude\00b532230e728499\158c56e5-a977-46f7-8beb-de54a715bcf5\scratchpad\entries\`. `measure2.cjs` misreported Babylon's initial size, so do not use it for Babylon.
- To rerun: `npm pack three@0.187.0 playcanvas@2.24.4 @babylonjs/core@9.39.0 @babylonjs/loaders@9.39.0`, extract the tarballs into a `modules/` folder, and bundle the entry files with esbuild as described in section 2.
