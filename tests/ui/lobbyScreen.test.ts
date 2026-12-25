// What the lobby must keep while the room changes under it: what the player has open, the button with the focus, the place they have
// scrolled to; one amber button at a time; and closed groups that say what is set. (Pictures and real scrolling: only in a browser.)
import { CRUISE, RANDOM_SKY } from '../protocol6';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PARTY } from '../../src/game/party';
import { choiceOf, type Mode, type RaceChoice } from '../../src/game/race';
import { BUILD_ID, type DeniedReason, type PlayerInfo, type RoomSnapshot } from '../../src/net/protocol';
import { Fold, nextStep, roadLine, seatLine } from '../../src/ui/lobbyGroups';
import { LobbyScreen } from '../../src/ui/lobbyScreen';
import { initialLobbyState, lobbyReducer, lobbyView, type LobbyView } from '../../src/ui/lobbyState';
import { cardOf, MODE_CARDS, modePicker } from '../../src/ui/modePicker';
import { skyPicker } from '../../src/ui/skyPicker';
import { openPage, Tag } from './page';

const player = (id: number, over: Partial<PlayerInfo> = {}): PlayerInfo => ({
  id, nickname: ['Ann', 'Ben', 'Cem', 'Dana'][id], connected: true, ready: false, restart: false, status: 'lobby', leader: id === 0, away: false, role: 'driver', seat: null, hazards: false, car: 'brz', ...over,
});
const rides = (id: number, car: number, seat: number): PlayerInfo => player(id, { role: 'passenger', seat: { car, seat } });
const watches = (id: number, over: Partial<PlayerInfo> = {}): PlayerInfo => player(id, { role: 'spectator', ...over });
const ready = { ready: true };
const copilot = choiceOf('copilot', 5);

/** The room as player `you` sees it. */
function view(players: PlayerInfo[], you = 0, race: RaceChoice = CRUISE, denied?: DeniedReason, over: Partial<RoomSnapshot> = {}): LobbyView {
  const room: RoomSnapshot = { code: 'ABC234', phase: 'lobby', players, run: null, build: BUILD_ID, sky: RANDOM_SKY, race, ...over };
  let s = lobbyReducer(initialLobbyState(room.code), { type: 'message', msg: { t: 'welcome', you, room, now: 0 } });
  if (denied) s = lobbyReducer(s, { type: 'message', msg: { t: 'denied', reason: denied } });
  return lobbyView(s);
}

let page: Tag, lobby: LobbyScreen, soon = false;
const did: string[] = [], find = (selector: string): Tag => { const t = page.querySelector(selector); if (!t) throw new Error(`no ${selector}`); return t; }, act = (name: string): Tag => find(`[data-act="${name}"]`);
const open = (group: 'seat' | 'road'): boolean => act(`fold-${group}`).getAttribute('aria-expanded') === 'true', line = (group: 'seat' | 'road'): string => act(`fold-${group}`).querySelector('.fold-line')!.textContent;
const amber = (): string[] => page.querySelectorAll('.btn').filter((b) => b.shown && b.classList.contains('primary')).map((b) => b.textContent);

beforeEach(() => {
  page = openPage();
  did.length = 0;
  const cars = new Tag('div');
  cars.append(new Tag('div'), new Tag('div'));
  const say = (what: string) => (): void => { did.push(what); };
  lobby = new LobbyScreen(page as unknown as HTMLElement, {
    toggleReady: say('ready'), readySoon: () => soon, removePlayer: (id) => did.push(`remove ${id}`), chooseBumping: (on) => did.push(`bumping ${on}`), chooseEndless: (on) => did.push(`endless ${on}`), leave: say('leave'), retry: say('retry'), linkInfo: () => null, chooseRole: (role) => did.push(role),
  }, (code) => `https://example.org/r/${code}`, cars as unknown as HTMLElement, skyPicker(say('sky'), say('traffic')), modePicker(say('mode'), say('teams')));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('the line of a closed group', () => {
  const seat = (players: PlayerInfo[], you = 0, race: RaceChoice = CRUISE): string => { lobby.render(view(players, you, race)); return line('seat'); };

  it('says where one sits', () => {
    expect(seat([player(0), player(1)])).toBe('Driving my own car');
    expect(seat([player(0), rides(1, 0, 1)], 1)).toBe('Riding with Ann, front seat');
    expect(seat([player(0), rides(1, 0, 3)], 1)).toBe('Riding with Ann, rear right');
    expect(seat([player(0), watches(1)], 1)).toBe('Watching');
  });

  it('says in Co-pilot who guides whom', () => {
    expect(seat([player(0)], 0, copilot)).toBe('Driving my own car');
    expect(seat([player(0), player(1)], 0, copilot)).toBe('Driving, nobody guides me yet');
    expect(seat([player(0), rides(1, 0, 1)], 0, copilot)).toBe('Driving, Ben guides me');
    expect(seat([player(0), rides(1, 0, 1)], 1, copilot)).toBe('Guiding Ann, front seat');
    expect(seat([player(0), rides(1, 0, 1), rides(2, 0, 2)], 2, copilot)).toBe('Riding with Ann, rear left');
    expect(seatLine(view([player(0), rides(1, 0, 2)], 0, copilot), 'copilot')).toBe('Driving, nobody guides me yet'); // (from the back seat one does not guide)
    expect(seat([player(0), { ...rides(1, 0, 1), connected: false }, player(2)], 0, copilot)).toBe('Driving, Ben is offline');
  });

  it('says what the road is like, in every mode', () => {
    const road = (race: RaceChoice, sky: RoomSnapshot['sky'] = { weather: 'rain', time: 'evening' }, bumping = false, traffic: RoomSnapshot['traffic'] = 'normal'): string => { lobby.render(view([player(0), player(1)], 0, race, undefined, { sky, bumping, traffic })); return line('road'); };
    expect(road(CRUISE)).toBe('Rain, sunset, normal traffic, no bumping');
    expect(road(choiceOf('race', 10), { weather: 'storm', time: 'random' }, true, 'packed')).toBe('Thunderstorm, random time, rush hour, bumping');
    expect(road(choiceOf('chase', 5), RANDOM_SKY, true, 'calm')).toBe('Random weather and time, very light traffic, bumping');
    expect(road(choiceOf('last'), RANDOM_SKY)).toBe('Weather gets worse, random time, normal traffic, no bumping');
    expect(road(choiceOf('last'), { weather: 'fog', time: 'night' })).toBe('Fog, night, normal traffic, no bumping');
    expect(road(copilot, { weather: 'random', time: 'day' }, false, 'packed')).toBe('Random weather, midday, no bumping'); // (it has light traffic of its own)
    expect(road({ ...PARTY[0] }, RANDOM_SKY)).toBe('Random weather and time, normal traffic, no bumping');
    expect(road({ ...PARTY[3] }, RANDOM_SKY, false, 'busy')).toBe('Random weather and time, no bumping');
  });

  it("shows the leader's pick at once, before the room has said it", () => {
    lobby.render(view([player(0), player(1)]), { weather: 'fog', time: 'night' }, choiceOf('race', 5), true, 'busy');
    expect(line('road')).toBe('Fog, night, heavy traffic, bumping');
    expect(roadLine({ weather: 'clear', time: 'day' }, 'light', false, 'cruise')).toBe('Clear, midday, light traffic, no bumping');
    expect(roadLine({ weather: 'clear', time: 'day' }, 'light', true, 'cruise', ['endless respawns'])).toBe('Clear, midday, light traffic, bumping, endless respawns');
  });
});

describe('an open group', () => {
  it('has the switch for endless respawns where a crash need not be the end, and says when it is on', () => {
    const players = [player(0), player(1)], strict: RaceChoice = { ...choiceOf('race', 5), strict: true };
    const shown = (race: RaceChoice, endless = true): [boolean, boolean] => { lobby.render(view(players, 0, race, undefined, { endless })); return [!act('endless').parent!.parent!.hidden, / endless respawns$/.test(line('road'))]; };
    expect(shown(CRUISE, false)).toEqual([true, false]);
    for (const race of [CRUISE, choiceOf('race', 5), choiceOf('chase', 5), copilot]) expect(shown(race), race.mode).toEqual([true, true]);
    for (const race of [choiceOf('last'), strict, { ...PARTY[0] }]) expect(shown(race), race.mode).toEqual([false, false]);
  });

  it('stays as the player left it while the room changes', () => {
    lobby.render(view([player(0), player(1)]));
    expect([open('seat'), open('road')]).toEqual([false, false]);
    act('fold-road').click();
    lobby.render(view([player(0), player(1, ready), player(2)]));
    lobby.render(view([player(0), player(2)], 0, choiceOf('race', 5)));
    expect([open('seat'), open('road')]).toEqual([false, true]);
    act('fold-road').click();
    lobby.render(view([player(0), player(1)], 0, CRUISE, undefined, { bumping: true }));
    expect(open('road')).toBe(false);
  });

  it('is open to begin with in Co-pilot, and stays closed once the player has closed it', () => {
    lobby.render(view([player(0), rides(1, 0, 1)], 0));
    expect(open('seat')).toBe(false);
    lobby.render(view([player(0), rides(1, 0, 1)], 0, copilot));
    expect(open('seat')).toBe(true);
    act('fold-seat').click();
    lobby.render(view([player(0), rides(1, 0, 1), player(2)], 0, copilot));
    expect(open('seat')).toBe(false);
    lobby.render(view([player(0), player(1), player(2)], 0, copilot)); // the guide has gone: a new question
    expect(open('seat')).toBe(true);
    act('fold-seat').click();
    lobby.render(view([player(0), player(1, ready), player(2)], 0, copilot)); // the same question is not asked again
    expect(open('seat')).toBe(false);
  });

  it('closes again after Co-pilot, unless the player has touched it', () => {
    lobby.render(view([player(0), rides(1, 0, 1)], 0, copilot));
    lobby.render(view([player(0), rides(1, 0, 1)], 0));
    expect(open('seat')).toBe(false);
    lobby.render(view([player(0), rides(1, 0, 1)], 0, copilot));
    act('fold-seat').click(); act('fold-seat').click();
    lobby.render(view([player(0), rides(1, 0, 1)], 0));
    expect(open('seat')).toBe(true);
  });

  it('opens when a seat was taken before us, when ours is gone, and when nobody drives', () => {
    lobby.render(view([player(0), player(1)], 1));
    lobby.render(view([player(0), player(1)], 1, CRUISE, 'seat-taken'));
    expect(open('seat')).toBe(true); expect(find('.role-denied').textContent).toMatch(/just taken/);
    act('fold-seat').click();
    lobby.render(view([player(0), rides(1, 0, 1)], 1));
    expect([open('seat'), find('.role-denied').hidden]).toEqual([false, true]);
    lobby.render(view([watches(0), watches(1)], 1)); // the friend drives no more
    expect(open('seat')).toBe(true); expect(find('.role-denied').textContent).toBe('Your seat is gone. Pick another one.');
    act('fold-seat').click();
    lobby.render(view([watches(0, ready), watches(1, ready)], 1));
    expect(open('seat')).toBe(true);
  });

  it('does not say a seat is gone that one has given up', () => {
    lobby.render(view([player(0), rides(1, 0, 1)], 1));
    act('fold-seat').click();
    act('role-spectate').click();
    expect(did).toEqual(['spectator']);
    lobby.render(view([player(0), watches(1)], 1));
    expect(find('.role-denied').hidden).toBe(true);
  });

  it('says a seat is gone also after a click that changed nothing or never went out', () => {
    let now = 1000;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const riding = view([player(0), rides(1, 0, 1)], 1), gone = view([watches(0), watches(1)], 1);
    lobby.render(riding); act('fold-seat').click();
    page.querySelectorAll('[data-act="role-seat"]').find((b) => b.dataset.seat === '1')!.click(); // the seat they have
    lobby.render(gone); expect(find('.role-denied').textContent).toBe('Your seat is gone. Pick another one.');
    lobby.render(riding); act('role-spectate').click(); // the line is down: no answer comes
    now += 60_000; lobby.render(riding);
    lobby.render(gone); expect(find('.role-denied').textContent).toBe('Your seat is gone. Pick another one.');
    clock.mockRestore();
  });

  it('does not say so to somebody who had chosen to watch, when the room goes out of Co-pilot', () => {
    lobby.render(view([player(0), watches(1)], 1)); lobby.render(view([player(0), rides(1, 0, 1)], 1, copilot)); // (Make teams)
    lobby.render(view([player(0), watches(1)], 1, choiceOf('race', 5)));
    expect(find('.role-denied').hidden).toBe(true); expect(line('seat')).toBe('Watching');
    lobby.render(view([player(0), rides(1, 0, 1)], 1, choiceOf('race', 5))); lobby.render(view([watches(0), watches(1)], 1, choiceOf('race', 5))); // but afterwards a seat can be lost again
    expect(find('.role-denied').textContent).toBe('Your seat is gone. Pick another one.');
  });

  it('opens and closes without its button moving away under the mouse, also where the panel is full and scrolls', () => {
    lobby.render(view([player(0), player(1)]));
    for (const [group, scrolls] of [['seat', '.lobby-people'], ['road', '.lobby-game']] as const) {
      const head = act(`fold-${group}`), box = find(scrolls);
      head.place = () => 500 + (open(group) ? 180 : 0) - box.scrollTop; // (the group is over it and pushes it down)
      head.click(); expect([open(group), head.place()]).toEqual([true, 500]);
      head.click(); expect([open(group), head.place()]).toEqual([false, 500]);
    }
    expect(did).toEqual([]);
  });

  it('begins anew in another room', () => {
    lobby.render(view([player(0), player(1)]));
    act('fold-road').click(); act('fold-seat').click();
    lobby.render(view([player(0), player(1)], 0, CRUISE, undefined, { code: 'XYZ789' }));
    expect([open('seat'), open('road')]).toEqual([false, false]);
  });

  it('is not closed by the room while one is in it, nor when one has opened it', () => {
    const now = [player(0), player(1)];
    lobby.render(view(now, 0, copilot));
    act('role-drive').focus();
    lobby.render(view(now)); // the leader goes out of Co-pilot
    expect(open('seat')).toBe(true); expect(Tag.focused === act('role-drive')).toBe(true);
    act('fold-seat').click(); // (their own click still closes it)
    lobby.render(view(now, 0, copilot)); lobby.render(view(now));
    expect(open('seat')).toBe(false);
    lobby.render(view(now, 0, copilot)); act('role-drive').click(); lobby.render(view(now)); // (a click does not focus a button in every browser)
    expect(open('seat')).toBe(true);
  });

  it('stays open after Co-pilot when the player had opened it before', () => {
    const now = [player(0), rides(1, 0, 1)];
    lobby.render(view(now)); act('fold-seat').click();
    lobby.render(view(now, 0, copilot)); lobby.render(view(now));
    expect(open('seat')).toBe(true);
  });

  it('warns the driver whose guide has lost the connection, and moves nobody', () => {
    const gone = { ...rides(1, 0, 1), connected: false };
    lobby.render(view([player(0), rides(1, 0, 1), watches(2)], 0, copilot)); expect(page.textContent).toContain('Every driver has a guide.');
    act('fold-seat').click();
    lobby.render(view([player(0), gone, watches(2)], 0, copilot));
    expect(open('seat')).toBe(true); expect(page.textContent).toContain('Nobody guides yet');
    expect(did).toEqual([]);
    act('fold-seat').click();
    lobby.render(view([player(0), rides(1, 0, 1), watches(2, { connected: false })], 0, copilot)); // back again; that Cem is away is nothing to do for Ann
    expect(open('seat')).toBe(false); expect(page.textContent).toContain('Every driver has a guide.');
  });

  it('opens once for a question, and for the next one again', () => {
    const f = new Fold();
    f.look(['no guide'], false); expect(f.open).toBe(true);
    f.toggle(); f.look(['no guide'], false); expect(f.open).toBe(false);
    f.look([], false); f.look(['no guide'], false); expect(f.open).toBe(true);
  });
});

describe('a redraw', () => {
  it('leaves the rows and the seats alone when nothing in them has changed', () => {
    const now = [player(0), player(1), player(2)];
    lobby.render(view(now)); act('fold-seat').click();
    const row = find('.roster-row'), seat = act('role-seat');
    lobby.render(view(now, 0, choiceOf('race', 5)));
    expect([find('.roster-row') === row, act('role-seat') === seat]).toEqual([true, true]);
  });

  it('keeps the focus on the same button, and scrolls nowhere', () => {
    lobby.render(view([player(0), player(1), player(2)])); act('fold-seat').click();
    const remove = (): Tag => find('[data-player="2"]'), seat = (): Tag => page.querySelectorAll('[data-act="role-seat"]').find((b) => b.dataset.car === '2' && b.dataset.seat === '3')!;
    remove().focus(); Tag.jumps = 0;
    lobby.render(view([player(0), player(1, ready), player(2)]));
    expect(Tag.focused === remove()).toBe(true); expect(Tag.jumps).toBe(0);
    seat().focus(); Tag.jumps = 0;
    lobby.render(view([player(0), rides(1, 2, 1), player(2)]));
    expect(Tag.focused === seat()).toBe(true); expect(Tag.jumps).toBe(0);
  });

  it('writes a name as text, whatever is in it', () => {
    lobby.render(view([player(0), player(1, { nickname: '<b>Ben</b>' }), rides(2, 1, 1)], 2));
    expect(page.querySelectorAll('.name').map((n) => n.textContent)).toEqual(['Ann', '<b>Ben</b>', 'Cem']);
    expect(line('seat')).toBe('Riding with <b>Ben</b>, front seat');
  });

  it('is read out only where it matters: the waiting line, a refusal, a lost connection', () => {
    lobby.render(view([player(0), player(1)]));
    const said: Tag[] = [], look = (t: Tag): void => { if (t.getAttribute('role') === 'status' || t.getAttribute('aria-live')) said.push(t); t.children.forEach(look); };
    look(page);
    expect(said.map((t) => t.className).sort()).toEqual(['lobby-banner', 'lobby-wait calm', 'role-denied']);
    expect(find('.lobby-wait').textContent).toBe('The run starts 3 seconds after everyone is ready.');
    lobby.render(view([player(0, ready), player(1)]));
    expect(find('.lobby-wait').textContent).toBe('Waiting for Ben.');
    // Ready before the page has a road to show: the button and the line say so, though the room does not know yet.
    soon = true; lobby.render(view([player(0), player(1)])); expect([find('.lobby-wait').textContent, act('ready').textContent]).toEqual(['You are ready as soon as the road is.', 'Cancel ready']);
    soon = false; lobby.render(view([player(0), player(1)])); expect(act('ready').textContent).toBe("I'm ready");
  });
});

describe('Remove', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const both = [player(0), player(1)], remove = (): string => find('[data-player="1"]').textContent;

  it('asks first, and takes the question back when the lobby goes or the room is another', () => {
    lobby.render(view(both)); act('remove').click(); expect(remove()).toBe('Really remove?');
    lobby.hide(); lobby.render(view(both)); expect(remove()).toBe('Remove');
    act('remove').click(); lobby.render(view(both, 0, CRUISE, undefined, { code: 'XYZ789' })); expect(remove()).toBe('Remove');
    expect(did).toEqual([]);
  });
});

describe('a player', () => {
  it('has the first line for the name and whether they are ready', () => {
    lobby.render(view([player(0), player(1, { ...ready, wins: 3 })]));
    const [ann, ben] = page.querySelectorAll('.roster-row').map((r) => r.querySelectorAll('.roster-line').map((l) => l.children.filter((c) => c.shown).map((c) => c.textContent)));
    expect(ann).toEqual([['Ann', 'not ready'], ['you', '★ leader', 'drives']]);
    expect(ben).toEqual([['Ben', 'ready'], ['drives', '3 wins', 'Remove']]);
  });
});

describe('the amber button', () => {
  it('is one, the next step, and there is none while one waits', () => {
    const step = (players: PlayerInfo[], you = 0, race: RaceChoice = CRUISE): string[] => { lobby.render(view(players, you, race)); return amber(); };
    for (const race of [CRUISE, choiceOf('race', 5), choiceOf('last'), choiceOf('chase', 5), copilot, { ...PARTY[0] }]) {
      expect(step([player(0)], 0, race)).toEqual(['Copy link']);
      expect(step([player(0), player(1)], 0, race)).toEqual(["I'm ready"]);
      expect(step([player(0), rides(1, 0, 1)], 1, race)).toEqual(["I'm ready"]);
      expect(step([player(0, ready), player(1)], 0, race)).toEqual([]);
    }
    expect(step([player(0), player(1, { connected: false })])).toEqual(['Copy link']);
    expect(step([watches(0, ready), watches(1, ready)])).toEqual(['Drive my own car']);
  });

  it('is the way out of an error', () => {
    const fail = (code: 'ROOM_FULL' | 'VERSION_MISMATCH' | 'RATE_LIMITED'): string[] => { lobby.render(lobbyView(lobbyReducer(initialLobbyState('ABC234'), { type: 'fatal', code, message: '' }))); return amber(); };
    expect([fail('ROOM_FULL'), fail('VERSION_MISMATCH'), fail('RATE_LIMITED')]).toEqual([['Back to menu'], ['Reload'], ['Try again']]);
    lobby.render(lobbyView(initialLobbyState('ABC234')));
    expect(amber()).toEqual([]); expect(nextStep(lobbyView(initialLobbyState('ABC234')))).toBeNull();
    expect(page.querySelectorAll('.btn').filter((b) => b.shown).map((b) => b.textContent)).toEqual(['Cancel']);
  });
});

describe('the card of a mode', () => {
  it('says what a crash does there, with endless respawns and without', () => {
    const says = (m: Mode, endless: boolean): string => cardOf(m, endless).join(' ');
    for (const m of ['cruise', 'race', 'copilot'] as const) { expect(cardOf(m, false)).toEqual(MODE_CARDS[m]); expect(says(m, true)).not.toMatch(/ends your run|puts you out|hearts/); }
    expect([says('cruise', true), says('race', true)]).toEqual([expect.stringContaining('A crash only costs you time.'), expect.stringContaining('A crash only costs you time.')]);
    expect(says('copilot', true)).toContain('A hard hit costs 5 seconds.');
    expect(cardOf('chase', true)).toEqual(MODE_CARDS.chase);
    expect(says('chase', false)).toContain('A runner who crashes is out.'); expect(says('chase', false)).not.toContain('only costs you time');
    for (const endless of [false, true]) expect(cardOf('last', endless)).toEqual(MODE_CARDS.last);
  });
});
