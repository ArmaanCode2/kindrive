# KinDrive graphics study (read-only; nothing in the repo was changed)

**How sure this is**
- Code facts and pictures: read directly.
- Light formulas: checked by numbers with a small script.
- Every "est." ms: my guess from operation counts, low confidence. **Nothing was measured on a graphics card.**
- Sun angles: worked out from `atmosphere.ts` and `conditions.ts`.

## 1. What it draws today, and the room left
Order in `game.ts`: wet-road mirror (`reflection.ts`), rear mirror (seat view only), world into an R11G11B10 target with MSAA (2 on Mid, 4 on High), cockpit into a second target, bloom (5 levels from half size), last pass. Low draws straight to the canvas.

All light is patched into Lambert in `worldShading.ts`. Fog is mixed in before the tone curve, in `tone.ts` (`opaque_fragment`). **The targets have no readable depth** (`resolveDepthBuffer: false`, no depth texture, no alpha), so everything below works without depth.

| Tier | Worst p90 in PROGRESS.md | Limit | Room |
|---|---|---|---|
| Low, AMD | 4.0 ms (seat) | 5 | treat as 0 |
| Mid, AMD | 8.0 ms (seat, storm night, forest) | 11 | about 3 |
| High, RTX, 7 friends | 8.6 ms (seat) | 11 | about 2.4 |

Scripts: `main` is 179 of 215 kB gzip in the `dist` on disk (its age not checked). All of this adds an estimated 5 to 8 kB, and race needs some too. No new pictures are needed.

## 2. What looks weakest, in the order a player notices it
1. **The road.** It fills the lower half of the picture and looks like blue-black matte plastic. The base colour `#47494d` is albedo 0.06 to 0.07 (fresh tar), and dry asphalt has no shine at all.
2. **Flat daylight.** The sun is never in the picture in the picked morning, day or evening: it stands 63° right, 122° right and 58° left. Half the picture is 46° wide standing, 55° at speed. The evening sun is only 2.5° high, behind the hills, and its shadow map is off (`SHADOW_LOW` 0.1, dirY 0.043).
3. **Meadow and hills.** Smooth green plastic. Trees more than 22 m from the car throw no shadow, so the land looks empty.
4. **Car paint.** One even red. Reflections do not move with the car.
5. **Air.** Fog is one grey. Lamps and headlights have halos but no light in the air. Rain at night is already the best-looking weather.
6. **Red rock.** Dark slanting smears, worst at night.
7. **Town windows** are flat bright rectangles. **Trees** are lumpy and very yellow.
8. **Menu camera** is a slow sine swing, and the run starts with a hard cut.

At speed the edge blur smears the near roadside, so fine grass detail there would not be seen.

## 3. Plumbing first (part of round 1)
- `patchSurface` does not know the tier. Add a compile-time define `KD_FINE` (Mid, High), set in `applyTierWith` with `needsUpdate`. Carry it in `withShadersOf` (`quality.ts`), or a step down mid-drive recompiles.
- Add uniform `kdRoadY` (road height at the camera). `KD_HEIGHT` and `rain.ts` guess it as `cameraPosition.y - 1.6`, which is wrong for any high camera.
- New scales along the road go into `GROUND_SCALES` (whole turns per 1000 m), at most about 3 per metre (0.125 texel error at 2 km).
- No `pow` of a possibly negative number. Take derivatives outside branches. New meshes get `userData.warm`; warm new full-screen passes too.
- Raise `VERSION` in `graphicsCheck.ts` once at the end.
- Materials are drawn again in the High road mirror and the rear mirror, so every cost counts more than once there.

## 4. Ranked changes

**1. Put the sun in the picture.** All tiers, 0 ms.
- `lightOf` in `atmosphere.ts`: sunrise azimuth -55 to -18, sunset -308 to -350.
- `HOURS.evening` in `conditions.ts`: 19.1 to 18.7.
- Result: morning 32° right at 12° high, evening 31° left at 7° high.
- `scene.ts`: `SHADOW_LOW` 0.05, `SHADOW_FULL` 0.14, or evening shadows have only 16 % strength.
- *Risk:* long shadows get coarse (about 34 cm per texel on Mid, 17 on High). The sun turns 21 % faster, so `atmosphere.test.ts:48` (jump over 0.05) may need a look. Old and new builds show different evenings.
- *Judge:* clear-morning and clear-evening, both views, canyon and forest.

**2. Dry asphalt that looks used.**
- `roadTexture.ts`: base `#47494d` to about `#5c5b59` (albedo 0.11), grain values up by 20. Costs nothing.
- `FRAGMENT_LIGHT`, `KD_ROAD`, before the wet part. `kdWorn` = two soft tracks at ±0.85 m from the lane middle:
```glsl
float f = 1.0 - clamp( dot( kdN, kdV ), 0.0, 1.0 ); f *= f; f *= f;
vec3 r = reflect( -kdV, kdN ); float s = max( dot( r, kdSunDir ), 0.0 );
outgoingLight += ( 1.0 - kdWet ) * f * ( 0.10 + 0.10 * kdWorn )
  * ( kdSkyAt( r ) + kdSun * ( kdDisc * 1.6 * pow( s, 10.0 ) ) );
```
- `KD_FINE`: one sample `texture2D( kdNoise, vKdLane * 2.9 )` for stones: colour ±18 %, normal ±0.12, faded out from 3 to 22 m.
- *Cost:* Low about 20 operations (use `kdSkyLow` instead of `kdSkyAt`); Mid est. 0.15 to 0.3 ms.
- *Risk:* lamps light a paler road, so night gets brighter: lower the 2.3 in `kdLampColor`. Raise wet darkening from 0.42 to about 0.55 to keep the rain look. Shimmer far away.
- *Judge:* clear-day, clear-evening, storm-night, chase.

**3. Air with the sun's colour, and mist in the valleys.** `tone.ts`, inside `opaque_fragment`, only under a define that `patchSurface` sets (other materials lack the uniforms). `vKdWorld` is already there, so no new varying.
```glsl
vec3 w = vKdWorld - cameraPosition; float t = length( w ); vec3 d = w / t;
float x = clamp( w.y * kdMist.y, -8.0, 8.0 );      // kdMist: density, 1/height, base
float thick = kdMist.x * exp( -clamp( ( cameraPosition.y - kdMist.z ) * kdMist.y, -2.0, 8.0 ) )
  * t * ( abs( x ) > 1e-3 ? ( 1.0 - exp( -x ) ) / x : 1.0 - 0.5 * x );
float share = 1.0 - exp( -min( thick, 8.0 ) ) * ( 1.0 - smoothstep( fogNear, fogFar, vFogDepth ) );
float s = max( dot( d, kdSunDir ), 0.0 ); s *= s; s *= s; float s16 = s * s; s16 *= s16;
vec3 air = fogColor + kdSun * ( kdDisc * ( 0.10 * s + 0.22 * s16 ) );
```
- Start: density 0.0004 clear, 0.0015 low sun, 0.006 fog; 1/height 0.12; base `kdRoadY - 2`, eased. Work it out in `lightOf`, so everybody sees the same.
- The old smoothstep stays: it hides the end of the road.
- The same sun term must go into `sky.ts` (`kdFog`, `kdHaze`, ridges) and `sea.ts`. `glows`, `puffs`, `skids` and `groundShadows` fade with `fogNear/fogFar` only: check them in fog.
- *Cost:* Low gets only the sun term (about 8 operations); Mid est. 0.15 to 0.3 ms.
- *Risk:* a seam between land and sky; banding (the last pass dithers, Low does not).
- *Judge:* fog-day, clear-morning, coast and forest.

**4. Cloud shadows drifting over the land.** All tiers, about 0 ms.
- One noise read **per vertex** in `VERTEX`: `textureLod( kdNoise, vKdWorld.zx * 0.002 + kdDrift * 8.0, 2.0 ).r`, as a varying `kdSunny` from 0.45 to 1.
- In the fragment, before `#include <aomap_fragment>`: `reflectedLight.directDiffuse *= kdSunny`. The sun terms of items 2 and 8 take it too.
- *Risk:* 5 m rows are fine, the outermost land points are 130 m apart. Too strong looks like dirt.
- *Judge:* clear-day, meadow and coast, from `wide`.

**5. Land with shape.** `KD_DECOR`, reusing `kdBig`, `kdMid`, `kdFine`: no new samples.
- Tilt the normal by `( kdMid.gb - 0.5 ) * 0.5`, more under a low sun.
- Fields: hashed cells of 125 m (whole per km), edges bent by `kdBig`, ±15 % colour, mowing stripes in some.
- Grass glows against the sun: `diffuse * kdSun * 0.25 * pow( max( -dot( kdV, kdSunDir ), 0.0 ), 3.0 )`.
- *Cost:* est. 0.05 to 0.15 ms on Mid; Low gets fields only.
- *Judge:* clear-evening, meadow.

**6. Sun shafts.** Mid and High. Needs item 1. New `shafts.ts`, called from `Picture.finish`.
- Quarter size: 1 mask pass (4 reads), 2 radial blur passes of 8 reads (64 in effect: fine step first, then coarse), 1 read in the last pass. Two targets, about 1 MB at 1080p.
- Mask: `min( max( c - 0.8, 0.0 ), 4.0 )`, **only within 0.45 of the sun on screen**, or lamps and white trucks throw rays. Reach 0.7 of the way, strength 0.5 x `disc` x more in mist.
- `game.ts` projects the sun the way `aimRush` projects its point. Fade to 0 as it leaves the frame, and behind the camera. Skip the passes at 0.
- *Cost:* est. 0.15 to 0.35 ms on Mid, only when the sun shows.
- *Risk:* flicker when a tree leaves the edge.
- *Judge:* clear-morning in the forest, bridge near 1400 m, seat view (pillars cut the rays).

**7. Light of lamps and headlights in the air.** Mid and High, in rain, fog and storm at night (roughly 1 play minute in 8). Same place as item 3, after the fog, and in `sky.ts` with t = 2000.
- `RoadLights.lamps` writes the nearest posts into `uniform vec4 kdPosts[4]` (High 6).
- Closed form for a lamp shining down as cos (0.001 % error here):
```glsl
float kdLampAir( vec3 lamp, float soft, vec3 r, float t ) {
  vec3 q = cameraPosition - lamp; float from = 0.0, to = t;
  if ( q.y > 0.0 ) { if ( r.y > -1e-4 ) return 0.0; from = -q.y / r.y; }
  else if ( r.y > 1e-4 ) to = min( t, -q.y / r.y );
  if ( to <= from ) return 0.0;
  float b = dot( q, r ), h = dot( q, q ) - b * b + soft * soft, v = q.y - b * r.y, u0 = from + b, u1 = to + b;
  return max( ( r.y - v * u1 / h ) * inversesqrt( u1 * u1 + h ) - ( r.y - v * u0 / h ) * inversesqrt( u0 * u0 + h ), 0.0 );
}
```
- `soft` 0.5. Work out both arms of the nearest post; for the others one lamp with `soft` 1.6, counted twice (2.4 % mean error, but far off close to the lamp).
- Own beam: samples placed evenly by angle as seen from the light, 4 on Mid, 6 on High, with interleaved noise (6 samples: mean error 0.04 %, worst 2.8 %, on a similar soft cone).
- Strength about 0.35 x (fog + 0.5 x rain). Put it behind `if ( kdAirLit > 0.0 )`, and set it to 0 while the road mirror and rear mirror draw. Leave it out on glass.
- Other cars keep their halos, which already grow in fog.
- *Cost:* the dearest item, est. 0.5 to 1.0 ms on Mid. **Measure first; drop to 2 posts if needed.**
- *Judge:* fog-night, storm-night, both views, a truck between you and a lamp.

**8. Paint that shows the world going by.** `kdAround` and the `KD_PAINT` part.
- Replace the fixed sine tree line by one noise read that slides with `vKdWorld.z * 0.01`. Add one read for the sky's clouds on smooth parts.
- Deeper base: plain light x (1 - 0.85 x metal) instead of 0.72, edge colour 0.32 instead of 0.5.
- Flakes: a pixel is about 4 to 6 mm in chase and menu, so real flakes cannot be seen. Only in menu and lobby on High: oversized cells from `kdNoise.a` (its smaller versions average out by themselves).
- *Cost:* 2 reads on car pixels, est. 0.05 to 0.2 ms; not on Low.
- *Risk:* sparkling at 200 km/h.
- *Judge:* chase at 100 km/h as a series of frames; menu.

**9. Car on show and start shot.** `cameras.ts` plus new `filmCamera.ts`, 0 ms.
- Menu: one slow dolly (angle 0.6 to 0.95, height 0.45 to 1.1 m, field of view 30 to 36), with smooth noise at 0.35, 0.9 and 2.1 Hz, 0.25° and 8 mm.
- Start: from there round the car into the chase view, no cut. Reuse the "round it, not through it" blend of `CrashCamera`. 1.4 s, in a room inside the countdown; solo 1.1 s, cut to 0.35 s as soon as the player steers.
- Spring for all of it: `y = 1.386 / half; j0 = x - goal; j1 = v + j0*y; e = exp( -y*dt ); x = e*( j0 + j1*dt ) + goal; v = e*( v - j1*y*dt )`.

**10. Trackside cameras** for spectators, and the race finish later.
- Stands 70 to 110 m ahead, just outside the rail, 0.8 to 3 m high. Follows with half-life 0.18 s and some lead. Field of view keeps the car the same size (14 to 50°). Next post when the car is 35 m past. `CrashSurroundings.clear` checks the view.
- **Breaks today:** `camVel` (rain streaks) and `aimRush` use the car's speed, so both are wrong for a standing camera. Also needs `kdRoadY`. Check car detail and road streaming by distance.

**11. Calmer driving camera.** 0 ms.
- `buffet` runs at 10 to 18 Hz and the crash shake up to 20 Hz; at Low's 30 fps that turns into jitter. Move both to 4 to 8 Hz.
- `pull` on the spring (half-life 0.15 s). Lean at most 0.6° into bends. A close pass gives a nudge of 2 cm and 0.25° (`game.ts:2057`).
- One slider "camera movement" 0 to 100 %; `rig.steady` switches all of it off.

**12. Colour grading.** Last pass, Mid and High, under 0.05 ms: slightly cool shadows, warm highlights, saturation +8 %, set by `lightOf`. Do it last, or it hides faults.

**13. Rock without smears.** `kdSplit` uses `kdG.x * 0.05`, which slants the cracks on a slope. Take that term out, contrast 0.45 to 0.25, line width 0.035 to 0.015. All tiers, 0 ms. *Judge:* canyon, clear-day and clear-night.

**14. Rooms behind town windows.** `KD_TOWN`, `KD_FINE`: replace `kdRoom` by a ray into a box 3 m deep, no picture reads. Est. 0.05 to 0.2 ms, town only (a fifth of the road).

**Sum, Mid, est.:** storm night 1.5 to 2.1 ms of 3; evening 1 to 1.5. High 0.6 to 1.2 of 2.4. If it does not fit, drop 14, then posts in 7, then clouds in 8. **Low:** if it moves by more than 0.1 ms, compile the new term out.

## 5. Rounds

| Round | Person A (light, surfaces) | Person B (camera) |
|---|---|---|
| 1 | Plumbing, 1, 2, 3, 4: `worldShading`, `tone`, `sky`, `atmosphere`, `scene`, `roadTexture`, `sea`, `quality`, `conditions` | 9, 11: `cameras`, new `filmCamera`, camera tests |
| 2 | 6, 7: new `shafts`, `picture`, `roadLights`, `tone`, `sky`, `reflection`, `mirror` | 10: camera files, `rain` |
| 3 | 5, 8, 13, 14 (all in `worldShading`, so one person) | The slider and its settings |
| 4 | 12, repairs, one measuring round, `VERSION` | Race finish shot, after race is merged |

`game.ts` is the shared file: give it one owner per round (B in 1, A in 2). Branch `race` touches no drawing file so far, but will need `game.ts`.

## 6. Render and improve
- **Same pictures each round:** `p7shots.mjs`, seed 1, `AT=450,1400,1500,2200,3900,4950` (meadow, bridge, forest, coast, canyon, town), skies clear-day, clear-morning, clear-evening, fog-day, storm-night, chase and cockpit, High; then a short set on Mid and Low. Morning and evening pictures are the main proof.
- **Pin the time:** clouds and traffic run with the clock, so before and after differ. Set run time through `EVAL` (not tried).
- Movement needs a series of frames, not one picture (`p7crash.mjs` does this).
- **Speed once per round:** `p7perf.mjs` with `UNCAPPED=1` at the same `AT`, storm-night and clear-evening, AMD and RTX.
- Each round: write down the three worst things, fix those, compare side by side. **Stop** when a round improves fewer than 2 of the pictures.

## 7. Not worth doing
| Idea | Why |
|---|---|
| Marching the shadow map for shafts | It covers 22 m around the car |
| Ray marching at half size with depth-aware enlarging | Needs readable depth: an extra resolve and memory traffic on the AMD chip |
| Epipolar sampling, froxels | Far too much for one sun and a row of lamps |
| Light cones as meshes | Wrong behind a truck; the camera is inside one at nearly every lamp |
| Parallax on the road | Invisible at speed |
| Triplanar everywhere, 4 to 9 reads against repetition | The noise already hides it; rock at most two directions |
| Real flakes while driving | Smaller than a pixel |
| Depth of field, slow motion | Needs depth; a room has one clock |
| More crash camera | Already the best camera in the game |

## Sources
The web pages were read as condensed summaries; the code above is mine, not quoted.
- [Fog](https://iquilezles.org/articles/fog/), [texture repetition](https://iquilezles.org/articles/texturerepetition/), [biplanar mapping](https://iquilezles.org/articles/biplanar/) (Inigo Quilez)
- [Light shafts, GPU Gems 3 ch. 13](https://developer.nvidia.com/gpugems/gpugems3/part-ii-light-and-shadows/chapter-13-volumetric-light-scattering-post-process)
- [Wet surfaces (Lagarde)](https://seblagarde.wordpress.com/2013/04/14/water-drop-3b-physically-based-wet-surfaces/)
- [Springs (Holden)](https://theorangeduck.com/page/spring-roll-call), [Juicing Your Cameras With Math (GDC)](https://gdcvault.com/play/1023146/Math-for-Game-Programmers-Juicing) (only write-ups about it seen)
- [Motion comfort, Xbox guideline 117](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/117)
- [Single scattering, Sun 2005](https://www.cs.columbia.edu/%7ebosun/sig05.htm) (background only; the lamp formula is my own derivation)
- Trackside cameras, sampling by angle and window rooms: from general knowledge, no source fetched.
