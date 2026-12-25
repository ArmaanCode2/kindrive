// What the Wrangler is made of beside the paint and the materials every car knows (bakeCar.mjs, `looks`). `surface`: clear coat, headlamp, tail lamp, the player's colour.
export const LOOKS = {
  // Outside: arches, bumpers and steps; the hard top; black steel; what is under the car; gaps; the black edge of the glass.
  clad: { color: 0x131416, surface: [0.14, 0, 0, 0], metal: 0, rough: 0.6 },
  top: { color: 0x101113, surface: [0.1, 0, 0, 0], metal: 0, rough: 0.66 },
  steel: { color: 0x0b0c0d, surface: [0.5, 0, 0, 0], metal: 0.2, rough: 0.4 },
  under: { color: 0x0b0c0d, surface: [0.04, 0, 0, 0], metal: 0, rough: 0.85 },
  hole: { color: 0x050506, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  band: { color: 0x060708, surface: [0.8, 0, 0, 0], metal: 0, rough: 0.25 },
  mirror: { color: 0x8b979d, surface: [0.6, 0, 0, 0], metal: 0.7, rough: 0.15 },
};
