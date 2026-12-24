// The displays of the car we sit in (P7C): one picture that all of them share, each showing its part of it. What is on it is the
// car's own (cars/<id>.ts).
import * as THREE from 'three';
import type { CarInside, DashState } from './cars/inside';

export type { DashState };

export class DashDisplay {
  readonly texture: THREE.CanvasTexture;
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private last = -1000;
  private inside: CarInside | null = null;

  constructor() {
    this.g = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
  }

  /** Another car: its picture may have another size. */
  setCar(inside: CarInside): void {
    if (inside === this.inside) return;
    this.inside = inside;
    const [w, h] = inside.picture;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.texture.dispose(); // (a texture on the graphics card keeps its size)
    }
    this.last = -1000;
  }

  /** Redrawn at most 12 times a second. */
  update(now: number, s: DashState): void {
    if (!this.inside || Math.abs(now - this.last) < 83) return;
    this.last = now;
    this.inside.draw(this.g, s);
    this.texture.needsUpdate = true;
  }
}
