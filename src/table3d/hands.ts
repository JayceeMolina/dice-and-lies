/**
 * The hands. Each is a blocky mitt built from boxes with an ink outline: a palm, four fingers of two
 * joints each, a two-joint thumb and a cuff, with a sleeve that stretches from the cuff to the shoulder,
 * so the arm always joins the body however far the hand reaches. They are our own simple shapes, bent by
 * one number (how closed the fist is), and they take their skin and sleeve colours from the player's avatar.
 */
import * as THREE from 'three';
import { HAND_FLOOR, HAND_SCALE, TABLE, type HandKind, type HandPose, type Vec3 } from './layout';
import { CIG, FLAME_AT, LIGHTER } from './smoke';
import { flameCanvas, glowCanvas, texture } from './textures';

/** What a hand can hold. Each is hidden until asked for, and is fixed to the hand so it moves with it. */
export interface HandProps {
  /** Puts a cigarette between the fingers. `ember` is how far its end has caught (0 to 1), `glow` how brightly it burns. */
  cigarette(on: boolean, ember?: number, glow?: number): void;
  /** Puts a lighter in the fist. `flame` is the size of its flame, 0 for none. */
  lighter(on: boolean, flame?: number): void;
  /** Where the end of the cigarette is in the world, as of the last `apply`. */
  emberWorld(out: THREE.Vector3): THREE.Vector3;
}

export interface HandRig {
  props: HandProps;
  group: THREE.Group;
  /** Poses the hand, and stretches the sleeve from its wrist to `shoulder` (world space). */
  apply(pose: HandPose, shoulder: Vec3): void;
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
export function createHand(kind: HandKind, keep: Keep): HandRig {
  const skin = keep(new THREE.MeshLambertMaterial({ color: 0xf1c8a0, emissive: 0x3c2010 }));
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

  const outer = new THREE.Group();
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  outer.add(root);
  const hand = new THREE.Group();
  // A little bigger than life, so the fingers read in a small picture.
  hand.scale.setScalar(HAND_SCALE);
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
  // The sleeve is not part of the hand: it is a box of length 1 that is stretched from the wrist to the shoulder.
  // Nearly square, so it looks right however the hand is turned about the arm.
  const wristPoint = new THREE.Object3D();
  wristPoint.position.set(0, -0.03, 0.3);
  hand.add(wristPoint);
  const arm = part(0.39, 0.39, 1, sleeve);
  outer.add(arm);
  const wrist3 = new THREE.Vector3();
  const shoulder3 = new THREE.Vector3();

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


  // ---- things to hold. Fixed to the hand, so they follow every turn of the wrist.
  const bare = (w: number, h: number, d: number, mat: THREE.Material): THREE.Mesh => {
    const m = new THREE.Mesh(keep(new THREE.BoxGeometry(w, h, d)), mat);
    return m;
  };
  const paper = keep(new THREE.MeshLambertMaterial({ color: 0xf6ecd2, emissive: 0x2a2418 }));
  const filterMat = keep(new THREE.MeshLambertMaterial({ color: 0xd9a066, emissive: 0x2a1a0c }));
  const tipMat = keep(new THREE.MeshBasicMaterial({ color: 0x6b6575 }));
  // The cigarette is built along -z from the end of the filter, then turned and placed where the fingers hold it.
  const cigarette = new THREE.Group();
  cigarette.name = 'cigarette';
  const cigLen = CIG.length;
  const filterLen = 0.17;
  const filterPart = bare(0.075, 0.075, filterLen, filterMat);
  filterPart.position.z = -filterLen / 2;
  const stick = bare(0.07, 0.07, cigLen - filterLen - 0.06, paper);
  stick.position.z = -filterLen - (cigLen - filterLen - 0.06) / 2;
  const tip = bare(0.078, 0.078, 0.07, tipMat);
  tip.position.z = -cigLen + 0.035;
  const emberPoint = new THREE.Object3D();
  emberPoint.position.z = -cigLen - 0.04;
  const glowMat = keep(new THREE.SpriteMaterial({ map: keep(texture(glowCanvas())), color: 0xff7a2e, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  const glow = new THREE.Sprite(glowMat);
  glow.position.copy(emberPoint.position);
  cigarette.add(filterPart, stick, tip, emberPoint, glow);
  cigarette.rotation.order = 'YXZ';
  cigarette.rotation.set(CIG.rx, CIG.ry, 0);
  cigarette.position.set(CIG.at[0], CIG.at[1], CIG.at[2]);
  cigarette.visible = false;
  hand.add(cigarette);

  // The lighter lies across the fist: its long side runs from the little finger to the thumb, and the cap is out past the
  // thumb side of the palm. `side` mirrors it for the hand that has its thumb on the other side.
  const steel = keep(new THREE.MeshLambertMaterial({ color: 0x9a96ad, emissive: 0x1a1824 }));
  const brass = keep(new THREE.MeshLambertMaterial({ color: 0xd9a63a, emissive: 0x2a1c06 }));
  const lighter = new THREE.Group();
  lighter.name = 'lighter';
  const flip = side === 1 ? 1 : -1;
  const [lw, lh, ld] = LIGHTER.size;
  const lighterBody = part(lw, lh, ld, steel);
  lighterBody.position.set(flip * LIGHTER.at[0], LIGHTER.at[1], LIGHTER.at[2]);
  const lighterCap = part(0.09, lh * 0.9, ld * 0.95, brass);
  lighterCap.position.set(flip * (LIGHTER.at[0] + lw / 2 + 0.03), LIGHTER.at[1], LIGHTER.at[2]);
  const flameMat = keep(new THREE.SpriteMaterial({ map: keep(texture(flameCanvas(), { crisp: true })), transparent: true, depthWrite: false }));
  const flameSprite = new THREE.Sprite(flameMat);
  flameSprite.position.set(flip * FLAME_AT[0], FLAME_AT[1], FLAME_AT[2]);
  const flameGlow = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: glowMat.map, color: 0xffa040, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })));
  flameGlow.position.copy(flameSprite.position);
  lighter.add(lighterBody, lighterCap, flameSprite, flameGlow);
  lighter.visible = false;
  flameSprite.visible = false;
  hand.add(lighter);
  const tipOff = new THREE.Color(0x6b6575);
  const tipOn = new THREE.Color(0xff6a2a);

  const props: HandProps = {
    cigarette(on, ember = 0, brightness = 1) {
      cigarette.visible = on;
      if (!on) return;
      tipMat.color.copy(tipOff).lerp(tipOn, Math.min(1, ember));
      glowMat.opacity = Math.min(1, ember * (0.3 + 0.3 * brightness));
      glow.scale.setScalar(0.16 + 0.17 * brightness * ember);
    },
    lighter(on, flame = 0) {
      lighter.visible = on;
      flameSprite.visible = on && flame > 0.02;
      if (!on) return;
      flameSprite.scale.set(0.2 * flame, 0.3 * flame, 1);
      flameGlow.material.opacity = 0.7 * flame;
      flameGlow.scale.setScalar(0.5 * flame);
    },
    emberWorld(out) {
      return emberPoint.getWorldPosition(out);
    },
  };

  return {
    props,
    group: outer,
    apply(pose, shoulder) {
      // Over the table (cloth and rim) a hand never goes below the floor, so it cannot sink into the wood.
      const over = Math.abs(pose.pos[0]) < TABLE.halfW + TABLE.rim && Math.abs(pose.pos[2]) < TABLE.halfD + TABLE.rim;
      root.position.set(pose.pos[0], over ? Math.max(HAND_FLOOR, pose.pos[1]) : pose.pos[1], pose.pos[2]);
      root.rotation.y = pose.yaw;
      root.rotation.x = pose.pitch;
      root.rotation.z = pose.roll ?? 0;
      const clamp = (v: number) => Math.min(1, Math.max(0, v));
      const c = clamp(pose.curl);
      fingers.forEach((f, i) => {
        const fc = clamp(pose.fingers?.[i] ?? c);
        f.base.rotation.x = -fc * 1.25 * f.weight;
        f.tip.rotation.x = -fc * 1.35 * f.weight;
      });
      // The thumb folds across the fingers as the hand closes, unless the pose sets it by itself.
      const tc = clamp(pose.thumb ?? c);
      thumbBase.rotation.y = -side * (pose.thumbOut ?? 0.6 - tc * 0.9);
      thumbBase.rotation.x = -tc * 0.35;
      thumbTip.rotation.x = -tc * 0.7;

      // The sleeve runs from the wrist to the shoulder.
      root.updateMatrixWorld(true);
      wristPoint.getWorldPosition(wrist3);
      shoulder3.set(shoulder[0], shoulder[1], shoulder[2]);
      const length = wrist3.distanceTo(shoulder3);
      arm.visible = length > 0.05;
      if (arm.visible) {
        arm.position.copy(wrist3).lerp(shoulder3, 0.5);
        arm.scale.set(1, 1, length);
        arm.lookAt(shoulder3);
      }
    },
    setColors(skinColor, sleeveColor) {
      skin.color.set(skinColor);
      sleeve.color.set(sleeveColor);
    },
  };
}
