# Car models

None of these files is in the repository: they are big, and not ours to pass on.

## The cars players drive

Each came from its own page as a download (glTF) and lies in `car_models/raw/<id>/`. `node tools/models/bakeCar.mjs <id>` turns it into `src/render/models/<id>.ts`,
`<id>Mid.ts` and `<id>Fine.ts`; what becomes what stands in `tools/models/cars/<id>.mjs`.

| id | Model | By | Licence |
|---|---|---|---|
| `fortuner` | "2020 Toyota Fortuner Legender", https://sketchfab.com/3d-models/3d9701bc2610466198f2cea996bd0fdc | David_Holiday | CC BY 4.0 |
| `porsche` | "2024 Porsche 992 GT3 R", https://sketchfab.com/3d-models/b76c9b2ae2d548c3869426eac4ab8a19 | Dave Love SketchFab | CC BY 4.0 |
| `swift` | "2024 Suzuki Swift Hybrid Plus", https://sketchfab.com/3d-models/e044b2bf74c34dbbba73be7abfdd9593 | Ddiaz Design | CC BY-NC-SA 4.0 |
| `brz` | "2024 Subaru BRZ tS", https://sketchfab.com/3d-models/7bccb635920343d9b03823bf09cb0f43 | Ddiaz Design | CC BY-NC-SA 4.0 |
| `m8` | "2020 BMW M8 Competition Coupé", https://sketchfab.com/3d-models/f68a25584899494391c8f2ae28c03b2f | Ddiaz Design | CC BY-NC-SA 4.0 |
| `scorpio` | "2022 Mahindra Scorpio-N", https://sketchfab.com/3d-models/538b10f2860f44e694dc3e9d3e223bf8 | BHP3D | CC BY 4.0 |
| `alto` | "2020 Maruti Suzuki Alto 800", https://sketchfab.com/3d-models/2020-maruti-suzuki-alto-800-dad66ee4a05a4f51bd0b9bf64ba6d4ef | BHP3D | CC BY 4.0 |
| `wrangler` | "2007 Jeep Wrangler Rubicon", https://sketchfab.com/3d-models/2007-jeep-wrangler-rubicon-693abb51754b46e28edd06c2c9b6b861 | Ddiaz Design | CC BY-NC-SA 4.0 |
| `nano` | "Tata Nano", https://sketchfab.com/3d-models/tata-nano-b40695a12723449dbdc5976700c8f1b6 | BumpkinCZ | CC BY 4.0 |
| `ferrari` | "Ferrari Daytona SP3 \| www.vecarz.com", https://sketchfab.com/3d-models/ferrari-daytona-sp3-wwwvecarzcom-0e2db7979f52452f8705e3ae2068e99d | vecarz | CC BY 4.0 |
| `m4` | "BMW M4 Widebody Modified", https://sketchfab.com/3d-models/bmw-m4-widebody-modified-4738e45152e144abac79da2a2b9a4c49 | VTDAT23 | CC BY 4.0 |
| `amg` | "Mercedes-AMG GT3 Red Bull Racing", https://sketchfab.com/3d-models/mercedes-amg-gt3-red-bull-racing-035f061cb6624effbc483d5f9b5ecaba | VTX | CC BY-NC-SA 4.0 |

Changed by us: badges, names, stickers and number plates taken off and closed with smooth paint; the body in the player's colour; materials; number of triangles, in
four levels; displays, mirrors and lamps that work. The insides of the Scorpio, the Alto and the Ferrari are mirrored (their models have the wheel on the right). The insides of the Fortuner and the Wrangler are our own (the first model has none, that of the second is only a dark box), as are the Wrangler's lamps, arches and spare wheel; and so are the passenger seats of the Porsche, and the two seats behind and the engine under the glass of the Ferrari.
The Nano is made 12 % narrower than its model, which is wider than the real car; its nets, wheel caps, knobs, belts, displays and the duck on its dash are our own.
The M4 and the AMG GT are other than the rest: they keep the paint, the pictures and the signs of their models, the same for every player. Their pictures are in `src/render/skins/<id>` (made by `tools/models/sheets.mjs`).
Our versions of the Swift, the BRZ, the M8, the Wrangler and the AMG GT are under CC BY-NC-SA 4.0 like their models, not under the licence of the game.

## The cars in the traffic

Hatchbacks, sedans, coupes, crossovers and taxis. (Vans, trucks, buses, off-roaders and pickups are shaped in code: `src/render/vehicles.ts`.)

`node tools/models/bakeHeroes.mjs <folder> <meshoptimizer/index.js>` turns them into
`src/render/models/heroData.ts`: fitted to the game's size, sorted into materials, simplified (meshoptimizer 1.x, `npm i meshoptimizer`
anywhere; it is not part of the game) and shaded. Names and logos on the models are left out.

| File in the folder | Model | By | Licence |
|---|---|---|---|
| `9fa46080.glb` (sports car: body, glass, rims, brakes) | "Afsona - Modern Electric Vehicle - Hyper Car", https://sketchfab.com/3d-models/9fa46080fb204b3ba0c4de40255c57e1 | gbarzu | CC BY 4.0 |
| `0a20e49a.glb` (sports car: door mirrors) | "Fictional supercar - V12 Goblin", https://sketchfab.com/3d-models/0a20e49ad5774d778567cb5c3f345786 | ollitei | CC BY 4.0 |
| `002.glb` (sedan) | "Concept Car 002 - public domain", https://sketchfab.com/3d-models/090898c41395478d9dc4dea261944581 | Unity Fan (unityfan777) | CC BY 4.0 |
| `040.glb` (hatchback) | "Concept Car 040 - public domain", https://sketchfab.com/3d-models/9363e93183274ea1bad403ea6fe3ee79 | Unity Fan (unityfan777) | CC BY 4.0 |

These came through Objaverse (https://huggingface.co/datasets/allenai/objaverse), whose records give the licence.
Changed by us: size and proportions, materials, number of triangles; parts left out (logos, flag, interiors, covers in the arches).
Made by us in code: the slats over the sports car's engine (`bakeHeroes.mjs`), and every tyre and the inside of every rim (`src/render/tyres.ts`).
