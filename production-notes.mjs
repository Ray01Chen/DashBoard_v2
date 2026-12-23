import { randomUUID } from 'node:crypto';
import { requestSiteId } from './site-access.mjs';
import { issuePresets } from './public/issue-presets.js';

const reject = (status = 400, code = 'errScope') => {
  throw Object.assign(new Error(code), { status, code });
};
const uuid = (value) =>
  typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const text = (value, limit = 200) => typeof value === 'string' && value.length <= limit;

export function editProductionIssue(db, id, input, user, now = Date.now()) {
  if (
    !uuid(id) ||
    !input ||
    Object.keys(input).some((key) => !['description', 'expectedDescription'].includes(key)) ||
    !text(input.description, 2000) ||
    !text(input.expectedDescription, 2000)
  )
    reject();
  const row = db
    .prepare('SELECT * FROM production_issues WHERE site_id=? AND id=? AND voided_at IS NULL')
    .get(requestSiteId(), id);
  if (!row) reject(404);
  if (row.description !== input.expectedDescription) reject(409);
  db.prepare('UPDATE production_issues SET description=? WHERE site_id=? AND id=?').run(
    input.description,
    requestSiteId(),
    id,
  );
  db.prepare(
    'INSERT INTO security_audit(actor_id,site_id,action,details,created_at) VALUES(?,?,?,?,?)',
  ).run(
    user.id,
    requestSiteId(),
    'production_issues_edit',
    JSON.stringify({ id, before: row.description, after: input.description }),
    new Date(now).toISOString(),
  );
  return { ok: true };
}

export function readProductionIssues(db, config, date) {
  const map = (row) => {
    const line = config.mes?.lines.find((line) => line.id === row.line_id);
    const group = line?.groups.find((group) => group.id === row.group_id);
    return {
      ...row,
      line: line?.name,
      group: group?.mesName,
      startAt: Date.parse(row.start_at),
      voided: !!row.voided_at,
    };
  };
  return db
    .prepare(
      'SELECT n.*, production_date::text AS date, start_at::text, created_at::text, voided_at::text FROM production_issues n WHERE site_id=? AND production_date=? ORDER BY n.start_at,n.created_at,n.id',
    )
    .all(requestSiteId(), date)
    .map(map);
}

/** Caller holds the normal site writer transaction and has checked functional permissions. */
export function writeProductionIssue(db, config, input, user, analyze, now = Date.now()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) reject();
  const allowed = [
    'date',
    'lineId',
    'groupId',
    'model',
    'mo',
    'startAt',
    'requestId',
    'issues',
  ];
  if (
    Object.keys(input).some((key) => !allowed.includes(key)) ||
    !uuid(input.requestId) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(input.date || '')
  )
    reject();
  const line = config.mes.lines.find(
    (line) => line.id === input.lineId && line.enabled !== false,
  );
  const group = line?.groups.find(
    (group) => group.id === input.groupId && group.enabled !== false && group.active !== false,
  );
  if (!line || (input.groupId && !group)) reject();
  if (!Number.isFinite(input.startAt) || input.startAt > now) reject();
  if ((input.model != null && !text(input.model)) || (input.mo != null && !text(input.mo)))
    reject();
  const request = JSON.stringify(
    Object.fromEntries(
      allowed.filter((key) => Object.hasOwn(input, key)).map((key) => [key, input[key]]),
    ),
  );
  const existing = db
    .prepare(`SELECT id,request_json FROM production_issues WHERE site_id=? AND request_id=?`)
    .all(requestSiteId(), input.requestId);
  if (existing.length) {
    if (existing.some((row) => row.request_json !== request)) reject(409);
    return { ids: existing.map((row) => row.id), repeated: true };
  }
  const scope = {
    line: line.name,
    model: input.model || undefined,
    mo: input.mo ?? undefined,
    group: group?.mesName,
    presentation: 'production',
  };
  const base = analyze(input.date, scope);
  const period = base.stationSeries
    .flatMap((station) => station.hours)
    .find((hour) => hour.startAt === input.startAt);
  if (!period) reject();
  if (
    input.model &&
    !base.available.models.includes(input.model) &&
    !config.models?.includes(input.model)
  )
    reject();
  if (input.mo && !base.available.orders.includes(input.mo)) reject();
  const ids = [];

  if (
    !Array.isArray(input.issues) ||
    !input.issues.length ||
    input.issues.length > 50 ||
    new Set(input.issues.map((item) => item?.issueId)).size !== input.issues.length
  )
    reject();
  const presets = issuePresets(config);
  const items = input.issues.map((item) => {
    const preset = presets.find((preset) => preset.id === item?.issueId && preset.active);
    if (
      !preset ||
      !text(item.description, 2000) ||
      Object.keys(item).some((key) => !['issueId', 'description'].includes(key))
    )
      reject();
    return { preset, description: item.description };
  });
  for (const { preset, description } of items) {
    const id = randomUUID();
    db.prepare(
      `INSERT INTO production_issues(id,site_id,request_id,request_json,production_date,line_id,group_id,model,mo,start_at,issue_id,preset,description,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      id,
      requestSiteId(),
      input.requestId,
      request,
      input.date,
      line.id,
      group?.id || null,
      input.model || null,
      input.mo ?? null,
      new Date(period.startAt).toISOString(),
      preset.id,
      JSON.stringify(preset),
      description,
      user.username,
    );
    ids.push(id);
  }
  db.prepare(
    'INSERT INTO security_audit(actor_id,site_id,action,details,created_at) VALUES(?,?,?,?,?)',
  ).run(
    user.id,
    requestSiteId(),
    'production_issues_create',
    JSON.stringify({ ids, input }),
    new Date(now).toISOString(),
  );
  return { ids, repeated: false };
}

export function voidProductionIssue(db, id, user, now = Date.now()) {
  if (!uuid(id)) reject();
  const row = db
    .prepare('SELECT id,voided_at FROM production_issues WHERE site_id=? AND id=?')
    .get(requestSiteId(), id);
  if (!row) reject(404);
  if (row.voided_at) return { ok: true };
  db.prepare(
    'UPDATE production_issues SET voided_at=?,voided_by=? WHERE site_id=? AND id=? AND voided_at IS NULL',
  ).run(new Date(now).toISOString(), user.username, requestSiteId(), id);
  db.prepare(
    'INSERT INTO security_audit(actor_id,site_id,action,details,created_at) VALUES(?,?,?,?,?)',
  ).run(
    user.id,
    requestSiteId(),
    'production_issues_void',
    JSON.stringify({ id }),
    new Date(now).toISOString(),
  );
  return { ok: true };
}
