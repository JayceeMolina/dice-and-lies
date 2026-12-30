/**
 * The 3D bar table, seen from your seat: felt table under two lamps, a bar behind your opponent, tumbling
 * dice, cards that fly in and flip, a row of glasses for each player's tolerance, and hands that roll,
 * place cards and drink. Everything is built from boxes and cylinders with small pixel textures drawn in
 * code, so there are no model or image files and nothing is downloaded.
 *
 * It only ever draws what `layout.snapshotOf` and `layout.eventsOf` give it, which come from the same
 * view as the rest of the screen. Hidden dice are plain "?" cubes. The scene never decides anything about
 * the game, it only shows it.
 */
import * as THREE from 'three';
import type { CardCategory, CardName } from '../engine/types';
import type { CheerPhase } from '../net/cheer';
import { EMOTES, bubbleOf, type EmoteId, type EmoteMood, type EmoteSlot } from '../net/emotes';
import { avatarColors } from '../ui/sprites';
import { buildBar } from './bar';
import { bodyMove, emoteFrame, lowerAt, type EmoteRun } from './emotes';
import { CLINK_AT, CLINK_POINT, HOLD_AT, TOAST_MS, toastPose } from './cheer';
import { createHand, type HandRig } from './hands';
import { createPuffs } from './puffs';
import { FLICK_AT, MOUTH, smokeLook } from './smoke';
import {
  CAMERA,
  CARD_H,
  CARD_W,
  DIE_REST_Y,
  DIE_SIZE,
  DRINK_MS,
  drinkAt,
  shotMs,
  FACE_VALUES,
  GLASS,
  GLASS_COUNT,
  HOVER_IN_MS,
  PILE_MAX,
  RETURN_GAP_MS,
  RETURN_MS,
  RETURN_REDUCED_MS,
  returnPose,
  PLACE_MS,
  PLAY_MS,
  TABLE,
  THROW_MS,
  THROW_RELEASE_MS,
  FLINCH_MS,
  HOP_MS,
  KO_AT_MS,
  cardSpots,
  carryHand,
  diceSpots,
  drinkPose,
  faintAmount,
  fallAngle,
  LEAN_TILT,
  LEAN_X,
  glassSpots,
  leanAt,
  handRest,
  SHOULDER_ME,
  SHOULDER_OPP,
  flinchX,
  hiddenQuat,
  hopLift,
  impactLive,
  impactOffset,
  inPalm,
  landsAt,
  makeFlip,
  makeToss,
  mixPose,
  seatPose,
  marksMask,
  pileSpot,
  placePose,
  playPose,
  restQuat,
  seedOf,
  throwFrom,
  throwHand,
  tossMs,
  tossPose,
  type CardPose,
  type HandPose,
  type PlayEvent,
  type Quat,
  type TableEvents,
  type TableSnapshot,
  type Toss,
  type Vec3,
} from './layout';
import {
  AMBER,
  CRANBERRY,
  CREAM,
  WOOD_DARK,
  blobShadow,
  cardBack,
  cardFront,
  chipCanvas,
  dieFace,
  feltTile,
  lidCanvas,
  pickRingCanvas,
  ringCanvas,
  standeeCanvas,
  starCanvas,
  texture,
  vignetteCanvas,
  woodTile,
  zonesCanvas,
} from './textures';
import { bufferSize, easeShare, framesOf } from './pixels';

export interface TableLabels {
  myName: string;
  oppName: string;
  /** Avatar numbers. Undefined for the bot (opponent) or a guest (you). */
  myAvatar?: number;
  oppAvatar?: number;
}

/** What the player can click on one side's dice, and what they have clicked. */
export interface Picker {
  enabled: boolean[];
  selected: number[];
  onPick(index: number): void;
}

export interface Pickers {
  me?: Picker;
  opp?: Picker;
}

export interface TableInput {
  snap: TableSnapshot;
  labels: TableLabels;
  events: TableEvents;
  pickers: Pickers;
  /** The gesture each side is making. A side that is hidden (muted) is null. */
  emotes: Record<'me' | 'opp', EmoteSlot | null>;
  /** The toast going on, with `from` the side that raised a glass. Null when there is none. */
  cheer: { n: number; from: 'me' | 'opp'; phase: CheerPhase } | null;
}

export interface TableScene {
  update(input: TableInput): void;
  /** The place on the page a card was clicked, so it can fly from there when it is played. */
  noteCardOrigin(card: CardName, clientX: number, clientY: number): void;
  /** True when neither of your hands is busy with the game (throwing dice, carrying a card, lifting a glass). */
  handsFree(): boolean;
  /** True when your main hand is free, which is all a toast needs (it is the hand that holds the glass). */
  mainFree(): boolean;
  resize(): void;
  dispose(): void;
}

export interface TableOptions {
  /** Skip every movement: dice, cards and glasses jump straight to where they belong. */
  reducedMotion: boolean;
  /** Called if the browser takes the graphics context away. The page then shows the plain table. */
  onLost: () => void;
  /** A short caption for a card that was just played. It is only for show, the feed says the same in words. */
  onToast: (text: string, category: CardCategory, side: 'me' | 'opp') => void;
  /** Words in a bubble over a player: a body gesture's, or "Cheers!". */
  onBubble: (side: 'me' | 'opp', text: string, mood: EmoteMood, ms: number) => void;
  /** Something happened that has a sound: the lighter's flick, the glasses touching. */
  onBeat: (beat: 'flick' | 'clink', side: 'me' | 'opp') => void;
  /** Your raised glass was put down because the game needed your hand. The page takes the offer back. */
  onToastLost: (side: 'me' | 'opp', n: number) => void;
  /** A gesture is no longer being shown: it ran its time, was lowered, or the game needed the hands. */
  onEmoteEnd: (side: 'me' | 'opp', n: number) => void;
}

const FRAME_MS = 1000 / 30;
/** How long a face-down card takes to turn over when the round is scored. */
const CARD_FLIP_MS = 640;

const STANDEE_Z = -3.25;
const STANDEE_SIZE = 2.7;
const STANDEE_Y = 0.22;

type Side = 'me' | 'opp';
const SIDES: Side[] = ['me', 'opp'];
const other = (s: Side): Side => (s === 'me' ? 'opp' : 'me');

// ------------------------------------------------------------------ the scene

interface DieAnim {
  start: number;
  toss: Toss;
  /** Present while the hand still holds the die. */
  carry: { side: Side; row: [number, number]; at: Vec3 } | null;
  /** A die that is being shown keeps its old face until it is edge-on, and only then turns up its number. */
  swap?: { at: number; mats: THREE.MeshLambertMaterial[] };
  /** Set once the camera has felt it land. */
  landed?: boolean;
}

interface DieRig {
  mesh: THREE.Mesh;
  shadow: THREE.Mesh;
  marks: THREE.Mesh;
  pick: THREE.Mesh;
  value: number | null | undefined;
  rest: Quat;
  spot: { x: number; z: number };
  anim: DieAnim | null;
  /** Lifted a little because it is picked. It eases towards `liftGoal`. */
  lift: number;
  liftGoal: number;
  /** The round was won (hops) or lost (flinches), from `start`. */
  react: { kind: 'hop' | 'flinch'; start: number } | null;
}

interface CardFlight {
  start: number;
  /** The pose the card took off from. */
  from: CardPose;
  kind: 'place' | 'play';
  /** Where it lands (place) or goes to after it was shown (play). */
  to: { x: number; z: number; y: number; yaw: number };
  side: Side;
}

interface CardRig {
  mesh: THREE.Mesh;
  flight: CardFlight | null;
  /** Where it settles when it is not flying. */
  goal: { x: number; y: number; z: number; yaw: number };
  /** 0 lies back up, -PI lies face up (once the round is scored and it was turned over). */
  pitch: number;
  /** Turning over, from `start`. The face goes on at half way. */
  flip: { start: number; front: THREE.MeshLambertMaterial; swapped?: boolean } | null;
}

interface GlassRig {
  group: THREE.Group;
  liquid: THREE.Mesh;
  coaster: THREE.Mesh;
  drunk: boolean;
}

interface HandCtl {
  rig: HandRig;
  side: Side;
  kind: 'main' | 'off';
  rest: HandPose;
  cur: HandPose;
  track: { start: number; dur: number; fn: (ms: number) => HandPose; from: HandPose } | null;
}

interface Tween {
  start: number;
  ms: number;
  run: (u: number) => void;
  done?: () => void;
}


export async function createTable(host: HTMLCanvasElement, options: TableOptions): Promise<TableScene | null> {
  // Ask for the pixel font now, so the sign and the target number do not come out in a plain font.
  try {
    await document.fonts.load('44px "Jersey 10"');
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
  renderer.setClearColor(0x120a1a, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x120a1a, 11, 24);
  const camera = new THREE.PerspectiveCamera(CAMERA.fov, 2, 0.1, 60);

  const disposables: Array<{ dispose(): void }> = [];
  const keep = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  // ---- light: warm lamps over the table, and a purple bounce from the room
  scene.add(new THREE.HemisphereLight(0xfff0d8, 0xb08aa8, 3.0));
  const lamp = new THREE.PointLight(0xffd9a0, 52, 0, 2);
  lamp.position.set(0, 3.6, 0.2);
  scene.add(lamp);
  // Two more over the back bar, so the bottles and the wall behind the opponent stay as bright as they were
  // when beams of light fell there. They are real lights now, with no shape of their own to see.
  for (const x of [-2.7, 2.7]) {
    const backLight = new THREE.PointLight(0xffd9a0, 42, 0, 2);
    backLight.position.set(x, 3.3, -5.4);
    scene.add(backLight);
  }

  const bar = buildBar(scene, keep);

  // ---- cloth, rim and the body of the table
  const feltMap = keep(texture(feltTile(), { repeat: [(TABLE.halfW * 2) / 4, (TABLE.halfD * 2) / 4] }));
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
  const rimH = 0.32; // its top is RIM_TOP (layout.ts)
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
  // The chip stands in the near left corner, leaning back towards you so its number reads at a glance.
  const CHIP_R = 0.5;
  const CHIP_TILT = 0.95;
  const CHIP_Y = CHIP_R * Math.sin(CHIP_TILT) + 0.1;
  const CHIP_X = -2.5;
  const CHIP_Z = 1.92;
  const chip = new THREE.Group();
  const chipDisc = new THREE.Group();
  chipDisc.add(new THREE.Mesh(keep(new THREE.CylinderGeometry(CHIP_R, CHIP_R, 0.16, 28)), chipSide));
  const sticker = new THREE.Mesh(keep(new THREE.CircleGeometry(CHIP_R, 28)), chipFace);
  sticker.rotation.x = -Math.PI / 2;
  sticker.position.y = 0.082;
  chipDisc.add(sticker);
  chipDisc.rotation.x = CHIP_TILT;
  chip.add(chipDisc);
  chip.position.set(CHIP_X, CHIP_Y, CHIP_Z);
  scene.add(chip);

  const shadowMat = keep(new THREE.MeshBasicMaterial({ map: keep(texture(blobShadow())), transparent: true, depthWrite: false }));
  const flatShadow = (size: number) => {
    const m = new THREE.Mesh(keep(new THREE.PlaneGeometry(size, size)), shadowMat.clone());
    m.rotation.x = -Math.PI / 2;
    return m;
  };
  const chipShadow = flatShadow(1.4);
  chipShadow.position.set(CHIP_X, 0.01, CHIP_Z + 0.15);
  scene.add(chipShadow);

  // ---- dice
  const matCache = new Map<string, THREE.MeshLambertMaterial[]>();
  const dieMaterials = (value: number | null): THREE.MeshLambertMaterial[] => {
    const key = String(value);
    let mats = matCache.get(key);
    if (!mats) {
      mats = FACE_VALUES.map((face) => {
        const tex = keep(texture(dieFace(value === null ? null : face), { crisp: true }));
        return keep(new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
      });
      matCache.set(key, mats);
    }
    return mats;
  };
  const dieGeo = keep(new THREE.BoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE));
  const dieEdges = keep(new THREE.EdgesGeometry(dieGeo));
  const edgeMat = keep(new THREE.LineBasicMaterial({ color: 0x160d1f }));
  const ringGeo = keep(new THREE.PlaneGeometry(1.5, 1.5));
  const pickGeo = keep(new THREE.PlaneGeometry(1.75, 1.75));
  const ringMats = new Map<number, THREE.MeshBasicMaterial>();
  const ringMat = (mask: number) => {
    let m = ringMats.get(mask);
    if (!m) {
      m = keep(new THREE.MeshBasicMaterial({ map: keep(texture(ringCanvas(mask))), transparent: true, depthWrite: false }));
      ringMats.set(mask, m);
    }
    return m;
  };
  const hintMat = keep(new THREE.MeshBasicMaterial({ map: keep(texture(pickRingCanvas(false))), transparent: true, depthWrite: false }));
  const pickedMat = keep(new THREE.MeshBasicMaterial({ map: keep(texture(pickRingCanvas(true))), transparent: true, depthWrite: false }));

  const rigs: Record<Side, DieRig[]> = { me: [], opp: [] };

  function addDie(side: Side): DieRig {
    const mesh = new THREE.Mesh(dieGeo, dieMaterials(null));
    mesh.add(new THREE.LineSegments(dieEdges, edgeMat));
    const shadow = flatShadow(1.25);
    shadow.position.y = 0.012;
    const marks = new THREE.Mesh(ringGeo, ringMat(0));
    marks.rotation.x = -Math.PI / 2;
    marks.position.y = 0.014;
    marks.visible = false;
    const pick = new THREE.Mesh(pickGeo, hintMat);
    pick.rotation.x = -Math.PI / 2;
    pick.position.y = 0.018;
    pick.visible = false;
    scene.add(mesh, shadow, marks, pick);
    const rig: DieRig = { mesh, shadow, marks, pick, value: undefined, rest: [0, 0, 0, 1], spot: { x: 0, z: side === 'me' ? 1 : -1 }, anim: null, lift: 0, liftGoal: 0, react: null };
    rigs[side].push(rig);
    return rig;
  }

  function removeDie(rig: DieRig) {
    scene.remove(rig.mesh, rig.shadow, rig.marks, rig.pick);
    (rig.shadow.material as THREE.Material).dispose();
  }

  function placeDie(rig: DieRig, pos: Vec3, q: Quat) {
    rig.mesh.position.set(pos[0], pos[1] + rig.lift, pos[2]);
    rig.mesh.quaternion.set(q[0], q[1], q[2], q[3]);
    const lift = pos[1] - DIE_REST_Y;
    const s = 1 + lift * 0.5;
    rig.shadow.position.set(pos[0], 0.012, pos[2]);
    rig.shadow.scale.set(s, s, 1);
    (rig.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.2, 1 - lift * 0.45);
    rig.marks.position.set(pos[0], 0.014, pos[2]);
    rig.pick.position.set(pos[0], 0.018, pos[2]);
  }

  // ---- cards: face down on the table, the other side's hand, cards in flight, the pile
  const backTex = keep(texture(cardBack(), { crisp: true }));
  const cardGeo = keep(new THREE.BoxGeometry(CARD_W, 0.025, CARD_H));
  const cardEdge = keep(new THREE.MeshLambertMaterial({ color: CREAM }));
  const cardTop = keep(new THREE.MeshLambertMaterial({ map: backTex }));
  const frontMats = new Map<CardCategory, THREE.MeshLambertMaterial>();
  const frontMat = (cat: CardCategory) => {
    let m = frontMats.get(cat);
    if (!m) {
      m = keep(new THREE.MeshLambertMaterial({ map: keep(texture(cardFront(cat), { crisp: true })) }));
      frontMats.set(cat, m);
    }
    return m;
  };
  const backMats = [cardEdge, cardEdge, cardTop, cardEdge, cardEdge, cardEdge];
  const cards: Record<Side, CardRig[]> = { me: [], opp: [] };
  /** Cards that have been played, in the order they landed, with whose each one is. */
  const pile: Array<{ mesh: THREE.Mesh; side: Side }> = [];
  const flying: Array<{ mesh: THREE.Mesh; flight: CardFlight; side: Side; handDone: boolean }> = [];
  const leaving: Array<{ mesh: THREE.Mesh; start: number; dir: number }> = [];
  /** Played cards on their way back to whoever played them. */
  const returning: Array<{ mesh: THREE.Mesh; side: Side; from: CardPose; start: number }> = [];

  const fanGeo = keep(new THREE.BoxGeometry(CARD_W, CARD_H, 0.02));
  const fanMats = [cardEdge, cardEdge, cardEdge, cardEdge, cardTop, cardEdge];
  const fan: THREE.Mesh[] = [];
  /** Where each card of the other side's hand is heading: it glides there rather than jumping. */
  const fanGoal: Array<{ x: number; y: number; z: number; rz: number }> = [];

  function setCardPose(mesh: THREE.Mesh, p: CardPose) {
    mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
    mesh.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
    mesh.scale.setScalar(p.scale ?? 1);
  }

  // ---- glasses: six for each player, all the same drink
  const glassGeo = keep(new THREE.CylinderGeometry(GLASS.r, GLASS.r * 0.76, GLASS.h, 10));
  const liquidH = GLASS.h * 0.7;
  const liquidGeo = keep(new THREE.CylinderGeometry(GLASS.r * 0.9, GLASS.r * 0.72, liquidH, 10));
  const glassMat = keep(new THREE.MeshLambertMaterial({ color: 0xc9e6ff, transparent: true, opacity: 0.45, depthWrite: false }));
  const drinkMat = keep(new THREE.MeshLambertMaterial({ color: AMBER, emissive: 0x4a2400 }));
  const coasterGeo = keep(new THREE.CylinderGeometry(0.4, 0.4, 0.02, 14));
  const coasterMat = keep(new THREE.MeshLambertMaterial({ color: AMBER }));
  const glasses: Record<Side, GlassRig[]> = { me: [], opp: [] };
  for (const side of SIDES) {
    glassSpots(side).forEach((p) => {
      const group = new THREE.Group();
      group.rotation.order = 'YXZ';
      group.position.set(p[0], p[1], p[2]);
      if (side === 'opp') group.rotation.y = Math.PI;
      const glassBody = new THREE.Mesh(glassGeo, glassMat);
      glassBody.position.y = GLASS.h / 2;
      glassBody.renderOrder = 2;
      const liquid = new THREE.Mesh(liquidGeo, drinkMat);
      liquid.position.y = 0.04 + liquidH / 2;
      const coaster = new THREE.Mesh(coasterGeo, coasterMat);
      coaster.position.set(p[0], p[1] + 0.011, p[2]);
      group.add(liquid, glassBody);
      scene.add(group, coaster);
      glasses[side].push({ group, liquid, coaster, drunk: false });
    });
  }

  // ---- the opponent: a cardboard cut-out behind the table, with stars for when they pass out
  const standeeGroup = new THREE.Group();
  standeeGroup.position.set(0, STANDEE_Y, STANDEE_Z);
  standeeGroup.rotation.order = 'YXZ';
  scene.add(standeeGroup);
  let standee: THREE.Mesh | null = null;
  let standeeFor: number | null = null;
  /** Tilt added while the cut-out leans over a glass. */
  let standeeLean = 0;
  const standeeShadow = flatShadow(3.4);
  standeeShadow.position.set(0, 0.01, STANDEE_Z + 0.3);
  scene.add(standeeShadow);

  function setStandee(avatar: number) {
    if (standeeFor === avatar) return;
    standeeFor = avatar;
    if (standee) {
      standeeGroup.remove(standee);
      (standee.material as THREE.MeshBasicMaterial).map?.dispose();
      (standee.material as THREE.Material).dispose();
    }
    const m = new THREE.MeshBasicMaterial({ map: texture(standeeCanvas(avatar), { crisp: true }), transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, color: 0xe6dcea });
    standee = new THREE.Mesh(keep(new THREE.PlaneGeometry(STANDEE_SIZE, STANDEE_SIZE)), m);
    standee.position.y = STANDEE_SIZE / 2;
    standeeGroup.add(standee);
  }

  const starMap = keep(texture(starCanvas(), { crisp: true }));
  const stars: THREE.Sprite[] = Array.from({ length: 5 }, () => {
    const s = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: starMap, transparent: true })));
    s.scale.set(0.34, 0.34, 1);
    s.visible = false;
    scene.add(s);
    return s;
  });

  // ---- smoke and sparks, for the cigarette and for glasses touching
  const puffs = createPuffs(scene, keep);
  const puffDebt: Record<Side, { exhale: number; wisp: number }> = { me: { exhale: 0, wisp: 0 }, opp: { exhale: 0, wisp: 0 } };
  const emberTmp = new THREE.Vector3();
  let lastPuffAt = 0;

  /** Where the arm of one hand joins the body, in world space. The opponent's shoulders are on the cut-out. */
  const shoulderTmp = new THREE.Vector3();
  function shoulderOf(side: Side, kind: 'main' | 'off'): Vec3 {
    if (side === 'me') return SHOULDER_ME[kind];
    const v = SHOULDER_OPP[kind];
    standeeGroup.updateMatrixWorld(true);
    shoulderTmp.set(v[0], v[1], v[2]);
    standeeGroup.localToWorld(shoulderTmp);
    return [shoulderTmp.x, shoulderTmp.y, shoulderTmp.z];
  }

  // ---- the hands: your two at the bottom, theirs across the table
  const hands: Record<Side, Record<'main' | 'off', HandCtl>> = {} as never;
  for (const side of SIDES) {
    hands[side] = {} as Record<'main' | 'off', HandCtl>;
    for (const kind of ['main', 'off'] as const) {
      const rig = createHand(kind, keep);
      const rest = handRest(side, kind);
      rig.apply(rest, shoulderOf(side, kind));
      scene.add(rig.group);
      hands[side][kind] = { rig, side, kind, rest, cur: rest, track: null };
    }
  }

  // ---- gestures: the hands or the whole body saying something to the other player
  interface Gesture {
    /** The hand gesture being shown, if it is one. */
    run: EmoteRun | null;
    /** The number of the gesture last handed to us, so one is only started once. */
    seen: number | null;
    /** A body gesture of the cut-out. */
    body: { id: EmoteId; n: number; start: number; ms: number } | null;
    timer: ReturnType<typeof setTimeout> | undefined;
    /** The lighter's click has been heard for this gesture. */
    flicked: boolean;
  }
  const gestures: Record<Side, Gesture> = {
    me: { run: null, seen: null, body: null, timer: undefined, flicked: false },
    opp: { run: null, seen: null, body: null, timer: undefined, flicked: false },
  };
  const motion = () => !options.reducedMotion;
  /** True while the cut-out is off its usual spot because of a body gesture, so it is put back afterwards. */
  let bodyMoved = false;

  function handsFree(side: Side): boolean {
    return !hands[side].main.track && !hands[side].off.track;
  }

  /** The gesture is no longer shown. Tells the page, which lowers it for good if it was yours and held up. */
  function endGesture(side: Side, n: number) {
    const g = gestures[side];
    clearTimeout(g.timer);
    g.timer = undefined;
    options.onEmoteEnd(side, n);
  }

  /** Lowers a hand gesture, or ends a body one. The hand takes a moment to come down. */
  function lowerGesture(side: Side, n: number) {
    const g = gestures[side];
    if (g.run && g.run.n === n && g.run.stop === null) {
      g.run = { ...g.run, stop: now() };
      schedule();
    } else if (g.body && g.body.n === n) {
      g.body = null;
      endGesture(side, n);
      schedule();
    }
  }

  function startGesture(side: Side, slot: EmoteSlot) {
    const g = gestures[side];
    const def = EMOTES[slot.id];
    if (def.hands.length > 0) {
      // The game has the hands first. A gesture that cannot start because they are busy is simply not made.
      if (!handsFree(side)) {
        options.onEmoteEnd(side, slot.n);
        return;
      }
      // Starts from wherever the hand is, so one gesture can turn into another without the hand dropping first.
      const from = { main: seatPose(side, hands[side].main.cur), off: seatPose(side, hands[side].off.cur) };
      const run: EmoteRun = { id: slot.id, n: slot.n, start: now(), stop: null, from, side };
      g.run = run;
      g.flicked = false;
      const at = lowerAt(run);
      if (at !== null) g.timer = setTimeout(() => lowerGesture(side, slot.n), Math.max(0, at - now()));
    } else {
      g.body = { id: slot.id, n: slot.n, start: now(), ms: def.ms };
      g.timer = setTimeout(() => lowerGesture(side, slot.n), def.ms);
      options.onBubble(side, bubbleOf(slot.id), def.mood, def.ms);
    }
    schedule();
  }

  /** Follows what the page says each side is doing. A new number means a new gesture. */
  function syncGestures(emotes: Record<Side, EmoteSlot | null>) {
    for (const side of SIDES) {
      const g = gestures[side];
      const slot = emotes[side];
      if ((slot?.n ?? null) === g.seen) continue;
      g.seen = slot?.n ?? null;
      // Whatever was going on comes down first. A hand gesture that is replaced goes straight into the next one.
      if (g.run && g.run.stop === null && slot === null) lowerGesture(side, g.run.n);
      if (g.body) {
        const old = g.body.n;
        g.body = null;
        endGesture(side, old);
      }
      if (slot) {
        if (g.run) {
          clearTimeout(g.timer);
          const old = g.run.n;
          g.run = null;
          if (old !== slot.n) options.onEmoteEnd(side, old);
        }
        startGesture(side, slot);
      }
    }
  }

  // ---- passing out, seen from your own eyes: the edges go dark and the lids close
  const lidMat = keep(new THREE.MeshBasicMaterial({ map: keep(texture(lidCanvas())), transparent: true, depthTest: false, depthWrite: false }));
  const vignetteMat = keep(new THREE.MeshBasicMaterial({ map: keep(texture(vignetteCanvas())), transparent: true, depthTest: false, depthWrite: false, opacity: 0 }));
  const lidGeo = keep(new THREE.PlaneGeometry(2, 1));
  const lidTop = new THREE.Mesh(lidGeo, lidMat);
  const lidBottom = new THREE.Mesh(lidGeo, lidMat);
  lidBottom.rotation.z = Math.PI;
  const vignette = new THREE.Mesh(keep(new THREE.PlaneGeometry(2, 2)), vignetteMat);
  for (const m of [lidTop, lidBottom, vignette]) {
    m.renderOrder = 999;
    m.frustumCulled = false;
    m.visible = false;
  }
  camera.add(lidTop, lidBottom, vignette);
  scene.add(camera);

  // ---- movement
  const tweens: Tween[] = [];
  let raf = 0;
  let lastFrame = 0;
  let lastTime = 0;
  let disposed = false;
  let onScreen = true;
  const now = () => performance.now();

  function schedule() {
    if (raf || disposed) return;
    raf = requestAnimationFrame(frame);
  }

  function tween(ms: number, run: (u: number) => void, done?: () => void) {
    if (options.reducedMotion) {
      run(1);
      done?.();
      draw();
      return;
    }
    tweens.push({ start: now(), ms, run, done });
    schedule();
  }

  function runHand(ctl: HandCtl, dur: number, fn: (ms: number) => HandPose, delay = 0) {
    if (options.reducedMotion) return;
    // The game comes before any gesture: a hand that is needed puts its gesture down at once.
    const g = gestures[ctl.side];
    if (g.run) {
      const n = g.run.n;
      g.run = null;
      endGesture(ctl.side, n);
    }
    ctl.track = { start: now() + delay, dur, fn, from: ctl.cur };
    schedule();
  }

  // The camera sits behind your chair and drifts a touch with the pointer.
  let aimX = 0;
  let aimY = 0;
  let camX = 0;
  let camY = 0;
  let pointerIn = false;
  const ndc = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();

  let hover = null as { side: Side; index: number } | null;
  let pickers: Pickers = {};

  /** The nearest die under the pointer that the player is allowed to pick right now. */
  function dieAt(): { side: Side; index: number } | null {
    raycaster.setFromCamera(ndc, camera);
    const best = { side: 'me' as Side, index: -1, d: Infinity };
    for (const side of SIDES) {
      const picker = pickers[side];
      if (!picker) continue;
      rigs[side].forEach((rig, index) => {
        if (!picker.enabled[index]) return;
        const hit = raycaster.intersectObject(rig.mesh, false)[0];
        if (hit && hit.distance < best.d) {
          best.side = side;
          best.index = index;
          best.d = hit.distance;
        }
      });
    }
    return best.index >= 0 ? { side: best.side, index: best.index } : null;
  }

  const move = (e: PointerEvent) => {
    const r = host.getBoundingClientRect();
    aimX = ((e.clientX - r.left) / r.width - 0.5) * 2;
    aimY = ((e.clientY - r.top) / r.height - 0.5) * 2;
    ndc.set(aimX, -aimY);
    pointerIn = true;
    const h = dieAt();
    if (h?.side !== hover?.side || h?.index !== hover?.index) {
      hover = h;
      host.style.cursor = h ? 'pointer' : '';
      refreshPicks();
    }
    if (!options.reducedMotion) schedule();
  };
  const leave = () => {
    aimX = 0;
    aimY = 0;
    pointerIn = false;
    if (hover) {
      hover = null;
      host.style.cursor = '';
      refreshPicks();
    }
    if (!options.reducedMotion) schedule();
  };
  const click = (e: MouseEvent) => {
    const r = host.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    const h = dieAt();
    if (h) pickers[h.side]?.onPick(h.index);
  };
  host.addEventListener('pointermove', move);
  host.addEventListener('pointerleave', leave);
  host.addEventListener('click', click);

  const baseLook = new THREE.Vector3(...CAMERA.look);
  const basePos = new THREE.Vector3(...CAMERA.pos);
  function impact(amp: number) {
    if (options.reducedMotion) return;
    const t = now();
    const left = impactLive(shakeAmp, t - shakeAt) ? shakeAmp * Math.exp(-(t - shakeAt) / 130) : 0;
    shakeAmp = Math.min(0.06, left + amp);
    shakeAt = t;
    schedule();
  }

  function placeCamera(faint: number, shake = 0) {
    const aspect = camera.aspect;
    let fov = CAMERA.fov;
    const hfov = 2 * Math.atan(Math.tan((fov * Math.PI) / 360) * aspect);
    const wanted = (CAMERA.minHFov * Math.PI) / 180;
    if (hfov < wanted) fov = Math.min(CAMERA.maxFov, ((2 * Math.atan(Math.tan(wanted / 2) / aspect)) * 180) / Math.PI);
    if (Math.abs(fov - camera.fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.position.set(basePos.x + camX * 0.5 + shake * 0.35, basePos.y - camY * 0.18 - faint * 0.9 + shake, basePos.z);
    camera.lookAt(baseLook.x + camX * 0.25, baseLook.y - faint * 1.1, baseLook.z);
    camera.rotateZ(faint * 0.1);
    // Lids, in front of the lens.
    const on = faint > 0.001;
    lidTop.visible = lidBottom.visible = vignette.visible = on;
    if (on) {
      const h = Math.tan((camera.fov * Math.PI) / 360) * 0.6;
      const w = h * camera.aspect;
      const cover = faint * 0.62;
      lidTop.scale.set(w, h, 1);
      lidBottom.scale.set(w, h, 1);
      // Each lid is half a screen tall. At rest it sits just off the edge, and it slides in as you pass out.
      const y = h * (1 - cover) + h / 2;
      lidTop.position.set(0, y, -0.6);
      lidBottom.position.set(0, -y, -0.6);
      vignette.scale.set(w, h, 1);
      vignette.position.set(0, 0, -0.6);
      vignetteMat.opacity = faint;
    }
  }

  // ---- state about what is going on
  let lastSnap: TableSnapshot | null = null;
  let lastRound = -1;
  let lastTarget = -1;
  let lastFeedId = 0;
  let lastOutcome: TableSnapshot['outcome'] = null;
  let lastShotId = 0;
  let chipPop = -1000;
  let chipThumped = true;
  // A knock to the table: how hard, and when. It shakes the camera for a moment (see `impact`).
  let shakeAmp = 0;
  let shakeAt = -1e6;
  let labels: TableLabels = { myName: '', oppName: '' };
  let ko: { side: Side; start: number; thumped?: boolean } | null = null;
  let drink: { side: Side; index: number; start: number } | null = null;
  /** The second glass of an All In shot, waiting for the first to be put down. `start` is when it is due to begin. */
  let nextDrink: { side: Side; index: number; start: number } | null = null;
  const shownLosses: Record<Side, number> = { me: 0, opp: 0 };
  let origin: { card: CardName; x: number; y: number; t: number } | null = null;

  function frame(stamp: number) {
    raf = 0;
    if (disposed) return;
    const t = now();
    let busy = false;
    const ambient = !options.reducedMotion && onScreen && !document.hidden;
    // Idle movement (flames, dust, breathing) is drawn at half speed, so it costs next to nothing.
    if (ambient && stamp - lastFrame < FRAME_MS - 2 && tweens.length === 0 && !flying.length && !drink && !nextDrink) {
      raf = requestAnimationFrame(frame);
      return;
    }
    lastFrame = stamp;
    // How long since the last picture, so easing that steps once per frame takes the same time on a 144 Hz screen as on a
    // 60 Hz one (it is exactly what it was at 60 Hz).
    const dtMs = lastTime === 0 ? 1000 / 60 : t - lastTime;
    lastTime = t;
    const frames = framesOf(dtMs);

    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      const u = Math.min(1, (t - tw.start) / tw.ms);
      tw.run(u);
      if (u >= 1) {
        tweens.splice(i, 1);
        tw.done?.();
      } else busy = true;
    }

    // dice
    for (const side of SIDES) {
      for (const rig of rigs[side]) {
        // A die that is picked or hovered over rises and settles, rather than jumping.
        if (rig.lift !== rig.liftGoal) {
          const d = rig.liftGoal - rig.lift;
          rig.lift = Math.abs(d) < 0.004 ? rig.liftGoal : rig.lift + d * easeShare(0.3, dtMs);
          busy = true;
          if (!rig.anim && !rig.react) placeDie(rig, [rig.spot.x, DIE_REST_Y, rig.spot.z], rig.rest);
        }
        const a = rig.anim;
        if (!a) {
          const r = rig.react;
          if (r) {
            // The round is scored: the winner's dice hop, the loser's flinch.
            const rms = t - r.start;
            busy = true;
            if (rms >= (r.kind === 'hop' ? HOP_MS : FLINCH_MS)) {
              rig.react = null;
              placeDie(rig, [rig.spot.x, DIE_REST_Y, rig.spot.z], rig.rest);
            } else if (rms >= 0) {
              const dx = r.kind === 'flinch' ? flinchX(rms) : 0;
              const dy = r.kind === 'hop' ? hopLift(rms) : 0;
              placeDie(rig, [rig.spot.x + dx, DIE_REST_Y + dy, rig.spot.z], rig.rest);
            }
          }
          continue;
        }
        const ms = t - a.start;
        busy = true;
        if (ms < 0) continue;
        if (a.carry && ms < THROW_RELEASE_MS) {
          // Scooped up and shaken in the hand.
          const pos = inPalm(a.carry.side, a.carry.row, a.carry.at, ms);
          const shake = Math.sin(ms * 0.045) * 0.25 * Math.min(1, ms / 400);
          const q = rig.rest;
          placeDie(rig, [pos[0], pos[1], pos[2]], [q[0] + shake, q[1], q[2], q[3]]);
          rig.mesh.quaternion.normalize();
          continue;
        }
        const since = ms - (a.carry ? THROW_RELEASE_MS : 0);
        const pose = tossPose(a.toss, since);
        placeDie(rig, pose.pos, pose.quat);
        // A die being shown turns up its number once it is edge-on, so the face never just changes under you.
        if (a.swap && since >= a.swap.at) {
          rig.mesh.material = a.swap.mats;
          a.swap = undefined;
        }
        // The first touch of the cloth shakes the table a little: more for your own dice, which are close.
        if (!a.landed && since >= landsAt(a.toss)) {
          a.landed = true;
          impact(a.toss.flip ? 0.006 : side === 'me' ? 0.014 : 0.009);
        }
        if (since >= tossMs(a.toss)) {
          if (a.swap) rig.mesh.material = a.swap.mats;
          rig.anim = null;
          placeDie(rig, [rig.spot.x, DIE_REST_Y, rig.spot.z], rig.rest);
        }
      }
    }

    // face-down cards, cards in flight
    for (const side of SIDES) {
      for (const c of cards[side]) {
        if (c.flight) {
          const f = c.flight;
          const ms = t - f.start;
          busy = true;
          if (ms < 0) continue;
          setCardPose(c.mesh, placePose(f.from.pos, f.from.yaw, { ...f.to, yaw: f.to.yaw }, Math.min(ms, PLACE_MS)));
          if (ms >= PLACE_MS) c.flight = null;
        } else if (c.flip) {
          // Being turned over where it lies: up in a small arc, over once, and down again.
          const ms = t - c.flip.start;
          busy = true;
          if (ms >= 0) {
            const u = Math.min(1, ms / CARD_FLIP_MS);
            if (u >= 0.5 && !c.flip.swapped) {
              c.flip.swapped = true;
              const mats = backMats.slice();
              mats[3] = c.flip.front;
              c.mesh.material = mats;
            }
            c.pitch = -Math.PI * u * u * (3 - 2 * u);
            c.mesh.position.set(c.goal.x, c.goal.y + Math.sin(Math.PI * u) * 0.55, c.goal.z);
            c.mesh.rotation.set(c.pitch, c.goal.yaw, 0, 'YXZ');
            if (u >= 1) {
              c.pitch = -Math.PI;
              c.flip = null;
              c.mesh.position.set(c.goal.x, c.goal.y, c.goal.z);
              c.mesh.rotation.set(c.pitch, c.goal.yaw, 0, 'YXZ');
              impact(0.007);
            }
          }
        } else {
          const p = c.mesh.position;
          const k = options.reducedMotion ? 1 : 0.22;
          p.x += (c.goal.x - p.x) * k;
          p.y += (c.goal.y - p.y) * k;
          p.z += (c.goal.z - p.z) * k;
          c.mesh.rotation.set(c.pitch, c.mesh.rotation.y + (c.goal.yaw - c.mesh.rotation.y) * k, 0, 'YXZ');
          if (Math.abs(c.goal.x - p.x) + Math.abs(c.goal.z - p.z) > 0.004) busy = true;
        }
      }
    }
    for (let i = flying.length - 1; i >= 0; i--) {
      const fl = flying[i];
      const ms = t - fl.flight.start;
      busy = true;
      if (ms < 0) continue;
      const p = playPose(fl.flight.from, fl.side, fl.flight.to, Math.min(ms, PLAY_MS));
      setCardPose(fl.mesh, p);
      if (ms >= PLAY_MS) {
        flying.splice(i, 1);
        pile.push({ mesh: fl.mesh, side: fl.side });
        capPile();
      }
    }
    for (let i = leaving.length - 1; i >= 0; i--) {
      const l = leaving[i];
      const u = Math.min(1, (t - l.start) / 420);
      l.mesh.position.x += l.dir * 0.12 * (0.4 + u) * frames;
      l.mesh.position.y += 0.02 * frames;
      l.mesh.scale.setScalar(Math.max(0.05, 1 - u * u));
      busy = true;
      if (u >= 1) {
        scene.remove(l.mesh);
        leaving.splice(i, 1);
      }
    }
    for (let i = returning.length - 1; i >= 0; i--) {
      const r = returning[i];
      const ms = t - r.start;
      busy = true;
      if (ms < 0) continue;
      setCardPose(r.mesh, returnPose(r.from, r.side, ms, options.reducedMotion));
      if (ms >= (options.reducedMotion ? RETURN_REDUCED_MS : RETURN_MS[r.side])) {
        scene.remove(r.mesh);
        returning.splice(i, 1);
      }
    }

    // the shot: when the first glass of an All In is down, the hand goes for the second
    if (!drink && nextDrink) {
      busy = true;
      if (t >= nextDrink.start) {
        const due = nextDrink;
        nextDrink = null;
        beginDrink(due.side, due.index, due.start);
      }
    }
    if (drink) {
      const ms = t - drink.start;
      const spot = glassSpots(drink.side)[drink.index];
      const g = glasses[drink.side][drink.index];
      applyDrink(g, drink.side, spot, Math.min(ms, DRINK_MS));
      // The cut-out leans over to its glass instead of stretching an arm across the table.
      if (drink.side === 'opp') {
        const lean = leanAt(Math.min(ms, DRINK_MS)) * (spot[0] < 0 ? -1 : 1);
        standeeGroup.position.x = lean * LEAN_X;
        standeeShadow.position.x = lean * LEAN_X;
        standeeLean = -lean * LEAN_TILT;
        if (!ambient) standeeGroup.rotation.z = standeeLean;
      }
      busy = true;
      if (ms >= DRINK_MS) {
        g.drunk = true;
        if (drink.side === 'opp') standeeLean = 0;
        drink = null;
      }
    }
    let faint = 0;
    if (ko) {
      const ms = t - ko.start;
      if (ko.side === 'opp') {
        standeeGroup.rotation.x = -fallAngle(ms);
        // The cut-out hits the table.
        if (!ko.thumped && ms >= KO_AT_MS + 560 && ms < KO_AT_MS + 2000) {
          ko.thumped = true;
          impact(0.05);
        }
        standeeShadow.visible = ms < 2500;
        // Stars circle the spot where the head went down.
        const show = ms > 2350 && ms < 5200;
        stars.forEach((s, i) => {
          s.visible = show;
          if (!show) return;
          const a = ms * 0.006 + (i / stars.length) * Math.PI * 2;
          s.position.set(Math.cos(a) * 0.8, 1.55 + Math.sin(a * 2) * 0.1, STANDEE_Z + 0.2 + Math.sin(a) * 0.35);
          s.material.opacity = Math.min(1, (5200 - ms) / 700);
        });
        if (ms < 5300) busy = true;
      } else {
        faint = faintAmount(ms);
        if (ms < 3600) busy = true;
      }
    }

    // a toast: the glasses and the hands holding them
    if (stepToast(t)) busy = true;

    // the smoking gesture: how far the lighter, the cigarette and the smoke have got
    const smoking: Record<Side, ReturnType<typeof smokeLook> | null> = { me: null, opp: null };
    for (const side of SIDES) {
      const run = gestures[side].run;
      if (run?.id === 'smoke' && !hands[side].main.track && !hands[side].off.track) {
        smoking[side] = smokeLook(Math.max(0, Math.min(t, run.stop ?? t) - run.start), motion());
        if (!gestures[side].flicked && t - run.start >= FLICK_AT) {
          gestures[side].flicked = true;
          options.onBeat('flick', side);
        }
      }
    }

    // hands
    const gestureOver: Record<Side, boolean> = { me: false, opp: false };
    for (const side of SIDES) {
      for (const kind of ['main', 'off'] as const) {
        const ctl = hands[side][kind];
        let pose: HandPose;
        const gesture = gestures[side].run;
        const shown = gesture && !ctl.track ? emoteFrame(gesture, kind, t, motion()) : null;
        const look = smoking[side];
        if (kind === 'main') ctl.rig.props.cigarette(look !== null, look?.ember, look?.glow);
        else ctl.rig.props.lighter(look !== null && motion(), look?.flame);
        if (ctl.track) {
          const ms = t - ctl.track.start;
          const run = Math.min(Math.max(ms, 0), ctl.track.dur);
          const target = ctl.track.fn(run);
          pose = ms < 0 ? ctl.track.from : mixPose(ctl.track.from, target, Math.min(1, Math.max(0, ms / 170)));
          busy = true;
          if (ms >= ctl.track.dur) ctl.track = null;
        } else if (gesture && shown) {
          pose = seatPose(side, shown.pose);
          busy = true;
          if (shown.over) gestureOver[side] = true;
        } else {
          const s = ambient ? t / 1000 : 0;
          const k = (side === 'me' ? 0 : 2) + (kind === 'main' ? 0 : 1);
          pose = {
            pos: [ctl.rest.pos[0] + Math.sin(s * 0.9 + k) * 0.03, ctl.rest.pos[1] + Math.sin(s * 1.3 + k * 1.7) * 0.025, ctl.rest.pos[2]],
            yaw: ctl.rest.yaw + Math.sin(s * 0.7 + k) * 0.02,
            pitch: ctl.rest.pitch,
            curl: ctl.rest.curl + Math.sin(s * 1.1 + k) * 0.04,
          };
        }
        ctl.cur = pose;
        ctl.rig.apply(pose, shoulderOf(side, kind));
      }
    }

    for (const side of SIDES) {
      const g = gestures[side];
      if (gestureOver[side] && g.run) {
        const n = g.run.n;
        g.run = null;
        endGesture(side, n);
      }
    }

    // smoke: from the mouth when breathing out, and a thin curl from the glowing end
    const puffMs = lastPuffAt === 0 ? 16 : Math.min(100, t - lastPuffAt);
    lastPuffAt = t;
    for (const side of SIDES) {
      const look = smoking[side];
      if (!look || !motion()) continue;
      const debt = puffDebt[side];
      debt.exhale += (look.exhale * puffMs) / 1000;
      debt.wisp += (look.wisp * puffMs) / 1000;
      // Smoke goes away from whoever breathes it out: down the table from you, towards you from the cut-out.
      const away = side === 'me' ? -1 : 1;
      const mouth = MOUTH[side];
      const r = () => Math.random() - 0.5;
      while (debt.exhale >= 1) {
        debt.exhale -= 1;
        const drift = Math.random() * (puffMs / 1000);
        puffs.smoke(
          [mouth[0] + r() * 0.14, mouth[1] + r() * 0.1, mouth[2] + away * (0.05 + drift * 1.2)],
          [r() * 0.55, 0.18 + Math.random() * 0.3, away * (0.9 + Math.random() * 0.8)],
          { from: 0.26, to: 1.2, life: 2 + Math.random() * 0.8, peak: 0.55 },
        );
      }
      while (debt.wisp >= 1) {
        debt.wisp -= 1;
        hands[side].main.rig.props.emberWorld(emberTmp);
        puffs.smoke([emberTmp.x, emberTmp.y + 0.05, emberTmp.z], [r() * 0.12, 0.34 + Math.random() * 0.12, r() * 0.12], { from: 0.08, to: 0.36, life: 1.3 + Math.random() * 0.5, peak: 0.42 });
      }
    }
    if (puffs.step(puffMs)) busy = true;

    // the other side's hand glides into its fan
    for (let i = 0; i < fan.length; i++) {
      const c = fan[i];
      const g = fanGoal[i];
      if (!g) continue;
      const left = Math.abs(g.x - c.position.x) + Math.abs(g.y - c.position.y) + Math.abs(g.z - c.position.z) + Math.abs(g.rz - c.rotation.z);
      if (left < 0.003) continue;
      const k = options.reducedMotion ? 1 : 0.2;
      c.position.x += (g.x - c.position.x) * k;
      c.position.y += (g.y - c.position.y) * k;
      c.position.z += (g.z - c.position.z) * k;
      c.rotation.z += (g.rz - c.rotation.z) * k;
      busy = true;
    }

    // the cut-out breathes
    if (ambient) {
      const s = t / 1000;
      standeeGroup.scale.y = 1 + Math.sin(s * 1.6) * 0.008;
      if (!ko || ko.side !== 'opp') standeeGroup.rotation.z = Math.sin(s * 0.6) * 0.008 + standeeLean;
    }

    // a body gesture: the cut-out hops, sways, trembles or bows. The player's own body is out of the picture.
    const bodyGesture = gestures.opp.body;
    const falling = ko !== null && ko.side === 'opp';
    if (bodyGesture && ambient && !falling) {
      const m = bodyMove(bodyGesture.id, t - bodyGesture.start, bodyGesture.ms);
      standeeGroup.position.y = STANDEE_Y + m.hop;
      standeeGroup.rotation.z += m.tilt;
      standeeGroup.rotation.y = m.shake * 2.2;
      standeeGroup.rotation.x = m.bow;
      bodyMoved = true;
    } else if (bodyMoved && !falling) {
      standeeGroup.position.y = STANDEE_Y;
      standeeGroup.rotation.y = 0;
      standeeGroup.rotation.x = 0;
      bodyMoved = false;
    }

    // the chip drops in with a small overshoot
    const pop = (t - chipPop) / 450;
    if (pop > 0.82 && pop < 1.2 && !chipThumped) {
      chipThumped = true;
      impact(0.008);
    }
    if (pop < 1) {
      const c1 = 1.9;
      const back = 1 + (c1 + 1) * Math.pow(pop - 1, 3) + c1 * Math.pow(pop - 1, 2);
      chip.scale.setScalar(Math.max(0.2, back));
      chip.position.y = CHIP_Y + (1 - pop) * (1 - pop) * 0.9;
      busy = true;
    } else {
      chip.scale.setScalar(1);
      chip.position.y = CHIP_Y;
    }

    // picked and pickable dice pulse a little
    const pulse = 0.5 + 0.5 * Math.sin(t * 0.006);
    hintMat.opacity = 0.55 + pulse * 0.45;

    const dx = aimX - camX;
    const dy = aimY - camY;
    if (Math.abs(dx) > 0.002 || Math.abs(dy) > 0.002) {
      const follow = easeShare(0.12, dtMs);
      camX += dx * follow;
      camY += dy * follow;
      busy = true;
    }

    if (ambient) bar.update(t / 1000);
    const since = t - shakeAt;
    const live = impactLive(shakeAmp, since);
    if (live) busy = true;
    placeCamera(faint, live ? impactOffset(shakeAmp, since) : 0);
    renderer.render(scene, camera);
    painted = true;
    if (busy || ambient || pointerIn) schedule();
  }

  function draw() {
    schedule();
  }

  // ---- the shot, drawn glass by glass
  function applyDrink(g: GlassRig, side: Side, spot: Vec3, ms: number) {
    const p = drinkPose(side, spot, ms);
    g.group.position.set(p.glass[0], p.glass[1], p.glass[2]);
    // Tipped towards the drinker, then fallen on its side with its top pointing at the middle of the table, away
    // from the hand that let go of it. Turning the glass round for the far seat makes both work out the same way.
    g.group.rotation.set(p.tilt, side === 'opp' ? Math.PI : 0, p.roll, 'YXZ');
    const level = Math.max(0.001, p.liquid);
    g.liquid.scale.y = level;
    g.liquid.position.y = 0.04 + (liquidH * level) / 2;
    g.liquid.visible = p.liquid > 0.02;
  }

  function setGlass(side: Side, index: number, drunk: boolean) {
    const g = glasses[side][index];
    const spot = glassSpots(side)[index];
    g.drunk = drunk;
    if (drunk) applyDrink(g, side, spot, DRINK_MS);
    else {
      g.group.position.set(spot[0], spot[1], spot[2]);
      g.group.rotation.set(0, side === 'opp' ? Math.PI : 0, 0, 'YXZ');
      g.liquid.scale.y = 1;
      g.liquid.position.y = 0.04 + liquidH / 2;
      g.liquid.visible = true;
    }
  }

  /**
   * One shot: the glasses from `first` on, `drinks` of them, drunk one after the other with the same animation each.
   * `elapsed` is how far into the whole shot we already are (null once it is over). The knock-out, if there is one,
   * belongs to the last glass.
   */
  function startDrink(side: Side, first: number, elapsed: number | null, eliminated: boolean, drinks: number) {
    const total = shotMs(drinks);
    const done = options.reducedMotion || elapsed === null || elapsed >= total;
    const start = now() - (done ? total + 1 : elapsed);
    if (eliminated) ko = { side, start: start + drinkAt(drinks - 1) };
    if (done) {
      for (let k = 0; k < drinks; k++) setGlass(side, first + k, true);
      return;
    }
    // A toast that side was in is over: the shot comes first.
    const raised = toast?.parts[side];
    if (raised) {
      toastTaken(raised);
      endPart(raised, true);
    }
    nextDrink = null;
    for (let k = 0; k < drinks; k++) {
      const at = start + drinkAt(k);
      if (now() >= at + DRINK_MS) setGlass(side, first + k, true);
      else if (now() >= at) beginDrink(side, first + k, at);
      else nextDrink = { side, index: first + k, start: at };
    }
    schedule();
  }

  /** One glass, from the hand reaching for it. `start` may be a little in the past, so one already under way carries on. */
  function beginDrink(side: Side, index: number, start: number) {
    drink = { side, index, start };
    glasses[side][index].drunk = false;
    const spot = glassSpots(side)[index];
    const ctl = hands[side].main;
    runHand(ctl, DRINK_MS, (ms) => drinkPose(side, spot, ms).hand);
    // The track clock starts now, so a drink that is already under way carries on from where it is.
    if (ctl.track) ctl.track.start = start;
    schedule();
  }

  // ---- the toast: one player raises a glass, the other raises theirs, and the two touch
  /** One player's part in it: their main hand, and the glass that was next in their row. */
  interface ToastPart {
    side: Side;
    index: number;
    spot: Vec3;
    /** `offer`: coming up and waiting. `clink`: the whole toast. `back`: put down again, unanswered. */
    mode: 'offer' | 'clink' | 'back';
    /** When the mode began, and how far into the timeline it was then. */
    start: number;
    local0: number;
    /** The hand's movement, so that it is known when the game has taken the hand for something else. */
    track: HandCtl['track'];
    cheered: boolean;
  }
  interface Toast {
    n: number;
    from: Side;
    phase: CheerPhase;
    parts: Partial<Record<Side, ToastPart>>;
    /** The raised glass could not come up yet because the hand was busy with the game. */
    wanting: boolean;
    /** When the glasses start to come together, once it has been accepted. */
    clinkAt: number | null;
    touched: boolean;
  }
  let toast: Toast | null = null;
  let toastKey = '';

  function toastLocal(part: ToastPart, t: number): number {
    if (part.mode === 'offer') return Math.min(HOLD_AT, part.local0 + Math.max(0, t - part.start));
    if (part.mode === 'back') return Math.max(0, part.local0 - Math.max(0, t - part.start));
    return Math.max(part.local0, t - part.start);
  }

  /** The glass and hand of a part now. A glass held out for an answer sways a little, as a held glass does. */
  function toastOf(part: ToastPart, t: number) {
    const local = toastLocal(part, t);
    const pose = toastPose(part.side, part.spot, local);
    if (part.mode === 'offer' && local >= HOLD_AT) {
      const bob = Math.sin(t * 0.0032) * 0.03;
      pose.hand = { ...pose.hand, pos: [pose.hand.pos[0], pose.hand.pos[1] + bob, pose.hand.pos[2]] };
      pose.glass = [pose.glass[0], pose.glass[1] + bob, pose.glass[2]];
    }
    return { pose, local };
  }

  function holdsGlass(side: Side, index: number): boolean {
    return toast?.parts[side]?.index === index;
  }

  function retrack(part: ToastPart) {
    const ctl = hands[part.side].main;
    runHand(ctl, Infinity, () => toastOf(part, now()).pose.hand);
    part.track = ctl.track;
  }

  /** The hand takes hold of the next glass in the row. Not if the hand is busy with the game, or there is no glass left. */
  function startPart(side: Side, mode: 'offer' | 'clink', start: number, local0: number): ToastPart | null {
    if (!toast || options.reducedMotion || hands[side].main.track) return null;
    const losses = lastSnap ? lastSnap[side].losses : 0;
    const index = Math.min(GLASS_COUNT - 1, losses);
    const g = glasses[side][index];
    if (!g || g.drunk || losses >= GLASS_COUNT || (drink && drink.side === side) || (nextDrink && nextDrink.side === side)) return null;
    const part: ToastPart = { side, index, spot: glassSpots(side)[index], mode, start, local0, track: null, cheered: false };
    toast.parts[side] = part;
    retrack(part);
    return part;
  }

  /** The glass goes back in its place, upright, and the hand is let go (unless the game already has it). */
  function endPart(part: ToastPart, taken: boolean) {
    if (toast?.parts[part.side] === part) delete toast.parts[part.side];
    const ctl = hands[part.side].main;
    if (!taken && ctl.track === part.track) ctl.track = null;
    if (!(drink && drink.side === part.side && drink.index === part.index)) setGlass(part.side, part.index, false);
    schedule();
  }

  function goBack(part: ToastPart) {
    const t = now();
    part.local0 = toastLocal(part, t);
    part.mode = 'back';
    part.start = t;
    retrack(part);
    schedule();
  }

  function dropToast() {
    if (!toast) return;
    for (const part of Object.values(toast.parts)) if (part) endPart(part, false);
    toast = null;
  }

  /** The player is told their raised glass came down because the game needed the hand. */
  function toastTaken(part: ToastPart) {
    if (toast && toast.from === part.side && part.mode === 'offer' && toast.phase === 'offer') options.onToastLost(part.side, toast.n);
  }

  function startClink() {
    if (!toast) return;
    const t = now();
    const raised = toast.parts[toast.from];
    // The glasses meet once the raised one has come all the way up, however quickly the answer came.
    const ready = raised && raised.mode === 'offer' ? raised.start + (HOLD_AT - raised.local0) : t;
    toast.clinkAt = Math.max(t, ready);
    toast.wanting = false;
    const other_ = other(toast.from);
    if (!toast.parts[other_]) startPart(other_, 'clink', toast.clinkAt, 0);
    if (!toast.parts[toast.from]) startPart(toast.from, 'clink', toast.clinkAt, 0);
    schedule();
  }

  /** Follows what the page says about the toast. A new number is a new toast; the phase says what it has come to. */
  function syncToast(c: TableInput['cheer']) {
    const key = c ? `${c.n}:${c.from}:${c.phase}` : '';
    if (key === toastKey) return;
    toastKey = key;
    if (options.reducedMotion) {
      // No glasses move, but the words still show.
      if (c?.phase === 'clink') for (const side of SIDES) options.onBubble(side, 'Cheers!', 'friendly', 1900);
      else if (c?.phase === 'declined') options.onBubble(other(c.from), 'Not now', 'neutral', 1800);
      return;
    }
    if (!c) {
      // A raised glass nobody answered comes down. A toast that is under way carries on to its end.
      if (toast) {
        toast.wanting = false;
        for (const part of Object.values(toast.parts)) if (part?.mode === 'offer') goBack(part);
      }
      return;
    }
    if (!toast || toast.n !== c.n) {
      dropToast();
      toast = { n: c.n, from: c.from, phase: c.phase, parts: {}, wanting: false, clinkAt: null, touched: false };
    }
    toast.phase = c.phase;
    if (c.phase === 'offer') {
      toast.wanting = true;
    } else if (c.phase === 'clink') {
      startClink();
    } else {
      toast.wanting = false;
      for (const part of Object.values(toast.parts)) if (part?.mode === 'offer') goBack(part);
      options.onBubble(other(c.from), 'Not now', 'neutral', 1800);
    }
    schedule();
  }

  /** Moves the glasses along. Returns true while there is anything to draw. */
  function stepToast(t: number): boolean {
    const tt = toast;
    if (!tt) return false;
    if (tt.wanting && !tt.parts[tt.from] && startPart(tt.from, 'offer', t, 0)) tt.wanting = false;
    for (const part of Object.values(tt.parts)) {
      if (!part) continue;
      // The game has the hands first: if it took this one, the glass goes back and the toast is off for this side.
      if (hands[part.side].main.track !== part.track) {
        toastTaken(part);
        endPart(part, true);
        continue;
      }
      if (part.mode === 'offer' && tt.clinkAt !== null && t >= tt.clinkAt) {
        part.mode = 'clink';
        part.start = tt.clinkAt;
        part.local0 = HOLD_AT;
        retrack(part);
      }
      const { pose, local } = toastOf(part, t);
      const g = glasses[part.side][part.index];
      g.group.position.set(pose.glass[0], pose.glass[1], pose.glass[2]);
      g.group.rotation.set(0, part.side === 'opp' ? Math.PI : 0, 0, 'YXZ');
      if (part.mode === 'clink') {
        if (!part.cheered && local >= CLINK_AT) {
          part.cheered = true;
          options.onBubble(part.side, 'Cheers!', 'friendly', 1900);
        }
        if (local >= TOAST_MS) {
          endPart(part, false);
          continue;
        }
      } else if (part.mode === 'back' && local <= 0) {
        endPart(part, false);
        continue;
      }
    }
    const parts = Object.values(tt.parts).filter((p): p is ToastPart => !!p);
    // The touch, once: when every glass that is coming has got there. A spark between two, and the camera feels it.
    if (tt.clinkAt !== null && !tt.touched) {
      const coming = parts.filter((p) => p.mode === 'clink');
      if (coming.length > 0 && coming.every((p) => toastLocal(p, t) >= CLINK_AT)) {
        tt.touched = true;
        if (coming.length === 2) puffs.spark(CLINK_POINT, 0.6);
        options.onBeat('clink', coming[0].side);
        impact(0.01);
      }
    }
    if (parts.length === 0 && !tt.wanting && tt.phase !== 'offer') toast = null;
    return parts.length > 0 || tt.wanting;
  }

  // ---- keeping the scene in step with the game
  function showDie(rig: DieRig, value: number | null, round: number, index: number, side: Side, yaw: number) {
    rig.value = value;
    rig.mesh.material = dieMaterials(value);
    rig.rest = value === null ? hiddenQuat(round, index, side, yaw) : restQuat(value, yaw);
  }

  function syncDice(side: Side, snap: TableSnapshot, plays: PlayEvent[], newRound: boolean, first: boolean) {
    const values = snap[side].dice;
    const list = rigs[side];
    while (list.length > values.length) removeDie(list.pop() as DieRig);
    const spots = diceSpots(values.length, side, snap.round);
    const cardPlayed = plays.some((p) => p.kind === 'card');
    const rolledBy = plays.some((p) => p.kind === 'reroll' && p.side === side);
    const changed: number[] = [];
    // Dice that were hidden and are now shown (a Peek, or the round being scored): they turn over where they lie.
    const flips: Array<{ i: number; hidden: THREE.MeshLambertMaterial[] }> = [];
    values.forEach((value, i) => {
      const isNew = i >= list.length;
      const rig = isNew ? addDie(side) : list[i];
      const spot = spots[i];
      rig.spot = { x: spot.x, z: spot.z };
      const differs = isNew || newRound || first || rig.value !== value;
      if (!differs) {
        if (!rig.anim) placeDie(rig, [spot.x, DIE_REST_Y, spot.z], rig.rest);
        return;
      }
      const wasHidden = !isNew && rig.value === null && value !== null;
      const hidden = rig.mesh.material as THREE.MeshLambertMaterial[];
      showDie(rig, value, snap.round, i, side, spot.yaw);
      changed.push(i);
      if (wasHidden && !newRound && !first) flips.push({ i, hidden });
    });
    if (changed.length === 0) return;

    const seeds = (i: number) => seedOf(snap.round, i, side === 'me' ? 5 : 6, list[i].value ?? 0);
    // Round starts and free rerolls are thrown by hand. A card effect makes the die hop on its own.
    const byHand = newRound || first || (side === 'me' ? !cardPlayed : rolledBy);
    if (options.reducedMotion) {
      for (const i of changed) {
        const r = list[i];
        placeDie(r, [r.spot.x, DIE_REST_Y, r.spot.z], r.rest);
      }
      return;
    }
    const t0 = now();
    // Shown dice: one after another, each keeping its old face until it is edge-on.
    flips.forEach(({ i, hidden }, n) => {
      const r = list[i];
      const shown = r.mesh.material as THREE.MeshLambertMaterial[];
      r.mesh.material = hidden;
      const toss = makeFlip([r.spot.x, r.spot.z], r.rest, seeds(i));
      r.anim = { start: t0 + n * 170, toss, carry: null, swap: { at: tossMs(toss) * 0.5, mats: shown } };
    });
    const isFlip = new Set(flips.map((f) => f.i));
    const thrown = changed.filter((i) => !isFlip.has(i));
    if (thrown.length === 0) {
      schedule();
      return;
    }
    if (byHand) {
      const row: [number, number] = [thrown.reduce((a, i) => a + list[i].spot.x, 0) / thrown.length, spots[thrown[0]].z];
      const from = throwFrom(side, row);
      for (const i of thrown) {
        const r = list[i];
        const at: Vec3 = [r.mesh.position.x, Math.max(DIE_REST_Y, r.mesh.position.y), r.mesh.position.z];
        const f: Vec3 = [from[0] + (i - (list.length - 1) / 2) * 0.1, from[1], from[2]];
        r.anim = {
          start: t0,
          toss: makeToss([f[0], f[2]], [r.spot.x, r.spot.z], r.rest, seeds(i), f[1] - DIE_REST_Y),
          carry: { side, row, at },
        };
      }
      runHand(hands[side].main, THROW_MS, (ms) => throwHand(side, row, ms));
    } else {
      for (const i of thrown) {
        const r = list[i];
        r.anim = { start: t0, toss: makeToss([r.spot.x, r.spot.z], [r.spot.x, r.spot.z], r.rest, seeds(i)), carry: null };
      }
    }
    schedule();
  }

  function refreshPicks() {
    for (const side of SIDES) {
      const picker = pickers[side];
      rigs[side].forEach((rig, i) => {
        const marks = lastSnap?.[side].marks[i];
        const mask = marks ? marksMask(marks) : 0;
        rig.marks.visible = mask !== 0;
        if (mask !== 0) rig.marks.material = ringMat(mask);
        const can = !!picker?.enabled[i];
        const picked = !!picker?.selected.includes(i);
        const hot = hover?.side === side && hover.index === i;
        rig.pick.visible = can || picked;
        rig.pick.material = picked || hot ? pickedMat : hintMat;
        const wantLift = picked ? 0.16 : hot ? 0.08 : 0;
        rig.liftGoal = wantLift;
        if (rig.lift !== wantLift) {
          if (options.reducedMotion) {
            rig.lift = wantLift;
            if (!rig.anim) placeDie(rig, [rig.spot.x, DIE_REST_Y, rig.spot.z], rig.rest);
          } else schedule();
        }
      });
    }
    draw();
  }

  // ---- cards
  function newCard(): THREE.Mesh {
    const m = new THREE.Mesh(cardGeo, backMats.slice());
    scene.add(m);
    return m;
  }

  /** Where the player's own hand is, for a card that has just been played from it. */
  function handOrigin(side: Side, card: CardName | undefined): CardPose {
    if (side === 'opp') return { pos: [0.2, 0.9, -2.6], yaw: Math.PI, pitch: -0.6 };
    if (card && origin && origin.card === card && now() - origin.t < 120000) {
      const r = host.getBoundingClientRect();
      const x = ((origin.x - r.left) / Math.max(1, r.width)) * 2 - 1;
      const y = -(((origin.y - r.top) / Math.max(1, r.height)) * 2 - 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(x, y), camera);
      const d = ray.ray.direction;
      if (d.y < -0.05) {
        const k = (ray.ray.origin.y - 2.0) / -d.y;
        const hit = ray.ray.origin.clone().addScaledVector(d, k);
        return { pos: [Math.max(-3.5, Math.min(3.5, hit.x)), 2.0, Math.min(5.2, hit.z)], yaw: 0, pitch: -0.7 };
      }
    }
    return { pos: [0, 2.2, 4.9], yaw: 0, pitch: -0.7 };
  }

  function say(text: string, category: CardCategory, side: Side) {
    options.onToast(text, category, side);
  }

  function launchPlay(side: Side, card: CardName, category: CardCategory, from: CardPose, delay: number, verb: string) {
    const mesh = newCard();
    const mats = backMats.slice();
    mats[3] = frontMat(category);
    mesh.material = mats;
    setCardPose(mesh, from);
    const slot = pileSpot(pile.length + flying.length);
    const name = side === 'me' ? labels.myName : labels.oppName;
    say(`${name} ${verb} ${card}`, category, side);
    if (options.reducedMotion) {
      setCardPose(mesh, { pos: [slot.x, slot.y, slot.z], yaw: slot.yaw, pitch: -Math.PI });
      pile.push({ mesh, side });
      capPile();
      return;
    }
    const flight: CardFlight = { start: now() + delay, from, kind: 'play', to: slot, side };
    flying.push({ mesh, flight, side, handDone: false });
    const cardAt = (ms: number): Vec3 => playPose(from, side, slot, Math.min(ms, PLAY_MS)).pos;
    runHand(hands[side].off, HOVER_IN_MS + 520, (ms) => carryHand(side, cardAt, HOVER_IN_MS * 0.92, ms), delay);
    schedule();
  }

  function syncCards(side: Side, count: number, placed: { me: number; opp: number }) {
    const list = cards[side];
    // Flipped cards were already taken out of the list when they were played. Any others that are gone
    // were swept away because the round ended.
    while (list.length > count) {
      const c = list.pop() as CardRig;
      c.flight = null;
      leaving.push({ mesh: c.mesh, start: now(), dir: side === 'me' ? 1 : -1 });
      schedule();
    }
    const spots = cardSpots(count, side);
    spots.forEach((spot, i) => {
      let c = list[i];
      const isNew = !c;
      if (!c) {
        c = { mesh: newCard(), flight: null, goal: spot, pitch: 0, flip: null };
        list.push(c);
      }
      c.goal = spot;
      if (!isNew) return;
      const mesh = c.mesh;
      if (options.reducedMotion || lastSnap === null) {
        mesh.position.set(spot.x, spot.y, spot.z);
        mesh.rotation.set(0, spot.yaw, 0, 'YXZ');
      } else if (placed[side] > 0) {
        // Set face down just now: it flies in from the hand it came out of.
        placed[side]--;
        const from = handOrigin(side, side === 'me' ? origin?.card : undefined);
        c.flight = { start: now(), from, kind: 'place', to: spot, side };
        setCardPose(mesh, from);
        const cardAt = (ms: number): Vec3 => placePose(from.pos, from.yaw, spot, Math.min(ms, PLACE_MS)).pos;
        runHand(hands[side].off, PLACE_MS + 450, (ms) => carryHand(side, cardAt, PLACE_MS * 0.9, ms));
      } else {
        // It just appeared (a card drawn into the table some other way): drop it in.
        mesh.position.set(spot.x, spot.y + 0.9, spot.z);
        mesh.rotation.set(0, spot.yaw, 0, 'YXZ');
        tween(260, (u) => (mesh.position.y = spot.y + (1 - u) * (1 - u) * 0.9));
      }
    });
  }

  function update(input: TableInput) {
    const { snap, events } = input;
    labels = input.labels;
    const first = lastSnap === null;
    const newRound = snap.round !== lastRound;

    // A fresh match: put everything back, as it was at the start.
    if (!first && snap.me.losses === 0 && snap.opp.losses === 0 && (shownLosses.me > 0 || shownLosses.opp > 0 || ko)) resetMatch();

    setStandee(labels.oppAvatar ?? 3);
    const mine = avatarColors(labels.myAvatar ?? 1);
    const theirs = avatarColors(labels.oppAvatar ?? 3);
    hands.me.main.rig.setColors(mine.skin, mine.shirt);
    hands.me.off.rig.setColors(mine.skin, mine.shirt);
    hands.opp.main.rig.setColors(theirs.skin, theirs.shirt);
    hands.opp.off.rig.setColors(theirs.skin, theirs.shirt);

    // What just happened on the table. The feed counts up, so anything above the last id seen is new.
    const newest = events.plays.length ? events.plays[events.plays.length - 1].id : 0;
    if (newest < lastFeedId) lastFeedId = 0;
    const fresh = first ? [] : events.plays.filter((p) => p.id > lastFeedId);
    lastFeedId = Math.max(lastFeedId, newest);
    if (newRound && !first) clearPile();

    // True only on the update that first shows a scored round.
    const scoredNow = !first && lastOutcome === null && snap.outcome !== null;
    lastOutcome = snap.outcome;
    syncDice('opp', snap, fresh, newRound, first);
    syncDice('me', snap, fresh, newRound, first);
    reactToScore(snap, scoredNow);

    // Cards that were played first (flipped face-down ones leave their place), then those set down.
    playCards(snap, fresh);
    const placed = { me: 0, opp: 0 };
    for (const p of fresh) if (p.kind === 'faceDown') placed[p.side]++;
    syncCards('me', snap.me.faceDown, placed);
    syncCards('opp', snap.opp.faceDown, placed);
    revealCards(snap, scoredNow, first);
    syncFan(snap.opp.hand, first);

    syncGlasses(snap, events);

    if (snap.target !== lastTarget) {
      chipTex.image = chipCanvas(snap.target);
      chipTex.needsUpdate = true;
      lastTarget = snap.target;
      chipPop = options.reducedMotion || first ? -1000 : now();
      chipThumped = chipPop < 0;
    }

    syncGestures(input.emotes);
    syncToast(input.cheer);

    pickers = input.pickers;
    lastRound = snap.round;
    lastSnap = snap;
    refreshPicks();
  }

  /**
   * Cards that were just played. One that was lying face down picks itself up from where it lay and flips,
   * and one played from hand flies in from the hand. Either way it shows its face, then lands on the pile.
   */
  function playCards(snap: TableSnapshot, plays: PlayEvent[]) {
    const avail: Record<Side, number> = { me: Math.max(0, cards.me.length - snap.me.faceDown), opp: Math.max(0, cards.opp.length - snap.opp.faceDown) };
    let stagger = 0;
    const fromTable = (side: Side, card: CardName, category: CardCategory, verb: string, wait: number): boolean => {
      if (options.reducedMotion || avail[side] <= 0) return false;
      const rig = cards[side].pop();
      if (!rig) return false;
      avail[side]--;
      const from: CardPose = { pos: [rig.mesh.position.x, rig.mesh.position.y, rig.mesh.position.z], yaw: rig.mesh.rotation.y, pitch: 0 };
      const mats = backMats.slice();
      mats[3] = frontMat(category);
      rig.mesh.material = mats;
      const slot = pileSpot(pile.length + flying.length);
      flying.push({ mesh: rig.mesh, flight: { start: now() + wait, from, kind: 'play', to: slot, side }, side, handDone: false });
      say(`${side === 'me' ? labels.myName : labels.oppName} ${verb} ${card}`, category, side);
      const cardAt = (ms: number): Vec3 => playPose(from, side, slot, Math.min(ms, PLAY_MS)).pos;
      runHand(hands[side].off, HOVER_IN_MS + 520, (ms) => carryHand(side, cardAt, HOVER_IN_MS * 0.92, ms), wait);
      schedule();
      return true;
    };
    for (const p of plays) {
      if (p.kind !== 'card' || !p.card || !p.category) continue;
      // The defense that answered it was lying face down, so it comes from the table.
      if (p.answer) {
        const answerSide = other(p.side);
        if (!fromTable(answerSide, p.answer.card, p.answer.category, 'flipped', stagger + 500)) {
          launchPlay(answerSide, p.answer.card, p.answer.category, handOrigin(answerSide, p.answer.card), stagger + 500, 'flipped');
        }
      }
      if (!fromTable(p.side, p.card, p.category, 'played', stagger)) {
        launchPlay(p.side, p.card, p.category, handOrigin(p.side, p.card), stagger, 'played');
      }
      stagger += 900;
    }
  }

  /**
   * The round has just been scored: once the other side's dice have been turned over, the winner's dice hop
   * and the loser's flinch. A tie moves nothing. This is only for show, and everyone already sees the result.
   */
  function reactToScore(snap: TableSnapshot, scoredNow: boolean) {
    if (!scoredNow || options.reducedMotion || snap.outcome === null || snap.outcome === 'tie') return;
    const wait = 1000 + 170 * Math.max(0, rigs.opp.length - 1);
    const t0 = now() + wait;
    for (const side of SIDES) {
      const won = side === snap.outcome;
      rigs[side].forEach((rig, i) => {
        rig.react = { kind: won ? 'hop' : 'flinch', start: t0 + i * (won ? 110 : 50) };
      });
    }
    schedule();
  }

  /**
   * When the round is scored, the cards that were still face down turn over (everyone is shown them on the result
   * panel). They go one at a time after the dice. If this is the first look at an already scored round, or motion
   * is off, they are simply lying face up.
   */
  function revealCards(snap: TableSnapshot, scoredNow: boolean, first: boolean) {
    for (const side of SIDES) {
      const faces = snap[side].faceDownShown;
      if (faces.length === 0) continue;
      cards[side].forEach((c, i) => {
        const category = faces[i];
        if (!category || c.pitch !== 0 || c.flip) return;
        const front = frontMat(category);
        if (first || options.reducedMotion || !scoredNow) {
          if (!first && !options.reducedMotion) return;
          const mats = backMats.slice();
          mats[3] = front;
          c.mesh.material = mats;
          c.pitch = -Math.PI;
          c.mesh.rotation.set(c.pitch, c.goal.yaw, 0, 'YXZ');
          return;
        }
        c.flip = { start: now() + 800 + 170 * Math.max(0, rigs.opp.length - 1) + (side === 'opp' ? 0 : 130) + i * 230, front };
      });
    }
    schedule();
  }

  /** A played card goes back to the hand it came from: it is seen to leave, not to shrink away. */
  function sendHome(card: { mesh: THREE.Mesh; side: Side }, wait: number) {
    const m = card.mesh;
    const from: CardPose = { pos: [m.position.x, m.position.y, m.position.z], yaw: m.rotation.y, pitch: m.rotation.x };
    returning.push({ mesh: m, side: card.side, from, start: now() + wait });
    schedule();
  }

  /** The heap only holds so many: when one more lands, the one at the bottom is taken home. */
  function capPile() {
    while (pile.length > PILE_MAX) {
      const old = pile.shift();
      if (old) sendHome(old, 0);
    }
  }

  /**
   * The next round: the cards on the pile go home, the top one first. At the start of a new match they are just put
   * away, because nothing that came before it is still on the table.
   */
  function clearPile(instant = false) {
    const cards = pile.splice(0);
    if (instant) {
      for (const c of cards) scene.remove(c.mesh);
    } else {
      cards.reverse().forEach((c, i) => sendHome(c, options.reducedMotion ? 0 : i * RETURN_GAP_MS));
    }
    schedule();
  }

  function syncFan(count: number, instant: boolean) {
    const n = Math.min(count, 9);
    while (fan.length > n) {
      const c = fan.pop() as THREE.Mesh;
      fanGoal.pop();
      scene.remove(c);
    }
    const added: number[] = [];
    while (fan.length < n) {
      const c = new THREE.Mesh(fanGeo, fanMats);
      scene.add(c);
      added.push(fan.length);
      fan.push(c);
      fanGoal.push({ x: 0, y: 0, z: 0, rz: 0 });
    }
    const spread = Math.min(0.2, 1.1 / Math.max(1, n));
    fan.forEach((c, i) => {
      const a = (i - (n - 1) / 2) * spread;
      const goal = { x: 0.2 + Math.sin(a) * 1.1, y: 0.4 + Math.cos(a) * 0.36 + i * 0.001, z: -2.98 - i * 0.012, rz: -a };
      fanGoal[i] = goal;
      c.scale.setScalar(0.78);
      if (instant || options.reducedMotion) {
        c.position.set(goal.x, goal.y, goal.z);
        c.rotation.set(-0.28, 0, goal.rz);
      } else if (added.includes(i)) {
        // A card dealt in: it drops from above the back of the table and fans out with the others.
        c.position.set(goal.x + 1.4, goal.y + 1.3, goal.z - 0.5);
        c.rotation.set(-0.28, 0, goal.rz + 0.9);
      } else c.rotation.x = -0.28;
    });
    if (!instant) schedule();
  }

  function syncGlasses(snap: TableSnapshot, events: TableEvents) {
    const shot = events.shot;
    for (const side of SIDES) {
      const losses = snap[side].losses;
      const list = glasses[side];
      const isNewShot = !!shot && shot.id !== lastShotId && shot.side === side && losses > shownLosses[side];
      const lastIndex = Math.min(GLASS_COUNT - 1, Math.max(0, losses - 1));
      // The glasses this shot drinks: the last one, or the last two after All In (fewer if that is all that are left).
      const wanted = shot ? Math.max(1, Math.min(shot.drinks, GLASS_COUNT)) : 1;
      const drinks = Math.max(1, Math.min(wanted, GLASS_COUNT - Math.max(0, losses - wanted), lastIndex + 1));
      const firstIndex = lastIndex - drinks + 1;
      list.forEach((g, i) => {
        const wantDrunk = i < losses;
        const animating = (drink?.side === side && drink.index === i) || (nextDrink?.side === side && nextDrink.index === i) || holdsGlass(side, i);
        if (animating) return;
        if (isNewShot && i >= firstIndex && i <= lastIndex) return;
        if (g.drunk !== wantDrunk || (!wantDrunk && !g.drunk && g.group.rotation.z !== 0)) setGlass(side, i, wantDrunk);
        g.coaster.visible = i === Math.min(losses, GLASS_COUNT - 1) && losses < GLASS_COUNT;
      });
      if (isNewShot && shot) {
        startDrink(side, firstIndex, shot.elapsed, shot.eliminated, drinks);
        list.forEach((g, i) => (g.coaster.visible = i === Math.min(losses, GLASS_COUNT - 1) && losses < GLASS_COUNT));
      }
      shownLosses[side] = losses;
    }
    if (shot) lastShotId = shot.id;
    // The very first look at a match that is already over: the loser is already down.
    if (!ko && shot?.eliminated && (shot.elapsed === null || options.reducedMotion)) {
      ko = { side: shot.side, start: now() - DRINK_MS - 1 };
    }
  }

  function resetMatch() {
    dropToast();
    toastKey = '';
    puffs.clear();
    ko = null;
    drink = null;
    nextDrink = null;
    standeeGroup.rotation.x = 0;
    standeeShadow.visible = true;
    stars.forEach((s) => (s.visible = false));
    glasses.me.forEach((_, i) => setGlass('me', i, false));
    glasses.opp.forEach((_, i) => setGlass('opp', i, false));
    shownLosses.me = 0;
    shownLosses.opp = 0;
    clearPile(true);
    for (const r of returning.splice(0)) scene.remove(r.mesh);
  }

  let bufferKey = '';
  let painted = false;
  function resize() {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    // A coarse picture on purpose, and a whole number of screen pixels to each of its pixels, so none comes out wider
    // than its neighbours (see pixels.ts).
    const size = bufferSize(w, h, window.devicePixelRatio || 1);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const key = `${size.w}x${size.h}`;
    if (key !== bufferKey) {
      bufferKey = key;
      renderer.setPixelRatio(1);
      // Changing the size empties the picture, so it is drawn again at once: waiting for the next frame would show a
      // blank table for a moment each time the window, or the guide beside it, changes size.
      renderer.setSize(size.w, size.h, false);
    }
    // The camera's shape changed even when the picture's size did not, so draw it again either way. Until the first
    // frame has run the scene is not placed yet, so that one is left to the frame.
    if (painted) renderer.render(scene, camera);
    draw();
  }

  // Moving the window to a screen with another display scale, or zooming, changes how big a screen pixel is.
  let scaleQuery: MediaQueryList | null = null;
  const onScale = () => {
    watchScale();
    resize();
  };
  function watchScale() {
    scaleQuery?.removeEventListener('change', onScale);
    scaleQuery = typeof matchMedia === 'function' ? matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`) : null;
    scaleQuery?.addEventListener('change', onScale);
  }
  watchScale();

  const lost = (e: Event) => {
    e.preventDefault();
    options.onLost();
  };
  host.addEventListener('webglcontextlost', lost);

  // Nothing is drawn while the table is scrolled out of sight or the tab is in the background.
  const seen =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver((entries) => {
          onScreen = entries.some((e) => e.isIntersecting);
          if (onScreen) draw();
        });
  seen?.observe(host);
  const visible = () => {
    if (!document.hidden) draw();
  };
  document.addEventListener('visibilitychange', visible);

  resize();

  return {
    update,
    noteCardOrigin(card, x, y) {
      origin = { card, x, y, t: now() };
    },
    handsFree: () => handsFree('me'),
    mainFree: () => !hands.me.main.track,
    resize,
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      seen?.disconnect();
      scaleQuery?.removeEventListener('change', onScale);
      document.removeEventListener('visibilitychange', visible);
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerleave', leave);
      host.removeEventListener('click', click);
      host.removeEventListener('webglcontextlost', lost);
      host.style.cursor = '';
      for (const side of SIDES) rigs[side].forEach((r) => (r.shadow.material as THREE.Material).dispose());
      shadowMat.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
