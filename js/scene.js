import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { isLand } from './land.js';

const NAVY = 0x1c2038; // pre-tone-mapping value; lands near #070b1c on screen
const AMBER = 0xe8a024;
const TWIN_Y = -34;

// [lat, lon] — Riyadh is the hub, the rest are trade partners
const HUB = [24.7, 46.7];
const CITIES = [
  [21.5, 39.2], [26.4, 50.1], [25.2, 55.3], [30.0, 31.2], [41.0, 29.0],
  [51.9, 4.5], [19.0, 72.8], [1.35, 103.8], [31.2, 121.5], [25.0, 121.5],
  [40.7, -74.0], [6.5, 3.4], [-26.2, 28.0], [35.7, 139.7], [-33.9, 151.2],
];

// Camera poses: [position, lookAt]. x is mirrored for LTR and flattened on narrow screens.
const POSES = {
  hero:       [[0, 1, 15],        [0, 3.2, 0]],
  about:      [[-3, 2, 19],       [6.2, 0, 0]],
  vision:     [[-9, 6, 15],       [5.4, 0.4, 0]],
  tech1:      [[-8, TWIN_Y + 15, 34],  [8, TWIN_Y + 1, 2]],
  tech2:      [[-17, TWIN_Y + 8, 19],  [5, TWIN_Y + 1.5, -3]],
  tech3:      [[1, TWIN_Y + 36, 9],    [7, TWIN_Y, 1]],
  tech4:      [[-25, TWIN_Y + 2.4, 4.9], [8, TWIN_Y + 1.4, 0]],
  services:   [[2, TWIN_Y + 13, 32],   [0, TWIN_Y + 8, 0]],
  workforce:  [[-19, TWIN_Y + 5.5, 19], [6, TWIN_Y + 1.5, 5]],
  innovation: [[-4, -6, 19],      [6, 0, 0]],
  roi:        [[2, 4, 19],        [6.2, 0.5, 0]],
  contact:    [[0, 0, 16],        [0, -3.8, 0]],
};

/* ---------- helpers ---------- */
const hdr = (hex, k) => new THREE.Color(hex).multiplyScalar(k); // values above 1 feed the bloom
const ll2v = (lat, lon, r) => {
  const phi = (90 - lat) * Math.PI / 180, th = (lon + 180) * Math.PI / 180;
  return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
};
function rng(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const dotTexture = () => canvasTex(64, 64, g => {
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(.35, 'rgba(255,255,255,.55)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
});
// corrugated steel: light ribs + darker frame, tinted per object by material / instance colour
const ribs = (srgb) => canvasTex(512, 256, (g, w, h) => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 16) {
    const gr = g.createLinearGradient(x, 0, x + 16, 0);
    gr.addColorStop(0, '#8d8d8d'); gr.addColorStop(.3, '#ffffff'); gr.addColorStop(.7, '#f2f2f2'); gr.addColorStop(1, '#7c7c7c');
    g.fillStyle = gr; g.fillRect(x, 0, 16, h);
  }
  g.strokeStyle = '#5a5a5a'; g.lineWidth = 18; g.strokeRect(0, 0, w, h);
}, srgb);
function logoTexture(outlined) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const draw = () => {
    const g = c.getContext('2d'); g.clearRect(0, 0, 1024, 512);
    g.font = '700 400px "Barlow Condensed", "Arial Narrow", sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center';
    const xs = [330, 512, 694];
    ['O', 'L', 'C'].forEach((ch, i) => {
      if (i === 1) { g.fillStyle = '#e8a024'; g.fillText(ch, xs[i], 270); }
      else if (outlined) { g.lineWidth = 9; g.strokeStyle = '#e8a024'; g.strokeText(ch, xs[i], 270); }
      else { g.fillStyle = '#f2f4ff'; g.fillText(ch, xs[i], 270); }
    });
    t.needsUpdate = true;
  };
  draw();
  document.fonts?.load('700 100px "Barlow Condensed"').then(draw).catch(() => {});
  return t;
}
const box = (w, h, d, mat, x = 0, y = 0, z = 0, shadow = true) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = shadow;
  return m;
};

/* ---------- globe ---------- */
function buildGlobe(tex) {
  const R = 5, root = new THREE.Group(), spin = new THREE.Group(), globe = new THREE.Group();
  root.add(spin); spin.add(globe);
  const hub = ll2v(...HUB, R);

  globe.add(new THREE.Mesh(new THREE.SphereGeometry(R * .985, 128, 96),
    new THREE.MeshPhysicalMaterial({ color: 0x0a1338, roughness: .62, metalness: .3, clearcoat: .35, clearcoatRoughness: .5, envMapIntensity: .12 })));

  // continents as a dense dot field, oceans as a faint lattice
  const land = [], landCol = [], sea = [];
  const N = 30000, cBase = new THREE.Color(0x9fb2ff), cWarm = hdr(0xffc04d, 1.7), c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5));
    const lat = Math.asin(y) * 180 / Math.PI, lon = ((a * 180 / Math.PI) % 360) - 180;
    const p = ll2v(lat, lon, R);
    if (isLand(lat, lon)) {
      land.push(p.x, p.y, p.z);
      const k = THREE.MathUtils.smoothstep(1 - p.distanceTo(hub) / 1.9, 0, 1);
      c.copy(cBase).lerp(cWarm, k); landCol.push(c.r, c.g, c.b);
    } else if (i % 7 === 0) sea.push(p.x, p.y, p.z);
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(land, 3));
  lg.setAttribute('color', new THREE.Float32BufferAttribute(landCol, 3));
  globe.add(new THREE.Points(lg, new THREE.PointsMaterial({ size: .07, map: tex, vertexColors: true, transparent: true, depthWrite: false })));
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sea, 3));
  globe.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x4a5cc0, size: .045, map: tex, transparent: true, opacity: .5, depthWrite: false })));

  // graticule drawn from smooth circles so the silhouette stays round
  const gp = [], RG = R * 1.003, SEG = 120;
  const ring3 = fn => { for (let i = 0; i < SEG; i++) gp.push(fn(i / SEG * Math.PI * 2), fn((i + 1) / SEG * Math.PI * 2)); };
  for (let k = 0; k < 12; k++) { const lo = k / 12 * Math.PI; ring3(a => new THREE.Vector3(Math.cos(a) * Math.cos(lo) * RG, Math.sin(a) * RG, Math.cos(a) * Math.sin(lo) * RG)); }
  for (let k = 1; k < 8; k++) { const la = (k / 8 - .5) * Math.PI, r = Math.cos(la) * RG, y = Math.sin(la) * RG; ring3(a => new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)); }
  globe.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(gp),
    new THREE.LineBasicMaterial({ color: 0x8ea0ff, transparent: true, opacity: .07 })));

  // atmosphere
  root.add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.16, 96, 64), new THREE.ShaderMaterial({
    transparent: true, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false,
    vertexShader: 'varying vec3 n; void main(){ n = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'varying vec3 n; void main(){ float i = min(pow(max(.62 - dot(n, vec3(0.,0.,1.)), 0.), 3.2), 1.); gl_FragColor = vec4(mix(vec3(.22,.36,1.), vec3(.95,.62,.14), .3) * i * .85, i * .8); }',
  })));

  // hub, pins, arcs
  const pinGeo = new THREE.SphereGeometry(.055, 12, 12);
  const pinMat = new THREE.MeshBasicMaterial({ color: hdr(AMBER, 2.6) });
  const arcMat = new THREE.MeshBasicMaterial({ color: hdr(AMBER, 1.5), transparent: true, opacity: .8 });
  const curves = [];
  const hubPin = new THREE.Mesh(new THREE.SphereGeometry(.11, 16, 16), new THREE.MeshBasicMaterial({ color: hdr(0xffc04d, 3.5) }));
  hubPin.position.copy(hub); globe.add(hubPin);
  const ring = new THREE.Mesh(new THREE.RingGeometry(.2, .235, 48), new THREE.MeshBasicMaterial({ color: hdr(AMBER, 2), transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  ring.position.copy(hub).multiplyScalar(1.004); ring.lookAt(hub.clone().multiplyScalar(2)); globe.add(ring);

  CITIES.forEach(([la, lo]) => {
    const p = ll2v(la, lo, R);
    const pin = new THREE.Mesh(pinGeo, pinMat); pin.position.copy(p); globe.add(pin);
    const d = hub.distanceTo(p);
    const mid = hub.clone().add(p).multiplyScalar(.5).normalize().multiplyScalar(R + d * .34);
    const curve = new THREE.QuadraticBezierCurve3(hub, mid, p);
    curves.push(curve);
    globe.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 64, .009, 6), arcMat));
  });

  // parcels travelling along the arcs
  const pulses = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: hdr(0xffd98a, 2.2), size: .3, map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  const pp = new Float32Array(curves.length * 3);
  pulses.geometry.setAttribute('position', new THREE.BufferAttribute(pp, 3));
  pulses.frustumCulled = false;
  globe.add(pulses);

  // face the hub toward the viewer
  globe.quaternion.setFromUnitVectors(hub.clone().normalize(), new THREE.Vector3(.12, .34, 1).normalize());

  const v = new THREE.Vector3();
  return {
    root, spin,
    tick(t) {
      curves.forEach((cv, i) => {
        const u = (t * .16 + i * .137) % 1;
        cv.getPoint(i % 2 ? 1 - u : u, v); pp.set([v.x, v.y, v.z], i * 3);
      });
      pulses.geometry.attributes.position.needsUpdate = true;
      const s = 1 + ((t * .6) % 1) * 2.4; ring.scale.setScalar(s); ring.material.opacity = 1 - ((t * .6) % 1);
    },
  };
}

/* ---------- digital twin ---------- */
function buildTwin(tex) {
  const root = new THREE.Group(); root.position.y = TWIN_Y;
  const rand = rng(20260928);
  const ribMap = ribs(true), ribBump = ribs(false);

  const M = {
    navy: new THREE.MeshStandardMaterial({ color: 0x1b2a6b, roughness: .42, metalness: .55, map: ribMap, bumpMap: ribBump, bumpScale: 1.2 }),
    paint: new THREE.MeshStandardMaterial({ color: 0x172257, roughness: .28, metalness: .7 }),
    amber: new THREE.MeshStandardMaterial({ color: AMBER, roughness: .38, metalness: .6 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x8b93ad, roughness: .35, metalness: .9 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x0b0d18, roughness: .7, metalness: .3 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0a1024, roughness: .08, metalness: .9, clearcoat: 1 }),
    wall: new THREE.MeshStandardMaterial({ color: 0x1d2b70, roughness: .45, metalness: .5, map: ribMap, bumpMap: ribBump, bumpScale: 1 }),
    glowAmber: new THREE.MeshBasicMaterial({ color: hdr(0xffb534, 2.3) }),
    glowCool: new THREE.MeshBasicMaterial({ color: hdr(0xa9c2ff, 2.2) }),
    glowRed: new THREE.MeshBasicMaterial({ color: hdr(0xff3b2b, 2.2) }),
    lamp: new THREE.MeshBasicMaterial({ color: hdr(0xfff0cf, 3.2) }),
  };

  // ground: polished concrete that picks up reflections, with a fine survey grid
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), new THREE.MeshStandardMaterial({ color: 0x080d26, roughness: .46, metalness: .6, envMapIntensity: .3 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; root.add(ground);
  const grid = new THREE.GridHelper(160, 100, 0x5d76ea, 0x2c3a8c);
  grid.position.y = .015; grid.material.transparent = true; grid.material.opacity = .28; grid.material.depthWrite = false;
  root.add(grid);

  // road
  const road = new THREE.Mesh(new THREE.PlaneGeometry(160, 4.6), new THREE.MeshStandardMaterial({ color: 0x070a1c, roughness: .55, metalness: .4 }));
  road.rotation.x = -Math.PI / 2; road.position.set(0, .02, 1.6); road.receiveShadow = true; root.add(road);
  [-.7, 3.9].forEach(z => { const l = new THREE.Mesh(new THREE.PlaneGeometry(160, .07), M.glowAmber); l.rotation.x = -Math.PI / 2; l.position.set(0, .035, z); root.add(l); });
  const dash = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.4, .07), new THREE.MeshBasicMaterial({ color: 0xcfd6f2 }), 50);
  const dm = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
  for (let i = 0; i < 50; i++) { dm.setPosition(-78 + i * 3.2, .035, 1.6); dash.setMatrixAt(i, dm); }
  root.add(dash);

  // warehouses
  const sign = logoTexture(false);
  const beams = [];
  [[-14, 10, 3.6, 7], [0, 12, 4.4, 8], [14, 10, 3.6, 7]].forEach(([x, w, h, d], i) => {
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2, 0); shape.lineTo(w / 2, 0); shape.lineTo(w / 2, h); shape.lineTo(0, h + 1.5); shape.lineTo(-w / 2, h); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
    geo.translate(0, 0, -d / 2);
    const g = new THREE.Group(); g.position.set(x, 0, -10);
    const body = new THREE.Mesh(geo, M.paint); body.castShadow = body.receiveShadow = true; g.add(body);
    g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: i === 1 ? hdr(AMBER, 1.6) : hdr(0x8fa5ff, 1.2), transparent: true, opacity: .8 })));
    g.add(box(w - .4, .3, .06, M.glowCool, 0, h - .5, d / 2 + .03, false)); // clerestory light band
    for (let k = -1; k <= 1; k++) {
      g.add(box(1.7, 2, .08, M.glowAmber, k * (w / 3.3), 1, d / 2 + .02, false));
      g.add(box(2.1, .25, 1.2, M.steel, k * (w / 3.3), 2.2, d / 2 + .6)); // dock canopy
    }
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.5), new THREE.MeshBasicMaterial({ map: sign, transparent: true, color: hdr(0xffffff, 1.5) }));
    logo.position.set(0, h + .05, d / 2 + .05); g.add(logo);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, 30, 8, 1, true),
      new THREE.MeshBasicMaterial({ color: hdr(i === 1 ? AMBER : 0x8fa5ff, 1.6), transparent: true, opacity: .3, blending: THREE.AdditiveBlending, depthWrite: false }));
    beam.position.set(0, 15 + h, 0); g.add(beam); beams.push(beam);
    root.add(g);
  });

  // container yard (instanced, corrugated steel)
  const palette = [0xe8a024, 0x24348f, 0xc8452a, 0x2f9d95, 0xc9d0ea, 0x152056, 0x24348f, 0xe8a024];
  const slots = [];
  for (let gx = -9; gx <= 9; gx++) for (let gz = 0; gz < 5; gz++) {
    if (Math.abs(gx) % 4 === 3) continue; // aisles
    const h = Math.floor(rand() * 4.5);
    for (let y = 0; y < h; y++) slots.push([gx * 2.8, y * 1.08 + .54, 7 + gz * 1.45, rand()]);
  }
  const cont = new THREE.InstancedMesh(new THREE.BoxGeometry(2.55, 1.04, 1.1),
    new THREE.MeshStandardMaterial({ roughness: .5, metalness: .45, map: ribMap, bumpMap: ribBump, bumpScale: 1.4 }), slots.length);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  slots.forEach(([x, y, z, r], i) => {
    m4.setPosition(x, y, z); cont.setMatrixAt(i, m4);
    cont.setColorAt(i, col.setHex(palette[Math.floor(r * palette.length)]));
  });
  cont.instanceColor.needsUpdate = true; cont.castShadow = cont.receiveShadow = true;
  root.add(cont);

  // gantry crane working the yard
  const crane = new THREE.Group();
  [[-1, 5.6], [1, 5.6], [-1, 14.4], [1, 14.4]].forEach(([sx, z]) => crane.add(box(.35, 7.4, .35, M.amber, sx * 1.9, 3.7, z)));
  [-1.9, 1.9].forEach(x => crane.add(box(.4, .5, 9.6, M.amber, x, 7.5, 10)));
  [5.6, 14.4].forEach(z => crane.add(box(4.2, .3, .3, M.amber, 0, 6.2, z)));
  const trolley = new THREE.Group();
  trolley.add(box(4.1, .35, 1, M.steel, 0, 7.15, 0));
  trolley.add(box(.04, 2.4, .04, M.steel, -1, 5.8, 0, false), box(.04, 2.4, .04, M.steel, 1, 5.8, 0, false));
  const lifted = box(2.55, 1.04, 1.1, new THREE.MeshStandardMaterial({ color: AMBER, roughness: .5, metalness: .45, map: ribMap, bumpMap: ribBump, bumpScale: 1.4 }), 0, 4.1, 0);
  trolley.add(lifted, box(.5, .12, .5, M.lamp, 0, 6.9, 0, false));
  crane.add(trolley); root.add(crane);

  // yard lighting masts
  const halo = new THREE.SpriteMaterial({ map: tex, color: hdr(0xffe2a8, .3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  [-30, -10, 10, 30].forEach(x => [5, 15.5].forEach(z => {
    root.add(box(.14, 8, .14, M.steel, x, 4, z), box(.9, .12, .4, M.lamp, x, 8, z, false));
    const h = new THREE.Sprite(halo); h.scale.setScalar(1.8); h.position.set(x, 7.9, z); root.add(h);
  }));

  // branded trucks — navy cab, navy container with amber frame
  const decal = logoTexture(true);
  const wheelGeo = new THREE.CylinderGeometry(.27, .27, .2, 20); wheelGeo.rotateX(Math.PI / 2);
  const headGlow = new THREE.SpriteMaterial({ map: tex, color: hdr(0xffdf9e, .7), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  function makeTruck() {
    const t = new THREE.Group();
    t.add(box(5.2, .16, .8, M.dark, -.2, .5, 0));
    [-2.3, -1.7, .35, .95, 2.05].forEach(x => [-.46, .46].forEach(z => {
      const w = new THREE.Mesh(wheelGeo, M.dark); w.position.set(x, .27, z); w.castShadow = true; t.add(w);
    }));
    // container + frame
    const L = 3.5, H = 1.35, D = 1.04, cx = -1, cy = .6 + H / 2;
    t.add(box(L, H, D, M.navy, cx, cy, 0));
    const f = .07;
    [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(([a, b]) => {
      t.add(box(L + f, f, f, M.amber, cx, cy + a * H / 2, b * D / 2));
      t.add(box(f, H, f, M.amber, cx + a * L / 2, cy, b * D / 2));
      t.add(box(f, f, D, M.amber, cx + a * L / 2, cy + b * H / 2, 0));
    });
    [1, -1].forEach(s => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.05), new THREE.MeshBasicMaterial({ map: decal, transparent: true }));
      p.position.set(cx, cy, s * (D / 2 + .012)); if (s < 0) p.rotation.y = Math.PI; t.add(p);
    });
    // cab
    t.add(box(1.0, 1.0, .98, M.paint, 1.45, 1.1, 0), box(.75, .55, .94, M.paint, 1.35, 1.85, 0), box(.75, .62, .94, M.paint, 2.25, .9, 0));
    t.add(box(.03, .46, .86, M.glass, 1.96, 1.42, 0, false), box(.5, .34, 1, M.glass, 1.6, 1.4, 0, false));
    t.add(box(.04, .42, .5, M.steel, 2.64, .88, 0, false), box(.12, .1, 1.0, M.steel, 2.66, .52, 0));
    [-.36, .36].forEach(z => t.add(box(.04, .1, .18, M.lamp, 2.65, .66, z, false)));
    [-.4, .4].forEach(z => t.add(box(.03, .1, .16, M.glowRed, -2.78, .72, z, false)));
    const h = new THREE.Sprite(headGlow); h.scale.setScalar(1.5); h.position.set(2.8, .66, 0); t.add(h);
    return t;
  }
  let side = 1;
  const trucks = [];
  for (let i = 0; i < 8; i++) {
    const t = makeTruck(), dir = i % 2 ? -1 : 1;
    t.rotation.y = dir > 0 ? 0 : Math.PI;
    t.position.z = dir > 0 ? 2.75 : .45;
    t.userData = { dir, off: i * 17 + rand() * 7, speed: 3 + rand() * 1.6 };
    trucks.push(t); root.add(t);
  }

  // AI route network hovering over the yard
  const nodes = Array.from({ length: 18 }, () => new THREE.Vector3((rand() - .5) * 50, .08, (rand() - .5) * 34));
  const seg = [];
  nodes.forEach((a, i) => nodes.forEach((b, j) => { if (j > i && a.distanceTo(b) < 15) seg.push(a, b); }));
  const net = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(seg),
    new THREE.LineBasicMaterial({ color: hdr(0x59e0d4, 1.8), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  const nodePts = new THREE.Points(new THREE.BufferGeometry().setFromPoints(nodes),
    new THREE.PointsMaterial({ color: hdr(0x8ff5ea, 2), size: 1, map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  root.add(net, nodePts);

  return {
    root,
    setSide(v) { side = v; },
    tick(t, ai) {
      trucks.forEach(tr => { tr.position.x = (((t * tr.userData.speed + tr.userData.off) % 120) - 60) * tr.userData.dir; });
      beams.forEach((b, i) => { b.material.opacity = .2 + Math.sin(t * 1.6 + i * 2) * .12; });
      crane.position.x = side * (10 + Math.sin(t * .11) * 8);
      trolley.position.z = 10 + Math.sin(t * .32) * 3.2;
      lifted.position.y = 4.1 + Math.sin(t * .5) * .9;
      net.material.opacity += (ai * .85 - net.material.opacity) * .06;
      nodePts.material.opacity = net.material.opacity;
    },
  };
}

const FinishShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
    float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 d = vUv - .5; float r = dot(d, d);
      vec3 c;
      c.r = texture2D(tDiffuse, vUv + d * r * .010).r;
      c.g = texture2D(tDiffuse, vUv).g;
      c.b = texture2D(tDiffuse, vUv - d * r * .010).b;
      c *= 1. - r * .85;
      c += (rnd(vUv * 900. + fract(uTime) * 10.) - .5) * .028;
      gl_FragColor = vec4(c, 1.);
    }`,
};

export function createWorld(canvas, { reduced = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setClearColor(new THREE.Color(NAVY).convertSRGBToLinear(), 1); // composer path treats the clear colour as linear
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(NAVY, .014);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
  scene.environmentIntensity = .4;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(42, 1, .1, 300);

  const tex = dotTexture();
  const globe = buildGlobe(tex);
  const twin = buildTwin(tex);
  scene.add(globe.root, twin.root);

  // lighting: cool moonlit fill, warm key with soft shadows, amber practicals
  scene.add(new THREE.HemisphereLight(0xa9bbff, 0x0a0d22, 1.1));
  const key = new THREE.DirectionalLight(0xffe0b0, 3.4);
  key.position.set(-20, TWIN_Y + 32, 18); key.target.position.set(0, TWIN_Y, 2);
  key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -42, right: 42, top: 30, bottom: -30, near: 1, far: 100 });
  key.shadow.bias = -.0004; key.shadow.normalBias = .04; key.shadow.radius = 5;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(0x6f8cff, 1.6); rim.position.set(18, 10, -16); scene.add(rim);
  [[-12, 6], [12, 6]].forEach(([x, z]) => { const p = new THREE.PointLight(0xffa62e, 90, 38, 1.8); p.position.set(x, TWIN_Y + 5, z); scene.add(p); });

  // ambient dust through the whole journey
  const DN = 1100, dp = new Float32Array(DN * 3);
  for (let i = 0; i < DN; i++) dp.set([(Math.random() - .5) * 90, 14 - Math.random() * 62, (Math.random() - .5) * 70], i * 3);
  const dust = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0x9fb0ff, size: .15, map: tex, transparent: true, opacity: .45, depthWrite: false, blending: THREE.AdditiveBlending }));
  dust.geometry.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  scene.add(dust);

  // post-processing: MSAA HDR buffer → bloom → tone mapping → lens finish
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .5, .6, 1.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const finish = new ShaderPass(FinishShader);
  composer.addPass(finish);

  let markers = [], mirror = 1, narrow = false, W = 1, H = 1, quality = 1;
  const pos = new THREE.Vector3(0, 1, 22), tgt = new THREE.Vector3(0, 3, 0);
  const wantP = new THREE.Vector3(), wantT = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  let ai = 0, visible = true, first = true;

  function measure() {
    const sy = window.scrollY;
    markers = [...document.querySelectorAll('[data-pose]')].map(el => {
      const r = el.getBoundingClientRect();
      return { name: el.dataset.pose, y: r.top + sy + Math.min(r.height, innerHeight) / 2 };
    }).filter(mk => POSES[mk.name]);
  }

  function resize() {
    W = canvas.clientWidth || innerWidth; H = canvas.clientHeight || innerHeight;
    narrow = W < 1000;
    const pr = Math.min(devicePixelRatio, 1.5) * quality;
    renderer.setPixelRatio(pr);
    renderer.setSize(W, H, false);
    composer.setPixelRatio(pr);
    composer.setSize(W, H);
    key.shadow.mapSize.setScalar(narrow ? 1024 : 2048);
    camera.aspect = W / H;
    camera.fov = narrow ? 58 : 42;
    camera.updateProjectionMatrix();
    mirror = document.documentElement.dir === 'rtl' ? 1 : -1;
    twin.setSide(mirror);
    measure();
  }

  const pose = (name, outP, outT) => {
    const [p, t] = POSES[name];
    outP.set(p[0], p[1], p[2]); outT.set(t[0], t[1], t[2]);
    if (narrow) { outT.x = 0; outP.x *= .45; outP.z *= 1.12; }
    outP.x *= mirror; outT.x *= mirror;
  };

  const p2 = new THREE.Vector3(), t2 = new THREE.Vector3();
  function desired() {
    if (!markers.length) return;
    const y = window.scrollY + innerHeight / 2;
    let i = 0;
    while (i < markers.length - 1 && markers[i + 1].y <= y) i++;
    const A = markers[i], B = markers[Math.min(i + 1, markers.length - 1)];
    let f = B === A ? 0 : THREE.MathUtils.clamp((y - A.y) / (B.y - A.y), 0, 1);
    f = f * f * (3 - 2 * f);
    pose(A.name, a, b); pose(B.name, p2, t2);
    wantP.lerpVectors(a, p2, f); wantT.lerpVectors(b, t2, f);
    ai = (f < .5 ? A.name : B.name) === 'tech3' ? 1 : 0;
  }

  // drop resolution once if the device can't hold a smooth frame rate
  let probe = 0, probeT = 0, paused = false;
  function adapt(dt) {
    if (probe < 0 || paused) return;
    probe++; probeT += dt;
    if (probe === 60) {
      const slow = probeT / 60 > .03;
      if (slow && quality > .55) {
        quality = quality === 1 ? .75 : .55;
        if (quality < .6) { renderer.shadowMap.enabled = false; key.castShadow = false; bloom.strength = .4; }
        resize(); probe = 0; probeT = 0;
      } else probe = -1;
    }
  }

  const clock = new THREE.Clock();
  let raf = 0;
  function frame() {
    raf = requestAnimationFrame(frame);
    if (!visible || paused) { clock.getDelta(); return; }
    const raw = clock.getDelta(), dt = Math.min(raw, .25), t = clock.elapsedTime;
    adapt(raw);
    desired();
    const k = first || reduced ? 1 : 1 - Math.exp(-dt * 3.2);
    first = false;
    pos.lerp(wantP, k); tgt.lerp(wantT, k);
    mouse.sx += (mouse.x - mouse.sx) * .04; mouse.sy += (mouse.y - mouse.sy) * .04;
    camera.position.copy(pos);
    camera.position.x += mouse.sx * .7; camera.position.y += mouse.sy * .4;
    camera.lookAt(tgt);

    if (!reduced) {
      globe.spin.rotation.y = Math.sin(t * .12) * .3 + window.scrollY * .00003;
      globe.tick(t); twin.tick(t, ai);
      dust.rotation.y = t * .012;
      finish.uniforms.uTime.value = t;
    }
    composer.render();
  }

  addEventListener('resize', resize);
  addEventListener('pointermove', e => { mouse.x = e.clientX / innerWidth - .5; mouse.y = -(e.clientY / innerHeight - .5); }, { passive: true });
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; clock.getDelta(); });

  resize();
  globe.tick(0); twin.tick(0, 0);
  frame();

  return {
    measure, resize,
    stats: () => ({ quality, shadows: renderer.shadowMap.enabled }),
    pause(v) { paused = v; },
    intro() { pos.set(0, 2, 34); first = false; },
    destroy() { cancelAnimationFrame(raf); renderer.dispose(); },
  };
}
