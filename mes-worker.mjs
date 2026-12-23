import { parentPort } from 'node:worker_threads';
import { createMesSync } from './mes-sync.mjs';

// Run asynchronous scheduling outside the legacy synchronous HTTP transaction
// thread. Otherwise waiting for a writer lock could block its own lock holder.
const scheduler = createMesSync();
scheduler.start();
parentPort.on('message', async (message) => {
  if (message === 'refresh') await scheduler.tick();
  if (message === 'stop') {
    await scheduler.stop();
    parentPort.close();
  }
});
