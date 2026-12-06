import { runtime } from './runtime.mjs';

const instance = await runtime({ port: 8788 });
const worker = await instance.emulator.getWorker();
let sweeping = false;
const janitor = setInterval(async () => {
  if (sweeping) return;
  sweeping = true;
  try {
    await worker.scheduled();
  } catch {
    console.error('Isolated media cleanup will retry');
  } finally {
    sweeping = false;
  }
}, 60_000);
function stop() {
  clearInterval(janitor);
  void instance.emulator.dispose();
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
console.log('星空ひろば isolated API: http://127.0.0.1:8788');
console.log(
  'Ephemeral D1/R2 and Firebase Auth Emulator are local to this machine.',
);
