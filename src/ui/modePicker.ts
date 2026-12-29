// The mode of the room in the lobby: which one, how far, its switches, and in three lines how it goes. The room's leader
// picks, everyone else sees what was picked. Built once; only values, texts and state change.
import { nextRound, PARTY } from '../game/party';
import { choiceOf, endlessOf, hasTeams, LENGTHS, type Mode, modeOf, MODES, type RaceChoice } from '../game/race';
import { el, isolateKeys } from './dom';

export const MODE_NAMES: Record<Mode, string> = { cruise: 'Cruise', race: 'Race', last: 'Last one out', chase: 'Police chase', copilot: 'Co-pilot', bomb: 'Pass the Bomb', duo: 'Two Drivers' };

/** (Not in a party night: the next round is another mode, and everybody has a car again.) */
const SEATS_MOVE = ' After each round the seats move on.';

/** How each mode goes, for somebody who has never played it. The first line is the goal. */
export const MODE_CARDS: Record<Mode, readonly string[]> = {
  cruise: ['Drive as far as you can.', 'Everybody shares the same road and the same traffic.', 'A crash ends your run. Then you can ride with a friend.'],
  race: ['Be the first through the finish gate.', 'You see your place and the way left all the time.', 'A crash puts you out.'],
  chase: ['Reach the gate before the police catch you.', 'Police right behind you for 8 seconds: you join them. Shake them off.', 'Police cars are faster than all others, whatever car you picked. A crash only costs you time.'],
  copilot: ['The driver sees only fog in the windows, the friend in front sees the road.', 'Talk on Discord and be the first team at the finish. Three hearts: a hard hit costs one and 5 seconds.', `Once per run the driver can wipe the glass for a moment: it costs 5 seconds.${SEATS_MOVE}`],
  bomb: ['Be the last one left: get rid of the bomb before it goes off.', 'Hit another car and the bomb is theirs. Each pass makes the timer shorter, and at zero whoever has it is out.', 'The bomb car is the fastest. No hitting back for 3 seconds. A crash costs you time, and right in front of the bomb car it gets you the bomb. After 10 minutes everybody still in wins.'],
  duo: ['Two of you drive one car: one steers, the other one has gas and brake.', 'Talk on Discord and be the first team at the finish. Three hearts: a hard hit costs one and 5 seconds.', `Everybody sees the road from their own seat. If somebody is gone for 10 seconds, the game stops for all.${SEATS_MOVE}`],
  last: ['Be the last car still driving.', 'After a minute the car in last place goes out, then again and again.', 'Traffic and weather get worse. A crash puts you out too.'],
};

/** What the card says of a crash as the mode usually is, and with the switch for endless respawns the other way. */
const CRASH_LINES: Partial<Record<Mode, readonly [string, string]>> = {
  cruise: ['A crash ends your run. Then you can ride with a friend.', 'A crash only costs you time.'],
  race: ['A crash puts you out.', 'A crash only costs you time.'],
  chase: ['A crash only costs you time.', 'A runner who crashes is out.'],
  copilot: ['Three hearts: a hard hit costs one and 5 seconds.', 'A hard hit costs 5 seconds.'],
  duo: ['Three hearts: a hard hit costs one and 5 seconds.', 'A hard hit costs 5 seconds.'],
};
/** What is said of the teams: alone here, all of them made, nobody beside the driver yet. */
const TEAM_LINES: Partial<Record<Mode, readonly [string, string, string]>> = {
  copilot: ['Needs two players: one drives, one guides. Alone you simply drive to the finish.', 'Every driver has a guide.', 'Nobody guides yet: take a seat with the driver, or make teams.'],
  duo: ['Needs two players: one steers, one has the pedals. Alone you simply drive to the finish.', 'Every car has somebody for the pedals.', 'Nobody has the pedals yet: take the front seat beside the driver, or make teams.'],
};
/** The card of a mode, with endless respawns or without. */
export function cardOf(m: Mode, endless: boolean): readonly string[] {
  const line = CRASH_LINES[m];
  return line && endless !== (m === 'chase') ? MODE_CARDS[m].map((l) => l.replace(line[0], line[1])) : MODE_CARDS[m];
}

/** All modes in turn: an entry of its own in the list. */
const PARTY_ENTRY = 'party';
export const PARTY_NAME = 'Party night';

/** "Race, 5 km": a choice in a few words. */
export const choiceName = (r: Readonly<RaceChoice>): string => `${r.party ? `${PARTY_NAME}, ` : ''}${MODE_NAMES[modeOf(r)]}${r.km > 0 ? `, ${r.km} km` : ''}`;

/** Drivers a mode needs before its own rules start (with fewer, everybody simply drives). */
export const MODE_NEEDS: Partial<Record<Mode, number>> = { last: 2, chase: 2, bomb: 2 };

export interface ModePicker {
  readonly root: HTMLDivElement;
  /** Co-pilot: what is missing in the teams, and the button that makes them. It belongs beside the seats (lobbyScreen.ts puts it there). */
  readonly teams: HTMLDivElement;
  /** Show a choice. `editable` false: somebody else's (the leader's). `drivers`: how many would drive now; `people`: how many are here; `guided`: every driver has somebody in front; `endless`: the switch for endless respawns. */
  show(race: Readonly<RaceChoice>, editable: boolean, drivers: number, people: number, guided: boolean, endless?: boolean): void;
}

/** `onTeams` null: the small one in the run menu, without the card that explains the mode and without seats (they are taken in the lobby). */
export function modePicker(onPick: (race: RaceChoice) => void, onTeams: (() => void) | null): ModePicker {
  const root = el('div', 'mode-picker'), act = (e: HTMLElement, name: string): void => { e.dataset.act = onTeams ? name : `next-${name}`; };
  const modeLabel = el('label', 'field'), mode = el('select', 'input');
  act(mode, 'mode');
  for (const m of MODES) {
    const o = el('option', '', MODE_NAMES[m]);
    o.value = m;
    mode.append(o);
  }
  const night = el('option', '', `${PARTY_NAME}: all modes`);
  night.value = PARTY_ENTRY;
  mode.append(night);
  modeLabel.append(el('span', 'field-label', onTeams ? 'Mode' : 'Next run'), mode);
  const lengthLabel = el('label', 'field'), length = el('select', 'input');
  act(length, 'race-length');
  lengthLabel.append(el('span', 'field-label', 'Finish after'), length);
  isolateKeys(mode); // arrow keys and letters pick an entry, they do not steer
  isolateKeys(length);
  const row = el('div', 'mode-row');
  row.append(modeLabel, lengthLabel);
  const strictLabel = el('label', 'race-strict'), strict = el('input', 'race-box');
  strict.type = 'checkbox';
  act(strict, 'race-strict');
  strictLabel.append(strict, el('span', '', 'Strict: touch the traffic and you are out'));
  // Co-pilot: the fog in the driver's windows (`cloth`, as it was called at first), the taps on the shoulder, and seats for everybody.
  const clothLabel = el('label', 'field'), cloth = el('select', 'input');
  act(cloth, 'cloth');
  for (const [value, text] of [['', 'Normal'], ['thin', 'Thin: blurred shapes'], ['thick', 'Thick: no light at all']]) {
    const o = el('option', '', text);
    o.value = value;
    cloth.append(o);
  }
  isolateKeys(cloth);
  clothLabel.append(el('span', 'field-label', 'Window fog'), cloth);
  row.append(clothLabel);
  const tapsLabel = el('label', 'race-strict'), taps = el('input', 'race-box');
  taps.type = 'checkbox';
  taps.checked = true; // (on, until the leader switches it off)
  act(taps, 'taps');
  tapsLabel.append(taps, el('span', '', 'The guide can tap the driver on the shoulder'));
  const teams = el('button', 'btn', 'Make teams');
  teams.type = 'button';
  teams.dataset.act = 'make-teams';
  if (onTeams) teams.addEventListener('click', onTeams);
  const skip = el('button', 'btn small', 'Skip this mode');
  skip.type = 'button';
  act(skip, 'skip-mode');
  let now: Readonly<RaceChoice> = PARTY[0], here = 1;
  skip.addEventListener('click', () => onPick(nextRound(now, here)));
  const card = el('ul', 'mode-card'), lines = [0, 1, 2].map(() => el('li', ''));
  card.append(...lines);
  const need = el('p', 'mode-need'), unguided = el('p', 'mode-need'), teamsRoot = el('div', 'mode-teams');
  teamsRoot.append(unguided, teams);
  root.append(row, strictLabel, tapsLabel, ...(onTeams ? [need, card] : []), skip);

  let filled = '', carded = '';
  const blind = () => ({ cloth: (cloth.value || undefined) as RaceChoice['cloth'], taps: taps.checked ? undefined : false as const });
  const pick = () => onPick(choiceOf(mode.value as Mode, Number(length.value), strict.checked, blind()));
  mode.addEventListener('change', () => onPick(mode.value === PARTY_ENTRY ? { ...PARTY[0] } : choiceOf(mode.value as Mode, 0, strict.checked, blind()))); // (each mode has its own usual gate)
  length.addEventListener('change', pick);
  strict.addEventListener('change', pick);
  cloth.addEventListener('change', pick);
  taps.addEventListener('change', pick);
  return {
    root, teams: teamsRoot,
    show(race, editable, drivers, people, guided, endless = false) {
      // (In a party night there is nothing to choose: every round is as it is.)
      const m = modeOf(race), party = race.party === true, entry = party ? PARTY_ENTRY : m, key = `${entry} ${m}`, lengths = LENGTHS[m], title = editable ? '' : 'The room leader picks this';
      now = race; here = drivers;
      if (filled !== key) {
        filled = key;
        length.replaceChildren(...lengths.map((km) => { const o = el('option', '', `${km} km`); o.value = String(km); return o; }));
        lengthLabel.hidden = party || lengths.length === 0;
        strictLabel.hidden = party || m !== 'race';
        clothLabel.hidden = tapsLabel.hidden = party || m !== 'copilot';
        teamsRoot.hidden = !hasTeams(m);
      }
      const back = endlessOf(race, endless);
      if (carded !== `${key} ${back}`) {
        carded = `${key} ${back}`;
        const says = cardOf(m, back);
        (party ? [`Next: ${MODE_NAMES[m]}. ${says[0]}`, ...says.slice(1).map((l) => l.replace(SEATS_MOVE, ''))] : says).forEach((text, i) => { lines[i].textContent = text; });
      }
      if (mode.value !== entry) mode.value = entry;
      const stays = !editable || !party || modeOf(nextRound(race, drivers)) === m; // (alone there is only the race)
      if (skip.hidden !== stays) skip.hidden = stays;
      if (length.value !== String(race.km)) length.value = String(race.km);
      if (strict.checked !== race.strict) strict.checked = race.strict;
      if (m === 'copilot') { cloth.value = race.cloth ?? ''; taps.checked = race.taps !== false; }
      if (mode.disabled === editable) mode.disabled = length.disabled = strict.disabled = cloth.disabled = taps.disabled = !editable;
      if (root.title !== title) root.title = title; // (the sign over it says who picks)
      const wants = MODE_NEEDS[m] ?? 0, lines3 = TEAM_LINES[m], text = lines3 ? (people < 2 ? lines3[0] : guided ? lines3[1] : drivers === 1 ? lines3[2] : 'Take a seat with a friend, or make teams. Whoever drives alone gets a team when the run starts.')
        : drivers < wants ? `Needs ${wants} drivers. With fewer, everybody simply drives.` : '';
      const sorted = lines3 === undefined || people < 2;
      if (teams.disabled !== sorted) teams.disabled = sorted;
      for (const [p, t] of [[need, lines3 && people > 1 ? '' : text], [unguided, lines3 && people > 1 ? text : '']] as const) {
        if (p.textContent !== t) p.textContent = t;
        p.hidden = t === '';
        p.classList.toggle('calm', lines3 !== undefined && guided);
      }
    },
  };
}
