/**
 * 3D visuals for the items (Milestone 6), built only from primitives and a
 * canvas texture: no model or image files.
 *
 * The TV renders the whole scene once per player per frame, so everything here
 * is deliberately cheap: geometries and materials are created once at module
 * level and shared by every instance, and each object uses only a few meshes
 * ("draw calls"):
 *
 *   item box   2   (cube + glow shell)
 *   peel       1   (one merged, vertex-coloured geometry: see peelModel.ts; internal id `slick`)
 *   ricochet   3   (hub + bumpers + trail)
 *   seeker     4   (body + nose + fins + exhaust)
 *   hunter     6   (orb + spikes + two wings + eye + trail; a spiky winged violet orb)
 *   decoy      2   (a RED-tinted copy of the item box: cube + glow shell)
 *   nova aura  3   (two shells + one Points object for sparkles)
 *   rocket     7   (canopy + nose + engine + fins + lights + two flame layers; shown only on a kart that is a Rocket)
 *   storm      8   (cloud puffs + bolt; shown over a kart for about a second after the strike)
 *
 * Because geometry/materials are shared, removing an entity needs no disposal;
 * the Nova and Storm effects own per-instance materials (it has its own dispose()).
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ItemEntity, ItemEntityKind, ItemId } from '../sim/items/types';
import { buildPeelGeometry } from './peelModel';

// ---------------------------------------------------------------------------
// Item box
// ---------------------------------------------------------------------------

/** How high the box hovers above its origin (the ground), in metres. */
const BOX_HOVER = 1.0;

// Bevels use a single shaded material across all six faces. The bright trim
// is baked into the texture, keeping the mark legible without transparency.
const boxCubeGeo = new RoundedBoxGeometry(1.14,1.14,1.14,2,.15);
const boxShellGeo = new RoundedBoxGeometry(1.4, 1.4, 1.4, 2, 0.3);
function getQuestionTexture(fake=false): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c=document.createElement('canvas');
  c.width=c.height=192;
  const ctx=c.getContext('2d')!;
  const glass=ctx.createLinearGradient(38,4,139,188);
  glass.addColorStop(0,fake?'#ff997a':'#7affff');
  glass.addColorStop(.46,fake?'#ff2847':'#2a9eff');
  glass.addColorStop(1,fake?'#ad003a':'#6b26ea');
  ctx.fillStyle=glass;
  ctx.fillRect(0,0,192,192);
  ctx.beginPath();ctx.roundRect(20,20,152,152,30);
  ctx.fillStyle=fake?'#b60030':'#28238b';ctx.fill();
  ctx.strokeStyle=fake?'#ffdaba':'#b5ffff';ctx.lineWidth=6;ctx.stroke();
  ctx.beginPath();ctx.moveTo(23,55);ctx.quadraticCurveTo(26,21,55,23);
  ctx.lineTo(160,25);ctx.lineTo(24,106);ctx.fillStyle='#ffffff32';ctx.fill();
  ctx.font='1000 134px system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillStyle='#19154d';ctx.fillText('?',96,99);ctx.fillStyle='#fffce5';ctx.fillText('?',96,92);
  const tex=new THREE.CanvasTexture(c);
  tex.colorSpace=THREE.SRGBColorSpace;
  tex.anisotropy=4;
  return tex;
}

let boxCubeMat: THREE.MeshBasicMaterial | undefined;
const boxShellMat = new THREE.MeshBasicMaterial({
  color: '#47eaff',
  transparent: true,
  opacity: 0.22,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  side: THREE.BackSide,
});

function crate(cubeMat:THREE.Material, shellMat:THREE.Material) {
  const root=new THREE.Group(), pivot=new THREE.Group();
  pivot.name='pivot';
  pivot.position.y=BOX_HOVER;
  const shell=new THREE.Mesh(boxShellGeo,shellMat);
  shell.name='shell';
  pivot.add(new THREE.Mesh(boxCubeGeo,cubeMat),shell);
  root.add(pivot);
  return root;
}
export function buildItemBox(): THREE.Object3D {
  boxCubeMat ??= new THREE.MeshBasicMaterial({map:getQuestionTexture()});
  return crate(boxCubeMat,boxShellMat);
}

/** Spin and bob an item box. `phase` (radians) offsets boxes so they don't move in lockstep. */
export function animateItemBox(obj: THREE.Object3D, timeSeconds: number, phase = 0): void {
  const pivot = obj.getObjectByName('pivot');
  if (!pivot) return;
  pivot.rotation.y = timeSeconds * 1.6 + phase;
  pivot.rotation.x = Math.sin(timeSeconds * 1.1 + phase) * 0.18;
  pivot.position.y = BOX_HOVER + Math.sin(timeSeconds * 2.2 + phase) * 0.16;
  const shell = pivot.getObjectByName('shell');
  if (shell) shell.scale.setScalar(1 + Math.sin(timeSeconds * 4 + phase) * 0.05); // gentle glow pulse
  pivot.rotation.z = Math.sin(timeSeconds*1.3+phase)*.13;
}

// ---------------------------------------------------------------------------
// Peel (internal id `slick`): a 3-D fruit peel lying on the road
// ---------------------------------------------------------------------------

const peelGeo = buildPeelGeometry();
const peelMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: '#331900' });

/** The peel sits exactly on the ground: the sim's `y` already includes a 2 cm gap (see sim/items/groundPose.ts). */
const PEEL_HEIGHT = 0;
const PROJECTILE_HEIGHT = 0.6;
/** The Hunter flies higher: it hovers over the road like a bird of prey. */
const HUNTER_HEIGHT = 1.5;

function buildSlick(): THREE.Object3D {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(peelGeo, peelMat));
  return g;
}

// ---------------------------------------------------------------------------
// Ricochet (bright orb with ring band and trailing streak)
// ---------------------------------------------------------------------------

// Merge enamel and mechanical details into one vertex-coloured draw call.
function enamel(parts: [THREE.BufferGeometry,string][]) {
  return mergeGeometries(parts.map(([source,tint])=>{
    const geo=source.index ? source.toNonIndexed() : source;
    geo.deleteAttribute('uv');
    const n=geo.attributes.position.count, rgb=new Float32Array(n*3);
    const color=new THREE.Color(tint);
    for(let i=0;i<n;i++) color.toArray(rgb,3*i);
    geo.setAttribute('color',new THREE.BufferAttribute(rgb,3));
    return geo;
  }))!;
}
const ceramic = new THREE.MeshStandardMaterial({vertexColors:true,roughness:.32,metalness:.12,side:THREE.DoubleSide});
const luminous = new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
const ink='#14203a', lime='#ccff51';
// A sprung wheel with six protruding rubber cushions. The bright hubs and
// diagonal belt stay readable when the ball is rolling straight at the camera.
const ricoBallGeo = enamel([
  [new THREE.SphereGeometry(.36,24,16),'#00bf76'],
  ...[-1,1].flatMap((side):[THREE.BufferGeometry,string][]=>[
    [new THREE.CylinderGeometry(.283,.283,.12,24).rotateX(Math.PI/2).translate(0,0,.229*side),ink],
    [new THREE.TorusGeometry(.212,.039,7,24).translate(0,0,.3*side),'#6bff48'],
    [new THREE.SphereGeometry(.159,16,10).scale(1,1,.66).translate(0,0,.291*side),'#00ef95'],
  ]),
  ...Array.from({length:6},(_,i):[THREE.BufferGeometry,string]=>[
    new RoundedBoxGeometry(.3,.204,.34,2,.062).translate(0,.37,0).rotateZ(i*Math.PI/3),ink]),
]);
const ricoRingGeo = enamel([
  ...Array.from({length:6},(_,i):[THREE.BufferGeometry,string]=>[
    new RoundedBoxGeometry(.242,.131,.385,2,.038).translate(0,.42,0).rotateZ(i*Math.PI/3),lime]),
  ...[-1,1].map((side):[THREE.BufferGeometry,string]=>[
    new THREE.TorusGeometry(.29,.021,6,24).translate(0,0,.215*side),'#43ffaf']),
]);
// Streak is a cone behind the ball (toward -Z), tip pointing away from the direction of travel.
const ricoTrailGeo = mergeGeometries([-.19,0,.19].map(x=>new THREE.ConeGeometry(x===0?.136:.061,x===0?1.2:.85,8,1,true).rotateX(-Math.PI/2).translate(x,.05,x===0?-.9:-.75)))!;
// Ricochet is GREEN (the Decoy is red, the Hunter violet, the Seeker pink-white).
const ricoBallMat=ceramic, ricoRingMat=luminous;
const ricoTrailMat = new THREE.MeshBasicMaterial({
  color: '#4dff7a',
  transparent: true,
  opacity: 0.45,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  side: THREE.DoubleSide,
});

function buildRicochet(): THREE.Object3D {
  const g = new THREE.Group();
  const spin = new THREE.Group(); // rotates around the flight axis
  spin.name = 'spin';
  const wheel = new THREE.Group();
  wheel.add(new THREE.Mesh(ricoBallGeo, ricoBallMat),new THREE.Mesh(ricoRingGeo, ricoRingMat));
  wheel.rotation.set(-.24,.61,.24);
  spin.add(wheel);
  g.add(spin, new THREE.Mesh(ricoTrailGeo, ricoTrailMat));
  return g;
}

// ---------------------------------------------------------------------------
// Seeker (small missile, nose along +Z)
// ---------------------------------------------------------------------------

const seekBodyGeo=enamel([
  [new THREE.CapsuleGeometry(.18,.43,5,14).rotateX(Math.PI/2).translate(0,0,-.05),'#f4f7ff'],
  [new THREE.TorusGeometry(.166,.036,7,18).translate(0,0,.25),ink],
  [new THREE.TorusGeometry(.163,.031,7,18).translate(0,0,-.27),ink],
  [new THREE.CylinderGeometry(.14,.16,.13,12).rotateX(Math.PI/2).translate(0,0,-.39),ink],
  [new THREE.TorusGeometry(.12,.03,6,16).translate(0,0,-.45),'#ffb42d'],
  [new THREE.SphereGeometry(.115,12,8).scale(1,.64,1.28).translate(0,.14,.04),'#00bcf5'],
]);
const seekNoseGeo = new THREE.ConeGeometry(0.17, 0.3, 12).rotateX(Math.PI / 2).translate(0, 0, 0.45);
// Four swept fins merged into one geometry (one draw call).
const seekFinsGeo = (() => {
  const fin = new THREE.BufferGeometry();
  // A flat triangle in the local XZ plane (x = outwards, z = along the missile), double sided via material.
  fin.setAttribute('position', new THREE.Float32BufferAttribute([0.1, 0, 0.0, 0.4, 0, -0.3, 0.1, 0, -0.3], 3));
  fin.computeVertexNormals();
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) parts.push(fin.clone().rotateZ((i * Math.PI) / 2).translate(0, 0, -0.1));
  return mergeGeometries(parts)!;
})();
const seekFlameGeo = new THREE.ConeGeometry(0.12, 0.6, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.75);
const seekBodyMat = ceramic;
const seekNoseMat = new THREE.MeshLambertMaterial({ color: '#ff3d6e', emissive: '#6a0a28' });
const seekFinMat = new THREE.MeshLambertMaterial({ color: '#ff3d6e', side: THREE.DoubleSide });
const seekFlameMat = new THREE.MeshBasicMaterial({
  color: new THREE.Color('#ffb347').multiplyScalar(3),
  transparent: true,
  opacity: 0.85,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});

function buildSeeker(): THREE.Object3D {
  const g = new THREE.Group();
  g.scale.setScalar(1.22);
  const flame = new THREE.Mesh(seekFlameGeo, seekFlameMat);
  flame.name = 'flame';
  g.add(
    new THREE.Mesh(seekBodyGeo, seekBodyMat),
    new THREE.Mesh(seekNoseGeo, seekNoseMat),
    new THREE.Mesh(seekFinsGeo, seekFinMat),
    flame,
  );
  return g;
}

// ---------------------------------------------------------------------------
// Hunter: a spiky, winged violet orb with a glaring eye (it flies nose-first along +Z)
// ---------------------------------------------------------------------------

const hunterOrbGeo = new THREE.IcosahedronGeometry(0.42, 1);
// Twelve gold spikes sticking out of the orb in all directions, merged into one geometry.
const hunterSpikesGeo = (() => {
  const dirs: THREE.Vector3[] = [];
  const phi = (1 + Math.sqrt(5)) / 2;
  for (const [a, b] of [[1, phi], [-1, phi], [1, -phi], [-1, -phi]]) {
    dirs.push(new THREE.Vector3(0, a, b), new THREE.Vector3(a, b, 0), new THREE.Vector3(b, 0, a));
  }
  const parts = dirs.map((d) => {
    const g = new THREE.ConeGeometry(0.1, 0.38, 6).translate(0, 0.42 + 0.1, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    return g;
  });
  return mergeGeometries(parts)!;
})();
// Three swept golden vanes on each side. The eye stays level as the shell rolls.
const hunterWingGeo=enamel([0,1,2].map((i):[THREE.BufferGeometry,string]=>[
  new THREE.SphereGeometry(1,9,6).scale(.46-.08*i,.115,.17)
    .rotateZ(.6-.23*i).translate(.64-.05*i,.21-.14*i,-.08-i*.13),
  ['#ffec76','#ffb10d','#ff671c'][i],
]));
const hunterEyeGeo=enamel([-1,1].flatMap((side):[THREE.BufferGeometry,string][]=>[
  [new THREE.SphereGeometry(1,16,10).scale(.377,.231,.14).translate(0,.015,side*.35),ink],
  [new THREE.SphereGeometry(1,16,10).scale(.319,.163,.113).translate(0,.015,side*.412),'#fff7e6'],
  [new THREE.SphereGeometry(1,12,8).scale(.119,.15,.042).translate(0,.015,side*.51),'#ff205b'],
  [new THREE.SphereGeometry(1,10,8).scale(.057,.105,.032).translate(0,.015,side*.54),ink],
  [new THREE.SphereGeometry(.036,8,6).translate(-.051,.092,side*.568),'#ffffec'],
]));
const hunterTrailGeo = new THREE.ConeGeometry(0.34, 2.2, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -1.5);
const hunterOrbMat = new THREE.MeshLambertMaterial({ color: '#7333dd', emissive: '#32117b', emissiveIntensity: .7 });
const hunterSpikeMat = new THREE.MeshLambertMaterial({ color: '#ffd24a', emissive: '#b57a00' });
const hunterWingMat=luminous, hunterEyeMat=luminous;
const hunterTrailMat = new THREE.MeshBasicMaterial({
  color: '#9a5cff',
  transparent: true,
  opacity: 0.5,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  side: THREE.DoubleSide,
});

function buildHunter(): THREE.Object3D {
  const g = new THREE.Group();
  const spin = new THREE.Group(); // the spiky ball rolls; the wings and eye do not
  spin.name = 'spin';
  spin.add(new THREE.Mesh(hunterOrbGeo, hunterOrbMat), new THREE.Mesh(hunterSpikesGeo, hunterSpikeMat));
  const wingL = new THREE.Mesh(hunterWingGeo, hunterWingMat);
  wingL.name = 'wingL';
  const wingR = new THREE.Mesh(hunterWingGeo, hunterWingMat);
  wingR.name = 'wingR';
  wingR.scale.x = -1; // mirror (the double-sided material hides the flipped winding)
  g.add(spin, wingL, wingR, new THREE.Mesh(hunterEyeGeo, hunterEyeMat), new THREE.Mesh(hunterTrailGeo, hunterTrailMat));
  return g;
}

// ---------------------------------------------------------------------------
// Contrast the pickup's cool blue face with a scarlet decoy.
let decoyCubeMat: THREE.MeshBasicMaterial | undefined;
const decoyShellMat = boxShellMat.clone();
decoyShellMat.color.set('#ff3824');
export function buildDecoyBox(): THREE.Object3D {
  decoyCubeMat ??= new THREE.MeshBasicMaterial({map:getQuestionTexture(true)});
  return crate(decoyCubeMat,decoyShellMat);
}

export function buildEntityMesh(kind: ItemEntityKind): THREE.Object3D {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.name = 'body';
  if (kind === 'slick') {
    body.position.y = PEEL_HEIGHT;
    body.add(buildSlick());
  } else if (kind === 'decoy') {
    body.position.y = 0; // the box hovers by itself (see buildDecoyBox)
    body.add(buildDecoyBox());
  } else {
    body.position.y = kind === 'hunter' ? HUNTER_HEIGHT : PROJECTILE_HEIGHT;
    body.add(kind === 'ricochet' ? buildRicochet() : kind === 'hunter' ? buildHunter() : buildSeeker());
  }
  root.add(body);
  root.userData.kind = kind;
  return root;
}

/** Apply an entity's position/heading and animate it (spin, wobble, drag bounce). */
export function updateEntityMesh(obj: THREE.Object3D, entity: ItemEntity, timeSeconds: number): void {
  obj.position.set(entity.x, entity.y, entity.z);
  // Yaw first, then tilt in the object's own frame (same order as the kart bodies), so a Peel can lie on a slope.
  obj.rotation.order = 'YXZ';
  obj.rotation.set(entity.pitch ?? 0, entity.heading, entity.roll ?? 0);
  const body = obj.getObjectByName('body');
  if (!body) return;
  const t = timeSeconds + entity.uid * 0.7; // offset so neighbours don't pulse together
  switch (entity.kind) {
    case 'slick': {
      // Lying on the road: no animation at all (nothing to sink or float). While dragged it hangs behind the
      // kart: the front edge is lifted, it swings a little and bounces as it scrapes along.
      if (entity.trailing) {
        body.position.y = PEEL_HEIGHT + 0.14 + Math.abs(Math.sin(t * 9)) * 0.09;
        body.rotation.set(0.32 + Math.sin(t * 7) * 0.1, Math.sin(t * 4) * 0.12, Math.sin(t * 5.3) * 0.12);
      } else {
        body.position.y = PEEL_HEIGHT;
        body.rotation.set(0, 0, 0);
      }
      break;
    }
    case 'decoy': {
      // A dragged decoy hangs low and bounces; a dropped one floats and spins like a real box.
      animateItemBox(body, timeSeconds, entity.uid);
      if (entity.trailing) body.position.y = -0.35 + Math.abs(Math.sin(t * 8)) * 0.1;
      else body.position.y = 0;
      break;
    }
    case 'hunter': {
      const spin = body.getObjectByName('spin');
      if (spin) {
        spin.rotation.z = timeSeconds * 9 + entity.uid;
        spin.rotation.x = timeSeconds * 4;
      }
      const flap = Math.sin(t * 22) * 0.55;
      const wl = body.getObjectByName('wingL');
      const wr = body.getObjectByName('wingR');
      if (wl) wl.rotation.z = flap;
      if (wr) wr.rotation.z = -flap;
      body.position.y = HUNTER_HEIGHT + Math.sin(t * 7) * 0.08;
      break;
    }
    case 'ricochet': {
      const spin = body.getObjectByName('spin');
      if (spin) spin.rotation.z = timeSeconds * 9 + entity.uid;
      body.position.y = PROJECTILE_HEIGHT + Math.sin(t * 8) * 0.04;
      break;
    }
    case 'seeker': {
      const flame = body.getObjectByName('flame');
      if (flame) flame.scale.set(1, 1, 0.8 + 0.4 * Math.abs(Math.sin(t * 40)));
      body.rotation.z = Math.sin(t * 6) * 0.08; // slight roll so it feels alive
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// Nova aura (invincibility shell around a kart)
// ---------------------------------------------------------------------------

const auraGeo = new THREE.SphereGeometry(1, 20, 14);
const SPARKLES = 12;

export interface NovaAura {
  /** Add as a child of the kart's root group. Hidden while inactive. */
  object: THREE.Object3D;
  update(timeSeconds: number, active: boolean): void;
  /** Free the per-instance materials/geometry (call when the kart is removed). */
  dispose(): void;
}

/** Two color-cycling additive shells (slightly bigger than a ~1.9 m kart) plus orbiting sparkles. */
export function buildNovaAura(): NovaAura {
  const makeMat = (opacity: number, side: THREE.Side) =>
    new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side });
  const innerMat = makeMat(0.28, THREE.FrontSide);
  const outerMat = makeMat(0.18, THREE.BackSide);

  const group = new THREE.Group();
  group.visible = false;
  group.position.y = 0.45; // center roughly on the kart body
  const inner = new THREE.Mesh(auraGeo, innerMat);
  inner.scale.set(0.9, 0.7, 1.25);
  const outer = new THREE.Mesh(auraGeo, outerMat);
  outer.scale.set(1.1, 0.9, 1.5);
  group.add(inner, outer);

  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKLES * 3), 3));
  const sparkMat = new THREE.PointsMaterial({ size: 0.28, color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  sparks.frustumCulled = false;
  group.add(sparks);

  const color = new THREE.Color();
  return {
    object: group,
    update(t, active) {
      group.visible = active;
      if (!active) return;
      // Cycle the hue over time; the two shells are a third of a turn apart.
      innerMat.color.copy(color.setHSL((t * 0.6) % 1, 0.95, 0.6));
      outerMat.color.copy(color.setHSL((t * 0.6 + 0.33) % 1, 0.95, 0.6));
      sparkMat.color.copy(color.setHSL((t * 0.6 + 0.66) % 1, 0.9, 0.75));
      const s = 1 + Math.sin(t * 7) * 0.04;
      inner.scale.set(0.9 * s, 0.7 * s, 1.25 * s);
      const so = 1 + Math.sin(t * 5 + 1) * 0.07;
      outer.scale.set(1.1 * so, 0.9 * so, 1.5 * so);
      outerMat.opacity = 0.2 + Math.sin(t * 9) * 0.06; // flickering corona
      const pos = sparkGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < SPARKLES; i++) {
        const a = t * 3 + (i / SPARKLES) * Math.PI * 2;
        pos.setXYZ(i, Math.cos(a) * 1.05, Math.sin(t * 2 + i * 1.7) * 0.5, Math.sin(a) * 1.45);
      }
      pos.needsUpdate = true;
    },
    dispose() {
      innerMat.dispose();
      outerMat.dispose();
      sparkMat.dispose();
      sparkGeo.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Rocket shell: the glowing capsule a kart is wrapped in while it is a Rocket
// ---------------------------------------------------------------------------

/** Shared (module-level) geometry and materials: every kart's shell uses the same ones, so a shell costs no memory beyond its Group. */
// Radius and axial position along the kart's +Z axis.
function hull(profile: number[][], sides = 32) {
  return new THREE.LatheGeometry(profile.map(([r,z])=>new THREE.Vector2(r,z)), sides).rotateX(Math.PI/2);
}
const band = (r:number, z:number, w:number) => new THREE.TorusGeometry(r,w,8,32).translate(0,0,z);
const hotPink = '#f01969', ivory = '#fff9ed', indigo = '#4723ad';
const shellParts = (() => {
  // The front fairing and rear engine leave a clear window around the driver.
  const canopy = hull([[.91,-1.14],[1.03,-.95],[1.09,-.4],[1.07,.34],[.99,.86],[.88,1.16]]);
  const nose = enamel([
    [hull([[.95,.76],[1.02,.81],[1.01,1.04],[.96,1.27],[.87,1.54],[.79,1.72]]),hotPink],
    [hull([[.79,1.72],[.68,1.93],[.49,2.2],[.24,2.45],[.09,2.54],[0,2.56]]),ivory],
    [band(.79,1.72,.04),ink], [band(1,.82,.055),ivory],
    [band(.99,1.13,.036),'#ffbc29'],
  ]);
  const engine = enamel([
    [hull([[.68,-1.99],[.89,-1.78],[1,-1.42],[1.03,-.99],[.98,-.94]]),hotPink],
    [band(1,-.98,.057),ivory],[band(.95,-1.59,.07),indigo],
    [hull([[0,-2.12],[.54,-2.12],[.77,-2.24],[.84,-2.18],[.75,-1.9],[.78,-1.79]]),ink],
    [band(.78,-2.21,.055),ivory],
  ]);
  // Broad swept wings with a contrasting inset, mirrored around the nozzle.
  const fins: [THREE.BufferGeometry,string][] = [];
  for (const angle of [-1.32,1.32,0]) {
    const shape=new THREE.Shape();
    shape.moveTo(-.79,.83);
    shape.quadraticCurveTo(-1.45,1.82,-2.37,1.8);
    shape.lineTo(-2.1,1.04);
    shape.lineTo(-1.78,.67);
    shape.closePath();
    const blade=new THREE.ExtrudeGeometry(shape,{depth:.11,bevelThickness:.045,bevelSize:.045,bevelSegments:2,curveSegments:6})
      .translate(0,0,-.055).rotateY(-Math.PI/2);
    if (angle===0) blade.scale(1,.86,1);
    fins.push([blade.rotateZ(angle),indigo]);
    const tip=new THREE.CapsuleGeometry(.099,.54,3,9).rotateX(Math.PI/2)
      .translate(0,angle===0?1.45:1.69,-2.1).rotateZ(angle);
    fins.push([tip,ivory]);
  }
  const lights: [THREE.BufferGeometry,string][] = [[band(.59,-2.206,.053),'#43faff']];
  for(let j=0;j<12;j++){
    lights.push([new THREE.BoxGeometry(.105,.185,.07).translate(0,.68,-2.235).rotateZ(j*Math.PI/6),'#ffbd3d']);
  }
  for(const sign of [-1,1]){
    const rail = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sign*.8,-.46,-1.12),new THREE.Vector3(sign*.94,-.48,0),new THREE.Vector3(sign*.8,-.43,.99)]);
    fins.push([new THREE.TubeGeometry(rail,12,.12,8),hotPink]);
    lights.push([new THREE.TubeGeometry(rail,12,.066,8).translate(sign*.093,.072,0),'#fff39c']);
  }
  return {
    canopy,nose,engine,fins:enamel(fins),lights:enamel(lights),
    flame:hull([[0,-1.65],[.26,-1.02],[.49,-.42],[.46,0]],16),
    core:hull([[0,-1.15],[.29,-.65],[.36,-.22],[.32,0]],16),
  };
})();
const shellMats = {
  glass:new THREE.MeshStandardMaterial({color:'#5cdfff',transparent:true,opacity:.22,roughness:.17,depthWrite:false}),
  flame:new THREE.MeshBasicMaterial({color:'#ff691c',transparent:true,opacity:.65,depthWrite:false,side:THREE.DoubleSide}),
  core:new THREE.MeshBasicMaterial({color:new THREE.Color('#ffeb7b').multiplyScalar(2),side:THREE.DoubleSide}),
};
export interface RocketShell {
  /** Add as a child of the kart's root group. Hidden while inactive. */
  object: THREE.Object3D;
  /**
   * `on` = the kart is a rocket now. The shell grows round the kart when it turns on and pops away when it ends
   * (a short ease), so it is visible for a moment longer than `on`. `timeLeft` makes the flame sputter at the very end.
   */
  update(dt: number, timeSeconds: number, on: boolean, timeLeft: number): void;
}

/** The glowing capsule with fins and a flame trail that wraps the kart while it is a Rocket (about 5 m long, 3.6 m wide). */
export function buildRocketShell(): RocketShell {
  const root = new THREE.Group();
  root.visible = false;
  const body = new THREE.Group(); // centred round the kart's body and scaled for the grow/pop animation
  body.position.set(0,1.11,.08);
  root.add(body);
  const p = shellParts;
  body.add(new THREE.Mesh(p.canopy, shellMats.glass),new THREE.Mesh(p.nose, ceramic),
    new THREE.Mesh(p.engine, ceramic),new THREE.Mesh(p.fins, ceramic),new THREE.Mesh(p.lights,luminous));
  const flame=new THREE.Group();
  flame.position.z=-2.16;
  flame.add(new THREE.Mesh(p.flame,shellMats.flame),new THREE.Mesh(p.core,shellMats.core));
  body.add(flame);
  // The glass is see-through on purpose: the kart and driver are visible inside. Never cast shadows from the shell.
  body.traverse((o) => {
    o.castShadow = false;
    o.receiveShadow = false;
    o.frustumCulled = false;
  });
  let k = 0; // 0 = not shown, 1 = fully on
  return {
    object: root,
    update(dt, t, on, timeLeft) {
      k += ((on ? 1 : 0) - k) * (1 - Math.exp(-dt / (on ? 0.09 : 0.06)));
      if (!on && k < 0.02) k = 0;
      root.visible = k > 0.01;
      if (!root.visible) return;
      // Pop in with a slight overshoot, shrink away when it ends.
      const s = k * (1 + 0.12 * Math.sin(Math.min(1, k) * Math.PI));
      body.scale.set(s, s, s);
      // The flame flickers (and sputters in the last half second).
      const sputter = timeLeft < 0.5 && on ? 0.5 + 0.5 * Math.sin(t * 60) : 1;
      const f = (0.85 + Math.sin(t * 47) * 0.12 + Math.sin(t * 31) * 0.08) * sputter;
      flame.scale.set(1 + Math.sin(t * 53) * 0.06, 1 + Math.sin(t * 61) * 0.06, f);
      flame.rotation.z = t * 6;
    },
  };
}

// ---------------------------------------------------------------------------
// Storm cloud: the dark cloud and lightning bolt over a kart that was just struck
// ---------------------------------------------------------------------------

// The violet rim and the reflected light underneath are baked into each
// lobe. Unlit shading keeps the silhouette intact on the brightest courses.
const cloudPuffGeo = (() => {
  const g = new THREE.SphereGeometry(1, 20, 14);
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count*3);
  const night = new THREE.Color('#26204d'), edge = new THREE.Color('#c4baff');
  const sky = new THREE.Color('#8274da'), under = new THREE.Color('#48e1ff');
  const c = new THREE.Color();
  for (let i=0; i<pos.count; i++) {
    const h = pos.getY(i);
    c.copy(night).lerp(sky, Math.max(0,h+.18)**2*.67)
      .lerp(edge,Math.max(0,(h-.75)*4)**2*.82)
      .lerp(under,Math.max(0,(-h-.53)/.47)**2);
    c.toArray(colors,3*i);
  }
  g.setAttribute('color',new THREE.BufferAttribute(colors,3));
  return g;
})();
export const CLOUD_HEIGHT = 5.2;

// Three-dimensional stepped discharges remain visible from every camera.
// The side branches split at the elbows of the main bolt.
const discharge = (() => {
  const parts:[THREE.BufferGeometry,string][]=[];
  const branch=(path:number[][],width:number,color:string)=>{
    for(let i=1;i<path.length;i++){
      const a=new THREE.Vector3(...path[i-1]), b=new THREE.Vector3(...path[i]);
      const d=b.clone().sub(a);
      const end=i===path.length-1;
      const piece=new THREE.CylinderGeometry(end ? .012 : width*.83,width,d.length()+.06,6);
      piece.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize()));
      piece.translate(...a.lerp(b,.5).toArray());
      parts.push([piece,color]);
    }
  };
  branch([[.33,5.23,0],[-.51,3.32,.11],[.46,3.49,-.18],[-.34,1.86,.18],[.16,2.03,.08],[0,.44,0]],.185,'#fff589');
  for(let j=0;j<3;j++){
    const a=j*2*Math.PI/3;
    const p=(r:number,y:number)=>[Math.cos(a)*r,y,Math.sin(a)*r];
    branch([[.46,3.49,-.18],p(1.14,2.81),p(.99,2.52),p(1.79,1.93)],.063,'#9bfaff');
    branch([p(1.1,4.82),p(1.65,4.23),p(1.42,4.17),p(1.86,3.61)],.084,'#fefaff');
  }
  return enamel(parts);
})();
export interface StormCloud {
  /** Add to the SCENE (not to the kart: it must not shrink with the kart). Hidden while inactive. */
  object: THREE.Object3D;
  /** Place over (x, y, z) (the kart). `zap` = seconds left of the strike (0 = no cloud), `zapTotal` = its full length. */
  update(dt: number, x: number, y: number, z: number, zap: number, zapTotal: number): void;
  dispose(): void;
}

export function buildStormCloud(): StormCloud {
  const root = new THREE.Group();
  root.visible = false;
  const cloudMat = new THREE.MeshBasicMaterial({vertexColors:true,fog:false});
  const boltMat = new THREE.MeshBasicMaterial({vertexColors:true,fog:false});
  const cloud=new THREE.Group();
  for (const [x,y,z,r] of [[0,.49,.03,1.4],[-1.79,-.11,.05,.92],[1.7,-.09,.08,.94],
      [.95,.21,.45,1.08],[-1.01,.18,-.42,1.1],[.42,-.22,-.77,1.24],[-.43,-.19,.79,1.25]]) {
    const puff=new THREE.Mesh(cloudPuffGeo,cloudMat);
    puff.position.set(x,y,z);
    puff.scale.set(r,.87*r,r);
    cloud.add(puff);
  }
  cloud.position.y = CLOUD_HEIGHT;
  root.add(cloud);
  const bolt = new THREE.Mesh(discharge,boltMat);
  root.add(bolt);
  return {
    object: root,
    update(_dt, x, y, z, zap, zapTotal) {
      root.visible = zap > 0;
      if (!root.visible) return;
      root.position.set(x, y, z);
      const age = zapTotal - zap;
      // The cloud swells in (0.2 s) and shrinks away over the last 0.3 s; it drifts and rumbles a little.
      const grow = Math.min(1, age / 0.2) * Math.min(1, zap / 0.3);
      const e = grow * grow * (3 - 2 * grow);
      cloud.scale.setScalar(Math.max(0.001, e));
      cloud.position.y = CLOUD_HEIGHT + (1 - e) * 1.5 + Math.sin(age * 9) * 0.06;
      cloud.rotation.y = age * 0.6;
      // The bolt strikes at 0.12 s and flickers for about 0.5 s (rotates about every 70 ms).
      const striking = age > 0.12 && age < 0.65;
      bolt.visible = striking;
      const pulse = striking ? Math.abs(Math.cos(age*31)) : 0;
      if(striking) {
        bolt.rotation.y = Math.floor(age*14)*2.4;
        bolt.scale.set(1+.11*pulse,1,1+.11*pulse);
        boltMat.color.setScalar(.86+.36*pulse);
      }
      cloudMat.color.setScalar(1+pulse*.64);
    },
    dispose() {
      cloudMat.dispose();
      boltMat.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Held item (shown trailing behind the kart while dragged)
// ---------------------------------------------------------------------------

/** A small (~0.5 m) version of the item, or null for items that are not dragged. */
export function buildHeldItemMesh(id: ItemId): THREE.Object3D | null {
  const wrap = new THREE.Group();
  switch (id) {
    case 'slick': {
      const m = buildSlick();
      m.scale.setScalar(0.5);
      wrap.add(m);
      break;
    }
    case 'ricochet': {
      const m = buildRicochet();
      m.scale.setScalar(0.55);
      wrap.add(m);
      break;
    }
    case 'seeker': {
      const m = buildSeeker();
      m.scale.setScalar(0.6);
      wrap.add(m);
      break;
    }
    case 'hunter': {
      const m = buildHunter();
      m.scale.setScalar(0.6);
      wrap.add(m);
      break;
    }
    default:
      return null;
  }
  return wrap;
}

// ---------------------------------------------------------------------------
// Pool
// ---------------------------------------------------------------------------

/**
 * Keeps live meshes in sync with the simulation's list of item entities:
 * creates a mesh when a uid first appears, updates it every frame, removes it
 * when the uid disappears. Call `update()` once per frame.
 */
export class ItemMeshPool {
  private meshes = new Map<number, THREE.Object3D>();
  private readonly seen = new Set<number>(); // reused every frame (no allocation in the hot path)

  constructor(private readonly parent: THREE.Object3D) {}

  update(entities: readonly ItemEntity[], timeSeconds: number): void {
    const seen = this.seen;
    seen.clear();
    for (const e of entities) {
      seen.add(e.uid);
      let mesh = this.meshes.get(e.uid);
      if (!mesh) {
        mesh = buildEntityMesh(e.kind);
        this.meshes.set(e.uid, mesh);
        this.parent.add(mesh);
      }
      updateEntityMesh(mesh, e, timeSeconds);
    }
    for (const [uid, mesh] of this.meshes) {
      if (!seen.has(uid)) {
        this.parent.remove(mesh); // geometry/materials are shared, so nothing to dispose
        this.meshes.delete(uid);
      }
    }
  }

  /** Number of live meshes (handy for tests). */
  get size(): number {
    return this.meshes.size;
  }

  /** The mesh currently representing `uid`, if any. */
  get(uid: number): THREE.Object3D | undefined {
    return this.meshes.get(uid);
  }

  clear(): void {
    for (const mesh of this.meshes.values()) this.parent.remove(mesh);
    this.meshes.clear();
  }
}
