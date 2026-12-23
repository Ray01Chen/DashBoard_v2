// Browser check for GROUPRECORD with the real server and PostgreSQL and a mocked
// MES gateway: one request per line and hour, stations discovered from
// GROUP_NAME, several output stations added up, and all stations in details.
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync, mkdirSync } from 'node:fs';
import { PostgresDatabase } from '../database.mjs';
import { dropTemporarySchemas } from './temporary-schemas.mjs';
import { normalizeMesConfig } from '../public/mes-config.js';
import { defaultMonitoring } from '../public/monitor.js';
import { issuePresets } from '../public/issue-presets.js';

const playwrightPath =
  process.env.PLAYWRIGHT_MODULE ||
  fileURLToPath(
    new URL(
      '../.runtime/browser-audit/node_modules/playwright-core/index.mjs',
      import.meta.url,
    ),
  );
if (!existsSync(playwrightPath))
  throw new Error(
    'Install playwright-core under .runtime/browser-audit or set PLAYWRIGHT_MODULE',
  );
const { chromium } = await import(pathToFileURL(playwrightPath).href);
const shots = fileURLToPath(new URL('../.runtime/group-record/', import.meta.url));
mkdirSync(shots, { recursive: true });

// A run killed before its `finally` leaves its schema behind: sweep this
// tool's own leftovers first.
{
  const sweeper = new PostgresDatabase();
  try {
    dropTemporarySchemas(sweeper, 'bp_browser_');
  } finally {
    sweeper.close();
  }
}
const schema = 'bp_browser_' + randomUUID().replaceAll('-', '');
const date = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());
const stations = { 'ASSY CDBU': 5, 'PACKING CDBU': 7, 'PACKING CDBU 2': 3 };
// Output exists only in the current Thai hour, so every total is deterministic
// however many earlier hours the worker backfills.
const thaiHour = () =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  })
    .format(new Date())
    .slice(0, 13) + ':00';

const calls = [];
const route =
  /^\/api\/DET_HP\/GROUPRECORD\/LINE_NAME\/([^/]+)\/START_TIME\/([^/]+)\/END_TIME\/([^/]+)$/;
const fixture = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  calls.push(url);
  const match = url.pathname.match(route);
  if (!match || url.search) return res.writeHead(404).end();
  const [line, start] = match.slice(1).map(decodeURIComponent);
  const stamp = start + ':05';
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(
    JSON.stringify({
      RESULT: 'OK',
      MESSAGE: (start === thaiHour() ? Object.entries(stations) : []).map(
        ([group, quantity]) => ({
          LINE_NAME: line,
          MO_NUMBER: 'MO-1',
          MODEL_NAME: 'M1',
          GROUP_NAME: group,
          PASS_QTY: quantity,
          FAIL_QTY: 0,
          REPASS_QTY: 0,
          REFAIL_QTY: 0,
          LASTDATE: stamp,
        }),
      ),
    }),
  );
});
fixture.listen(0, '127.0.0.1');
await once(fixture, 'listening');
const reserved = http.createServer().listen(0, '127.0.0.1');
await once(reserved, 'listening');
const port = reserved.address().port;
await new Promise((resolve) => reserved.close(resolve));
const base = `http://127.0.0.1:${port}`;
const serverOptions = {
  cwd: new URL('../', import.meta.url),
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: {
    ...process.env,
    PORT: String(port),
    PGSCHEMA: schema,
    BP_MANAGER_PASSWORD: 'manager',
    BP_MEMBER_PASSWORD: 'member',
    MES_BASE_URL: `http://127.0.0.1:${fixture.address().port}/api`,
    MES_HEADERS_JSON: '{}',
    MES_OAUTH_TOKEN_URL: '',
    MES_OAUTH_CLIENT_ID: '',
    MES_OAUTH_CLIENT_SECRET: '',
    MES_MIN_REQUEST_INTERVAL_MS: '0',
  },
};
let stderr = '';
const startServer = () => {
  const service = spawn(process.execPath, ['server.mjs'], serverOptions);
  service.stderr.on('data', (chunk) => (stderr += chunk));
  return service;
};
async function ready(service) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (service.exitCode !== null) throw new Error('Test server exited: ' + stderr);
    try {
      if ((await fetch(base)).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('Test server startup timed out');
}
let child = startServer();
let browser;
try {
  await ready(child);
  const db = new PostgresDatabase({ schema });
  try {
    const config = JSON.parse(
      db.prepare('SELECT value FROM site_settings WHERE site_id=1').get().value,
    );
    config.lines = ['L1', 'L2'];
    config.models = ['M1'];
    config.stations = [];
    config.rows = [];
    // Day and night cover the whole clock, so the current hour always counts.
    config.schedules = {
      day: [{ id: 'd', kind: 'production', start: '07:00', end: '19:00' }],
      night: [{ id: 'n', kind: 'production', start: '19:00', end: '07:00' }],
    };
    config.productionUnits = config.lines.map((line) => ({
      line,
      model: 'M1',
      dailyTarget: 240,
      staffing: { day: [], night: [], owners: [] },
    }));
    config.monitoring = defaultMonitoring(config);
    config.mes = normalizeMesConfig(
      {
        enabled: true,
        hourly: true,
        managedCatalogs: true,
        intervals: { station: 300 },
        // Every station of the fixture contains CDBU: all are detail defaults.
        sourceKeywords: { output: [], detail: ['CDBU'] },
      },
      config,
    );
    config.version++;
    db.prepare('UPDATE site_settings SET value=? WHERE site_id=1').run(JSON.stringify(config));
  } finally {
    db.close();
  }
  child.kill();
  await once(child, 'exit');
  child = startServer();
  await ready(child);

  browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.BP_BROWSER_PATH ||
      [
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      ].find(existsSync),
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  assert.equal(
    (
      await context.request.post(base + '/api/auth/login', {
        data: { username: 'manager', password: 'manager' },
      })
    ).status(),
    200,
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(base + '/overview');
  await page.waitForSelector('#line-cards');
  await page.locator('#language-select').selectOption('zh');

  // Collection: the worker reads every line for the current Thai hour.
  for (let attempt = 0; attempt < 150; attempt++) {
    const config = await (await context.request.get(base + '/api/config')).json();
    if (config.mes.lines.every((line) => line.groups.length === 3)) break;
    if (attempt === 149) throw new Error('GROUPRECORD collection timed out: ' + stderr);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(calls.length >= 2);
  assert.ok(calls.every((url) => route.test(url.pathname) && !url.search));
  assert.deepEqual(
    [...new Set(calls.map((url) => decodeURIComponent(url.pathname.match(route)[1])))].sort(),
    ['L1', 'L2'],
  );
  assert.ok(
    calls.some((url) => decodeURIComponent(url.pathname).includes(thaiHour())),
    'current hour requested',
  );
  let config = await (await context.request.get(base + '/api/config')).json();
  assert.deepEqual(
    config.mes.lines[0].groups.map((group) => group.name).sort(),
    Object.keys(stations).sort(),
    'stations come from GROUP_NAME',
  );
  console.log('Browser: one GROUPRECORD request per line and hour; stations discovered.');

  // Basic settings: the read-only API station list and the keyword cards.
  await page.goto(base + '/settings/master-data');
  await page.waitForSelector('[data-api-station-list]').catch(async (error) => {
    await page.screenshot({ path: shots + 'basic-settings-failure.png', fullPage: true });
    throw error;
  });
  assert.equal(await page.locator('[data-api-station-list] li').count(), 3);
  await page.locator('[data-action="sort-api-stations"][data-direction="desc"]').click();
  assert.equal(
    (await page.locator('[data-api-station-list] li').first().textContent()).trim(),
    'PACKING CDBU 2',
  );
  await page.locator('#new-keyword-output').fill('packing');
  await page.locator('#new-keyword-output').press('Enter');
  assert.equal(
    await page.locator('[data-source-keywords="output"] .source-keyword-item').count(),
    1,
  );
  await page.locator('#new-keyword-output').fill('PACKING');
  await page.locator('#new-keyword-output').press('Enter');
  assert.equal(
    await page.locator('[data-source-keywords="output"] .source-keyword-item').count(),
    1,
  );
  await page.screenshot({ path: `${shots}basic-settings.png`, fullPage: true });
  await page
    .locator('[data-source-keywords="output"] [data-action="remove-source-keyword"]')
    .first()
    .click();
  assert.equal(
    await page.locator('[data-source-keywords="output"] .source-keyword-item').count(),
    0,
  );
  console.log('Browser: API station list sorts; keywords add, dedupe and remove.');

  // Line configuration: API stations only, output stations as a multi-select.
  await page.goto(base + '/settings/line-configuration');
  await page.waitForSelector('[data-line-output-setting]');
  assert.equal(await page.locator('.line-group-list li').count(), 3);
  assert.equal(
    await page.locator('.line-group-list .line-group-badge:not(.output)').count(),
    3,
  );
  for (const removed of ['[data-line-station]', '[data-line-station-job]', '.line-entry-table'])
    assert.equal(await page.locator(removed).count(), 0, removed);
  await page.locator('[data-line-output-setting] .line-job-trigger').click();
  const menu = page.locator('[data-line-output-menu]');
  await menu.waitFor();
  // Select all / clear all act on every listed station at once.
  const outputSummary = page.locator('[data-line-output-summary]');
  await menu.locator('[data-choice-bulk="all"]').click();
  assert.equal(await menu.locator('input:checked').count(), 3);
  assert.equal(await outputSummary.textContent(), '3 個站點');
  await menu.locator('[data-choice-bulk="none"]').click();
  assert.equal(await menu.locator('input:checked').count(), 0);
  assert.equal(await outputSummary.textContent(), '未配置');
  for (const name of ['PACKING CDBU', 'PACKING CDBU 2']) {
    const box = menu.locator('label', { hasText: new RegExp(`^${name}$`) }).locator('input');
    if (!(await box.isChecked())) await box.check();
  }
  const assy = menu.locator('label', { hasText: /^ASSY CDBU$/ }).locator('input');
  if (await assy.isChecked()) await assy.uncheck();
  assert.equal(await page.locator('[data-line-output-summary]').textContent(), '2 個站點');
  // Reopen the picker at each width so it is positioned as a user would see it.
  const trigger = page.locator('[data-line-output-setting] .line-job-trigger');
  for (const width of [1920, 1366, 390]) {
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width, height: 1000 });
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    await menu.waitFor();
    const box = await menu.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width + 1, `picker inside ${width}px`);
    await page.screenshot({ path: `${shots}line-configuration-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.keyboard.press('Escape');
  const saved = page.waitForResponse(
    (response) =>
      response.url() === base + '/api/config' && response.request().method() === 'PUT',
  );
  await page.locator('#save-settings').click();
  assert.equal((await saved).status(), 200);
  for (let attempt = 0; attempt < 50; attempt++) {
    config = await (await context.request.get(base + '/api/config')).json();
    if (config.mes.lines[0].outputGroupIds?.length === 2) break;
    if (attempt === 49) throw new Error('Output stations were not saved');
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  console.log('Browser: output stations saved as a multi-select.');

  // Overview totals add the output stations; details list every station.
  // Current shift of the 07:00/19:00 schedule; before 07:00 it is last night.
  const hourNow = Number(thaiHour().slice(11, 13));
  const shift = hourNow >= 7 && hourNow < 19 ? 'day' : 'night';
  const productionDate =
    hourNow < 7
      ? new Date(Date.parse(date + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10)
      : date;
  const response = await context.request.get(
    base + '/api/records?date=' + productionDate + '&shift=' + shift,
  );
  assert.equal(response.status(), 200, await response.text());
  const records = await response.json();
  const l1 = records.records.filter((record) => record.rowSnapshot.line === 'L1');
  assert.deepEqual(
    l1.map((record) => record.rowSnapshot.station).sort(),
    Object.keys(stations).sort(),
    'every station is reported',
  );
  await page.goto(base + '/overview');
  const card = page
    .locator('#line-cards .line-card')
    .filter({ has: page.locator('.line-identity-open', { hasText: /^L1/ }) })
    .first();
  await card.waitFor().catch(async (error) => {
    await page.screenshot({ path: shots + 'overview-failure.png' });
    throw error;
  });
  await page.locator('[data-metric-scope="day"]').click();
  await page.waitForTimeout(800);
  const actual = await card.locator('[data-metric="dailyActual"] b').textContent();
  assert.equal(actual.trim(), String(stations['PACKING CDBU'] + stations['PACKING CDBU 2']));
  // Every non-line control lives in the overview board; removed controls stay gone.
  const board = page.locator('#overview-board');
  for (const inside of [
    '#report-date',
    '[data-report-scope="day"]',
    '#metric-scope-controls',
    '#group-tabs',
    '#group-summary',
    '#refresh-interval',
    '.board-display-options',
    '#export',
  ])
    assert.equal(await board.locator(inside).count(), 1, inside);
  for (const removed of [
    '#refresh-now',
    '[data-overview-filter-clear]',
    '#personal-order-panel',
    '.filter-bar',
    '#detail-filters',
  ])
    assert.equal(await page.locator(removed).count(), 0, removed);
  await page.locator('.board-display-options > summary').click();
  const options = page.locator('.board-display-panel');
  await options.waitFor();
  assert.equal(await options.locator('#rotate-board').count(), 1);
  assert.equal(await options.locator('#enter-fullscreen').count(), 1);
  assert.match(await page.locator('.board-display-options > summary').textContent(), /選項/);
  await page.screenshot({ path: shots + 'overview-options.png' });
  await page.locator('.board-display-options > summary').click();
  // Metrics have no boxes: label above the number, both left, never outside their card.
  const plainMetrics = async (selector, container) => {
    const items = await page.locator(selector).evaluateAll(
      (nodes, outer) =>
        nodes.map((item) => {
          const style = getComputedStyle(item);
          const box = item.closest(outer).getBoundingClientRect();
          const label = item.querySelector('small').getBoundingClientRect();
          const value = item.querySelector('b').getBoundingClientRect();
          return {
            framed:
              parseFloat(style.borderTopWidth) > 0 ||
              parseFloat(style.borderBottomWidth) > 0 ||
              style.backgroundColor !== 'rgba(0, 0, 0, 0)',
            labelAbove: label.bottom <= value.top + 1,
            leftAligned: Math.abs(label.left - value.left) <= 1,
            inside: [label, value].every(
              (part) =>
                part.left >= box.left - 0.5 &&
                part.right <= box.right + 0.5 &&
                part.top >= box.top - 0.5 &&
                part.bottom <= box.bottom + 0.5,
            ),
          };
        }),
      container,
    );
    assert.ok(items.length >= 3, selector);
    for (const [key, expected] of [
      ['framed', false],
      ['labelAbove', true],
      ['leftAligned', true],
      ['inside', true],
    ])
      assert.ok(
        items.every((item) => item[key] === expected),
        `${selector} ${key}: ${JSON.stringify(items)}`,
      );
  };
  for (const width of [1920, 1366, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(300);
    await plainMetrics('#group-summary .production-metric', '#overview-board');
    await plainMetrics('#line-cards .line-card .line-card-values > span', '.line-card');
    const layout = await page.evaluate(() => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
      const board = rect('#overview-board');
      const parts = [...document.querySelector('#overview-board').children]
        .filter((node) => node.offsetParent)
        .map((node) => node.getBoundingClientRect());
      return {
        board: { left: board.left, right: board.right, top: board.top, bottom: board.bottom },
        rows: new Set(parts.map((part) => Math.round(part.top + part.height / 2))).size,
        inside: parts.every(
          (part) => part.left >= board.left && part.right <= board.right + 0.5,
        ),
        titleToTotals: rect('#group-summary').left - rect('.overview-board-title').right,
        actionsRightGap: board.right - rect('.overview-board-actions').right,
        actionsBottomGap: board.bottom - rect('.overview-board-actions').bottom,
      };
    });
    assert.ok(layout.inside, 'board parts stay inside at ' + width);
    assert.ok(layout.board.left >= 0 && layout.board.right <= width + 1, 'board fits ' + width);
    assert.ok(
      layout.actionsRightGap <= 20 && layout.actionsBottomGap <= 20,
      'actions bottom right',
    );
    if (width >= 1920) {
      assert.ok(
        layout.rows <= 1 || Math.abs(layout.board.bottom - layout.board.top) < 64,
        'one row at ' + width + ': ' + JSON.stringify(layout),
      );
      assert.ok(
        layout.titleToTotals >= 0 && layout.titleToTotals <= 24,
        'totals beside the title',
      );
    }
    await page.screenshot({ path: `${shots}overview-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  // Production details (the page a card opens) list every GROUP_NAME station
  // and mark the ones counted in the line total.
  await card.locator('.line-identity-open').click();
  const stationColumns = '[data-station-number-table] thead [data-station-column]';
  await page
    .waitForFunction(
      (selector) => document.querySelectorAll(selector).length === 3,
      stationColumns,
    )
    .catch(async (error) => {
      await page.screenshot({ path: shots + 'details-failure.png', fullPage: true });
      throw error;
    });
  assert.deepEqual(
    (await page.locator(stationColumns).allTextContents()).map((name) => name.trim()).sort(),
    Object.keys(stations).sort(),
  );
  const legend = page.locator('.station-chart-legend');
  const badges = legend.locator('[data-output-station]');
  assert.equal(await badges.count(), 2);
  assert.deepEqual(await badges.allTextContents(), ['計入產量', '計入產量']);
  const assyCounted = () =>
    legend
      .locator('span', { hasText: /^ASSY CDBU/ })
      .locator('[data-output-station]')
      .count();
  assert.equal(await assyCounted(), 0);
  assert.equal(
    (await page.locator('[data-analysis-fixed="line"] output').textContent()).trim(),
    'L1',
  );
  assert.equal(await page.locator('[data-analysis-fixed="model"]').count(), 1);
  // No line title in the heading; export sits at the top right of the hourly table.
  assert.equal(await page.locator('#detail-line-title').count(), 0);
  assert.equal(
    await page.locator('[data-station-number-table] .station-table-heading #export').count(),
    1,
  );
  // The total row adds each column.
  const totalRow = page.locator('[data-station-number-table] [data-station-total-row]');
  assert.match(await totalRow.locator('th').textContent(), /合計/);
  assert.equal(
    Number(await totalRow.locator('[data-total-station="L1/"]').getAttribute('data-value')),
    stations['PACKING CDBU'] + stations['PACKING CDBU 2'],
  );
  // An issue turns its slot's point into one blinking star; hovering shows the issue.
  const issueLine = config.mes.lines.find((item) => item.name === 'L1');
  const issueGroup = issueLine.groups.find((group) => group.mesName === 'PACKING CDBU');
  const issueAt = Date.parse(thaiHour().replace(' ', 'T') + ':00+07:00');
  const posted = await context.request.post(base + '/api/production/issues', {
    data: {
      date: productionDate,
      lineId: issueLine.id,
      groupId: issueGroup.id,
      model: 'M1',
      mo: 'MO-1',
      startAt: issueAt,
      requestId: randomUUID(),
      issues: [{ issueId: issuePresets(config)[0].id, description: 'Browser star note' }],
    },
  });
  assert.ok(posted.ok(), await posted.text());
  await page.reload();
  const star = page.locator('[data-station-series="L1/PACKING CDBU"] .station-point-issue');
  await star.waitFor({ state: 'attached' });
  assert.equal(await page.locator('.station-point-issue').count(), 1);
  assert.equal(await star.locator('polygon.station-issue-star').count(), 1);
  assert.equal(await star.getAttribute('data-point-at'), String(issueAt));
  assert.equal(
    await page
      .locator('[data-station-series="L1/PACKING CDBU"] [data-point-at="' + issueAt + '"]')
      .count(),
    1,
    'the star replaces the point',
  );
  // The chart re-renders on refresh: read the style from whichever star is current.
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('.station-point-issue') || document.body)
        .animationName === 'station-issue-blink',
  );
  await star.scrollIntoViewIfNeeded();
  await star.hover();
  await page.locator('#trend-tooltip:not([hidden])').waitFor();
  assert.match(await page.locator('#trend-tooltip').textContent(), /Browser star note/);
  await page.screenshot({ path: shots + 'production-details-issue.png' });
  for (const removed of [
    '[data-analysis-reset]',
    '[data-analysis-refresh]',
    '.station-comparison',
    '#detail-filters',
    '[data-detail-group]',
    '[data-analysis-key="records"]',
  ])
    assert.equal(await page.locator(removed).count(), 0, removed);
  // The hourly table shows the time slot only; slots without data read N/A.
  const rowHeads = await page.locator('[data-station-number-table] tbody th').allTextContents();
  assert.ok(
    rowHeads.length && rowHeads.every((head) => /^\d\d:\d\d–\d\d:\d\d$/.test(head.trim())),
  );
  assert.ok(
    (await page.locator('[data-table-state="missing"]').allTextContents()).every(
      (text) => text.trim() === 'N/A',
    ),
  );
  const order = await page.evaluate(() =>
    ['.analysis-main-chart', '[data-station-number-table]', '#detail-personnel'].map(
      (selector) =>
        Math.round(document.querySelector(selector).getBoundingClientRect().top + scrollY),
    ),
  );
  assert.ok(order[0] < order[1], 'chart above the hourly table');
  assert.ok(
    await page.evaluate(
      () =>
        document
          .querySelector('#mes-production-detail')
          .compareDocumentPosition(document.querySelector('#detail-personnel')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ),
    'staff after the analysis',
  );
  for (const width of [1920, 1366, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(300);
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: `${shots}production-details-${width}.png` });
    await page.locator('[data-station-number-table]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots}production-details-table-${width}.png` });
  }
  // The details chart draws the line total, the same figure as the overview card.
  const totalOf = async () =>
    page
      .locator('[data-station-series="L1/"] [data-point-state]')
      .evaluateAll((points) =>
        points.reduce((sum, point) => sum + Number(point.dataset.value), 0),
      );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('[data-station-series="L1/"]').waitFor({ state: 'attached' });
  assert.equal(await totalOf(), Number(actual.trim()), 'details total matches overview');
  assert.equal(await page.locator('.station-chart-legend .station-total').count(), 1);
  // The details station picker: clear all, then select all, then apply.
  await page.locator('[data-station-picker]').click();
  const stationMenu = page.locator('[data-station-menu]');
  await stationMenu.locator('[data-choice-bulk="none"]').click();
  assert.equal(await stationMenu.locator('input:checked').count(), 0);
  await stationMenu.locator('[data-choice-bulk="all"]').click();
  assert.equal(await stationMenu.locator('input:checked').count(), 3);
  await stationMenu.locator('[data-station-apply]').click();
  await page.waitForFunction(
    (selector) => document.querySelectorAll(selector).length === 3,
    stationColumns,
  );
  const pickerHeight = (await page.locator('[data-station-picker]').boundingBox()).height;
  assert.ok(pickerHeight < 60, `station picker stays one line (${pickerHeight}px)`);
  assert.equal(
    (await page.locator('[data-station-picker] .station-picker-value').textContent()).trim(),
    '全部工站（3）',
  );

  // Switching the output source to a station that had none moves both views at once.
  await page.goto(base + '/settings/line-configuration');
  await page.waitForSelector('[data-line-output-setting]');
  await page.locator('[data-line-output-setting] .line-job-trigger').click();
  await menu.waitFor();
  for (const name of Object.keys(stations)) {
    const box = menu.locator('label', { hasText: new RegExp(`^${name}$`) }).locator('input');
    if ((await box.isChecked()) !== (name === 'ASSY CDBU')) await box.click();
  }
  await page.keyboard.press('Escape');
  const switched = page.waitForResponse(
    (response) =>
      response.url() === base + '/api/config' && response.request().method() === 'PUT',
  );
  await page.locator('#save-settings').click();
  assert.equal((await switched).status(), 200);
  await page.goto(base + '/overview');
  await page.locator('[data-metric-scope="day"]').click();
  await page.waitForFunction(
    (expected) =>
      [...document.querySelectorAll('#line-cards .line-card')].some(
        (item) =>
          /^L1/.test(item.querySelector('.line-identity-open')?.textContent || '') &&
          item.querySelector('[data-metric="dailyActual"] b')?.textContent.trim() === expected,
      ),
    String(stations['ASSY CDBU']),
    { timeout: 15000 },
  );
  await card.locator('.line-identity-open').click();
  await page.waitForFunction(
    () => document.querySelectorAll('.station-chart-legend [data-output-station]').length === 1,
  );
  assert.equal(await assyCounted(), 1);
  await page.locator('[data-station-series="L1/"]').waitFor({ state: 'attached' });
  assert.equal(await totalOf(), stations['ASSY CDBU'], 'details total follows the new source');
  assert.deepEqual(errors, []);
  console.log('Browser: overview adds output stations; details show every station.');
  console.log('Browser: switching the output source updates overview and details together.');
} catch (error) {
  console.error(String(error.stack || error).slice(0, 4000));
  process.exitCode = 1;
} finally {
  await browser?.close();
  child.kill();
  if (child.exitCode === null) await once(child, 'exit');
  await new Promise((resolve) => fixture.close(resolve));
  const cleanup = new PostgresDatabase();
  try {
    if (!/^bp_browser_[a-f0-9]{32}$/.test(schema)) throw new Error('Unsafe test schema');
    cleanup.exec(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  } finally {
    cleanup.close();
  }
}
