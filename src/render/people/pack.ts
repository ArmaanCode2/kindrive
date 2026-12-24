// How a character is stored (written by tools/models/bakePerson.mjs, read by people/index.ts): the packed meshes of the cars, whose
// "materials" are numbers of colours here, and for each point what moves it.
import type { PackedMesh } from '../models/pack';

/**
 * One level of detail of a character, sitting (seat space: game/body.ts). `b`: four bytes a point, all of one kind together: what
 * it belongs to (0 body, 1 arms, 2 head), the two parts of AVATAR_PARTS that move it, and the share of the second (0..255).
 */
export interface PackedPerson extends PackedMesh { b: string }

/** An arm in the first person: rings of colour from the shoulder (0) to the hand (1). `wide`: how thick, 1 is today's sleeve; `cloth`: with folds. */
export interface Sleeve { to: number; color: number; wide: number; cloth?: boolean }

export interface PersonPack {
  /** sRGB, one number a colour. */
  colors: readonly number[];
  /** High, Medium, and Low and from some way off. */
  levels: readonly [PackedPerson, PackedPerson, PackedPerson];
  sleeve: readonly Sleeve[];
  /** Back of the hand and palm, fingers from the knuckles, finger tips. */
  hand: readonly [number, number, number];
}
export const BODY = 0, ARMS = 1, HEAD = 2;
