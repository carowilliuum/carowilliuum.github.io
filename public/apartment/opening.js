// Both passes are rendered from the full scan at 90° vertical FOV. The
// first contracts the actual splat footprints, the second restores them.
// Using ordinary images keeps the intro independent of the WebGL context.
export function opening(room, fov, reducedMotion) {
  const wave = document.getElementById('wave');
  const meter = document.getElementById('progress');
  const fill = meter.firstElementChild;
  const root = document.documentElement;
  let frame, timer, resolve, done = false, missingPoints = false;
  let value = 0, goal = .06, last = performance.now();

  function layer(suffix) {
    const image = new Image();
    image.alt = '';
    image.fetchPriority = 'high';
    image.onload = () => {
      image.hidden = false;
      paint();
    };
    image.hidden = true;
    image.src = './assets/' + room + suffix + '.webp?v=7.1';
    wave.append(image);
    return image;
  }
  const points = layer('-points');
  const surface = layer('');
  points.onerror = () => { missingPoints = true; paint(); };

  function project() {
    // Keep both images centered and match the visible frustum after rotation.
    const height = wave.clientHeight / Math.tan(fov() * Math.PI / 360);
    wave.style.setProperty('--height', height + 'px');
    wave.style.setProperty('--width', height * 1.6 + 'px');
  }

  function paint() {
    if (done) return;
    // If either pass is unavailable, the other can still fill the screen.
    const amount = reducedMotion ? .48 : Math.max(0, (value - .24) / .76);
    surface.style.opacity = missingPoints ? .55 : .09 + .87 * amount ** 1.7;
    if (!reducedMotion) wave.style.setProperty('--radius', (value * 145 - 22) + '%');
  }

  function tick(now) {
    const dt = Math.max(0, Math.min(80, now - last));
    last = now;
    value = reducedMotion ? goal : Math.min(goal, value + dt / 1700);
    fill.style.transform = 'scaleX(' + value + ')';
    meter.setAttribute('aria-valuenow', Math.floor(value * 100));
    paint();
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
    window.removeEventListener('resize', project);
    points.onload = points.onerror = surface.onload = null;
    wave.replaceChildren();
    delete root.dataset.opening;
    resolve?.();
  }

  project();
  window.addEventListener('resize', project);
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
