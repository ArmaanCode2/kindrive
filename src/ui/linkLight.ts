// The link light next to each player in the lobby (P5): how their car's positions reach you. Colour, shape and
// words say the same thing, so it reads without colour too.
import type { LinkInfo } from '../net/contracts';

export interface LinkLight {
  color: 'green' | 'yellow' | 'red' | 'grey';
  shape: string;
  text: string;
  /** Tooltip: what it means for you. */
  title: string;
}

function delayText(ms: number): string {
  if (!(ms >= 0)) return '';
  if (ms < 0.5) return ', under 1 ms';
  return Math.round(ms) < 1000 ? `, ${Math.round(ms)} ms` : `, ${(ms / 1000).toFixed(1)} s`;
}

export function linkLight(info: LinkInfo): LinkLight {
  switch (info.path) {
    case 'direct':
      return { color: 'green', shape: '●', text: `direct${delayText(info.delayMs)}`, title: 'Your computers talk to each other directly: the shortest delay.' };
    case 'relayed':
      return { color: 'yellow', shape: '▲', text: `relayed${delayText(info.delayMs)}`, title: 'No direct connection between you two: everything goes through the room server, so you see each other later.' };
    case 'connecting':
      return { color: 'grey', shape: '○', text: 'connecting…', title: 'Trying to reach this player directly. It can take up to 20 seconds.' };
    case 'offline':
      return { color: 'red', shape: '✕', text: 'no connection', title: 'This player has lost the connection to the room.' };
  }
}
