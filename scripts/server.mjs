// The game server: serves the game and runs two-player rooms. No packages, only Node itself.
//
//   npm run play         this computer only (127.0.0.1). You can play the bot, or two browser tabs against each other.
//   npm run play:lan     also reachable from other devices on your Wi-Fi (for your phone). Anyone on that
//                        network could open the page, so only use it on a network you trust.
//   npm run start:public for a host on the internet (see DEPLOY.md). It listens on every address, behind the
//                        host's own proxy, and is stricter about who is asking. Settings come from the environment:
//                          PORT                the port the host gives us
//                          ALLOWED_HOSTS       comma-separated names the game may be reached by (the host's own
//                                              name is added by itself on Render)
//                          CLIENT_IP_HEADER    a header the host's front door sets, such as cf-connecting-ip
//                          TRUST_PROXY_HOPS    how many proxies are in front of us (default 1)
//                          MAX_ROOMS           how many games may run at once (10 to 1000, default 100)
//
// The rules live in the engine and the server is the only place a match runs. Browsers send their moves,
// the server checks them, and each player only ever gets their own view of the match.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

const gzipAsync = promisify(gzip);
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const { Rooms } = await import('../dist/net/rooms.js');
const { cleanProfile, cleanRoomCode } = await import('../dist/net/protocol.js');
const { RateLimiter } = await import('../dist/net/limits.js');
const { clientAddress, addressKey } = await import('../dist/net/clientip.js');

const lan = process.argv.includes('--lan');
const isPublic = process.argv.includes('--public');
if (lan && isPublic) {
  console.error('Use either --lan or --public, not both.');
  process.exit(1);
}
const host = lan || isPublic ? '0.0.0.0' : '127.0.0.1';
const port = Number(process.env.PORT) || 5173;

// ---- settings for a host on the internet. On your own computer none of this is used.
const names = (text) =>
  String(text ?? '')
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part !== '');
const allowedHosts = isPublic ? [...new Set([...names(process.env.ALLOWED_HOSTS), ...names(process.env.RENDER_EXTERNAL_HOSTNAME)])] : [];
const hopsWanted = Number(process.env.TRUST_PROXY_HOPS ?? 1);
const ipConfig = {
  header: isPublic && /^[a-z0-9-]{1,40}$/i.test(process.env.CLIENT_IP_HEADER ?? '') ? process.env.CLIENT_IP_HEADER.toLowerCase() : null,
  hops: isPublic && Number.isInteger(hopsWanted) && hopsWanted >= 0 && hopsWanted <= 5 ? hopsWanted : 0,
};

// How many games can run at once. 100 (200 players) suits the free host; MAX_ROOMS raises or lowers it, and the
// server-wide limits below follow it, so a bigger host only needs this one number changed.
const maxRooms = Math.min(1000, Math.max(10, Math.floor(Number(process.env.MAX_ROOMS)) || 100));
const rooms = new Rooms({ maxRooms });
// Limits per person (the address a request came from) ...
const apiLimit = new RateLimiter(240, 60_000);
const joinLimit = new RateLimiter(12, 60_000);
const createLimit = new RateLimiter(6, 10 * 60_000);
const missLimit = new RateLimiter(6, 60_000); // wrong room codes
// ... and for the whole server, so one person using many addresses still cannot flood it. A game in progress needs
// well under one request a second, so this leaves every game room to spare and still stops a flood.
const everyone = new RateLimiter(maxRooms * 90, 60_000);
const missAll = new RateLimiter(60, 60_000);
const streams = new Map(); // address -> open event streams
let streamsOpen = 0;
const MAX_STREAMS_PER_ADDRESS = 8;
const MAX_STREAMS = maxRooms * 3; // two players a room, and room for the moment a reconnect overlaps
const MAX_BODY = 4096;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};
/** Files in dist/ that the browser never needs. The page cannot ask for them. */
const PRIVATE_FILES = new Set(['/net/rooms.js', '/net/limits.js', '/net/clientip.js']);

const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const baseHeaders = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=()',
  'cache-control': 'no-store',
};

/**
 * Only answer requests addressed to the names this game is meant to be reached by. On your own computer that is
 * localhost, a .local name or a number. This stops a web page on the internet from using your browser to talk to
 * the game (DNS rebinding). On a public host it is the host's own name.
 */
function hostAllowed(header) {
  if (typeof header !== 'string') return false;
  const name = (header.startsWith('[') ? header.slice(0, header.indexOf(']') + 1) : header.split(':')[0]).toLowerCase();
  if (isPublic) {
    if (allowedHosts.length > 0) return allowedHosts.includes(name);
    // No list given: any well-formed name, but never a bare number or localhost.
    return /^(?!\d+(\.\d+)*$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(name);
  }
  if (name === 'localhost' || name === '[::1]' || name.endsWith('.local')) return true;
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(name);
}

/** True if a browser's Origin header names this same page (same host, http or https). */
function originAllowed(origin, hostHeader) {
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.host === String(hostHeader).toLowerCase();
  } catch {
    return false;
  }
}

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { ...baseHeaders, ...headers });
  res.end(body);
};
const json = (res, status, value) =>
  send(res, status, JSON.stringify(value), { 'content-type': 'application/json; charset=utf-8' });

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return reject(new Error('bad type'));
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('too large'), { tooLarge: true }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('bad json'));
      }
    });
    req.on('error', reject);
  });
}

/** The addresses other devices on this network can use to reach the game. */
function lanAddresses() {
  const out = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const item of list ?? []) {
      if (item.family === 'IPv4' && !item.internal) out.push(`http://${item.address}:${port}`);
    }
  }
  return out;
}

// ---- files. The game is a few small scripts and three.js, so each is read once, compressed once and kept.
const files = new Map();
const COMPRESSIBLE = /^(text\/|application\/json)/;

async function loadFile(file, type) {
  const info = await stat(file);
  if (!info.isFile()) return null;
  const hit = files.get(file);
  if (hit && hit.mtimeMs === info.mtimeMs && hit.size === info.size) return hit;
  const body = await readFile(file);
  const entry = {
    mtimeMs: info.mtimeMs,
    size: info.size,
    body,
    gzip: COMPRESSIBLE.test(type) && body.length > 1024 ? await gzipAsync(body, { level: 9 }) : null,
    etag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`,
  };
  files.set(file, entry);
  return entry;
}

async function serveFile(req, res, pathname) {
  let path;
  try {
    path = normalize(decodeURIComponent(pathname));
  } catch {
    return send(res, 404, 'Not found');
  }
  const target = path.endsWith('/') || path.endsWith('\\') ? join(path, 'index.html') : path;
  const file = join(dist, target);
  const type = TYPES[extname(file)];
  if (!file.startsWith(dist) || !type || PRIVATE_FILES.has(target.replaceAll('\\', '/'))) {
    return send(res, 404, 'Not found');
  }
  try {
    const entry = await loadFile(file, type);
    if (!entry) return send(res, 404, 'Not found');
    const headers = {
      'content-type': type,
      etag: entry.etag,
      // The browser may keep a file but must ask first whether it changed, so a new version is never missed.
      'cache-control': 'no-cache',
      vary: 'accept-encoding',
      ...(type.startsWith('text/html') ? { 'content-security-policy': CSP } : {}),
    };
    const known = String(req.headers['if-none-match'] ?? '').replace(/W\//g, '');
    if (known.split(',').some((tag) => tag.trim() === entry.etag)) return send(res, 304, undefined, headers);
    const small = entry.gzip !== null && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
    send(res, 200, req.method === 'HEAD' ? undefined : small ? entry.gzip : entry.body, small ? { ...headers, 'content-encoding': 'gzip' } : headers);
  } catch {
    send(res, 404, 'Not found');
  }
}

function events(req, res, url, address) {
  const open = streams.get(address) ?? 0;
  if (open >= MAX_STREAMS_PER_ADDRESS) return json(res, 429, { error: 'Too many open connections.' });
  if (streamsOpen >= MAX_STREAMS) return json(res, 503, { error: 'The server is busy. Try again in a minute.' });
  res.writeHead(200, {
    ...baseHeaders,
    'content-type': 'text/event-stream; charset=utf-8',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  // Writing to a stream that has just closed raises an error event, and an error event nobody listens for stops the
  // whole server, and with it everyone's game. So: listen, and never write to a stream that is finished.
  const live = () => !res.writableEnded && !res.destroyed;
  res.on('error', () => undefined);
  const sink = {
    send: (text) => {
      if (live()) res.write(`data: ${text}\n\n`);
    },
    close: () => {
      if (live()) res.end();
    },
  };
  // The address carries a one-use ticket and never the seat token, so nothing that logs addresses learns a seat.
  const detach = rooms.attachTicket(url.searchParams.get('ticket'), sink);
  if (!detach) {
    res.write(`data: ${JSON.stringify({ type: 'retry' })}\n\n`);
    return res.end();
  }
  streams.set(address, open + 1);
  streamsOpen++;
  // A real message, not a comment: the page can see it, so it can tell a quiet game from a connection that died.
  const beat = setInterval(() => {
    if (live()) res.write('data: {"type":"ping"}\n\n');
  }, 10_000);
  req.on('close', () => {
    clearInterval(beat);
    detach();
    streamsOpen--;
    const left = (streams.get(address) ?? 1) - 1;
    if (left <= 0) streams.delete(address);
    else streams.set(address, left);
  });
}

async function api(req, res, url, address) {
  const now = Date.now();
  if (!apiLimit.allow(address, now) || !everyone.allow('all', now)) return json(res, 429, { error: 'Slow down a little.' });

  if (req.method === 'GET' && url.pathname === '/api/info') {
    return json(res, 200, { lan, public: isPublic, addresses: lan ? lanAddresses() : [], port });
  }
  if (req.method === 'GET' && url.pathname === '/api/events') return events(req, res, url, address);
  if (req.method !== 'POST') return json(res, 405, { error: 'Not allowed.' });

  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    if (error?.tooLarge) {
      // Answer first, then hang up, so the sender (and any proxy in between) gets a clear no rather than a dropped line.
      res.on('finish', () => req.destroy());
      return send(res, 413, JSON.stringify({ error: 'That request is too large.' }), { 'content-type': 'application/json; charset=utf-8', connection: 'close' });
    }
    return json(res, 400, { error: 'That request was not understood.' });
  }
  if (typeof body !== 'object' || body === null) return json(res, 400, { error: 'That request was not understood.' });

  switch (url.pathname) {
    case '/api/create':
    case '/api/join': {
      if (!joinLimit.allow(address, now)) return json(res, 429, { error: 'Too many tries. Wait a minute.' });
      const profile = cleanProfile(body.profile);
      if (!profile) return json(res, 400, { error: 'Pick a name (up to 16 characters) and an avatar.' });
      if (url.pathname === '/api/create') {
        if (!createLimit.allow(address, now)) return json(res, 429, { error: 'You have started a lot of games. Wait a few minutes.' });
        return json(res, 200, rooms.create(profile));
      }
      if (cleanRoomCode(body.code) === null) return json(res, 200, { ok: false, error: 'Room codes are 4 letters.' });
      // Guessing codes is how a stranger would find a game to join, so wrong guesses are counted, per person and
      // for the whole server, and slowed right down.
      if (!missLimit.has(address, now) || !missAll.has('all', now)) {
        return json(res, 429, { error: 'Too many wrong codes. Wait a minute and check the code with your friend.' });
      }
      const result = rooms.join(body.code, profile);
      if (!result.ok) {
        missLimit.allow(address, now);
        missAll.allow('all', now);
      }
      return json(res, 200, result);
    }
    case '/api/ticket':
      return json(res, 200, rooms.ticket(body.room, body.token));
    case '/api/act':
      return json(res, 200, rooms.act(body.room, body.token, body.action));
    case '/api/emote':
      return json(res, 200, rooms.emote(body.room, body.token, body.emote));
    case '/api/cheer':
      return json(res, 200, rooms.cheer(body.room, body.token, body.cheer));
    case '/api/ready':
      return json(res, 200, rooms.ready(body.room, body.token));
    case '/api/leave':
      return json(res, 200, rooms.leave(body.room, body.token));
    default:
      return json(res, 404, { error: 'Not found.' });
  }
}

/**
 * Once, on the first real request through the host's proxy, says how many proxies it saw. It counts. It never
 * writes down an address, so the log shows whether the settings fit the host without recording anyone.
 */
let shapeLogged = false;
function logProxyShape(req) {
  if (!isPublic || shapeLogged) return;
  shapeLogged = true;
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').filter((part) => part.trim() !== '').length;
  const named = ipConfig.header ? (addressKey(String(req.headers[ipConfig.header] ?? '')) ? 'present' : 'missing or not an address') : 'not set';
  console.log(`First request through the proxy: x-forwarded-for has ${forwarded} entries (trusting ${ipConfig.hops}); ${ipConfig.header ?? 'client address header'} is ${named}.`);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    // The host's health check. It says nothing about the game and it works whatever name the check uses.
    if (url.pathname === '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) {
      return send(res, 200, req.method === 'HEAD' ? undefined : 'ok', { 'content-type': 'text/plain; charset=utf-8' });
    }
    if (!hostAllowed(req.headers.host)) return send(res, 421, 'Misdirected request');
    if (isPublic && req.headers['x-forwarded-proto'] === 'https') res.setHeader('strict-transport-security', 'max-age=15552000');
    logProxyShape(req);
    const address = clientAddress(req.socket.remoteAddress, req.headers, ipConfig);
    if (url.pathname.startsWith('/api/')) {
      // Browsers label where a request came from. Anything that is not this page itself is refused.
      const site = req.headers['sec-fetch-site'];
      if (site && site !== 'same-origin' && site !== 'none') return json(res, 403, { error: 'Not allowed.' });
      const origin = req.headers.origin;
      if (origin && !originAllowed(origin, req.headers.host)) return json(res, 403, { error: 'Not allowed.' });
      return await api(req, res, url, address);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return await serveFile(req, res, url.pathname);
  } catch {
    if (!res.headersSent) send(res, 500, 'Something went wrong.');
    else res.end();
  }
});

if (isPublic) {
  // A small free instance cannot hold thousands of sockets. Past this, new connections wait or are refused.
  server.maxConnections = 600;
  // A proxy keeps connections open between requests. Close ours later than it closes its own, so it never
  // sends a request down a connection we have just shut.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 70_000;
} else {
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
}
server.listen(port, host, () => {
  if (isPublic) {
    console.log(`Dice & Lies is running for the internet on port ${port}.`);
    console.log(allowedHosts.length > 0 ? `Reachable by these names only: ${allowedHosts.join(', ')}` : 'No ALLOWED_HOSTS set, so any well-formed host name is accepted.');
    console.log(`Up to ${maxRooms} games (${maxRooms * 2} players) at once.`);
    console.log(`Client address: ${ipConfig.header ? `${ipConfig.header} header, then ` : ''}${ipConfig.hops > 0 ? `x-forwarded-for with ${ipConfig.hops} trusted proxies, then ` : ''}the connection.`);
    return;
  }
  console.log(`Dice & Lies is running at http://localhost:${port}  (press Ctrl+C to stop)`);
  if (lan) {
    console.log('\nLAN mode: other devices on your Wi-Fi can open the game at:');
    for (const address of lanAddresses()) console.log(`  ${address}`);
    console.log('Only use this on a network you trust. Anyone on it can open the page and join an open room.');
  } else {
    console.log('Only this computer can reach it. Use "npm run play:lan" to let your phone join.');
  }
});

const sweeper = setInterval(() => {
  rooms.sweep();
  const now = Date.now();
  for (const limiter of [apiLimit, joinLimit, createLimit, missLimit, everyone, missAll]) limiter.sweep(now);
}, 60_000);
sweeper.unref();

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    rooms.closeAll();
    server.close();
    process.exit(0);
  });
}
