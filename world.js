import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const TRUCKS = ['red', 'green', 'purple', 'yellow'];
export const TRUCK_HEX = ['#e0392f', '#2fb45a', '#8a45d6', '#f2c200'];
const MODEL_URL = c => 'https://cdn.jsdelivr.net/gh/KenneyNL/Starter-Kit-Racing@main/models/vehicle-truck-' + c + '.glb';

// ---------- track data (shared by physics, AI and rendering) ----------
const ctrl = [[0, -220], [170, -230], [300, -130], [280, 20], [160, 80], [90, 170], [160, 280], [40, 340], [-140, 310], [-250, 200], [-200, 60], [-300, -60], [-230, -190], [-100, -240]].map(p => new THREE.Vector3(p[0], 0, p[1]));
const curve = new THREE.CatmullRomCurve3(ctrl, true, 'catmullrom', 0.5);
export const N = 600, HALF = 9, KERB = 1.4;
export const pts = curve.getSpacedPoints(N).slice(0, N);
export const tans = pts.map((p, i) => new THREE.Vector3().subVectors(pts[(i + 1) % N], pts[(i - 1 + N) % N]).setY(0).normalize());
export const norms = tans.map(t => new THREE.Vector3(-t.z, 0, t.x));
export const trackLen = curve.getLength();
export function nearest(x, z) {
  let bi = 0, bd = 1e12;
  for (let i = 0; i < N; i++) { const dx = pts[i].x - x, dz = pts[i].z - z, d = dx * dx + dz * dz; if (d < bd) { bd = d; bi = i; } }
  const n = norms[bi];
  return { i: bi, d: Math.sqrt(bd), lat: (x - pts[bi].x) * n.x + (z - pts[bi].z) * n.z };
}
export function gridPos(slot) {
  const p = pts[0], t = tans[0], n = norms[0], back = 7 + (slot >> 1) * 8, side = (slot & 1) ? 3.6 : -3.6;
  return { x: p.x - t.x * back + n.x * side, z: p.z - t.z * back + n.z * side, h: Math.atan2(t.x, t.z) };
}

function tex(w, h, draw, rep, srgb = true, aniso = 4) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (rep) t.repeat.set(rep[0], rep[1]);
  t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
function noise(g, w, h, n, a) { for (let i = 0; i < n; i++) { const v = Math.random() * 255 | 0; g.fillStyle = `rgba(${v},${v},${v},${a})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2); } }

export function createWorld(canvas, Q, mobile) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.62;
  renderer.shadowMap.type = mobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 1, 0.3, mobile ? 1000 : 1600);
  const aniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());

  // sky + light
  const sky = new Sky(); sky.scale.setScalar(10000); scene.add(sky);
  const sun = new THREE.Vector3();
  { const u = sky.material.uniforms; u.turbidity.value = 3.5; u.rayleigh.value = 1.3; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.85;
    sun.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 26), THREE.MathUtils.degToRad(140)); u.sunPosition.value.copy(sun); }
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(sky).texture; scene.environmentIntensity = 0.7;
  scene.fog = new THREE.Fog(0xbcd0e6, mobile ? 120 : 180, mobile ? 650 : 950);
  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x55683c, 0.65));
  const dl = new THREE.DirectionalLight(0xfff1d6, 2.6);
  dl.position.copy(sun).multiplyScalar(120); dl.castShadow = true;
  dl.shadow.bias = -0.0004; dl.shadow.normalBias = 0.05;
  scene.add(dl, dl.target);

  // ground
  const grassTex = tex(512, 512, (g, w, h) => { g.fillStyle = '#527a34'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { const l = 32 + Math.random() * 24 | 0; g.fillStyle = `hsl(${85 + Math.random() * 28},46%,${l}%)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 3 + Math.random() * 4); } }, [300, 300], true, aniso);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000), new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  // road
  const roadTex = tex(512, 512, (g, w, h) => { g.fillStyle = '#383a3f'; g.fillRect(0, 0, w, h); noise(g, w, h, 26000, .1);
    g.fillStyle = '#ececec'; g.fillRect(14, 0, 10, h); g.fillRect(w - 24, 0, 10, h);
    g.fillStyle = '#ecc53a'; for (let y = 0; y < h; y += 128) g.fillRect(w / 2 - 4, y, 8, 64);
    g.globalAlpha = .13; g.fillStyle = '#000'; g.fillRect(w * .3, 0, w * .1, h); g.fillRect(w * .6, 0, w * .1, h); g.globalAlpha = 1; }, [1, 1], true, aniso);
  const bump = tex(256, 256, (g, w, h) => { g.fillStyle = '#808080'; g.fillRect(0, 0, w, h); noise(g, w, h, 14000, .5); }, [1, 1], false, aniso);
  function ribbon(o0, o1, y, mat, vrep) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) { const k = i % N, p = pts[k], n = norms[k];
      pos.push(p.x + n.x * o0, y, p.z + n.z * o0, p.x + n.x * o1, y, p.z + n.z * o1);
      const v = i / N * vrep; uv.push(0, v, 1, v);
      if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    if (g.attributes.normal.getY(0) < 0) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; } g.computeVertexNormals(); }
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; scene.add(m); return m;
  }
  ribbon(-HALF, HALF, 0.03, new THREE.MeshStandardMaterial({ map: roadTex, bumpMap: bump, bumpScale: 1.1, roughness: .8 }), Math.round(trackLen / 36));
  const kt = tex(64, 64, (g, w, h) => { g.fillStyle = '#d8201f'; g.fillRect(0, 0, w, h / 2); g.fillStyle = '#f4f4f4'; g.fillRect(0, h / 2, w, h / 2); }, [1, Math.round(trackLen / 3)], true, aniso);
  const kMat = new THREE.MeshStandardMaterial({ map: kt, roughness: .7 });
  ribbon(-HALF - KERB, -HALF, 0.05, kMat, 1); ribbon(HALF, HALF + KERB, 0.05, kMat, 1);

  // start line + gantry
  {
    const yaw = Math.atan2(tans[0].x, tans[0].z);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, 3), new THREE.MeshStandardMaterial({ map: tex(256, 32, (g) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? '#fff' : '#111'; g.fillRect(x * 16, y * 16, 16, 16); } }, null, true, aniso), roughness: .8 }));
    m.rotation.order = 'YXZ'; m.rotation.set(-Math.PI / 2, yaw, 0); m.position.copy(pts[0]).setY(0.07); m.receiveShadow = true; scene.add(m);
    const mat = new THREE.MeshStandardMaterial({ color: 0x2b2f3a, metalness: .5, roughness: .45 });
    const g = new THREE.Group();
    const bar = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2 + 4, 1.2, 1), mat); bar.position.y = 7;
    const l = new THREE.Mesh(new THREE.BoxGeometry(.8, 7, .8), mat); l.position.set(-HALF - 1.5, 3.5, 0); const r = l.clone(); r.position.x = HALF + 1.5;
    const sMat = new THREE.MeshBasicMaterial({ map: tex(512, 64, (c, w, h) => { c.fillStyle = '#d4141c'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = 'bold 44px Arial'; c.textAlign = 'center'; c.fillText('START / FINISH', w / 2, 48); }, null, true, aniso) });
    const s1 = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, 1.8), sMat); s1.position.set(0, 7, .55); const s2 = s1.clone(); s2.position.z = -.55; s2.rotation.y = Math.PI;
    g.add(bar, l, r, s1, s2); g.position.copy(pts[0]); g.rotation.y = yaw; g.traverse(o => { o.castShadow = true; }); scene.add(g);
  }

  // scenery: trees, cones, mountains
  const MAXT = 700;
  const trees = (() => {
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const tm = new THREE.MeshStandardMaterial({ color: 0x5a3d22, roughness: 1 }), lm = new THREE.MeshStandardMaterial({ color: 0x2f7a3a, roughness: .9, flatShading: true });
    const T = new THREE.InstancedMesh(new THREE.CylinderGeometry(.3, .45, 3, 6), tm, MAXT), L = new THREE.InstancedMesh(new THREE.ConeGeometry(2.4, 6, 7), lm, MAXT), L2 = new THREE.InstancedMesh(new THREE.ConeGeometry(2.4, 6, 7), lm, MAXT);
    let c = 0; const d = new THREE.Object3D();
    while (c < MAXT) { const x = (rnd() - .5) * 1000, z = (rnd() - .5) * 1000; let md = 1e9; for (let i = 0; i < N; i += 3) { const dx = pts[i].x - x, dz = pts[i].z - z; md = Math.min(md, dx * dx + dz * dz); }
      if (md < 30 * 30) continue; const sc = .8 + rnd() * 1.1;
      d.position.set(x, 1.5 * sc, z); d.scale.setScalar(sc); d.rotation.y = rnd() * 6; d.updateMatrix(); T.setMatrixAt(c, d.matrix);
      d.position.set(x, 5 * sc, z); d.updateMatrix(); L.setMatrixAt(c, d.matrix);
      d.position.set(x, 7.6 * sc, z); d.scale.setScalar(sc * .7); d.updateMatrix(); L2.setMatrixAt(c, d.matrix); c++; }
    [T, L, L2].forEach(m => { m.castShadow = true; scene.add(m); });
    return [T, L, L2];
  })();
  {
    const cm = new THREE.MeshStandardMaterial({ color: 0xff6a00, roughness: .5 }); const arr = [];
    for (let i = 0; i < N; i += 6) { arr.push([i, 1], [i, -1]); }
    const im = new THREE.InstancedMesh(new THREE.ConeGeometry(.35, .9, 10), cm, arr.length); const d = new THREE.Object3D();
    arr.forEach(([i, s], j) => { const p = pts[i], n = norms[i]; d.position.set(p.x + n.x * s * (HALF + KERB + 1.2), .45, p.z + n.z * s * (HALF + KERB + 1.2)); d.updateMatrix(); im.setMatrixAt(j, d.matrix); });
    im.castShadow = true; scene.add(im);
    const mm = new THREE.MeshStandardMaterial({ color: 0x5b7191, roughness: 1, flatShading: true });
    for (let k = 0; k < 14; k++) { const a = k / 14 * Math.PI * 2, r = 1100 + (k % 3) * 80, h = 140 + (k * 53 % 110);
      const m = new THREE.Mesh(new THREE.ConeGeometry(190 + (k * 37 % 90), h, 6), mm); m.position.set(Math.cos(a) * r, h / 2 - 5, Math.sin(a) * r); m.rotation.y = k; scene.add(m); }
  }

  // ---------- particles (smoke and dust) ----------
  const MAXP = 320;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(MAXP * 3), pCol = new Float32Array(MAXP * 3), pSize = new Float32Array(MAXP), pAlpha = new Float32Array(MAXP);
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1)); pGeo.setAttribute('aAlpha', new THREE.BufferAttribute(pAlpha, 1));
  const pMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { pr: { value: 1 } },
    vertexShader: 'attribute float aSize;attribute float aAlpha;varying float vA;varying vec3 vC;uniform float pr;void main(){vA=aAlpha;vC=color;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=aSize*pr*(260./-mv.z);gl_Position=projectionMatrix*mv;}',
    fragmentShader: 'varying float vA;varying vec3 vC;void main(){float d=length(gl_PointCoord-.5)*2.;float a=smoothstep(1.,.2,d)*vA;if(a<.01)discard;gl_FragColor=vec4(vC,a);}', vertexColors: true });
  const pts3 = new THREE.Points(pGeo, pMat); pts3.frustumCulled = false; scene.add(pts3);
  const P = Array.from({ length: MAXP }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 1, s1: 3, a: .5, r: 1, g: 1, b: 1 }));
  let pHead = 0;
  function emit(x, y, z, vx, vy, vz, life, s0, s1, a, r, g, b) {
    if (pHead >= Math.max(30, Q.part)) pHead = 0; const p = P[pHead++];
    p.life = p.max = life; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.s0 = s0; p.s1 = s1; p.a = a; p.r = r; p.g = g; p.b = b;
  }
  function updateParticles(dt) {
    for (let i = 0; i < MAXP; i++) { const p = P[i];
      if (p.life > 0) { p.life -= dt; const k = 1 - Math.max(0, p.life) / p.max; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vx *= .96; p.vz *= .96;
        pPos[i * 3] = p.x; pPos[i * 3 + 1] = p.y; pPos[i * 3 + 2] = p.z; pSize[i] = p.s0 + (p.s1 - p.s0) * k; pAlpha[i] = p.a * (1 - k) * (p.life > 0 ? 1 : 0); pCol[i * 3] = p.r; pCol[i * 3 + 1] = p.g; pCol[i * 3 + 2] = p.b; }
      else pAlpha[i] = 0; }
    pGeo.attributes.position.needsUpdate = pGeo.attributes.aAlpha.needsUpdate = pGeo.attributes.aSize.needsUpdate = pGeo.attributes.color.needsUpdate = true;
  }

  // ---------- skid marks ----------
  const MAXS = 260;
  const skidMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(.38, 1.1), new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: .45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), MAXS);
  skidMesh.frustumCulled = false; skidMesh.count = 0; scene.add(skidMesh);
  let sHead = 0, sCount = 0; const sd = new THREE.Object3D();
  function addSkid(x, z, yaw) {
    const cap = Math.max(20, Q.skid); if (sHead >= cap) sHead = 0;
    sd.position.set(x, 0.08, z); sd.rotation.set(-Math.PI / 2, 0, 0); sd.rotation.order = 'YXZ'; sd.rotation.set(-Math.PI / 2, yaw, 0); sd.updateMatrix();
    skidMesh.setMatrixAt(sHead++, sd.matrix); sCount = Math.max(sCount, sHead); skidMesh.count = sCount; skidMesh.instanceMatrix.needsUpdate = true;
  }
  function clearSkids() { sHead = 0; sCount = 0; skidMesh.count = 0; }

  // ---------- vehicles ----------
  const models = {}; let modelsOK = false;
  const loader = new GLTFLoader();
  const loadModels = () => Promise.all(TRUCKS.map(c => new Promise(res => loader.load(MODEL_URL(c), g => { models[c] = g.scene; res(true); }, undefined, () => res(false))))).then(r => { modelsOK = r.every(Boolean); return modelsOK; });
  function fallbackCar(ci) {
    const inner = new THREE.Group(), col = TRUCK_HEX[ci];
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, .7, 4.2), new THREE.MeshStandardMaterial({ color: col, roughness: .4, metalness: .3 })); body.position.y = .7;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.5, .6, 2), new THREE.MeshStandardMaterial({ color: 0x1a2030 })); cab.position.set(0, 1.25, -.2); inner.add(body, cab);
    const wF = [], wR = [];
    for (const [x, z, f] of [[-1, 1.4, 1], [1, 1.4, 1], [-1, -1.3, 0], [1, -1.3, 0]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(.4, .4, .35, 18), new THREE.MeshStandardMaterial({ color: 0x151515 })); w.rotation.z = Math.PI / 2; const pv = new THREE.Group(); pv.position.set(x, .4, z); pv.add(w); inner.add(pv); (f ? wF : wR).push({ pv, w }); }
    return { inner, wF, wR, fallback: true };
  }
  function makeCar(ci) {
    const root = new THREE.Group(), tilt = new THREE.Group(); root.add(tilt);
    let wF = [], wR = [], inner;
    if (modelsOK) {
      const m = models[TRUCKS[ci]].clone(true); m.scale.setScalar(2.7);
      m.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
      m.getObjectByName('wheel-front-left') && ['wheel-front-left', 'wheel-front-right'].forEach(n => { const o = m.getObjectByName(n); o.rotation.order = 'YXZ'; wF.push({ pv: o, w: o }); });
      ['wheel-back-left', 'wheel-back-right'].forEach(n => { const o = m.getObjectByName(n); if (o) wR.push({ pv: o, w: o }); });
      inner = m;
    } else { const f = fallbackCar(ci); inner = f.inner; wF = f.wF; wR = f.wR; }
    tilt.add(inner);
    const sh = new THREE.Mesh(new THREE.CircleGeometry(2.1, 20), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: .32, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = .06; sh.scale.set(.85, 1.25, 1); root.add(sh);
    return { root, tilt, wF, wR, blob: sh };
  }

  function applyQuality() {
    renderer.shadowMap.enabled = !!Q.shadow; dl.castShadow = !!Q.shadow;
    const SS = Q.ss; if (dl.shadow.mapSize.x !== SS) { dl.shadow.mapSize.set(SS, SS); if (dl.shadow.map) { dl.shadow.map.dispose(); dl.shadow.map = null; } }
    const SH = mobile ? 34 : 46; Object.assign(dl.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 1, far: 300 }); dl.shadow.camera.updateProjectionMatrix();
    trees.forEach(t => { t.count = Math.min(MAXT, Q.trees); });
    renderer.setPixelRatio(Q.pr); pMat.uniforms.pr.value = Q.pr;
    scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
  }
  applyQuality();
  return { renderer, scene, camera, dl, sun, emit, updateParticles, addSkid, clearSkids, makeCar, loadModels, applyQuality, get modelsOK() { return modelsOK; } };
}
