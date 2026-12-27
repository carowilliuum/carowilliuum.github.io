// Each room has a small, camera-space sample of the scan. Draw each Gaussian
// once, in wave order, leaving the only WebGL context for the actual tour.
export function opening(room, fov, reducedMotion) {
  const canvas = document.getElementById('wave');
  const meter = document.getElementById('progress');
  const fill = meter.firstElementChild;
  const root = document.documentElement;
  const ctx = !reducedMotion && canvas.getContext('2d');
  const request = new AbortController();
  let points, sprite, bands, frame, timer, resolve;
  let value = 0, goal = .06, last = performance.now(), band = 0, done = false;

  function project() {
    const scale = Math.min(devicePixelRatio, 1680 / Math.max(innerWidth, innerHeight));
    const w = canvas.width = Math.round(innerWidth * scale);
    const h = canvas.height = Math.round(innerHeight * scale);
    const focal = h / (2 * Math.tan(fov() * Math.PI / 360));
    const radius = Math.hypot(w, h) / 2;
    bands = Array.from({ length: 160 }, () => []);
    band = 0;
    // The preview samples are shuffled. Use that order to stagger arrivals
    // without introducing patterns from the quantized screen coordinates.
    let i = 0;
    for (const packed of points) {
      const seed = ++i / points.length;
      const x = ((packed & 4095) - 2048) * focal / 1280;
      const y = (((packed >>> 12) & 4095) - 2048) * focal / 1280;
      if (Math.abs(x) > w / 2 + 8 || Math.abs(y) > h / 2 + 8) continue;
      const light = (packed >>> 24) / 255;
      // A loose leading ripple followed by progressively finer detail.
      const t = .66 * Math.hypot(x, y) / radius + .3 * seed + .04 * Math.sin(9 * y / h);
      const size = Math.max(3, focal * (.021 - .014 * seed));
      bands[Math.max(0, Math.floor(t * 159))].push(w/2+x, h/2+y, size, .035 + .95 * light ** 2.8);
    }
    advance();
  }

  function advance() {
    while (bands && band < Math.floor(value * bands.length)) {
      const row = bands[band++];
      for (let i = 0; i < row.length; i += 4) {
        const size = row[i+2];
        ctx.globalAlpha = row[i+3];
        ctx.drawImage(sprite, row[i]-size/2, row[i+1]-size/2, size, size);
      }
    }
  }

  if (ctx) {
    sprite = document.createElement('canvas');
    sprite.width = sprite.height = 32;
    const brush = sprite.getContext('2d');
    const falloff = brush.createRadialGradient(16, 16, 0, 16, 16, 16);
    for (let i = 0; i <= 12; i++) {
      falloff.addColorStop(i / 12, 'rgba(255,255,255,' + Math.exp(-6 * (i/12)**2) + ')');
    }
    brush.fillStyle = falloff;
    brush.fillRect(0, 0, 32, 32);
    fetch('./assets/' + room + '.bin?v=7', { signal: request.signal })
      .then(r => r.ok && r.arrayBuffer()).then(bytes => {
        if (done || !bytes || !bytes.byteLength || bytes.byteLength % 4) return;
        points = new Uint32Array(bytes);
        project();
        window.addEventListener('resize', project);
      }).catch(() => { /* A missing preview must never block the scan. */ });
  }

  function tick(now) {
    const dt = Math.max(0, Math.min(80, now - last));
    last = now;
    value = reducedMotion ? goal : Math.min(goal, value + dt / 1500);
    fill.style.transform = 'scaleX(' + value + ')';
    meter.setAttribute('aria-valuenow', Math.floor(value * 100));
    advance();
    frame = value < goal ? requestAnimationFrame(tick) : null;
    if (value === 1) {
      if (!reducedMotion) root.dataset.opening = '';
      timer = setTimeout(stop, reducedMotion ? 0 : 860);
    }
  }

  function progress(next) {
    if (done || next <= goal || !Number.isFinite(next)) return;
    goal = next;
    frame ??= requestAnimationFrame(tick);
  }

  function stop() {
    done = true;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    request.abort();
    window.removeEventListener('resize', project);
    canvas.width = canvas.height = 0;
    points = bands = sprite = null;
    delete root.dataset.opening;
    resolve?.();
  }

  frame = requestAnimationFrame(tick);
  return {
    progress, stop,
    finish: () => new Promise(end => {
      if (done) return end();
      resolve = end;
      progress(1);
    })
  };
}
