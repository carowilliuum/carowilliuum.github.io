// The first 192 bytes are the entry camera's 64 RGB swatches.
// Color is sampled from the scan. Orbit Sand starts with luminance and recovers the captured hues during infill.
export function decode(buffer, stride = 1) {
  const bytes = new Uint8Array(buffer, 0, 192);
  const palette = Array.from({length:64}, (_, i) => {
    const channels = bytes.subarray(3*i, 3*i+3);
    const [r,g,b] = channels;
    const luma = .213*r + .715*g + .072*b;
    // Use a mild warm white point on neutral fabrics. Lift the midtones
    // in wood and upholstery without assigning new hues to colored objects.
    const chroma = Math.max(r,g,b) - Math.min(r,g,b);
    const neutral = Math.max(0,1-chroma/36);
    const white = [1.045,1,.91];
    const base = 8 + 174*(luma/255)**.86;
    const color = Array.from(channels, (c,k) => {
      const gain = 1 + neutral*(white[k]-1);
      const value = base*gain + (1.18-.32*Math.min(1,chroma/120))*(c-luma);
      return Math.round(Math.max(3,Math.min(226,value)));
    });
    const glow = color.map(c => Math.min(245,Math.round(c*1.22)));
    const tone = luma/17;
    const sand = [245, 216, 169];
    const wash = strength => 'rgb(' + sand.map(c => Math.round(c*strength)).join(',') + ')';
    const ramp = Array.from({length:16}, (_,j) => {
      const sample = sand.map((c,k) => {
        const initial = c * (.09 + .68*luma/255);
        return Math.round(initial + (color[k]-initial)*j/15);
      });
      return 'rgb(' + sample.join(',') + ')';
    });
    return {
      natural: {tone, ramp:Array(16).fill(ramp[15]), ink:'rgba(' + color.join(',') + ',.83)', glow:'rgb(' + glow.join(',') + ')'},
      sand: {tone, ramp, ink:wash(.09 + .68*luma/255), glow:wash(.47 + .53*luma/255)}
    };
  });
  const data = new Uint32Array(buffer, bytes.length);
  return {palette, records:stride === 1 ? data : data.filter((_,i) => i % stride === 0)};
}

// Each record is an observed center projected through the room's camera.
// Accumulate settled dots once. Only the moving frontier needs redrawing.
export function field(host, {records,palette: colors}, fov, style, gentle = false) {
  const palette = colors.map(entry => style === 'sand' ? entry.sand : entry.natural);
  const layer = () => {
    const canvas = document.createElement('canvas');
    host.append(canvas);
    return canvas.getContext('2d');
  };
  const ink = layer(), light = style === 'radial' ? null : layer();
  const width = host.clientWidth, height = host.clientHeight;
  const scale = Math.min(devicePixelRatio, 2, Math.sqrt(1900000 / (width * height)));
  for (const ctx of [ink,light].filter(Boolean)) {
    ctx.canvas.width = Math.round(width * scale);
    ctx.canvas.height = Math.round(height * scale);
    ctx.scale(scale, scale);
  }
  // The black base travels with the ink, so individual points can
  // reveal the camera beneath without leaking geometry during the orbit.
  ink.fillStyle = '#000';
  ink.fillRect(0,0,width,height);
  const focal = height / (2 * Math.tan(fov() * Math.PI / 360));
  const size = Math.max(.85, focal / 450);
  const radius = Math.hypot(width, height) / 2;
  const bins = Array.from({length: 640}, () => []);
  const orbit = style === 'orbit' || style === 'sand';
  const flights = orbit ? bins.map(() => []) : null;
  const trail = 205;
  // The engraving follows strips of the captured luminance and depth.
  const dx = Math.max(4, width / 240), dy = Math.max(8, height / 72);
  const rows = Array.from({length: Math.ceil(height / dy)}, () => new Map());
  for (const code of records) {
    const u = ((code & 4095) - 2048) * focal / 1024;
    const v = (((code >>> 12) & 2047) - 1024) * focal / 1024;
    const x = u + width / 2, y = v + height / 2;
    if (x < 0 || x >= width || y < 0 || y >= height) continue;
    const index = (code >>> 23) & 63, depth = code >>> 29;
    const tone = palette[index].tone;
    const jitter = (Math.imul(code ^ (code >>> 11), 2654435761) >>> 0) / 4294967296;
    const d = Math.hypot(u,v) / radius;
    let time = .87 * d + .13 * jitter;
    if (style === 'etch') {
      time = .89 * (1 - y / height) + .11 * jitter;
      const row = rows[Math.ceil((height - y) / dy) - 1];
      const column = Math.floor(x / dx);
      if (!row.has(column)) row.set(column, {height:.32 * tone + .5 * depth, index});
    } else if (orbit) {
      time = .08 + .58 * (1-d) + .22 * jitter + .12 * depth / 7;
    }
    const bin = Math.min(bins.length - 1, Math.floor(time * bins.length));
    const group = bins[bin];
    // Use the same three broad streams in portrait and landscape. Pick
    // the turn once per particle so it never flips across the ±π seam.
    if (orbit && group.length % 12 === 0) {
      const seed = Math.imul(code ^ (code >>> 16), 0x45d9f3b) >>> 0;
      const scatter = (seed & 65535) / 65536 - .5;
      const phase = (seed >>> 16) / 65536;
      const arm = Math.floor(3*jitter) * (2*Math.PI/3);
      const theta = arm + 7*d + 4*time + .19*(tone/15-.5) + .38*scatter;
      const delta = theta - Math.atan2(v,u) - .5;
      const turn = Math.atan2(Math.sin(delta), Math.cos(delta)) + .5;
      flights[bin].push(u, v, index, turn, phase, size * (.5 + tone/18));
    }
    group.push(x, y, index, jitter);
  }
  // Prepare the denser field in small batches during the orbit to avoid
  // doing a full neighbor search on the first frame of the dissolve.
  const batches = infill(records, palette, focal, width, height, size, ink);
  let last = 0, fill, reveal;
  const paint = (progress, seconds = 0) => {
    const position = progress * bins.length;
    const next = Math.floor(position);
    if (!fill && progress > .04 && progress < 1) fill = batches.next().value;
    if (next === last && (!orbit || progress >= 1)) return;
    for (; last < next; last++) {
      const group = bins[last];
      for (let i = 0; i < group.length; i += 4) {
        ink.fillStyle = palette[group[i+2]].ink;
        const s = size * (.8 + .55 * group[i+3]);
        ink.fillRect(group[i]-s/2, group[i+1]-s/2, s, s);
      }
    }
    if (style === 'radial') return;
    light.clearRect(0,0,width,height);
    if (progress >= 1) return;
    if (style === 'etch') {
      // Contour lines lift off the lower edge, leaving the photographed dots.
      light.lineWidth = .85;
      rows.forEach((row, i) => {
        const t = progress - .89 * i / rows.length;
        if (t < -.24 || t > .11) return;
        const opacity = Math.min((t+.24)/.24, (.11-t)/.11);
        light.globalAlpha = opacity * .82;
        const gradient = light.createLinearGradient(0,0,width,0);
        // Pick a captured hue for each section of the contour.
        for (let k=0; k<width/dx; k+=6) {
          const sample = row.get(k);
          if (sample) gradient.addColorStop(k*dx/width, palette[sample.index].glow);
        }
        light.strokeStyle = gradient;
        light.beginPath();
        let connected = false;
        const baseline = height - i*dy + Math.max(0,-t)**2*height;
        for (let k=0; k < width/dx; k++) {
          if (!row.has(k)) { connected=false; continue; }
          const y = baseline - row.get(k).height * dy / 8;
          if (connected) light.lineTo(k*dx,y);
          else light.moveTo(k*dx,y);
          connected=true;
        }
        light.stroke();
      });
    } else {
      // Interpolate the moving points between bins, even on slow
      // connections. A small continuous drift keeps the stream alive.
      const drift = .12 * Math.sin(seconds * 1.6);
      for (let k = next; k < Math.min(next + trail, bins.length); k++) {
        const t = (k + 1 - position) / trail;
        const group = flights[k];
        light.globalAlpha = gentle ? .8*Math.sin(Math.PI*t) : .87*(1-t);
        for (let i=0; i<group.length; i+=6) {
          const u = group[i], v = group[i+1], phase = group[i+4];
          // With Reduce Motion, light up different parts of the same
          // paths and drift a short distance instead of sweeping across.
          const travel = gentle ? .96*phase + .04*t : t;
          const turn = group[i+3] - 4*travel*trail/bins.length;
          const angle = turn * smooth(travel*1.85) + drift * t * (gentle ? .12 : 1);
          const c = Math.cos(angle), s = Math.sin(angle);
          const r = 1 - .34*travel;
          const x = width/2 + r*(u*c-v*s), y = height/2 + r*(u*s+v*c);
          const side = group[i+5];
          if (x < -side || x >= width || y < -side || y >= height) continue;
          light.fillStyle = palette[group[i+2]].glow;
          light.fillRect(x,y,side,side);
        }
      }
    }
  };
  paint.finish = (density, visibility) => {
    // Resizing during the dissolve creates a new field at full progress.
    while (!fill) fill = batches.next().value;
    fill(density);
    if (visibility > 0) {
      reveal ??= uncover(ink,width,height);
      reveal(visibility);
    }
  };
  return paint;
}

function shuffled(total) {
  // A deterministic shuffle visits every tile exactly once, even on resize.
  const order = new Uint32Array(total);
  let seed = 731;
  for (let i=0; i<total; i++) {
    seed = (Math.imul(1664525,seed) + 1013904223) >>> 0;
    const j = Math.floor(seed / 4294967296 * (i+1));
    order[i] = order[j];
    order[j] = i;
  }
  return order;
}

// Draw short spans only between observed neighbors. The coarse depth and
// luminance gates keep foreground silhouettes from bleeding into the walls.
function* infill(records, palette, focal, width, height, size, ink) {
  // Shuffle the camera-sorted records and overlap two offset grids so
  // neither scan lines nor cell edges get traced into the upholstery.
  const cell = Math.max(8, size * 7);
  const columns = Math.ceil(width/cell)+1;
  const prior = new Uint32Array(2*columns*(Math.ceil(height/cell)+1));
  const spans = Array.from({length:128}, () => []);
  const factor = focal / 1024;
  const order = shuffled(records.length);
  for (let n=0; n<order.length; n++) {
    if (n && n % 6144 === 0) yield;
    const code = records[order[n]];
    const u = code & 4095, v = (code >>> 12) & 2047;
    const x = (u-2048)*factor + width/2, y = (v-1024)*factor + height/2;
    if (x<0 || x>=width || y<0 || y>=height) continue;
    const tile = 2*(Math.floor(y/cell)*columns + Math.floor(x/cell));
    const shifted = 2*(Math.floor(y/cell+.5)*columns + Math.floor(x/cell+.5))+1;
    const hash = Math.imul(code ^ (code>>>14), 0x45d9f3b) >>> 0;
    const first = hash & 1 ? prior[tile] : prior[shifted];
    const second = hash & 1 ? prior[shifted] : prior[tile];
    prior[tile] = prior[shifted] = code;
    const a = (code>>>23)&63;
    for (let k=0; k<2; k++) {
      const other = k ? second : first;
      if (!other || Math.abs((code>>>29)-(other>>>29)) > 1) continue;
      const b = (other>>>23)&63;
      if (Math.abs(palette[a].tone - palette[b].tone) > 4) continue;
      const dx = ((other&4095)-u)*factor, dy = (((other>>>12)&2047)-v)*factor;
      const distance = dx*dx + dy*dy;
      if (distance < .25*size*size || distance > cell*cell) continue;
      spans[hash>>>25].push(x,y,dx,dy,a,b,(hash>>>8&255)/255);
      break;
    }
  }

  // Three interleaved passes grow a denser surface. Sample near each end
  // first, then bridge the remaining gap as the captured colors return.
  const passes = [.22, .78, .5];
  const count = spans.length * passes.length;
  let cursor = 0;
  return value => {
    const end = Math.floor(value * count);
    if (cursor === end) return;
    for (; cursor < end; cursor++) {
      const pass = Math.floor(cursor / spans.length);
      const batch = spans[(cursor + pass*43) % spans.length];
      const diameter = size * (1.02 + pass*.22);
      const mix = Math.min(1, cursor / count * 1.25);
      const shade = Math.round(mix*15);
      ink.globalAlpha = .78;
      for (let i=0; i<batch.length; i+=7) {
        const jitter = batch[i+6];
        const t = passes[pass] + .18*(jitter-.5);
        const s = diameter * (.8+.4*jitter);
        const x = batch[i] + t*batch[i+2], y = batch[i+1] + t*batch[i+3];
        const index = batch[i + (t < .5 ? 4 : 5)];
        ink.fillStyle = palette[index].ramp[shade];
        ink.fillRect(x-s/2, y-s/2, s, s);
      }
    }
    ink.globalAlpha = 1;
  };
}

// Puncture the accumulated field to expose the exact live frame under it.
// A jittered lattice covers the sparse ceiling and window as well as objects.
// Each point is drawn once, without a framebuffer readback or a second scan.
function uncover(ink, width, height) {
  const pitch = Math.max(1.45, Math.sqrt(width*height / 215000));
  const cols = Math.ceil(width / pitch);
  const total = cols * Math.ceil(height / pitch);
  const order = shuffled(total);
  let cursor = 0;
  return value => {
    ink.globalCompositeOperation = 'destination-out';
    ink.fillStyle = '#000';
    const end = Math.floor(value * total);
    for (; cursor < end; cursor++) {
      const i = order[cursor];
      const hash = Math.imul(i ^ (i>>>9), 0x9e3779b1) >>> 0;
      const x = (i%cols + .3 + .4*(hash&255)/256)*pitch;
      const y = (Math.floor(i/cols) + .3 + .4*((hash>>>8)&255)/256)*pitch;
      const s = pitch * (.96 + .26*cursor/total);
      ink.globalAlpha = .72 + .21*cursor/total;
      ink.fillRect(x-s/2,y-s/2,s,s);
    }
    ink.globalAlpha = 1;
    ink.globalCompositeOperation = 'source-over';
  };
}

function smooth(value) {
  const t = Math.min(1,Math.max(0,value));
  return t*t*(3-2*t);
}

export function opening(room, fov, reduced, handheld) {
  let painted = 0, seconds = 0, rate = 1/3;
  const host = document.getElementById('wave');
  const scene = document.getElementById('scene');
  const loader = document.getElementById('loader');
  let elapsed = 0, settling = false;
  const meter = document.getElementById('progress');
  const line = meter.querySelector('i');
  const requested = new URLSearchParams(location.search).get('opening');
  const style = ['radial','etch','orbit'].includes(requested) ? requested : 'sand';
  // Only the iPhone orbit uses the full particle paths with Reduce Motion.
  // Room walks and the other openings retain their motion preferences.
  const fullOrbit = (style === 'sand' || style === 'orbit') &&
    (navigator.platform === 'iPhone' || /iPhone/i.test(navigator.userAgent));
  const gentle = reduced && !fullOrbit;
  const still = gentle && !handheld;
  const request = new AbortController();
  let render, records, frame, done, closed = false, value = 0, goal = .14;
  let previous = performance.now();
  function resize() {
    if (!records || closed) return;
    host.replaceChildren();
    render = field(host, records, fov, style, gentle);
    render(still ? 1 : painted, seconds);
  }
  window.addEventListener('resize',resize);
  fetch(new URL('./assets/' + room + '.dots?v=7.3', import.meta.url), {signal:request.signal, priority:'high'})
    .then(r => {
      if (!r.ok) throw Error('No dot preview');
      return r.arrayBuffer();
    }).then(buffer => {
      if (closed || settling) return;
      records = decode(buffer);
      resize();
    }).catch(() => { /* A failed preview must never block the actual room. */ });

  function stop() {
    closed = true;
    scene.style.removeProperty('filter');
    loader.style.removeProperty('opacity');
    loader.style.removeProperty('background');
    cancelAnimationFrame(frame);
    request.abort();
    window.removeEventListener('resize',resize);
    host.replaceChildren();
    render = records = null;
    done?.();
  }
  function progress(fraction) {
    line.style.transform = 'scaleX(' + fraction + ')';
    meter.setAttribute('aria-valuenow', Math.floor(100*fraction));
  }
  function tick(now) {
    const step = Math.max(0, Math.min(.05, (now-previous)/1000));
    previous = now;
    // Treat network updates as speed hints. Ease towards the new rate,
    // reserving the last centers until the first real frame is available.
    const lead = .20 + .68*goal - value;
    const cruise = Math.min(1/3, Math.max(.012, lead * 1.15));
    const target = done ? 1/3 : Math.min(cruise, Math.max(0, .84-value)*.55);
    rate += (target-rate) * (1-Math.exp(-step/.22));
    value = Math.min(done ? 1 : .84, value + step*rate);
    if (render && !still) {
      seconds += step;
      // If the dots arrived late, close the gap smoothly from an empty
      // field. Never skip straight to the frame implied by the download.
      const catchUp = Math.min(.48, rate + (value-painted)*1.8);
      painted = Math.min(value, painted + step*catchUp);
      render(painted, seconds);
    }
    if (done && value >= 1 && (still || !render || painted >= 1)) {
      if (still) {
        progress(1);
        stop();
        return;
      }
      if (!settling) {
        settling = true;
        document.documentElement.dataset.opening = style;
        // With no preview, retain the loader's opaque fallback until fade.
        if (render) loader.style.background = 'transparent';
      } else elapsed += step;
      const density = smooth(elapsed / .82);
      // Let live pixels resolve the gaps between sampled centers.
      // Warm the underlying whites during the dissolve so sparse areas
      // (cushions, glass, painted walls) don't pass through a flat gray.
      const reveal = smooth((elapsed - .65) / 1.13);
      const coverage = smooth((elapsed - .32) / 1.46);
      if (style === 'sand' && render) {
        const warmth = 1 - smooth((elapsed - .66) / 1.12);
        scene.style.filter = 'brightness(' + (1-.32*warmth) + ') sepia(' + .8*warmth +
          ') saturate(' + (1+.48*warmth) + ')';
      }
      render?.finish(density, coverage);
      progress(render ? .88 + .12*density : .22 + .78*density);
      loader.style.opacity = 1 - reveal;
      if (reveal >= 1) {
        stop();
        return;
      }
    } else {
      // A late dot file still gets its share of the bar while it catches up.
      progress(still ? value : .22*value + .66*painted);
    }
    frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
  return {
    progress(fraction) { if (Number.isFinite(fraction)) goal = Math.max(goal,Math.min(.97,fraction)); },
    finish() {
      goal = 1;
      return closed ? Promise.resolve() : new Promise(resolve => { done = resolve; });
    },
    stop
  };
}
