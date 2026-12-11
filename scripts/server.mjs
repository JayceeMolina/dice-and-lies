// The game server: serves the game and runs two-player rooms. No packages, only Node itself.
//
//   npm run play       this computer only (127.0.0.1). You can play the bot, or two browser tabs against each other.
//   npm run play:lan   also reachable from other devices on your Wi-Fi (for your phone). Anyone on that
//                      network could open the page, so only use it on a network you trust.
//
// The rules live in the engine and the server is the only place a match runs. Browsers send their moves,
// the server checks them, and each player only ever gets their own view of the match.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const { Rooms } = await import('../dist/net/rooms.js');
const { cleanProfile, cleanRoomCode } = await import('../dist/net/protocol.js');
const { RateLimiter } = await import('../dist/net/limits.js');

const lan = process.argv.includes('--lan');
const host = lan ? '0.0.0.0' : '127.0.0.1';
const port = Number(process.env.PORT) || 5173;

const rooms = new Rooms();
const apiLimit = new RateLimiter(240, 60_000);
const joinLimit = new RateLimiter(12, 60_000);
const streams = new Map(); // address -> open event streams
const MAX_STREAMS_PER_ADDRESS = 8;
const MAX_BODY = 4096;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
};
/** Files in dist/ that the browser never needs. The page cannot ask for them. */
const PRIVATE_FILES = new Set(['/net/rooms.js', '/net/limits.js']);

const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const baseHeaders = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'cache-control': 'no-store',
};

/**
 * Only answer requests addressed to this computer by name or number. This stops a web page on the
 * internet from using your browser to talk to the game (DNS rebinding).
 */
function hostAllowed(header) {
  if (typeof header !== 'string') return false;
  const name = header.startsWith('[') ? header.slice(0, header.indexOf(']') + 1) : header.split(':')[0];
  if (name === 'localhost' || name === '[::1]' || name.endsWith('.local')) return true;
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(name);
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
        reject(new Error('too large'));
        req.destroy();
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

async function serveFile(req, res, pathname) {
  const path = normalize(decodeURIComponent(pathname));
  const target = path.endsWith('/') || path.endsWith('\\') ? join(path, 'index.html') : path;
  const file = join(dist, target);
  const type = TYPES[extname(file)];
  if (!file.startsWith(dist) || !type || PRIVATE_FILES.has(target.replaceAll('\\', '/'))) {
    return send(res, 404, 'Not found');
  }
  try {
    const body = await readFile(file);
    send(res, 200, body, { 'content-type': type, ...(type.startsWith('text/html') ? { 'content-security-policy': CSP } : {}) });
  } catch {
    send(res, 404, 'Not found');
  }
}

function events(req, res, url, address) {
  const open = streams.get(address) ?? 0;
  if (open >= MAX_STREAMS_PER_ADDRESS) return json(res, 429, { error: 'Too many open connections.' });
  res.writeHead(200, {
    ...baseHeaders,
    'content-type': 'text/event-stream; charset=utf-8',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  const sink = {
    send: (text) => res.write(`data: ${text}\n\n`),
    close: () => res.end(),
  };
  const detach = rooms.attach(url.searchParams.get('room'), url.searchParams.get('token'), sink);
  if (!detach) {
    res.write(`data: ${JSON.stringify({ type: 'closed', reason: 'This game is no longer available.' })}\n\n`);
    return res.end();
  }
  streams.set(address, open + 1);
  const beat = setInterval(() => res.write(': keep-alive\n\n'), 15_000);
  req.on('close', () => {
    clearInterval(beat);
    detach();
    const left = (streams.get(address) ?? 1) - 1;
    if (left <= 0) streams.delete(address);
    else streams.set(address, left);
  });
}

async function api(req, res, url, address) {
  const now = Date.now();
  if (!apiLimit.allow(address, now)) return json(res, 429, { error: 'Slow down a little.' });

  if (req.method === 'GET' && url.pathname === '/api/info') {
    return json(res, 200, { lan, addresses: lan ? lanAddresses() : [], port });
  }
  if (req.method === 'GET' && url.pathname === '/api/events') return events(req, res, url, address);
  if (req.method !== 'POST') return json(res, 405, { error: 'Not allowed.' });

  let body;
  try {
    body = await readJson(req);
  } catch {
    return json(res, 400, { error: 'That request was not understood.' });
  }
  if (typeof body !== 'object' || body === null) return json(res, 400, { error: 'That request was not understood.' });

  switch (url.pathname) {
    case '/api/create':
    case '/api/join': {
      if (!joinLimit.allow(address, now)) return json(res, 429, { error: 'Too many tries. Wait a minute.' });
      const profile = cleanProfile(body.profile);
      if (!profile) return json(res, 400, { error: 'Pick a name (up to 16 characters) and an avatar.' });
      if (url.pathname === '/api/create') return json(res, 200, rooms.create(profile));
      if (cleanRoomCode(body.code) === null) return json(res, 200, { ok: false, error: 'Room codes are 4 letters.' });
      return json(res, 200, rooms.join(body.code, profile));
    }
    case '/api/act':
      return json(res, 200, rooms.act(body.room, body.token, body.action));
    case '/api/ready':
      return json(res, 200, rooms.ready(body.room, body.token));
    case '/api/leave':
      return json(res, 200, rooms.leave(body.room, body.token));
    default:
      return json(res, 404, { error: 'Not found.' });
  }
}

const server = createServer(async (req, res) => {
  try {
    if (!hostAllowed(req.headers.host)) return send(res, 421, 'Misdirected request');
    const url = new URL(req.url ?? '/', 'http://localhost');
    const address = req.socket.remoteAddress ?? 'unknown';
    if (url.pathname.startsWith('/api/')) {
      // Browsers label where a request came from. Anything that is not this page itself is refused.
      const site = req.headers['sec-fetch-site'];
      if (site && site !== 'same-origin' && site !== 'none') return json(res, 403, { error: 'Not allowed.' });
      const origin = req.headers.origin;
      if (origin && origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'Not allowed.' });
      return await api(req, res, url, address);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return await serveFile(req, res, url.pathname);
  } catch {
    if (!res.headersSent) send(res, 500, 'Something went wrong.');
    else res.end();
  }
});

server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.listen(port, host, () => {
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
  apiLimit.sweep(now);
  joinLimit.sweep(now);
}, 60_000);
sweeper.unref();

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    rooms.closeAll();
    server.close();
    process.exit(0);
  });
}
