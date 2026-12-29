// Co-pilot's display: when a guide reads that their picture is late, and that nothing of it stays.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BlindView, tellsLate, type BlindShown } from '../../src/ui/blindView';
import { Tag } from './page';

afterEach(() => { vi.unstubAllGlobals(); });

describe("the guide's picture", () => {
  it('is called late above half a second, and until it is well below that again: the line does not flicker', () => {
    expect(tellsLate(false, 130)).toBe(false); expect(tellsLate(false, 500)).toBe(false); expect(tellsLate(false, 501)).toBe(true);
    let told = false, changes = 0;
    for (const ms of [130, 480, 510, 490, 505, 450, 500, 360, 340, 480, 400, 130]) { const now = tellsLate(told, ms); if (now !== told) changes++; told = now; }
    expect(told).toBe(false); expect(changes).toBe(2);
  });
});

it("the guide's notes stand in the column at the top, and go with the round", () => {
  const top = new Tag('div'), run = Object.assign(new Tag('div'), { prepend: (n: Tag): void => { run.append(n); } });
  vi.stubGlobal('document', { createElement: (t: string) => new Tag(t), createElementNS: (_: string, t: string) => new Tag(t), getElementById: () => top, body: new Tag('body') });
  const view = new BlindView(run as unknown as HTMLElement), shown = (part: BlindShown['part']): BlindShown => ({ part, hearts: 3, line: '', late: 0, road: null, z: 0, gate: 0, far: String });
  const gone = (): boolean => top.querySelectorAll('.blind-notes')[0].hidden;
  expect(gone()).toBe(true); view.show(shown('guide'), 0); expect(gone()).toBe(false); view.show(shown(null), 16); expect(gone()).toBe(true);
  view.show(shown('driver'), 32); expect(gone()).toBe(true); view.show(shown('guide'), 48); expect(gone()).toBe(false);
});
