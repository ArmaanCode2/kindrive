# Car models

The players' three cars, and the hatchbacks, sedans, coupes, crossovers and taxis in the traffic. (Vans, trucks, buses, off-roaders and pickups are
shaped in code: `src/render/vehicles.ts`.)

These files are not in the repository (40 MB). `node tools/models/bakeHeroes.mjs <folder> <meshoptimizer/index.js>` turns them into
`src/render/models/heroData.ts`: fitted to the game's size, sorted into materials, simplified (meshoptimizer 1.x, `npm i meshoptimizer`
anywhere; it is not part of the game) and shaded. Names and logos on the models are left out.

| File in the folder | Model | By | Licence |
|---|---|---|---|
| `9fa46080.glb` (sports car: body, glass, rims, brakes) | "Afsona - Modern Electric Vehicle - Hyper Car", https://sketchfab.com/3d-models/9fa46080fb204b3ba0c4de40255c57e1 | gbarzu | CC BY 4.0 |
| `0a20e49a.glb` (sports car: door mirrors) | "Fictional supercar - V12 Goblin", https://sketchfab.com/3d-models/0a20e49ad5774d778567cb5c3f345786 | ollitei | CC BY 4.0 |
| `002.glb` (sedan) | "Concept Car 002 - public domain", https://sketchfab.com/3d-models/090898c41395478d9dc4dea261944581 | Unity Fan (unityfan777) | CC BY 4.0 |
| `040.glb` (hatchback) | "Concept Car 040 - public domain", https://sketchfab.com/3d-models/9363e93183274ea1bad403ea6fe3ee79 | Unity Fan (unityfan777) | CC BY 4.0 |
| `seat.glb` | "Car Seat Complete V1", https://sketchfab.com/3d-models/a1c78603995e4aa7b858bbceb4e0f3a1 | MBanzhoff | CC BY 4.0 |
| `wheel.glb` | "Steering Wheel Highpoly", https://sketchfab.com/3d-models/ea72d397b4f840dca46c14adb5399a3f | bhaskar.baachi | CC BY 4.0 |

These came through Objaverse (https://huggingface.co/datasets/allenai/objaverse), whose records give the licence.
Changed by us: size and proportions, materials, number of triangles; parts left out (logos, flag, interiors, covers in the arches).
Made by us in code: the slats over the sports car's engine (`bakeHeroes.mjs`), and every tyre and the inside of every rim (`src/render/tyres.ts`).
