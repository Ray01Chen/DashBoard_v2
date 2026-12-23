import { Worker } from 'node:worker_threads';
import { once } from 'node:events';

export function startMesWorker() {
  const worker = new Worker(new URL('./mes-worker.mjs', import.meta.url), { execArgv: [] });
  worker.on('error', (error) => console.error('MES worker stopped:', error.code || error.name));
  let stopped;
  return {
    wake() {
      if (!stopped && worker.threadId !== -1) worker.postMessage('refresh');
    },
    stop() {
      if (stopped) return stopped;
      stopped = (async () => {
        if (worker.threadId === -1) return;
        const exited = once(worker, 'exit');
        const timer = setTimeout(() => worker.terminate(), 30000);
        timer.unref();
        worker.postMessage('stop');
        try {
          await exited;
        } finally {
          clearTimeout(timer);
        }
      })();
      return stopped;
    },
  };
}
