// Use the backing already needed by this navigation as a transfer sample.
// Budget includes time spent so far, the scan transfer and a decode allowance.
export function automaticDetail({mobile, saveData, memory, cores, texture, rate, elapsed, files, previous}) {
  if (saveData) return 'lite';
  if (!mobile) return 'full';
  if (memory <= 2 || cores <= 2 || texture < 4096) return 'lite';
  // A slow measured visit trumps an optimistic estimate for the next
  // half hour. A faster connection or an explicit choice can step back up.
  const fits = (file, decode) => {
    if (previous && files[previous.file]?.bytes <= files[file].bytes && rate < previous.rate * 1.5) return false;
    return elapsed + files[file].bytes / rate + decode <= 10;
  };
  // With no memory hint (Safari), use Plus as the safe ceiling. Full remains selectable.
  if (memory >= 6 && cores >= 6 && texture >= 8192 && fits('full.sog', 3)) return 'full';
  return fits('plus.sog', 2.2) ? 'plus' : 'lite';
}

let estimate;
const historyKey = 'tour.slowLoad.7.3';

export function recordLoad(file) {
  if (!estimate || performance.now() < 10000) return;
  try {
    localStorage.setItem(historyKey, JSON.stringify({file, rate: estimate, time: Date.now()}));
  } catch {}
}

export function chooseDetail(mobile, files, start, end) {
  const {connection, hardwareConcurrency: cores, deviceMemory: memory} = navigator;
  const saveData = connection?.saveData;
  if (!mobile || saveData) return automaticDetail({mobile, saveData});
  const probe = document.createElement('canvas');
  probe.width = probe.height = 1;
  const gl = probe.getContext('webgl2');
  const texture = gl?.getParameter(gl.MAX_TEXTURE_SIZE) || 0;
  gl?.getExtension('WEBGL_lose_context')?.loseContext();

  const url = new URL('../../assets/surfaces.json?v=7.3', location.href);
  const timings = performance.getEntriesByName(url.href);
  const sample = timings[timings.length - 1];
  const seconds = Math.max(.001, (end - start) / 1000);
  const cached = sample?.transferSize === 0 && sample?.decodedBodySize > 0;
  const rate = cached ? (connection?.downlink ?? 32) * 125000 :
    (sample?.encodedBodySize || files['surfaces.json'].bytes) / seconds;
  estimate = rate;
  let previous;
  try {
    const entry = JSON.parse(localStorage.getItem(historyKey));
    if (entry && Date.now() - entry.time < 1800000) previous = entry;
  } catch {}
  return automaticDetail({mobile, saveData, memory, cores, texture, rate, files, previous,
    elapsed: performance.now() / 1000});
}
