// The first 192 bytes are the entry camera's 64 RGB swatches.
// Color is sampled from the scan. The sand alternative uses only luminance.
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
    return {
      natural: {tone, ink:'rgba(' + color.join(',') + ',.83)', glow:'rgb(' + glow.join(',') + ')'},
      sand: {tone, ink:wash(.09 + .68*luma/255), glow:wash(.47 + .53*luma/255)}
    };
  });
  const data = new Uint32Array(buffer, bytes.length);
  return {palette, records:stride === 1 ? data : data.filter((_,i) => i % stride === 0)};
}

// Each record is an observed center projected through the room's camera.
// Accumulate settled dots once. Only the moving frontier needs redrawing.
export function field(host, {records,palette: colors}, fov, style) {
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
  const focal = height / (2 * Math.tan(fov() * Math.PI / 360));
  const size = Math.max(.85, focal / 450);
  const radius = Math.hypot(width, height) / 2;
  const bins = Array.from({length: 640}, () => []);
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
    } else if (style === 'orbit' || style === 'sand') {
      time = .08 + .58 * (1-d) + .22 * jitter + .12 * depth / 7;
    }
    bins[Math.min(639, Math.floor(time * 640))].push(x, y, index, jitter);
  }
  let last = 0;
  return progress => {
    const next = Math.floor(progress * bins.length);
    if (next === last) return;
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
      // Rotate a thinning shell of points into place along logarithmic arcs.
      for (let k = next; k < Math.min(next+205,640); k++) {
        const t = (k-next) / 205;
        const group = bins[k];
        light.globalAlpha = .87*(1-t);
        for (let i=0; i<group.length; i+=12) {
          // Three loose spiral arms unwind to each center's true bearing.
          const {tone, glow} = palette[group[i+2]];
          light.fillStyle = glow;
          const u = group[i]-width/2, v = group[i+1]-height/2;
          const distance = Math.hypot(u,v);
          const arm = Math.floor(3 * group[i+3]) * (2*Math.PI/3);
          const theta = arm + 7*distance/radius + 4*progress + .19*(tone/15-.5);
          const delta = theta - Math.atan2(v,u);
          const ease = Math.min(1,t*1.85);
          const angle = Math.atan2(Math.sin(delta),Math.cos(delta)) * ease*ease*(3-2*ease);
          const c = Math.cos(angle), s = Math.sin(angle);
          const r = 1 - .34*t;
          const side = size * (.5 + tone/18);
          light.fillRect(width/2 + r*(u*c-v*s),height/2 + r*(u*s+v*c),side,side);
        }
      }
    }
  };
}

export function opening(room, fov, reduced) {
  const host = document.getElementById('wave');
  const meter = document.getElementById('progress');
  const line = meter.querySelector('i');
  const requested = new URLSearchParams(location.search).get('opening');
  const style = ['etch','orbit','sand'].includes(requested) ? requested : 'radial';
  const request = new AbortController();
  let render, records, frame, done, closed = false, value = 0, goal = .14;
  let start = performance.now(), previous = start;
  function resize() {
    if (!records || closed) return;
    host.replaceChildren();
    render = field(host, records, fov, style);
    render(reduced ? 1 : value);
  }
  window.addEventListener('resize',resize);
  fetch('./assets/' + room + '.dots?v=7.3', {signal:request.signal})
    .then(r => {
      if (!r.ok) throw Error('No dot preview');
      return r.arrayBuffer();
    }).then(buffer => {
      if (closed) return;
      records = decode(buffer);
      resize();
      // Leave time for a visible build even if the point file arrived late.
      start = Math.max(start, performance.now() - 3000 * value);
    }).catch(() => { /* A failed preview must never block the actual room. */ });

  function stop() {
    closed = true;
    cancelAnimationFrame(frame);
    request.abort();
    window.removeEventListener('resize',resize);
    host.replaceChildren();
    render = records = null;
    done?.();
  }
  function tick(now) {
    const step = Math.max(0, Math.min(.1, (now-previous)/1000));
    previous = now;
    const limit = Math.min(goal, (now-start)/3000);
    value = Math.max(value, Math.min(limit, value + step*.62));
    line.style.transform = 'scaleX(' + value + ')';
    meter.setAttribute('aria-valuenow', Math.floor(100*value));
    if (!reduced) render?.(value);
    if (done && value >= 1) {
      document.documentElement.dataset.opening = style;
      if (reduced) stop();
      else setTimeout(stop, 850);
    } else frame = requestAnimationFrame(tick);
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
