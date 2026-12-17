/**
 * The hands. Each is a blocky mitt built from boxes with an ink outline: a palm, four fingers of two
 * joints each, a two-joint thumb, a cuff and a long sleeve that reaches off the edge of the picture.
 * They are our own simple shapes, bent by one number (how closed the fist is), and they take their
 * skin and sleeve colours from the player's avatar.
 */
import * as THREE from 'three';
import type { HandKind, HandPose } from './layout';

export interface HandRig {
  group: THREE.Group;
  apply(pose: HandPose): void;
  setColors(skin: string, sleeve: string): void;
}

type Keep = <T extends { dispose(): void }>(x: T) => T;

const INK = 0x160d1f;

interface Finger {
  base: THREE.Group;
  tip: THREE.Group;
  /** How far this finger curls compared with the others. */
  weight: number;
}

/** Builds a hand that points along -z. `kind` only decides which side the thumb is on. */
export function createHand(kind: HandKind, armLength: number, keep: Keep): HandRig {
  const skin = keep(new THREE.MeshLambertMaterial({ color: 0xf1c8a0, emissive: 0x2a1408 }));
  const sleeve = keep(new THREE.MeshLambertMaterial({ color: 0xe8456b }));
  const cuff = keep(new THREE.MeshLambertMaterial({ color: 0xf6ecd2 }));
  const line = keep(new THREE.LineBasicMaterial({ color: INK }));

  const geoCache = new Map<string, { box: THREE.BoxGeometry; edges: THREE.EdgesGeometry }>();
  const part = (w: number, h: number, d: number, mat: THREE.Material): THREE.Mesh => {
    const key = `${w}/${h}/${d}`;
    let geo = geoCache.get(key);
    if (!geo) {
      const box = keep(new THREE.BoxGeometry(w, h, d));
      geo = { box, edges: keep(new THREE.EdgesGeometry(box)) };
      geoCache.set(key, geo);
    }
    const m = new THREE.Mesh(geo.box, mat);
    m.add(new THREE.LineSegments(geo.edges, line));
    return m;
  };

  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  const hand = new THREE.Group();
  // A little bigger than life, so the fingers read in a small picture.
  hand.scale.setScalar(1.3);
  root.add(hand);

  // Palm, then wrist, cuff and sleeve running back towards the player.
  const palm = part(0.58, 0.17, 0.52, skin);
  palm.position.set(0, 0, -0.26);
  hand.add(palm);
  const wrist = part(0.42, 0.15, 0.2, skin);
  wrist.position.set(0, -0.01, 0.1);
  hand.add(wrist);
  const cuffBand = part(0.56, 0.32, 0.16, cuff);
  cuffBand.position.set(0, -0.02, 0.28);
  hand.add(cuffBand);
  const arm = part(0.46, 0.3, armLength, sleeve);
  arm.position.set(0, -0.03, 0.36 + armLength / 2);
  hand.add(arm);

  // Fingers: index to little finger, left to right as seen from above.
  const lengths: Array<[number, number, number]> = [
    [0.27, 0.2, 1],
    [0.3, 0.22, 1.05],
    [0.27, 0.2, 1.1],
    [0.21, 0.16, 1.15],
  ];
  const fingers: Finger[] = lengths.map(([a, b, weight], i) => {
    const x = -0.215 + i * 0.143;
    const base = new THREE.Group();
    base.rotation.order = 'YXZ';
    base.position.set(x, 0, -0.52);
    const seg1 = part(0.12, 0.13, a, skin);
    seg1.position.z = -a / 2;
    base.add(seg1);
    const tip = new THREE.Group();
    tip.position.z = -a;
    const seg2 = part(0.115, 0.12, b, skin);
    seg2.position.z = -b / 2;
    tip.add(seg2);
    base.add(tip);
    hand.add(base);
    return { base, tip, weight };
  });

  // Thumb: on the inside, pointing forwards and a little across.
  const side = kind === 'main' ? -1 : 1;
  const thumbBase = new THREE.Group();
  thumbBase.rotation.order = 'YXZ';
  thumbBase.position.set(side * 0.3, 0, -0.14);
  const t1 = part(0.14, 0.14, 0.24, skin);
  t1.position.z = -0.12;
  thumbBase.add(t1);
  const thumbTip = new THREE.Group();
  thumbTip.position.z = -0.24;
  const t2 = part(0.13, 0.13, 0.2, skin);
  t2.position.z = -0.1;
  thumbTip.add(t2);
  thumbBase.add(thumbTip);
  hand.add(thumbBase);

  return {
    group: root,
    apply(pose) {
      root.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
      root.rotation.y = pose.yaw;
      root.rotation.x = pose.pitch;
      root.rotation.z = pose.roll ?? 0;
      const c = Math.min(1, Math.max(0, pose.curl));
      for (const f of fingers) {
        f.base.rotation.x = -c * 1.25 * f.weight;
        f.tip.rotation.x = -c * 1.35 * f.weight;
      }
      // The thumb folds across the fingers as the hand closes.
      thumbBase.rotation.y = -side * (0.6 - c * 0.9);
      thumbBase.rotation.x = -c * 0.35;
      thumbTip.rotation.x = -c * 0.7;
    },
    setColors(skinColor, sleeveColor) {
      skin.color.set(skinColor);
      sleeve.color.set(sleeveColor);
    },
  };
}
