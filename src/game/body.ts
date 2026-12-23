// The people in the cars as plain data (no three.js): the 11 body parts the avatars draw (P3) and the
// ragdolls simulate (P4), and where each seat's hip point is in the car. Both src/render/avatar.ts and
// src/physics (ragdolls) build from this one table, so a ragdoll starts exactly where its avatar sat.
//
// Seat space: origin at the seat's hip point, car axes (+Z forward, +X left, +Y up), metres. Seat hips are
// car-local relative to the physics body origin: seat 0 is the driver's (left-hand drive, +X side), 1 the
// front passenger's, 2 rear left, 3 rear right.

export type V3 = readonly [number, number, number];

export interface AvatarPart {
  name: string;
  /** Box width (across, along car X) and height (the other cross axis), metres. */
  w: number;
  h: number;
  /** The joints the box spans (its long axis), seat space. */
  a: V3;
  b: V3;
  /** Extra length past each joint, so neighbouring parts overlap at the joint. */
  pad: number;
  /** Vertex shade: 1 = shirt / skin colour, lower = trousers. */
  shade: number;
  kind: 'body' | 'arm' | 'head';
}

export const HIP_J: V3 = [0, -0.04, -0.01];
export const WAIST_J: V3 = [0, 0.14, 0.02];
export const NECK_J: V3 = [0, 0.48, 0.1];
export const CROWN_J: V3 = [0, 0.72, 0.13];
const TROUSERS = 0.3;

function mirrored(name: string, w: number, h: number, a: V3, b: V3, pad: number, shade: number, kind: AvatarPart['kind']): AvatarPart[] {
  return [
    { name: `${name}L`, w, h, a, b, pad, shade, kind },
    { name: `${name}R`, w, h, a: [-a[0], a[1], a[2]], b: [-b[0], b[1], b[2]], pad, shade, kind },
  ];
}

/** Part order is part of the contract: ragdoll part i is avatar part i. */
export const AVATAR_PARTS: readonly AvatarPart[] = [
  { name: 'pelvis', w: 0.34, h: 0.22, a: HIP_J, b: WAIST_J, pad: 0.02, shade: TROUSERS, kind: 'body' },
  { name: 'torso', w: 0.36, h: 0.2, a: WAIST_J, b: [0, 0.46, 0.09], pad: 0.02, shade: 1, kind: 'body' },
  { name: 'head', w: 0.17, h: 0.19, a: NECK_J, b: CROWN_J, pad: 0, shade: 1, kind: 'head' },
  ...mirrored('upperArm', 0.085, 0.085, [0.2, 0.43, 0.07], [0.22, 0.22, 0.2], 0.03, 1, 'arm'),
  ...mirrored('forearm', 0.075, 0.075, [0.22, 0.22, 0.2], [0.16, 0.15, 0.42], 0.03, 1, 'arm'),
  ...mirrored('thigh', 0.14, 0.14, [0.1, 0.03, 0.02], [0.11, 0.1, 0.46], 0.04, TROUSERS, 'body'),
  ...mirrored('shin', 0.11, 0.11, [0.11, 0.1, 0.46], [0.11, -0.22, 0.56], 0.03, TROUSERS, 'body'),
];

/** Eye position from the hip point (seat space). */
export const EYE_FROM_HIP_J: V3 = [0, 0.62, 0.2];

/** Hip points of seats 0..3, car-local (physics body origin): low, as in a low car (eyes 1.04 m above the road). */
export const SEAT_HIP_POINTS: readonly V3[] = [
  [0.37, -0.15, -0.32],
  [-0.37, -0.15, -0.32],
  [0.37, -0.165, -1.02],
  [-0.37, -0.165, -1.02],
];
