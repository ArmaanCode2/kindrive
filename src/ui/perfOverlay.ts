// F3 performance overlay. Opaque and small, redrawn twice a second.
export interface PerfSnapshot {
  fps: number;
  intervalP90: number;
  cpuP90: number;
  gpuMs: number;
  physicsMedian: number;
  physicsP99: number;
  drawCalls: number;
  triangles: number;
  /** Real lights of the scene; street lamps and the lights of cars are none (worldShading.ts), so they are counted by their glows. */
  lights: number;
  glows: number;
  textures: number;
  geometries: number;
  heapMb: number;
  renderScale: number;
  pixelRatio: number;
  tier: string;
  tierSource: string;
  traffic: number;
  bodies: number;
  gpuName: string;
}

export class PerfOverlay {
  visible = false;
  private readonly el: HTMLPreElement;
  private last = 0;

  constructor(root: HTMLElement) {
    this.el = document.createElement('pre');
    this.el.className = 'perf';
    this.el.hidden = true;
    root.appendChild(this.el);
  }

  toggle(): void {
    this.visible = !this.visible;
    this.el.hidden = !this.visible;
  }

  update(now: number, s: PerfSnapshot): void {
    if (!this.visible || now - this.last < 500) return;
    this.last = now;
    const f = (n: number, d = 1) => (n < 0 ? 'n/a' : n.toFixed(d));
    this.el.textContent = [
      `${f(s.fps, 0)} fps   frame p90 ${f(s.intervalP90)} ms`,
      `cpu p90 ${f(s.cpuP90)} ms   gpu ${f(s.gpuMs)} ms`,
      `physics ${f(s.physicsMedian, 2)} / p99 ${f(s.physicsP99, 2)} ms`,
      `draws ${s.drawCalls}   tris ${(s.triangles / 1000).toFixed(1)}k`,
      `lights ${s.lights}   lamps and glows ${s.glows}`,
      `tex ${s.textures}   geo ${s.geometries}   heap ${f(s.heapMb, 0)} MB`,
      `tier ${s.tier} (${s.tierSource})   scale ${f(s.renderScale, 2)}   dpr ${f(s.pixelRatio, 2)}`,
      `traffic ${s.traffic}   bodies ${s.bodies}`,
      s.gpuName.slice(0, 60),
    ].join('\n');
  }
}
