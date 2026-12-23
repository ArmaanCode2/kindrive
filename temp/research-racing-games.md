# What 35 browser driving games do (read 2026-12-23)

Most popular: Drive Mad (Poki, 18.1M US plays in 12 months, 4.1M votes); highway traffic: Racing Limits (CrazyGames, 3.45M votes), Traffic Rider (1.7M), Mr. Racer (0.6M);
online with friends: Smash Karts (573 s per play, 73% above the average car game, 3 s respawn). Slow Roads: Steam 95% of 1,473; no failure, generated scenery.
Why, as far as sources say: goal clear at once, physics that surprise, failing is part of the fun, quick restart (Poki on Drive Mad), real people (Smash Karts).

Shared by most of the 35: arrow keys or WASD (26), unlock or upgrade cars (about 20), switchable camera (14), instant reset (12), boost (11), playing with others (10),
quality settings (7); 4 of 5 highway games pay for close passes.

Feeling of speed (with sources)
- Too wide roads kill it: Burnout 3 roads were 2x real width, so cars had to be twice as fast; 10% more real speed felt like 50% with the right view (blog.playstation.com, Burnout 3).
- View widens with speed; the camera falls back with speed (HexGL: 10 units, up to +10, eased).
- Things as close to the road's edge as possible, low things overhead; stains and skid marks on the asphalt (Shawn Hargreaves, MotoGP).
- Motion blur: no effect on felt speed or enjoyment (MIT study). Skip it.
Traffic: 4 lanes is the norm; NPCs blink, move over gradually and show brake lights (Traffic Racer). Complaint: cars side by side that leave no gap.
Crashes: every one different, shots of at most 8 s, the camera checks what is in the way, weight instead of bounce (Fuse Games, ex-Criterion). The driver flies only on hard hits.
Load size: one Poki game went from 40 MB to 6 MB and 29.5 s to 3.7 s; players who started rose from 50% to 72%.

Kept for KinDrive: narrower road, fewer lanes, posts and rails at the edge, stains, view and camera that react to speed, blinking NPCs that leave gaps, crash shots that vary,
ejection on hard hits only. For Phase 8 or later: close-pass points and combos, short group challenges, boost, unlocks, sound.

# How big teams keep browser games fast and good looking (read 2026-12-23)

Already in KinDrive: instancing, pools, streaming ahead, shader warm-up, adaptive resolution. Not worth it: BatchedMesh, compressed textures (ours are made in code),
OffscreenCanvas and physics in a worker (large rewrite, CPU within budget), impostor trees (20-30 opaque triangles do the job).

What we take over, by gain per cost ([E] = own estimate, measure first)
1. Glass: opacity rises with the angle (fresnel), dark border. Today its reflections are cut to 38%.
2. Chase camera: today it trails by speed / 9 (3 m at 100 km/h, 6 m at 200) and widens only 2.8 degrees at 100. Aim: at most 1 m, 1.5-1.6 m high, 8-10 degrees wider by 130 km/h, look into the bend.
3. Crash camera: trails a body at 25 m/s by 5 m; add the body's speed.
4. Ragdoll (pull / damp): tense 160/25, loose 40/12.6, limp 10/6.3 towards a relaxed lying pose instead of the seated one; spin at most 2.5-3 rad/s; masses torso 22, upper arm 3.5.
5. Shadow under a car in the shape of a car. 6. Paint: metallic layer under the clear coat, fresnel 0.04 + 0.96 x^5, a tree line and the road in the reflections, flake within 15 m.
7. Cracks: one map with crack line, tilt per piece and distance from the hit; moved by the crash's seed, growing in 0.1 s; a hole the size of a body.
8. Trees: within 40 m of the road and 100 m ahead 500-800 triangles, to 250 m 50-90, beyond 20-30, all from the same clumps. Tree of 6.5 m: 56 px at 100 m, 14 px at 400 m.
9. Hero cars 12-20k triangles on High, 6-10k on Mid (the old ones have about 1.5k); traffic 2.5-4k within 40 m; more detail at the rear.
10. Shade baked per vertex. 11. Bends of 300-400 m. 12. Body roll and pitch shown 1.5x. 13. Lamp housing, reflector, lens. 14. Rapier with its own wasm file (0.4 MB less; ask the owner).
Never refresh an environment map while driving (three.js: about 38M texture reads).
Main sources: web.dev Slow Roads case study, Unity and PlayCanvas WebGL guides, MDN WebGL best practices, Filament, three.js car example, BeamNG glass textures, Jolt motor settings, CrazyGames and Poki requirements.
