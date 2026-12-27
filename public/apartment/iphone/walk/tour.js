import { targeting } from './target.mjs?v=7.5';
import { chooseDetail, recordLoad } from './detail.mjs?v=7.3';
import { approach, rooms, zones, zoneAt, roomAt, walk, aim, move, glide, clamp, lap, neighbors } from './navigation.mjs?v=7.5';
import { makePlan } from './plan.js?v=7.5';
import { opening } from './opening.js?v=7.4.3';

const $ = id => document.getElementById(id);
const root = document.documentElement;
const params = new URLSearchParams(location.search);
const mobile = navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;
// A touch-capable laptop still gets desktop walking speed. iPadOS can
// report a Mac user agent and a fine pointer when using a trackpad.
const handheld = matchMedia('(pointer: coarse)').matches || navigator.userAgentData?.mobile ||
  /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
const manualSpeed = handheld ? .7 : 1;
const override = ['lite','plus','full'].find(q => params.get('quality') === q);
let quality;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const degrees = 180 / Math.PI;
let velocity = [0, 0, 0];
const motion = $('motion');
try { motion.checked = localStorage.getItem('tour.walking') !== 'off'; } catch {}
motion.onchange = () => {
  try { localStorage.setItem('tour.walking', motion.checked ? 'on' : 'off'); } catch {}
  if (!motion.checked && journey) {
    pose = journey.at(journey.duration);
    arrive();
    dirty = true;
  }
};
const stop = Math.max(0, rooms.findIndex(room => room.id === params.get('room')));
const initial = rooms[stop];
let pose = { position: [...initial.position], ...aim(initial.position, initial.target) };
let zone = -1, journey = null, queue = null, paused = false;
let elapsed = 0, dwell = 0, dirty = true, offsetYaw = 0, offsetPitch = 0;
const keys = new Set();
const sticks = { move: [0, 0], look: [0, 0] };
const floorPlan = makePlan(index => {
  $('map').close();
  select(index);
});

function label() {
  const current = zoneAt(pose.position);
  if (zone === current) return;
  zone = current;
  const room = zones[zone];
  $('room').querySelector('span').textContent = room.name;
  $('room').querySelector('img').src = '../../type/' + room.id + '.svg';
  const exits = neighbors(zone);
  ['previous','forward'].forEach((id, i) => {
    const neighbor = rooms[exits[i]];
    $(id).querySelector('small').textContent = neighbor.name;
    $(id).setAttribute('aria-label', 'Walk to ' + neighbor.name);
    $(id).onclick = () => select(exits[i]);
  });
  for (const detail of ['adaptive', 'lite', 'plus', 'full']) {
    const link = new URL(location.href);
    if (detail === 'adaptive') link.searchParams.delete('quality');
    else link.searchParams.set('quality', detail);
    link.searchParams.set('room', rooms[roomAt(pose.position)].id);
    $(detail).href = link.href;
    $(detail).setAttribute('aria-current', String(detail === (override || 'adaptive')));
  }
  $('adaptive').title = override ? 'Choose automatically' : 'Using ' + quality;
  document.querySelector('.quality span').textContent = override ? 'Scan detail' :
    'Scan · ' + quality[0].toUpperCase() + quality.slice(1);
}

function playback() {
  const running = queue && !paused;
  $('auto').querySelector('use').setAttribute('href', running ? '#pause' : '#play');
  $('auto').querySelector('span').textContent = running ? 'Pause tour' : paused ? 'Resume' : 'Play tour';
}

function takeOver() {
  journey = null;
  if (queue) {
    queue = null;
    paused = false;
    playback();
  }
}

function arrive() {
  journey = null;
  if (queue && !queue.length) takeOver();
}

function go({index, home}) {
  journey = walk(pose.position, index, pose.yaw, pose.pitch, reducedMotion.matches, home);
  elapsed = offsetYaw = offsetPitch = dwell = 0;
  if (!motion.checked) {
    pose = journey.at(journey.duration);
    arrive();
  }
  dirty = true;
}

function select(index) {
  clearInput();
  takeOver();
  go({index});
}

function look(dx, dy) {
  pose.yaw += dx;
  const next = clamp(pose.pitch + dy, -1.32, 1.32);
  if (journey) {
    offsetYaw += dx;
    offsetPitch += next - pose.pitch;
  }
  pose.pitch = next;
  dirty = true;
}

$('recenter').onclick = () => select(roomAt(pose.position));
$('auto').onclick = () => {
  if (queue) paused = !paused;
  else {
    clearInput();
    queue = lap(pose);
    go(queue.shift());
  }
  playback();
};
$('open-map').onclick = () => {
  clearInput();
  $('map').showModal();
};
$('map').onclick = e => {
  if (e.target !== $('map')) return;
  const r = e.target.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) $('map').close();
};
function setHeight(value, fromKeys = false) {
  if (!fromKeys) { cancelTap(); velocity[2] = 0; }
  takeOver();
  const slider = $('height');
  // Keep sub-step key movement so the slider's rounding doesn't affect speed.
  const y = clamp(value, Number(slider.min), Number(slider.max));
  if (y === pose.position[1]) return;
  slider.value = y;
  pose.position = [pose.position[0], y, pose.position[2]];
  dirty = true;
}
$('height').onpointerup = () => $('height').blur();
$('height').oninput = event => setHeight(event.target.valueAsNumber);
$('lower-eye').onclick = () => setHeight(pose.position[1] - .1);
$('raise-eye').onclick = () => setHeight(pose.position[1] + .1);

let targets, requestId = 0;
function cancelTap() {
  requestId++;
  targets?.hide();
}

async function visit(x,y) {
  clearInput();
  takeOver();
  const id = requestId;
  const hit = await targets.pick(x,y);
  if (id !== requestId || !hit) return;
  targets.pin(hit);
  go({home: approach(pose.position, hit.focus, targets.clear)});
}

// A separate pointer owner for each surface allows two thumbs simultaneously.
const releases = [];
function pointer(id, update, release = () => {}) {
  const el = $(id);
  let owner = null, prev, tap;
  const isTap = e => tap && Math.hypot(e.clientX-tap.clientX,e.clientY-tap.clientY)
    <= (tap.pointerType === 'touch' ? 10 : 5);
  const reset = () => {
    if (owner === null) return;
    const pointerId = owner;
    owner = tap = null;
    if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
    el.classList.remove('active');
    release();
  };
  releases.push(reset);
  el.onpointerdown = event => {
    if (owner !== null) { tap = null; return; }
    if (event.button !== 0) return;
    event.preventDefault();
    cancelTap();
    owner = event.pointerId;
    tap = id === 'drag' && event.isPrimary ? event : null;
    el.setPointerCapture(owner);
    el.classList.add('active');
    prev = event;
    if (!tap) update(event, prev);
  };
  el.onpointermove = event => {
    if (event.pointerId !== owner || isTap(event)) return;
    tap = null;
    update(event, prev);
    prev = event;
  };
  el.onpointerup = el.onpointercancel = el.onlostpointercapture = event => {
    if (event.pointerId !== owner) return;
    const clicked = event.type === 'pointerup' && isTap(event) &&
      event.timeStamp-tap.timeStamp < 550;
    reset();
    if (clicked) visit(event.clientX,event.clientY);
  };
}
function clearInput() {
  cancelTap();
  velocity.fill(0);
  keys.clear();
  for (const id of ['move','look']) {
    const knob = $(id).querySelector('i');
    knob.dataset.position = knob.style.transform = '';
  }
  releases.forEach(release => release());
}
pointer('drag', (e, last) => {
  const scale = 2.2 / (Math.min(innerHeight, innerWidth));
  look((last.clientX - e.clientX) * scale, (e.clientY - last.clientY) * scale);
});
for (const id of ['look', 'move']) {
  pointer(id, event => {
    const r = $(id).getBoundingClientRect();
    const x = event.clientX - r.left - r.width / 2, y = event.clientY - r.top - r.height / 2;
    const radius = r.width * .31, d = Math.hypot(x, y);
    const velocity = clamp((d / radius - .09) / .91, 0, 1) ** 1.45 / (d || 1);
    sticks[id] = [x * velocity, y * velocity];
  }, () => {
    sticks[id] = [0, 0];
  });
}
window.addEventListener('blur', clearInput);
document.addEventListener('visibilitychange', clearInput);
window.addEventListener('resize', () => { clearInput(); dirty = true; });
window.addEventListener('keydown', e => {
  const movement = ['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE'].includes(e.code);
  if (e.code === 'ControlLeft' || e.code === 'ControlRight') keys.add(e.code);
  if ($('controls').hidden || $('map').open || (e.ctrlKey && !movement) || e.altKey || e.metaKey || (e.target.type === 'range' && e.key.startsWith('Arrow'))) return;
  if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code) ||
      movement) {
    cancelTap();
    keys.add(e.code);
    e.preventDefault();
  }
  if (e.repeat) return;
  if (e.code === 'KeyR') $('recenter').click();
  if (e.code === 'KeyM') $('open-map').click();
  if (e.code === 'BracketLeft') $('previous').click();
  if (e.code === 'BracketRight') $('forward').click();
});
window.addEventListener('keyup', e => keys.delete(e.code));

function input(id, left, right, up, down) {
  const x = sticks[id][0] + keys.has(right) - keys.has(left);
  const y = sticks[id][1] + keys.has(down) - keys.has(up);
  const norm = Math.max(1, Math.hypot(x, y));
  const knob = $(id).querySelector('i');
  // Knob diameter is 39% of its pad. Limit diagonal travel to the circle.
  const translation = x || y ? 'translate(' + x * 78 / norm + '%,' + y * 78 / norm + '%)' : '';
  if (knob.dataset.position !== translation) {
    knob.dataset.position = translation;
    knob.style.transform = translation;
  }
  return [x / norm, -y / norm];
}

function update(dt) {
  const [right, forward] = input('move','KeyA','KeyD','KeyW','KeyS');
  const [horizontal, vertical] = input('look','ArrowLeft','ArrowRight','ArrowUp','ArrowDown');
  const lift = keys.has('KeyE') - keys.has('KeyQ');
  if (right || forward || lift) takeOver();
  if (journey && !paused) {
    elapsed += dt;
    pose = journey.at(elapsed);
    pose.yaw += offsetYaw;
    pose.pitch = clamp(pose.pitch + offsetPitch, -1.32, 1.32);
    if (elapsed >= journey.duration) arrive();
    dirty = true;
  } else if (queue && !paused && (dwell += dt) >= 1.6) go(queue.shift());
  if (horizontal || vertical) look(horizontal * dt * 1.8, vertical * dt * 1.35);
  if (journey || queue) return;
  const slow = keys.has('ControlLeft') || keys.has('ControlRight');
  velocity = glide(velocity, right, forward, lift, dt, slow);
  if (velocity[2]) setHeight(pose.position[1] + velocity[2] * dt, true);
  if (velocity[0] || velocity[1]) {
    const travel = dt * manualSpeed;
    pose.position = move(pose.position, pose.yaw, velocity[0] * travel, velocity[1] * travel);
    dirty = true;
  }
}

const fieldOfView = () => clamp(68 + (1.3 - innerWidth / innerHeight) * 23, 59, 86);
const intro = opening(initial.id, fieldOfView, reducedMotion.matches, handheld);

function draw({ camera, app }) {
  if (!dirty) return;
  const fov = fieldOfView();
  camera.setPosition(...pose.position);
  camera.setEulerAngles(pose.pitch * degrees, -pose.yaw * degrees, 0);
  camera.camera.horizontalFov = false;
  camera.camera.fov = fov;
  label();
  $('height').value = pose.position[1];
  camera.camera.nearClip = .015;
  camera.camera.farClip = 80;
  app.renderNextFrame = true;
  floorPlan(pose);
  targets?.follow();
  dirty = false;
}

function fail(text) {
  intro.stop();
  $('controls').hidden = true;
  $('loader').hidden = false;
  root.dataset.ready = 'error';
  $('status').hidden = false;
  $('status').textContent = text;
  $('retry').hidden = false;
  clearInput();
}

function asset(file) {
  return (['full.sog', 'surfaces.json'].includes(file) ? '../../assets/' : './assets/') + file;
}

async function get(file) {
  const response = await fetch(asset(file) + '?v=7.3');
  if (!response.ok || response.headers.get('content-type')?.includes('text/html')) throw Error('Missing ' + file);
  return response;
}

async function start() {
  if (location.protocol === 'file:') throw Error('Use the local server to open the web tour.');
  if (!window.WebGL2RenderingContext || !window.DecompressionStream) {
    return fail('Please use a browser with WebGL 2 and gzip decompression support.');
  }
  const started = performance.now();
  const resources = Promise.all([
    get('manifest.json').then(r => r.json()), get('surfaces.json').then(r => r.json())
  ]);
  const [{createViewer, addHybrid}, [manifest, surfaces, scan, file]] = await Promise.all([
    import('./assets/viewer.js?v=7.3'),
    resources.then(async ([manifest, surfaces]) => {
      intro.progress(.23);
      quality = root.dataset.quality = override || chooseDetail(mobile, manifest.files, started, performance.now());
      const file = quality + '.sog';
      return [manifest, surfaces, await get(file), file];
    })
  ]);
  intro.progress(.32);
  const settings = manifest.settings;
  settings.cameras = [{initial: {position: initial.position, target: initial.target, fov: 68}}];
  const viewer = await createViewer({
    container: $('scene'), settings, contentUrl: asset(file), contentFilename: file,
    contents: Promise.resolve(scan), renderer: 'webgl', stochastic: 'off', noanim: true, ui: false
  });
  intro.progress(.36);
  let lost = false;
  const {app, events, state} = viewer;
  app.graphicsDevice.canvas.addEventListener('webglcontextlost', () => {
    lost = true;
    fail('The graphics session was interrupted. Reload the tour to continue.');
  });
  let picker;
  events.once('picker:ready', value => { picker = value; });
  const downloaded = percent => intro.progress(.36 + .49 * percent / 100);
  events.on('progress:changed', downloaded);
  downloaded(state.progress);
  const first = state.loaded ? Promise.resolve() : new Promise(resolve => events.once('loaded:changed', resolve));
  await Promise.all([
    viewer.sceneLoad.then(() => intro.progress(.93)),
    addHybrid(app, viewer.camera, surfaces), first
  ]);
  events.off('progress:changed', downloaded);
  if (lost || root.dataset.ready === 'error') return;
  draw(viewer);
  // Only start the color dissolve once this exact camera has rendered.
  await new Promise(resolve => app.once('postrender', resolve));
  clearTimeout(timeout);
  await intro.finish();
  if (lost || root.dataset.ready === 'error') return;
  // Measure active time ourselves. The embedded viewer clamps its time step
  // on slow devices. Pause timing while the map is open or the tab is hidden.
  let lastFrame;
  const resetClock = () => { lastFrame = undefined; };
  document.addEventListener('visibilitychange', resetClock);
  $('map').addEventListener('close', resetClock);
  app.on('update', () => {
    if (lost || document.hidden || $('map').open) return;
    const now = performance.now();
    const dt = lastFrame === undefined ? 0 : Math.min((now - lastFrame) / 1000, .25);
    lastFrame = now;
    update(dt);
    draw(viewer);
  });
  targets = targeting(viewer, surfaces, picker);
  $('loader').hidden = true;
  $('controls').hidden = false;
  root.dataset.ready = 'true';
  if (quality !== 'lite') recordLoad(file);
}

const timeout = setTimeout(() => fail('The room is taking longer than expected. Check your connection or try the lighter scan.'), 90000);
start().catch(error => {
  console.error(error);
  fail('The apartment could not load. Check that the scene is available and try again.');
}).finally(() => clearTimeout(timeout));
