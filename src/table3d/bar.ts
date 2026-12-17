/**
 * The bar around the table: floor, wallpaper and panelling, a back bar with rows of bottles, two pendant
 * lamps with a cone of light each, a neon sign, wall lamps, a candle and a few specks of dust drifting in
 * the light. All of it is boxes, cylinders and small canvas pictures made in code. Every bottle is the
 * same kind of shape with its own colour, so there are no models to load or to copy.
 */
import * as THREE from 'three';
import { Rng } from '../engine/rng';
import {
  CREAM,
  backlightCanvas,
  coneCanvas,
  flameCanvas,
  floorTile,
  glowCanvas,
  neonCanvas,
  panelTile,
  texture,
  wallpaperTile,
} from './textures';

type Keep = <T extends { dispose(): void }>(x: T) => T;

export interface Bar {
  /** Moves the flame, the neon and the dust. `t` is in seconds. */
  update(t: number): void;
}

const BACK_Z = -7.6;
const BAR_Z = -7.0;
const BOTTLE_COLORS = ['#c27a1c', '#2f7a4a', '#7a1f2e', '#2a7a86', '#7fa8c8', '#5a3418', '#6a3a7a', '#b8a04a'];

export function buildBar(scene: THREE.Scene, keep: Keep): Bar {
  const group = new THREE.Group();
  scene.add(group);

  const lambert = (color: number | string, extra: Partial<THREE.MeshLambertMaterialParameters> = {}) =>
    keep(new THREE.MeshLambertMaterial({ color, ...extra }));
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(keep(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    group.add(m);
    return m;
  };
  const plane = (w: number, h: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(keep(new THREE.PlaneGeometry(w, h)), mat);
    m.position.set(x, y, z);
    group.add(m);
    return m;
  };

  // ---- floor and walls
  const floorMap = keep(texture(floorTile(), { crisp: true, repeat: [12, 8] }));
  const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(40, 24)), lambert(0xffffff, { map: floorMap }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -1.7, -4);
  group.add(floor);

  const wallMap = keep(texture(wallpaperTile(), { crisp: true, repeat: [8, 4] }));
  plane(32, 9, lambert(0xc8b4c0, { map: wallMap }), 0, 3.2, BACK_Z - 0.4);
  const panelMap = keep(texture(panelTile(), { crisp: true, repeat: [26, 2] }));
  plane(32, 2.4, lambert(0xd0c0b0, { map: panelMap }), 0, -0.4, BACK_Z - 0.38);
  // A dark rail where the panelling meets the paper.
  box(32, 0.14, 0.12, lambert('#2a160c'), 0, 0.85, BACK_Z - 0.34);

  // ---- the back bar: a counter, a lit panel, a shelf, and bottles on both
  const wood = lambert('#4a2a18');
  const woodLight = lambert('#7a4a2c');
  const brass = lambert('#c9a24a', { emissive: 0x2a1c04 });
  box(10.2, 1.5, 0.9, wood, 0, -0.1, BAR_Z); // the counter
  box(10.4, 0.16, 1.05, woodLight, 0, 0.72, BAR_Z); // its top
  const glow = keep(texture(backlightCanvas(), { crisp: true }));
  plane(9.8, 3.6, keep(new THREE.MeshBasicMaterial({ map: glow })), 0, 2.45, BACK_Z - 0.3);
  box(10.2, 0.14, 0.7, woodLight, 0, 1.78, BAR_Z - 0.25); // the shelf
  box(0.22, 4.0, 0.7, wood, -5.0, 2.2, BAR_Z - 0.25);
  box(0.22, 4.0, 0.7, wood, 5.0, 2.2, BAR_Z - 0.25);
  box(10.2, 0.12, 0.7, brass, 0, 4.15, BAR_Z - 0.25);

  const bodyGeo = keep(new THREE.CylinderGeometry(0.16, 0.17, 0.62, 8));
  const neckGeo = keep(new THREE.CylinderGeometry(0.05, 0.08, 0.3, 8));
  const labelGeo = keep(new THREE.CylinderGeometry(0.172, 0.172, 0.2, 8));
  const bottleMat = keep(new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x180c06 }));
  const labelMat = keep(new THREE.MeshLambertMaterial({ color: CREAM, emissive: 0x2a2418 }));
  const rows: Array<{ y: number; z: number }> = [
    { y: 0.8, z: BAR_Z - 0.05 },
    { y: 1.85, z: BAR_Z - 0.3 },
  ];
  const perRow = 24;
  const bodies = new THREE.InstancedMesh(bodyGeo, bottleMat, rows.length * perRow);
  const necks = new THREE.InstancedMesh(neckGeo, bottleMat, rows.length * perRow);
  const labels = new THREE.InstancedMesh(labelGeo, labelMat, rows.length * perRow);
  const r = new Rng(17);
  const tmp = new THREE.Object3D();
  const color = new THREE.Color();
  rows.forEach((row, ri) => {
    for (let i = 0; i < perRow; i++) {
      const n = ri * perRow + i;
      const k = 0.85 + r.next() * 0.45;
      const x = -4.6 + (i + (r.next() - 0.5) * 0.2) * (9.2 / (perRow - 1));
      tmp.rotation.set(0, 0, 0);
      tmp.scale.set(0.9 + r.next() * 0.3, k, 0.9 + r.next() * 0.3);
      tmp.position.set(x, row.y + 0.31 * k, row.z);
      tmp.updateMatrix();
      bodies.setMatrixAt(n, tmp.matrix);
      color.set(BOTTLE_COLORS[r.int(0, BOTTLE_COLORS.length - 1)]);
      bodies.setColorAt(n, color);
      tmp.scale.set(1, k, 1);
      tmp.position.set(x, row.y + 0.62 * k + 0.13 * k, row.z);
      tmp.updateMatrix();
      necks.setMatrixAt(n, tmp.matrix);
      necks.setColorAt(n, color);
      tmp.scale.set(0.9 + r.next() * 0.2, k, 0.9 + r.next() * 0.2);
      tmp.position.set(x, row.y + 0.3 * k, row.z);
      tmp.updateMatrix();
      labels.setMatrixAt(n, tmp.matrix);
    }
  });
  bodies.instanceMatrix.needsUpdate = true;
  necks.instanceMatrix.needsUpdate = true;
  labels.instanceMatrix.needsUpdate = true;
  if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
  if (necks.instanceColor) necks.instanceColor.needsUpdate = true;
  group.add(bodies, necks, labels);
  keep({ dispose: () => { bodies.dispose(); necks.dispose(); labels.dispose(); } });

  // ---- the sign on the left wall, and a framed poster on the right
  const glowTex = keep(texture(neonCanvas(true), { crisp: false }));
  const signTex = keep(texture(neonCanvas(false), { crisp: true }));
  const signGlowMat = keep(new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  const signMat = keep(new THREE.MeshBasicMaterial({ map: signTex, transparent: true }));
  const signX = -7.2;
  plane(3.7, 1.23, signGlowMat, signX, 2.9, BACK_Z - 0.2);
  box(3.5, 1.17, 0.08, lambert('#160d1f'), signX, 2.9, BACK_Z - 0.3);
  plane(3.34, 1.11, signMat, signX, 2.9, BACK_Z - 0.25);
  const poster = lambert('#1d1228');
  box(2.1, 2.6, 0.08, lambert('#c9a24a'), 7.2, 2.7, BACK_Z - 0.3);
  box(1.9, 2.4, 0.1, poster, 7.2, 2.7, BACK_Z - 0.28);
  // Six pips on the poster, so it is a picture of a die.
  const pip = lambert('#f6ecd2', { emissive: 0x2a2418 });
  for (const [px, py] of [[-0.4, 0.7], [0.4, 0.7], [-0.4, 0], [0.4, 0], [-0.4, -0.7], [0.4, -0.7]]) {
    box(0.3, 0.3, 0.06, pip, 7.2 + px, 2.7 + py, BACK_Z - 0.22);
  }

  // ---- lamps: wall lamps at the sides, and two pendants over the table
  const glowMap = keep(texture(glowCanvas()));
  const glowMat = (c: number, o: number) => keep(new THREE.SpriteMaterial({ map: glowMap, color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false }));
  for (const x of [-8.4, 8.4, -3.2, 3.2]) {
    const s = new THREE.Sprite(glowMat(0xffb85a, 0.7));
    s.scale.set(2.2, 2.2, 1);
    s.position.set(x, 2.6, BACK_Z - 0.1);
    group.add(s);
    box(0.28, 0.5, 0.2, brass, x, 2.4, BACK_Z - 0.25);
  }

  const shadeGeo = keep(new THREE.CylinderGeometry(0.22, 0.8, 0.55, 14, 1, true));
  const shadeMat = lambert('#2a1624', { side: THREE.DoubleSide, emissive: 0x180a10 });
  const rimMat = brass;
  const bulbGeo = keep(new THREE.SphereGeometry(0.2, 8, 6));
  const bulbMat = keep(new THREE.MeshBasicMaterial({ color: 0xfff0c0 }));
  const coneTex = keep(texture(coneCanvas()));
  const coneMat = keep(new THREE.MeshBasicMaterial({ map: coneTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const coneGeo = keep(new THREE.CylinderGeometry(0.62, 2.1, 3.4, 18, 1, true));
  const cordGeo = keep(new THREE.BoxGeometry(0.04, 3, 0.04));
  for (const x of [-2.7, 2.7]) {
    const lamp = new THREE.Group();
    lamp.position.set(x, 3.3, -2.2);
    const shade = new THREE.Mesh(shadeGeo, shadeMat);
    lamp.add(shade);
    const rim = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.82, 0.82, 0.05, 14)), rimMat);
    rim.position.y = -0.27;
    lamp.add(rim);
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.y = -0.22;
    lamp.add(bulb);
    const cord = new THREE.Mesh(cordGeo, lambert('#160d1f'));
    cord.position.y = 1.55;
    lamp.add(cord);
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.y = -0.28 - 1.7;
    lamp.add(cone);
    const halo = new THREE.Sprite(glowMat(0xffd890, 0.85));
    halo.scale.set(1.8, 1.8, 1);
    halo.position.y = -0.25;
    lamp.add(halo);
    group.add(lamp);
  }

  // ---- candle on the far right corner of the rim (the opponent's glasses stand on the left)
  const candle = new THREE.Group();
  candle.position.set(4.68, 0.26, -2.55);
  const wax = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.13, 0.15, 0.42, 8)), lambert(CREAM, { emissive: 0x3a3020 }));
  wax.position.y = 0.21;
  const dish = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.28, 0.24, 0.06, 10)), brass);
  dish.position.y = 0.03;
  candle.add(dish, wax);
  const flame = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: keep(texture(flameCanvas(), { crisp: true })), transparent: true })));
  flame.scale.set(0.22, 0.34, 1);
  flame.position.y = 0.6;
  const flameGlow = new THREE.Sprite(glowMat(0xffa040, 0.8));
  flameGlow.scale.set(1.5, 1.5, 1);
  flameGlow.position.y = 0.6;
  candle.add(flameGlow, flame);
  group.add(candle);

  // ---- dust in the light
  const COUNT = 46;
  const dustSeed = new Float32Array(COUNT * 4);
  const dustPos = new Float32Array(COUNT * 3);
  const dr = new Rng(5);
  for (let i = 0; i < COUNT; i++) {
    dustSeed[i * 4] = -4 + dr.next() * 8;
    dustSeed[i * 4 + 1] = dr.next();
    dustSeed[i * 4 + 2] = -3 + dr.next() * 6;
    dustSeed[i * 4 + 3] = 0.6 + dr.next() * 0.8;
  }
  const dustGeo = keep(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, keep(new THREE.PointsMaterial({ map: glowMap, color: 0xffe2a8, size: 0.16, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false })));
  dust.frustumCulled = false;
  group.add(dust);

  function update(t: number) {
    // Flame: a quick, uneven flicker.
    const f = 1 + Math.sin(t * 13) * 0.08 + Math.sin(t * 23.7) * 0.06;
    flame.scale.set(0.22 * (2 - f), 0.34 * f, 1);
    flameGlow.material.opacity = 0.7 + Math.sin(t * 9) * 0.1 + Math.sin(t * 17) * 0.06;
    // Neon: steady, with a short stutter every few seconds.
    const stutter = Math.sin(t * 0.9) > 0.985 ? 0.35 : 1;
    signGlowMat.opacity = (0.8 + Math.sin(t * 2.1) * 0.06) * stutter;
    // Dust: floats up slowly and wobbles sideways, then comes back round at the bottom.
    for (let i = 0; i < COUNT; i++) {
      const sx = dustSeed[i * 4];
      const sy = dustSeed[i * 4 + 1];
      const sz = dustSeed[i * 4 + 2];
      const speed = dustSeed[i * 4 + 3];
      const y = (sy + t * 0.018 * speed) % 1;
      dustPos[i * 3] = sx + Math.sin(t * 0.3 * speed + i) * 0.4;
      dustPos[i * 3 + 1] = 0.3 + y * 3.0;
      dustPos[i * 3 + 2] = sz + Math.cos(t * 0.25 * speed + i * 1.7) * 0.3;
    }
    dustGeo.attributes.position.needsUpdate = true;
  }
  update(0);

  return { update };
}
