/**
 * Works out who a request is from, for rate limits. On your own computer that is simply the address the
 * connection came from. On a public host there is a proxy in front of the game, so every connection comes from the
 * proxy, and the real address has to be read from a header it adds. Headers are written by whoever sends the
 * request, so they are only believed as far as the owner has said (`CLIENT_IP_HEADER`, `TRUST_PROXY_HOPS`).
 *
 * The result is only ever a key for counting requests. It is never shown, stored or used for anything else.
 */

export interface ClientIpConfig {
  /** A header the host's front door sets and overwrites on every request, such as `cf-connecting-ip`. */
  header: string | null;
  /** How many proxies sit in front of the game and add themselves to the end of `x-forwarded-for`. 0 means none. */
  hops: number;
}

export type Headers = Record<string, string | string[] | undefined>;

const V4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isV4(text: string): boolean {
  const m = V4.exec(text);
  return m !== null && m.slice(1).every((part) => Number(part) <= 255);
}

/** The eight 16-bit groups of an IPv6 address, or null if the text is not one. */
function groupsV6(text: string): number[] | null {
  if (text.length > 45 || !/^[0-9a-f:.]+$/i.test(text) || !text.includes(':')) return null;
  let t = text;
  // An embedded IPv4 tail (::ffff:1.2.3.4) is two groups.
  const tail = t.lastIndexOf(':');
  if (t.includes('.')) {
    const v4 = t.slice(tail + 1);
    const m = V4.exec(v4);
    if (!m || !isV4(v4)) return null;
    const hi = (Number(m[1]) << 8) | Number(m[2]);
    const lo = (Number(m[3]) << 8) | Number(m[4]);
    t = `${t.slice(0, tail + 1)}${hi.toString(16)}:${lo.toString(16)}`;
  }
  const halves = t.split('::');
  if (halves.length > 2) return null;
  const parse = (part: string): number[] | null => {
    if (part === '') return [];
    const out: number[] = [];
    for (const g of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const head = parse(halves[0]);
  const rest = halves.length === 2 ? parse(halves[1]) : [];
  if (!head || !rest) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - rest.length;
  return missing >= 1 ? [...head, ...new Array<number>(missing).fill(0), ...rest] : null;
}

/**
 * A tidy key for one address, or null if the text is not an address at all. A person with an IPv6 connection is
 * given a whole /64 of addresses to change between, so they are all counted as one.
 */
export function addressKey(raw: string | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (isV4(text)) return text;
  const g = groupsV6(text);
  if (!g) return null;
  // ::ffff:a.b.c.d is an IPv4 address that arrived over an IPv6 socket.
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
  return `v6:${g.slice(0, 4).map((x) => x.toString(16)).join(':')}`;
}

const one = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value.join(',') : value);

/**
 * The key for a request. In order: the trusted header, then the `x-forwarded-for` entry that many proxies from
 * the end (an entry nearer the start was written by the sender and is ignored), then the connection itself.
 */
export function clientAddress(socketAddress: string | undefined, headers: Headers, config: ClientIpConfig): string {
  if (config.header) {
    const fromHeader = addressKey(one(headers[config.header]));
    if (fromHeader) return fromHeader;
  }
  if (config.hops > 0) {
    const list = (one(headers['x-forwarded-for']) ?? '')
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '');
    if (list.length > 0) {
      const fromProxy = addressKey(list[Math.max(0, list.length - config.hops)]);
      if (fromProxy) return fromProxy;
    }
  }
  return addressKey(socketAddress) ?? 'unknown';
}
