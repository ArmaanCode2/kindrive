// Shapes on their way from a worker to the page (carMaker.ts): what a message cannot carry (geometries and vectors) as plain
// numbers, the big arrays handed over and not copied. What was one thing before is one thing again afterwards: attributes that
// several geometries share go to the graphics card once.
import * as THREE from 'three';

type Numbers = THREE.TypedArray;
interface PackedGeometry { at: [name: string, attribute: number][]; index: number; sphere: number[] | null }
/** `value` has { shape: number } for a geometry and { v: [x, y, z] } for a vector. */
export interface Parcel { attributes: [data: Numbers, size: number, normalized: boolean][]; shapes: PackedGeometry[]; value: unknown }

const SHAPE = '\u0001shape', VECTOR = '\u0001vector';

export function pack(value: unknown): { parcel: Parcel; hand: ArrayBuffer[] } {
  const parcel: Parcel = { attributes: [], shapes: [], value: null }, known = new Map<object, number>(), hand = new Set<ArrayBuffer>();
  const attribute = (a: THREE.BufferAttribute): number => {
    let i = known.get(a);
    if (i === undefined) { known.set(a, (i = parcel.attributes.push([a.array, a.itemSize, a.normalized]) - 1)); if (a.array.length > 0) hand.add(a.array.buffer as ArrayBuffer); } // (what is handed over is gone here: a shape without points may be shared by many cars)
    return i;
  };
  const shape = (g: THREE.BufferGeometry): number => {
    let i = known.get(g);
    if (i === undefined) {
      if (g.boundingSphere === null && (g.getAttribute('position')?.count ?? 0) > 0) g.computeBoundingSphere(); // (else three.js does it on the page, when it is first drawn)
      const b = g.boundingSphere;
      known.set(g, (i = parcel.shapes.push({
        at: Object.keys(g.attributes).map((name) => [name, attribute(g.getAttribute(name) as THREE.BufferAttribute)]), index: g.index ? attribute(g.index) : -1,
        sphere: b ? [b.center.x, b.center.y, b.center.z, b.radius] : null,
      }) - 1));
    }
    return i;
  };
  const plain = (v: unknown): unknown => {
    if (v === null || typeof v !== 'object') return v;
    if (v instanceof THREE.BufferGeometry) return { [SHAPE]: shape(v) };
    if (v instanceof THREE.Vector3) return { [VECTOR]: v.toArray() };
    return Array.isArray(v) ? v.map(plain) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  };
  parcel.value = plain(value);
  return { parcel, hand: [...hand] };
}

export function unpack(p: Parcel): unknown {
  const attributes = p.attributes.map(([data, size, normalized]) => new THREE.BufferAttribute(data, size, normalized));
  const shapes = p.shapes.map((s) => {
    const g = new THREE.BufferGeometry();
    for (const [name, i] of s.at) g.setAttribute(name, attributes[i]);
    if (s.index >= 0) g.setIndex(attributes[s.index]);
    if (s.sphere) g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...(s.sphere as [number, number, number])), s.sphere[3]);
    return g;
  });
  const whole = (v: unknown): unknown => {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(whole);
    const o = v as Record<string, unknown>;
    if (SHAPE in o) return shapes[o[SHAPE] as number];
    if (VECTOR in o) return new THREE.Vector3(...(o[VECTOR] as [number, number, number]));
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, whole(x)]));
  };
  return whole(p.value);
}
