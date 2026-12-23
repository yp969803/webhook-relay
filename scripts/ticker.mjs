// Local stand-in for the database timer: wakes the worker every few seconds.
try { process.loadEnvFile('.env'); } catch {}
const url = `${process.env.APP_URL ?? 'http://localhost:3000'}/api/worker`;
setInterval(async () => {
  try {
    await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${process.env.WORKER_SECRET}` } });
  } catch (error) {
    console.error('worker not reachable:', error.message);
  }
}, 3000);
console.log('ticking', url);
