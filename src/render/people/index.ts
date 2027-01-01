// The characters one can be (game/characters.ts), made from the files beside this one. Each comes over the net when somebody has
// picked it; until then, and if it does not come, the driver sits there. They have the driver's joints (game/body.ts), so a seat, a
// crash and a ragdoll treat them alike.
import * as THREE from 'three';
import { CHARACTERS_ON, type CharacterId, type LookId } from '../../game/characters';
import { unpackMesh, type PackedMesh } from '../models/pack';
import { fleshOf, isFlesh, thinAt } from '../flesh';
import { ARMS, HEAD, type PersonPack } from './pack';

const FILES: Readonly<Record<CharacterId, () => Promise<{ PERSON: PersonPack }>>> = {
  jett: () => import('./jett'),
  gekko: () => import('./gekko'),
  neon: () => import('./neon'),
  iso: () => import('./iso'),
  sage: () => import('./sage'),
};

/** 0 for High, 1 for Medium, 2 for Low and from some way off. */
export type PersonLevel = 0 | 1 | 2;
/** One level of a character. The parts share their points: nothing goes to the graphics card twice. */
export interface PersonShapes {
  /** Everything but the head; the same without the arms; the arms; head and neck. In seat space, a little light painted in. */
  full: THREE.BufferGeometry; torsoLegs: THREE.BufferGeometry; arms: THREE.BufferGeometry; head: THREE.BufferGeometry;
  /** The whole of it for a skeleton of the eleven parts, without the painted light. */
  skinned: THREE.BufferGeometry;
}

const here = new Map<CharacterId, PersonPack>(), coming = new Map<CharacterId, Promise<void>>(), made = new Map<CharacterId, PersonShapes[]>();
export const isCharacter = (look: LookId): look is CharacterId => look !== 'driver';
/** Is this one here to be drawn? (The driver always is.) */
export const hasPerson = (look: LookId): boolean => !isCharacter(look) || here.has(look);
export const personPack = (look: LookId): PersonPack | null => (isCharacter(look) ? here.get(look) ?? null : null);
let hand: PackedMesh | null = null;
/** The hand round the rim that all characters share (hand.ts): it is here as soon as one of them is. The driver has gloves of his own. */
export const personHand = (): PackedMesh => hand!;

/** Fetch a character. Asked twice, it is fetched once; if it fails, it may be asked for again. */
export function loadPerson(look: LookId): Promise<void> {
  if (!CHARACTERS_ON || !isCharacter(look) || here.has(look)) return Promise.resolve();
  let p = coming.get(look);
  if (!p) coming.set(look, (p = Promise.all([FILES[look](), import('./hand')]).then(([m, h]) => { hand = h.HAND; here.set(look, m.PERSON); }).finally(() => coming.delete(look))));
  return p;
}

/** A character that was made elsewhere (maker.ts), with its shapes at every level: its file does not have to come here. */
export async function takePerson(look: CharacterId, pack: Pick<PersonPack, 'colors' | 'sleeve' | 'hand'>, shapes: PersonShapes[]): Promise<void> {
  hand ??= (await import('./hand')).HAND;
  if (here.has(look)) return;
  made.set(look, shapes);
  here.set(look, { ...pack, levels: [] as unknown as PersonPack['levels'] }); // (nobody unpacks them: all shapes are there)
}

const LIGHT = new THREE.Vector3(0.25, 0.9, 0.35).normalize();

/** A character that is here, at a level; made once. */
export function personShapes(look: CharacterId, level: PersonLevel): PersonShapes {
  let all = made.get(look);
  if (!all) made.set(look, (all = []));
  if (all[level]) return all[level];
  const pack = here.get(look)!, q = pack.levels[level], m = unpackMesh(q), n = q.v, bones = atob(q.b), at = (k: number, i: number): number => bones.charCodeAt(k * n + i);
  const palette = pack.colors.map((c) => new THREE.Color(c)), lit = new Uint16Array(n * 3), plain = new Uint16Array(n * 3), index = new Uint8Array(n * 4), weight = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const c = palette[m.m[i]], shade = 0.45 + 0.55 * (m.a[i] / 255), light = 0.62 + 0.38 * Math.max(0, (m.n[i * 3] * LIGHT.x + m.n[i * 3 + 1] * LIGHT.y + m.n[i * 3 + 2] * LIGHT.z) / 127);
    for (const [k, v] of [c.r, c.g, c.b].entries()) { plain[i * 3 + k] = Math.round(65535 * v * shade); lit[i * 3 + k] = Math.round(65535 * v * shade * light); }
    index[i * 4] = at(1, i); index[i * 4 + 1] = at(2, i); weight[i * 4 + 1] = at(3, i); weight[i * 4] = 255 - at(3, i);
  }
  const position = new THREE.BufferAttribute(m.p, 3), normal = new THREE.BufferAttribute(m.n, 3, true), color = new THREE.BufferAttribute(lit, 3, true);
  const skin = [false, true].map((head) => pack.colors.map((c) => isFlesh(c, pack.hand[2], head))), flesh = fleshOf(n, (i) => { const head = at(0, i) === HEAD; return skin[head ? 1 : 0][m.m[i]] ? thinAt(m.p[i * 3], m.p[i * 3 + 1], m.p[i * 3 + 2], head) : -1; }, m.p);
  const of = (keep: (part: number) => boolean): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry().setAttribute('position', position).setAttribute('normal', normal).setAttribute('color', color).setAttribute('flesh', flesh), t: number[] = [];
    for (let i = 0; i < m.t.length; i += 3) if (keep(at(0, m.t[i]))) t.push(m.t[i], m.t[i + 1], m.t[i + 2]);
    return g.setIndex(t);
  };
  const skinned = new THREE.BufferGeometry().setAttribute('position', position).setAttribute('normal', normal).setAttribute('color', new THREE.BufferAttribute(plain, 3, true))
    .setAttribute('flesh', flesh).setAttribute('skinIndex', new THREE.BufferAttribute(index, 4)).setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4, true)).setIndex(new THREE.BufferAttribute(m.t, 1));
  const shapes: PersonShapes = { full: of((p) => p !== HEAD), torsoLegs: of((p) => p !== HEAD && p !== ARMS), arms: of((p) => p === ARMS), head: of((p) => p === HEAD), skinned };
  return (all[level] = shapes);
}
