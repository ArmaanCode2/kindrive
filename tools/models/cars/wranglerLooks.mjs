// What the Wrangler is made of beside the paint and the materials every car knows (bakeCar.mjs, `looks`). `surface`: clear coat, headlamp, tail lamp, the player's colour.
export const LOOKS = {
  // Outside: arches, bumpers and steps; the hard top; black steel; what is under the car; gaps; the black edge of the glass; mirrors.
  clad: { color: 0x2c2f32, surface: [0.12, 0, 0, 0], metal: 0, rough: 0.62 },
  top: { color: 0x282a2c, surface: [0.05, 0, 0, 0], metal: 0, rough: 0.76 },
  steel: { color: 0x0b0c0d, surface: [0.5, 0, 0, 0], metal: 0.2, rough: 0.4 },
  under: { color: 0x0b0c0d, surface: [0.04, 0, 0, 0], metal: 0, rough: 0.85 },
  seam: { color: 0x070708, surface: [0, 0, 0, 0], metal: 0, rough: 0.9 }, // the lips of the panels, deep in the gaps between them
  hole: { color: 0x050506, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  band: { color: 0x060708, surface: [0.8, 0, 0, 0], metal: 0, rough: 0.25 },
  mirror: { color: 0x8b979d, surface: [0.6, 0, 0, 0], metal: 0.7, rough: 0.15 },
  mesh: { color: 0x202225, surface: [0.05, 0, 0, 0], metal: 0.05, rough: 0.75 }, // the wires behind the seven slots
  hook: { color: 0xb01812, surface: [0.6, 0, 0, 0], metal: 0, rough: 0.35 }, // what one is towed by
  pipe: { color: 0x6b6e71, surface: [0.2, 0, 0, 0], metal: 0.8, rough: 0.4 },
  flap: { color: 0x0d0e0f, surface: [0.08, 0, 0, 0], metal: 0, rough: 0.8 },
  // Wheels: the faces of the spokes, and the dark between them.
  alloy: { color: 0xa8acb0, surface: [0.4, 0, 0, 0], metal: 0.55, rough: 0.33 },
  pocket: { color: 0x2b2e32, surface: [0.35, 0, 0, 0], metal: 0.5, rough: 0.42 },
  // Lamps: bowls that mirror, the ring of light round the headlamps, orange glass; dark red housing, red bowl and clear glass behind.
  bowl: { color: 0xb4bdc3, surface: [0.9, 0.08, 0, 0], metal: 0.9, rough: 0.17 },
  halo: { color: 0xdde6ea, surface: [0.8, 0.75, 0, 0], metal: 0.1, rough: 0.28 },
  socket: { color: 0x6d7277, surface: [0.6, 0, 0, 0], metal: 0.7, rough: 0.3 },
  dark: { color: 0x0b0c0d, surface: [0.7, 0, 0, 0], metal: 0, rough: 0.3 },
  amber: { color: 0xd2700a, surface: [0.95, 0, 0, 0], metal: 0.25, rough: 0.22 },
  wine: { color: 0x5a070a, surface: [0.6, 0, 0.05, 0], metal: 0, rough: 0.34 },
  glow: { color: 0xc01510, surface: [0.95, 0, 0.95, 0], metal: 0.1, rough: 0.22 },
  stop: { color: 0x6e0a08, surface: [0.95, 0, 0, 0], metal: 0, rough: 0.2 }, // (the third brake light: dark until the brake lights it)
  clear: { color: 0xc4cacd, surface: [0.95, 0, 0, 0], metal: 0.55, rough: 0.2 },
  // The inside: soft black of the dash, hard black plastic, a lighter grey one, saddle brown leather and its thread, black cloth, dull silver, rubber, the padding of the cage,
  // the lining of the hard top, carpet, belts, signs, red buttons, what lies in the dark.
  soft: { color: 0x1a1b1d, surface: [0.1, 0, 0, 0], metal: 0, rough: 0.72 },
  hard: { color: 0x141517, surface: [0.16, 0, 0, 0], metal: 0, rough: 0.55 },
  panel: { color: 0x26282b, surface: [0.22, 0, 0, 0], metal: 0.1, rough: 0.5 },
  hide: { color: 0x4f3423, surface: [0.14, 0, 0, 0], metal: 0, rough: 0.58 },
  thread: { color: 0xb98a55, surface: [0, 0, 0, 0], metal: 0, rough: 0.9 },
  cloth: { color: 0x1b1c1e, surface: [0.02, 0, 0, 0], metal: 0, rough: 0.92 },
  satin: { color: 0x7e8387, surface: [0.35, 0, 0, 0], metal: 0.8, rough: 0.36 },
  rubber: { color: 0x101112, surface: [0.06, 0, 0, 0], metal: 0, rough: 0.8 },
  wrap: { color: 0x151618, surface: [0.08, 0, 0, 0], metal: 0, rough: 0.76 },
  lining: { color: 0x2a2c2e, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  carpet: { color: 0x131415, surface: [0, 0, 0, 0], metal: 0, rough: 1 },
  strap: { color: 0x232427, surface: [0, 0, 0, 0], metal: 0, rough: 0.92 },
  mark: { color: 0xc3c7cb, surface: [0, 0, 0, 0], metal: 0, rough: 0.8 },
  warn: { color: 0xc02015, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.5 },
  dull: { color: 0x08090a, surface: [0, 0, 0, 0], metal: 0, rough: 1 },
};
