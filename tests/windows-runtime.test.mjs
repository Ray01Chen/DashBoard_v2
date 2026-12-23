import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, copyFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('..', import.meta.url));
const powershell = path.join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32/WindowsPowerShell/v1.0/powershell.exe',
);
const quote = (value) => "'" + value.replaceAll("'", "''") + "'";
const run = (args) =>
  spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout: 60_000,
    windowsHide: true,
  });

test(
  'Windows startup pins the runtime before running timers and worker threads',
  {
    skip: process.platform !== 'win32',
  },
  () => {
    const result = run(['-File', path.join(root, 'start.ps1'), '-CheckRuntime']);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(
      result.stdout.split(/\r?\n/).find((line) => line.startsWith('{')),
    );
    assert.equal(report.node, '24.23.0');
    assert.equal(report.threads, 4);
    assert.equal(report.clockRegressions, 0);
    assert.ok(report.samples > 10_000);
    assert.ok(report.timerTicks > 0);
    const mask = BigInt.asUintN(64, BigInt(report.processorAffinity));
    assert.ok(mask > 0n && (mask & (mask - 1n)) === 0n);
  },
);

test(
  'Windows startup respects an already restricted processor mask',
  {
    skip: process.platform !== 'win32',
  },
  () => {
    // Select the highest currently allowed bit instead of assuming CPU 0 is available.
    const command = `$p=[Diagnostics.Process]::GetCurrentProcess(); $allowed=$p.ProcessorAffinity.ToInt64(); $chosen=[long]1; for($i=0;$i -lt 63;$i++){ $bit=[long]1 -shl $i; if(($allowed -band $bit) -ne 0){$chosen=$bit} }; $p.ProcessorAffinity=[IntPtr]$chosen; Write-Output ('expectedMask=' + $chosen); & ${quote(path.join(root, 'start.ps1'))} -CheckRuntime`;
    const result = run(['-Command', command]);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(
      result.stdout.split(/\r?\n/).find((line) => line.startsWith('{')),
    );
    const expected = result.stdout.match(/expectedMask=(-?\d+)/)[1];
    assert.equal(report.processorAffinity, expected);
    assert.equal(report.clockRegressions, 0);
  },
);

test(
  'Windows startup refuses a corrupted cached runtime without executing it',
  {
    skip: process.platform !== 'win32',
  },
  () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'dashboard runtime & checksum '));
    try {
      copyFileSync(path.join(root, 'start.ps1'), path.join(directory, 'start.ps1'));
      mkdirSync(path.join(directory, '.runtime'));
      writeFileSync(path.join(directory, '.runtime/node-v24.23.0.exe'), 'not an executable');
      const result = run(['-File', path.join(directory, 'start.ps1'), '-CheckRuntime']);
      assert.ifError(result.error);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /SHA-256 verification/);
      assert.doesNotMatch(result.stdout, /clockRegressions/);
    } finally {
      assert.equal(path.dirname(path.resolve(directory)), path.resolve(tmpdir()));
      assert.ok(path.basename(directory).startsWith('dashboard runtime & checksum '));
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
