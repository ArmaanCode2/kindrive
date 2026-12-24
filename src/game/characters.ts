// The people one can be: today's driver, or a character. Everybody in the room sees the choice, in the seat, in a crash and on
// the results. How each looks: render/people; the choice: ui/lookPicker.ts.

/** The switch: off, there is no choice, nothing of the characters is fetched, and everybody is today's driver again. */
export const CHARACTERS_ON = true;

export const LOOK_IDS = ['driver', 'jett', 'neon', 'iso', 'sage', 'gekko'] as const;
export type LookId = (typeof LOOK_IDS)[number];
export type CharacterId = Exclude<LookId, 'driver'>;
export const LOOK_NAME: Readonly<Record<LookId, string>> = { driver: 'Driver', jett: 'Jett', neon: 'Neon', iso: 'Iso', sage: 'Sage', gekko: 'Gekko' };
export const DEFAULT_LOOK: LookId = 'driver';

/** Who `v` (saved, or from another page) names; undefined: nobody we know. */
export const lookNamed = (v: unknown): LookId | undefined => (CHARACTERS_ON ? LOOK_IDS.find((id) => id === v) : v === 'driver' ? 'driver' : undefined);
