// Queue BEFORE buffering request bodies. Only authenticated operations enter.
let busy = false;
const waiting = [];
const rss = () => Math.ceil(process.memoryUsage.rss() / 1048576);
const unavailable = () => Object.assign(new Error("Hay varias fotos en proceso. Volvé a intentar en un momento."), { statusCode: 503 });

export async function photoJob(operation, task) {
  if (busy) {
    if (waiting.length >= 8) throw unavailable();
    await new Promise((resolve, reject) => {
      const start = () => { clearTimeout(timer); resolve(); };
      const timer = setTimeout(() => {
        waiting.splice(waiting.indexOf(start), 1);
        reject(unavailable());
      }, 90000);
      waiting.push(start);
    });
  }
  busy = true;
  const started = Date.now();
  const before = rss();
  let peak = before;
  let ok = false;
  const log = phase => console.info(JSON.stringify({
    operation, phase, waiting: waiting.length, ms: Date.now() - started,
    beforeMiB: before, rssMiB: rss(), sampledPeakMiB: peak
  }));
  log("start");
  const sample = setInterval(() => {
    const current = rss();
    if (current > peak && current >= 360 && peak < 360) {
      peak = current;
      log("high-memory");
    }
    peak = Math.max(peak, current);
  }, 100);
  try {
    const result = await task();
    ok = true;
    return result;
  } finally {
    clearInterval(sample);
    peak = Math.max(peak, rss());
    log(ok ? "done" : "error");
    if (waiting.length) waiting.shift()();
    else busy = false;
  }
}
