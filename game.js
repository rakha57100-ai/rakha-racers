import * as THREE from 'three';
import { createWorld, TRUCK_HEX, N, HALF, KERB, pts, tans, norms, trackLen, nearest, gridPos } from './world.js';
import { Net } from './net.js';
import { Sound } from './audio.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const MOBILE = matchMedia('(pointer:coarse)').matches || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || ('ontouchstart' in window && innerWidth < 1000);
const TOTAL = 3;

// ---------- settings ----------
const S = Object.assign({ music: 0.6, sfx: 0.8, quality: 'auto', auto: MOBILE, shake: true, name: '', color: 0 }, JSON.parse(localStorage.getItem('rr_settings') || '{}'));
const saveS = () => localStorage.setItem('rr_settings', JSON.stringify(S));
function qualityFor(q) {
  const dpr = window.devicePixelRatio || 1;
  if (q === 'auto') q = MOBILE ? 'med' : 'high';
  if (q === 'low') return { pr: .75, shadow: false, ss: 512, trees: 90, part: 60, skid: 60 };
  if (q === 'med') return { pr: Math.min(dpr, MOBILE ? 1.25 : 1.5), shadow: true, ss: 1024, trees: 300, part: 160, skid: 140 };
  return { pr: Math.min(dpr, 2), shadow: true, ss: 2048, trees: 700, part: 300, skid: 240 };
}
const Q = qualityFor(S.quality);
let world;
try { world = createWorld($('c'), Q, MOBILE); } catch (e) { $('menuSt').textContent = 'Your browser could not start 3D graphics (WebGL). Try Chrome or Safari.'; throw e; }
const { renderer, scene, camera, dl, sun } = world;
let baseFov = 62;
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setPixelRatio(Q.pr); renderer.setSize(w, h, false); camera.aspect = w / h; baseFov = w / h < 1 ? 82 : 62; camera.fov = baseFov; camera.updateProjectionMatrix();
  $('rot').style.display = (MOBILE && h > w && state === 'race') ? 'flex' : 'none';
}
addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 250));

// ---------- UI plumbing ----------
let state = 'menu';
const screens = ['sMenu', 'sOnline', 'sLobby', 'sSet', 'sHow', 'sPause', 'sRes'];
function show(id) { screens.forEach(s => $(s).classList.toggle('on', s === id)); $('hud').classList.toggle('on', !id); $('touch').style.display = (!id && (MOBILE || 'ontouchstart' in window)) ? 'block' : 'none'; resize(); }
const tap = () => Sound.tap();
document.addEventListener('click', e => { if (e.target.closest('button')) tap(); });
$('name').value = S.name || '';
const sw = $('swatches');
TRUCK_HEX.forEach((c, i) => { const d = document.createElement('div'); d.className = 'sw' + (i === S.color ? ' sel' : ''); d.style.background = c; d.onclick = () => setColor(i); sw.appendChild(d); });
function setColor(i) { S.color = i; saveS(); [...sw.children].forEach((x, j) => x.classList.toggle('sel', j === i)); if (showcase) refreshShowcase(); if (net && net.me) net.setMe({ color: i }); }
const myName = () => { const n = ($('name').value.trim() || 'Player' + (10 + Math.floor(Math.random() * 90))).slice(0, 12); S.name = n; saveS(); return n; };
const ROOM_PARAM = (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
const banner = $('menuSt');

// settings screen
let setReturn = 'sMenu';
function syncSettingsUI() { $('setMusic').value = S.music * 100; $('setSfx').value = S.sfx * 100; $('setQ').value = S.quality; $('setAuto').checked = S.auto; $('setShake').checked = S.shake; }
$('setMusic').oninput = e => { S.music = e.target.value / 100; Sound.music = S.music; Sound.apply(); saveS(); };
$('setSfx').oninput = e => { S.sfx = e.target.value / 100; Sound.sfx = S.sfx; Sound.apply(); saveS(); };
$('setQ').onchange = e => { S.quality = e.target.value; saveS(); Object.assign(Q, qualityFor(S.quality)); adaptive.lock = false; world.applyQuality(); resize(); };
$('setAuto').onchange = e => { S.auto = e.target.checked; saveS(); };
$('setShake').onchange = e => { S.shake = e.target.checked; saveS(); };
$('bSet').onclick = () => { setReturn = 'sMenu'; syncSettingsUI(); show('sSet'); };
$('bPSet').onclick = () => { setReturn = 'sPause'; syncSettingsUI(); show('sSet'); };
$('bSetBack').onclick = () => show(setReturn);
$('bHow').onclick = () => show('sHow'); $('bHowBack').onclick = () => show('sMenu');
document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => show('sMenu'));
Sound.music = S.music; Sound.sfx = S.sfx;

// ---------- menu backdrop (showcase truck orbiting) ----------
let showcase = null;
function refreshShowcase() { if (showcase) scene.remove(showcase.root); showcase = world.makeCar(S.color); const g = gridPos(1); showcase.root.position.set(g.x + 0, 0.02, g.z - 1); showcase.root.rotation.y = g.h; scene.add(showcase.root); }

// ---------- cars ----------
const cars = []; let me = null; let running = false, paused = false, raceStart = 0, mode = 'solo', finishedShown = false;
class Car {
  constructor(o) {
    Object.assign(this, { id: o.id, name: o.name, ci: o.ci, slot: o.slot, local: !!o.local, ai: !!o.ai, remote: !!o.remote, x: 0, z: 0, h: 0, vx: 0, vz: 0, steer: 0, spin: 0, roll: 0, pitch: 0, lap: 0, prog: 0, idx: 0, prevIdx: 0, half: false, fin: false, finT: 0, skid: 0, off: false, lastSkid: [0, 0, 0, 0], lane: 0, skill: 1 });
    this.m = world.makeCar(this.ci); scene.add(this.m.root);
    const g = gridPos(this.slot); this.x = g.x; this.z = g.z; this.h = g.h; this.idx = this.prevIdx = nearest(this.x, this.z).i;
    this.tx = this.x; this.tz = this.z; this.th = this.h; this.hasNet = false;
  }
  dispose() { scene.remove(this.m.root); }
  place() {
    const r = this.m.root; r.position.set(this.x, 0.02, this.z); r.rotation.y = this.h; this.m.tilt.rotation.set(this.pitch, 0, this.roll);
    for (const w of this.m.wR) w.w.rotation.x = this.spin;
    for (const w of this.m.wF) { w.w.rotation.x = this.spin; w.pv.rotation.y = this.steer * .5; }
  }
}
function clearCars() { cars.forEach(c => c.dispose()); cars.length = 0; me = null; world.clearSkids(); }

// ---------- input ----------
const keys = {}; const touch = { l: 0, r: 0, b: 0, g: 0 };
addEventListener('keydown', e => { keys[e.code] = true; if (e.code === 'KeyR') resetToTrack(); if (e.code === 'KeyC') camMode = (camMode + 1) % 3; if ((e.code === 'Escape' || e.code === 'KeyP') && state === 'race') pauseGame(); if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); });
addEventListener('keyup', e => keys[e.code] = false);
function bindT(id, k) { const el = $(id); const on = e => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (_) { } touch[k] = 1; el.classList.add('on'); }; const off = e => { e.preventDefault(); touch[k] = 0; el.classList.remove('on'); };
  el.addEventListener('pointerdown', on); ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => el.addEventListener(ev, off)); el.addEventListener('contextmenu', e => e.preventDefault()); }
bindT('tL', 'l'); bindT('tR', 'r'); bindT('tB', 'b'); bindT('tG', 'g');
document.addEventListener('touchmove', e => { if (!e.target.closest('.scr')) e.preventDefault(); }, { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault());
let camMode = 0; $('bCam').onclick = () => { camMode = (camMode + 1) % 3; };
$('bPause').onclick = () => { if (state === 'race') pauseGame(); };
function resetToTrack() { if (!me || !running) return; const nr = nearest(me.x, me.z), p = pts[nr.i], t = tans[nr.i]; me.x = p.x; me.z = p.z; me.h = Math.atan2(t.x, t.z); me.vx = me.vz = 0; }

// ---------- physics ----------
const MAXV = 60;
function drive(c, inp, dt) {
  const fx = Math.sin(c.h), fz = Math.cos(c.h), rx = fz, rz = -fx;
  let vf = c.vx * fx + c.vz * fz, vl = c.vx * rx + c.vz * rz;
  const nr = nearest(c.x, c.z); c.idx = nr.i; c.off = nr.d > HALF + KERB; c.dist = nr.d;
  const maxv = (c.off ? 24 : MAXV) * (c.ai ? c.skill : 1);
  if (inp.thr) { vf += 21 * (1 - Math.max(0, vf) / (maxv + 8)) * dt * inp.thr; }
  if (inp.br) vf -= (vf > 0 ? 40 : 16) * dt;
  if (inp.hb) vf *= Math.exp(-.9 * dt);
  vf -= vf * (0.012 + (c.off ? .5 : 0)) * dt * Math.abs(vf) * .12 + Math.sign(vf) * 1.2 * dt * (inp.thr ? 0 : 1);
  if (vf > maxv) vf -= (vf - maxv) * dt * 2;
  vl *= Math.exp(-(inp.hb ? 1.8 : 7.5) * dt);
  c.steer += (inp.st - c.steer) * Math.min(1, dt * 9);
  const yaw = c.steer * 1.9 * Math.min(1, Math.abs(vf) / 7) / (1 + Math.abs(vf) / 32) * (vf >= 0 ? 1 : -1) * (inp.hb ? 1.5 : 1);
  c.h += yaw * dt;
  const fx2 = Math.sin(c.h), fz2 = Math.cos(c.h);
  c.vx = fx2 * vf + fz2 * vl; c.vz = fz2 * vf - fx2 * vl;
  // soft invisible wall
  if (nr.d > HALF + 28) { const p = pts[nr.i], dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz) || 1; c.vx += dx / d * 30 * dt; c.vz += dz / d * 30 * dt; }
  // car to car
  for (const o of cars) { if (o === c) continue; const dx = c.x - o.x, dz = c.z - o.z, d = Math.hypot(dx, dz);
    if (d < 2.7 && d > 0.01) { const nx = dx / d, nz = dz / d; c.x += nx * (2.7 - d); c.z += nz * (2.7 - d); const rel = c.vx * nx + c.vz * nz - (o.vx * nx + o.vz * nz);
      if (rel < 0) { c.vx -= nx * rel * 1.25; c.vz -= nz * rel * 1.25; if (c.local && -rel > 4) { Sound.bump(-rel); if (navigator.vibrate) navigator.vibrate(30); shake = Math.min(1, -rel / 18); } } } }
  c.x += c.vx * dt; c.z += c.vz * dt; c.spin += vf * dt / .4;
  c.roll += (-c.steer * Math.min(1, Math.abs(vf) / 30) * .07 - c.roll) * dt * 6; c.pitch += ((inp.thr ? -.015 : inp.br ? .025 : 0) - c.pitch) * dt * 5;
  c.skid = clamp((Math.abs(vl) - 2.2) / 5, 0, 1) * (Math.abs(vf) > 6 ? 1 : 0); if (inp.hb && Math.abs(vf) > 12) c.skid = Math.max(c.skid, .8);
  c.vf = vf; c.vl = vl;
  // laps
  if (running) { const i = nr.i; if (i > N * .4 && i < N * .6) c.half = true;
    if (c.prevIdx > N * .85 && i < N * .15 && c.half && !c.fin) { c.half = false; c.lap++; if (c.local) { Sound.lap(); showMsg(c.lap >= TOTAL ? 'FINISH!' : 'LAP ' + (c.lap + 1) + '/' + TOTAL, 1400); }
      if (c.lap >= TOTAL) { c.fin = true; c.finT = performance.now() - raceStart; } }
    c.prevIdx = i; c.prog = c.lap + i / N; }
  return vf;
}
function wrapA(a) { return ((a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; }
function aiInput(c) {
  if (!running) return { thr: 0, br: 0, hb: 0, st: 0 };
  const v = Math.max(0, c.vf || 0), idx = c.idx, look = Math.floor(7 + v * .16), t = (idx + look) % N, n = norms[t];
  const tx = pts[t].x + n.x * c.lane, tz = pts[t].z + n.z * c.lane;
  const diff = wrapA(Math.atan2(tx - c.x, tz - c.z) - c.h);
  const a2 = tans[(idx + look * 2 + 6) % N], a1 = tans[idx], ca = Math.acos(clamp(a1.x * a2.x + a1.z * a2.z, -1, 1));
  let target = MAXV * c.skill * (1 - Math.min(.55, ca * 1.5));
  if (me) { const d = (c.prog - me.prog); target *= d > .08 ? 0.9 : d < -.08 ? 1.05 : 1; }
  return { thr: v < target ? 1 : 0, br: v > target * 1.18 ? 1 : 0, hb: 0, st: clamp(diff * 2.6, -1, 1) };
}

// ---------- effects ----------
let shake = 0, camPos = new THREE.Vector3(), camInit = false;
const lastE = new Map();
function effects(c, dt) {
  const fx = Math.sin(c.h), fz = Math.cos(c.h), rx = fz, rz = -fx; const sp = Math.hypot(c.vx, c.vz);
  const wx = [-.95, .95];
  for (const s of wx) {
    const px = c.x - fx * 1.5 + rx * s, pz = c.z - fz * 1.5 + rz * s;
    if (c.skid > .25 && !c.off && Math.random() < .55) world.emit(px, .25, pz, (Math.random() - .5) * 1.5, .9 + Math.random(), (Math.random() - .5) * 1.5, .8, 1.1, 4.2, .42 * c.skid, .85, .85, .88);
    else if (c.off && sp > 6 && Math.random() < .5) world.emit(px, .3, pz, -c.vx * .1 + (Math.random() - .5) * 2, 1 + Math.random() * 1.2, -c.vz * .1 + (Math.random() - .5) * 2, .9, .9, 3.4, .5, .5, .42, .26);
    if (c.skid > .3 && !c.off) { const key = c.id + (s > 0 ? 'r' : 'l'), lp = lastE.get(key); if (!lp || Math.hypot(px - lp[0], pz - lp[1]) > .9) { world.addSkid(px, pz, c.h); lastE.set(key, [px, pz]); } }
  }
  if (c.vf > 6 && c.fire) { }
}

// ---------- race flow ----------
let net = null, isHost = false, roomCode = '', hostSeenAt = 0;
let lastSend = 0;
function showMsg(t, ms) { const m = $('msg'); m.textContent = t; if (ms) setTimeout(() => { if (m.textContent === t) m.textContent = ''; }, ms); }
const audioReady = () => Promise.race([ensureAudio().catch(() => { }), new Promise(r => setTimeout(r, 1200))]);
async function ensureAudio() { await Sound.init(); Sound.music = S.music; Sound.sfx = S.sfx; Sound.apply(); Sound.startMusic(false); }

function enterRace() {
  state = 'countdown'; finishedShown = false; paused = false; running = false; camInit = false;
  show(null); history.pushState({ g: 1 }, ''); resize();
  if (MOBILE) { try { const d = document.documentElement; const p = d.requestFullscreen || d.webkitRequestFullscreen; if (p) { const r = p.call(d); if (r && r.then) r.then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => { })).catch(() => { }); } } catch (e) { } }
  try { navigator.wakeLock && navigator.wakeLock.request('screen').catch(() => { }); } catch (e) { }
  Sound.setIntense(false); Sound.engineOn();
  let n = 3; const tick = () => { if (state !== 'countdown') return; if (n > 0) { showMsg(String(n)); Sound.countdown(false); n--; setTimeout(tick, 900); } else { showMsg('GO!', 900); Sound.countdown(true); running = true; state = 'race'; raceStart = performance.now(); Sound.setIntense(true); resize(); } };
  tick();
}
async function startSolo() {
  await audioReady(); mode = 'solo'; clearCars();
  const slots = [0, 1, 2, 3], mySlot = 3; const names = ['Nitro', 'Blaze', 'Turbo'];
  me = new Car({ id: 'me', name: myName(), ci: S.color, slot: mySlot, local: true }); cars.push(me);
  const free = [0, 1, 2, 3].filter(i => i !== S.color); let k = 0;
  slots.filter(s => s !== mySlot).forEach((s, i) => { const a = new Car({ id: 'ai' + i, name: names[i], ci: free[i], slot: s, ai: true }); a.skill = [0.93, 0.88, 0.83][i]; a.lane = [-2.5, 2.5, 0][i]; cars.push(a); });
  if (showcase) { scene.remove(showcase.root); showcase = null; }
  enterRace();
}
function startOnline(grid) {
  mode = 'online'; clearCars(); if (showcase) { scene.remove(showcase.root); showcase = null; }
  const ros = new Map(net.list().map(p => [p.id, p]));
  grid.forEach((id, slot) => { const p = ros.get(id); if (!p) return; const local = id === net.id;
    const c = new Car({ id, name: p.name, ci: p.color, slot, local, remote: !local }); cars.push(c); if (local) me = c; });
  if (!me) { leaveToMenu('You were not in the starting grid.'); return; }
  enterRace();
}
function pauseGame() { if (state !== 'race' && state !== 'countdown') return; paused = true; state = state === 'race' ? 'racep' : 'countdownp'; $('bRestart').style.display = mode === 'solo' ? 'block' : 'none'; show('sPause'); Sound.setIntense(false); }
function resumeGame() { paused = false; state = running ? 'race' : 'countdown'; show(null); Sound.setIntense(true); }
$('bResume').onclick = resumeGame;
$('bRestart').onclick = () => { startSolo(); };
$('bExit').onclick = () => leaveToMenu();
$('bAgain').onclick = () => { if (mode === 'solo') startSolo(); else backToLobby(); };
$('bResMenu').onclick = () => leaveToMenu();
addEventListener('popstate', () => { if (state === 'race' || state === 'countdown') { pauseGame(); history.pushState({ g: 1 }, ''); } else if (state === 'racep' || state === 'countdownp') { /* stay in pause */ history.pushState({ g: 1 }, ''); } else if (state === 'lobby') { leaveToMenu(); } else if (state === 'results') { leaveToMenu(); } });
function leaveToMenu(msg) {
  running = false; paused = false; state = 'menu'; Sound.engineOff(); clearCars();
  if (net) { net.leave(); net = null; } isHost = false;
  try { document.fullscreenElement && document.exitFullscreen(); } catch (e) { }
  Sound.setIntense(false); $('msg').textContent = ''; refreshShowcase(); show('sMenu'); banner.textContent = msg || '';
}
function endRace() {
  if (finishedShown) return; finishedShown = true; Sound.fanfare();
  setTimeout(() => { if (state === 'menu' || state === 'lobby') return; state = 'results'; Sound.engineOff(); renderResults(); $('bAgain').textContent = mode === 'solo' ? 'Race again' : 'Back to lobby'; show('sRes'); }, 1800);
}
function standings() { return cars.slice().sort((a, b) => (b.fin - a.fin) || (a.fin && b.fin ? a.finT - b.finT : b.prog - a.prog)); }
function renderResults() {
  const s = standings(), p = s.indexOf(me) + 1; $('resTitle').textContent = p === 1 ? 'You won! 🏆' : 'You finished ' + p + (p === 2 ? 'nd' : p === 3 ? 'rd' : 'th');
  $('resList').innerHTML = s.map((c, i) => `<div class="pl"><i style="background:${TRUCK_HEX[c.ci]}"></i>${i + 1}. ${esc(c.id === me.id ? 'You' : c.name)}<em>${c.fin ? (c.finT / 1000).toFixed(1) + 's' : 'racing...'}</em></div>`).join('');
}
const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

// ---------- online: lobby ----------
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
function wireNet() {
  net.on('roster', () => { renderLobby(); pruneCars(); }).on('status', n => { if (state === 'lobby' && !$('lobSt').dataset.err) $('lobSt').textContent = n ? '' : 'Connecting...'; })
    .on('go', g => { if (state === 'lobby') { audioReady().then(() => startOnline(g.grid)); } })
    .on('state', (id, a) => { const c = cars.find(x => x.id === id); if (!c || !c.remote) return;
      c.tx = a[1]; c.tz = a[2]; c.th = a[3]; c.vx = a[4]; c.vz = a[5]; c.steer = a[6]; c.spin = a[7]; c.lap = a[8]; c.prog = a[9]; c.roll = a[10]; c.pitch = a[11]; c.fin = !!a[12]; c.skid = a[13]; if (a[14]) c.finT = a[14]; c.lastNet = performance.now();
      if (!c.hasNet) { c.x = c.tx; c.z = c.tz; c.h = c.th; c.hasNet = true; } });
}
function pruneCars() { if (!net || mode !== 'online' || !cars.length || state === 'lobby') return; for (let i = cars.length - 1; i >= 0; i--) { const c = cars[i]; if (c.remote && !net.roster.has(c.id)) { c.dispose(); cars.splice(i, 1); showMsg(c.name + ' left', 2000); } } }
function renderLobby() {
  if (!net) return; const list = net.list();
  // keep colours unique: the later joiner moves to a free colour
  const mine = net.roster.get(net.id);
  if (mine && state === 'lobby') { const clash = list.find(p => p.id !== net.id && p.color === mine.color && ((p.t < mine.t) || (p.t === mine.t && p.id < net.id)));
    if (clash) { const used = new Set(list.map(p => p.color)); const f = [0, 1, 2, 3].find(i => !used.has(i)); if (f != null) { S.color = f; saveS(); [...sw.children].forEach((x, j) => x.classList.toggle('sel', j === f)); net.setMe({ color: f }); return; } } }
  let h = ''; for (let i = 0; i < 4; i++) { const p = list[i];
    h += p ? `<div class="pl"><i style="background:${TRUCK_HEX[p.color] || '#888'}"></i>${esc(p.name)}<em>${p.host ? 'HOST' : ''}${p.id === net.id ? (p.host ? ' · YOU' : 'YOU') : ''}</em></div>` : `<div class="pl empty"><i style="background:#444"></i>Waiting for player...</div>`; }
  $('plist').innerHTML = h; $('bStart').style.display = isHost ? 'block' : 'none'; $('bStart').disabled = !(isHost && list.length >= 2);
  if (state === 'lobby') {
    if (!$('lobSt').dataset.err) $('lobSt').textContent = isHost ? (list.length < 2 ? 'Share the code or link with your friends...' : 'Everyone ready? Press Start race.') : 'Waiting for the host to start the race...';
    if (!isHost) { const hostIn = list.some(p => p.host); if (hostIn) hostSeenAt = Date.now(); else if (Date.now() - hostSeenAt > 9000) leaveToMenu('The host left the room.'); }
  }
}
async function openLobby(code, host) {
  roomCode = code; isHost = host; hostSeenAt = Date.now(); state = 'lobby';
  $('roomCode').textContent = code; const url = location.origin + location.pathname + '?room=' + code; $('roomLink').textContent = url; $('lobSt').dataset.err = ''; $('lobSt').textContent = 'Connecting...';
  $('plist').innerHTML = ''; $('bStart').style.display = host ? 'block' : 'none'; $('bStart').disabled = true; show('sLobby'); history.pushState({ l: 1 }, '');
}
async function goOnline(code, host) {
  const name = myName(); await audioReady();
  if (net) { net.leave(); }
  net = new Net(); wireNet(); const prevState = state;
  openLobby(code, host);
  try { await net.connect(code, { name, color: S.color }, host); }
  catch (e) { net.leave(); net = null; state = 'menu'; show(host ? 'sOnline' : 'sMenu'); (host ? $('onSt') : banner).textContent = 'Could not connect to the game servers. Check your internet and try again.'; return; }
  if (host) { net.setRoomState('lobby'); hostSeenAt = Date.now(); renderLobby(); return; }
  // joiner: wait a moment for the retained presence of the host and players
  $('lobSt').textContent = 'Joining room ' + code + '...';
  await new Promise(r => setTimeout(r, 2200));
  const list = net.list(), others = list.filter(p => p.id !== net.id), hostP = others.find(p => p.host);
  const fail = msg => { net.leave(); net = null; state = 'menu'; show('sMenu'); banner.textContent = msg; };
  if (!hostP) return fail('Room ' + code + ' not found. Check the code, or ask the host to create a new room.');
  if (others.length >= 4) return fail('This room is full (4 players max).');
  if (net.roomState && net.roomState.state === 'racing') return fail('That race already started. Ask the host to go back to the lobby, then try again.');
  renderLobby();
}
function backToLobby() { running = false; Sound.engineOff(); clearCars(); state = 'lobby'; if (isHost && net) net.setRoomState('lobby'); show('sLobby'); renderLobby(); Sound.setIntense(false); }
$('bOnline').onclick = () => { if (ROOM_PARAM) { goOnline(ROOM_PARAM, false); } else { $('onSt').textContent = ''; show('sOnline'); } };
$('bCreate').onclick = () => goOnline(randCode(), true);
$('bJoin').onclick = () => { const c = $('codeIn').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length < 4) { $('onSt').textContent = 'Enter the room code your friend shared.'; return; } goOnline(c, false); };
$('codeIn').oninput = e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); };
$('bStart').onclick = () => { if (!net || !isHost) return; const list = net.list(); if (list.length < 2) return; const g = net.sendGo(list.map(p => p.id), TOTAL); audioReady().then(() => startOnline(g.grid)); };
$('bLeave').onclick = () => leaveToMenu();
$('bCopy').onclick = async () => { const u = $('roomLink').textContent; try { await navigator.clipboard.writeText(u); $('bCopy').textContent = 'Copied!'; } catch (e) { $('bCopy').textContent = 'Long-press the link to copy'; } setTimeout(() => $('bCopy').textContent = 'Copy link', 2500); };
$('bShare').onclick = () => { const u = $('roomLink').textContent; if (navigator.share) navigator.share({ title: 'Rakha Racers', text: 'Join my race! Room ' + roomCode, url: u }).catch(() => { }); else $('bCopy').click(); };
$('bSolo').onclick = () => startSolo();
if (ROOM_PARAM) { $('bOnline').textContent = 'Join room ' + ROOM_PARAM; banner.textContent = 'You were invited to room ' + ROOM_PARAM + '. Enter your name and press Join.'; }

// ---------- adaptive quality ----------
const adaptive = { acc: 0, n: 0, lock: false };
function adapt(dt) { if (S.quality !== 'auto' || adaptive.lock || (state !== 'race' && state !== 'countdown')) return; adaptive.acc += dt; adaptive.n++; if (adaptive.acc < 2.5) return; const fps = adaptive.n / adaptive.acc; adaptive.acc = 0; adaptive.n = 0;
  if (fps < 30 && Q.pr > .55) { Q.pr = Math.max(.55, Q.pr * .82); resize(); world.applyQuality(); }
  else if (fps < 24 && Q.pr <= .8 && Q.shadow) { Q.shadow = false; Q.trees = Math.min(Q.trees, 120); Q.part = Math.min(Q.part, 80); world.applyQuality(); } }

// ---------- camera ----------
function updateCam(dt) {
  const c = me, sp = Math.hypot(c.vx, c.vz), fx = Math.sin(c.h), fz = Math.cos(c.h);
  const back = camMode === 0 ? 8.2 + sp * .035 : camMode === 1 ? 5 : .5, up = camMode === 0 ? 3.3 : camMode === 1 ? 2.1 : 1.3;
  const tx = c.x - fx * back, tz = c.z - fz * back;
  if (!camInit || camMode === 2) { camPos.set(tx, up, tz); camInit = true; } else { camPos.x += (tx - camPos.x) * Math.min(1, dt * 6); camPos.z += (tz - camPos.z) * Math.min(1, dt * 6); camPos.y += (up - camPos.y) * Math.min(1, dt * 4); }
  camera.position.copy(camPos);
  if (S.shake) { const k = (sp > 38 ? (sp - 38) / 80 : 0) + shake * 1.2; camera.position.x += (Math.random() - .5) * k * .18; camera.position.y += (Math.random() - .5) * k * .18; }
  shake = Math.max(0, shake - dt * 2.5);
  camera.lookAt(c.x + fx * (camMode === 2 ? 20 : 6), camMode === 2 ? 1.2 : 1.3, c.z + fz * (camMode === 2 ? 20 : 6));
  camera.fov += ((baseFov + Math.min(20, sp * .3)) - camera.fov) * dt * 3; camera.updateProjectionMatrix();
  dl.position.set(c.x + sun.x * 120, sun.y * 120, c.z + sun.z * 120); dl.target.position.set(c.x, 0, c.z);
  $('fx').style.opacity = clamp((sp - 36) / 28, 0, .9);
}

// ---------- HUD ----------
const mini = $('mini').getContext('2d'); let minB = null, tHud = 0;
function drawMini() {
  const g = mini, W = 112; g.clearRect(0, 0, W, W);
  if (!minB) { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; pts.forEach(p => { a = Math.min(a, p.x); b = Math.max(b, p.x); c = Math.min(c, p.z); d = Math.max(d, p.z); }); minB = { a, c, s: (W - 18) / Math.max(b - a, d - c) }; }
  const m = minB, X = x => 9 + (x - m.a) * m.s, Y = z => 9 + (z - m.c) * m.s;
  g.strokeStyle = '#fffb'; g.lineWidth = 3.5; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(X(p.x), Y(p.z)) : g.moveTo(X(p.x), Y(p.z))); g.closePath(); g.stroke();
  for (const c of cars) { g.fillStyle = TRUCK_HEX[c.ci]; g.strokeStyle = c === me ? '#fff' : '#000'; g.lineWidth = 2; g.beginPath(); g.arc(X(c.x), Y(c.z), c === me ? 5 : 4, 0, 7); g.fill(); g.stroke(); }
}
function hud(vf, t) {
  $('kmh').textContent = Math.round(Math.abs(vf) * 3.6);
  const s = standings(), pos = s.indexOf(me) + 1; $('pos').innerHTML = pos + '<small>/' + cars.length + '</small>';
  $('lap').textContent = 'LAP ' + Math.min(me.lap + 1, TOTAL) + '/' + TOTAL;
  if (running && !me.fin) { const e = (t - raceStart) / 1000; $('tm').textContent = Math.floor(e / 60) + ':' + (e % 60).toFixed(1).padStart(4, '0'); }
  if (t - tHud > 400) { tHud = t; $('rank').innerHTML = s.map((c, i) => `<div><i style="background:${TRUCK_HEX[c.ci]}"></i>${i + 1}. ${esc(c === me ? 'You' : c.name)}</div>`).join(''); }
  drawMini();
}

// ---------- main loop ----------
let last = performance.now(), vfNow = 0;
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now(); const rdt = (now - last) / 1000; const dt = Math.min(.05, rdt); last = now; adapt(rdt);
  if (me && (state === 'race' || state === 'countdown' || state === 'racep' || state === 'countdownp' || state === 'results')) {
    const frozen = paused && mode === 'solo';
    if (!frozen) {
      const l = $('tL'); let thr = (keys.ArrowUp || keys.KeyW ? 1 : 0) + touch.g, br = (keys.ArrowDown || keys.KeyS ? 1 : 0), hb = (keys.Space ? 1 : 0) || touch.b;
      if (S.auto && (MOBILE || 'ontouchstart' in window) && !touch.b) thr = 1;
      let st = (keys.ArrowLeft || keys.KeyA ? 1 : 0) - (keys.ArrowRight || keys.KeyD ? 1 : 0) + touch.l - touch.r;
      if (!running || paused) { thr = br = hb = st = 0; }
      for (const c of cars) {
        if (c.local) { vfNow = drive(c, { thr: Math.min(1, thr), br, hb, st: clamp(st, -1, 1) }, dt); }
        else if (c.ai) drive(c, aiInput(c), dt);
        else if (c.remote && c.hasNet) { const age = Math.min(.25, (now - (c.lastNet || 0)) / 1000), px = c.tx + c.vx * age, pz = c.tz + c.vz * age, k = Math.min(1, dt * 14); c.x += (px - c.x) * k; c.z += (pz - c.z) * k; c.h += wrapA(c.th - c.h) * k; }
        effects(c, dt);
      }
      if (me.fin && !finishedShown) endRace();
      if (mode === 'online' && net && now - lastSend > 50) { lastSend = now; net.sendState([0, +me.x.toFixed(2), +me.z.toFixed(2), +me.h.toFixed(3), +me.vx.toFixed(2), +me.vz.toFixed(2), +me.steer.toFixed(2), +me.spin.toFixed(2), me.lap, +me.prog.toFixed(4), +me.roll.toFixed(3), +me.pitch.toFixed(3), me.fin ? 1 : 0, +me.skid.toFixed(2), me.fin ? Math.round(me.finT) : 0]); }
      Sound.engine(clamp(Math.abs(vfNow) / MAXV, 0, 1), running && (thr > 0) ? 1 : 0, me.skid);
    }
    for (const c of cars) c.place();
    world.updateParticles(frozen ? 0 : dt); updateCam(dt); for (const o of cars) if (o !== me) { const dx = o.x - camera.position.x, dz = o.z - camera.position.z; o.m.root.visible = dx * dx + dz * dz > 20; } if (state !== 'results') hud(vfNow, now);
    if (state === 'results' && now - tHud > 600) { tHud = now; renderResults(); }
  } else {
    const t = now / 7000, p = pts[0]; camera.position.set(p.x + Math.cos(t) * 15, 3.4, p.z + Math.sin(t) * 15); camera.lookAt(p.x, 1.2, p.z);
    if (showcase) showcase.root.rotation.y += dt * .5; world.updateParticles(dt);
  }
  renderer.render(scene, camera);
}
$('bOnline').disabled = true; $('bSolo').disabled = true; $('bOnline').dataset.t = $('bOnline').textContent; $('bSolo').dataset.t = $('bSolo').textContent; $('bSolo').textContent = 'Loading cars...';
world.loadModels().then(ok => { $('bOnline').disabled = false; $('bSolo').disabled = false; $('bSolo').textContent = $('bSolo').dataset.t; if (!ok) banner.textContent = 'Car models could not load, using simple cars.'; refreshShowcase(); });
resize(); frame();
window.__rr = { get me() { return me; }, cars, get state() { return state; }, get net() { return net; }, get running() { return running; }, Q, scene, S };
