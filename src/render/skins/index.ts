// Cars with pictures on them (the livery of a race car, stitching, dials, carbon), made by tools/models/sheets.mjs. Every other car has a colour for
// each of its points and nothing else, and draws with the shaders it always had: those of a car with pictures are a second set (KD_SKIN), which is
// only made when somebody has such a car. What of a picture is where is said by each point: attribute `skin`, u, v and a number for what lies there.
// - `kdPaper`: the livery, one big picture. `kdSheets`: all else side by side, in layers. `kdBumps`: the relief that belongs to each of those.
//   `kdWeaves`: small relief that repeats, as carbon does.
// - The pictures of a car are fetched when somebody has it, not before, and it is only shown once they are on the graphics card.
import * as THREE from 'three';
import type { CarId } from '../../vehicle/cars';
import type { Look } from '../models/pack';

/** What a car has (models/<id>.ts says it, from its recipe). */
export interface SkinSize { livery: boolean; sheets: number; bumps: readonly boolean[]; weaves: number }
/** The cars that have pictures. */
export const PICTURED: readonly CarId[] = ['m4', 'amg'];
export const isPictured = (id: CarId): boolean => PICTURED.includes(id);

const FILES = import.meta.glob<string>('./*/*.webp', { query: '?url', import: 'default', eager: true });
const urlOf = (id: CarId, name: string): string => { const u = FILES[`./${id}/${name}.webp`]; if (!u) throw new Error(`no picture ${name} of the ${id}`); return u; };

/** Most weaves of one car: each has its own times and strength. */
export const WEAVES = 6;
const FLAT = (): THREE.DataArrayTexture => { const t = new THREE.DataArrayTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, 1); t.needsUpdate = true; return t; };
const WHITE = (): THREE.DataTexture => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; return t; };
export interface SkinUniforms { kdPaper: THREE.IUniform<THREE.Texture>; kdSheets: THREE.IUniform<THREE.Texture>; kdBumps: THREE.IUniform<THREE.Texture>; kdWeaves: THREE.IUniform<THREE.Texture>; kdWoven: THREE.IUniform<THREE.Vector3[]> }
const own = new Map<CarId, SkinUniforms>();
/** The pictures of a car as its materials have them: white and flat until they have come. */
export function skinOf(id: CarId): SkinUniforms {
  let u = own.get(id);
  if (!u) own.set(id, (u = { kdPaper: { value: WHITE() }, kdSheets: { value: FLAT() }, kdBumps: { value: FLAT() }, kdWeaves: { value: FLAT() }, kdWoven: { value: Array.from({ length: WEAVES }, () => new THREE.Vector3()) } }));
  return u;
}

/** Each weave of a car: how often it repeats and how strong it is, from the looks that use it. A look has its place in this list. */
export function wovenOf(looks: readonly Look[]): { table: [times: number, strength: number, bump: number][]; at: number[] } {
  const table: [number, number, number][] = [], at = looks.map((l) => {
    if (!l.mark || l.mark[1] === 0) return 0;
    const row: [number, number, number] = [l.mark[3], l.mark[4], l.mark[1] - 1]; let i = table.findIndex((t) => t.every((v, k) => v === row[k]));
    if (i < 0) i = table.push(row) - 1;
    return i + 1;
  });
  if (table.length > WEAVES) throw new Error(`a car has at most ${WEAVES} weaves`);
  return { table, at };
}
/** What a point carries: which picture (0 none, 1 the livery, 2 and more a sheet), which weave, whether the picture lies over the colour, and whether there is a hole where it is clear. */
export const codeOf = (l: Look, weave: number): number => (l.mark ? l.mark[0] + 8 * weave + (l.mark[2] ? 64 : 0) + 128 * (l.mark[6] ?? 0) : 0);

const ready = new Map<CarId, string>(), coming = new Map<string, Promise<void>>();
/** Are the pictures of this car on the graphics card? (A car without any: always.) */
export const hasSkin = (id: CarId): boolean => !isPictured(id) || ready.has(id);
const kindOf = (fine: boolean, relief: boolean): string => (fine ? 'fine' : relief ? 'half' : 'plain');
/** And are they as fine as this? (Asked in every picture.) */
export const skinFits = (id: CarId, fine: boolean, relief: boolean): boolean => !isPictured(id) || ready.get(id) === kindOf(fine, relief);

/** What one fetching of a car's pictures has made so far. If a file fails, all of it goes again: the biggest is 90 MB on the graphics card, and it is asked for anew every ten seconds. */
interface Haul { textures: THREE.Texture[]; maps: ImageBitmap[]; over: boolean }
async function fetched(url: string, haul: Haul): Promise<ImageBitmap> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const m = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  if (haul.over) m.close(); else haul.maps.push(m); // (another one has failed meanwhile)
  return m;
}
/** One layer after the other, a picture each: a big one takes some milliseconds. */
const pause = (): Promise<void> => new Promise((done) => { setTimeout(done, 16); });
/** And the livery so many rows at a time: 4096 at once held the picture up for 0.18 s. */
const STRIP = 512;
function array(size: number, high: number, layers: number, srgb: boolean, sharp: number): THREE.DataArrayTexture {
  const t = new THREE.DataArrayTexture(null, size, high, layers);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = sharp;
  t.source.dataReady = false; t.needsUpdate = true; // (only its room is made: the layers are copied in)
  return t;
}
/**
 * Fetch the pictures of a car and put them on the graphics card. `fine`: High, with the big livery; else half the size. `relief`: Low has none.
 * Asked again with the other size it changes them; the old ones stay until the new are there.
 */
export function loadSkin(renderer: THREE.WebGLRenderer, id: CarId, size: SkinSize, looks: readonly Look[], fine: boolean, relief: boolean): Promise<void> {
  const kind = kindOf(fine, relief), key = `${id} ${kind}`;
  if (!isPictured(id) || ready.get(id) === kind) return Promise.resolve();
  let p = coming.get(key);
  if (!p) coming.set(key, (p = bring(renderer, id, size, looks, fine, relief).then(() => { ready.set(id, kind); }).finally(() => coming.delete(key))));
  return p;
}
async function bring(renderer: THREE.WebGLRenderer, id: CarId, size: SkinSize, looks: readonly Look[], fine: boolean, relief: boolean): Promise<void> {
  const haul: Haul = { textures: [], maps: [], over: false };
  try { await unload(renderer, id, size, looks, fine, relief, haul); } catch (err) {
    haul.over = true;
    for (const t of haul.textures) t.dispose();
    for (const m of haul.maps) m.close();
    throw err;
  }
}
async function unload(renderer: THREE.WebGLRenderer, id: CarId, size: SkinSize, looks: readonly Look[], fine: boolean, relief: boolean, haul: Haul): Promise<void> {
  const mine = <T extends THREE.Texture>(t: T): T => { haul.textures.push(t); return t; };
  const u = skinOf(id), sharp = Math.min(fine ? 8 : 4, renderer.capabilities.getMaxAnisotropy()), at = new THREE.Vector3(), made: Partial<Record<keyof SkinUniforms, THREE.Texture>> = {};
  const layers = async (names: readonly (string | null)[], srgb: boolean): Promise<THREE.Texture> => {
    const maps = await Promise.all(names.map((n) => (n ? fetched(urlOf(id, n), haul) : null))), first = maps.find((m) => m !== null)!, t = mine(array(first.width, first.height, maps.length, srgb, sharp));
    for (let i = 0; i < maps.length; i++) {
      const m = maps[i]; if (!m) continue;
      const one = new THREE.Texture(m); one.flipY = false; one.colorSpace = t.colorSpace; one.generateMipmaps = false; one.minFilter = THREE.LinearFilter; one.needsUpdate = true;
      renderer.copyTextureToTexture(one, t, null, at.set(0, 0, i)); one.dispose(); m.close();
      await pause();
    }
    return t;
  };
  const big = async (): Promise<void> => {
    if (!size.livery) return;
    const m = await fetched(urlOf(id, fine ? 'livery' : 'liveryLow'), haul), t = mine(new THREE.DataTexture(null, m.width, m.height)), one = new THREE.Texture(m), box = new THREE.Box2(), to = new THREE.Vector2();
    t.colorSpace = one.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = sharp; t.source.dataReady = false; t.needsUpdate = true;
    one.flipY = false;
    renderer.initTexture(t); // (its room; its smaller copies are made with the last strip)
    for (let y = 0; y < m.height; y += STRIP) {
      const end = Math.min(m.height, y + STRIP); t.generateMipmaps = end === m.height;
      box.min.set(0, y); box.max.set(m.width, end); renderer.copyTextureToTexture(one, t, box, to.set(0, y));
      await pause();
    }
    m.close(); made.kdPaper = t;
  };
  const many = (n: number, name: string, has: (i: number) => boolean = () => true): (string | null)[] => Array.from({ length: n }, (_, i) => (has(i) ? `${name}${i}` : null));
  await big();
  if (size.sheets > 0) made.kdSheets = await layers(many(size.sheets, fine ? 'sheet' : 'sheetLow'), true);
  if (relief && size.bumps.some((b) => b)) {
    // (Two layers for each sheet: how the relief slopes across, and down. In a file they stand one under the other, grey; one that is as high as wide has both, in red and green.)
    const maps = await Promise.all(many(size.sheets, 'bumps', (i) => size.bumps[i]).map((n) => (n ? fetched(urlOf(id, n), haul) : null))), w = maps.find((m) => m !== null)!.width, t = mine(array(w, w, maps.length * 2, false, sharp)), box = new THREE.Box2();
    t.format = THREE.RGFormat;
    for (let i = 0; i < maps.length; i++) {
      const m = maps[i]; if (!m) continue;
      const one = new THREE.Texture(m); one.flipY = false; one.format = THREE.RGFormat; one.generateMipmaps = false; one.minFilter = THREE.LinearFilter; one.needsUpdate = true;
      for (const k of [0, 1]) { const y = m.height > w ? k * w : 0; box.min.set(0, y); box.max.set(w, y + w); renderer.copyTextureToTexture(one, t, box, at.set(0, 0, i * 2 + k)); }
      one.dispose(); m.close();
      await pause();
    }
    made.kdBumps = t;
  }
  if (relief && size.weaves > 0) {
    const m = await fetched(urlOf(id, 'weaves'), haul), w = m.width, t = mine(array(w, w, size.weaves, false, sharp)), one = new THREE.Texture(m); m.height === w * size.weaves || console.warn(`weaves of the ${id}: ${m.height}`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; one.flipY = false; one.generateMipmaps = false; one.minFilter = THREE.LinearFilter; one.needsUpdate = true;
    const box = new THREE.Box2();
    for (let i = 0; i < size.weaves; i++) { box.min.set(0, i * w); box.max.set(w, (i + 1) * w); renderer.copyTextureToTexture(one, t, box, at.set(0, 0, i)); }
    one.dispose(); m.close(); made.kdWeaves = t;
  }
  wovenOf(looks).table.forEach(([times, strength, layer], i) => u.kdWoven.value[i].set(times, relief ? strength : 0, layer));
  for (const [name, t] of Object.entries(made) as [keyof SkinUniforms, THREE.Texture][]) { const old = u[name].value as THREE.Texture; u[name].value = t as never; old.dispose(); }
}

// ------------------------------------------------------------------ in the shaders

/** What a point hands on. (No car without pictures carries these three numbers: each more costs about 1 % of the pictures a second.) */
export const SKIN_VERTEX_PARS = /* glsl */`
attribute vec3 skin;
centroid varying vec3 vKdSkin;
`;
export const SKIN_VERTEX = /* glsl */`
	vKdSkin = skin;
`;
export const SKIN_PARS = /* glsl */`
uniform sampler2D kdPaper;
uniform mediump sampler2DArray kdSheets, kdBumps, kdWeaves;
uniform vec3 kdWoven[ ${WEAVES} ];
centroid varying vec3 vKdSkin;
vec2 kdSkinX, kdSkinY; // how the place on the picture goes on over the screen
bool kdHole = false; // there is nothing here: a hole of a net (left out only when the pixels beside it have been compared with it)
float kdSkinLit = 1.0; // how much of a lamp's light comes through its picture: the ribs in it stay dark
/** The colour of a place: \`tint\` times its picture, or the picture over it, as dark in a corner as \`shade\`. (All of them are asked for, whatever is there: a picture may only be read behind what is the same for all pixels.) */
vec3 kdPictured( vec3 tint, float shade ) {
	float code = floor( vKdSkin.z + 0.5 ), over = step( 63.5, code ), which = mod( code, 8.0 );
	if ( which < 0.5 ) return tint;
	vec4 here = which < 1.5 ? textureGrad( kdPaper, vKdSkin.xy, kdSkinX, kdSkinY ) : textureGrad( kdSheets, vec3( vKdSkin.xy, which - 2.0 ), kdSkinX, kdSkinY );
	if ( code > 127.5 ) {
		// (From far off the threads of a net are finer than a point of the smaller copies of its picture: there as many points of the screen are left out as it has holes.)
		float small = 0.5 * log2( max( max( dot( kdSkinX, kdSkinX ), dot( kdSkinY, kdSkinY ) ) * 4194304.0, 1.0 ) );
		if ( here.a < mix( 0.4, 0.04 + 0.92 * fract( 52.98 * fract( dot( gl_FragCoord.xy, vec2( 0.0671, 0.00584 ) ) ) ), step( 255.5, code ) * smoothstep( 0.4, 1.2, small ) ) ) kdHole = true;
		return here.rgb * ( shade / max( here.a, 0.05 ) );
	}
	kdSkinLit = over > 0.5 ? 1.0 : min( 1.6 * max( here.r, max( here.g, here.b ) ), 1.0 );
	return over > 0.5 ? tint * ( 1.0 - here.a ) + here.rgb * shade : tint * here.rgb; // (what is half clear has half of its light in the picture)
}
/** How the relief there bends a normal \`n\`; \`px\` and \`py\`: how the place in space goes on, in the same axes. */
vec3 kdRelief( vec3 n, vec3 px, vec3 py ) {
	float code = floor( vKdSkin.z + 0.5 ), which = mod( code, 8.0 ), weave = mod( floor( code / 8.0 ), 8.0 );
	vec2 bend = vec2( 0.0 );
	if ( which > 1.5 ) bend = vec2( textureGrad( kdBumps, vec3( vKdSkin.xy, which * 2.0 - 4.0 ), kdSkinX, kdSkinY ).x, textureGrad( kdBumps, vec3( vKdSkin.xy, which * 2.0 - 3.0 ), kdSkinX, kdSkinY ).y ) * 2.0 - 1.0;
	if ( weave > 0.5 ) {
		vec3 how = kdWoven[ int( weave - 0.5 ) ];
		bend += ( textureGrad( kdWeaves, vec3( vKdSkin.xy * how.x, how.z ), kdSkinX * how.x, kdSkinY * how.x ).xy * 2.0 - 1.0 ) * how.y;
	}
	if ( dot( bend, bend ) < 0.00002 ) return n;
	// (The axes of the picture on the surface, from how both go on over the screen.)
	vec3 across = cross( py, n ), down = cross( n, px ), t = across * kdSkinX.x + down * kdSkinY.x, b = across * kdSkinX.y + down * kdSkinY.y;
	float l = max( dot( t, t ), dot( b, b ) );
	if ( l <= 0.0 ) return n;
	float turn = inversesqrt( l );
	return normalize( n + ( t * bend.x - b * bend.y ) * turn );
}
`;
/** First of all in a fragment. */
export const SKIN_STEPS = /* glsl */`
	kdSkinX = dFdx( vKdSkin.xy ); kdSkinY = dFdy( vKdSkin.xy );
`;
