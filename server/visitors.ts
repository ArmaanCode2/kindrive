// How often one visitor may make a room or join one (P8). The address is needed to tell visitors apart and is nobody's
// business otherwise: it is scrambled at once with a random key that lives in this process only and changes every day, and
// neither the address nor its scrambled form is stored, logged or sent anywhere.
export type Wish = 'room' | 'join';
/** At once, and then one more every so many ms. Whole schools and mobile networks share one address, so not tight. */
export const LIMITS: Readonly<Record<Wish, { burst: number; everyMs: number }>> = { room: { burst: 20, everyMs: 20_000 }, join: { burst: 120, everyMs: 5000 } };
/** Remembered at most; the ones not seen for longest go first. */
export const MAX_VISITORS = 10_000;
const KEY_MS = 86_400_000;

interface Bucket { left: number; at: number }

/**
 * What stands for one visitor: the whole IPv4 address, or the first `groups` groups of an IPv6 address. A household has at
 * least the first four for itself, often many such; making rooms counts by the first three, which is one customer.
 */
export function household(address: string, groups = 4): string {
  if (!address.includes(':')) return address;
  const [head, tail] = address.split('::'), a = head ? head.split(':') : [], b = tail ? tail.split(':') : [];
  const all = address.includes('::') ? [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  return all.slice(0, groups).map((g) => g.replace(/^0+(?=.)/, '').toLowerCase()).join(':');
}

export class Visitors {
  private readonly seen = new Map<string, Bucket>();
  private key: CryptoKey | null = null;
  private keyAt = 0;

  constructor(private readonly now: () => number) {}

  /** Whether the visitor at `address` may do this now. No address (a local test server): yes. */
  async allow(address: string | null, wish: Wish): Promise<boolean> {
    if (!address || address === '127.0.0.1' || address === '::1') return true;
    const { burst, everyMs } = LIMITS[wish], id = await this.scramble(`${wish} ${household(address, wish === 'room' ? 3 : 4)}`), now = this.now();
    let v = this.seen.get(id);
    if (v) this.seen.delete(id); // back in at the end: the first of the map is always the one not seen for longest
    else {
      v = { left: burst, at: now };
      if (this.seen.size >= MAX_VISITORS) this.seen.delete(this.seen.keys().next().value!);
    }
    this.seen.set(id, v);
    v.left = Math.min(burst, v.left + Math.max(0, now - v.at) / everyMs); v.at = now;
    if (v.left < 1) return false;
    v.left--;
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
