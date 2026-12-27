// World coordinates are PlayCanvas [x, y, z]. The plan looks down with +z up.
export const rooms = [
  { id: 'living', name: 'Living room', position: [1.02, -.09, 1.11], target: [2.28, -.76, 1.99] },
  { id: 'dining', name: 'Dining room', position: [2.89, -.045, -.69], target: [3.75, -.47, -1.84] },
  { id: 'kitchen', name: 'Kitchen', position: [2.18, -.12, -1.65], target: [.78, -.65, -1.69] },
  { id: 'bath', name: 'Bathroom', position: [-2.8, .001, -.934], target: [-4.1, -.55, -1.775] },
  { id: 'bedroom', name: 'Bedroom', position: [-1.65, .15, 2.17], target: [-3.27, -.18, 2.21] },
];

// The last two zones show the camera's actual location during a walk.
// They are never offered as tour stops, map pins or deep links.
export const zones = [...rooms, { id: 'hall', name: 'Hallway' }, { id: 'laundry', name: 'Laundry' }];

export const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
export const mix = (a, b, t) => a + (b - a) * t;
const lerp = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const ease = t => t * t * (3 - 2 * t);
export const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export function aim([x, y, z], [u, v, w]) {
  return { yaw: Math.atan2(u - x, z - w), pitch: Math.atan2(v - y, Math.hypot(u - x, w - z)) };
}

export function zoneAt([x, , z]) {
  if (x >= -.48) return z >= -.22 ? 0 : x > 2.28 ? 1 : 2;
  if (z >= .49) return 4;
  if (x < -2.58) return 3;
  return z < -1.35 ? 6 : 5;
}

// Return to a nearby selectable room for Reset in a passage.
export function roomAt(position) {
  const zone = zoneAt(position);
  if (zone < rooms.length) return zone;
  return rooms.reduce((best, room, i) =>
    dist(position, room.position) < dist(position, rooms[best].position) ? i : best, 0);
}

// Overlapping clearances at eye level, in [minX, maxX, minZ, maxZ].
// Share the same doorways for stick motion, rerouting and guided walks.
export const clearances = [
  [-.27, 4.05, .27, 1.12], [-.28, 1.48, .15, 2.93], [1.26, 2.79, .28, 1.23],
  [2.77, 3.69, -.72, .63], [2.54, 4.04, -.85, -.49], [2.52, 2.91, -2.46, -.52],
  // Free access above the sectional, stopping inside the wall and window.
  [.43, 4.24, .51, 3.49],
  // Desk ends at z=-2.35. Wrap around the far edge to the glass cabinet.
  [2.52, 2.91, -2.71, -2.26], [2.68, 3.93, -2.72, -2.42],
  [3.85, 4.07, -2.49, -.72],
  // The fridge projects less than the stove. Step into its recess.
  [1.06, 2.07, -1.67, -1.04], [.84, 1.19, -1.68, -1.24],
  [2.11, 2.89, -2.02, -1.43], [-.35, 2.18, -2.04, -1.45],
  [-1.2, -.07, -2.03, -1.65], [-1.58, -.73, -2.43, -1.59],
  // Turn in front of the washer and stay clear of the closet handle.
  [-1.32, -.89, -1.89, -.56], [-2.28, -.78, -1.11, -.58], [-1.31, -.78, -.58, .14],
  [-1.27, .55, .04, .36], [-1.27, -.81, -.56, 1.43],
  [-3.6, -1.91, -1.145, -.738], [-3.91, -2.91, -1.93, -.70],
  // Foot of the bed, then the door-side and window-side aisles.
  [-2.04, -1.23, 1, 3.43], [-1.32, -1, 1, 1.81], [-3.87, -1.38, .89, 1.21],
  [-3.85, -1.65, 3.13, 3.44],
];

export const walkable = ([x, , z]) => clearances.some(([l, r, b, t]) =>
  x >= l && x <= r && z >= b && z <= t);

// Velocity response from v5 standalone Fly. Keep analog stick magnitude
// and stay level unless the user explicitly changes height.
export function glide(velocity, right, forward, lift, dt, slow = false) {
  const scale = (slow ? 1 : 4) / Math.max(1, Math.hypot(right, forward, lift));
  const target = [right * scale * .8, forward * scale * .8, lift * scale];
  const speed = Math.hypot(...target);
  // Slightly shorter coast on release, retaining the v5 acceleration.
  const damping = speed === 0 ? .9905 : speed > Math.hypot(...velocity) ? .992 : .993;
  const amount = 1 - damping ** (1000 * dt);
  const next = velocity.map((v, i) => mix(v, target[i], amount));
  return !speed && Math.hypot(...next) < .01 ? [0, 0, 0] : next;
}

export function move(position, yaw, right, forward) {
  const p = [...position];
  const dx = right * Math.cos(yaw) + forward * Math.sin(yaw);
  const dz = right * Math.sin(yaw) - forward * Math.cos(yaw);
  const steps = Math.ceil(Math.hypot(dx, dz) / .025);
  for (let i = 0; i < steps; i++) {
    // Resolve separately so the camera can slide along a wall.
    if (walkable([p[0] + dx / steps, p[1], p[2]])) p[0] += dx / steps;
    if (walkable([p[0], p[1], p[2] + dz / steps])) p[2] += dz / steps;
  }
  return p;
}

// Each node is inside a convex clearance. One node in every overlap makes
// every legal free-walk position routable, including mid-walk interruptions.
const portals = clearances.flatMap(([l, r, b, t], i) =>
  clearances.slice(i + 1).flatMap(([L, R, B, T]) => {
    const left = Math.max(l, L), right = Math.min(r, R);
    const bottom = Math.max(b, B), top = Math.min(t, T);
    if (left > right || bottom > top) return [];
    return [[(left + right) / 2, 0, (bottom + top) / 2]];
  })
);

function visible(a, b) {
  // Intersect the segment with each box, then check the intervals cover [0,1].
  const spans = [];
  for (const [l, r, bottom, top] of clearances) {
    let start = 0, end = 1;
    for (const [i, lo, hi] of [[0, l, r], [2, bottom, top]]) {
      const d = b[i] - a[i];
      if (!d) {
        if (a[i] < lo || a[i] > hi) end = -1;
      } else {
        start = Math.max(start, ((d > 0 ? lo : hi) - a[i]) / d);
        end = Math.min(end, ((d > 0 ? hi : lo) - a[i]) / d);
      }
    }
    if (start <= end) spans.push([start, end]);
  }
  let reach = 0;
  for (const [lo, hi] of spans.sort((a, b) => a[0] - b[0])) {
    if (lo > reach + 1e-9) break;
    reach = Math.max(reach, hi);
  }
  return reach >= 1;
}

// A shortest path inside a union of rectangles can only need to turn at
// an inward corner. Keep the curated portal paths for the original tour.
function inwardCorners() {
  const xs = new Set(clearances.flatMap(([l,r]) => [l,r]));
  const zs = new Set(clearances.flatMap(([,,b,t]) => [b,t]));
  const corners = [];
  for (const x of xs) for (const z of zs) {
    let occupied = 0;
    for (const dx of [-.0001,.0001]) for (const dz of [-.0001,.0001]) {
      if (walkable([x+dx,0,z+dz])) occupied++;
    }
    if (occupied === 3) corners.push([x,0,z]);
  }
  return corners;
}
let corners;

function route(from, to, nodesBetween = portals) {
  if (visible(from,to)) return [from,to];
  const nodes = [from, to, ...nodesBetween];
  const costs = nodes.map(() => Infinity), prev = [], visited = new Set();
  costs[0] = 0;
  while (!visited.has(1)) {
    let u = -1;
    for (let i = 0; i < nodes.length; i++) {
      if (!visited.has(i) && (u === -1 || costs[i] < costs[u])) u = i;
    }
    if (!Number.isFinite(costs[u])) throw Error('Disconnected walkable areas');
    visited.add(u);
    nodes.forEach((v, i) => {
      const cost = costs[u] + dist(nodes[u], v);
      if (!visited.has(i) && cost < costs[i] && visible(nodes[u], v)) {
        costs[i] = cost;
        prev[i] = u;
      }
    });
  }
  const path = [to];
  for (let i = prev[1]; i !== undefined; i = prev[i]) path.unshift(nodes[i]);
  return path;
}

export function walk(from, destination, yaw, pitch, steady = false, home = null) {
  const { position: to, target } = home ?? rooms[destination];
  const path = home?.focus ? route(from, to, corners ??= inwardCorners()) : route(from, to);
  const track = [from];
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1], c = path[i], b = path[i + 1];
    const enter = lerp(c, a, Math.min(.45, .28 / dist(a, c)));
    const leave = lerp(c, b, Math.min(.45, .28 / dist(b, c)));
    if (visible(enter, leave)) {
      track.push(enter);
      for (let k = 1; k <= 8; k++) {
        const t = k / 8;
        track.push(lerp(lerp(enter, c, t), lerp(c, leave, t), t));
      }
    } else track.push(c);
  }
  track.push(to);
  const lengths = [0];
  for (let i = 1; i < track.length; i++) lengths.push(lengths[i - 1] + dist(track[i - 1], track[i]));
  const length = lengths[lengths.length - 1];
  const goal = home ? { yaw: home.yaw, pitch: home.pitch } : aim(to, target);
  function sample(s) {
    const i = lengths.findIndex(n => n >= s);
    if (i <= 0) return i === 0 ? from : to;
    return lerp(track[i - 1], track[i], (s - lengths[i - 1]) / (lengths[i] - lengths[i - 1]));
  }

  // Limit both walking speed and turning speed. Slow down for a change
  // in direction instead of squeezing an about-face into a single step.
  const keys = [[0, 0, yaw]];
  function key(s, bearing) {
    const [time, prev, heading] = keys[keys.length - 1];
    const angle = turn(heading, bearing);
    const dt = Math.max((s - prev) / 1.15, Math.abs(angle) / 1.7, .16);
    keys.push([time + dt, s, heading + angle]);
  }
  const direct = home?.focus && path.length === 2;
  if (!direct && length > 2.15) {
    for (let s = .48; s < length - .5; s += .46) {
      key(s, aim(sample(s - .46), sample(s + .65)).yaw);
    }
  }
  key(length, goal.yaw);
  const travel = keys[keys.length - 1][0];
  const ramp = .32;
  const duration = travel + 2 * ramp;
  // Convolve the piecewise-linear track with a triangular time window.
  // This smooths velocity at corners without leaving the routable arc.
  function interpolate(time) {
    const i = keys.findIndex(([t]) => t > time);
    if (i === -1) return keys[keys.length - 1];
    if (!i) return keys[0];
    const prev = keys[i - 1], next = keys[i];
    return lerp(prev, next, (time - prev[0]) / (next[0] - prev[0]));
  }
  return {
    duration,
    at(seconds) {
      if (seconds >= duration) return { position: [...to], ...goal };
      let s = 0, angle = 0;
      for (let k = -4; k <= 4; k++) {
        const [, distance, heading] = interpolate(seconds - ramp + k * ramp / 4);
        const weight = (5 - Math.abs(k)) / 25;
        s += distance * weight;
        angle += heading * weight;
      }
      const t = clamp(seconds / duration, 0, 1);
      const position = sample(s).slice();
      position[1] = mix(from[1], to[1], ease(t));
      if (!steady) position[1] += .009 * Math.sin(s * 10) * Math.sin(Math.PI * t);
      if (direct) {
        // Settle the selected point into the center while approaching it.
        const facing = aim(position,home.focus);
        const blend = ease(Math.min(1, seconds / Math.min(.85, duration)));
        return {position, yaw: yaw+turn(yaw,facing.yaw)*blend, pitch: mix(pitch,facing.pitch,blend)};
      }
      return { position, yaw: angle, pitch: mix(pitch, goal.pitch, ease(t)) };
    }
  };
}

// Stay on the near side of the selected surface. A close tap turns in
// place. Otherwise leave room to see the object, even at floor level.
export function approach(from, target, clear = () => true) {
  const range = dist(from,target);
  const space = clamp(.76 + .08*range + .12*Math.abs(from[1]-target[1]), .88, 1.2);
  let position = from;
  if (range > space) {
    const ideal = lerp(target,from,space/range);
    ideal[1] = from[1];
    const candidates = [];
    for (const [l,r,b,t] of clearances) {
      const p = [clamp(ideal[0],l,r), from[1], clamp(ideal[2],b,t)];
      const gap = dist(p,target);
      if (gap < .42 || gap >= range) continue;
      const dot = (p[0]-target[0])*(from[0]-target[0]) + (p[2]-target[2])*(from[2]-target[2]);
      if (dot <= 0) continue;
      candidates.push({p, score: dist(ideal,p) + .5*Math.abs(space-gap)});
    }
    candidates.sort((a,b) => a.score-b.score);
    position = candidates.find(({p}) => clear(p,target))?.p ?? from;
  }
  return {position, focus:target, ...aim(position,target)};
}

// Left follows the tour, right retraces it. In passages, offer local exits.
export function neighbors(zone) {
  if (zones[zone].id === 'hall') return [3, 4];
  if (zones[zone].id === 'laundry') return [3, 2];
  return [(zone + 1) % rooms.length, (zone + rooms.length - 1) % rooms.length];
}

// A passage starts between kitchen and bathroom. Include all five rooms in
// that case. Else the last leg replaces the current room stop with our origin.
export function lap(pose) {
  const zone = zoneAt(pose.position);
  const count = rooms.length - Number(zone < rooms.length);
  const first = neighbors(zone)[0];
  const stops = Array.from({length: count}, (_, i) => ({index: (first + i) % rooms.length}));
  return [...stops, {home: {...pose, position: [...pose.position]}}];
}
