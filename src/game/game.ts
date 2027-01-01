// The game loop: input -> Simulation.step() at a fixed 60 Hz -> interpolation of the simulation's
// snapshot -> world streaming -> cameras -> render. Also owns the quality tier (applied live, with the
// player's graphics settings folded in), the start-up benchmark, the resolution governor and the F3
// performance overlay. The renderer reads only `sim.snapshot` (plain numbers); all physics lives in
// Simulation, which never imports three.js.
//
// Modes: 'menu' (the start menu is up; the car idles while traffic flows behind it), 'solo' (R restarts
// at once) and 'multi', where a MultiplayerSession (multiplayer.ts) runs the shared run around the
// physics steps and the other players' cars are drawn from its remote poses, with no physics bodies.
//
// In a room, a player without a car (riding, spectating, out, waiting) has no physics at all: the own
// simulation is not stepped, the camera follows the watched car (the host car, or a spectator's
// target) from the session's playback timeline, traffic is drawn from the shared schedule at that same
// playback time, and the floating origin follows the watched car (Simulation.restoreCar) so render
// coordinates stay small. People sit in every occupied seat of every player car (CabinRenderer in the
// world pass; the car the camera is in, in the cockpit pass).
//
// P4 crashes (crashDirector.ts decides, this file draws): after each own physics step the director reads
// claims, hard hits and our crash; once a frame it plays remote crashes and claims on our timeline. A
// crash shakes the camera, shatters the windshield into chips and puts the camera on your ragdoll (E's
// ragdoll camera), then the crash menu (multiplayer, via onCrashMenu) or your result (solo, via
// onSoloResult). Other players' wrecks are E's faded ghost wrecks on our timeline; claimed traffic cars
// leave the drawn schedule and coast as ghosts. Viewers host ragdolls around the watched car (B's
// hostRagdolls, after the view origin moves) and step only them. When the run on screen ends, the crash
// scene is cleared and a car that crashed goes back to its spawn slot for the lobby.
import * as THREE from 'three';
import { CAR_IDS, DEFAULT_CAR, type CarId, type Tune } from '../vehicle/cars';
import { ORIGIN, SHAPES } from '../vehicle/shapes';
import { conditionsAt, newConditions, RANDOM_SKY, type SkyChoice } from '../world/conditions';
import { shownSteer, steerFromWire } from '../vehicle/handling';
import { FixedStepper } from '../core/fixedStep';
import { FramePacer } from '../core/framePacer';
import { InputManager, inUse, type FrameInput } from '../input/input';
import { CAR_FLAG, COME_BACK_MS, MAX_PLAYERS, PASSENGER_SEATS, type CrashReport, type PlayerInfo, type RoomSnapshot, type RunResult } from '../net/protocol';
import { hashInts } from '../core/prng';
import { GROUP, groups, PHYSICS_DT, RAPIER } from '../physics/physics';
import { personLevel } from '../render/avatar';
import { GHOST_OPACITY, ghostWreckPose, GhostWreckView, PLAYER_REST_HEIGHT, trafficRestHeight } from '../render/ghostWreck';
import {
  compileAhead, CRACKED, GLASS_SHARDS, GLASS_SHARDS_LOW, GlassShards, INTACT, screenOf, SHATTERED, hitShift, warmCrashEffects, WindshieldDecals, type WindshieldState,
} from '../render/glass';
import { RAGDOLL_CAP, RAGDOLL_CAP_LOW, ragdollPelvis, RagdollView } from '../render/ragdollView';
import { CabinRenderer, windowsOf } from '../render/cabins';
import { hazardLit } from '../render/indicators';
import { CameraRig, type CameraMode, panelShare } from '../render/cameras';
import type { CrashSurroundings } from '../render/crashCamera';
import { startSeconds, type Roadside } from '../render/filmCamera';
import { Cockpit } from '../render/cockpit';
import { Governor, percentile, raisedTier } from '../render/governor';
import { GpuTimer } from '../render/gpuTimer';
import { RearMirror } from '../render/mirror';
import { Picture, canDrawHdr } from '../render/picture';
import { AirVolume, volumeLevel } from '../render/airVolume';
import { shadeStrength } from '../render/depthShade';
import { Focus, type Subject } from '../render/focus';
import { GLOSSY } from '../render/paints';
import { slotColor, soloColor, worn } from '../render/playerColors';
import { PoliceCars } from '../render/police';
import { PlayerCarView } from '../render/playerCarView';
import type { Plates } from '../render/plates';
import { pixelRatioFor, TIERS, tierWithOptions, withoutHdr, withShadersOf, type Tier, type TierName } from '../render/quality';
import { createRoadTexture } from '../render/roadTexture';
import type { FarShadows } from '../render/farShadows';
import { applyLight, applyTierToScene, createScene, DECOR_LAYER, followWithSun, smallPlantsSeen, type RenderContext } from '../render/scene';
import { fogOver, lightOf, newLight, type Light } from '../render/atmosphere';
import { sunShown } from '../render/shafts';
import { PICTURED } from '../render/skins';
import { coatOf } from '../render/skins/coat';
import { Glows } from '../render/glows';
import { cabinOf, cabinSteps, type Cabin } from '../render/cabinKit';
import { INSIDES } from '../render/cars';
import { bringCar, bringPerson } from '../render/maker';
import { personShapes, type PersonLevel } from '../render/people';
import { bringSkin, hasCar as isHere, isPictured, isShown, loadCar, PlayerModel, playerWheel, readyLevel, showCar, shownAs, skinIsAt, steps } from '../render/playerModels';
import { PaintWater } from '../render/paintDrops';
import { Rain } from '../render/rain';
import type { LiveMirror } from '../render/liveMirror';
import { LIGHTS_LAYER, mirrored, MIRRORED_LAYER, Reflection } from '../render/reflection';
import { speedBlur } from '../render/fullscreen';
import { RoadEffects } from '../render/roadEffects';
import { RoadLights } from '../render/roadLights';
import { SPARKS } from '../render/sparks';
import { Courier, moving } from '../render/uploads';
import { LOOKS, lookOf, playerCar, trafficCar } from '../render/carModel';
import { LAMP, LIT_POSTS, patchSurface, setRichShaders, updateWorks, updateWorld, WORLD } from '../render/worldShading';
import { carsInRange, DEFAULT_TRAFFIC, DENSEST_SKIP, MODELS, setTrafficDensityOverride, type TrafficCar, type TrafficLevel } from '../traffic/conveyor';
import { carHeading } from '../traffic/lanePose';
import { Nerves } from '../traffic/nerves';
import { APART, placeBack, placeWith, type Other } from '../traffic/roomiest';
import { COME_BACK_M, speedBack } from './lives';
import { TrafficRenderer } from '../traffic/trafficRenderer';
import { Hud } from '../ui/hud';
import { findPlayer, hasCar, SEAT_NAMES } from '../ui/lobbyState';
import { PerfOverlay } from '../ui/perfOverlay';
import { formatDistance, formatRaceTime, soloResult } from '../ui/results';
import { BestDrive, BestTeam, type DriveOutcome } from './best';
import { DEFAULT_LOOK, LOOK_IDS, type CharacterId, type LookId } from './characters';
import { ClosePasses } from './closePass';
import { FinishScreen } from '../ui/finishScreen';
import { ModeHud } from '../ui/modeHud';
import { ModeView, type Ground } from './modeView';
import { FINISH, finishWords, FinishShow, moodAt, newMood, paceAt, SHOWN_SECONDS } from './finishShow';
import { RollOut } from './rollOut';
import { SlowView, type Hits, type OwnView } from './slowView';
import { helicopterFrom, isPolice } from './chase';
import { AtWheel } from './atWheel';
import { blindCar, HEARTS, type Tap } from './copilot';
import { laneAt, SPIKES } from './spikes';
import type { ChaseScene } from '../render/chaseScene';
import type { ChaseView } from '../ui/chaseView';
import type { BlindShown, BlindView } from '../ui/blindView';
import type { DuoView } from '../ui/duoView';
import type { BombKit } from './bombKit';
import type { DuoFacts, DuoNews, DuoShown } from './duoNews';
import type { Mist } from '../render/mist';
import { CRUISE, gateZ, modeOf, ordinal, trafficOf, type RaceChoice } from './race';
import { RaceRun } from './raceRun';
import { gamepadShake, onGrooves, truckAir, type Felt } from '../vehicle/rumble';
import { Slipstream } from '../vehicle/slipstream';
import { RunHud, type RaceShown } from '../ui/runHud';
import { RunKeys } from '../ui/runKeys';
import { ChunkManager } from '../world/chunks';
import { countdownLabel } from './carState';
import { CrashDirector, type DirectorContext } from './crashDirector';
import { newWorldPose, SimulationCrashApi, type RagdollState, type SimCrash, type WorldPose } from './crashPorts';
import { SoundSystem } from '../sound/soundSystem';
import { FarEngine } from '../sound/mix';
import { headFromLook, scaleLook, type HeadAngles } from './look';
import type { MultiplayerSession, RunHost } from './multiplayer';
import type { GameSettings, PictureChoices, SpeedUnits, ViewDistance } from './settings';
import { BODY_ORIGIN_HEIGHT, MAX_STEPS_PER_FRAME, REBASE_DISTANCE, Simulation, START_Z, type SimInput } from './simulation';
import { copyCrashReport, newCrashReport } from './runEvents';
import { sceneNeedsRestart } from './runScene';
import { SoloPause } from './soloPause';
import { benchmarkP90, benchmarkRestartsScene } from './benchmark';
import { bring } from './bring';
import { drawableViewport, viewportPixels } from './viewport';
import type { WreckModel } from './wrecks';
import { Landmarks } from '../world/landmarks';
import { RaceGate } from '../world/raceGate';
import { terrainHeight } from '../world/chunkGeometry';
import { ROAD } from '../world/road';
import { Sea } from '../world/sea';
import { lampOff } from '../world/lamps';
import { shareOf, TOWN } from '../world/regions';
import { coverAt, inTunnel, TUNNEL, workNear } from '../world/works';
import { vaultAt } from '../world/worksGeometry';

/** How far beside the middle of the road a camera may stand in a tunnel, m: 0.75 from the wall. */
const TUBE_ROOM = ROAD.outerEdge - 0.55;
/** The keys one needs first; the settings (Controls) list them all. */
const HINT = 'W/S drive · A/D steer · C camera · Esc menu';
/** The same hint for an automatic and for a manual gearbox. */
const withGears = (hint: string): readonly [string, string] => [hint, hint.replace('A/D steer', 'A/D steer · Q/E gears')];
const HINTS = withGears(HINT);
const PAUSE_HINT = 'Paused · Esc to resume';
/** How far off a friend's engine and another car are heard, m. */
const FRIEND_HEARD = 130, TRAFFIC_HEARD = 34;
const RIDE_HINT = 'C camera · hold right mouse to look · Esc menu';
/** Co-pilot: the driver behind fogged windows, the guide (taps switched on), and who may only see from their seat. */
const BLIND_HINTS = withGears('W/S drive · A/D steer · P wipe the glass');
const GUIDE_HINT = 'Arrow keys tap their shoulder · C camera';
const SEAT_HINT = 'Hold right mouse to look · Esc menu';
/** Two Drivers: whoever steers, and whoever has the pedals. */
const DUO_HINTS = { steers: 'A/D steer · Esc menu', pedals: 'W/S gas and brake · Space handbrake' } as const;
const WATCH_HINT = '[ ] change driver (or click a name) · C camera · hold right mouse to look';
const SOLO_CRASH_HINT = 'You crashed · R restart · hold right mouse to look';
const MULTI_CRASH_HINT = 'You crashed · Esc: ride along or watch · R vote to restart';
const BLOWN_HINT = 'The bomb went off · Esc: ride along or watch · R vote to restart';
/** In a mode that gives the car back. */
const BACK_HINT = 'You crashed · back on the road in a moment';
/** There so many lives in a row without a touch of the controls are the end of the run. */
const IDLE_LIVES = 3;
/** Shake of your own crash (E: amplitude from Δv; a crash is at least the 9 m/s threshold). */
const CRASH_SHAKE_DV = 12;
/** A car's, a character's or the number plates' file that did not come is asked for again after this long, ms. */
const ASK_AGAIN_MS = 10_000;
/** The number plates wait this long at most for their shader. */
const SHADERS_MS = 10_000;
/** The fog of Co-pilot waits so long for its shaders, then it is laid without them. */
const MIST_WAIT_MS = 8000;
/** Ghost wrecks drawn per kind (each traffic model, player cars); past it a claimed car is drawn opaque. */
const GHOST_SLOTS_PER_KIND = 24;
/** A car's last drawn pose still counts as "where we drew it" for the wreck blend this long, ms. */
const DRAWN_POSE_MS = 500;
/** Bumping: two cars still rub this long after the last step they touched in, ms (rubbing cars touch on and off). */
const RUB_MS = 100;
/** Faded other-player cars: stale connection or ghost. */
/** Our car has to stand this long before a change that can freeze the picture for a moment. */
const STANDING_MS = 1500;
/** Race: our place is said so long after our time at the gate. */
const PLACE_AFTER_MS = 1600;
const CHASE_TEXT_MS = 120;
/** While the boost pulls, the road rushes by as if one were so much faster, m/s. */
const BOOST_RUSH = 25;
/** A tap on the shoulder: by the cross of the gamepad (InputManager), and on which side one hears it. */
const CROSS: readonly (Tap | null)[] = [null, 'faster', 'brake', 'left', 'right'];
const SIDES: Readonly<Record<Tap, number>> = { left: -0.9, right: 0.9, faster: 0, brake: 0 };
/**
 * How far ahead the road is built. The road that carries the wheels is built when the car passes a multiple of 100 m; the drawn
 * one never at the same moment, or both fall on one frame (a small jerk every 100 m).
 */
const roadAhead = (drawDistance: number): number => (Math.abs(drawDistance % 100 - 50) > 30 ? Math.floor(drawDistance / 100 + 0.3) * 100 + 50 : drawDistance);
/** Lines that only list the keys: they go after a while. */
const KEY_HINTS = new Set<string>([...HINTS, RIDE_HINT, WATCH_HINT, ...BLIND_HINTS, GUIDE_HINT, SEAT_HINT, ...Object.values(DUO_HINTS)]);
/** The lane of the camera that shows the car, and this much to either side, stays empty, metres. */
const SHOW_CLEAR = 3.1;
/** Less than this is not a drive, metres. */
const DRIVE_FROM = 5;
/** A best distance shorter than this is not worth a word when you pass it, metres. */
const TELL_BEST_FROM = 300;
const ACROSS = new THREE.Vector3(1, 0, 0);
/** Friends' cars stand this far apart in the lobby, metres. */
const PARKED_APART = 6.6;
/** The menu shows a clear sunset unless the player picked something. */
const menuSky = (sky: Readonly<SkyChoice>): SkyChoice => ({ weather: sky.weather === 'random' ? 'clear' : sky.weather, time: sky.time === 'random' ? 'evening' : sky.time });
const ENERGY_HINT = 'The browser is limiting the frame rate (Energy Saver or battery saver). Plug in or turn it off for smoother play.';
/** Traffic drawn behind the camera: enough for the live mirror on Mid/High, minimal otherwise. */
const BEHIND_WITH_MIRROR = 200;
const BEHIND_WITHOUT_MIRROR = 80;
/** The world streams behind instead of ahead once the camera looks back by this much (forward z), and back again. */
const LOOK_BACK_Z = 0.25;
/** A car on screen this fast (m/s) is a drive, with the road streaming in and traffic around. */
const DRIVING_SPEED = 8;
/** Automatic steps back up to a better tier per visit (a machine that keeps falling back stays down). */
const MAX_TIER_RAISES = 2;
/** What the start-up benchmark measures: rain, spray, a wet road that mirrors, and every light on. */
const HARDEST_SKY: Readonly<SkyChoice> = { weather: 'storm', time: 'night' };
/** A car slowing by this much (m/s^2) shows its brake lights fully. */
const BRAKE_LIGHTS_AT = 3;
/** Show an object (and its parts) in the wet road's mirror. */
const IDENTITY = new THREE.Matrix4();
const STRAIGHT_AHEAD: HeadAngles = { yaw: 0, pitch: 0 };
const NO_PLAYERS: readonly PlayerInfo[] = [];

export type TierSource = 'auto' | 'manual';
export type GameMode = 'menu' | 'solo' | 'multi';

interface Benchmark { until: number; switchAt: number; works: number[]; intervals: number[]; resolve: (result: { p90: number; whole: boolean }) => void }

export class Game {
  readonly sim: Simulation;
  readonly ctx: RenderContext;
  /** Where the frame is drawn: HDR targets and the last pass, or straight to the canvas. */
  readonly picture: Picture;
  /** Fog with banks in it that hold the light (Medium, High). */
  private readonly air: AirVolume;
  private readonly airPixels = new THREE.Vector2();
  /** How far the shade from the depth has gone, 0..1. */
  private shadeSpared = 0;
  readonly chunks: ChunkManager;
  readonly carView: PlayerCarView;
  readonly rig: CameraRig;
  readonly input: InputManager;
  /** H, G, [ ], Esc (P3). App sets onEscape. */
  readonly runKeys: RunKeys;
  readonly hud: Hud;
  /** Catch-up of up to MAX_STEPS_PER_FRAME steps keeps the shared run clock without snaps down to 12 fps. */
  readonly stepper = new FixedStepper(PHYSICS_DT, MAX_STEPS_PER_FRAME);
  readonly trafficView: TrafficRenderer;
  readonly cabins: CabinRenderer;
  /** Number plates with the players' names (plates.ts): a file of its own, null until it is here with its shader. */
  plates: Plates | null = null;
  /** Our name on our own car outside a room (app.ts: the page may not be allowed to keep it, and another tab may have kept another one). */
  ownName = '';
  /** Lamps, head and tail lights, and their light on the road (P7). */
  readonly glows: Glows;
  private readonly roadLights: RoadLights;
  /** Police (render/police.ts): bit i of `policeMask` says that the car of slot i is a police car, of `policeLights` that its lights and siren are on. `calmLights`: they do not flash. */
  readonly police: PoliceCars;
  policeMask = 0;
  policeLights = 0;
  private chaseNext = 0;
  calmLights = false;
  /** Skid marks, tyre smoke, spray (P7). */
  readonly effects: RoadEffects;
  readonly rain: Rain;
  /** Rain on the cars themselves. */
  readonly paintWater = new PaintWater();
  readonly reflection: Reflection;
  /** What stands round the car, for its paint to mirror (liveMirror.ts): a file of its own that comes when High wants it. */
  private live: LiveMirror | null = null;
  private liveAsked = false;
  /** Size and lamps of each look of traffic (carModel.ts). */
  private readonly looks = LOOKS.map(trafficCar);
  /** Bonnet and side mirrors of the car the camera sits in, drawn with the world. */
  private readonly hood: THREE.InstancedMesh;
  private readonly hoodAt = new THREE.Matrix4();
  private readonly hoodColor = new THREE.Color();
  /** Bridges and sign gantries. */
  readonly landmarks: Landmarks;
  private readonly gate: RaceGate;
  readonly race = new RaceRun();
  private readonly raceShown: RaceShown = { order: this.race.order, count: 0, me: -1, length: 0, timeMs: 0, endsInMs: Number.NaN, left: '', right: '', note: '', place: '', of: '', tags: null };
  /** Modes with rules of their own: what they show and say. */
  private readonly modes: ModeView;
  private readonly ground: Ground = { viewing: false, crashed: false, ownZ: 0, watched: -1, key: 'R' };
  /** When the room had our time at the gate, and whether our place was told. */
  private finishAt = Number.NaN;
  private placeTold = false;
  readonly sea: Sea;
  private readonly camAhead = new THREE.Vector3();
  /** Colours and strengths of this frame's light. */
  readonly light = newLight();
  private readonly cabinLight = new THREE.Color();
  /** Each remote car's forward speed last frame, and how hard it brakes (0..1, smoothed). */
  private readonly remoteSpeed = new Float32Array(MAX_PLAYERS);
  private readonly remoteBrake = new Float32Array(MAX_PLAYERS);
  private ownBrake = 0;
  // The finish in slow motion (finishShow.ts): how far it is, what the picture keeps of the world, who drives meanwhile, the text.
  private readonly finish = new FinishShow();
  private readonly slow = new SlowView();
  private readonly roll = new RollOut();
  private readonly mood = newMood();
  private readonly finishScreen: FinishScreen;
  private readonly keptHits: Hits = { wrecks: [], count: 0, alpha: 0, originZ: 0 };
  /** How far this picture is between the last two physics steps. */
  private frameAlpha = 0;
  private readonly keptOwn: OwnView = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, speed: 0, steer: 0, gear: 1, rpm: 0 };
  /** Run time of the world on the picture while it is slow, s; when it began. Whose finish it is, and whether we ride with them. */
  private slowAt = Number.NaN;
  private slowFrom = Number.NaN;
  private finisher = -1;
  private finishRide = false;
  private finishWon = false;
  /** What the text says already: the place (-1: nothing yet) and the time (NaN: not known). */
  private saidPlace = -1;
  private saidTime = Number.NaN;
  /** Riding: the car and the run we last saw it in, and where it was, to see it go through the gate. */
  private rodeIn = -1;
  private rodeRun = -1;
  private rodeAt = Number.NaN;
  readonly mirror: RearMirror;
  readonly cockpit: Cockpit;
  readonly governor: Governor;
  readonly gpuTimer: GpuTimer;
  readonly perf: PerfOverlay;
  readonly sound = new SoundSystem();
  /** Engines of the other players' cars, as we hear them. */
  private readonly farEngines = Array.from({ length: MAX_PLAYERS }, () => new FarEngine());
  /** How hard the car we are in rubs along a wall, this frame. */
  private rubs = 0;
  private counted = '';
  /** B's crash, ragdoll and claim API on this simulation (adapter: crashPorts.ts). */
  readonly crashSim: SimulationCrashApi;
  /** P4: our crash, remote crashes and claims, the crash flow. */
  readonly crash: CrashDirector;
  /** The crash menu is due (multiplayer): App opens the run menu with the crash wording. */
  onCrashMenu: (kind: 'driver' | 'rider') => void = () => {};
  /** The crash of the car we ride in did not count after all: a crash menu that is open has to go. */
  onRideUndone: () => void = () => {};
  /** Solo: show your result after your crash (null: hide it again). */
  onSoloResult: (result: RunResult | null, outcome: DriveOutcome | null) => void = () => {};
  /** Points for close passes in the run on screen (while you drive). */
  readonly passes = new ClosePasses();
  private readonly nerves = new Nerves();
  private readonly slip = new Slipstream();
  private slipTold = false;
  private readonly shake = { strong: 0, weak: 0 };
  private readonly felt: Felt = { grooves: 0, speed: 0, slide: 0, scrub: 0, scrape: 0, shove: 0, airborne: false };
  /** The air a truck beside us pushes, -1..1 (to the left: positive). */
  private shove = 0;
  /** Your best solo drive on this computer. */
  best = new BestDrive(null);
  bestTeam = new BestTeam(null);
  private bestTold = false;
  /** Solo: how far this drive has come, metres; 0 once it has been counted. */
  private soloReached = 0;
  /** Solo with endless respawns: the first crash has been, and what counts for the record is written down. */
  private soloCounted = false;
  /** Solo: the pause panel opens or closes (Esc, or a restart while paused). */
  onSoloPause: (paused: boolean) => void = () => {};
  /** Solo waits: held start, pause panel, settings dialog. */
  private readonly pause = new SoloPause();
  tier: Tier;
  tierSource: TierSource = 'auto';
  /** Debug: pin the internal render height (e.g. 720 for the P1 exit check); disables the governor. */
  fixedInternalHeight: number | null = null;
  /** Debug: weather and time of day of solo runs (?sky=storm-night), whatever the settings say. */
  debugSky: SkyChoice | null = null;
  /** The sky of the frame being drawn (world/conditions.ts). */
  readonly conditions = newConditions();
  /** Debug: densest traffic everywhere (?traffic=dense). */
  denseTraffic = false;
  /** Called when the player cycles the quality with F4. */
  onTierOverride: (choice: TierName | 'auto') => void = () => {};
  readonly runHud: RunHud;
  /** What a MultiplayerSession drives: the simulation plus the renderer's resets of a new run. */
  readonly runHost: RunHost;
  private modeName: GameMode = 'menu';
  private session: MultiplayerSession | null = null;
  /** Other players' cars by slot, created the first time a slot is seen. */
  private readonly remoteViews: (PlayerCarView | null)[] = [];
  private readonly carMaterial: THREE.Material;
  private readonly propMat: THREE.Material;
  /** Detail of the players' cars for the quality level: 0 High, 1 Medium, 2 Low. */
  private heroLevel: PersonLevel = 2;
  /** Which cars are in the room in that detail or on their way to it (bit: place in CAR_IDS), and what is still to be made of them, a piece a picture. */
  private finerCars = 0;
  private middleCars = 0;
  private readonly toMake: (() => void)[] = [];
  private readonly courier: Courier;
  /** Who we are to look at, and which characters are here or on their way (one bit each, in the order of LOOK_IDS). */
  private ownLook: LookId = DEFAULT_LOOK;
  private peopleHere = 0;
  private readonly dashFriends = Array.from({ length: MAX_PLAYERS }, () => ({ z: 0, color: 0 }));
  private readonly fadedMaterial: THREE.Material;
  private readonly rPos = new THREE.Vector3();
  private readonly rRot = new THREE.Quaternion();
  // Graphics settings kept across tier changes (the governor and pacer keep the two caps).
  private readonly gfx: { shadows: boolean; viewDistance: ViewDistance } & PictureChoices = {
    shadows: true, viewDistance: 'normal', reflections: true, glow: true, smoothEdges: true, weather: 'full',
  };
  // Camera and display settings.
  private mouseSensitivity = 1;
  private invertLook = false;
  private defaultView: CameraMode = 'chase';
  private units: SpeedUnits = 'kmh';
  private readonly look = { x: 0, y: 0 };
  private readonly ownHead: HeadAngles = { yaw: 0, pitch: 0 };
  // The car the camera follows this frame (own car, or the watched car when riding or spectating).
  private focusSpeed = 0;
  private focusSteer = 0;
  private focusWorldZ = START_Z;
  /** While watching: the simulation's own floating origin, put back afterwards (null: not moved). */
  private simOriginZ: number | null = null;
  // The run HUD's "riding with / watching" line, rebuilt only when what it says changes.
  private viewerMode = '';
  private viewerCar = -2;
  private viewerHold = false;
  private viewerRoom: RoomSnapshot | null = null;
  // ---- P4 crash scene (E's render pieces: ragdoll view, windshield decals and shards, ghost wrecks)
  private readonly ragdolls: RagdollView;
  private readonly decals: WindshieldDecals;
  private readonly shards: GlassShards;
  private readonly ghosts: GhostWreckView;
  /** One context object for the director, updated every frame. */
  private readonly dctx: DirectorContext;
  private readonly ownSeats: number[] = [0];
  private readonly ownOccupants: number[] = [0];
  private readonly roadY = (z: number): number => this.sim.road.elevation(z);
  private readonly roadX = (z: number): number => this.sim.road.lateral(z);
  private readonly wreckModel: WreckModel = (s, t, rest, out, model) => ghostWreckPose(s, t, this.roadY, out, rest, this.roadX, model);
  private readonly wreckPose = newWorldPose();
  private readonly ghostPose = newWorldPose();
  private readonly pelvis = { x: 0, y: 0, z: 0 };
  private readonly burstPos = new THREE.Vector3();
  private readonly burstRot = new THREE.Quaternion();
  private readonly burstVel = new THREE.Vector3();
  /**
   * Where each player car was last drawn (world coordinates) and when (frame time, ms), for the 100 ms
   * wreck blend: kept a little while, since the room may hide an out car a frame before its crash plays.
   */
  private readonly drawnPoses: WorldPose[] = [];
  private readonly drawnValid: boolean[] = [];
  /** Friends' cars drawn as wrecks in this frame. */
  private readonly wreckDrawn: boolean[] = Array.from({ length: MAX_PLAYERS }, () => false);
  private readonly drawnAt: number[] = [];
  private frameNow = 0;
  /** Our car crashed (it is a wreck until restartRun): it goes back to its spawn slot when the run is over. */
  private carDirty = false;
  /** Run whose crash scene is on screen (-1: none); when it changes the scene is cleared. */
  private sceneRunId = -1;
  /** Our own car's windshield (a decal on our car; the cockpit's while we sit in it). */
  private windshield: WindshieldState = INTACT;
  private speedBlur = true;
  private readonly rTrail = new THREE.Vector3();
  private readonly rushPoint = new THREE.Vector3();
  private readonly sunward = new THREE.Vector3();
  private readonly lampAt = { x: 0, y: 0, z: 0 };
  /** How far inside a tunnel the camera and the car are, 0..1 (works.ts), and how far the eyes have got used to it. */
  private cover = 0;
  private carCover = 0;
  private eyes = 0;
  private eyesAt = Number.NaN;
  /** Seconds since it broke, and where it (and that of every other crashed car) was hit (glass.ts, hitShift). */
  private windshieldAge = 0;
  private windshieldHit = 0;
  private readonly wreckHit = new Float32Array(MAX_PLAYERS);
  /** Our crash's glass burst, played after the frame's origin shift (a rebase on the crash step would move it twice). */
  private readonly pendingBurst = newCrashReport();
  private pendingBurstSeed = 0;
  private burstPending = false;
  /** The rig follows our ragdoll (E's ragdoll camera). */
  private ragdollCamOn = false;
  /** What the camera has in focus where nobody drives, and what it is told for that. */
  private readonly focus = new Focus();
  private readonly subject: Subject = { kind: null, row: 0, at: new THREE.Vector3(), turn: new THREE.Quaternion(), half: new THREE.Vector3(), left: 0 };
  private fieldAsked = false;
  /** The cockpit's steering arms are hidden (we were thrown out of our car). */
  private armsHidden = false;
  private soloResultShown = false;

  private readonly roadTexture: THREE.Texture;
  private readonly simInput: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: false, stick: false, shift: 0 };
  private lastFrame = 0;
  private readonly pacer: FramePacer;
  private benchmark: Benchmark | null = null;
  private viewport = { width: 1, height: 1 };
  /** The canvas gets its new size right before the next render: resizing clears it (a black frame otherwise). */
  private resizePending = true;
  private readonly canvasSize = new THREE.Vector2();
  /** The camera looks back along the road: road and traffic reach that way (see updateLookBack). */
  private lookingBack = false;
  /** The weather and time of day the player chose for solo runs. */
  private wantedSky: Readonly<SkyChoice> = RANDOM_SKY;
  /** And how full the road is then. Never in a room, where everybody has what the leader picked. */
  private wantedTraffic: TrafficLevel = DEFAULT_TRAFFIC;
  /** Solo: a crash is not the end of the drive. */
  private wantedEndless = false;
  /** Where the camera that shows the car stands, metres from the middle of the road: no traffic there. */
  private showLane = 0;
  /** R between two runs of a room: true if it did something (the app: ready for the next one). */
  onLobbyRestartKey: () => boolean = () => false;
  /** Best tier the governor stepped down from since the player or the benchmark chose one (null: none). */
  private droppedFrom: TierName | null = null;
  private tierRaises = 0;
  private hintText = '';
  private readonly pos = new THREE.Vector3();
  private readonly rot = new THREE.Quaternion();
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
  private readonly vel = new THREE.Vector3();
  /** The car as the camera in it sees it: with some of the body's lean and dive. */
  private readonly seenPos = new THREE.Vector3();
  private readonly seenRot = new THREE.Quaternion();
  private readonly trafficCars: TrafficCar[] = [];
  private readonly tPos = new THREE.Vector3();
  private readonly tRot = new THREE.Quaternion();
  private readonly tPt = { x: 0, y: 0, z: 0 };
  private readonly tTan = { x: 0, z: 0 };
  private readonly boxOffset = new THREE.Vector3();
  // Rolling performance samples (one second's worth), read by the overlay.
  private readonly intervals: number[] = [];
  private readonly cpuTimes: number[] = [];
  private readonly physicsTimes: number[] = [];
  private readonly perfStats = { fps: 0, intervalP90: 0, cpuP90: 0, physicsMedian: 0, physicsP99: 0 };
  private perfWindowStart = 0;
  /** The player car the camera watches (-1: none, or our own). */
  private watchedNow = -1;
  private frameCalls = 0;
  private frameTris = 0;

  constructor(readonly renderer: THREE.WebGLRenderer, seed: number, tierName: TierName, readonly gpuName: string) {
    this.tier = this.tierFor(tierName);
    this.pacer = new FramePacer(this.tier.targetFps);
    this.sim = new Simulation(seed);
    this.crashSim = new SimulationCrashApi(this.sim);
    this.crash = new CrashDirector(this.crashSim, {
      hardHit: (dv) => this.onHardHit(dv),
      ownCrash: (crash, seed) => this.onOwnCrash(crash, seed),
      remoteCrash: (car, state, seed) => this.onRemoteCrash(car, state, seed),
      ragdollOf: (id, playerId) => this.ragdolls.assign(id, playerId, slotColor(playerId), this.lookOf(playerId)),
      rideUndone: () => this.onRideUndone(),
      wreckGone: (at) => { if (Math.abs(at.pz - this.focusWorldZ) < 250) this.cloud(at.px, at.py, at.pz - this.originZ, 0, 0); },
    });
    this.dctx = {
      solo: true, you: 0, runSeed: 0, runActive: false, ownSeats: this.ownSeats, ownOccupants: this.ownOccupants,
      net: null, events: null, wreckModel: this.wreckModel, carOf: (slot) => (this.session ? this.session.carOf(slot) : this.sim.car.id), lastDrawnPose: (slot, out) => this.lastDrawnPose(slot, out),
    };
    for (let i = 0; i < MAX_PLAYERS; i++) {
      this.drawnPoses.push(newWorldPose());
      this.drawnValid.push(false);
      this.drawnAt.push(Number.NEGATIVE_INFINITY);
    }
    this.picture = new Picture(renderer);
    this.air = new AirVolume(renderer);
    this.courier = new Courier(renderer);
    this.picture.setOptions(this.tier);
    this.bringField();
    this.air.setLevel(volumeLevel(this.tier));
    WORLD.kdEdgeOn.value = this.tier.name === 'low' ? 0 : 1;
    setRichShaders(this.tier.rich);
    this.ctx = createScene(renderer, this.tier);
    renderer.info.autoReset = false; // count draw calls across all passes (shadow, mirror, world, cockpit)
    const shadows = this.tier.shadowMapSize > 0;
    this.roadTexture = createRoadTexture(this.tier.anisotropy);
    const roadMat = patchSurface(new THREE.MeshLambertMaterial({ map: this.roadTexture }), 'road');
    const decorMat = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'decor');
    const propMat = this.propMat = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'prop');
    const plantMat = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'plant');
    const leafMat = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'leaf');
    const townMat = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'town');
    this.chunks = new ChunkManager(this.sim.road, this.sim.physics, this.ctx.scene, roadMat, decorMat, propMat, plantMat, leafMat, townMat, shadows, patchSurface(new THREE.MeshLambertMaterial(), 'works'));
    this.sea = new Sea(this.sim.road, this.ctx.scene);
    this.chunks.setPlants(this.tier.plants);
    this.chunks.setNearDetail(this.tier.name !== 'low');
    this.landmarks = new Landmarks(this.sim.road, this.sim.physics, this.ctx.scene, propMat, (map) => patchSurface(new THREE.MeshLambertMaterial({ map }), 'prop'), DECOR_LAYER);
    this.gate = new RaceGate(this.sim.road, this.sim.physics, this.ctx.scene, propMat, (map) => patchSurface(new THREE.MeshLambertMaterial({ map }), 'prop'), DECOR_LAYER);
    this.chunks.setAhead(roadAhead(this.tier.drawDistance));

    // (Shadows from both sides of the sheet metal: a car has no floor, and light would come through the bonnet.)
    this.carMaterial = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true, shadowSide: THREE.DoubleSide }), 'paint');
    this.fadedMaterial = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true, opacity: GHOST_OPACITY }), 'faded');
    this.carView = new PlayerCarView(this.carMaterial, shadows, slotColor(0), this.fadedMaterial);
    this.ctx.scene.add(this.carView.root);
    this.hood = new THREE.InstancedMesh(playerCar(DEFAULT_CAR).hood, coatOf(this.carMaterial, playerCar(DEFAULT_CAR).id), 1);
    this.hood.setColorAt(0, this.hoodColor);
    moving(this.hood);
    this.hood.frustumCulled = false;
    this.hood.receiveShadow = true;
    this.hood.visible = false;
    this.hood.renderOrder = -2; // (as in playerCarView.ts)
    this.ctx.scene.add(this.hood);
    for (let i = 0; i < MAX_PLAYERS; i++) this.remoteViews.push(null);
    const trafficMaterial = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true, shadowSide: THREE.DoubleSide }), 'traffic');
    this.trafficView = new TrafficRenderer(this.ctx.scene, trafficMaterial, TIERS.high.maxTraffic, shadows);
    this.chunks.plantShadows.share(this.trafficView.shadows.uniforms);
    this.cabins = new CabinRenderer(this.ctx.scene);
    this.glows = new Glows(this.ctx.scene, LIGHTS_LAYER);
    this.roadLights = new RoadLights(this.glows, this.air);
    this.police = new PoliceCars(this.ctx.scene, this.carMaterial, this.fadedMaterial, 1 << MIRRORED_LAYER);
    this.police.setShadows(shadows);
    this.effects = new RoadEffects(this.ctx.scene, this.sim.road);
    this.rain = new Rain(this.ctx.scene);
    this.reflection = new Reflection();
    this.ctx.sky.mesh.layers.enable(LIGHTS_LAYER);
    for (const o of [...this.chunks.props, ...this.landmarks.meshes, ...this.gate.meshes, ...this.trafficView.bodies, this.carView.root]) mirrored(o);
    // P4 crash pieces (E), sharing existing materials so a crash compiles no new shader.
    this.ragdolls = new RagdollView(this.ctx.scene, this.cabins.avatars.body.material as THREE.Material);
    this.decals = new WindshieldDecals(this.ctx.scene, MAX_PLAYERS);
    this.shards = new GlassShards(this.ctx.scene, trafficMaterial);
    this.trafficView.setDetail(this.tier.carDetail, this.tier.name === 'high' ? 26 : this.tier.name === 'mid' ? 13 : 0);
    this.setHeroDetail();
    this.ghosts = new GhostWreckView(this.ctx.scene, GHOST_SLOTS_PER_KIND, this.fadedMaterial);
    this.ghosts.setShadows(shadows);
    this.applyCrashTier();

    this.rig = new CameraRig(1, this.tier.drawDistance + 60);
    this.rig.crash.around = this.surroundings();
    this.rig.trackside.beside = this.roadside(this.rig.crash.around);
    this.rig.camera.layers.enable(DECOR_LAYER);
    this.mirror = new RearMirror(this.tier);
    this.cockpit = new Cockpit(this.mirror.texture);
    this.cockpit.setMirrorTexture(this.mirror.texture, this.mirror.live);
    this.police.cabinOf = { scene: this.cockpit.scene, camera: this.cockpit.camera, mirrors: this.cockpit.mirrorSurfaces, painted: () => !this.mirror.live };

    this.gpuTimer = new GpuTimer(renderer.getContext() as WebGL2RenderingContext);
    this.governor = new Governor(this.tier, this.gpuTimer.available);
    this.input = new InputManager(renderer.domElement);
    this.runKeys = new RunKeys(() => this.input.isBlocked);
    this.hud = new Hud(document.getElementById('hud')!);
    this.setHint(HINT);
    this.perf = new PerfOverlay(document.getElementById('overlay')!);
    this.runHud = new RunHud(document.getElementById('run')!);
    const modeHud = new ModeHud(document.getElementById('run')!);
    this.finishScreen = new FinishScreen(document.getElementById('run')!, () => this.finish.skip());
    this.modes = new ModeView({
      race: (shown) => this.runHud.race(shown, this.units, this.frameNow),
      alarm: (alarm, hurry, big, small, share) => modeHud.show(alarm, hurry, big, small, share),
      tell: (big, small) => this.hud.tell(big, small),
      sound: (name) => { if (!this.finish.on) this.sound.play(name, 'ui'); }, // (the finish has its own)
      far: (m) => formatDistance(m, this.units),
      vanish: (slot) => this.vanishCar(slot),
      slipped: () => { this.sim.boost.level = 1; return `Boost ready: press ${this.extraKey}`; },
    }, this.race, this.raceShown);
    this.chunks.update(this.sim.worldZ());
    const sim = this.sim;
    this.runHost = {
      snapshot: sim.snapshot,
      startRun: (seed, slot, car, sky, race, tune, traffic) => this.startRun(seed, slot, sky, car, race, tune, traffic),
      retune: (tune, ghost) => { sim.retune(tune, ghost); if (tune === 'police') sim.boost.clear(); },
      comeBack: (z, speed, beside, ghostMs) => this.comeBack(z, speed, beside, ghostMs),
      blowUp: () => { sim.blowUp(); },
      setBumps: (on) => {
        sim.setBumps(on);
        return sim.bumps;
      },
      setClockFrozen: (frozen) => sim.setClockFrozen(frozen),
      syncRunTime: (seconds) => sim.syncRunTime(seconds),
      setPaused: (paused, pausedForSeconds) => sim.setPaused(paused, pausedForSeconds),
      restoreCar: (state) => {
        sim.restoreCar(state);
        this.afterRestart();
      },
    };
    this.parkIdleCar(); // the start menu is up: traffic must not ram the car behind it
    for (const id of PICTURED) if (isShown(id)) this.keepReady(id); // (the car one begins with)
    void bring(() => import('../render/plates'), ASK_AGAIN_MS).then(async (m) => {
      const plates = new m.Plates(this.ctx.scene);
      mirrored(plates.mesh);
      // (Their shader first, or the picture would stand still for it. But they come in any case: a browser may never say that it is done.)
      await Promise.race([this.compileAhead().catch(() => {}), new Promise((resolve) => setTimeout(resolve, SHADERS_MS))]);
      this.plates = plates;
    });
    this.needFarShadows();
  }

  /** The sun's shadows far ahead (High), once their file is here. */
  private farShadows: FarShadows | null = null;
  private farComing = false;
  private scaleCap = 1;
  private needFarShadows(): void {
    const on = this.tier.shadowMapSize > 0;
    this.farShadows?.setLevel(this.tier.name, on);
    if (this.farShadows || this.farComing || !on || this.tier.name !== 'high') return;
    this.farComing = true;
    void bring(() => import('../render/farShadows'), ASK_AGAIN_MS).then((m) => {
      this.farShadows = new m.FarShadows(this.ctx, this.chunks, [...this.landmarks.meshes, ...this.gate.meshes]);
      this.farShadows.setLevel(this.tier.name, this.tier.shadowMapSize > 0);
    });
  }

  get mode(): GameMode { return this.modeName; }

  /**
   * End the startup benchmark (at its deadline, or `early` because the player started solo or a room): its
   * result is resolved (NaN with too few frames: the GPU hint stands), dense traffic and the camera go back,
   * and only the idle menu scene is restarted, never a run the player started (see benchmark.ts).
   */
  private finishBenchmark(early: boolean): void {
    const b = this.benchmark;
    if (!b) return;
    this.benchmark = null;
    setTrafficDensityOverride(this.denseTraffic && this.modeName !== 'multi' ? DENSEST_SKIP : null);
    // In a room the session applies the run itself (it waits for the benchmark to finish).
    if (benchmarkRestartsScene(this.modeName, early)) this.idleScene();
    this.rig.setMode(this.defaultView);
    b.resolve({ p90: benchmarkP90(b.works, early ? null : b.intervals), whole: !early });
  }

  /** Solo drive: a fresh run from the first slot, held until the player drives off; R restarts at once. */
  startSolo(): void {
    this.finishBenchmark(true); // the player is driving now: no dense traffic, camera switches or late restart
    this.leaveSession();
    this.modeName = 'solo';
    this.sim.chooseSky(this.wantedSky);
    this.rig.setMode(this.defaultView);
    this.restartRun();
  }

  /** Back to the start menu: the car stands on the shoulder at the start while traffic flows. */
  showMenu(): void {
    this.leaveSession();
    this.modeName = 'menu';
    this.idleScene();
  }

  /** The scene behind the start menu (and a lobby reached from solo). */
  private idleScene(): void {
    if (this.modeName === 'menu' && !this.benchmark) this.sim.chooseSky(menuSky(this.wantedSky));
    this.restartRun();
    this.parkIdleCar();
    this.sim.chooseSky(this.wantedSky); // for the run that comes
  }

  private parkIdleCar(): void {
    this.sim.parkOnShoulder();
    this.afterRestart();
  }

  /** Esc in solo: the pause panel (not over your crash result, which has its own buttons). */
  toggleSoloPause(): void {
    if (this.modeName !== 'solo' || this.benchmark || (this.soloResultShown && !this.pause.menu)) return;
    this.pause.menu = !this.pause.menu;
    this.onSoloPause(this.pause.menu);
  }

  /** The settings dialog opened or closed: solo stands still meanwhile, a room's run goes on. */
  setSettingsOpen(open: boolean): void {
    this.pause.settings = open;
    this.input.setBlocked(open);
  }

  /** Hand the run to a multiplayer session (it calls back through `runHost`). */
  enterMultiplayer(session: MultiplayerSession): void {
    this.finishBenchmark(true); // the room's traffic must match everyone's: no benchmark density from here
    this.leaveSession();
    // Nothing of a solo run (a wreck, its ragdoll, a held clock) follows us into the room.
    // (Nor of the room before, after "Try again": its run may be kilometres down another road.)
    const fresh = this.modeName === 'menu' && !this.carDirty && !this.crash.flow.crashed;
    this.modeName = 'menu';
    if (!fresh) this.idleScene();
    this.modeName = 'multi';
    this.session = session;
    this.sceneRunId = -1;
    session.onHorn = (car) => this.playHorn(car);
    session.onTap = (way) => this.feelTap(way);
    this.rig.setMode(this.defaultView);
    // Shared traffic must match every other player's: no debug density override in a room.
    if (!this.benchmark) setTrafficDensityOverride(null);
  }

  /** Nobody is at the wheel: the others would never get to another run. */
  private leaveIdle(session: MultiplayerSession): void {
    session.leaveCar(true);
    this.hud.tell('You are out', 'Nobody was at the wheel', true);
  }

  /** The car stands at the side of the road and nobody touches anything: ask, and then leave it. */
  private watchWheel(session: MultiplayerSession): void {
    const left = this.wheel.left(performance.now(), session.touchedAt, session.driving && Math.abs(this.sim.snapshot.speed) < 1, session.othersHere, session.online), s = Math.ceil(left / 1000);
    if (s === this.wheelTold) return;
    this.wheelTold = s;
    if (s === 0) this.leaveIdle(session);
    else if (s < Infinity) this.hud.tell('Still there?', `Press any key, or you leave the car in ${s} s`, true);
  }
  private readonly wheel = new AtWheel();
  private wheelTold = Infinity;

  /** We are police with a runner right in front of us: the sign is enough. (Whose clock only waits after a crash has to be found first.) */
  private staysBehind(session: MultiplayerSession): boolean {
    const at = session.sight.catching(session.you);
    return at >= 0 && session.sight.waits(at) === 0;
  }

  /** Start a shared run on a spawn slot (multiplayer): like restartRun, with the room's seed, weather, traffic and car. */
  startRun(seed: number, slot: number, sky: Readonly<SkyChoice>, car: CarId | undefined, race: Readonly<RaceChoice>, tune: Tune, traffic: TrafficLevel): void {
    this.newRace(race);
    this.idleLives = 0;
    this.steered = false;
    if (this.sim.takeRoad(seed)) this.newRoad();
    this.sim.restartRun(seed, slot, car, sky, trafficOf(race), tune, traffic);
    this.carView.setBodyColor(slotColor(slot));
    this.afterRestart();
    this.resetCrashScene();
    this.settleTier();
  }

  /**
   * Our car crashed, and the mode gives it back: on the road again near world z `z`. The picture jumps there; of our crash nothing stays,
   * nor of the traffic we hit (we come back a little behind it), while the wrecks of others do.
   */
  private comeBack(z: number, speed: number, beside = -1, ghostMs?: number): void {
    // (Nobody at the wheel, life after life: the others would never get to another run.)
    this.idleLives = this.steered ? 0 : this.idleLives + 1;
    this.steered = false;
    if (this.session?.online && this.idleLives >= IDLE_LIVES) return this.leaveIdle(this.session);
    const session = this.session, you = Math.max(0, session?.you ?? 0), turn = session?.turnBack() ?? 0, others = this.inTheWayAt(z, you);
    // (Who sees nothing comes back where the traffic is as slow as they are, behind whoever is there; whoever sees, where there is room.)
    const p = beside >= 0 ? session!.remotes[beside].pose : null;
    const at = session?.blind ? { z: z - APART * turn, lane: 0 } : p ? placeWith(this.sim.trafficSeed, this.sim.runTime, z, this.sim.road.offsetAt(p.px, p.pz), turn) : placeBack(this.sim.trafficSeed, this.sim.runTime, z, speed, you, others, turn, ghostMs !== undefined);
    if (session?.blind) for (let k = 0; k < others.length; k++) if (Math.abs(others[k].z - at.z) < APART - 2 && Math.abs(others[k].offset - ROAD.laneOffset(0, -1)) < ROAD.laneWidth * 0.75) { at.z -= APART; k = -1; }
    this.sim.comeBack(at.z, ROAD.laneOffset(at.lane, -1), speed, ghostMs);
    this.race.moved();
    this.afterRestart();
    this.crash.comeBack(you);
    this.leaveRagdollCamera();
    this.setWindshield(INTACT);
    this.shards.clear();
    this.burstPending = false;
    this.carDirty = false;
    this.drawnValid[you] = false;
    this.onRideUndone(); // (a crash menu that was opened by hand)
  }

  /** Solo with endless respawns, after a crash at run time `crashMs`: back on the road a moment later. The record is what we reached before the first one. */
  private soloBack(crashMs: number): void {
    const crash = this.sim.snapshot.crash;
    if (!this.soloCounted) {
      this.soloCounted = true;
      this.soloReached = 0;
      const far = this.crash.soloDistance, now = this.best.finish(far, this.passes.points);
      this.hud.tell(now.distance ? 'New record' : `Crash after ${formatDistance(far, this.units)}`, now.distance ? `${formatDistance(far, this.units)}. From here on it is for fun` : 'This counts for your record. From here on it is for fun');
    }
    if (crash && this.sim.snapshot.runTime * 1000 >= crashMs + COME_BACK_MS) this.comeBack(Math.max(START_Z, crash.pz - COME_BACK_M), speedBack(Math.hypot(crash.vx, crash.vz)));
  }

  /** The others' cars and wrecks near world z `z`, for whoever comes back there. (What we hit ourselves is gone by then.) */
  private inTheWayAt(z: number, you: number): Other[] {
    const list: Other[] = [], { road } = this.sim, wrecks = this.crash.wrecks, now = this.session?.timelineMs() ?? this.sim.snapshot.runTime * 1000;
    const add = (x: number, at: number, speed: number): void => { if (Math.abs(at - z) < 600) list.push({ z: road.alongAt(x, at), offset: road.offsetAt(x, at), speed }); };
    for (let i = 0; i < MAX_PLAYERS; i++) if (i !== you && this.drawnValid[i]) add(this.drawnPoses[i].px, this.drawnPoses[i].pz, this.wreckDrawn[i] ? 0 : this.remoteSpeed[i]);
    for (let i = 0; i < wrecks.trafficCount; i++) if (!wrecks.trafficAt(i).own) { const g = wrecks.trafficPose(i, now, this.frameNow, this.wreckModel, this.ghostPose); add(g.px, g.pz, 0); }
    return list;
  }

  /** Another run: its gate, if it is a race, and nobody through it yet. */
  private newRace(race: Readonly<RaceChoice>): void {
    this.endFinish();
    this.race.reset();
    this.gate.setRace(race.km);
    this.finishAt = Number.NaN;
    this.placeTold = false;
    this.drove.clear();
  }

  /** After a physics step of our own car in a room: through the gate, or a touch of the traffic in a strict race. */
  private raceStep(session: MultiplayerSession, race: Readonly<RaceChoice>, now: number): void {
    const snap = this.sim.snapshot;
    if (race.strict && snap.touchCount > 0) this.race.touch(now);
    if (this.crash.flow.crashed) return; // (a wreck that slides through the gate has not finished; the car may come back)
    const at = this.race.step(race.km, this.sim.worldZ(), snap.runTime * 1000);
    if (!(at === at)) return;
    if (this.race.touchDue(Number.POSITIVE_INFINITY)) this.touchedOut(session); // touched on the last metres
    else {
      session.reportFinish(at);
      if (this.race.crossed && !session.team?.alone) this.startFinish(session, session.you, false);
    }
  }

  /** The car we drive or ride in goes through the gate: from the next picture on we see it slowly. */
  private startFinish(session: MultiplayerSession, who: number, ride: boolean): void {
    const calm = this.fewFlashes?.matches ?? false;
    this.finish.start(session.chase ? 'escape' : 'race', calm);
    this.finisher = who;
    this.finishRide = ride;
    this.finishWon = false;
    this.finishKm = session.timelineRace.km;
    this.bestOf = session.duo ? `duo${this.finishKm}` : this.finishKm;
    this.saidPlace = -1;
    this.saidTime = Number.NaN;
    this.slow.clear();
    this.slowAt = this.slowFrom = Number.NaN;
    this.finishMs = this.teamBefore = Number.NaN;
    this.finishPlace = 0;
    this.finishPeeked = this.finishAlone = false;
    if (!ride && !calm) { this.roll.begin(this.sim); this.sim.coast(true); }
    if (!calm) this.sound.play('sink', 'ui', 0.9);
  }

  /** It is over, or something else is on the picture now: everything as always, at once. */
  private endFinish(): void {
    this.sim.coast(false);
    if (!this.finish.on && !this.finishShown) return;
    if (this.finish.past) this.rig.cut();
    this.finish.stop();
    this.finishShown = false;
    this.finishScreen.hide(true);
    this.finishScreen.hush(false);
    this.finishScreen.soften(this.renderer.domElement, null);
    this.picture.mood.set(0, 1, 0, 0);
    this.rig.drama = 0;
    this.mood.slow = 0;
  }
  private finishShown = false;
  /** The time and the place of whoever is on the picture, once the room has said them; and the length of the race. */
  private finishMs = Number.NaN;
  private finishPlace = 0;
  private finishKm = 0;
  private bestOf: number | string = 0;
  /** Co-pilot: that team has peeked, it was alone on the road, and its best time before (NaN: not looked up yet). */
  private finishPeeked = false;
  private finishAlone = false;
  private teamBefore = Number.NaN;
  /** What only that mode shows: it comes when the mode is picked. */
  private blind: BlindView | null = null;
  private mist: Mist | null = null;
  private mistComing = false;
  private blindNext = 0;
  /** Whether anybody has touched the pedals or the wheel since our car came back last, and how many lives in a row nobody did. */
  private steered = false;
  private idleLives = 0;
  /** The fog lay in the windows in the last picture. */
  private fogged = false;
  private sightless = false;
  private readonly blindDir = new THREE.Vector3();
  private readonly blindShown: BlindShown = { part: null, hearts: HEARTS, line: '', late: 0, road: null, z: 0, gate: Infinity, far: (m) => formatDistance(m, this.units) };
  /** We see from our seat alone; and the view we had before. */
  private seatOnly = false;
  private freeView: CameraMode = 'chase';
  /** Everybody seen driving in this run: whoever is out by now was a rival, too. */
  private readonly drove = new Set<number>();

  /** Riding along: the car drives through the gate on our timeline, which is later than its driver's. */
  private rideThrough(session: MultiplayerSession): void {
    const car = session.watchedCar, run = session.timelineRunId, race = run >= 0 ? session.timelineRace : CRUISE, z = this.focusWorldZ, same = car === this.rodeIn && run === this.rodeRun, was = same ? this.rodeAt : Number.NaN;
    this.rodeIn = car; this.rodeRun = run; this.rodeAt = z;
    if (race.km === 0 || car < 0 || session.viewMode !== 'ride' || session.police(car) || this.crash.flow.cameraOnRagdoll || this.finish.on) return; // (whoever crashed before and rides along now sees it like everybody)
    const gate = gateZ(race.km);
    if (was < gate && z >= gate && z - was < 40 && !session.team?.alone) this.startFinish(session, car, true);
  }

  /**
   * The finish, once a picture, after our car (or the one we ride in) has its place at run time `t`, s: while it is slow, everything
   * that is drawn from here on is what was a moment ago. Returns how many seconds the picture goes on.
   */
  private showFinish(session: MultiplayerSession | null, viewing: boolean, seconds: number, t: number): number {
    if (session && viewing) this.rideThrough(session);
    const f = this.finish;
    if (!f.on) { if (this.finishShown) this.endFinish(); return seconds; }
    // Whatever changes what there is to see ends it: a crash, a new seat, the lobby, or the police had us just before the gate.
    if (!session || viewing !== this.finishRide || (viewing && session.watchedCar !== this.finisher) || (viewing ? this.crash.flow.cameraOnRagdoll : this.crash.flow.crashed) || this.inLobby(session) || (f.kind === 'escape' && session.police(this.finisher))) { this.endFinish(); return seconds; }
    this.finishShown = true;
    this.finishScreen.hush(!f.calm);
    const pace = f.past ? paceAt(f.ms) : 1, was = f.past;
    f.step(seconds);
    if (was && !f.past) { // back in the present, and the wheel is ours again
      this.sim.coast(false);
      this.rig.cut();
    }
    let on = seconds;
    if (f.past && Number.isFinite(t)) {
      if (!(this.slowAt === this.slowAt)) this.slowAt = this.slowFrom = t;
      if (!(this.slow.to > this.slowFrom + SHOWN_SECONDS + 0.2)) this.keepPicture(session, viewing, t);
      const next = Math.min(t, this.slowAt + seconds * pace);
      on = Math.max(0, next - this.slowAt);
      this.slowAt = next;
      if (this.slow.show(next)) {
        const o = this.slow.own;
        this.slow.friends[this.finisher].faded = false; // (whoever is through the gate is a ghost: not on this picture)
        this.pos.set(o.px, o.py, o.pz - this.originZ); this.rot.set(o.qx, o.qy, o.qz, o.qw); this.vel.set(o.vx, o.vy, o.vz);
        this.focusSpeed = o.speed; this.focusSteer = o.steer; this.focusWorldZ = o.pz;
      }
    }
    // The room forgets both when the run ends, and that may be in the middle of this.
    const mine = findPlayer(session.state.room, this.finisher)?.finish;
    if (mine !== undefined) {
      this.finishMs = mine;
      this.finishPlace = this.placeCertain(session, this.finisher) ? this.race.placeOf(this.finisher) : 0;
      this.finishPeeked = blindCar(session.blind, this.finisher)?.peek !== undefined;
      this.finishAlone = session.teams?.length === 1 && session.teams[0].hits < HEARTS; // (the best time is one with three hearts, also when they do not run out)
    }
    if (f.text) this.tellFinish();
    if (!f.text) this.finishScreen.hide();
    const m = moodAt(f.ms, f.calm, this.finishWon, this.mood);
    this.picture.mood.set(m.blur, m.colour, m.dark, m.warm);
    this.finishScreen.soften(this.renderer.domElement, this.picture.hdr || f.calm ? null : m);
    this.rig.drama = f.past ? f.ms / FINISH.back : 0;
    return on;
  }

  private keepPicture(session: MultiplayerSession, viewing: boolean, t: number): void {
    const o = this.keptOwn, snap = this.sim.snapshot, engine = viewing ? this.farEngines[this.finisher] : snap;
    o.px = this.pos.x; o.py = this.pos.y; o.pz = this.pos.z + this.originZ; o.qx = this.rot.x; o.qy = this.rot.y; o.qz = this.rot.z; o.qw = this.rot.w;
    o.vx = this.vel.x; o.vy = this.vel.y; o.vz = this.vel.z; o.speed = this.focusSpeed; o.steer = this.focusSteer; o.gear = engine.gear; o.rpm = engine.rpm;
    const h = this.keptHits; h.wrecks = snap.wrecks; h.count = viewing ? 0 : snap.wreckCount; h.alpha = this.frameAlpha; h.originZ = this.originZ;
    this.slow.keep(t, o, viewing ? null : snap.wheels, session.remotes, h);
  }

  /** What the big text says: the room has the time a moment after the gate, and by now the place is certain, too. */
  private tellFinish(): void {
    const mine = this.finishMs, known = mine === mine, place = this.finish.kind === 'escape' ? 0 : this.finishPlace, first = this.saidPlace < 0;
    if (known && !this.finishRide) this.placeTold = true;
    if (place === this.saidPlace && Object.is(mine, this.saidTime)) return;
    this.saidPlace = place;
    this.saidTime = mine;
    const w = finishWords(this.finish.kind, place, this.drove.size, place > 0 ? ordinal(place) : '', known ? formatRaceTime(mine) : '', `${this.finishKm} km`, known ? this.teamNote(mine) : '');
    if (first || w.won !== this.finishWon) { this.finishScreen.show(w.big, w.small, w.won, this.finish.calm); this.sound.play(w.won ? 'win' : 'finish', 'ui', 0.95); } else this.finishScreen.tell(w.small);
    this.finishWon = w.won;
  }

  // ---------------------------------------------------------------- Co-pilot

  /** After a peek the first through the gate may not be the first: only when nobody is on the way any more is the place certain. */
  private placeCertain(session: MultiplayerSession, slot: number): boolean {
    const room = session.state.room, car = blindCar(session.blind, slot);
    if (!room || car?.peek === undefined) return true;
    for (const p of room.players) if (p.id !== slot && p.role === 'driver' && hasCar(p) && p.finish === undefined && !blindCar(session.blind, p.id)?.alone) return false;
    return true;
  }

  /** What stands after the time of a team: the price of the peek, and alone on the road how it was before. */
  private teamNote(ms: number): string {
    if (this.finishAlone && Number.isNaN(this.teamBefore)) this.teamBefore = this.bestTeam.finish(this.bestOf, ms);
    const before = this.finishAlone ? this.teamBefore : 0;
    return `${this.finishPeeked ? ', 5 s of it for the wipe' : ''}${before > 0 ? (ms < before ? `  \u00b7  New best! Before: ${formatRaceTime(before)}` : `  \u00b7  Best: ${formatRaceTime(before)}`) : ''}`;
  }

  /** Our guide taps our shoulder: heard on that side, felt in the gamepad, seen at that edge of the picture. */
  private feelTap(way: Tap): void {
    this.blind?.tap(way);
    this.sound.play('tap', 'ui', 1, SIDES[way], 0, way === 'faster' ? 1.3 : way === 'brake' ? 0.72 : 1);
    if (way === 'brake') this.sound.play('tap', 'ui', 1, 0, 0.24, 0.72);
    this.input.jolt(way === 'brake' ? 0.9 : 0.5, way === 'brake' ? 220 : 110);
  }

  /** The fog in our windows, the hearts, the guide's notes; and whoever may only see from their seat does. `blind`: we drive, and see nothing outside. */
  private showBlind(session: MultiplayerSession | null, viewing: boolean, blind: boolean, now: number): void {
    const room = session?.state.room, team = session?.blind ? session.team : null, s = this.blindShown;
    if (room && !(this.blind && this.mist) && now >= this.blindNext && (modeOf(room.race) === 'copilot' || session?.blind)) {
      this.blindNext = now + 5000; // (asked again if it does not come)
      import('../ui/blindView').then((m) => { this.blind ??= new m.BlindView(document.getElementById('run')!); }, () => {});
      import('../render/mist').then(async (m) => {
        if (this.mist || this.mistComing) return;
        this.mistComing = true;
        // Laid before its shaders are made it held the driver's picture for one to four seconds. (Until then: `sightless`.)
        try {
          const mist = new m.Mist(this.cockpit), made = Promise.all([this.compileAhead(), mist.ready(this.renderer)]);
          await Promise.race([made, new Promise((go) => setTimeout(go, MIST_WAIT_MS))]).catch(() => {});
          this.mist = mist;
        } finally { this.mistComing = false; } // (without it the next try after five seconds would not be made)
      }).catch(() => {});
    }
    // (Until the fog is there, a plain cover: nobody drives with a clear view.)
    if (this.sightless !== (blind && !this.mist)) document.body.classList.toggle('sightless', (this.sightless = blind && !this.mist));
    const fog = blind && this.rig.seated && !this.ragdollCamOn && !this.finish.on;
    this.mist?.update(fog, room?.run?.race.cloth ?? 'normal', now);
    // The windows fog up slowly only while the car still waits for the start. On the road the fog is there at once: when the car comes back after a
    // crash, when it takes over from the cover, and on a page opened again.
    if (fog && this.mist && !this.fogged && session!.runMs() >= 0) this.mist.amount = 1;
    this.fogged = fog && this.mist !== null;
    if (!this.blind) return;
    s.part = session === null || team === null ? null : !viewing ? 'driver' : session.guiding ? 'guide' : session.viewMode === 'ride' ? 'rider' : null;
    if (s.part !== null && team) {
      const race = room!.run!.race;
      s.hearts = room!.run!.endless ? HEARTS : HEARTS - team.hits; // (they do not run out)
      s.road = this.sim.road; s.z = this.focusWorldZ; s.gate = gateZ(race.km); s.late = session!.pictureLateMs;
      s.line = s.part === 'guide' ? (race.taps === false ? 'You guide' : 'You guide. Arrow keys: a tap') : s.part === 'rider' ? 'You see it all, too'
        : team.alone ? 'No guide: this run does not count' : !blind ? '' : team.peek === undefined ? 'P: wipe the glass, costs 5 s' : '';
    }
    this.blind.show(s, now);
  }

  private touchedOut(session: MultiplayerSession): void {
    session.reportTouch();
    this.hud.tell('Out', 'You touched the traffic');
    this.sound.play('over', 'ui');
  }

  /** A car is taken off the road (its driver is out): it goes in a cloud, not from one frame to the next. */
  private vanishCar(slot: number): void {
    const session = this.session, r = session && slot !== session.you ? session.remotes[slot] : null;
    if (!r || !(Math.abs(r.pose.pz - this.focusWorldZ) < 250)) return;
    this.cloud(r.pose.px, r.pose.py, r.pose.pz - this.originZ, r.pose.vx, r.pose.vz);
  }

  /** (Render coordinates; how fast it was.) */
  private cloud(x: number, y: number, z: number, vx: number, vz: number): void {
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4, d = 0.3 + 0.1 * i;
      this.effects.puffs.add(x + d * Math.cos(a), y + 0.05 * i, z + 1.3 * d * Math.sin(a), 0.35 * vx + Math.cos(a), 0.8, 0.35 * vz + Math.sin(a), 0.9 + 0.05 * i, 0.9, 1.6, 0.34, 1);
    }
  }

  /** Places, way left and time of the race on our timeline, for the display. */
  private showRace(session: MultiplayerSession | null, viewing: boolean, now: number): void {
    const g = this.ground;
    g.viewing = viewing; g.ownZ = this.focusWorldZ; g.watched = this.watchedNow;
    g.crashed = this.crash.flow.crashed;
    g.key = this.input.padInUse ? 'Back' : 'R';
    if (session) this.runHud.votes(session.state.room?.phase !== 'running' || session.voting !== 'none');
    if (this.modes.frame(session, g, now)) return;
    const race = session && session.timelineRunId >= 0 ? session.timelineRace : CRUISE, room = session?.state.room;
    if (!session || race.km === 0 || room?.phase !== 'running') { this.runHud.race(null, this.units, now); return; }
    const all = this.race, shown = this.raceShown;
    all.begin();
    for (const p of room.players) {
      if (p.finish !== undefined || (p.role === 'driver' && hasCar(p))) this.drove.add(p.id);
      if (p.finish === undefined && (p.role !== 'driver' || !hasCar(p))) continue; // (who is through the gate keeps the place, whatever they do now)
      const own = p.id === session.you && !viewing, r = session.remotes[p.id];
      all.add(p.id, own ? this.focusWorldZ : r.visible ? r.pose.pz : Number.NaN, p.finish, race.km);
    }
    all.end();
    shown.count = all.count;
    shown.me = viewing ? this.watchedNow : session.you;
    shown.length = race.km * 1000;
    shown.timeMs = viewing ? session.playbackMs : session.runMs();
    shown.endsInMs = session.raceEndsInMs();
    shown.left = shown.right = shown.note = shown.place = shown.of = '';
    shown.tags = null;
    if (session.blind && findPlayer(room, shown.me)?.finish !== undefined && !this.placeCertain(session, shown.me)) { shown.place = '?'; shown.of = `of ${all.count}`; } // (their peek may still cost the place)
    this.runHud.race(shown, this.units, now);
    // The room has our time: that is the moment to say it. The place a little later: who started further back has time
    // credited, and may come in behind us and still be ahead.
    const mine = session.you >= 0 ? findPlayer(room, session.you)?.finish : undefined;
    if (mine === undefined || this.finish.on) return; // (the finish on the picture says so itself: tellFinish)
    if (Number.isNaN(this.finishAt)) {
      this.finishAt = now;
      if (this.placeTold) return;
      this.hud.tell('Finished', `Through the gate in ${formatRaceTime(mine)}`);
      this.sound.play('go', 'ui');
    } else if (!this.placeTold && now - this.finishAt > PLACE_AFTER_MS && !session.team?.alone && this.placeCertain(session, session.you)) {
      this.placeTold = true;
      const place = all.placeOf(session.you);
      if (place > 0) this.hud.tell(place === 1 ? 'You win!' : `${ordinal(place)} place`, `${formatRaceTime(mine)} for ${race.km} km`);
    }
  }

  private leaveSession(): void {
    if (!this.session) return;
    this.session.onHorn = () => {};
    this.session.onTap = () => {};
    this.session = null;
    this.bombKit?.off();
    if (this.duo) { this.duo.news.frame(null); this.duo.view.clear(); }
    for (const v of this.remoteViews) v?.setVisible(false);
    this.sim.setClockFrozen(false);
    this.sim.setPaused(false);
    this.sim.setBumps(false);
    this.newRace(CRUISE);
    this.modes.frame(null, this.ground, 0);
    this.runHud.race(null, this.units, 0);
    this.runHud.render(null);
    this.runHud.setViewer('');
    this.counted = '';
    this.viewerRoom = null;
    if (this.denseTraffic && !this.benchmark) setTrafficDensityOverride(DENSEST_SKIP);
  }

  // Shortcuts kept for debugging from the console and browser checks.
  get car() { return this.sim.car; }
  get traffic() { return this.sim.traffic; }
  get physics() { return this.sim.physics; }
  worldZ(): number { return this.sim.worldZ(); }

  /** The window's size, or the render scale or tier, changed: applied right before the next render. */
  resize(width: number, height: number): void {
    this.viewport = { width, height }; // as reported: a 0-size window is not drawn (see frame)
    this.resizePending = true;
  }

  private applyResize(): void {
    this.resizePending = false;
    const { width, height } = this.viewport;
    const w = viewportPixels(width), h = viewportPixels(height);
    const dpr = window.devicePixelRatio || 1;
    const ratio = this.fixedInternalHeight
      ? Math.min(dpr, this.fixedInternalHeight / h)
      : pixelRatioFor(h, dpr, this.tier, this.governor.scale);
    // With HDR targets the canvas keeps the size of the full scale, and the scene covers a part of its target.
    const canvas = this.picture.hdr ? Math.max(ratio, pixelRatioFor(h, dpr, this.tier, this.tier.maxRenderScale)) : ratio;
    if (canvas !== this.renderer.getPixelRatio() || w !== this.canvasSize.x || h !== this.canvasSize.y) {
      this.renderer.setPixelRatio(canvas);
      this.renderer.setSize(w, h, false);
      this.canvasSize.set(w, h);
    }
    const c = this.renderer.domElement;
    this.picture.setSize({ width: c.width, height: c.height, scale: ratio / canvas });
    this.rig.camera.aspect = w / h;
    this.rig.panel = panelShare(width);
    this.rig.camera.updateProjectionMatrix();
  }

  /**
   * Switch quality tier live: fog, draw distance, shadows, texture filtering, mirror, resolution, pacing.
   * The player's view distance and shadow settings are folded in (tierWithOptions); the render-scale and
   * frame-rate caps live in the governor and the pacer, which keep them across tier changes.
   */
  applyTier(name: TierName, source: TierSource): void {
    this.droppedFrom = null;
    this.applyTierWith(name, source, false);
  }

  /** Since when our car has stood still, performance.now() ms (NaN: it moves, or it is not ours to drive). */
  private standingSince = Number.NaN;

  /** Nobody notices a frozen frame now: the game is paused, or our car has stood still for a moment. */
  private calm(now: number, paused: boolean): boolean {
    if (!this.controllingCar || this.focusSpeed > 0.5) this.standingSince = Number.NaN;
    else if (Number.isNaN(this.standingSince)) this.standingSince = now;
    return paused || now - this.standingSince > STANDING_MS;
  }

  /** A new run starts: the moment for what can stall a frame. */
  private settleTier(): void {
    this.governor.newRun();
    this.raiseTierIfCalm();
    if (this.tierOwesShaders) this.applyTierWith(this.tier.name, this.tierSource, true);
  }

  /**
   * After a long calm spell, undo one automatic step down: only as a new run starts (the switch can stall a
   * frame), one tier at a time, never above where the governor stepped down from.
   */
  private raiseTierIfCalm(): void {
    if (this.tierSource !== 'auto' || !this.governor.suggestHigherTier || this.tierRaises >= MAX_TIER_RAISES) return;
    const from = this.droppedFrom;
    const next = raisedTier(this.tier.name, from);
    if (next === null) return;
    this.tierRaises++;
    this.applyTier(next, 'auto');
    this.droppedFrom = next === from ? null : from;
  }

  /** A level with the player's settings, and only with what this browser can draw. */
  private tierFor(name: TierName): Tier {
    const t = tierWithOptions(TIERS[name], this.gfx);
    return canDrawHdr(this.renderer) ? t : withoutHdr(t);
  }

  /** The level was lowered in the middle of a drive without what needs other shaders (withShadersOf). */
  private tierOwesShaders = false;

  /**
   * `optionOnly`: a shadows or view-distance change; on the same tier the governor keeps its adapted scale.
   * `underWay`: nothing may be compiled now.
   */
  private applyTierWith(name: TierName, source: TierSource, optionOnly: boolean, underWay = false): void {
    const sameTier = optionOnly && name === this.tier.name;
    const shadowsBefore = this.tier.shadowMapSize > 0, richBefore = this.tier.rich;
    const hdrBefore = this.picture.hdr, glowBefore = this.tier.bloom, shadeBefore = this.tier.depthShade;
    const full = this.tierFor(name);
    this.tier = underWay ? withShadersOf(full, this.tier) : full;
    this.tierOwesShaders = underWay;
    this.tierSource = source;
    this.focus.retry();
    const shadows = this.tier.shadowMapSize > 0;
    this.picture.setOptions(this.tier);
    this.bringField();
    this.air.setLevel(volumeLevel(this.tier));
    WORLD.kdEdgeOn.value = this.tier.name === 'low' ? 0 : 1;
    applyTierToScene(this.ctx, this.tier);
    setRichShaders(this.tier.rich);
    this.needFarShadows();
    this.chunks.setAhead(roadAhead(this.tier.drawDistance));
    this.chunks.setPlants(this.tier.plants);
    this.chunks.setNearDetail(this.tier.name !== 'low');
    this.chunks.update(this.focusWorldZ, this.lookingBack);
    this.chunks.setShadows(shadows);
    this.carView.setShadows(shadows);
    for (const v of this.remoteViews) v?.setShadows(shadows);
    this.trafficView.setShadows(shadows);
    this.ghosts.setShadows(shadows);
    this.police.setShadows(shadows);
    if (this.roadTexture.anisotropy !== this.tier.anisotropy) {
      this.roadTexture.anisotropy = this.tier.anisotropy;
      this.roadTexture.needsUpdate = true; // a texture re-upload: only when filtering actually changed
    }
    this.rig.camera.far = this.tier.drawDistance + 60;
    this.applyCrashTier();
    this.trafficView.setDetail(this.tier.carDetail, this.tier.name === 'high' ? 26 : this.tier.name === 'mid' ? 13 : 0);
    this.setHeroDetail();
    this.mirror.setTier(this.tier);
    this.cockpit.setMirrorTexture(this.mirror.texture, this.mirror.live);
    this.governor.setTier(this.tier, { keepScale: sameTier });
    this.pacer.setMaxFps(this.tier.targetFps);
    if (shadowsBefore !== shadows) {
      // Shadow receiving is compiled into shaders; recompile once.
      this.ctx.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (!m) return;
        for (const mat of Array.isArray(m) ? m : [m]) mat.needsUpdate = true;
      });
    }
    // The recompile would otherwise land on the first crash frame.
    if (shadowsBefore !== shadows || richBefore !== this.tier.rich || hdrBefore !== this.picture.hdr) this.warmCrashEffects();
    else if (glowBefore !== this.tier.bloom || (this.tier.depthShade && !shadeBefore)) this.picture.warm(); // (the finish's last pass, with or without the glow, and the shade in corners: else on their first frame)
    this.resize(this.viewport.width, this.viewport.height);
  }

  /** Crash pieces per tier (plan 5.5): ragdoll caps (simulation and view), glass chips per burst, shadows. */
  private applyCrashTier(): void {
    const low = this.tier.name === 'low';
    this.crashSim.setRagdollCap(low ? RAGDOLL_CAP_LOW : RAGDOLL_CAP);
    this.ragdolls.setCap(low ? RAGDOLL_CAP_LOW : RAGDOLL_CAP);
    this.ragdolls.setShadows(this.tier.shadowMapSize > 0);
    this.effects.puffs.setLimit(this.tier.puffs);
    this.effects.sparks.setLimit(low ? 80 : SPARKS);
    this.reflection.setLevel(this.tier.reflection);
    this.bringLive();
    this.shards.setPerBurst(low ? GLASS_SHARDS_LOW : GLASS_SHARDS);
  }

  /**
   * Let the browser compile the shaders of a drive beside the page, so it stays usable: the menu is up meanwhile. Resolves
   * when they are ready (at once where the browser cannot do that); warmCrashEffects then only has the rest to do.
   */
  compileAhead(): Promise<void> {
    return compileAhead(this.renderer, this.passesToWarm(), this.picture.hdr);
  }

  private passesToWarm(): readonly (readonly [THREE.Object3D, THREE.Camera])[] {
    return [[this.ctx.scene, this.rig.camera], [this.cockpit.scene, this.cockpit.camera]];
  }

  /**
   * Compile and upload the crash effects' shaders and buffers now (E's warmCrashEffects): unwarmed, the
   * first crash frame took 39-52 ms on Mid; warmed 2-7 ms. Called once the startup tier is final and after
   * any tier change that switches shadow maps.
   */
  warmCrashEffects(): void {
    warmCrashEffects(this.renderer, this.passesToWarm(), this.picture.hdr);
    this.picture.warm();
    this.air.warm(this.rig.camera);
    this.courier.warm();
  }

  /** Settings: shadow maps on (the tier's own; Low has none) or off. */
  setShadows(on: boolean): void {
    if (on === this.gfx.shadows) return;
    this.gfx.shadows = on;
    this.applyTierWith(this.tier.name, this.tierSource, true);
  }

  /** Settings: draw distance near / normal / far (fog, streaming, traffic range and camera far plane). */
  setViewDistance(v: ViewDistance): void {
    if (v === this.gfx.viewDistance) return;
    this.gfx.viewDistance = v;
    this.applyTierWith(this.tier.name, this.tierSource, true, this.tierOwesShaders); // the rest of a lowered level can still wait
  }

  /**
   * The player's input drives a car right now (solo, or driving in a room): what frame() gives controls to.
   * Never after your crash: the crashed player does not drive again that run.
   */
  get controllingCar(): boolean {
    return (this.modeName === 'solo' || (this.session !== null && this.session.driving)) && !this.crash.flow.crashed;
  }

  get speedUnits(): SpeedUnits {
    return this.units;
  }

  /** The camera belongs to your ragdoll (App: the run menu waits for the crash menu). */
  get crashCameraActive(): boolean {
    return this.crash.flow.cameraOnRagdoll;
  }

  /** The run menu opened during the ragdoll camera (Esc before the crash menu was due). */
  crashMenuOpened(): void {
    this.crash.flow.menuOpened();
  }

  /** Multiplayer: the player closed the crash menu or picked a seat or spectating: the normal camera again. */
  leaveCrashCamera(): void {
    if (this.modeName !== 'multi' || !this.crash.flow.cameraOnRagdoll) return;
    this.crash.leaveCamera();
    this.leaveRagdollCamera();
  }

  /**
   * Console and browser checks: our car crashes on the next step as if B's detector had fired (it writes
   * snapshot.crash, which the detector also only sets, and restartRun clears). The car is not locked as a
   * real wreck would be; controls stop anyway, as after any crash.
   */
  debugCrash(): boolean {
    if (!this.controllingCar) return false;
    const s = this.sim.snapshot;
    if (s.crash) return false;
    const p = s.carCurr, v = s.velocity, w = s.angularVelocity;
    const fx = 2 * (p.qx * p.qz + p.qw * p.qy), fy = 2 * (p.qy * p.qz - p.qw * p.qx), fz = 1 - 2 * (p.qx * p.qx + p.qy * p.qy);
    s.crash = {
      px: p.x, py: p.y, pz: p.z + s.originZ, qx: p.qx, qy: p.qy, qz: p.qz, qw: p.qw,
      vx: v.x, vy: v.y, vz: v.z, wx: w.x, wy: w.y, wz: w.z, dx: fx, dy: fy, dz: fz, runMs: Math.round(s.runTime * 1000),
      after: { vx: v.x, vy: v.y, vz: v.z, wy: w.y },
    };
    return true;
  }

  /** Settings: the highest render scale the governor may use (0.5..1). */
  setRenderScaleCap(cap: number): void {
    this.scaleCap = cap;
    this.governor.setScaleCap(cap);
    this.resize(this.viewport.width, this.viewport.height);
  }

  /** Settings: reflections, glow, smooth edges and the amount of rain and spray (P7). */
  setPictureOptions(o: Readonly<PictureChoices>): void {
    const g = this.gfx;
    if (o.reflections === g.reflections && o.glow === g.glow && o.smoothEdges === g.smoothEdges && o.weather === g.weather) return;
    g.reflections = o.reflections;
    g.glow = o.glow;
    g.smoothEdges = o.smoothEdges;
    g.weather = o.weather;
    this.applyTierWith(this.tier.name, this.tierSource, true);
  }

  /** Settings: frame-rate cap (30, 60 or the screen's rate replaces the tier's target; 0 = the tier's own). */
  setFpsCap(fps: GameSettings['graphics']['fpsCap']): void {
    this.pacer.setCap(fps);
    this.governor.setFpsCap(fps);
  }

  /** The gearbox, ABS and traction control as in the settings. Two Drivers: all of it by itself, since nobody there has both the wheel and the pedals. */
  private setAids(): void {
    const { car } = this.sim, d = this.aids, shared = this.sharedCar;
    car.assists.abs = shared || d?.abs !== false;
    car.assists.traction = shared || d?.traction !== false;
    car.drivetrain.manual = !shared && d?.gearbox === 'manual';
  }
  private aids: Readonly<GameSettings['driving']> | null = null;
  private sharedCar = false;

  /** Driving, camera and display settings (graphics go through the four setters above). Applied at once. */
  applySettings(s: Readonly<GameSettings>): void {
    this.rig.fovOffset = s.camera.fovOffset;
    this.speedBlur = s.camera.speedBlur;
    this.rig.movement = s.camera.movement;
    this.mouseSensitivity = s.camera.mouseSensitivity;
    this.invertLook = s.controls.invertLook;
    this.calmLights = s.display.calmLights;
    if (s.camera.defaultView !== this.defaultView) {
      this.defaultView = s.camera.defaultView;
      if (!this.benchmark) this.rig.setMode(this.defaultView);
    }
    const d = s.driving, car = this.sim.car;
    this.sim.chooseCar(d.car);
    this.ownLook = d.look;
    this.wantedSky = this.debugSky ?? s.sky;
    if (this.modeName === 'menu') this.sim.chooseSky(menuSky(this.wantedSky), true);
    else this.sim.chooseSky(this.wantedSky);
    this.wantedTraffic = s.traffic;
    this.wantedEndless = s.endless;
    this.aids = d;
    this.setAids();
    car.assists.stability = d.stability;
    car.assists.steering = d.steering;
    this.units = s.display.units;
    this.hud.setDisplay(s.display.units, s.display.showHud, s.display.showHints);
    this.sound.setVolumes(s.audio);
  }

  /**
   * Render the real scene for `seconds` with the car idle (half chase view, half cockpit) and the
   * densest traffic, then restart the run. Resolves with the p90 frame work in ms, and whether it ran its whole time. Input is ignored.
   */
  runBenchmark(seconds: number): Promise<{ p90: number; whole: boolean }> {
    return new Promise((resolve) => {
      const now = performance.now();
      setTrafficDensityOverride(DENSEST_SKIP);
      this.benchmark = { until: now + seconds * 1000, switchAt: now + seconds * 500, works: [], intervals: [], resolve };
      this.rig.setMode('chase');
    });
  }

  /** Solo: write down how far this drive has come, if it is the best (also when the page is closed in the middle of it). */
  keepBest(): void {
    if (this.soloReached >= DRIVE_FROM) this.best.finish(this.soloReached, this.passes.points);
  }

  /** Solo: start a new run: new traffic seed, car back at the start, clock at zero until the player drives. */
  restartRun(): void {
    const wasPaused = this.pause.menu;
    this.keepBest(); // a drive given up counts too
    this.soloReached = 0;
    this.bestTold = this.soloCounted = false;
    this.passes.reset();
    // (The scene behind the menu, and the check of the graphics card in it, always have the usual traffic.)
    if (this.sim.restart(true, this.modeName === 'solo' ? this.wantedTraffic : DEFAULT_TRAFFIC)) this.newRoad();
    this.pause.newRun(this.modeName);
    this.sim.setClockFrozen(this.pause.waiting);
    this.carView.setBodyColor(slotColor(0));
    this.afterRestart();
    this.resetCrashScene();
    this.settleTier();
    if (wasPaused) this.onSoloPause(false);
  }

  /** A new run on screen (or a restart): no crash, wrecks, followed ragdoll, glass damage or solo result. */
  private resetCrashScene(): void {
    this.crash.resetRun();
    this.leaveRagdollCamera();
    this.setWindshield(INTACT);
    this.shards.clear();
    this.effects.newRun(this.sim.worldZ());
    this.cockpit.rainGlass.clock.reset();
    this.paintWater.reset();
    this.burstPending = false;
    this.setArmsHidden(false);
    this.carDirty = false;
    for (let i = 0; i < MAX_PLAYERS; i++) this.drawnValid[i] = false;
    if (this.soloResultShown) {
      this.soloResultShown = false;
      this.onSoloResult(null, null);
    }

  }

  /** The run is on another road: nothing drawn along the old one stays (afterRestart builds the new one). */
  private newRoad(): void {
    this.chunks.clear();
    this.landmarks.clear();
  }

  /** The renderer's side of a new run (or a restored car): world chunks, physics stepper and camera smoothing. */
  private afterRestart(): void {
    this.simOriginZ = null; // the simulation set its own origin, matching its bodies
    this.focusWorldZ = this.sim.worldZ();
    // The car's place on this road, also for who will watch: until there is a car to follow the camera stands here.
    const p = this.sim.snapshot.carCurr;
    this.pos.set(p.x, p.y, p.z);
    this.rot.set(p.qx, p.qy, p.qz, p.qw);
    this.chunks.rebase();
    this.lookingBack = false; // the camera starts behind the car, wherever it looked before
    this.chunks.update(this.focusWorldZ);
    this.stepper.reset();
    this.rig.reset();
    this.sound.newRun();
  }

  /** One animation-frame callback. `now` is the rAF timestamp in ms. */
  frame(now: number): void {
    if (!this.pacer.shouldRender(now)) return;
    const intervalMs = this.lastFrame ? now - this.lastFrame : 1000 / this.pacer.targetFps;
    const frameSeconds = this.lastFrame ? intervalMs / 1000 : 0;
    this.lastFrame = now;
    this.frameNow = now;
    const cpuStart = performance.now();
    this.renderer.info.reset();

    if (this.resizePending) this.applyResize(); // this frame renders below: the cleared canvas is never shown

    const inp = this.input.poll(frameSeconds);
    const keys = this.runKeys.take();
    const benchmarking = this.benchmark !== null;
    const session = this.session;
    // A gamepad sends no events, so its use shows here (keys and mouse: app.ts).
    if (session && inUse(inp)) session.noteActivity();
    if (inp.padTap) this.finish.skip(); // (keys and clicks: finishScreen.ts)
    const si = this.simInput;
    if (!benchmarking) {
      if (inp.restart) {
        if (this.modeName === 'solo') this.restartRun();
        else if (session && !this.onLobbyRestartKey()) session.toggleRestart();
      }
      if (inp.cameraNext && !this.seatOnly) this.rig.next();
      if (inp.togglePerf) this.perf.toggle();
      if (inp.cycleTier) this.cycleTierOverride();
      if (session) {
        if (keys.horn) session.horn();
        if (keys.hazards) session.toggleHazards();
        if (keys.prevTarget) session.cycleTarget(-1);
        if (keys.nextTarget) session.cycleTarget(1);
        if (keys.extra || inp.padExtra) this.chaseKey(session);
        const way = keys.tap ?? CROSS[inp.padCross];
        if (way !== null && session.guiding && session.tap(way)) { this.blind?.tap(way); this.sound.play('tap', 'ui', 0.3, SIDES[way]); }
        if ((keys.peek || inp.padView) && this.mist && !this.crash.flow.crashed && session.peek()) { this.mist.wipe(now); this.sound.play('cloth', 'ui', 0.8); }
      }
      if (this.rig.arriving && (inp.throttle > 0.05 || inp.brake > 0.05 || Math.abs(inp.steer) > 0.05)) this.rig.hurry();
    } else if (now > this.benchmark!.switchAt && this.rig.mode !== 'cockpit') {
      this.rig.setMode('cockpit');
    }
    // Controls reach the car in solo, and in multiplayer while we have a car in the run.
    const paused = this.pause.paused(this.modeName) && !benchmarking;
    if (inp.throttle > 0 || inp.brake > 0 || inp.steer !== 0 || inp.restart) this.steered = true;
    if (!benchmarking && !paused && this.controllingCar) {
      if (this.pause.driveOff(inp.throttle, inp.brake)) this.sim.setClockFrozen(false);
      si.throttle = inp.throttle;
      si.brake = inp.brake;
      si.steer = inp.steer;
      si.handbrake = inp.handbrake;
      si.analog = si.stick = inp.analog;
      if (inp.shift !== 0) si.shift = inp.shift; // kept until a step takes it: many frames run none
      if (session !== null && session.shareControls(si, true)) this.steered = true; // (Two Drivers: the pedals are pressed by the one beside us)
      if (session && session.heldMs() > 0) { // (the police give the others a head start; whoever takes their place is rolling already)
        const rolls = this.sim.snapshot.speed > 2;
        si.throttle = 0; si.brake = rolls ? 1 : 0; si.handbrake = !rolls;
      }
      if (this.finish.past && !this.finishRide) this.roll.drive(this.sim, frameSeconds, si); // (nobody sees the road now)
    } else {
      si.shift = 0;
      si.throttle = si.brake = si.steer = 0;
      si.handbrake = si.analog = si.stick = false;
      if (!benchmarking) session?.shareControls(inp, false); // (and by us, if we sit there)
    }
    if (this.sharedCar !== (session !== null && session.duo !== null)) { this.sharedCar = !this.sharedCar; this.setAids(); }

    const sim = this.sim;
    const flow = this.crash.flow;
    // A driver who just crashed keeps the present-time view on their ragdoll (their own simulation keeps
    // stepping) until they pick a seat or spectating, or close the crash menu.
    const localCrash = session !== null && flow.source === 'drive' && flow.cameraOnRagdoll;
    if (session) {
      this.watchWheel(session);
      session.localCrashView = localCrash;
      session.beforeSteps(!benchmarking);
      this.trackSceneRun(session);
    }
    // Riding or spectating: no physics of our own (the world comes from the playback timeline).
    const viewing = session !== null && session.viewing;
    this.updateCrashContext(session);
    if (!viewing) this.settleViewOrigin(); // before any step: the simulation runs on its own origin
    const worldSeconds = paused ? 0 : frameSeconds; // paused solo: no steps, and nothing on screen moves on
    const plan = this.stepper.advance(worldSeconds);
    if (!viewing) {
      // Crash detection, hits and claims for our own car: solo, driving, or the wreck right after a crash.
      const ownCar = !benchmarking && (this.modeName === 'solo' || (session !== null && (session.driving || localCrash || session.blowing)));
      const racing = ownCar && session !== null && session.driving && session.timelineRace.km > 0 && !session.police(session.you);
      for (let i = 0; i < plan.steps; i++) {
        sim.step(si);
        session?.afterStep();
        this.physicsTimes.push(sim.lastStepMs);
        if (ownCar) this.crash.afterStep(now, this.dctx, sim.snapshot.runTime * 1000);
        for (let i = 0; i < sim.snapshot.touchCount; i++) this.passes.touch(sim.snapshot.touches[i]);
        if (racing) this.raceStep(session!, session!.timelineRace, now);
      }
      if (racing && !flow.crashed && this.race.touchDue(now)) this.touchedOut(session!);
      if (plan.steps === 0) sim.maintain();
    }
    const shift = sim.takeShift();
    if (shift !== 0) {
      this.shiftView(-shift);
      this.chunks.rebase();
    }
    if (this.burstPending) {
      this.burstPending = false;
      this.burstGlass(this.pendingBurst, this.pendingBurstSeed, shownAs(sim.car.id), this.windshieldHit);
    }
    // Render time: between the last two physics states, like the car (traffic and remote cars use it).
    const tRender = sim.snapshot.runTime - PHYSICS_DT + plan.alpha * PHYSICS_DT;
    // The same without the run clock's back and forth against our car (stepTime.ts): traffic drawn by the clock itself shakes
    // beside us, on a 59 Hz screen by 40 cm once a second. Its bodies go by this time too; what is told goes by the clock.
    const tSteady = tRender + sim.snapshot.poseShiftMs / 1000;
    // Own head direction: the cockpit free-look (sent while driving or riding, drawn on our avatar).
    headFromLook(this.rig.mode, this.rig.yaw, this.rig.pitch, this.ownHead);
    if (session) {
      session.ownHead.yaw = this.ownHead.yaw;
      session.ownHead.pitch = this.ownHead.pitch;
      session.afterSteps(tRender, intervalMs);
      const count = countdownLabel(session.countdownRunMs());
      this.runHud.setCountdown(count);
      if (count !== this.counted) { this.counted = count; if (count !== '') this.sound.play(count.length > 1 ? 'go' : 'count', 'ui'); }
      this.updateViewerLine(session);
    }

    const snap = sim.snapshot;
    const a = this.frameAlpha = plan.alpha;
    if (!viewing) {
      // Interpolate the car between the last two physics states (from the snapshot only).
      const p0 = snap.carPrev, p1 = snap.carCurr;
      this.pos.set(p0.x + (p1.x - p0.x) * a, p0.y + (p1.y - p0.y) * a, p0.z + (p1.z - p0.z) * a);
      this.qa.set(p0.qx, p0.qy, p0.qz, p0.qw);
      this.qb.set(p1.qx, p1.qy, p1.qz, p1.qw);
      this.rot.slerpQuaternions(this.qa, this.qb, a);
      this.vel.set(snap.velocity.x, snap.velocity.y, snap.velocity.z);
      this.focusSpeed = snap.speed;
      this.focusSteer = shownSteer(snap.wheels[0].steer, snap.speed);
      this.focusWorldZ = p1.z + snap.originZ;
      if (localCrash) {
        // Remember where our wreck is: once we watch instead, it is drawn frozen there.
        const w = this.wreckPose;
        w.px = p1.x; w.py = p1.y; w.pz = p1.z + snap.originZ; w.qx = p1.qx; w.qy = p1.qy; w.qz = p1.qz; w.qw = p1.qw;
        this.crash.wrecks.freezePlayer(session!.you, w, session!.timelineMs());
      }
    } else {
      // A rider whose car crashed stays at that car (and hosts its ragdolls there) while the camera is on
      // their ragdoll, even once the spectator hold has moved on to the next driver.
      const car = flow.cameraOnRagdoll && flow.source === 'ride' ? flow.car : session!.watchedCar;
      this.focusOnWatched(session!, car, now); // keeps the last view while that car has nothing to show
      // B hosts ragdolls around the watched car (every viewing frame, after the view origin moved): road
      // collision streams there, and only the ragdolls are stepped.
      this.crashSim.hostRagdolls(this.focusWorldZ);
      const hostShift = sim.takeShift();
      if (hostShift !== 0) {
        this.shiftView(-hostShift);
        this.chunks.rebase();
        this.pos.z -= hostShift;
      }
      if (this.crashSim.ragdollCount() > 0) {
        for (let i = 0; i < plan.steps; i++) {
          this.crashSim.stepRagdolls();
          this.physicsTimes.push(sim.lastStepMs);
        }
      }
    }
    // From here on the picture may be slower than the world: the finish of a race.
    const viewSeconds = this.showFinish(session, viewing, worldSeconds, viewing ? session!.playbackMs / 1000 : tRender), past = this.finish.past && this.slowAt === this.slowAt;
    // Our timeline: crashes and claims of other players take effect, the crash flow moves on.
    const present = session ? session.timelineMs() : sim.snapshot.runTime * 1000, timelineMs = past ? Math.min(present, this.slowAt * 1000) : present;
    if (paused) this.crash.flow.postpone(intervalMs);
    if (!benchmarking) this.finerDetail(session);
    const c = this.conditions;
    this.dctx.bodyMoving = this.ragdollCamOn && this.rig.crash.moving;
    const crashEvent = benchmarking || paused ? 'none' : this.crash.frame(now, timelineMs, this.dctx);
    // Player wrecks far behind the camera or long at rest are gone (ours too).
    this.crash.wrecks.despawnPlayers(timelineMs, this.rig.camera.position.z + this.originZ);
    if (this.modeName === 'solo' && this.wantedEndless && flow.crashed && !paused) this.soloBack(flow.runMs);
    if (crashEvent === 'openMenu') this.onCrashMenu(flow.source === 'ride' ? 'rider' : 'driver');
    else if (crashEvent === 'showResults') {
      this.soloResultShown = true;
      this.soloReached = 0;
      this.onSoloResult(soloResult(this.crash.soloDistance, flow.runMs), this.best.finish(this.crash.soloDistance, this.passes.points));
    }
    // The crash camera: from the crash until you take a seat or spectate. It follows the car until your ragdoll is
    // listed, then the ragdoll, from a side the crash itself picks. Your steering arms go with you out of the car.
    if (flow.cameraOnRagdoll && !this.ragdollCamOn) {
      this.rig.followRagdoll(hashInts(Math.round(flow.runMs) | 0, flow.seat, 71), this.crashVelocity(viewing));
      this.ragdollCamOn = true;
    } else if (!flow.cameraOnRagdoll) {
      this.leaveRagdollCamera();
    }
    if (this.ragdollCamOn) {
      const r = this.ownRagdoll();
      if (r) {
        const p = ragdollPelvis(r, a, this.pelvis);
        this.rig.setRagdollTarget(p.x, p.y, p.z);
      }
    }
    this.ownBrake = !past && (si.brake > 0.05 || si.handbrake || (paused && !viewing)) ? 1 : 0;
    this.watchedNow = viewing && session ? session.watchedCar : -1;
    this.policeMask = session ? session.policeMask : 0;
    const chasing = session !== null && session.chase !== null;
    if (chasing || (session?.state.room && modeOf(session.state.room.race) === 'chase')) {
      // The police paint is 0.2 s of work at one go: in the lobby, or in the countdown of the chase. Never when the leader picks the next run in the middle of this one, nor in its slow finish.
      if (!this.police.ready && (chasing || this.inLobby(session!))) this.police.prepare(this.renderer);
      if ((!this.chaseScene || !this.chaseView) && this.frameNow >= this.chaseNext) {
        this.chaseNext = this.frameNow + 5000; // (asked again if something does not come)
        this.preparePolice();
      }
    }
    this.policeLights = session ? this.policeMask & session.sight.lit : 0;
    // (Whoever may only see from their seat gets their own view back before the camera beside the road takes note of it.)
    const seatOnly = session !== null && session.seatOnly;
    if (!seatOnly && this.seatOnly) this.rig.setMode(this.freeView);
    this.rig.watch(viewing && session !== null && session.viewMode === 'spectate');
    if (seatOnly && !this.seatOnly) this.freeView = this.rig.mode;
    this.seatOnly = seatOnly;
    if (seatOnly && this.rig.mode !== 'cockpit') this.rig.setMode('cockpit');
    this.rig.trackside.follow(this.watchedNow);
    this.rig.trackside.wreck = this.watchedNow >= 0 && this.crash.wrecks.hasPlayer(this.watchedNow);
    const worldZ = this.focusWorldZ;
    // The menu and the lobby show the car itself, not the view from it.
    const ownShown = this.ownOnShow(session);
    this.rig.show(!benchmarking && !this.ragdollCamOn && (this.modeName === 'menu' || (session !== null && this.inLobby(session))), session !== null && this.friendsParked(session) > (ownShown ? 0 : 1), this.startShot(session));
    if (!session) this.carView.setBodyColor(soloColor(this.carView.carId));
    if (this.rig.showing) {
      if (session && session.you >= 0) this.carView.setBodyColor(slotColor(session.you));
      this.parkedAt(0, this.pos, this.rot);
    }
    const cockpitView = (this.rig.seated && !this.ragdollCamOn && !this.rig.showing) || this.stillInCar();
    const watched = session ? session.watchedCar : -1;
    // The cockpit is the car the camera sits in: ours (our glass, no arms once we were thrown out), or the
    // watched one (shattered and empty if it is a wreck, intact otherwise).
    const watchedWrecked = viewing && watched >= 0 && this.crash.wrecks.hasPlayer(watched);
    this.windshieldAge += viewSeconds;
    this.cockpit.setRoof(!this.ragdollCamOn);
    if (!viewing) this.cockpit.setWindshield(this.windshield, this.windshieldAge, this.windshieldHit);
    else this.cockpit.setWindshield(watchedWrecked ? SHATTERED : INTACT, watchedWrecked ? this.crash.wrecks.secondsSince(watched, timelineMs) : 0, watchedWrecked ? this.wreckHit[watched] : 0);
    this.setArmsHidden(viewing ? watchedWrecked : flow.source === 'drive' || flow.source === 'solo');

    this.chunks.update(worldZ, this.lookingBack, this.eyeZ(worldZ));
    if (!viewing) {
      // On show: the car the player picked, at once (the simulation takes it with the next run).
      this.carView.setCar(this.rig.showing ? sim.nextCar : sim.car.id);
      this.carView.motion.setCar(this.carView.carId); // (it leaned like the car we watched, if we did)
      if (this.rig.showing) this.carView.updateRemote(this.pos, this.rot, 0, 0, this.vel.set(0, 0, 0), viewSeconds, 0);
      else this.carView.update(this.pos, this.rot, past ? this.slow.wheels : snap.wheels, this.vel, viewSeconds);
    } else {
      if (watched >= 0) this.carView.motion.setCar(session!.carOf(watched));
      this.carView.motion.step(this.rot, this.vel, viewSeconds); // the car we ride in or watch from inside
    }
    // Seen from inside, the body moves half as much: enough to feel, not to get sick.
    if (cockpitView) this.carView.motion.pose(this.pos, this.rot, this.seenPos, this.seenRot, 0.5);
    else { this.seenPos.copy(this.pos); this.seenRot.copy(this.rot); }
    const ownCarDrawn = !viewing && !cockpitView && (ownShown || !this.rig.showing);
    this.carView.setVisible(ownCarDrawn, !viewing && cockpitView);
    // Own car drawn as a ghost while it is one in a run (paused, or just resumed); not while parked in a lobby.
    this.carView.setFaded(snap.ghost && session !== null && session.driving && !past);
    this.effects.begin(viewSeconds, this.conditions.wet, this.originZ);
    this.ghosts.begin();
    this.decals.begin();
    if (ownCarDrawn) this.decals.add(this.carView.bodyPos, this.carView.bodyRot, this.windshield, this.carView.carId, this.windshieldAge, this.windshieldHit);
    this.sound.frame.begin();
    this.rubs = 0;
    const drafting = !viewing && this.controllingCar && !snap.ghost && !benchmarking, ownSize = playerCar(sim.car.id);
    this.slip.begin(worldZ, sim.road.offsetAt(this.pos.x, worldZ), ownSize.length, ownSize.width, this.focusSpeed);
    this.updateRemoteCars(past ? viewSeconds : frameSeconds, viewing && cockpitView ? watched : -1, viewing, timelineMs, now);
    // The car we ride in is not drawn from inside, but it rubs along the wall all the same.
    if (viewing && cockpitView && !watchedWrecked) this.rubs = this.effects.scrape(this.pos, this.rot, this.vel, session!.carOf(watched));
    const ragdollCount = this.crashSim.ragdollCount();
    this.ragdolls.begin();
    for (let i = 0; i < ragdollCount; i++) this.ragdolls.add(this.crashSim.ragdoll(i), a);
    this.ragdolls.end();
    this.shards.update(viewSeconds);
    // Camera: the seat's eye in cockpit view; a spectator's cockpit turns with the target driver's head.
    const seenCar = shownAs(viewing && watched >= 0 ? session!.carOf(watched) : this.sim.car.id);
    this.rig.sit(seenCar, viewing ? session!.watchedSeat : 0);
    this.rig.follow(SHAPES[seenCar].length, SHAPES[seenCar].height);
    const followHead = viewing && session!.viewMode === 'spectate' && watched >= 0;
    this.rig.baseYaw = followHead ? session!.heads[watched].yaw : 0;
    this.rig.basePitch = followHead ? session!.heads[watched].pitch : 0;
    const blind = session !== null && session.blindfold;
    scaleLook(inp.lookX, inp.lookY, this.mouseSensitivity, this.invertLook, this.look);
    this.rig.look(this.look.x, this.look.y, inp.looking && !benchmarking && !paused, worldSeconds);
    this.rig.steady = this.fewFlashes?.matches ?? false;
    this.rig.gust = this.shove; // (last frame's: the traffic is drawn after the camera is placed)
    this.rig.update(this.seenPos, this.seenRot, this.vel, this.focusSpeed, viewSeconds);
    this.showBlind(session, viewing, blind, now);
    this.showDuo(session, inp, now);
    if (!this.rig.seated && !this.rig.standing && !this.ragdollCamOn) this.keepInTunnel();
    this.updateLookBack();
    // The next camera beside the road looks the other way: the road there now, not over the next pictures.
    if (this.rig.trackside.cut) for (let i = 0; i < 4 && this.chunks.update(worldZ, this.lookingBack, this.eyeZ(worldZ)) > 0; i++);
    if (this.rig.showing) this.showLane = this.sim.road.offsetAt(this.rig.camera.position.x, this.rig.camera.position.z + this.originZ);
    this.aimRush(viewSeconds);
    const seenAt = past ? this.slowAt : viewing ? session!.playbackMs / 1000 : tSteady;
    this.lookAtSky(session, viewing, seenAt);
    this.lightScene(cockpitView, viewSeconds);
    this.aimFocus(session, cockpitView, worldSeconds);
    if (viewing) this.drawHood(cockpitView, watched, shownAs(session!.carOf(watched)));
    else this.drawHood(cockpitView, session && session.you >= 0 ? session.you : 0, shownAs(sim.car.id));
    if (viewing) {
      // The shared schedule at the playback time (no traffic bodies while watching). The epilogue keeps the
      // ended run's seed.
      const seed = session!.timelineRunId >= 0 ? session!.timelineSeed : sim.trafficSeed;
      // Our simulation's removed ids count only if it ran this run (we drove in it before watching).
      const ownRun = session!.appliedRunId >= 0 && session!.appliedRunId === session!.timelineRunId;
      this.drawTraffic(seed, seenAt, a, false, ownRun, timelineMs);
    } else {
      this.drawTraffic(sim.trafficSeed, seenAt, a, true, true, timelineMs);
    }
    if (drafting) sim.car.draft = this.slip.end(worldSeconds); else { this.shove = 0; this.slip.reset(); sim.car.draft = 0; }
    if (sim.car.draft > 0.7 && !this.slipTold) { this.slipTold = true; this.hud.tell('Slipstream', 'Catch up, then pull out'); }
    this.drawPolice(session, viewing, cockpitView, frameSeconds);
    this.showChase(session, viewing, past ? viewSeconds : frameSeconds);
    this.showBomb(session, viewing, cockpitView, past ? this.slowAt * 1000 : timelineMs, now);
    this.drawWeather(viewSeconds);
    const lit = hazardLit(now);
    this.drawCabins(session, viewing, cockpitView, watched, lit, now);
    this.glows.end(Math.max(c.fog, c.rain * 0.4), this.ctx.scene.fog as THREE.Fog, this.picture.rows, this.rig.camera.fov);
    this.ghosts.end();
    this.decals.end();
    this.drawPlates(session, timelineMs);
    this.listen(session, viewing, cockpitView, watchedWrecked, lit, frameSeconds, paused || benchmarking || this.modeName === 'menu' || this.rig.showing);

    const distanceKm = (worldZ - START_Z) / 1000;
    this.gpuTimer.begin();
    if (!drawableViewport(this.viewport.width, this.viewport.height)) {
      // A 0-size window (minimised, collapsed): the simulation runs on, nothing is drawn.
    } else if (cockpitView) {
      this.drawReflection();
      // Mirror first (render target), then the world, then the interior in its own depth range.
      const air = WORLD.kdAirLit.value;
      WORLD.kdAirLit.value = 0; // (worked out for the way ahead)
      if (!this.mist?.full) this.mirror.update(this.renderer, this.ctx.scene, this.seenPos, this.seenRot);
      WORLD.kdAirLit.value = air;
      const inCar = viewing ? watched : session ? session.you : -1, engine = viewing ? this.farEngines[Math.max(0, watched)] : sim.snapshot, shown = past ? this.slow.own : engine;
      this.cockpit.update(this.seenPos, this.seenRot, this.rig.camera, {
        steer: this.focusSteer, speedKmh: this.focusSpeed * 3.6, distanceKm, now, mph: this.units === 'mph', turned: viewing && watched >= 0 && session!.watchedSeat > 0 ? session!.heads[watched].yaw : 0,
        gear: shown.gear, rpm: shown.rpm, redline: engine.redline,
        hazardLit: lit && session !== null && inCar >= 0 && session.carHazards(inCar),
        road: blind ? undefined : sim.road, z: worldZ, lane: sim.road.offsetAt(this.pos.x, worldZ), friends: this.dashFriends, others: this.dashCount(),
      });
      this.drawAir();
      this.picture.beginWorld();
      this.renderer.render(this.ctx.scene, this.rig.camera);
      this.air.end();
      this.picture.endWorld(this.rig.camera);
      this.mist?.lay(this.renderer, this.picture, this.rig.camera, this.seenRot);
      this.cockpit.render(this.renderer, this.picture.beginCabin() ? this.picture : null);
      this.picture.finish(true);
    } else {
      this.drawReflection();
      this.drawAir();
      this.picture.beginWorld();
      this.renderer.render(this.ctx.scene, this.rig.camera);
      this.air.end();
      this.picture.endWorld(this.rig.camera);
      this.picture.finish(false);
    }
    this.gpuTimer.end();
    this.frameCalls = this.renderer.info.render.calls;
    this.frameTris = this.renderer.info.render.triangles;
    // Not behind the menu, and in the car its own display shows the speed.
    this.hud.setShown(!this.rig.showing && this.modeName !== 'menu'); // (the graphics check drives behind the menu)
    this.hud.update(now, this.focusSpeed, distanceKm, viewing ? 0 : this.passes.points);
    this.hud.setAside(this.ragdollCamOn || cockpitView);
    this.hud.wait(this.pause.waiting && this.modeName === 'solo' && !paused && !benchmarking);
    const dial = !viewing ? sim.snapshot : watched >= 0 ? this.farEngines[watched] : null;
    if (dial === null) this.hud.engine(0, 0, 0, -1); else this.hud.engine(dial.gear, dial.rpm, dial.redline, viewing ? -1 : sim.snapshot.helps);
    this.hud.draft(sim.car.draft > 0.35);
    this.showRace(session, viewing, now);

    const cpuMs = performance.now() - cpuStart;
    const workMs = Math.max(cpuMs, this.gpuTimer.lastMs);
    this.trackPerformance(now, intervalMs, cpuMs);
    if (this.benchmark) {
      this.benchmark.works.push(workMs);
      this.benchmark.intervals.push(intervalMs);
      if (now >= this.benchmark.until) this.finishBenchmark(false);
      return;
    }
    this.governor.driving = !paused && this.focusSpeed >= DRIVING_SPEED;
    // (The blur of a finish costs a little, for a few seconds: no reason to draw less. What the menu has out of focus is none either, or the drive after it would start with a coarser picture; but
    // there is room for more with it, if there is without. Where the card does not keep up with it, it goes itself.)
    const blurs = this.picture.blurs, timed = this.gpuTimer.available, time = 1000 / this.governor.targetFps, most = blurs ? 0.8 * time : Infinity;
    // (Pictures have to come late, and because of the card: one that idles takes long over each and is in time all the same.)
    if (blurs) this.focus.weigh(Math.min(intervalMs / 1.3, timed ? this.gpuTimer.lastMs : Infinity), time, intervalMs / 1000);
    if (this.fixedInternalHeight === null && !this.finish.on && this.governor.sample(now, timed ? intervalMs : Math.min(intervalMs, most), Math.min(workMs, most))) {
      this.resize(this.viewport.width, this.viewport.height);
    }
    const calm = this.calm(now, paused);
    if (this.tierOwesShaders && calm) this.applyTierWith(this.tier.name, this.tierSource, true);
    if (this.governor.suggestLowerTier && this.tierSource === 'auto' && this.tier.name !== 'low') {
      const from = this.droppedFrom ?? this.tier.name;
      this.applyTierWith(this.tier.name === 'high' ? 'mid' : 'low', 'auto', false, !calm && (this.controllingCar || viewing));
      this.droppedFrom = from;
    }
    this.setHint(this.hintFor(session));
  }

  /** What there is to hear in this frame: the car we are in, the camera as the ears, the weather. The other cars are in the list already (also the one we watch, from beside the road). */
  private listen(session: MultiplayerSession | null, viewing: boolean, inside: boolean, wrecked: boolean, lit: boolean, dt: number, quiet: boolean): void {
    const f = this.sound.frame, s = this.sim.snapshot, c = this.conditions, cam = this.rig.camera, m = cam.matrixWorld.elements;
    cam.updateMatrixWorld(); // (it was placed in this frame)
    const slot = viewing ? this.watchedNow : session ? session.you : -1, away = this.rig.standing;
    f.quiet = quiet; f.inside = inside; f.seat = viewing ? slot : -1;
    f.x = cam.position.x; f.y = cam.position.y; f.z = cam.position.z; f.vx = this.rig.velocity.x; f.vz = this.rig.velocity.z;
    const across = Math.hypot(m[0], m[2]) || 1; f.rightX = m[0] / across; f.rightZ = m[2] / across;
    f.speed = away ? 0 : this.focusSpeed; f.scrape = away ? 0 : this.rubs;
    if (!viewing) {
      f.car = this.rig.showing || this.modeName === 'menu' ? this.sim.nextCar : this.sim.car.id;
      f.engine = !this.crash.flow.crashed; f.rpm = s.rpm; f.redline = s.redline; f.shiftTime = this.sim.car.spec.engine.shiftTime; f.gear = s.gear; f.airborne = s.airborne;
      f.gas = s.gear < 0 ? s.brake : s.throttle;
      if (!s.airborne) for (const w of s.wheels) { f.slide = Math.max(f.slide, w.slide); f.scrub = Math.max(f.scrub, w.scrub ?? 0); }
    } else if (slot >= 0 && !away) {
      const e = this.farEngines[slot]; f.car = session!.carOf(slot);
      e.step(f.car, this.focusSpeed, dt, session!.tuneNow(slot));
      f.engine = !wrecked; f.rpm = e.rpm; f.gas = session!.duoPart === 'pedals' ? session!.inputs.throttle : e.gas; // (their own foot: heard at once)
      f.gear = e.gear; f.shiftTime = e.shiftTime;
      const q = this.rot, lx = 1 - 2 * (q.y * q.y + q.z * q.z), lz = 2 * (q.x * q.z - q.w * q.y);
      const locked = (session!.remotes[slot].pose.flags & CAR_FLAG.HANDBRAKE) !== 0; // the rear wheels stand, whichever way it goes
      f.slide = Math.min(1, Math.max(0, ((locked ? this.focusSpeed : Math.abs(this.vel.x * lx + this.vel.z * lz)) - 1.6) / 4)); // as fillRemoteWheels
    }
    if (this.finish.past) { // the world as it sounds in slow motion: deep, and nothing of what the car does by itself meanwhile
      const o = this.slow.own, k = 1 - 0.45 * this.mood.slow;
      f.slow = this.mood.slow; f.rpm = o.rpm * k; f.gear = o.gear; f.gas = 0.5; f.redline = 0; f.speed *= k; f.slide = f.scrub = f.scrape = 0;
    }
    f.hunted = this.hunted;
    f.rotor = this.rotorOn;
    if (f.rotor) { const at = this.chaseScene!.at; f.rotorX = at.x; f.rotorY = at.y; f.rotorZ = at.z; }
    f.ears = session !== null && session.blindfold ? 1.7 : 1;
    f.draft = viewing ? 0 : this.sim.car.draft; f.gust = Math.abs(this.shove);
    if (!quiet && !wrecked && !away) f.grooves = onGrooves(this.sim.road.offsetAt(this.pos.x, this.focusWorldZ), SHAPES[f.car].front.x);
    if (!viewing && !quiet && !wrecked && !this.finish.past && this.sim.tyres.flat(this.sim.snapshot.runTime * 1000)) f.grooves = Math.max(f.grooves, 0.75); // (flat tyres rumble, too)
    if (!viewing && !quiet && f.engine && !this.finish.past) {
      const felt = this.felt; felt.grooves = f.grooves; felt.speed = f.speed; felt.slide = f.slide; felt.scrub = f.scrub; felt.shove = this.shove; felt.scrape = f.scrape; felt.airborne = f.airborne;
      gamepadShake(felt, this.shake); this.input.rumble(this.shake.strong, this.shake.weak, performance.now());
    }
    f.cover = this.cover; f.wet = c.wet * (1 - this.carCover); f.rain = c.rain * (1 - this.cover); f.storm = c.storm; f.flash = this.bolt; f.strike = c.strike;
    f.hazards = session !== null && slot >= 0 && !away && session.carHazards(slot); f.hazardLit = lit;
    if (session) this.bombKit?.hear(session.you, !viewing ? session.you : session.viewMode === 'ride' ? this.watchedNow : -1);
    this.sound.update(dt);
  }

  /** The sky of this frame: of the run and the moment on screen, exactly as drawTraffic takes them. */
  private lookAtSky(session: MultiplayerSession | null, viewing: boolean, t: number): void {
    const sim = this.sim;
    if (this.benchmark) {
      conditionsAt(1, HARDEST_SKY, 0, this.conditions); // the level must hold in this, not only in sunshine
      return;
    }
    this.runSeconds = t;
    if (!Number.isFinite(this.runSeconds)) this.runSeconds = 0; // watching, before the clocks agree
    if (session && !session.driving) sim.sky = session.timelineSky; // the lobby shows what the leader picks
    if (viewing) conditionsAt(session!.timelineRunId >= 0 ? session!.timelineSeed : sim.trafficSeed, session!.timelineSky, this.runSeconds, this.conditions);
    else conditionsAt(sim.trafficSeed, sim.sky, this.runSeconds, this.conditions);
  }

  /** The players' cars in full on High, with fewer triangles on the other tiers. */
  private setHeroDetail(): void {
    this.heroLevel = this.tier.name === 'high' ? 0 : this.tier.name === 'mid' ? 1 : 2;
    this.finerCars = this.middleCars = 0;
    this.toMake.length = 0;
    this.peopleHere = 0;
    this.showDetail();
  }
  private showDetail(): void {
    this.carView.setDetail(this.heroLevel);
    for (const v of this.remoteViews) v?.setDetail(this.heroLevel);
    this.cabins.setDetail(this.heroLevel);
    this.decals.setDetail(this.heroLevel);
    if (this.ragdolls) this.ragdolls.level = this.heroLevel;
    this.ghosts?.setDetail(this.heroLevel);
    this.cockpit?.setDetail(this.heroLevel);
  }

  /**
   * A car whose simple version is not here yet (all but the one chosen: playerModels.ts): its file is fetched, one after the other,
   * first of those in use; then everything that belongs to it is made, a piece a picture; and only then it is shown.
   */
  private otherCars(session: MultiplayerSession | null): void {
    if (!this.coatShaders) { this.coatShaders = true; void this.shadersReady(GLOSSY[0]).then(() => { this.coated = true; }); }
    let next: CarId | null = null, best = -1;
    for (let i = 0; i < CAR_IDS.length; i++) {
      const id = CAR_IDS[i];
      if (isShown(id)) continue;
      if (isHere(id, 2) && (isPictured(id) ? this.painted >> i & 1 : this.coated)) { this.toMake.push(...steps(id, 2), ...cabinSteps(id, 2), () => this.cabins.prepare(id), () => this.policeToo(id)); return; }
      if (this.carsAsked >> i & 1) continue;
      let wanted = id === this.sim.nextCar ? 2 : id === this.sim.car.id ? 1 : 0;
      if (session) for (let slot = 0; slot < MAX_PLAYERS; slot++) if (wanted === 0 && this.remoteViews[slot]?.root.visible && session.carOf(slot) === id) wanted = 1;
      if (wanted === 0 && isPictured(id)) continue; // (its pictures are a megabyte: only for who sees it)
      if (wanted > best) { best = wanted; next = id; }
    }
    if (next === null || this.carComing) return;
    const bit = 1 << CAR_IDS.indexOf(next);
    this.carsAsked |= bit;
    this.carComing = true;
    const id = next;
    void loadCar(id, 2).then(() => (isPictured(id) ? this.pictures(id) : undefined)).then(() => { this.carComing = false; }, () => { this.carComing = false; setTimeout(() => { this.carsAsked &= ~bit; }, ASK_AGAIN_MS); });
  }
  /** The pictures of a car that has some (skins/), and the shaders that show them: other cars never need those, so they are made with the first such car, beside the page. */
  private async pictures(id: CarId): Promise<void> {
    await bringSkin(this.renderer, id, 2); // (the small ones: it is there so much earlier on a slow line, and in any case. The fine ones come behind them, as for the car one began with: finerDetail)
    if (!this.pictureShaders) { await this.shadersWithPictures(id); this.pictureShaders = true; }
    this.painted |= 1 << CAR_IDS.indexOf(id); // (not before: the first picture of it would wait two seconds for them)
  }
  private pictureShaders = false;
  private painted = 0;
  /** The page begins with the paint of its own car alone, as each set of shaders takes a second or two. The others are made as soon as it runs, and no other car is shown before: the plain paint, that of the sports cars, and both faded. */
  private coatShaders = false;
  private coated = false;
  private shadersWithPictures(id: CarId): Promise<void> { this.cockpit.stuff(id); return this.shadersReady(id); }
  private async shadersReady(id: CarId): Promise<void> {
    this.keepReady(id);
    // (A browser may never say that it is done, and every other car waits behind this one.)
    await Promise.race([this.compileAhead().catch(() => {}), new Promise((resolve) => setTimeout(resolve, SHADERS_MS))]);
  }
  /** A paint of its own (paints.ts), and one with pictures, stays in the scene, unseen, on a shape of its own: so its shaders are made with all others, ahead of time, again after a change of quality, whoever wears it then. One car for all of its kind: they have the same shaders. */
  private keepReady(id: CarId): void {
    const pictured = isPictured(id), bit = pictured ? 1 : 2;
    if (this.coatsReady & bit) return;
    this.coatsReady |= bit;
    const shape = pictured ? new PlayerModel(id, 2).body : playerCar(this.carView.carId).body, // (paint without pictures asks nothing of a shape that any car does not have)
      world = new THREE.Group(); world.visible = world.matrixAutoUpdate = false; world.userData.warm = true;
    // (With the plain paint, too: a police car wears it at once, and nobody else may until then.)
    for (const m of [coatOf(this.carMaterial, id), coatOf(this.fadedMaterial, id), ...(pictured ? [] : [this.carMaterial])]) { const im = new THREE.InstancedMesh(shape, m, 1); im.setColorAt(0, this.hoodColor); im.castShadow = true; im.receiveShadow = false; im.frustumCulled = false; im.visible = false; world.add(im); }
    this.ctx.scene.add(world);
  }
  private coatsReady = 0;
  private carsAsked = 0;
  private carComing = false;
  private skinComing = false;
  /** The last pieces of a car that has come: where there are police cars it gets its paint and lights, then everybody sees it. */
  private policeToo(id: CarId): void {
    if (!this.police.add(id, this.renderer)) { this.toMake.unshift(() => this.policeToo(id)); return; }
    showCar(id);
    this.showDetail();
  }

  /**
   * The finer levels of a car are files of their own, fetched when somebody in the room has that car, and made beside the page
   * (maker.ts; or here in pieces of a few milliseconds, one a picture), so that nobody notices. Until then (and offline) it is
   * drawn as on Low.
   */
  private finerDetail(session: MultiplayerSession | null): void {
    const next = this.toMake.shift();
    if (next) { next(); return; }
    this.otherCars(session);
    if (this.toMake.length > 0) return;
    this.newPeople(session);
    // (The quality was changed, or the car one began with came with its small pictures.)
    let coarse: CarId | null = null;
    if (!this.skinComing) for (let i = 0; i < PICTURED.length; i++) if (isShown(PICTURED[i]) && !skinIsAt(PICTURED[i], this.heroLevel)) coarse = PICTURED[i];
    if (coarse !== null) { this.skinComing = true; void bringSkin(this.renderer, coarse, this.heroLevel).then(() => { this.skinComing = false; }, () => { setTimeout(() => { this.skinComing = false; }, ASK_AGAIN_MS); }); }
    if (this.heroLevel === 2) return;
    let want = 1 << CAR_IDS.indexOf(this.sim.nextCar) | 1 << CAR_IDS.indexOf(this.sim.car.id);
    if (session) for (let slot = 0; slot < MAX_PLAYERS; slot++) if (this.remoteViews[slot]?.root.visible) want |= 1 << CAR_IDS.indexOf(this.remoteViews[slot]!.carId);
    want &= ~this.finerCars;
    for (let i = 0; i < CAR_IDS.length; i++) if (!isShown(CAR_IDS[i])) want &= ~(1 << i); // (first what everything of it stands on)
    if (want === 0) { if (this.heroLevel === 0 && session) this.middleDetail(); return; }
    const id = CAR_IDS[31 - Math.clz32(want)], level = this.heroLevel;
    this.finerCars |= 1 << CAR_IDS.indexOf(id);
    const make = (): void => { if (this.heroLevel === level) this.toMake.push(...steps(id, level), ...cabinSteps(id, level), ...this.sendAhead(id, level), () => this.showDetail()); };
    if (isHere(id, level)) make(); else void bringCar(id, level).then(make, () => { setTimeout(() => { this.finerCars &= ~(1 << CAR_IDS.indexOf(id)); }, ASK_AGAIN_MS); });
  }

  /** All that is drawn of a car at a level goes to the graphics card, a shape a picture, before it is shown. */
  private sendAhead(id: CarId, level: PersonLevel): (() => void)[] {
    const c = this.courier, car = playerCar(id, level), cabin = (): Cabin => cabinOf(id, level); // (each shape is asked for when its turn comes: it may not be made yet)
    return [() => c.send(car.body), () => c.send(playerWheel(id, level)), () => c.send(playerWheel(id, level, true)), () => c.send(windowsOf(id, level)), () => c.send(screenOf(id, level)), () => c.send(car.hood),
      () => c.send(cabin().fixed), () => c.send(cabin().frame), () => { c.send(cabin().rim); c.send(cabin().screen); }, () => c.send(car.whole)];
  }

  /** On High friends further ahead are drawn with the model of Medium (playerCarView.ts): it comes once everything finer is here. */
  private middleDetail(): void {
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      const v = this.remoteViews[slot], bit = v?.root.visible ? 1 << CAR_IDS.indexOf(v.carId) : 0;
      if (!v || bit === 0 || (this.middleCars & bit) !== 0) continue;
      const id = v.carId;
      this.middleCars |= bit;
      void bringCar(id, 1).then(() => { if (this.heroLevel === 0) this.toMake.push(...steps(id, 1)); }, () => { setTimeout(() => { this.middleCars &= ~bit; }, ASK_AGAIN_MS); });
      return;
    }
  }

  /** Who player `slot` is to look at; without a room it is us. */
  private lookOf(slot: number): LookId {
    const s = this.session;
    return !s || slot === s.you || s.you < 0 ? this.ownLook : s.lookOf(slot);
  }

  /** Characters come when somebody has picked them, and are made ready like the cars' finer levels, one piece a picture. */
  private newPeople(session: MultiplayerSession | null): void {
    let want = 1 << LOOK_IDS.indexOf(this.ownLook);
    if (session) for (const p of session.state.room?.players ?? NO_PLAYERS) want |= 1 << LOOK_IDS.indexOf(p.look ?? DEFAULT_LOOK);
    want &= ~this.peopleHere & ~1; // (the driver, the first in the list, needs nothing)
    if (want === 0) return;
    const look = LOOK_IDS[31 - Math.clz32(want)] as CharacterId, level = this.heroLevel;
    this.peopleHere |= 1 << LOOK_IDS.indexOf(look);
    void bringPerson(look).then(() => {
      if (this.heroLevel !== level) return;
      for (let l = level; l <= 2; l++) { const at = l as PersonLevel; this.toMake.push(() => { personShapes(look, at); }, () => this.cabins.avatars.prepare(look, at), ...(['torsoLegs', 'arms', 'head', 'full', 'skinned'] as const).map((part) => () => this.courier.send(personShapes(look, at)[part]))); }
      // (The simplest one too: it stands in when the quality changes, until the new one is made.)
      this.toMake.push(() => this.cockpit.occupants.prepare(look, level)); if (level < 2) this.toMake.push(() => this.cockpit.occupants.prepare(look, 2));
    }, () => { setTimeout(() => { this.peopleHere &= ~(1 << LOOK_IDS.indexOf(look)); }, ASK_AGAIN_MS); });
  }

  /** The other players' cars for the map on the dash: how many of `dashFriends` are filled. */
  private dashCount(): number {
    let n = 0;
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      const v = this.remoteViews[slot];
      if (!v || !v.seen) continue;
      const f = this.dashFriends[n++];
      f.z = v.root.position.z + this.originZ;
      f.color = slotColor(slot);
    }
    return n;
  }

  /** The bonnet the driver looks over: of the car, and in the colour of the driver, whose eyes the camera has. */
  private drawHood(cockpitView: boolean, slot: number, car: CarId): void {
    this.hood.visible = cockpitView;
    this.rig.eyeRaise = INSIDES[car].raise; // (also on the way into the seat)
    if (!cockpitView) return;
    const model = playerCar(car, readyLevel(car, this.heroLevel));
    const police = this.police.is(slot) && !isPictured(model.id); // (those with pictures keep their own paint under the driver's eyes, as they always did)
    this.hood.geometry = model.hood; this.hood.material = coatOf(this.carMaterial, model.id, police);
    this.hoodAt.makeRotationFromQuaternion(this.seenRot).setPosition(this.boxOffset.set(0, -BODY_ORIGIN_HEIGHT, 0).applyQuaternion(this.seenRot).add(this.seenPos));
    this.hood.setMatrixAt(0, this.hoodAt);
    this.hood.instanceMatrix.needsUpdate = true;
    this.hood.setColorAt(0, this.hoodColor.set(worn(model.id, this.session ? slotColor(slot) : soloColor(car), police)));
    this.hood.instanceColor!.needsUpdate = true;
    this.cockpit.setCar(car);
    this.cockpit.setDriver(this.lookOf(slot), slotColor(slot));
    this.cockpit.setPaint(this.hoodColor);
  }

  // ---------------------------------------------------------------- Pass the Bomb, Two Drivers

  private bombKit: BombKit | null = null;
  private bombNext = 0;
  private duo: { m: typeof import('../ui/duoView'); view: DuoView; news: DuoNews; shown: DuoShown } | null = null;
  private duoNext = 0;
  private readonly duoFacts: DuoFacts = { runId: -1, endless: false, now: 0, t: Number.NaN, startMs: Number.NaN, you: -1, car: -1, players: [], teams: [], stop: null, keys: 0 };

  /** Fetch what only Pass the Bomb needs, for a room that will play it. */
  private prepareBomb(): void {
    void import('./bombKit').then((m) => {
      if (this.bombKit) return;
      const { puffs, sparks } = this.effects;
      this.bombKit = new m.BombKit({ scene: this.ctx.scene, road: this.sim.road, paint: this.carMaterial, glows: this.glows, puffs, sparks, layers: 1 << MIRRORED_LAYER }, document.getElementById('run')!, this.sound, {
        tell: (big, small, sure) => this.hud.tell(big, small, sure),
        sound: (name) => this.sound.play(name, 'ui'),
        jolt: (strong, ms) => this.input.jolt(strong, ms),
        name: (slot) => findPlayer(this.session?.state.room ?? null, slot)?.nickname ?? '',
        far: (metres) => formatDistance(metres, this.units),
      });
      void this.compileAhead();
    }, () => {});
  }

  /** Where the car of `slot` is on this picture, or lies after a crash (false: nowhere). */
  private readonly placeOf = (slot: number, out: THREE.Vector3): boolean => {
    const session = this.session;
    if (slot < 0 || session === null) return false;
    if (slot === session.you && !session.viewing) { out.copy(this.pos); return true; }
    const p = this.wreckDrawn[slot] ? this.drawnPoses[slot] : session.remotes[slot].visible ? session.remotes[slot].pose : null;
    if (p === null) return false;
    out.set(p.px, p.py, p.pz - this.originZ);
    return true;
  };

  /** The bomb on its car, on its way or going off, at run time `t`; who has it, and what there is to say about it. */
  private showBomb(session: MultiplayerSession | null, viewing: boolean, cockpitView: boolean, t: number, now: number): void {
    const room = session?.state.room ?? null, b = session !== null && this.modeName === 'multi' ? session.bomb : null;
    if (room !== null && this.bombKit === null && now >= this.bombNext && (b !== null || modeOf(room.race) === 'bomb')) {
      this.bombNext = now + 5000; // (asked again if it does not come)
      this.prepareBomb();
    }
    const k = this.bombKit;
    if (k === null) return;
    if (session === null || room === null || b === null) { k.off(); return; }
    const s = k.seen, me = viewing ? this.watchedNow : session.you, back = findPlayer(room, session.you)?.back, at = this.bombAt;
    k.at(b, session.timelineRunId, t);
    s.now = now; s.you = session.you; s.me = me;
    s.part = !viewing ? 'driver' : session.viewMode === 'ride' ? 'rider' : 'watcher';
    s.key = this.input.padInUse ? 'Back' : 'R';
    s.leapTo = back?.far && t < back.ms ? back.with ?? -1 : -1;
    s.still = s.down = s.away = 0;
    for (const p of room.players) if (hasCar(p)) { s.still |= 1 << p.id; if (p.status !== 'driving' || !p.connected) s.away |= 1 << p.id; }
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      const there = this.placeOf(slot, at);
      k.x[slot] = there ? at.x : Number.NaN;
      k.z[slot] = there ? at.z + this.originZ : Number.NaN;
      if (this.wreckDrawn[slot]) s.down |= 1 << slot;
    }
    if (!viewing && this.crash.flow.crashed) s.down |= 1 << session.you;
    const calm = this.calmLights || (this.fewFlashes?.matches ?? false), scene = k.scene;
    if (scene.begin(k.show)) {
      const seat = cockpitView ? me : -1;
      if (!viewing && (this.carView.seen || cockpitView)) scene.car(session.you, this.carView.carId, this.carView.bodyPos, this.carView.bodyRot, this.vel.x, this.vel.z);
      for (let slot = 0; slot < MAX_PLAYERS; slot++) {
        const v = this.remoteViews[slot], d = this.drawnPoses[slot];
        if (this.wreckDrawn[slot]) scene.car(slot, shownAs(session.carOf(slot)), this.rPos.set(d.px, d.py, d.pz - this.originZ), this.rRot.set(d.qx, d.qy, d.qz, d.qw), 0, 0);
        else if (viewing && slot === seat && this.crash.wrecks.hasPlayer(slot)) scene.car(slot, shownAs(session.carOf(slot)), this.pos, this.rot, 0, 0); // (we sit in the wreck: it is not drawn, but it burns where it slides)
        else if (v && (v.root.visible || (viewing && slot === seat))) scene.car(slot, v.carId, v.bodyPos, v.bodyRot, session.remotes[slot].pose.vx, session.remotes[slot].pose.vz);
      }
      const push = scene.end(this.rig.camera.position, seat, this.originZ, this.light.carLights * (1 - 0.4 * this.cover), calm, this.tier.name === 'low', this.ctx.scene.fog as THREE.Fog);
      if (push > 0) this.rig.shake(push);
    }
    k.tell(this.rig.camera, calm, this.placeOf);
  }
  private readonly bombAt = new THREE.Vector3();

  /** Two Drivers: who has which part, both inputs, the hearts, and what the two did before a crash. `inp`: what is pressed here. */
  private showDuo(session: MultiplayerSession | null, inp: Readonly<FrameInput>, now: number): void {
    const room = session?.state.room ?? null, teams = session?.duo ?? null;
    if (room !== null && this.duo === null && now >= this.duoNext && (teams !== null || modeOf(room.race) === 'duo')) {
      this.duoNext = now + 5000; // (asked again if it does not come)
      void import('../ui/duoView').then((m) => {
        this.duo ??= { m, view: new m.DuoView(document.getElementById('run')!), shown: m.newDuoShown(), news: new m.DuoNews({ tell: (big, small) => this.hud.tell(big, small), sound: (name) => { if (!this.finish.on) this.sound.play(name, 'ui'); } }) };
      }, () => {});
    }
    const d = this.duo;
    if (d === null || session === null) return;
    let f: DuoFacts | null = null;
    if (teams !== null && room?.run) {
      f = this.duoFacts;
      f.runId = room.run.runId; f.endless = room.run.endless === true; f.now = now;
      f.t = session.timelineMs(); f.startMs = session.countdownRunMs();
      f.you = session.you; f.car = session.myCar(); f.players = room.players; f.teams = teams; f.stop = room.play?.stop ?? null;
      f.keys = this.crash.flow.crashed ? 0 : (inp.throttle > 0.05 || inp.brake > 0.05 || inp.handbrake ? 1 : 0) | (Math.abs(inp.steer) > 0.3 ? 2 : 0) | (inp.shift !== 0 ? 4 : 0);
    }
    d.news.frame(f);
    d.m.fillDuo(f, d.shown);
    if (f !== null && f.startMs > 1000 && session.duoPart === 'steers' && !session.pedalsHeard) d.shown.here = false; // (they look at something else, or their line is gone: we know first)
    const i = session.inputs;
    d.shown.wheel = i.wheel; d.shown.gas = i.throttle; d.shown.brake = i.brake;
    d.view.show(d.shown, now);
    const did = d.news.car >= 0 ? session.didIn(d.news.car) : null, words = did ? d.news.crash(d.news.car, did.runMs, did.did, session.timelineMs()) : null; // (also after the run has ended)
    if (words) d.view.crash(words, now);
  }

  /** Fetch what a police chase needs beside the police paint, for a room that will play one. */
  preparePolice(): void {
    this.sound.wantSirens();
    void import('../render/chaseScene').then((m) => {
      if (this.chaseScene) return;
      this.chaseScene = new m.ChaseScene(this.ctx.scene, this.sim.road, this.propMat, DECOR_LAYER);
      void this.compileAhead();
    }, () => {});
    void import('../ui/chaseView').then((m) => { this.chaseView ??= new m.ChaseView(document.getElementById('run')!); }, () => {});
  }

  // ---------------------------------------------------------------- police chase: boost, spikes, helicopter

  /** Our own car is a runner's, on its way. */
  private runs(session: MultiplayerSession | null): boolean {
    return session !== null && session.driving && session.chase !== null && !this.finish.past && !isPolice(session.chase, session.you, session.runMs());
  }

  private get extraKey(): string { return this.input.padInUse ? 'X' : 'F'; }

  /** The one key of both sides: a runner's boost, or the spikes of the police. */
  private chaseKey(session: MultiplayerSession): void {
    if (!this.controllingCar || session.chase === null) return;
    if (this.runs(session)) {
      if (!this.sim.boost.use()) return;
      this.sound.play('boost', 'effects', 0.9);
      this.input.jolt(0.5, 260);
    } else if (session.spikesInMs() === 0) {
      const front = session.frontRunner(), road = this.sim.road;
      if (front < 0) return;
      const p = session.remotes[front].pose;
      if (gateZ(session.timelineRace.km) - p.pz < SPIKES.gate) this.hud.tell('Too late for spikes', 'They are almost at the gate');
      else session.laySpikes(laneAt(road.offsetAt(p.px, p.pz)));
    }
  }

  /** The strip, the helicopter, the bar and the name over whom the police are after; and what our own tyres have just gone over. */
  private showChase(session: MultiplayerSession | null, viewing: boolean, dt: number): void {
    const chase = session?.chase ?? null, room = session?.state.room, sim = this.sim, scene = this.chaseScene, view = this.chaseView;
    sim.spikes = session?.driving ? chase?.spikes : undefined;
    this.rotorOn = false;
    if ((viewing || !session) && sim.boost.on) sim.boost.clear(); // (its time runs with our car, and we have none)
    if (!session || !chase || !room || this.modeName !== 'multi') {
      if (this.chaseShown) { this.chaseShown = false; scene?.clear(); view?.show(-1, false, ''); view?.hunt('', '', 0, 0); }
      return;
    }
    this.chaseShown = true;
    if (sim.spiked !== this.spikesFelt) {
      this.spikesFelt = sim.spiked;
      this.hud.tell('Flat tyres!', `Little grip for ${SPIKES.flat / 1000} s`);
      this.sound.play('flat', 'effects', 1);
      this.input.jolt(1, 320);
      this.rig.shake(6);
    }
    const t = this.finish.past ? this.slowAt * 1000 : session.timelineMs(), me = viewing ? session.watchedCar : session.you, police = me >= 0 && isPolice(chase, me, t);
    const calm = this.calmLights || (this.fewFlashes?.matches ?? false), cam = this.rig.camera, from = cam.position.z + this.originZ;
    // (Through the gate it stays with us to the end of the slow motion.)
    const front = this.finish.past && !viewing && !police ? session.you : session.frontRunner(), last = police && !viewing ? (this.staysBehind(session) ? -1 : session.prey()) : chase.runners >= 2 ? session.frontRunner(true) : -1;
    if (scene) {
      scene.spikes(chase.spikes, t, this.originZ, from - 160, from + 900, this.glows, calm);
      const up = front >= 0 && t >= helicopterFrom(chase), own = front === session.you && !viewing, p = up && !own ? session.remotes[front].pose : null;
      const at = !up ? null : p === null ? this.seenPos : this.blindDir.set(p.px, p.py, p.pz - this.originZ);
      this.rotorOn = scene.fly(at, at === null ? 0 : at.z + this.originZ, p === null ? this.vel.z : p.vz, t, this.originZ, this.light.carLights, calm, this.glows, cam.position, dt);
      if (up && !this.rotorTold && t > 0) { this.rotorTold = true; this.hud.tell('A helicopter', police ? 'It shows you the runner in front' : 'It follows whoever is in front'); }
      if (!up) this.rotorTold = false;
    }
    this.hunted = last >= 0 && last === me;
    if (!view) return;
    // The bar: what fills it is different for the two sides.
    const wait = session.spikesInMs(), boost = sim.boost, fresh = this.frameNow >= this.chaseTextAt || this.chaseText === ''; // (its words are made some times a second, not for every picture)
    if (fresh) this.chaseTextAt = this.frameNow + CHASE_TEXT_MS;
    const aside = viewing || this.crash.flow.crashed || this.finish.past, lays = !aside && wait === wait, runs = !aside && !lays && this.runs(session);
    if (fresh) this.chaseText = lays ? (wait === 0 ? `Spikes: press ${this.extraKey}` : `Spikes in ${Math.ceil(wait / 1000)} s`) : !runs ? '' : boost.on ? 'Boost' : boost.full ? `Boost: press ${this.extraKey}` : 'Close passes fill the boost';
    view.show(lays ? 1 - Math.min(1, wait / SPIKES.every) : runs ? boost.shown : -1, lays ? wait === 0 : runs && boost.on, this.chaseText);
    // Whom the police are after (whoever rides or watches: the last runner): over the car, or at the edge of the picture on that side.
    if (last < 0 || !police || last === me || !session.remotes[last].visible) { view.hunt('', '', 0, 0); return; }
    const p = session.remotes[last].pose, v = this.blindDir.set(p.px, p.py + 2.1, p.pz - this.originZ), far = v.distanceTo(cam.position);
    cam.updateMatrixWorld();
    const behind = v.applyMatrix4(cam.matrixWorldInverse).z > 0;
    v.applyMatrix4(cam.projectionMatrix);
    const x = behind ? (v.x < 0 ? 1 : -1) : v.x, y = behind ? -0.2 : v.y;
    if (fresh || this.lastSlot !== last) { this.lastSlot = last; this.lastName = findPlayer(room, last)?.nickname ?? ''; this.lastFar = formatDistance(far, this.units); }
    view.hunt(this.lastName, this.lastFar, Math.min(0.93, Math.max(0.07, 0.5 + 0.5 * x)), Math.min(0.86, Math.max(0.24, 0.5 - 0.5 * y)));
  }
  private chaseScene: ChaseScene | null = null;
  private chaseView: ChaseView | null = null;
  private chaseShown = false;
  private spikesFelt = 0;
  private chaseTextAt = 0;
  private chaseText = '';
  private lastSlot = -1;
  private lastName = '';
  private lastFar = '';
  private rotorOn = false;
  private rotorTold = false;
  private hunted = false;

  /** Whoever is police looks and sounds like it: after every car has its place in this picture, before the lights are handed over. */
  private drawPolice(session: MultiplayerSession | null, viewing: boolean, cockpitView: boolean, dt: number): void {
    const p = this.police, low = this.tier.name === 'low', calm = this.calmLights || (this.fewFlashes?.matches ?? false);
    if (!p.begin(this.policeMask, this.policeLights, calm, this.frameNow / 1000, dt, this.light.carLights * (1 - 0.4 * this.cover), low ? 2 : 4, this.renderer)) return;
    const me = session && session.you >= 0 ? session.you : 0, seat = !cockpitView ? -1 : viewing ? this.watchedNow : me, eye = this.rig.camera;
    p.dress(me, this.carView);
    if (!viewing && (this.carView.seen || cockpitView)) p.car(me, this.carView, cockpitView, this.glows, eye);
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      const v = this.remoteViews[slot];
      if (v) p.dress(slot, v);
      if (this.wreckDrawn[slot]) {
        const d = this.drawnPoses[slot];
        p.wreck(slot, shownAs(session!.carOf(slot)), this.rPos.set(d.px, d.py, d.pz - this.originZ), this.rRot.set(d.qx, d.qy, d.qz, d.qw), false, this.glows, eye);
      } else if (v && v.root.visible) p.car(slot, v, slot === seat, this.glows, eye);
    }
    if (seat >= 0) p.hood(this.hood, seat, shownAs(viewing ? session!.carOf(seat) : this.sim.car.id));
    p.hear(this.sound, viewing ? (this.rig.standing ? -1 : this.watchedNow) : me, this.originZ);
    p.end(seat, this.glows, this.seenPos, this.seenRot, this.mirror.live ? null : this.cockpit.mirrorSurfaces);
  }

  /** The run's time on screen, and a clock for wind, rain and ripples that stands still in a pause. */
  private runSeconds = 0;
  private windSeconds = 0;

  /** The lightning of this frame as it is, for the thunder. */
  private bolt = 0;

  /** Someone who asked their system for less motion gets lightning without the flash. */
  private readonly fewFlashes = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;

  /** Light for this frame from its sky: scene, road shader, cockpit, last pass, and the lamps along the road. */
  private lightScene(cockpitView: boolean, worldSeconds: number): void {
    this.windSeconds += worldSeconds;
    this.bolt = this.conditions.flash;
    if (this.fewFlashes?.matches) this.conditions.flash *= 0.12;
    const camera = this.rig.camera, road = this.sim.road, camZ = camera.position.z + this.originZ;
    const c = this.conditions, l = lightOf(c, this.light, shareOf(road.seed, camZ, TOWN));
    // In a tunnel the eyes open wider by day, within a second or so, and its mouth glares; out of it they need a moment again. Cars have their lights on in there.
    this.cover = coverAt(road.seed, camZ);
    this.carCover = coverAt(road.seed, this.focusWorldZ);
    const inside = this.cover, open = 1 - inside, eyes = inside * (1 - l.lamps);
    // (After a cut, a new run or another car they are used to it already.)
    this.eyes = Math.abs(camZ - this.eyesAt) < 40 ? this.eyes + (eyes - this.eyes) * (1 - Math.exp(-worldSeconds * (eyes > this.eyes ? 2.4 : 3.5))) : eyes;
    this.eyesAt = camZ;
    l.exposure *= 1 + 0.85 * this.eyes;
    l.carLights = Math.max(l.carLights, this.carCover);
    applyLight(this.ctx, l, c, this.tier.drawDistance, this.picture.hdr, this.tier.name === 'low');
    this.chunks.setSmallSeen(smallPlantsSeen(l, this.tier.drawDistance));
    if (this.benchmark) this.ctx.sun.shadow.autoUpdate = true; // measured with the shadows a day in the rain has
    WORLD.kdFine.value = this.tier.name === 'low' ? 0 : 1;
    updateWorld(l, c.wet, c.rain, this.windSeconds, this.runSeconds, road, camZ, this.originZ);
    updateWorks(road, camZ, this.originZ, this.tier.drawDistance, l.lamps);
    this.landmarks.setLamps(l.lamps);
    this.gate.setLamps(l.lamps);
    this.sea.update(this.rig.camera.position.z + this.originZ, this.originZ);
    this.trafficView.shadows.light(l, this.ctx.sun, this.tier.shadowMapSize > 0 ? this.ctx.sun.shadow.intensity : 0, this.picture.hdr, this.ctx.scene.fog as THREE.Fog, this.ctx.far);
    this.landmarks.update(camZ - (this.lookingBack ? this.tier.drawDistance : 120), camZ + (this.lookingBack ? 120 : this.tier.drawDistance));
    this.gate.update(camZ - (this.lookingBack ? this.tier.drawDistance : 120), camZ + (this.lookingBack ? 120 : this.tier.drawDistance));
    this.ctx.sky.mesh.position.copy(camera.position);
    followWithSun(this.ctx, this.pos, camera.getWorldDirection(this.sunward), l);
    // (Medium spares nothing before its picture gets coarser: there that is the sign.)
    this.farShadows?.update(l, camera, this.sunward, road, this.pos.z + this.originZ, this.originZ, this.governor.spared >= 1 || this.governor.scale < Math.min(this.tier.renderScale, this.scaleCap) - 0.01);
    this.picture.bloomStrength = l.bloom;
    this.picture.vignette = l.vignette;
    // (It goes and comes by degrees when the frame rate asks for it: nobody shall see it switched.)
    this.shadeSpared += (this.governor.spared >= 1 ? 1 : -1) * 0.02;
    this.shadeSpared = Math.min(1, Math.max(0, this.shadeSpared));
    this.picture.shade = shadeStrength(l.disc, l.lamps, c.fog) * open * (1 - this.shadeSpared);
    this.mirror.spare = this.governor.spared >= 2;
    this.aimSun(l);
    // The beam of the car the camera is with.
    const w = WORLD;
    w.kdHead.value = 5.5 * l.carLights * l.beam;
    w.kdHeadDir.value.set(0, -0.045, 1).applyQuaternion(this.rot).normalize();
    w.kdHeadPos.value.set(0, 0.08, 2.1).applyQuaternion(this.rot).add(this.pos);
    // (A car without white lamps lights the road like any other, but from ahead of it no white cloud may hang before its nose.)
    const rows = playerCar(this.carView.carId).rows, lamp = w.kdHeadPos.value, ahead = w.kdHeadDir.value, eye = camera.position;
    w.kdBeamSeen.value = rows && !rows.head ? Math.min(1, Math.max(0, 1 - ((eye.x - lamp.x) * ahead.x + (eye.y - lamp.y) * ahead.y + (eye.z - lamp.z) * ahead.z) * 2)) : 1;
    w.kdPixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, this.picture.rows);
    // Light in the air: the posts next ahead (behind, in a look back). Each comes in and goes out by degrees.
    w.kdAirLit.value = w.kdFine.value > 0 && l.airLit > 0.02 ? 0.19 * l.airLit * open : 0;
    if (w.kdAirLit.value > 0) {
      const way = camera.getWorldDirection(this.sunward).z < 0 ? -1 : 1, first = Math.ceil((camZ * way - 20 - LAMP.spacing / 2) / LAMP.spacing) * LAMP.spacing + LAMP.spacing / 2;
      for (let i = 0; i < LIT_POSTS; i++) {
        const past = first + i * LAMP.spacing - camZ * way, z = camZ + way * past;
        road.pointAt(z, 0, this.lampAt);
        w.kdPosts.value[i].set(this.lampAt.x, this.lampAt.y + LAMP.height, z - this.originZ, lampOff(road.seed, Math.floor(z / LAMP.spacing)) || inTunnel(road.seed, z) ? 0 : 2 * Math.min(1, (past + 20) / 12, Math.max(0, ((LIT_POSTS - 1) * LAMP.spacing + 30 - past) / 50)));
      }
    }
    const way = camera.getWorldDirection(this.sunward).z < 0 ? -1 : 1;
    this.air.begin(c.fog * open, w.kdAirLit.value, road.seed, this.runSeconds, this.originZ, fogOver(c.fog, this.tier.drawDistance), (road.elevation(camZ + 25 * way) - road.elevation(camZ)) / (25 * way));
    this.air.lamps(road, camZ, way, this.originZ);
    this.glows.begin();
    this.roadLights.level = l.carLights;
    this.roadLights.dark = l.lamps;
    this.roadLights.hazy = Math.min(1, c.fog * c.fog + 0.1 * c.rain) * open;
    this.roadLights.hdr = this.picture.hdr;
    this.roadLights.eye.set(camera.position.x, WORLD.kdRoadY.value, camera.position.z);
    this.roadLights.wet = c.wet * (1 - this.carCover);
    this.roadLights.follow(this.pos, this.rot);
    const range = (this.ctx.scene.fog as THREE.Fog).far;
    this.roadLights.lamps(road, camZ - (this.lookingBack ? range : 60), camZ + (this.lookingBack ? 60 : range), this.originZ, l.lamps);
    const drops = c.rain * (1 - this.carCover);
    this.paintWater.update(worldSeconds, drops, this.focusSpeed);
    this.paintWater.show(this.tier.name === 'low' ? 0 : this.tier.name === 'mid' ? 1 : 2, l, this.rig.showing, this.rig.arriving);
    if (!cockpitView) this.cockpit.rainGlass.update(worldSeconds, drops, this.focusSpeed, this.cabinLight); // the wipers go on, seen or not
    if (cockpitView) {
      // The interior is not lit by the scene's lights: its light is worked out here. Lamps sweep through as they pass.
      const dz = Math.abs((((camZ % 50) + 50) % 50) - 25), lamp = lampOff(road.seed, Math.floor(camZ / LAMP.spacing)) ? 0 : l.lamps * Math.max(0, 1 - dz / 14);
      const k = l.ambient * open, a = l.above, b = l.below, s = l.sunPower * 0.05 * open;
      // (A tunnel's lamps pass one after the other too, every 12.5 m.)
      const tube = inside * (0.38 + 0.26 * Math.cos((camZ / 12.5) * 2 * Math.PI + Math.PI)), night = lamp * open;
      this.cabinLight.setRGB(
        (a[0] * 0.8 + b[0] * 0.5) * k + l.sun[0] * s + night * 0.3 * l.lamp[0] + tube + 0.03,
        (a[1] * 0.8 + b[1] * 0.5) * k + l.sun[1] * s + night * 0.3 * l.lamp[1] + tube * 0.86 + 0.034,
        (a[2] * 0.66 + b[2] * 0.5) * k + l.sun[2] * s + night * 0.3 * l.lamp[2] + tube * 0.64 + 0.04, THREE.LinearSRGBColorSpace);
      if (inside > 0) for (let i = 0; i < 3; i++) l.skyLow[i] *= 1 - 0.93 * inside; // (what the dash mirrors; the world has its sky already)
      this.cockpit.setAmbient(this.cabinLight, l.carLights, l.skyLow);
      this.cockpit.rainGlass.update(worldSeconds, drops, this.focusSpeed, this.cabinLight);
    }
  }

  /** The light and the banks in the air before the camera, for the picture of the world that is drawn next. */
  private drawAir(): void {
    const at = this.picture.pixels(this.airPixels);
    this.air.render(this.rig.camera, at.x, at.y);
  }

  /** The live picture round the car: High with reflections, and not while a level that needs less has it. */
  private bringLive(): void {
    const on = this.tier.name === 'high' && this.tier.reflection === 'scene';
    this.live?.setOn(on);
    if (!on || this.liveAsked) return;
    this.liveAsked = true;
    void bring(() => import('../render/liveMirror'), ASK_AGAIN_MS).then((m) => {
      this.live = new m.LiveMirror(this.renderer, { scene: this.ctx.scene, chunks: this.chunks, traffic: this.trafficView, friends: this.remoteViews, built: [...this.landmarks.meshes, ...this.gate.meshes], sea: this.sea.mesh });
      void this.compileAhead();
      this.bringLive();
    });
  }

  private drawReflection(): void {
    const at = this.seenPos, atZ = at.z + this.originZ;
    // (Slowly nothing in it is far from where it was; and from the driver's seat one sees of our car only the bonnet. Only the lamps of a tunnel pass so near and bright that one side a picture shows as jumps.)
    if (this.live) this.live.perPicture = this.governor.spared >= 3 || this.focusSpeed < 25 || this.rig.mode === 'cockpit' ? 0.5 : this.cover > 0.3 ? 2 : 1;
    this.live?.update(at, this.originZ, this.sim.road.elevation(atZ), this.sim.road.elevationSlope(atZ), this.governor.spared >= 4 ? 0 : 1, this.frameNow, this.tier.drawDistance);
    const camera = this.rig.camera, z = camera.position.z + this.originZ, road = this.sim.road;
    const lit = WORLD.kdAirLit.value, beads = WORLD.kdBeads.value, water = beads.x;
    beads.x = 0; // (too small to be seen in the road)
    WORLD.kdAirLit.value = 0; // the air is in front of the camera, not in the puddles
    this.reflection.update(this.renderer, this.ctx.scene, camera, road.elevation(z), road.elevationSlope(z), this.conditions.wet * (1 - this.cover));
    WORLD.kdAirLit.value = lit;
    beads.x = water;
  }

  /** Marks, mist and rain of this frame, after everything that makes some was drawn. */
  private drawWeather(seconds: number): void {
    const c = this.conditions, l = this.light, fog = this.ctx.scene.fog as THREE.Fog, camera = this.rig.camera;
    const day = 1 - 0.85 * this.cover, k = l.ambient * 0.42 * day, s = l.sunPower * 0.08 * day;
    this.effects.marks.update(this.originZ, fog);
    this.effects.sparks.update(seconds);
    this.effects.puffs.update(seconds, l.above[0] * k + l.sun[0] * s, l.above[1] * k + l.sun[1] * s, l.above[2] * k + l.sun[2] * s, fog);
    this.camAhead.set(0, 0, -1).applyQuaternion(camera.quaternion);
    this.rain.update(c.rain, this.tier.rainDrops, camera, this.camAhead, this.rig.velocity, this.picture.rows);
  }

  /** Between the walls of a tunnel and under its vault: a camera beside or above the car comes closer to it there, on the line between them. */
  private keepInTunnel(): void {
    const cam = this.rig.camera.position, z = cam.z + this.originZ, road = this.sim.road, w = workNear(road.seed, z, 10);
    if (w === null || w.kind !== TUNNEL) return;
    // Outside its mouths the room widens by the metre, so nothing jumps.
    const out = Math.max(0, w.from - z, z - w.to), off = Math.abs(road.offsetAt(cam.x, z)), half = TUBE_ROOM + 1.5 * out, up = cam.y - road.elevation(z), high = vaultAt(Math.min(off, TUBE_ROOM)) - 0.95 + 1.5 * out;
    if (off <= half && up <= high) return;
    const own = Math.abs(road.offsetAt(this.seenPos.x, this.seenPos.z + this.originZ)), low = this.seenPos.y - road.elevation(this.seenPos.z + this.originZ);
    const t = Math.max(off > half ? (off - half) / Math.max(0.1, off - own) : 0, up > high ? (up - high) / Math.max(0.1, up - low) : 0);
    cam.lerp(this.seenPos, Math.min(0.9, t));
  }

  /** The same for a place that belongs to no car (the camera after a crash): straight back in, sideways and down. */
  private backInTunnel(p: THREE.Vector3): void {
    const z = p.z + this.originZ, road = this.sim.road, w = workNear(road.seed, z, 0);
    if (w === null || w.kind !== TUNNEL) return;
    const off = road.offsetAt(p.x, z), over = Math.abs(off) - TUBE_ROOM, s = road.lateralSlope(z);
    if (over > 0) p.x -= Math.sign(off) * over * Math.sqrt(1 + s * s);
    p.y = Math.min(p.y, road.elevation(z) + vaultAt(Math.min(Math.abs(off), TUBE_ROOM)) - 0.6);
  }

  /**
   * Whether the camera looks back along the road (a spin, a turned car, free-look): the road chunks and the
   * drawn traffic then reach the view distance that way. The gap between the two limits stops flicker.
   */
  private updateLookBack(): void {
    const q = this.rig.camera.quaternion;
    const fz = 2 * (q.x * q.x + q.y * q.y) - 1; // z of the camera's view direction (its local -Z)
    if (fz < -LOOK_BACK_Z) this.lookingBack = true;
    else if (fz > LOOK_BACK_Z) this.lookingBack = false;
  }

  /** World z of the camera where it does not go along with the car (beside the road); else of the car. */
  private eyeZ(worldZ: number): number {
    return this.rig.standing ? this.rig.trackside.post.z + this.originZ : worldZ;
  }

  /** How long the way from the car on show into the driver's view may take, s; 0: a cut (whoever watches, or a run that is under way). */
  private startShot(session: MultiplayerSession | null): number {
    if (this.benchmark || !this.controllingCar) return 0;
    return startSeconds(session ? -session.countdownRunMs() / 1000 : null, this.rig.mode === 'cockpit');
  }

  /** The crash we look at was the bomb, in our car or in the one we rode in. */
  get byBomb(): boolean {
    const s = this.session, flow = this.crash.flow;
    return s !== null && s.blewUp(flow.source === 'ride' ? flow.car : s.you);
  }

  private hintFor(session: MultiplayerSession | null): string {
    if (this.governor.energySaverHint) return ENERGY_HINT;
    if (this.crash.flow.cameraOnRagdoll) return this.byBomb ? BLOWN_HINT : this.dctx.comesBack ? BACK_HINT : this.modeName === 'solo' ? SOLO_CRASH_HINT : MULTI_CRASH_HINT;
    if (this.pause.paused(this.modeName)) return PAUSE_HINT;
    const gears = this.sim.car.drivetrain.manual ? 1 : 0;
    if (this.modeName !== 'multi' || !session) return HINTS[gears];
    const mode = session.viewMode;
    if (session.blindfold) return BLIND_HINTS[gears];
    if (session.guiding && session.state.room?.run?.race.taps !== false) return GUIDE_HINT;
    const part = session.duoPart;
    if (part === 'steers' || part === 'pedals') return DUO_HINTS[part];
    if (session.seatOnly) return SEAT_HINT;
    return mode === 'ride' ? RIDE_HINT : mode === 'spectate' ? WATCH_HINT : HINTS[gears];
  }

  /**
   * Render coordinates are world coordinates minus this (the physics floating origin, which road chunks
   * are placed by). Equal to the snapshot's origin while the simulation runs; while watching, the view
   * moves it on its own (see shiftViewOrigin).
   */
  private get originZ(): number {
    return this.sim.physics.originZ;
  }

  /** Render coordinates moved by `dz` (a floating-origin shift): the camera and the flying glass chips. */
  private shiftView(dz: number): void {
    this.rig.shiftZ(dz);
    this.sound.frame.z += dz;
    this.shards.shiftZ(dz);
    this.effects.puffs.shiftZ(dz);
    this.effects.sparks.shiftZ(dz);
  }

  /**
   * Riding or spectating: keep render coordinates small near the watched car by moving the floating
   * origin for the renderer only. Nothing is simulated while watching (no steps), so the parked car's
   * bodies and road colliders don't need to follow; the simulation's own origin is put back when the
   * player stops watching (settleViewOrigin) or replaced by a new run.
   */
  private shiftViewOrigin(worldZ: number): void {
    const physics = this.sim.physics;
    const origin = Math.trunc(worldZ / REBASE_DISTANCE) * REBASE_DISTANCE;
    const delta = origin - physics.originZ;
    if (delta === 0) return;
    if (this.simOriginZ === null) this.simOriginZ = physics.originZ;
    physics.originZ = origin;
    this.chunks.rebase();
    this.shiftView(-delta);
  }

  /** Back from watching (run over, lobby): the simulation's own origin again, matching its bodies. */
  private settleViewOrigin(): void {
    if (this.simOriginZ === null) return;
    const physics = this.sim.physics;
    const delta = this.simOriginZ - physics.originZ;
    physics.originZ = this.simOriginZ;
    this.simOriginZ = null;
    if (delta !== 0) {
      this.chunks.rebase();
      this.shiftView(-delta);
    }
  }

  /**
   * Riding or spectating: the camera follows the watched car's playback pose (or its ghost wreck), the
   * floating origin with it. Returns false (keeping the last view) while that car has nothing to show.
   */
  private focusOnWatched(session: MultiplayerSession, id: number, now: number): boolean {
    if (id < 0 || id >= MAX_PLAYERS) return false;
    const w = this.wreckPose;
    if (this.crash.wrecks.playerPose(id, session.timelineMs(), now, this.wreckModel, w)) {
      this.placeViewOrigin(w.pz);
      this.pos.set(w.px, w.py, w.pz - this.originZ);
      this.rot.set(w.qx, w.qy, w.qz, w.qw).normalize();
      this.vel.set(0, 0, 0);
      this.focusSpeed = 0;
      this.focusSteer = 0;
      this.focusWorldZ = w.pz;
      return true;
    }
    if (!session.remotes[id].visible) return false;
    const p = session.remotes[id].pose;
    this.placeViewOrigin(p.pz);
    this.pos.set(p.px, p.py, p.pz - this.originZ);
    this.rot.set(p.qx, p.qy, p.qz, p.qw).normalize();
    this.vel.set(p.vx, p.vy, p.vz);
    const q = this.rot;
    // Forward speed along the car's +Z axis.
    const fx = 2 * (q.x * q.z + q.w * q.y), fy = 2 * (q.y * q.z - q.w * q.x), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    this.focusSpeed = p.vx * fx + p.vy * fy + p.vz * fz;
    this.focusSteer = shownSteer(steerFromWire(p.steer), this.focusSpeed);
    this.focusWorldZ = p.pz;
    return true;
  }

  /** Viewers: the floating origin near the watched car (B's hostRagdolls follows it, then re-syncs bodies). */
  private placeViewOrigin(worldZ: number): void {
    if (Math.abs(worldZ - this.originZ) > REBASE_DISTANCE) this.shiftViewOrigin(worldZ);
  }

  /** In the room, between runs: nothing on the road but our car on the shoulder and the friends who came. */
  private inLobby(session: MultiplayerSession): boolean {
    // The scene is set back to the start one frame after a run is over, and not at all when the connection is lost in one.
    return this.sceneRunId < 0 && !session.driving && !session.viewing && !session.inEpilogue && !session.localCrashView;
  }

  /** How many others in the lobby came with a car. */
  private friendsParked(session: MultiplayerSession): number {
    const players = session.state.room?.players;
    let n = 0;
    if (players) for (const p of players) if (p.id !== session.you && p.connected && p.role === 'driver') n++;
    return n;
  }

  /** Our own car is on show: not for who rides along or watches, unless there is no other. */
  private ownOnShow(session: MultiplayerSession | null): boolean {
    const me = session ? findPlayer(session.state.room, session.you) : null;
    return !me || me.role === 'driver' || this.friendsParked(session!) === 0;
  }

  /**
   * Where the car of player `slot` stands while everybody is in the lobby: in a line behind ours, in the order of the list.
   * Who rides along sees that car in front instead of their own. False: no car (away, or riding along).
   */
  private parkedPose(session: MultiplayerSession, slot: number, pos: THREE.Vector3, rot: THREE.Quaternion): boolean {
    const players = session.state.room?.players;
    if (!players) return false;
    const own = this.ownOnShow(session), me = findPlayer(session.state.room, session.you);
    // (The seat stays theirs while the driver is away for a moment: another car stands in front then.)
    const host = !own && me?.role === 'passenger' && me.seat ? findPlayer(session.state.room, me.seat.car) : null;
    const ride = host?.connected && host.role === 'driver' ? host.id : -1;
    let place = own || ride >= 0 ? 0 : -1;
    for (const p of players) {
      if (p.id === session.you || !p.connected || p.role !== 'driver') continue;
      if (p.id === ride) {
        if (slot !== ride) continue;
        this.parkedAt(0, pos, rot);
        return true;
      }
      place++;
      if (p.id !== slot) continue;
      this.parkedAt(place, pos, rot);
      return true;
    }
    return false;
  }

  /** Place `n` of the row on the shoulder: ours is the first. */
  private parkedAt(n: number, pos: THREE.Vector3, rot: THREE.Quaternion): void {
    const road = this.sim.road, z = START_Z - n * PARKED_APART;
    road.levelAt(z, -(ROAD.outerEdge - ROAD.outerShoulder / 2), this.tPt);
    pos.set(this.tPt.x, this.tPt.y + BODY_ORIGIN_HEIGHT, this.tPt.z - this.originZ);
    rot.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan(road.lateralSlope(z)));
    rot.multiply(this.qa.setFromAxisAngle(ACROSS, -Math.atan(road.elevationSlope(z)))); // as steep as the road
  }

  /**
   * Other players' cars from the session's remote poses (world z -> render z), or their ghost wrecks once
   * they crashed on our timeline (our own too, once we watch instead of driving it). No physics bodies.
   */
  private updateRemoteCars(dt: number, hiddenSlot: number, viewing: boolean, timelineMs: number, now: number): void {
    const session = this.session;
    const originZ = this.originZ;
    const wrecks = this.crash.wrecks;
    const me = session ? session.you : -1;
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      let view = this.remoteViews[slot];
      const r = session ? (this.finish.past && this.slowAt === this.slowAt ? this.slow.friends : session.remotes)[slot] : null;
      const wreck = session !== null && (slot !== me || viewing) && wrecks.playerPose(slot, timelineMs, now, this.wreckModel, this.wreckPose);
      const drawn = this.drawnPoses[slot];
      this.wreckDrawn[slot] = wreck && slot !== hiddenSlot;
      if (wreck) {
        // A ghost wreck (E's faded instanced cars) with a shattered windshield, unless the camera sits in it.
        if (view) view.setVisible(false);
        if (slot === hiddenSlot) continue;
        const w = this.wreckPose;
        this.rPos.set(w.px, w.py, w.pz - originZ);
        this.rRot.set(w.qx, w.qy, w.qz, w.qw).normalize();
        const wreckCar = shownAs(session!.carOf(slot));
        this.ghosts.addPlayer(this.rPos, this.rRot, slotColor(slot), wreckCar, (this.policeMask >> slot & 1) === 1 ? slot : -1);
        this.decals.add(this.rPos, this.rRot, SHATTERED, wreckCar, wrecks.secondsSince(slot, timelineMs), this.wreckHit[slot]);
        drawn.px = w.px; drawn.py = w.py; drawn.pz = w.pz;
        drawn.qx = this.rRot.x; drawn.qy = this.rRot.y; drawn.qz = this.rRot.z; drawn.qw = this.rRot.w;
        this.drawnValid[slot] = true;
        this.drawnAt[slot] = now;
        continue;
      }
      const parked = this.rig.showing && session !== null && slot !== me && this.parkedPose(session, slot, this.rPos, this.rRot);
      if (!parked && (!r || !r.visible || this.rig.showing)) {
        if (view) view.setVisible(false);
        continue;
      }
      if (!view) {
        view = new PlayerCarView(this.carMaterial, this.tier.shadowMapSize > 0, slotColor(slot), this.fadedMaterial);
        this.remoteViews[slot] = view;
        mirrored(view.root);
        view.setDetail(this.heroLevel);
        this.ctx.scene.add(view.root);
      }
      view.setCar(session!.carOf(slot));
      if (parked) {
        view.setDistance(this.rPos.distanceTo(this.rig.camera.position));
        view.updateRemote(this.rPos, this.rRot, 0, 0, this.burstVel.set(0, 0, 0), dt, 0);
        view.setFaded(false);
        this.decals.add(view.bodyPos, view.bodyRot, INTACT, view.carId);
        this.remoteBrake[slot] = this.remoteSpeed[slot] = 0;
        view.setVisible(true);
        continue;
      }
      if (slot === hiddenSlot) { // we sit in it: only its shadow is drawn
        const p = r!.pose;
        view.updateRemote(this.rPos.set(p.px, p.py, p.pz - originZ), this.rRot.set(p.qx, p.qy, p.qz, p.qw).normalize(), p.steer, 0, this.burstVel.set(p.vx, p.vy, p.vz), dt);
        view.setVisible(false, true);
        continue;
      }
      {
        const p = r!.pose;
        this.rPos.set(p.px, p.py, p.pz - originZ);
        view.setDistance(this.rPos.distanceTo(this.rig.camera.position) * this.rig.lens);
        this.rRot.set(p.qx, p.qy, p.qz, p.qw).normalize();
        // Forward speed along the car's +Z axis, for the wheels.
        const q = this.rRot;
        const fx = 2 * (q.x * q.z + q.w * q.y), fy = 2 * (q.y * q.z - q.w * q.x), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
        const speed = p.vx * fx + p.vy * fy + p.vz * fz;
        const lx = 1 - 2 * (q.y * q.y + q.z * q.z), ly = 2 * (q.x * q.y + q.w * q.z), lz = 2 * (q.x * q.z - q.w * q.y);
        view.updateRemote(this.rPos, this.rRot, p.steer, speed, this.burstVel.set(p.vx, p.vy, p.vz), dt, p.vx * lx + p.vy * ly + p.vz * lz, (p.flags & CAR_FLAG.HANDBRAKE) !== 0);
        this.effects.wheels(slot, this.rPos, this.rRot, this.burstVel.set(p.vx, p.vy, p.vz), view.wheelStates, view.carId);
        const rubs = this.effects.scrape(this.rPos, this.rRot, this.burstVel, view.carId);
        if (!r!.faded) { const size = SHAPES[view.carId]; this.slip.car(p.pz, this.sim.road.offsetAt(p.px, p.pz), p.vz, size.length, size.width, size.height); }
        if (slot === this.watchedNow && !this.rig.standing) this.rubs = rubs;
        else {
          const engine = this.farEngines[slot], far = this.rPos.distanceTo(this.rig.camera.position);
          engine.step(view.carId, speed, dt, session!.tuneNow(slot));
          const heard = far < FRIEND_HEARD ? this.sound.frame.take('friends', slot, far) : null;
          if (heard) {
            heard.x = this.rPos.x; heard.y = this.rPos.y; heard.z = this.rPos.z; heard.vx = p.vx; heard.vz = p.vz;
            heard.car = view.carId; heard.rpm = engine.rpm; heard.gas = engine.gas;
            for (const w of view.wheelStates) heard.slide = Math.max(heard.slide, w.slide);
          }
        }
        if (dt > 0) {
          const slowing = (this.remoteSpeed[slot] - speed) / dt; // backwards counts as well: reversing brakes going forward
          const target = Math.abs(speed) > 0.3 ? Math.min(1, Math.max(0, slowing / BRAKE_LIGHTS_AT)) : 1;
          this.remoteBrake[slot] += (target - this.remoteBrake[slot]) * Math.min(1, dt * 12);
          this.remoteSpeed[slot] = speed;
        }
        view.setFaded(r!.faded);
        this.decals.add(view.bodyPos, view.bodyRot, INTACT, view.carId);
        drawn.px = p.px; drawn.py = p.py; drawn.pz = p.pz;
      }
      const q = this.rRot;
      drawn.qx = q.x; drawn.qy = q.y; drawn.qz = q.z; drawn.qw = q.w;
      this.drawnValid[slot] = true;
      this.drawnAt[slot] = now;
      view.setVisible(true);
    }
  }

  /** Where player car `slot` was last drawn, if within DRAWN_POSE_MS (world coordinates); false otherwise. */
  private lastDrawnPose(slot: number, out: WorldPose): boolean {
    if (slot < 0 || slot >= MAX_PLAYERS || !this.drawnValid[slot] || this.frameNow - this.drawnAt[slot] > DRAWN_POSE_MS) return false;
    const d = this.drawnPoses[slot];
    out.px = d.px; out.py = d.py; out.pz = d.pz; out.qx = d.qx; out.qy = d.qy; out.qz = d.qz; out.qw = d.qw;
    return true;
  }

  /**
   * The run on screen changed (a new run, or the end of the last one once its epilogue is over): for every
   * role, the simulation restarts on our spawn slot (no ragdolls, hits, claims or wreck of the last run
   * left; see runScene.ts), unless the session has just started this run on it for our car.
   */
  private trackSceneRun(session: MultiplayerSession): void {
    const prev = this.sceneRunId;
    const id = session.timelineRunId;
    if (id === prev) return;
    this.sceneRunId = id;
    if (id >= 0) this.passes.reset(); // not at the end of one: the results still show them
    if (sceneNeedsRestart(prev, id, session.appliedRunId)) {
      this.startRun(id >= 0 ? session.timelineSeed : this.sim.trafficSeed, Math.max(0, session.you), session.timelineSky, session.carOf(Math.max(0, session.you)), id >= 0 ? session.timelineRace : CRUISE, 'own', session.timelineTraffic);
    } else {
      this.resetCrashScene();
    }
  }

  /** The director's view of this frame (one reused object). */
  private updateCrashContext(session: MultiplayerSession | null): void {
    const c = this.dctx;
    c.solo = session === null;
    c.net = session;
    c.events = session ? session : null;
    c.you = session ? Math.max(0, session.you) : 0;
    c.runSeed = session ? (session.timelineRunId >= 0 ? session.timelineSeed : this.sim.trafficSeed) : this.sim.trafficSeed;
    c.runActive = session !== null && session.state.room?.phase === 'running';
    c.comesBack = session !== null ? session.comesBack : this.modeName === 'solo' && this.wantedEndless;
    // Our car's occupied seats and who sits there: us driving, then the passengers riding with us, in seat order.
    const seats = this.ownSeats;
    const occupants = this.ownOccupants;
    seats.length = occupants.length = 1;
    seats[0] = 0;
    occupants[0] = c.you;
    const room = session ? session.state.room : null;
    if (room && room.phase === 'running') {
      for (let n = 1; n <= PASSENGER_SEATS; n++) {
        const players = room.players;
        for (let i = 0; i < players.length; i++) {
          const p = players[i];
          if (p.status === 'riding' && p.seat && p.seat.car === c.you && p.seat.seat === n) {
            seats.push(n);
            occupants.push(p.id);
          }
        }
      }
    }
  }

  /** Our own ragdoll as the snapshot lists it, or null while it isn't (yet, or any more). */
  private ownRagdoll(): RagdollState | null {
    const id = this.crash.flow.ragdollId;
    if (id < 0) return null;
    const sim = this.crashSim;
    const n = sim.ragdollCount();
    for (let i = 0; i < n; i++) {
      const r = sim.ragdoll(i);
      if (r.id === id) return r.parts.length > 0 ? r : null;
    }
    return null;
  }

  /** How our car moved just before it crashed: the crash camera starts at that speed. */
  private crashVelocity(viewing: boolean): THREE.Vector3 {
    const c = viewing ? null : this.sim.snapshot.crash;
    return c ? this.burstVel.set(c.vx, c.vy, c.vz) : this.burstVel.copy(this.vel);
  }

  /** The crash camera began behind the steering wheel and has not left the car yet: the inside is drawn until it is through the windscreen. */
  private stillInCar(): boolean {
    if (!this.ragdollCamOn || !this.rig.fromInside || this.rig.crash.seconds > 0.75) return false;
    const p = this.rPos.copy(this.rig.camera.position).sub(this.seenPos).applyQuaternion(this.rRot.copy(this.seenRot).invert());
    return p.z < 0.95 && Math.abs(p.x) < 0.8 && p.y > -0.4 && p.y < 0.72;
  }

  /** Streaks of speed: away from the point the car drives at, as long as the car is fast; none looking back or after a crash. */
  private aimRush(dt: number): void {
    const rush = this.picture.rush, cam = this.rig.camera, way = this.rig.velocity, v = way.length();
    let length = 0;
    if (this.speedBlur && !this.rig.steady && !this.ragdollCamOn && !this.lookingBack && v > 5 && dt > 0) {
      cam.updateMatrixWorld();
      const p = this.rushPoint.copy(way).multiplyScalar(200 / v).add(cam.position).project(cam);
      if (p.z < 1 && Math.abs(p.x) < 1.6 && Math.abs(p.y) < 1.6) { rush.x = p.x * 0.5 + 0.5; rush.y = p.y * 0.5 + 0.5; length = speedBlur(v + (this.sim.boost.on ? BOOST_RUSH : 0)); }
    }
    rush.z += (length - rush.z) * (1 - Math.exp(-6 * dt));
    if (rush.z < 0.0005 || dt === 0 || this.rig.standing) rush.z = length;
  }

  /** What blurs the background of the menu and of a crash: a file of its own, asked for once there is a picture it can work on. Its shaders are made beside the page. */
  private bringField(): void {
    if (this.fieldAsked || !this.picture.hdr) return;
    this.fieldAsked = true;
    void bring(() => import('../render/depthOfField'), ASK_AGAIN_MS).then(async (m) => { const field = new m.DepthOfField(this.renderer); await field.ready(); this.picture.takeField(field); }).catch(() => {}); // (without it all is sharp, as on Low)
  }

  /** Whether the camera has something in focus: the car on show, or whoever was thrown out of theirs. Not in a drive, for whoever watches either, and not in the first moment of a crash, still behind the wheel. */
  private aimFocus(session: MultiplayerSession | null, cockpitView: boolean, dt: number): void {
    const s = this.subject, rig = this.rig, shape = SHAPES[shownAs(this.carView.carId)];
    s.kind = !this.picture.hdr || cockpitView ? null : this.ragdollCamOn ? 'body' : rig.showing ? 'car' : null;
    s.left = cockpitView ? 0 : rig.toCome;
    // (Friends' cars stand in a line behind the first: all of them are on show.)
    s.row = s.kind === 'car' && session ? Math.max(0, this.friendsParked(session) - (this.ownOnShow(session) ? 0 : 1)) * PARKED_APART : 0;
    if (s.kind === 'body') rig.crash.sight(s.at); else { s.at.copy(this.pos); s.at.y += shape.height / 2 - ORIGIN; }
    s.turn.copy(this.rot);
    s.half.set(shape.width / 2, shape.height / 2, shape.length / 2);
    this.focus.update(rig.camera, s, dt, this.picture.focus);
  }

  /** How wet the road is there: dry in a tunnel. */
  private wetAt(z: number): number { return this.conditions.wet > 0 ? this.conditions.wet * (1 - coverAt(this.sim.road.seed, z)) : 0; }

  /** Shafts of sunlight: where the sun stands in the picture. More of them where mist lies. */
  private aimSun(l: Readonly<Light>): void {
    const cam = this.rig.camera, sun = this.picture.sun, p = this.rushPoint;
    sun.z = 0;
    if (l.disc < 0.02 || WORLD.kdFine.value === 0) return; // (a level lowered in the middle of a drive keeps its glow, not the shafts)
    cam.updateMatrixWorld();
    if (cam.getWorldDirection(p).dot(this.sunward.set(l.dirX, l.dirY, l.dirZ)) < 0.2) return;
    this.picture.sunUp = Math.min(1, Math.max(0, 0.5 + 0.5 * l.elevation));
    p.copy(cam.position).addScaledVector(this.sunward, 500).project(cam);
    sun.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, 0);
    sun.z = sunShown(sun.x, sun.y) * l.disc * (0.5 + 250 * l.mist) * (1 - this.cover) * (1 - (this.mist?.amount ?? 0)); // (in a tunnel the mountain is before it)
  }

  /** Whether a traffic car (road level under its middle) stands between the camera behind our car and that car: 1, or 2 when the camera is inside it. */
  private inTheWay(pos: THREE.Vector3, rot: THREE.Quaternion, model: number): 0 | 1 | 2 {
    if (this.rig.seated || this.ragdollCamOn || this.rig.standing) return 0; // (from beside the road a truck may go through the picture)
    const { length, width, height } = MODELS[model], cam = this.rig.camera.position;
    this.rRot.copy(rot).invert();
    for (let t = 0; t < 0.7; t += 0.3) {
      const p = this.boxOffset.lerpVectors(cam, this.pos, t).sub(pos).applyQuaternion(this.rRot);
      if (Math.abs(p.x) < width / 2 + 0.25 && Math.abs(p.z) < length / 2 + 0.4 && p.y < height + 0.3) return t === 0 ? 2 : 1;
    }
    return 0;
  }

  /** What the crash camera has to know of the world: walls, cars and the ground (crashCamera.ts). */
  private surroundings(): CrashSurroundings {
    const { sim } = this, ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), solid = groups(GROUP.RAGDOLL, GROUP.WORLD | GROUP.TRAFFIC), all = groups(GROUP.RAGDOLL, GROUP.WORLD | GROUP.TRAFFIC | GROUP.CAR);
    return {
      clear: (a, b, cars) => {
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l = Math.hypot(dx, dy, dz);
        if (!(l > 0.01)) return 1;
        ray.origin.x = a.x; ray.origin.y = a.y; ray.origin.z = a.z; ray.dir.x = dx / l; ray.dir.y = dy / l; ray.dir.z = dz / l;
        const hit = sim.physics.world.castRay(ray, l, false, undefined, cars ? all : solid);
        return hit ? hit.timeOfImpact / l : 1;
      },
      floor: (x, z) => { const at = z + this.originZ, off = sim.road.offsetAt(x, at); return Math.abs(off) > ROAD.outerEdge ? terrainHeight(sim.road, at, off) : sim.road.elevation(at); },
      keep: (p) => this.backInTunnel(p),
    };
  }

  /** What the camera beside the road has to know of the world (filmCamera.ts). */
  private roadside(around: CrashSurroundings): Roadside {
    return {
      road: this.sim.road, clear: around.clear, originZ: () => this.originZ,
      gate: () => { const km = this.session && this.session.timelineRunId >= 0 ? this.session.timelineRace.km : 0; return km > 0 ? gateZ(km) : Number.NaN; },
    };
  }

  /** Back from the ragdoll camera to the player's camera mode. */
  private leaveRagdollCamera(): void {
    if (!this.ragdollCamOn) return;
    this.ragdollCamOn = false;
    this.rig.endRagdoll();
  }

  /**
   * Our own car's windshield (the decal on our car, and the cockpit while we sit in it; see the frame's
   * cockpit's setWindshield). Damage only grows within a run. `seed`: where it is hit.
   */
  private setWindshield(state: WindshieldState, seed = 0): void {
    if (state === this.windshield || (state !== INTACT && state < this.windshield)) return;
    // What cracked before breaks round the same place.
    if (this.windshield === INTACT) this.windshieldHit = hitShift(seed);
    this.windshield = state;
    this.windshieldAge = 0;
    this.carView.setDent(state === INTACT ? 0 : state === CRACKED ? 0.3 : 1);
    if (state === SHATTERED && this.session && this.session.you >= 0) this.wreckHit[this.session.you] = this.windshieldHit;
  }

  /**
   * The cockpit's steering arms belong to whoever drives: hidden once we were thrown out of our car.
   * Cockpit keeps them private (E's file); reached through a narrow cast until it has a setter.
   */
  private setArmsHidden(hidden: boolean): void {
    if (hidden === this.armsHidden) return;
    this.armsHidden = hidden;
    const c = this.cockpit as unknown as { armL?: THREE.Object3D; armR?: THREE.Object3D };
    if (c.armL) c.armL.visible = !hidden;
    if (c.armR) c.armR.visible = !hidden;
  }

  /** How hard our car rubs along a friend's right now, 0..1, with sparks between the two (bumping only). */
  private rubFriends(): number {
    const bumps = this.sim.bumps;
    if (!bumps) return 0;
    const nowMs = this.sim.snapshot.runTime * 1000;
    let rubs = 0;
    for (let i = 0; i < bumps.friends.length; i++) {
      const f = bumps.friends[i], c = f.curr;
      if (f.solid && nowMs - f.lastMs < RUB_MS) rubs = Math.max(rubs, this.effects.rub(this.pos, c.x, c.y, c.z, this.vel, Math.hypot(this.vel.x - f.v.x, this.vel.z - f.v.z)));
    }
    return rubs;
  }

  /** Our car took a hard hit: shake, cracked windshield, a thud. */
  private onHardHit(dv: number): void {
    this.passes.hit();
    this.rig.shake(dv);
    this.setWindshield(CRACKED, hashInts(Math.round(this.sim.snapshot.runTime * 1000), 3, 71));
    this.sound.hit(dv);
    this.input.jolt(Math.min(1, dv / 9), 220);
  }

  /** Our car crashed: a big shake, the windshield shatters into chips, the bang. */
  private onOwnCrash(crash: SimCrash, seed: number): void {
    this.carDirty = true;
    this.rig.shake(CRASH_SHAKE_DV);
    this.setWindshield(SHATTERED, seed);
    // Inside the step loop: burst after the frame's takeShift, or a rebase on this step would move it twice.
    copyCrashReport(crash, this.pendingBurst);
    this.pendingBurstSeed = seed;
    this.burstPending = true;
    this.sound.crash(0);
    this.input.jolt(1, 600);
  }

  /** A windshield bursts into chips at a crash (world-coordinate state, pre-impact velocity). */
  private burstGlass(state: CrashReport, seed: number, car: CarId, hit: number): void {
    this.burstPos.set(state.px, state.py, state.pz - this.originZ);
    this.burstRot.set(state.qx, state.qy, state.qz, state.qw).normalize();
    this.burstVel.set(state.vx, state.vy, state.vz);
    this.shards.burst(this.burstPos, this.burstRot, this.burstVel, seed, undefined, car, hit);
    // Metal on metal, at the end that was hit.
    this.rPos.set(state.dx, 0, state.dz).applyQuaternion(this.rRot.copy(this.burstRot).invert()); // the way to it, in the car's axes
    const reach = Math.min(SHAPES[car].width / 2 / Math.max(0.01, Math.abs(this.rPos.x)), SHAPES[car].length / 2 / Math.max(0.01, Math.abs(this.rPos.z)));
    this.rPos.set(state.dx * reach, 0, state.dz * reach).add(this.burstPos);
    this.effects.sparks.burst(this.rPos, this.rTrail.set(state.vx, 0, state.vz).multiplyScalar(0.45), 46, 15, this.sim.road.elevation(state.pz));
  }

  /** Another car crashed on our timeline: its glass bursts, and the bang, quieter with distance. */
  private onRemoteCrash(car: number, state: CrashReport, seed: number): void {
    const session = this.session;
    this.wreckHit[car] = hitShift(seed);
    this.burstGlass(state, seed, shownAs(session ? session.carOf(car) : DEFAULT_CAR), this.wreckHit[car]);
    let distance = Number.POSITIVE_INFINITY, side = 0;
    if (session && session.viewing && car === session.watchedCar && !this.rig.standing) distance = 0; // our camera is on that car
    else {
      const cam = this.rig.camera.position;
      distance = Math.hypot(state.px - cam.x, state.py - cam.y, state.pz - this.originZ - cam.z);
      side = this.sound.sideOf(state.px, state.pz - this.originZ);
    }
    this.sound.crash(distance, side);
  }

  /**
   * Glass, people and hazard lights of every player car in the world pass, and the people sharing the
   * camera's car in the cockpit pass. Our own person is left out where the camera is their eyes.
   */
  private drawCabins(session: MultiplayerSession | null, viewing: boolean, cockpitView: boolean, watched: number, lit: boolean, now: number): void {
    const cab = this.cabins, eye = this.rig.camera.position;
    const room = session ? session.state.room : null;
    const me = session && session.you >= 0 ? session.you : 0;
    cab.begin(now, this.light);
    // Everyone in a crashed car was ejected: wrecks are empty.
    const ownEjected = this.crash.flow.source === 'drive' || this.crash.flow.source === 'solo';
    const own = session !== null && session.driving && session.carHazards(me);
    this.carView.setBlinks(own);
    if (!viewing && !cockpitView && this.carView.seen) {
      // Our own car (solo, menu, lobby, driving).
      cab.setCar(this.carView.bodyPos, this.carView.bodyRot, this.carView.carId);
      cab.addGlass();
      if (!ownEjected) this.addPeople(room, me, me, -1, false);
      if (lit && own) cab.addHazards(this.carView, this.glows, eye);
    }
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      const v = this.remoteViews[slot];
      if (!v || !v.seen) continue;
      const blinks = session !== null && session.carHazards(slot);
      v.setBlinks(blinks);
      cab.setCar(v.bodyPos, v.bodyRot, v.carId);
      if (!v.isFaded) cab.addGlass();
      if (!this.crash.wrecks.hasPlayer(slot)) this.addPeople(room, slot, me, -1, false);
      if (lit && blinks) cab.addHazards(v, this.glows, eye);
    }
    cab.end();

    const occ = this.cockpit.occupants;
    occ.begin();
    if (cockpitView) {
      // The car the camera is in: our own, or the watched one; the eye's own seat stays empty.
      const car = viewing ? watched : me;
      const empty = viewing ? this.crash.wrecks.hasPlayer(car) : ownEjected;
      if (car >= 0 && !empty) this.addPeople(room, car, me, viewing ? session!.watchedSeat : 0, true);
    }
    occ.end();
  }

  /** The number plates of every car that is drawn, with the names of the room; alone on the road that of the last room, if there was one. */
  private drawPlates(session: MultiplayerSession | null, timelineMs: number): void {
    const p = this.plates, room = session?.state.room ?? null;
    if (!p) return;
    p.names(room, this.ownName, this.wreckDrawn);
    p.begin();
    // (Our own car is always drawn in full, so it does not know how far off it is. In the menu it stands alone: the whole plate, with its sign.)
    if (this.carView.seen) p.car(session && session.you >= 0 ? session.you : 0, this.carView, this.ownBrake, this.windshieldAge, this.modeName === 'menu' ? 0 : this.carView.bodyPos.distanceTo(this.rig.camera.position) * this.rig.lens);
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      const v = this.remoteViews[slot];
      if (this.wreckDrawn[slot]) {
        const d = this.drawnPoses[slot], id = shownAs(session!.carOf(slot));
        p.wreck(slot, id, this.rPos.set(d.px, d.py, d.pz - this.originZ), this.rRot.set(d.qx, d.qy, d.qz, d.qw), readyLevel(id, this.heroLevel), (this.policeMask >> slot & 1) === 1, this.crash.wrecks.secondsSince(slot, timelineMs), this.rPos.distanceTo(this.rig.camera.position) * this.rig.lens);
      } else if (v?.seen) p.car(slot, v, this.remoteBrake[slot], 0);
    }
    p.end();
  }

  /**
   * Everyone in driver `car`'s car: the driver in seat 0, passengers in their seats (in the lobby, the
   * seats they picked). `eyeSeat` (cockpit pass) is skipped; there the driver's arms are the cockpit's.
   */
  private addPeople(room: RoomSnapshot | null, car: number, me: number, eyeSeat: number, cockpitPass: boolean): void {
    this.addPerson(car, 0, me, eyeSeat, cockpitPass);
    if (!room) return;
    const players = room.players;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const seat = p.seat;
      if (p.role !== 'passenger' || !seat || seat.car !== car) continue;
      if (room.phase === 'running' && p.status !== 'riding') continue;
      this.addPerson(p.id, seat.seat, me, eyeSeat, cockpitPass);
    }
  }

  private addPerson(id: number, seat: number, me: number, eyeSeat: number, cockpitPass: boolean): void {
    if (seat === eyeSeat || id < 0 || id >= MAX_PLAYERS) return;
    const session = this.session;
    const head = id === me ? this.ownHead : session ? session.heads[id] : STRAIGHT_AHEAD;
    const look = this.lookOf(id);
    if (cockpitPass) this.cockpit.occupants.add(IDENTITY, seat, id, head.yaw, head.pitch, seat !== 0, slotColor(id), this.cockpit.carId, look, this.heroLevel);
    else this.cabins.addOccupant(seat, id, head.yaw, head.pitch, slotColor(id), look, personLevel(this.heroLevel, this.cabins.distance(this.rig.camera.position)));
  }

  /** A car honked: full volume inside the car the camera is in, quieter with distance otherwise. */
  private playHorn(car: number): void {
    const session = this.session;
    if (!session) return;
    const inCar = session.viewing ? car === session.watchedCar && !this.rig.standing : car === session.you;
    let distance = Number.POSITIVE_INFINITY, side = 0;
    if (inCar) distance = 0;
    else {
      const v = car >= 0 && car < MAX_PLAYERS ? this.remoteViews[car] : null;
      if (v && v.seen) { distance = v.root.position.distanceTo(this.rig.camera.position); side = this.sound.sideOf(v.root.position.x, v.root.position.z); }
    }
    this.sound.horn(distance, side, (this.policeMask >> car & 1) === 1);
  }

  /** "Riding with Ann · Rear left seat" / "Watching Ben": rebuilt only when it changes. */
  private updateViewerLine(session: MultiplayerSession): void {
    const mode = session.viewMode;
    const car = session.watchedCar;
    const hold = session.holdingTarget;
    const room = session.state.room;
    if (mode === this.viewerMode && car === this.viewerCar && hold === this.viewerHold && room === this.viewerRoom) return;
    this.viewerMode = mode;
    this.viewerCar = car;
    this.viewerHold = hold;
    this.viewerRoom = room;
    const name = findPlayer(room, car)?.nickname ?? '';
    let text = '';
    if (mode === 'ride') text = `Riding with ${name} · ${SEAT_NAMES[session.watchedSeat] ?? ''} seat`;
    else if (mode === 'spectate') {
      const watching = car < 0 ? 'waiting for a driver' : hold ? `watching ${name} (out of the run)` : `watching ${name}`;
      const status = findPlayer(room, session.you)?.status;
      const prefix = status === 'out' ? 'Out until the next run · ' : status === 'waiting' ? 'You drive in the next run · ' : '';
      text = prefix ? prefix + watching : watching.charAt(0).toUpperCase() + watching.slice(1);
    }
    this.runHud.setViewer(text);
  }

  /** Values for browser checks and the overlay. */
  stats(): { drawCalls: number; triangles: number; fps: number; intervalP90: number; cpuP90: number; physicsMedian: number; physicsP99: number } {
    return { drawCalls: this.frameCalls, triangles: this.frameTris, ...this.perfStats };
  }

  /** The HUD hint is DOM text: write it only when it changes. */
  private setHint(text: string): void {
    if (text === this.hintText) return;
    this.hintText = text;
    this.hud.hint(text, !KEY_HINTS.has(text));
  }

  private cycleTierOverride(): void {
    const order: (TierName | 'auto')[] = ['auto', 'low', 'mid', 'high'];
    const current: TierName | 'auto' = this.tierSource === 'auto' ? 'auto' : this.tier.name;
    this.onTierOverride(order[(order.indexOf(current) + 1) % order.length]);
  }

  private trackPerformance(now: number, intervalMs: number, cpuMs: number): void {
    this.intervals.push(intervalMs);
    this.cpuTimes.push(cpuMs);
    if (!this.perfWindowStart) this.perfWindowStart = now;
    if (now - this.perfWindowStart >= 1000) {
      const s = this.perfStats;
      s.fps = (this.intervals.length * 1000) / (now - this.perfWindowStart);
      s.intervalP90 = percentile(this.intervals, 0.9);
      s.cpuP90 = percentile(this.cpuTimes, 0.9);
      s.physicsMedian = percentile(this.physicsTimes, 0.5);
      s.physicsP99 = percentile(this.physicsTimes, 0.99);
      this.intervals.length = this.cpuTimes.length = this.physicsTimes.length = 0;
      this.perfWindowStart = now;
    }
    if (!this.perf.visible) return;
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    this.perf.update(now, {
      ...this.perfStats,
      gpuMs: this.gpuTimer.lastMs,
      drawCalls: this.frameCalls,
      triangles: this.frameTris,
      lights: this.ctx.scene.children.filter((o) => (o as THREE.Light).isLight && o.visible).length,
      glows: this.glows.count,
      textures: this.renderer.info.memory.textures,
      geometries: this.renderer.info.memory.geometries,
      heapMb: mem ? mem.usedJSHeapSize / 1048576 : -1,
      renderScale: this.governor.scale,
      pixelRatio: this.renderer.getPixelRatio(),
      tier: this.tier.name,
      tierSource: this.tierSource,
      traffic: this.trafficView.drawn(),
      bodies: this.sim.traffic.activeCount(),
      gpuName: this.gpuName,
    });
  }

  /** Close passes of the first `n` traffic cars (drawTraffic's list) at run time `t`, and passing your own best distance. */
  private countPasses(t: number, n: number): void {
    const { passes, sim } = this, own = playerCar(sim.car.id), here = this.pos.z + this.originZ;
    const z = sim.road.alongAt(this.pos.x, here), across = sim.road.offsetAt(this.pos.x, here); // (as the timetable counts)
    this.shove = 0;
    passes.begin(t, z, across, own.length / 2, own.width / 2, this.focusSpeed);
    for (let i = 0; i < n; i++) {
      const car = this.trafficCars[i];
      if (sim.snapshot.removedIds.has(car.id) || this.crash.wrecks.isClaimed(car.id)) continue;
      const model = MODELS[car.model];
      this.slip.car(car.z, car.offset, car.velocity, model.length, model.width, model.height);
      if (model.height > 3) this.shove += truckAir(car.z - z, car.offset - across, (model.length + own.length) / 2, (model.width + own.width) / 2, this.focusSpeed - car.velocity, this.focusSpeed);
      const mood = this.nerves.meets(t, car.id, z - car.z - (model.length + own.length) / 2, Math.abs(car.offset - across) - (model.width + own.width) / 2, car.velocity - this.focusSpeed);
      if (mood > 0) car.brake = 1; // (drawn right after this)
      if (mood === 2) this.sound.play('horn', 'effects', 0.35, 0, 0, 0.84 + 0.05 * (car.slot & 7)); // (none like a friend's)
      if (passes.car(car.id, car.z, car.offset, car.velocity, model.length, model.width)) {
        this.hud.pass(passes.last, passes.times, passes.points);
        if (this.session?.driving) this.session.closestPass(passes.closest);
        this.sound.play('points', 'ui', 1, 0, 0, 1 + 0.05 * Math.min(8, passes.times - 1)); // a row climbs
        this.rig.nudge(car.offset - across);
        if (this.runs(this.session) && this.sim.boost.pass(passes.times)) { this.hud.tell('Boost ready', `Press ${this.extraKey}`); this.sound.play('ready', 'ui'); }
      }
    }
    if (this.modeName !== 'solo' || this.pause.waiting || this.soloCounted) return;
    const best = this.best.value.distance;
    this.soloReached = Math.max(this.soloReached, here - START_Z);
    if (this.bestTold || best < TELL_BEST_FROM || this.soloReached <= best) return;
    this.bestTold = true;
    this.sound.play('ready', 'ui');
    this.hud.tell('New record', `Further than your ${formatDistance(best, this.units)}`);
  }

  /**
   * Draw scheduled traffic at time `t` (seconds): the interpolated render time for a driver (so it lines
   * up with the interpolated car), the playback time for riders and spectators. `local`: draw this
   * simulation's wrecks from their interpolated physics poses and the own car's blob shadow (while we
   * watch, its traffic bodies are gone: our own claims are drawn as ghosts instead). `removed`: hide the
   * cars this simulation took out of the schedule this run (our hits, others' claims; also while we watch
   * a run we drove in). Everything comes from the simulation snapshot or the shared schedule. A car we lean on stands where we have
   * pushed its body to: drawn in its place in the schedule, we stood in it.
   */
  private drawTraffic(seed: number, t: number, alpha: number, local: boolean, removed: boolean, timelineMs: number): void {
    const snap = this.sim.snapshot;
    const road = this.sim.road;
    const view = this.trafficView;
    const originZ = this.originZ;
    view.begin(road, originZ);
    const camWorldZ = this.rig.camera.position.z + originZ;
    const behind = this.mirror.live && this.rig.seated ? BEHIND_WITH_MIRROR : BEHIND_WITHOUT_MIRROR;
    const zMin = camWorldZ - (this.lookingBack ? this.tier.drawDistance : behind);
    const zMax = camWorldZ + (this.lookingBack ? behind : this.tier.drawDistance);
    const n = Number.isFinite(t) ? carsInRange(seed, Math.max(0, t), zMin, zMax, this.trafficCars) : 0;
    const cam = this.rig.camera.position;
    const wrecks = this.crash.wrecks;
    let drawn = 0;
    const slowed = this.finish.past && this.slowAt === this.slowAt, driven = local && !slowed ? snap.drivenCount : 0;
    if (local && this.controllingCar && !snap.ghost && !this.benchmark) this.countPasses(t, n);
    for (let i = 0; i < n && drawn < this.tier.maxTraffic; i++) {
      const car = this.trafficCars[i];
      if (removed && snap.removedIds.has(car.id)) continue;
      if (this.rig.showing && Math.abs(car.offset - this.showLane) < SHOW_CLEAR) continue; // the camera stands in this lane
      if (wrecks.isClaimed(car.id)) continue; // a claimed car: drawn as a wreck below
      road.pointAt(car.z, car.offset, this.tPt);
      this.tPos.set(this.tPt.x, this.tPt.y, this.tPt.z - originZ);
      carHeading(road, car, this.tTan, this.tRot);
      for (let k = 0; k < driven; k++) {
        const { id, prev, curr } = snap.driven[k];
        if (id === car.id) { this.tPos.x = prev.x + (curr.x - prev.x) * alpha; this.tPos.z = prev.z + (curr.z - prev.z) * alpha; }
      }
      const far = this.tPos.distanceTo(cam);
      // One that comes between the camera and our car is seen through; one round the camera is not drawn.
      const way = far > 14 ? 0 : this.inTheWay(this.tPos, this.tRot, car.model), near = far * this.rig.lens;
      if (way === 0 || (way === 1 && !this.ghosts.addTraffic(car.model, car.id, car.colorIndex, this.rPos.copy(this.tPos).addScaledVector(THREE.Object3D.DEFAULT_UP, trafficRestHeight(car.model)), this.tRot, false))) view.add(car.model, car.id, car.colorIndex, this.tPos, this.tRot, near, false, true);
      else if (way === 1) view.shadows.add(this.looks[lookOf(car.model, car.id)].stand, this.tPos, this.tRot, true);
      const shape = this.looks[lookOf(car.model, car.id)];
      this.roadLights.wet = this.wetAt(car.z);
      this.roadLights.car(shape, this.tPos, this.tRot, far, car.brake);
      // On and off a little faster than twice in three seconds, each car in its own time.
      if (car.blink !== 0 && (t * 1.45 + (car.slot & 7) * 0.125) % 1 < 0.55) this.roadLights.indicator(shape, this.tPos, this.tRot, far, car.blink);
      this.effects.spray(shape, this.tPos, this.tRot, Math.abs(car.velocity), far);
      const heard = far < TRAFFIC_HEARD ? this.sound.frame.take('traffic', car.id, far) : null;
      if (heard) { heard.x = this.tPos.x; heard.y = this.tPos.y; heard.z = this.tPos.z; heard.vx = this.tTan.x; heard.vz = this.tTan.z; heard.heavy = shape.length > 6; }
      drawn++;
    }
    if (local) {
      for (let i = 0, n = slowed ? this.slow.hitCount : snap.wreckCount; i < n; i++) {
        const w = slowed ? this.slow.hits[i] : snap.wrecks[i];
        const spec = MODELS[w.model];
        if ('prev' in w) {
          this.qa.set(w.prev.qx, w.prev.qy, w.prev.qz, w.prev.qw);
          this.qb.set(w.curr.qx, w.curr.qy, w.curr.qz, w.curr.qw);
          this.tRot.slerpQuaternions(this.qa, this.qb, alpha);
          this.tPos.set(w.prev.x + (w.curr.x - w.prev.x) * alpha, w.prev.y + (w.curr.y - w.prev.y) * alpha, w.prev.z + (w.curr.z - w.prev.z) * alpha);
        } else {
          this.tRot.set(w.qx, w.qy, w.qz, w.qw);
          this.tPos.set(w.px, w.py, w.pz - originZ);
        }
        // The physics box is centred above the road; the model's origin is at road level.
        this.tPos.add(this.boxOffset.set(0, -(spec.height / 2 + 0.08), 0).applyQuaternion(this.tRot));
        const way = this.inTheWay(this.tPos, this.tRot, w.model);
        if (way === 0 || (way === 1 && !this.ghosts.addTraffic(w.model, w.id, w.colorIndex, this.rPos.set(0, trafficRestHeight(w.model), 0).applyQuaternion(this.tRot).add(this.tPos), this.tRot))) view.add(w.model, w.id, w.colorIndex, this.tPos, this.tRot, this.tPos.distanceTo(cam), true);
        else if (way === 1) view.shadows.add(this.looks[lookOf(w.model, w.id)].stand, this.tPos, this.tRot);
      }
      // The shadow under our car. In the lobby only under a car that is there.
      this.tPos.copy(this.pos).add(this.boxOffset.set(0, -BODY_ORIGIN_HEIGHT, 0).applyQuaternion(this.rot));
      if (!this.rig.showing || this.carView.seen) view.shadows.add(playerCar(this.carView.carId).stand, this.tPos, this.rot);
      if (this.carView.seen) {
        const own = playerCar(this.carView.carId);
        const v = this.carView; // the lamps lean with the body
        this.rPos.copy(v.bodyPos).add(this.boxOffset.set(0, -BODY_ORIGIN_HEIGHT, 0).applyQuaternion(v.bodyRot));
        this.roadLights.wet = this.wetAt(this.focusWorldZ);
        this.roadLights.car(own, this.rPos, v.bodyRot, this.tPos.distanceTo(cam), this.ownBrake, false, v.white);
        this.effects.spray(own, this.tPos, this.rot, this.focusSpeed, this.tPos.distanceTo(cam));
      }
      this.effects.wheels(this.session && this.session.you >= 0 ? this.session.you : 0, this.pos, this.rot, this.vel, this.finish.past ? this.slow.wheels : snap.wheels, this.sim.car.id);
      this.rubs = Math.max(this.effects.scrape(this.pos, this.rot, this.vel, this.sim.car.id), this.rubFriends());
    }
    // Claimed traffic cars: ghost wrecks coasting from the claim state on our timeline (the claim state is
    // the physics box centre, which E's ghost view takes as the body origin). Ours only once we no longer
    // simulate them. Culled by how far each can slide before the model runs; with that model's ghost slots
    // full, drawn as an ordinary traffic car rather than not at all (its schedule car is hidden).
    const wn = Number.isFinite(timelineMs) ? wrecks.trafficCount : 0;
    for (let i = 0; i < wn; i++) {
      const w = wrecks.trafficAt(i);
      if ((w.own && local) || !wrecks.trafficInRange(i, zMin, zMax)) continue;
      const g = wrecks.trafficPose(i, timelineMs, this.frameNow, this.wreckModel, this.ghostPose);
      if (g.pz < zMin || g.pz > zMax) continue;
      this.tPos.set(g.px, g.py, g.pz - originZ);
      this.tRot.set(g.qx, g.qy, g.qz, g.qw).normalize();
      const ghost = this.ghosts.addTraffic(w.model, w.id, w.colorIndex, this.tPos, this.tRot);
      if (!ghost && drawn >= this.tier.maxTraffic) continue;
      this.tPos.add(this.boxOffset.set(0, -trafficRestHeight(w.model), 0).applyQuaternion(this.tRot));
      if (ghost) { view.shadows.add(this.looks[lookOf(w.model, w.id)].stand, this.tPos, this.tRot); continue; }
      view.add(w.model, w.id, w.colorIndex, this.tPos, this.tRot, this.tPos.distanceTo(cam), true);
      drawn++;
    }
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      const r = this.remoteViews[slot];
      if (this.wreckDrawn[slot]) {
        const d = this.drawnPoses[slot];
        this.tRot.set(d.qx, d.qy, d.qz, d.qw);
        this.tPos.set(d.px, d.py, d.pz - originZ).add(this.boxOffset.set(0, -PLAYER_REST_HEIGHT, 0).applyQuaternion(this.tRot));
        view.shadows.add(playerCar(this.session!.carOf(slot)).stand, this.tPos, this.tRot);
        continue;
      }
      if (!r || !r.root.visible) continue;
      const q = r.root.quaternion;
      this.tPos.copy(r.root.position).add(this.boxOffset.set(0, -BODY_ORIGIN_HEIGHT, 0).applyQuaternion(q));
      const theirs = playerCar(r.carId);
      view.shadows.add(theirs.stand, this.tPos, q);
      if (!r.seen) continue; // we sit in it
      this.roadLights.wet = this.wetAt(this.tPos.z + this.originZ);
      this.roadLights.car(theirs, this.tPos, q, this.tPos.distanceTo(cam), this.remoteBrake[slot], slot !== this.watchedNow, r.white);
      this.effects.spray(theirs, this.tPos, q, this.remoteSpeed[slot], this.tPos.distanceTo(cam));
    }
    view.end();
  }
}
