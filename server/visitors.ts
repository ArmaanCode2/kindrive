// How often one visitor may make a room or join one (P8). The address is needed to tell visitors apart and is nobody's
// business otherwise: it is scrambled at once with a random key that lives in this process only and changes every day, and
// neither the address nor its scrambled form is stored, logged or sent anywhere.
export type Wish = 'room' | 'join';
/** At once, and then one more every so many ms. Whole schools and mobile networks share one address, so not tight. */
export const LIMITS: Readonly<Record<Wish, { burst: number; everyMs: number }>> = { room: { burst: 20, everyMs: 20_000 }, join: { burst: 120, everyMs: 1000 } };
/** Visitors remembered at most; the ones not seen for longest go first. */
export const MAX_VISITORS = 5000;
const KEY_MS = 86_400_000;

interface Visitor { room: number; join: number; at: number }

/** What stands for one visitor: the whole IPv4 address, or the half of an IPv6 address that belongs to a household. */
export function household(address: string): string {
  if (!address.includes(':')) return address;
  const [head, tail] = address.split('::'), a = head ? head.split(':') : [], b = tail ? tail.split(':') : [];
  const all = address.includes('::') ? [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  return all.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '').toLowerCase()).join(':');
}

export class Visitors {
  private readonly seen = new Map<string, Visitor>();
  private key: CryptoKey | null = null;
  private keyAt = 0;

  constructor(private readonly now: () => number) {}

  /** Whether the visitor at `address` may do this now. No address (a local test server): yes. */
  async allow(address: string | null, wish: Wish): Promise<boolean> {
    if (!address || address === '127.0.0.1' || address === '::1') return true;
    const id = await this.scramble(household(address)), now = this.now();
    let v = this.seen.get(id);
    if (v) this.seen.delete(id); // back in at the end: the first of the map is always the one not seen for longest
    else {
      v = { room: LIMITS.room.burst, join: LIMITS.join.burst, at: now };
      if (this.seen.size >= MAX_VISITORS) this.seen.delete(this.seen.keys().next().value!);
    }
    this.seen.set(id, v);
    const passed = Math.max(0, now - v.at); v.at = now;
    for (const w of ['room', 'join'] as const) v[w] = Math.min(LIMITS[w].burst, v[w] + passed / LIMITS[w].everyMs);
    if (v[wish] < 1) return false;
    v[wish]--;
    return true;
  }

  private async scramble(text: string): Promise<string> {
    const now = this.now();
    if (!this.key || now - this.keyAt > KEY_MS) {
      this.seen.clear();
      this.keyAt = now;
      this.key = await crypto.subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    }
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', this.key, new TextEncoder().encode(text)));
    let id = ''; for (let i = 0; i < 12; i++) id += String.fromCharCode(mac[i]);
    return id;
  }
}
