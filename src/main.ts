import { App } from './game/app';
import { Game } from './game/game';
import { initPhysics } from './physics/physics';
import { ROAD_SEED } from './net/protocol';
import type { TierName } from './render/quality';
import { createRenderer } from './render/scene';
import { chooseTierFromBenchmark, gpuTierHint, readGpuName } from './render/tierDetect';
import { DENSEST_SKIP, setTrafficDensityOverride } from './traffic/conveyor';

const OVERRIDE_KEY = 'kindrive.tier';
const TIER_NAMES: TierName[] = ['low', 'mid', 'high'];
const params = new URLSearchParams(location.search);

/** Manual quality choice: ?tier=low|mid|high in the URL, else the saved F4 choice, else automatic. */
function readOverride(): TierName | null {
  const fromUrl = params.get('tier');
  if (fromUrl && (TIER_NAMES as string[]).includes(fromUrl)) return fromUrl as TierName;
  try {
    const saved = localStorage.getItem(OVERRIDE_KEY);
    if (saved && (TIER_NAMES as string[]).includes(saved)) return saved as TierName;
  } catch {
    // Storage can be blocked (private mode, iframes); fall back to automatic.
  }
  return null;
}

function saveOverride(choice: TierName | 'auto'): void {
  try {
    if (choice === 'auto') localStorage.removeItem(OVERRIDE_KEY);
    else localStorage.setItem(OVERRIDE_KEY, choice);
  } catch {
    // Ignore: the choice still applies for this session.
  }
}

/** Show a message over the game; also takes down the loading screen so the message is visible. */
function notice(html: string): HTMLDivElement {
  document.getElementById('boot')?.remove();
  const el = document.createElement('div');
  el.className = 'notice';
  el.innerHTML = html;
  document.getElementById('overlay')!.appendChild(el);
  return el;
}

async function boot(): Promise<void> {
  const container = document.getElementById('app')!;
  const renderer = createRenderer(container);
  if (!renderer) {
    notice('Your browser is drawing 3D graphics without the graphics hardware, so the game would be a slideshow. ' +
      'Turn on hardware acceleration in your browser settings (Chrome: Settings → System), then reload.');
    return;
  }
  renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    renderer.setAnimationLoop(null);
    notice('The graphics driver reset. Reload the page to keep driving.');
  });
  try {
    await initPhysics();
  } catch (err) {
    notice('The physics engine could not start in this browser. Try an up-to-date Chrome, Edge or Firefox.');
    console.error(err);
    return;
  }

  // Debug switches for the P1 exit check: ?traffic=dense and ?internal=720.
  const dense = params.get('traffic') === 'dense';
  if (dense) setTrafficDensityOverride(DENSEST_SKIP);
  const internal = Number(params.get('internal'));

  const gpuName = readGpuName(renderer.getContext() as WebGL2RenderingContext);
  const override = readOverride();
  const hintTier = gpuTierHint(gpuName);
  let autoTier: TierName = hintTier;
  const game = new Game(renderer, ROAD_SEED, override ?? hintTier, gpuName);
  game.tierSource = override ? 'manual' : 'auto';
  game.denseTraffic = dense;
  if (internal > 0) game.fixedInternalHeight = internal;
  const resize = () => game.resize(window.innerWidth, window.innerHeight);
  resize();
  window.addEventListener('resize', resize);
  renderer.setAnimationLoop((now) => game.frame(now));

  // Start menu (or the join flow for /r/CODE). ?solo skips the menu and drives straight away.
  const app = new App(game, document.getElementById('ui')!);
  app.start(params.has('solo'));
  document.getElementById('boot')?.remove();
  const debug = window as unknown as { __game: Game; __app: App };
  debug.__game = game;
  debug.__app = app;

  game.onTierOverride = (choice) => {
    saveOverride(choice);
    // "Auto" goes back to the tier the benchmark picked, not just the GPU-name hint.
    game.applyTier(choice === 'auto' ? autoTier : choice, choice === 'auto' ? 'auto' : 'manual');
  };

  if (!override) {
    const checking = notice('Checking your graphics…');
    const p90 = await game.runBenchmark(2.5);
    autoTier = chooseTierFromBenchmark(hintTier, p90, game.gpuTimer.available);
    if (autoTier !== game.tier.name) game.applyTier(autoTier, 'auto');
    checking.remove();
  }
}

boot().catch((err: unknown) => {
  // Without this, a startup failure would leave the loading screen up forever.
  notice('KinDrive could not start. Reload the page; if it keeps happening, try an up-to-date Chrome, Edge or Firefox.');
  console.error(err);
});
