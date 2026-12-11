/**
 * The 3D table: a felt table under a lamp, tumbling dice, a target chip, face-down cards and your
 * tolerance as a row of glasses. Everything is built from boxes and cylinders with small pixel
 * textures drawn in code, so there are no model or image files and nothing is downloaded.
 *
 * It only ever draws what `layout.snapshotOf` gives it, which comes from the same view as the rest
 * of the screen. Hidden dice are plain "?" cubes. The scene never decides anything about the game.
 */
import * as THREE from 'three';
import { Rng } from '../engine/rng';
import { avatarPixels } from '../ui/sprites';
import {
  DIE_REST_Y,
  DIE_SIZE,
  FACE_VALUES,
  GLASS_COUNT,
  TABLE,
  TOSS_MS,
  cardSpots,
  diceSpots,
  glassSpots,
  hiddenQuat,
  makeToss,
  restQuat,
  seedOf,
  tossPose,
  type Quat,
  type TableSnapshot,
  type Toss,
} from './layout';

export interface TableLabels {
  myName: string;
  oppName: string;
  /** Avatar number of the opponent, or undefined for the bot. */
  oppAvatar?: number;
}

export interface TableScene {
  update(snap: TableSnapshot, labels: TableLabels): void;
  resize(): void;
  dispose(): void;
}

export interface TableOptions {
  /** Skip every movement: dice, cards and glasses jump straight to where they belong. */
  reducedMotion: boolean;
  /** Called if the browser takes the graphics context away. The page then shows the plain table. */
  onLost: () => void;
}

const CREAM = '#f6ecd2';
const INK = '#160d1f';
const FELT = '#1d6a58';
const WOOD = '#8a5a34';
const WOOD_DARK = '#5c3a20';
const AMBER = '#f2a33a';
const CRANBERRY = '#e8456b';

/** Roughly how many page pixels one pixel of the 3D picture covers, so it matches the pixel art. */
const CSS_PER_PIXEL = 2;

// ------------------------------------------------------------------ small drawing helpers

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('No 2D canvas');
  g.imageSmoothingEnabled = false;
  return [c, g];
}

function texture(c: HTMLCanvasElement, opts: { crisp?: boolean; repeat?: [number, number] } = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (opts.crisp) {
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
  }
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  t.anisotropy = 4;
  return t;
}

const PIPS: number[][] = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
const QUESTION = ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'];

/** One face of a die: cream with chunky pips, or a "?" when we may not know. 16 by 16 so each pip is a few big pixels. */
function dieFace(value: number | null): HTMLCanvasElement {
  const [c, g] = canvas(16, 16);
  g.fillStyle = CREAM;
  g.fillRect(0, 0, 16, 16);
  g.fillStyle = '#dccfa8';
  g.fillRect(0, 15, 16, 1);
  g.fillRect(15, 0, 1, 16);
  if (value === null) {
    g.fillStyle = '#6a5a80';
    QUESTION.forEach((row, y) => {
      for (let x = 0; x < 5; x++) if (row[x] === '#') g.fillRect(3 + x * 2, 1 + y * 2, 2, 2);
    });
    return c;
  }
  for (const cell of PIPS[value] ?? []) {
    const cx = 4 + (cell % 3) * 4;
    const cy = 4 + Math.floor(cell / 3) * 4;
    g.fillStyle = value === 1 ? CRANBERRY : INK;
    if (value === 1) g.fillRect(5, 5, 5, 5);
    else g.fillRect(cx - 1, cy - 1, 3, 3);
  }
  return c;
}

function feltTile(): HTMLCanvasElement {
  const [c, g] = canvas(32, 32);
  g.fillStyle = FELT;
  g.fillRect(0, 0, 32, 32);
  const r = new Rng(7);
  for (let i = 0; i < 90; i++) {
    g.fillStyle = r.next() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.07)';
    g.fillRect(r.int(0, 31), r.int(0, 31), 1 + r.int(0, 1), 1);
  }
  return c;
}

function woodTile(): HTMLCanvasElement {
  const [c, g] = canvas(64, 16);
  g.fillStyle = WOOD;
  g.fillRect(0, 0, 64, 16);
  const r = new Rng(21);
  for (let y = 0; y < 16; y += 2) {
    g.fillStyle = r.next() > 0.5 ? 'rgba(0,0,0,0.13)' : 'rgba(255,220,170,0.08)';
    g.fillRect(0, y, 64, 1 + r.int(0, 1));
  }
  g.fillStyle = 'rgba(0,0,0,0.2)';
  for (let i = 0; i < 5; i++) g.fillRect(r.int(0, 60), r.int(0, 15), 3 + r.int(0, 6), 1);
  return c;
}

/** Chalk-line zones and the ring round the target, drawn once over the whole cloth. */
function zonesCanvas(): HTMLCanvasElement {
  const perUnit = 80;
  const w = Math.round(TABLE.halfW * 2 * perUnit);
  const h = Math.round(TABLE.halfD * 2 * perUnit);
  const [c, g] = canvas(w, h);
  g.strokeStyle = 'rgba(246,236,210,0.38)';
  g.lineWidth = 3;
  g.setLineDash([10, 8]);
  const x = TABLE.halfW - 0.6;
  const rect = (z0: number, z1: number) => g.strokeRect((TABLE.halfW - x) * perUnit, (z0 + TABLE.halfD) * perUnit, x * 2 * perUnit, (z1 - z0) * perUnit);
  rect(0.4, 1.8);
  rect(-1.8, -0.4);
  g.setLineDash([]);
  g.lineWidth = 4;
  g.beginPath();
  g.ellipse(w / 2, h / 2, 1.1 * perUnit, 1.1 * perUnit, 0, 0, Math.PI * 2);
  g.stroke();
  return c;
}

function blobShadow(): HTMLCanvasElement {
  const [c, g] = canvas(32, 32);
  const grad = g.createRadialGradient(16, 16, 2, 16, 16, 16);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return c;
}

function cardBack(): HTMLCanvasElement {
  const [c, g] = canvas(32, 44);
  g.fillStyle = INK;
  g.fillRect(0, 0, 32, 44);
  g.fillStyle = CRANBERRY;
  g.fillRect(2, 2, 28, 40);
  g.fillStyle = CREAM;
  g.fillRect(5, 5, 22, 34);
  g.fillStyle = CRANBERRY;
  g.fillRect(7, 7, 18, 30);
  g.fillStyle = CREAM;
  // A diamond in the middle, built from rows.
  for (let r = -10; r < 10; r += 2) {
    const half = 10 - Math.abs(r + 1);
    g.fillRect(16 - half, 22 + r, half * 2, 2);
  }
  return c;
}

function labelCanvas(text: string): HTMLCanvasElement {
  const [c, g] = canvas(64, 16);
  g.fillStyle = INK;
  g.fillRect(0, 0, 64, 16);
  g.fillStyle = WOOD_DARK;
  g.fillRect(1, 1, 62, 14);
  g.fillStyle = CREAM;
  g.font = '14px "Jersey 10", ui-monospace, monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text.slice(0, 10), 32, 9, 58);
  return c;
}

const DIGITS: Record<string, string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '###', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '..#', '..#', '..#'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
};

/** The target chip: red, with a dashed ring and the number in chunky hand-made digits that stay readable when small. */
function chipCanvas(target: number): HTMLCanvasElement {
  const [c, g] = canvas(32, 32);
  g.fillStyle = INK;
  g.beginPath();
  g.arc(16, 16, 16, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = CRANBERRY;
  g.beginPath();
  g.arc(16, 16, 14, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(246,236,210,0.7)';
  g.lineWidth = 1;
  g.setLineDash([2, 2]);
  g.beginPath();
  g.arc(16, 16, 13, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);
  const text = String(Math.max(0, Math.floor(target))).slice(0, 3);
  const k = text.length > 2 ? 2 : 3;
  const width = (text.length * 4 - 1) * k;
  const x0 = Math.round(16 - width / 2);
  const y0 = Math.round(16 - (5 * k) / 2);
  for (const [dx, dy, color] of [[1, 1, INK], [0, 0, CREAM]] as const) {
    g.fillStyle = color;
    [...text].forEach((ch, i) => {
      (DIGITS[ch] ?? DIGITS['0']).forEach((row, y) => {
        for (let x = 0; x < 3; x++) if (row[x] === '#') g.fillRect(x0 + i * 4 * k + x * k + dx, y0 + y * k + dy, k, k);
      });
    });
  }
  return c;
}

function standeeCanvas(avatar: number): HTMLCanvasElement {
  const { width, height, pixels } = avatarPixels(avatar);
  const k = 10;
  const [c, g] = canvas(width * k, height * k);
  for (const p of pixels) {
    g.fillStyle = p.color;
    g.fillRect(p.x * k, p.y * k, k, k);
  }
  return c;
}

// ------------------------------------------------------------------ the scene

interface DieRig {
  mesh: THREE.Mesh;
  shadow: THREE.Mesh;
  value: number | null;
  mats: THREE.MeshLambertMaterial[];
  toss: { toss: Toss; start: number } | null;
  rest: Quat;
  spot: { x: number; z: number };
}

interface Tween {
  start: number;
  ms: number;
  run: (u: number) => void;
  done?: () => void;
}

export async function createTable(host: HTMLCanvasElement, options: TableOptions): Promise<TableScene | null> {
  // Ask for the pixel font now, so names and the target number do not come out in a plain font.
  try {
    await document.fonts.load('30px "Jersey 10"');
  } catch {
    // The plain monospace fallback is fine.
  }

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: host, antialias: false, alpha: true, powerPreference: 'low-power' });
  } catch {
    return null;
  }
  if (!renderer.getContext()) return null;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 2, 0.1, 60);
  const lookAt = new THREE.Vector3(0, 0.45, 0.2);

  // ---- light: one warm lamp over the middle, a little purple bounce from the room
  scene.add(new THREE.HemisphereLight(0xfff0d8, 0xc0a0a8, 2.5));
  const lamp = new THREE.PointLight(0xffd9a0, 48, 0, 2);
  lamp.position.set(0, 4.3, 0.2);
  scene.add(lamp);

  const disposables: Array<{ dispose(): void }> = [];
  const keep = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  // ---- cloth, rim and the body of the table
  const feltMap = keep(texture(feltTile(), { repeat: [TABLE.halfW * 2 / 4, TABLE.halfD * 2 / 4] }));
  const cloth = new THREE.Mesh(keep(new THREE.PlaneGeometry(TABLE.halfW * 2, TABLE.halfD * 2)), keep(new THREE.MeshLambertMaterial({ map: feltMap })));
  cloth.rotation.x = -Math.PI / 2;
  scene.add(cloth);

  const zones = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(TABLE.halfW * 2, TABLE.halfD * 2)),
    keep(new THREE.MeshBasicMaterial({ map: keep(texture(zonesCanvas())), transparent: true, depthWrite: false })),
  );
  zones.rotation.x = -Math.PI / 2;
  zones.position.y = 0.004;
  scene.add(zones);

  const woodMap = keep(texture(woodTile(), { repeat: [4, 1] }));
  const woodMat = keep(new THREE.MeshLambertMaterial({ map: woodMap }));
  const woodDark = keep(new THREE.MeshLambertMaterial({ color: WOOD_DARK }));
  const rimH = 0.32;
  const rimPieces: Array<[number, number, number, number]> = [
    [0, -TABLE.halfD - TABLE.rim / 2, (TABLE.halfW + TABLE.rim) * 2, TABLE.rim],
    [0, TABLE.halfD + TABLE.rim / 2, (TABLE.halfW + TABLE.rim) * 2, TABLE.rim],
    [-TABLE.halfW - TABLE.rim / 2, 0, TABLE.rim, TABLE.halfD * 2],
    [TABLE.halfW + TABLE.rim / 2, 0, TABLE.rim, TABLE.halfD * 2],
  ];
  for (const [x, z, w, d] of rimPieces) {
    const m = new THREE.Mesh(keep(new THREE.BoxGeometry(w, rimH, d)), woodMat);
    m.position.set(x, rimH / 2 - 0.06, z);
    scene.add(m);
  }
  const body = new THREE.Mesh(keep(new THREE.BoxGeometry((TABLE.halfW + TABLE.rim) * 2 - 0.2, 1.4, (TABLE.halfD + TABLE.rim) * 2 - 0.2)), woodDark);
  body.position.y = -0.8;
  scene.add(body);

  // ---- target chip
  const chipTex = keep(texture(chipCanvas(0), { crisp: true }));
  const chipSide = keep(new THREE.MeshLambertMaterial({ color: CRANBERRY }));
  const chipFace = keep(new THREE.MeshLambertMaterial({ map: chipTex }));
  // The target chip leans toward you so its number reads over the dice in front of it.
  const CHIP_R = 0.72;
  const CHIP_TILT = 0.95;
  const CHIP_Y = CHIP_R * Math.sin(CHIP_TILT) + 0.1;
  const chip = new THREE.Group();
  const chipDisc = new THREE.Group();
  chipDisc.add(new THREE.Mesh(keep(new THREE.CylinderGeometry(CHIP_R, CHIP_R, 0.16, 28)), chipSide));
  // The number is a separate round sticker on top, so the picture is not turned sideways by the cylinder's own mapping.
  const sticker = new THREE.Mesh(keep(new THREE.CircleGeometry(CHIP_R, 28)), chipFace);
  sticker.rotation.x = -Math.PI / 2;
  sticker.position.y = 0.082;
  chipDisc.add(sticker);
  chipDisc.rotation.x = CHIP_TILT;
  chip.add(chipDisc);
  chip.position.set(0, CHIP_Y, -0.35);
  scene.add(chip);
  const chipShadow = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(1.9, 1.9)),
    keep(new THREE.MeshBasicMaterial({ map: keep(texture(blobShadow())), transparent: true, depthWrite: false })),
  );
  chipShadow.rotation.x = -Math.PI / 2;
  chipShadow.position.set(0, 0.01, -0.1);
  scene.add(chipShadow);

  // ---- dice
  const faceTex: Record<string, THREE.CanvasTexture> = {};
  const faceMat = (value: number | null): THREE.MeshLambertMaterial => {
    const key = String(value);
    faceTex[key] ??= keep(texture(dieFace(value), { crisp: true }));
    const m = new THREE.MeshLambertMaterial({ map: faceTex[key], polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    return keep(m);
  };
  const dieGeo = keep(new THREE.BoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE));
  const dieEdges = keep(new THREE.EdgesGeometry(dieGeo));
  const edgeMat = keep(new THREE.LineBasicMaterial({ color: INK }));
  const shadowMat = keep(new THREE.MeshBasicMaterial({ map: keep(texture(blobShadow())), transparent: true, depthWrite: false }));
  const shadowGeo = keep(new THREE.PlaneGeometry(1.25, 1.25));

  const rigs: Record<'me' | 'opp', DieRig[]> = { me: [], opp: [] };

  const dieMaterials = (value: number | null): THREE.MeshLambertMaterial[] =>
    FACE_VALUES.map((face) => faceMat(value === null ? null : face));

  function addDie(side: 'me' | 'opp'): DieRig {
    const mats = dieMaterials(null);
    const mesh = new THREE.Mesh(dieGeo, mats);
    mesh.add(new THREE.LineSegments(dieEdges, edgeMat));
    const shadow = new THREE.Mesh(shadowGeo, shadowMat.clone());
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.012;
    scene.add(mesh, shadow);
    const rig: DieRig = { mesh, shadow, value: null, mats, toss: null, rest: [0, 0, 0, 1], spot: { x: 0, z: side === 'me' ? 1.2 : -1.2 } };
    rigs[side].push(rig);
    return rig;
  }

  function removeDie(rig: DieRig) {
    scene.remove(rig.mesh, rig.shadow);
    (rig.shadow.material as THREE.Material).dispose();
  }

  function placeDie(rig: DieRig, pos: [number, number, number], q: Quat) {
    rig.mesh.position.set(pos[0], pos[1], pos[2]);
    rig.mesh.quaternion.set(q[0], q[1], q[2], q[3]);
    rig.shadow.position.set(pos[0], 0.012, pos[2]);
    const lift = pos[1] - DIE_REST_Y;
    const s = 1 + lift * 0.5;
    rig.shadow.scale.set(s, s, 1);
    (rig.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.25, 1 - lift * 0.45);
  }

  // ---- face-down cards and glasses
  const cardTex = keep(texture(cardBack(), { crisp: true }));
  const cardGeo = keep(new THREE.BoxGeometry(0.62, 0.025, 0.88));
  const cardEdge = keep(new THREE.MeshLambertMaterial({ color: CREAM }));
  const cardTop = keep(new THREE.MeshLambertMaterial({ map: cardTex }));
  const cardMats = [cardEdge, cardEdge, cardTop, cardEdge, cardEdge, cardEdge];
  const cards: Record<'me' | 'opp', THREE.Mesh[]> = { me: [], opp: [] };

  const glassGeo = keep(new THREE.CylinderGeometry(0.23, 0.17, 0.52, 10));
  const liquidGeo = keep(new THREE.CylinderGeometry(0.2, 0.157, 0.38, 10));
  const glassMat = keep(new THREE.MeshLambertMaterial({ color: 0xc9e6ff, transparent: true, opacity: 0.5, depthWrite: false }));
  const amberMat = keep(new THREE.MeshLambertMaterial({ color: AMBER, emissive: 0x3a1c00 }));
  const limitMat = keep(new THREE.MeshLambertMaterial({ color: 0xff6b5e, emissive: 0x4a0a08 }));
  const coasterGeo = keep(new THREE.CylinderGeometry(0.34, 0.34, 0.02, 14));
  const coasterMat = keep(new THREE.MeshLambertMaterial({ color: AMBER }));

  interface GlassRig {
    group: THREE.Group;
    liquid: THREE.Mesh;
    coaster: THREE.Mesh;
    drunk: boolean;
  }
  const glasses: Record<'me' | 'opp', GlassRig[]> = { me: [], opp: [] };
  for (const side of ['me', 'opp'] as const) {
    glassSpots(side).forEach((p, i) => {
      const group = new THREE.Group();
      group.position.set(p[0], 0, p[2]);
      const body = new THREE.Mesh(glassGeo, glassMat);
      body.position.y = 0.26;
      const liquid = new THREE.Mesh(liquidGeo, i === GLASS_COUNT - 1 ? limitMat : amberMat);
      liquid.position.y = 0.2;
      const coaster = new THREE.Mesh(coasterGeo, coasterMat);
      coaster.position.set(p[0], 0.011, p[2]);
      group.add(liquid, body);
      scene.add(group, coaster);
      glasses[side].push({ group, liquid, coaster, drunk: false });
    });
  }

  // ---- the opponent, as a cardboard cut-out at the far end, and a plate for each side
  let standee: THREE.Mesh | null = null;
  let standeeFor: number | null = null;
  const plates: Record<'me' | 'opp', THREE.Mesh | null> = { me: null, opp: null };
  const plateNames: Record<'me' | 'opp', string> = { me: '', opp: '' };

  function setStandee(avatar: number) {
    if (standeeFor === avatar) return;
    standeeFor = avatar;
    if (standee) {
      scene.remove(standee);
      (standee.material as THREE.MeshBasicMaterial).map?.dispose();
      (standee.material as THREE.Material).dispose();
    }
    const m = new THREE.MeshBasicMaterial({ map: texture(standeeCanvas(avatar), { crisp: true }), transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, color: 0xe0d8e8 });
    standee = new THREE.Mesh(keep(new THREE.PlaneGeometry(1.9, 1.9)), m);
    standee.position.set(0, 1.18, -TABLE.halfD - TABLE.rim / 2 + 0.02);
    scene.add(standee);
  }
  const standBase = new THREE.Mesh(keep(new THREE.BoxGeometry(1.5, 0.14, 0.34)), woodMat);
  standBase.position.set(0, 0.24, -TABLE.halfD - TABLE.rim / 2 + 0.02);
  scene.add(standBase);

  function setPlate(side: 'me' | 'opp', name: string) {
    if (plateNames[side] === name && plates[side]) return;
    plateNames[side] = name;
    plates[side]?.removeFromParent();
    const mat = new THREE.MeshBasicMaterial({ map: texture(labelCanvas(name), { crisp: true }) });
    const m = new THREE.Mesh(keep(new THREE.PlaneGeometry(1.9, 0.475)), mat);
    // Tilted back so it reads from where the camera sits.
    m.rotation.x = -0.9;
    m.position.set(0, 0.34, side === 'opp' ? -TABLE.halfD - 0.1 : TABLE.halfD + TABLE.rim - 0.1);
    plates[side] = m;
    scene.add(m);
  }

  // ---- movement
  const tweens: Tween[] = [];
  let needsDraw = true;
  let raf = 0;
  let disposed = false;
  let lastSnap: TableSnapshot | null = null;
  let lastRound = -1;
  let lastTarget = -1;
  let chipPop = -1000;
  const now = () => performance.now();

  function tween(ms: number, run: (u: number) => void, done?: () => void) {
    if (options.reducedMotion) {
      run(1);
      done?.();
      needsDraw = true;
      return;
    }
    tweens.push({ start: now(), ms, run, done });
    schedule();
  }

  function schedule() {
    if (raf || disposed) return;
    raf = requestAnimationFrame(frame);
  }

  // Camera sits a little off to one side of straight on, and drifts a touch with the pointer.
  let aimX = 0;
  let aimY = 0;
  let camX = 0;
  let camY = 0;
  const pointer = (e: PointerEvent) => {
    const r = host.getBoundingClientRect();
    aimX = ((e.clientX - r.left) / r.width - 0.5) * 2;
    aimY = ((e.clientY - r.top) / r.height - 0.5) * 2;
    if (!options.reducedMotion) schedule();
  };
  const leave = () => {
    aimX = 0;
    aimY = 0;
    if (!options.reducedMotion) schedule();
  };
  host.addEventListener('pointermove', pointer);
  host.addEventListener('pointerleave', leave);

  function placeCamera() {
    const aspect = camera.aspect;
    const vfov = (camera.fov * Math.PI) / 180;
    const el = 0.74 + camY * -0.05;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    const needW = (TABLE.halfW + TABLE.rim + 0.25) / Math.tan(hfov / 2);
    const needD = ((TABLE.halfD + TABLE.rim) * Math.sin(el) + 1.2) / Math.tan(vfov / 2);
    const dist = Math.max(needW, needD);
    const yaw = camX * 0.12;
    camera.position.set(Math.sin(yaw) * Math.cos(el) * dist, Math.sin(el) * dist, lookAt.z + Math.cos(yaw) * Math.cos(el) * dist);
    camera.lookAt(lookAt);
  }

  function frame() {
    raf = 0;
    if (disposed) return;
    const t = now();
    let busy = false;

    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      const u = Math.min(1, (t - tw.start) / tw.ms);
      tw.run(u);
      if (u >= 1) {
        tweens.splice(i, 1);
        tw.done?.();
      } else busy = true;
    }

    for (const side of ['me', 'opp'] as const) {
      for (const rig of rigs[side]) {
        if (!rig.toss) continue;
        const ms = t - rig.toss.start;
        const pose = tossPose(rig.toss.toss, ms);
        placeDie(rig, pose.pos, pose.quat);
        if (ms >= TOSS_MS) rig.toss = null;
        else busy = true;
      }
    }

    const pop = (t - chipPop) / 450;
    if (pop < 1) {
      // Drops in from above with a small overshoot.
      const c1 = 1.9;
      const back = 1 + (c1 + 1) * Math.pow(pop - 1, 3) + c1 * Math.pow(pop - 1, 2);
      chip.scale.setScalar(Math.max(0.2, back));
      chip.position.y = CHIP_Y + (1 - pop) * (1 - pop) * 0.9;
      busy = true;
    } else {
      chip.scale.setScalar(1);
      chip.position.y = CHIP_Y;
    }

    const dx = aimX - camX;
    const dy = aimY - camY;
    if (Math.abs(dx) > 0.002 || Math.abs(dy) > 0.002) {
      camX += dx * 0.12;
      camY += dy * 0.12;
      busy = true;
    }

    placeCamera();
    renderer.render(scene, camera);
    needsDraw = false;
    if (busy) schedule();
  }

  function draw() {
    needsDraw = true;
    schedule();
  }

  // ---- keeping the scene in step with the game
  function showDie(rig: DieRig, value: number | null, round: number, index: number, side: 'me' | 'opp', yaw: number) {
    rig.value = value;
    const mats = dieMaterials(value);
    rig.mats = mats;
    rig.mesh.material = mats;
    rig.rest = value === null ? hiddenQuat(round, index, side, yaw) : restQuat(value, yaw);
  }

  function toss(rig: DieRig, side: 'me' | 'opp', index: number, round: number, from: [number, number]) {
    const seed = seedOf(round, index, side === 'me' ? 5 : 6, rig.value ?? 0);
    if (options.reducedMotion) {
      placeDie(rig, [rig.spot.x, DIE_REST_Y, rig.spot.z], rig.rest);
      return;
    }
    rig.toss = { toss: makeToss(from, [rig.spot.x, rig.spot.z], rig.rest, seed), start: now() };
    schedule();
  }

  function syncDice(side: 'me' | 'opp', values: Array<number | null>, round: number, fresh: boolean) {
    const list = rigs[side];
    while (list.length > values.length) removeDie(list.pop() as DieRig);
    const spots = diceSpots(values.length, side, round);
    values.forEach((value, i) => {
      const isNew = i >= list.length;
      const rig = isNew ? addDie(side) : list[i];
      const spot = spots[i];
      const changed = isNew || fresh || rig.value !== value;
      rig.spot = { x: spot.x, z: spot.z };
      if (!changed) {
        // A new spot (the number of dice changed) moves the die without a toss.
        if (!rig.toss) placeDie(rig, [spot.x, DIE_REST_Y, spot.z], rig.rest);
        return;
      }
      showDie(rig, value, round, i, side, spot.yaw);
      const handX = spot.x * 0.5;
      toss(rig, side, i, round, [handX, side === 'me' ? TABLE.halfD + 1.2 : -TABLE.halfD - 1.2]);
    });
  }

  function syncCards(side: 'me' | 'opp', count: number) {
    const list = cards[side];
    const spots = cardSpots(count, side);
    while (list.length > spots.length) list.pop()?.removeFromParent();
    spots.forEach((spot, i) => {
      let card = list[i];
      const isNew = !card;
      if (!card) {
        card = new THREE.Mesh(cardGeo, cardMats);
        list.push(card);
        scene.add(card);
      }
      card.rotation.y = spot.yaw;
      card.position.x = spot.x;
      card.position.z = spot.z;
      if (isNew) {
        const c = card;
        tween(260, (u) => (c.position.y = spot.y + (1 - u) * (1 - u) * 0.9));
      } else card.position.y = spot.y;
    });
  }

  function syncGlasses(side: 'me' | 'opp', losses: number) {
    glasses[side].forEach((g, i) => {
      const drunk = i < losses;
      const dir = side === 'me' ? -1 : 1;
      g.coaster.visible = i === Math.min(losses, GLASS_COUNT - 1) && losses < GLASS_COUNT;
      if (drunk === g.drunk) return;
      g.drunk = drunk;
      if (drunk) {
        // The glass is knocked back and ends up lying on its side, empty.
        tween(380, (u) => {
          g.group.rotation.z = dir * (Math.PI / 2) * u;
          g.group.position.y = 0.23 * u;
          g.liquid.visible = u < 0.4;
        });
      } else {
        g.group.rotation.z = 0;
        g.group.position.y = 0;
        g.liquid.visible = true;
      }
    });
  }

  function update(snap: TableSnapshot, labels: TableLabels) {
    const newRound = snap.round !== lastRound;
    const firstDraw = lastSnap === null;
    syncDice('opp', snap.opp.dice, snap.round, newRound);
    syncDice('me', snap.me.dice, snap.round, newRound);
    syncCards('me', snap.me.faceDown);
    syncCards('opp', snap.opp.faceDown);
    syncGlasses('me', snap.me.losses);
    syncGlasses('opp', snap.opp.losses);
    if (snap.target !== lastTarget) {
      chipTex.image = chipCanvas(snap.target);
      chipTex.needsUpdate = true;
      lastTarget = snap.target;
      chipPop = options.reducedMotion || firstDraw ? -1000 : now();
    }
    setStandee(labels.oppAvatar ?? 3);
    setPlate('me', labels.myName);
    lastRound = snap.round;
    lastSnap = snap;
    draw();
  }

  function resize() {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // A coarse picture on purpose: one pixel of it is about as big as one pixel of the page's pixel art.
    const k = Math.max(1, CSS_PER_PIXEL / Math.max(1, dpr * 0.6));
    renderer.setPixelRatio(1);
    renderer.setSize(Math.max(80, Math.round(w / k)), Math.max(60, Math.round(h / k)), false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    draw();
  }

  const lost = (e: Event) => {
    e.preventDefault();
    options.onLost();
  };
  host.addEventListener('webglcontextlost', lost);

  resize();

  return {
    update,
    resize,
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      host.removeEventListener('pointermove', pointer);
      host.removeEventListener('pointerleave', leave);
      host.removeEventListener('webglcontextlost', lost);
      for (const side of ['me', 'opp'] as const) rigs[side].forEach((r) => (r.shadow.material as THREE.Material).dispose());
      for (const d of disposables) d.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
