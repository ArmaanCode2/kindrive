import { Game } from './game/game';
import { initPhysics } from './physics/physics';
import type { TierName } from './render/quality';
import { createRenderer } from './render/scene';
import { chooseTierFromBenchmark, gpuTierHint, readGpuName } from './render/tierDetect';

const OVERRIDE_KEY = 'kindrive.tier';
const TIER_NAMES: TierName[] = ['low', 'mid', 'high'];

/** Manual quality choice: ?tier=low|mid|high in the URL, else the saved F4 choice, else automatic. */
function readOverride(): TierName | null {
  const fromUrl = new URLSearchParams(location.search).get('tier');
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

function notice(html: string): HTMLDivElement {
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
  await initPhysics();

  const gpuName = readGpuName(renderer.getContext() as WebGL2RenderingContext);
  const override = readOverride();
  const autoStart = gpuTierHint(gpuName);
  const game = new Game(renderer, 20261211, override ?? autoStart, gpuName);
  game.tierSource = override ? 'manual' : 'auto';
  const resize = () => game.resize(window.innerWidth, window.innerHeight);
  resize();
  window.addEventListener('resize', resize);
  renderer.setAnimationLoop((now) => game.frame(now));

  game.onTierOverride = (choice) => {
    saveOverride(choice);
    game.applyTier(choice === 'auto' ? autoStart : choice, choice === 'auto' ? 'auto' : 'manual');
  };

  if (!override) {
    const checking = notice('Checking your graphics…');
    const p90 = await game.runBenchmark(2.5);
    const chosen = chooseTierFromBenchmark(autoStart, p90);
    if (chosen !== game.tier.name) game.applyTier(chosen, 'auto');
    checking.remove();
  }
  (window as unknown as { __game: Game }).__game = game;
}

void boot();
