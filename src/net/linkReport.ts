// The console line about direct links (P5): how many of the other players are reached directly, over what kind of
// route, and how fast. From the browser's own statistics (getStats) where it has them. Those also hold network
// addresses: only the kind of route, the protocol and the round trip are read, and nothing else is kept.
import type { LinkInfo } from './contracts';

export interface RouteStats {
  /** Kinds of address used on our side and theirs ("host/srflx"), or '' when unknown. */
  route: string;
  protocol: string;
  /** Round trip as the browser measured it, ms (NaN unknown). */
  rttMs: number;
}

const KINDS = ['host', 'srflx', 'prflx', 'relay'];
const word = (v: unknown, allowed: readonly string[]): string => (typeof v === 'string' && allowed.includes(v) ? v : '?');

/** The route an open connection uses. Never throws: a browser without these statistics gives unknowns. */
export async function routeStats(pc: RTCPeerConnection): Promise<RouteStats> {
  const none: RouteStats = { route: '', protocol: '', rttMs: Number.NaN };
  try {
    const all = new Map<string, Record<string, unknown>>();
    (await pc.getStats()).forEach((v: Record<string, unknown>, k: string) => { all.set(typeof v.id === 'string' ? v.id : k, v); });
    let pair: Record<string, unknown> | undefined;
    for (const s of all.values()) if (s.type === 'transport' && typeof s.selectedCandidatePairId === 'string') pair = all.get(s.selectedCandidatePairId);
    if (!pair) for (const s of all.values()) if (s.type === 'candidate-pair' && s.nominated === true && s.state === 'succeeded') pair = s;
    if (!pair) return none;
    const local = all.get(String(pair.localCandidateId)), remote = all.get(String(pair.remoteCandidateId));
    const rtt = pair.currentRoundTripTime;
    return {
      route: `${word(local?.candidateType, KINDS)}/${word(remote?.candidateType, KINDS)}`,
      protocol: word(local?.protocol, ['udp', 'tcp']),
      rttMs: typeof rtt === 'number' && rtt >= 0 ? rtt * 1000 : Number.NaN,
    };
  } catch {
    return none;
  }
}

export interface LinkRow {
  name: string;
  info: LinkInfo;
  stats: RouteStats | null;
  /** Their session clock minus ours, ms (NaN unknown). */
  clockDiffMs: number;
}

export function linkLine(rows: readonly LinkRow[]): string {
  const direct = rows.filter((r) => r.info.path === 'direct').length;
  const parts = rows.map((r) => {
    const rtt = r.stats && r.stats.rttMs >= 0 ? r.stats.rttMs : 2 * r.info.delayMs;
    const route = r.stats && r.stats.route ? ` (${r.stats.route}, ${r.stats.protocol})` : '';
    return `${r.name}: ${r.info.path}${route}${rtt >= 0 ? `, round trip ${Math.round(rtt)} ms` : ''}`
      + (Number.isFinite(r.clockDiffMs) ? `, clock difference ${Math.round(r.clockDiffMs)} ms` : '');
  });
  return `[links] ${direct} of ${rows.length} direct (${rows.length ? Math.round((100 * direct) / rows.length) : 0}%). ${parts.join('; ')}`;
}
