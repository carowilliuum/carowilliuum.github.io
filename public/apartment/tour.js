import { rooms, zones, zoneAt, roomAt, walk, aim, move, clamp } from './navigation.mjs';
import { makePlan } from './plan.js';

const $ = id => document.getElementById(id);
const root = document.documentElement;
const params = new URLSearchParams(location.search);
const mobile = navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;
const lite = params.get('quality') === 'lite' || (params.get('quality') !== 'full' && mobile);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const degrees = 180 / Math.PI;
const maxWalkSpeed = .96 * 1.3;
const heightSpeed = .6;
const quality = root.dataset.quality = lite ? 'lite' : 'full';
// Use the same walks on phones and laptops. Reduce Motion removes head bob.
// The viewer's own switch allows instant room changes on either platform.
const motion = $('motion');
try { motion.checked = localStorage.getItem('tour.walking') !== 'off'; } catch {}
motion.onchange = () => {
  try { localStorage.setItem('tour.walking', motion.checked ? 'on' : 'off'); } catch {}
  if (!motion.checked && journey) {
    pose = journey.at(journey.duration);
    journey = null;
    dirty = true;
  }
};
let stop = Math.max(0, rooms.findIndex(room => room.id === params.get('room')));
const initial = rooms[stop];
let pose = { position: [...initial.position], ...aim(initial.position, initial.target) };
let guided = true, auto = false, paused = false, journey, elapsed = 0, dwell = 0, dirty = true;
let offsetYaw = 0, offsetPitch = 0, zoom = 1;
const keys = new Set();
const sticks = { move: [0, 0], look: [0, 0] };
const floorPlan = makePlan(i => {
  $('map').close();
  setGuided(true);
  go(i);
});

function label() {
  const room = guided ? rooms[stop] : zones[zoneAt(pose.position)];
  $('room').querySelector('span').textContent = room.name;
  $('room').querySelector('img').src = './type/' + room.id + '.svg';
  for (const [id, delta] of [['previous', -1], ['forward', 1]]) {
    const neighbor = rooms[(stop + delta + rooms.length) % rooms.length];
    $(id).querySelector('small').textContent = neighbor.name;
    $(id).setAttribute('aria-label', 'Walk to ' + neighbor.name);
  }
  for (const detail of ['lite', 'full']) {
    $(detail).href = '?quality=' + detail + '&room=' + rooms[stop].id;
    $(detail).setAttribute('aria-current', String(detail === quality));
  }
}

function play(enabled, pause = false) {
  auto = enabled;
  paused = pause;
  $('auto').querySelector('use').setAttribute('href', enabled ? '#pause' : '#play');
  $('auto').querySelector('span').textContent = enabled ? 'Pause tour' : pause ? 'Resume' : 'Play tour';
}

function setZoom(value) {
  zoom = clamp(value, 1, 2.5);
  $('zoom').value = zoom;
  $('zoom').setAttribute('aria-valuetext', Number(zoom.toFixed(2)) + '×');
  dirty = true;
}

function go(index, playing = false) {
  if (!playing) play(false);
  stop = (index + rooms.length) % rooms.length;
  journey = walk(pose.position, stop, pose.yaw, pose.pitch, reducedMotion.matches);
  elapsed = offsetYaw = offsetPitch = dwell = 0;
  if (!motion.checked) {
    pose = journey.at(journey.duration);
    journey = null;
  }
  label();
  dirty = true;
}

function setGuided(value) {
  guided = value;
  journey = null;
  play(false);
  root.dataset.mode = value ? 'guided' : 'free';
  $('guide').setAttribute('aria-pressed', String(value));
  $('free').setAttribute('aria-pressed', String(!value));
  stop = roomAt(pose.position);
  $('height').value = pose.position[1];
  clearInput();
  setZoom(1);
  label();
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

$('guide').onclick = () => {
  if (!guided) { setGuided(true); go(stop); }
};
$('free').onclick = () => { if (guided) setGuided(false); };
$('previous').onclick = () => go(stop - 1);
$('forward').onclick = () => go(stop + 1);
$('recenter').onclick = () => { setZoom(1); go(stop); };
$('auto').onclick = () => {
  if (auto) return play(false, true);
  const resume = paused;
  play(true);
  if (!resume && !journey) go(stop + 1, true);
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
function setHeight(value) {
  if (guided) return;
  const slider = $('height');
  // Keep sub-step key movement so the slider's rounding doesn't affect speed.
  const y = clamp(value, Number(slider.min), Number(slider.max));
  if (y === pose.position[1]) return;
  slider.value = y;
  pose.position = [pose.position[0], y, pose.position[2]];
  dirty = true;
}
$('height').oninput = event => setHeight(event.target.valueAsNumber);
$('lower-eye').onclick = () => setHeight(pose.position[1] - .1);
$('raise-eye').onclick = () => setHeight(pose.position[1] + .1);
$('zoom').oninput = e => setZoom(Number(e.target.value));
$('less').onclick = () => setZoom(zoom - .25);
$('more').onclick = () => setZoom(zoom + .25);
$('drag').addEventListener('wheel', e => {
  if (!guided) return;
  e.preventDefault();
  setZoom(zoom - e.deltaY * .002);
}, { passive: false });

// A separate pointer owner for each surface allows two thumbs simultaneously.
const releases = [];
function pointer(id, update, release = () => {}) {
  const el = $(id);
  let owner = null, prev;
  const reset = () => {
    if (owner === null) return;
    const pointerId = owner;
    owner = null;
    if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
    el.classList.remove('active');
    release();
  };
  releases.push(reset);
  el.onpointerdown = event => {
    if (owner !== null || event.button !== 0) return;
    event.preventDefault();
    owner = event.pointerId;
    el.setPointerCapture(owner);
    el.classList.add('active');
    prev = event;
    update(event, prev);
  };
  el.onpointermove = event => {
    if (event.pointerId !== owner) return;
    update(event, prev);
    prev = event;
  };
  el.onpointerup = el.onpointercancel = el.onlostpointercapture = event => {
    if (event.pointerId === owner) reset();
  };
}
function clearInput() {
  keys.clear();
  releases.forEach(release => release());
}
pointer('drag', (e, last) => {
  const scale = 2.2 / (Math.min(innerHeight, innerWidth) * zoom);
  look((last.clientX - e.clientX) * scale, (e.clientY - last.clientY) * scale);
});
for (const id of ['look', 'move']) {
  const knob = $(id).querySelector('i');
  pointer(id, event => {
    const r = $(id).getBoundingClientRect();
    const x = event.clientX - r.left - r.width / 2, y = event.clientY - r.top - r.height / 2;
    const radius = r.width * .31, d = Math.hypot(x, y);
    const k = Math.min(1, radius / (d || 1));
    knob.style.transform = `translate(${x * k}px,${y * k}px)`;
    const velocity = clamp((d / radius - .09) / .91, 0, 1) ** 1.45 / (d || 1);
    sticks[id] = [x * velocity, y * velocity];
  }, () => {
    knob.style.transform = '';
    sticks[id] = [0, 0];
  });
}
window.addEventListener('blur', clearInput);
document.addEventListener('visibilitychange', clearInput);
window.addEventListener('resize', () => { clearInput(); dirty = true; });
window.addEventListener('keydown', e => {
  if ($('controls').hidden || $('map').open || e.ctrlKey || e.altKey || e.metaKey || (e.target.type === 'range' && e.key.startsWith('Arrow'))) return;
  if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code) ||
      (!guided && ['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE'].includes(e.code))) {
    keys.add(e.code);
    e.preventDefault();
  }
  if (e.repeat) return;
  if (e.code === 'KeyR') {
    if (guided) $('recenter').click();
    else setHeight(rooms[stop].position[1]);
  }
  if (e.code === 'KeyM') $('open-map').click();
  if (guided && e.code === 'BracketLeft') go(stop - 1);
  if (guided && e.code === 'BracketRight') go(stop + 1);
});
window.addEventListener('keyup', e => keys.delete(e.code));

function update(dt) {
  if (journey && !paused) {
    elapsed += dt;
    pose = journey.at(elapsed);
    pose.yaw += offsetYaw;
    pose.pitch = clamp(pose.pitch + offsetPitch, -1.32, 1.32);
    if (elapsed >= journey.duration) journey = null;
    dirty = true;
  } else if (auto && (dwell += dt) >= 5) go(stop + 1, true);
  const horizontal = sticks.look[0] + keys.has('ArrowRight') - keys.has('ArrowLeft');
  const vertical = -sticks.look[1] + keys.has('ArrowUp') - keys.has('ArrowDown');
  if (horizontal || vertical) look(horizontal * dt * 1.8 / zoom, vertical * dt * 1.35 / zoom);
  if (guided) return;
  const lift = keys.has('KeyE') - keys.has('KeyQ');
  if (lift) setHeight(pose.position[1] + lift * dt * heightSpeed);
  const right = sticks.move[0] + keys.has('KeyD') - keys.has('KeyA');
  const forward = -sticks.move[1] + keys.has('KeyW') - keys.has('KeyS');
  if (right || forward) {
    journey = null;
    const scale = dt * maxWalkSpeed / Math.max(1, Math.hypot(right, forward));
    const before = zoneAt(pose.position);
    pose.position = move(pose.position, pose.yaw, right * scale, forward * scale);
    const here = roomAt(pose.position);
    if (here !== stop || before !== zoneAt(pose.position)) { stop = here; label(); }
    dirty = true;
  }
}

function draw({ camera, app }) {
  if (!dirty) return;
  const fov = clamp(68 + (1.3 - innerWidth / innerHeight) * 23, 59, 86);
  camera.setPosition(...pose.position);
  camera.setEulerAngles(pose.pitch * degrees, -pose.yaw * degrees, 0);
  camera.camera.horizontalFov = false;
  camera.camera.fov = 2 * degrees * Math.atan(Math.tan(fov / (2 * degrees)) / zoom);
  camera.camera.nearClip = .015;
  camera.camera.farClip = 80;
  app.renderNextFrame = true;
  floorPlan(pose);
  dirty = false;
}

function fail(text) {
  $('controls').hidden = true;
  $('loader').hidden = false;
  root.dataset.ready = 'error';
  $('status').hidden = false;
  $('status').textContent = text;
  $('retry').hidden = false;
  clearInput();
}

async function get(file) {
  const response = await fetch('./assets/' + file);
  if (!response.ok || response.headers.get('content-type')?.includes('text/html')) throw Error('Missing ' + file);
  return response;
}

async function start() {
  if (location.protocol === 'file:') throw Error('Use the local server to open the web tour.');
  if (!window.WebGL2RenderingContext || !window.DecompressionStream) {
    return fail('Please use a browser with WebGL 2 and gzip decompression support.');
  }
  const manifest = await (await get('manifest.json')).json();
  const file = quality + '.sog';
  const [{createViewer, addHybrid}, surfaces, scan] = await Promise.all([
    import('./assets/viewer.js'), get('surfaces.json').then(r => r.json()), get(file)
  ]);
  const settings = manifest.settings;
  settings.cameras = [{initial: {position: initial.position, target: initial.target, fov: 68}}];
  const viewer = await createViewer({
    container: $('scene'), settings, contentUrl: './assets/' + file, contentFilename: file,
    contents: Promise.resolve(scan), renderer: 'webgl', stochastic: 'off', noanim: true, ui: false
  });
  let lost = false;
  const {app, events, state} = viewer;
  app.graphicsDevice.canvas.addEventListener('webglcontextlost', () => {
    lost = true;
    fail('The graphics session was interrupted. Reload the tour to continue.');
  });
  const first = state.loaded ? Promise.resolve() : new Promise(resolve => events.once('loaded:changed', resolve));
  await Promise.all([viewer.sceneLoad, addHybrid(app, viewer.camera, surfaces), first]);
  if (lost) return;
  label();
  draw(viewer);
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
  $('loader').hidden = true;
  $('controls').hidden = false;
  root.dataset.ready = 'true';
}

const timeout = setTimeout(() => fail('The room is taking longer than expected. Check your connection or try the lighter scan.'), 90000);
start().catch(error => {
  console.error(error);
  fail('The apartment could not load. Check that the scene is available and try again.');
}).finally(() => clearTimeout(timeout));
