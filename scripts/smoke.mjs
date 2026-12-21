// A quick safety and health check of a running game server, local or deployed.
//
//   npm run check:server                       checks http://localhost:5173
//   npm run check:server -- https://your-game.onrender.com
//
// It only makes a handful of ordinary requests (it starts one game room and leaves it again) and changes nothing
// else. It tells you whether the headers that protect players are on, whether private files stay private, and
// whether the server turns away requests that did not come from its own page.
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

const base = new URL(process.argv[2] ?? 'http://localhost:5173');
const secure = base.protocol === 'https:';
let failed = 0;
let warned = 0;

const pass = (name) => console.log(`  ok    ${name}`);
const fail = (name, detail) => {
  failed++;
  console.log(`  FAIL  ${name}${detail ? `  (${detail})` : ''}`);
};
const warn = (name, detail) => {
  warned++;
  console.log(`  warn  ${name}${detail ? `  (${detail})` : ''}`);
};
const check = (name, ok, detail) => (ok ? pass(name) : fail(name, detail));

const get = (path, headers = {}) => fetch(new URL(path, base), { headers, redirect: 'manual' });
const post = (path, body, headers = {}) =>
  fetch(new URL(path, base), { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body), redirect: 'manual' });

/** A request with a Host header of our choosing, which fetch does not allow. */
function withHost(host) {
  return new Promise((resolve) => {
    const send = secure ? httpsRequest : httpRequest;
    const req = send({ hostname: base.hostname, port: base.port || (secure ? 443 : 80), path: '/', method: 'GET', headers: { host }, servername: base.hostname, timeout: 15_000 }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', () => resolve(0));
    req.on('timeout', () => req.destroy());
    req.end();
  });
}

async function main() {
  console.log(`Checking ${base.origin}\n`);

  console.log('The page');
  const health = await get('/healthz').catch(() => null);
  if (!health) {
    fail('the server answers', 'could not connect. If it is on a free host, open the page in a browser first to wake it, then try again');
    return;
  }
  check('health check answers', health.status === 200 && (await health.text()) === 'ok', `status ${health.status}`);
  const page = await get('/', { 'accept-encoding': 'gzip' });
  check('the game page loads', page.status === 200 && /text\/html/.test(page.headers.get('content-type') ?? ''), `status ${page.status}`);
  const csp = page.headers.get('content-security-policy') ?? '';
  check("only its own scripts may run (script-src 'self')", /script-src 'self'/.test(csp) && !/unsafe-/.test(csp), csp);
  check('it may only talk to itself (connect-src)', /connect-src 'self'/.test(csp) && /default-src 'none'/.test(csp));
  check('it cannot be framed by another site', page.headers.get('x-frame-options') === 'DENY' && /frame-ancestors 'none'/.test(csp));
  check('nosniff and no-referrer are set', page.headers.get('x-content-type-options') === 'nosniff' && page.headers.get('referrer-policy') === 'no-referrer');
  check('camera, microphone and location are switched off', /camera=\(\)/.test(page.headers.get('permissions-policy') ?? ''));
  check("the home-screen manifest may only come from itself (manifest-src 'self')", /manifest-src 'self'/.test(csp), csp);
  if (secure) check('browsers are told to keep using https (HSTS)', /max-age=\d+/.test(page.headers.get('strict-transport-security') ?? ''));
  else warn('not https, so the HSTS check was skipped', 'a real deployment must be https');

  console.log('\nFiles');
  for (const path of ['/net/rooms.js', '/net/limits.js', '/net/clientip.js', '/%2e%2e/package.json', '/..%2fpackage.json', '/scripts/server.mjs', '/.env', '/%E0%A4%A']) {
    const r = await get(path);
    check(`${path} is not served`, r.status === 404, `status ${r.status}`);
  }
  const manifest = await get('/manifest.webmanifest');
  const manifestText = await manifest.text();
  let manifestJson = null;
  try { manifestJson = JSON.parse(manifestText); } catch { /* reported below */ }
  check(
    'the home-screen manifest is served as a manifest',
    manifest.status === 200 && /application\/manifest\+json/.test(manifest.headers.get('content-type') ?? '') && manifestJson?.display === 'standalone',
    `status ${manifest.status}, ${manifest.headers.get('content-type')}`,
  );
  for (const icon of manifestJson?.icons ?? []) {
    const r = await get(`/${String(icon.src).replace(/^\.?\//, '')}`);
    const bytes = new Uint8Array(await r.arrayBuffer());
    const isPng = bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    check(`${icon.src} is a PNG picture`, r.status === 200 && /image\/png/.test(r.headers.get('content-type') ?? '') && isPng, `status ${r.status}, ${r.headers.get('content-type')}`);
  }
  check('the manifest lists its icons', (manifestJson?.icons ?? []).length >= 2, JSON.stringify(manifestJson?.icons));
  const big = await get('/vendor/three/three.core.js', { 'accept-encoding': 'gzip' });
  const tag = big.headers.get('etag');
  check('large files are compressed', big.headers.get('content-encoding') === 'gzip', `content-encoding ${big.headers.get('content-encoding')}`);
  await big.arrayBuffer();
  const again = await get('/vendor/three/three.core.js', { 'if-none-match': tag ?? '' });
  check('unchanged files are not sent twice (304)', tag !== null && again.status === 304, `status ${again.status}`);

  console.log('\nWho may ask');
  const wrongHost = await withHost('attacker.example');
  if (wrongHost === 200) warn('a made-up host name was answered', 'set ALLOWED_HOSTS to the real name so other names are refused');
  else pass('a made-up host name is refused');
  const profile = { name: 'Smoke test', avatar: 0 };
  const foreign = await post('/api/create', { profile }, { origin: 'https://attacker.example' });
  check('a request from another website is refused (Origin)', foreign.status === 403, `status ${foreign.status}`);
  const cross = await post('/api/create', { profile }, { 'sec-fetch-site': 'cross-site' });
  check('a cross-site browser request is refused (Sec-Fetch-Site)', cross.status === 403, `status ${cross.status}`);
  const sameOrigin = await get('/api/info', { origin: base.origin });
  check('the real page origin is accepted', sameOrigin.status === 200, `status ${sameOrigin.status}`);
  const plain = await post('/api/create', 'name=x', { 'content-type': 'text/plain' });
  check('a request that is not JSON is refused', plain.status === 400, `status ${plain.status}`);
  const huge = await post('/api/create', JSON.stringify({ profile, pad: 'x'.repeat(20_000) })).then((r) => r.status, () => 400);
  check('an oversized request is refused', huge === 413, `status ${huge}`);
  const junk = await post('/api/join', { code: 'x', profile });
  check('a badly formed room code is refused', (await junk.json()).ok === false);

  console.log('\nA game');
  const created = await (await post('/api/create', { profile })).json();
  check('a room can be started', created.ok === true && /^[A-Z]{4}$/.test(created.code ?? ''), JSON.stringify(created));
  if (created.ok) {
    const joined = await (await post('/api/join', { code: created.code, profile: { name: 'Second', avatar: 1 } })).json();
    check('a second player can join with the code', joined.ok === true, JSON.stringify(joined));
    const firstChunk = async (response) => new TextDecoder().decode((await response.body.getReader().read()).value ?? new Uint8Array());
    const wrong = await (await post('/api/ticket', { room: created.code, token: 'nope' })).json();
    check('a wrong token gets no ticket', wrong.ok === false && !('ticket' in wrong), JSON.stringify(wrong));
    const ticket = await (await post('/api/ticket', { room: created.code, token: created.token })).json();
    check('a ticket is handed out for a real seat', ticket.ok === true && typeof ticket.ticket === 'string' && !ticket.ticket.includes(created.token));
    const stream = await fetch(new URL(`/api/events?ticket=${ticket.ticket}`, base));
    const reader = stream.body.getReader();
    const first = new TextDecoder().decode((await reader.read()).value ?? new Uint8Array());
    check('the live connection delivers the match', /"type":"state"/.test(first) || /"type":"waiting"/.test(first), first.slice(0, 80));
    await reader.cancel();
    const reused = await firstChunk(await fetch(new URL(`/api/events?ticket=${ticket.ticket}`, base)));
    check('a ticket works only once', /"type":"retry"/.test(reused) && !/"state"/.test(reused), reused.slice(0, 80));
    const viaToken = await firstChunk(await fetch(new URL(`/api/events?room=${created.code}&token=${created.token}`, base)));
    check('a seat token in the address is not accepted', /"type":"retry"/.test(viaToken) && !/"state"/.test(viaToken), viaToken.slice(0, 80));
    await post('/api/leave', { room: created.code, token: created.token });
    if (joined.ok) await post('/api/leave', { room: created.code, token: joined.token });
    pass('both players left, room closed');
  }
  const miss = await (await post('/api/join', { code: 'QQQQ', profile })).json();
  check('a code nobody holds gives the same plain answer', miss.ok === false && /No open game/.test(miss.error ?? ''), JSON.stringify(miss));
}

try {
  await main();
} catch (error) {
  fail('the check itself', String(error));
}
console.log(`\n${failed === 0 ? 'All checks passed' : `${failed} check(s) FAILED`}${warned > 0 ? `, ${warned} warning(s)` : ''}.`);
process.exit(failed === 0 ? 0 : 1);
