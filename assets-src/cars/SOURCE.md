# Car models

From the "Free Low Poly Vehicles Pack" by Rgsdev, https://opengameart.org/content/free-low-poly-vehicles-pack
(downloaded 2026-12-22, licence shown there and in the pack: CC0, public domain, free for any use, credit not required).

The files are unchanged; `Truck.fbx` is the pack's `Truck with trailer.fbx`. They are not part of the game:
`node tools/models/bakeCars.mjs` turns them into `src/render/models/carData.ts`.

# Detailed cars (the players' three, and hatchbacks, sedans and coupes in the traffic)

These files are not in the repository (40 MB). `node tools/models/bakeHeroes.mjs <folder> <meshoptimizer/index.js>` turns them into
`src/render/models/heroData.ts`: fitted to the game's size, sorted into materials, simplified (meshoptimizer 1.x, `npm i meshoptimizer`
anywhere; it is not part of the game) and shaded. Names and logos on the models are left out.

| File in the folder | Model | By | Licence |
|---|---|---|---|
| `004k.glb` (sports car) | "Car Concept", glTF Sample Assets, https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept | Eric Chadwick, (c) 2024 Darmstadt Graphics Group GmbH, after "Concept Car 004" by Unity Fan | CC BY 4.0 |
| `002.glb` (sedan) | "Concept Car 002 - public domain", https://sketchfab.com/3d-models/090898c41395478d9dc4dea261944581 | Unity Fan (unityfan777) | CC BY 4.0 |
| `040.glb` (hatchback) | "Concept Car 040 - public domain", https://sketchfab.com/3d-models/9363e93183274ea1bad403ea6fe3ee79 | Unity Fan (unityfan777) | CC BY 4.0 |
| `seat.glb` | "Car Seat Complete V1", https://sketchfab.com/3d-models/a1c78603995e4aa7b858bbceb4e0f3a1 | MBanzhoff | CC BY 4.0 |
| `wheel.glb` | "Steering Wheel Highpoly", https://sketchfab.com/3d-models/ea72d397b4f840dca46c14adb5399a3f | bhaskar.baachi | CC BY 4.0 |

The four from Sketchfab came through Objaverse (https://huggingface.co/datasets/allenai/objaverse), whose records give the licence.
Changed by us: size and proportions, materials, number of triangles; parts left out (logos, interior of the coupe, covers in the arches).
