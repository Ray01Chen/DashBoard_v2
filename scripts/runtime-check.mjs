/** Exercise native clocks, event-loop timers and workers without opening a DB. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';

async function checkClock() {
  let previous = process.hrtime.bigint();
  const end = previous + 5_000_000_000n;
  let samples = 0;
  let timerTicks = 0;
  while (previous < end) {
    for (let i = 0; i < 10_000; i++) {
      const current = process.hrtime.bigint();
      assert.ok(current >= previous, 'Native high-resolution clock moved backward');
      previous = current;
      samples++;
    }
    await setTimeout(1);
    timerTicks++;
  }
  return { samples, timerTicks };
}

if (isMainThread) {
  let processorAffinity;
  if (process.platform === 'win32') {
    processorAffinity = execFileSync(
      path.join(
        process.env.SystemRoot || 'C:\\Windows',
        'System32/WindowsPowerShell/v1.0/powershell.exe',
      ),
      [
        '-NoProfile',
        '-Command',
        `(Get-Process -Id ${process.pid}).ProcessorAffinity.ToInt64()`,
      ],
      { encoding: 'utf8', windowsHide: true },
    ).trim();
    const mask = BigInt.asUintN(64, BigInt(processorAffinity));
    assert.ok(mask > 0n && (mask & (mask - 1n)) === 0n, 'Windows clock protection is inactive');
  }
  const workers = Array.from({ length: 3 }, () => new Worker(new URL(import.meta.url)));
  try {
    const results = await Promise.all([
      checkClock(),
      ...workers.map(async (worker) => (await once(worker, 'message'))[0]),
    ]);
    console.log(
      JSON.stringify({
        node: process.versions.node,
        libuv: process.versions.uv,
        ...(processorAffinity ? { processorAffinity } : {}),
        threads: results.length,
        samples: results.reduce((total, result) => total + result.samples, 0),
        timerTicks: results.reduce((total, result) => total + result.timerTicks, 0),
        clockRegressions: 0,
      }),
    );
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()));
  }
} else {
  parentPort.postMessage(await checkClock());
}
