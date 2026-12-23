/** A five-pointed star centred on the point it replaces. */
function starPoints(cx, cy, outer = 11, inner = 5) {
  return Array.from({ length: 10 }, (_, index) => {
    const radius = index % 2 ? inner : outer,
      angle = -Math.PI / 2 + (index * Math.PI) / 5;
    return (
      (cx + radius * Math.cos(angle)).toFixed(1) +
      ',' +
      (cy + radius * Math.sin(angle)).toFixed(1)
    );
  }).join(' ');
}

function trendSeries(stations, mode) {
  return stations.map((station) => ({
    ...station,
    points: mode === 'cumulative' ? station.cumulative : station.hours,
  }));
}

/** One chart supports hourly and cumulative views without adding stations together.
 * A slot with reported issues replaces its point with one blinking star: on the
 * issue's station when that station is drawn, otherwise on the line total (or
 * the line's first station). Its tooltip lists every issue of the slot. */
export function stationTrendSvg(
  stations,
  { mode, width, height, esc, number, text, issues = [], issueText = () => '' },
) {
  const series = trendSeries(stations, mode);
  const flagged = new Map();
  for (const issue of issues) {
    const station =
      (issue.group &&
        series.find(
          (item) => !item.total && item.line === issue.line && item.group === issue.group,
        )) ||
      series.find((item) => item.total && item.line === issue.line) ||
      series.find((item) => item.line === issue.line);
    if (
      !station?.points.some(
        (point) => point.startAt === issue.startAt && point.state !== 'future',
      )
    )
      continue;
    const key = station.line + '/' + station.group + '/' + issue.startAt;
    flagged.set(key, [...(flagged.get(key) || []), issue]);
  }
  const hours = [
    ...new Map(
      series.flatMap((station) => station.points).map((hour) => [hour.startAt, hour]),
    ).values(),
  ].sort((a, b) => a.startAt - b.startAt);
  const w = Math.max(580, width),
    h = Math.max(280, height);
  const left = 54,
    right = 24,
    top = 24,
    bottom = 38;
  const maximum = Math.max(
    1,
    ...series.flatMap((station) =>
      station.points.flatMap((hour) => [hour.actual, hour.target ?? 0]),
    ),
  );
  const ceiling = Math.ceil((maximum * 1.15) / 4) * 4;
  const x = (hour) =>
    hours.length > 1
      ? left +
        (hours.findIndex((item) => item.startAt === hour.startAt) * (w - left - right)) /
          (hours.length - 1)
      : w / 2;
  const y = (value) => top + (h - top - bottom) * (1 - value / ceiling);
  const targets = new Map();
  for (const station of series) {
    const key = JSON.stringify(station.points.map((hour) => [hour.startAt, hour.target]));
    if (station.points.some((hour) => hour.target !== null) && !targets.has(key))
      targets.set(key, station);
  }
  let svg = `<svg class="station-trend-svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(text(mode))}">`;
  for (let index = 0; index <= 4; index++) {
    const value = ceiling * (1 - index / 4),
      yy = y(value);
    svg += `<line class="chart-grid" x1="${left}" x2="${w - right}" y1="${yy}" y2="${yy}"/><text x="${left - 10}" y="${yy + 4}" text-anchor="end">${number(value)}</text>`;
  }
  const every = Math.max(
    1,
    Math.ceil(55 / ((w - left - right) / Math.max(1, hours.length - 1))),
  );
  hours.forEach((hour, index) => {
    if (index % every === 0 || index === hours.length - 1)
      svg += `<text x="${x(hour)}" y="${h - 10}" text-anchor="middle">${esc(hour.start)}</text>`;
  });
  for (const station of targets.values()) {
    let path = '',
      connected = false;
    for (const hour of station.points) {
      if (hour.target === null) {
        connected = false;
        continue;
      }
      path += `${connected ? 'L' : 'M'}${x(hour)},${y(hour.target)} `;
      connected = true;
    }
    svg += `<path class="station-target" data-station-target="${esc(station.line)}" d="${path}" fill="none"><title>${esc(text('target') + ' · ' + station.line)}</title></path>`;
  }
  series.forEach((station, index) => {
    const color = station.total
      ? 'station-total'
      : `station-color-${(station.colorIndex ?? index) % 12}`;
    const elapsed = station.points.filter((hour) => hour.state !== 'future');
    svg += `<g class="${color}" data-station-series="${esc(station.line + '/' + station.group)}">`;
    if (elapsed.length)
      svg += `<path class="station-actual" fill="none" d="${elapsed.map((hour, i) => `${i ? 'L' : 'M'}${x(hour)},${y(hour.actual)}`).join(' ')}"/>`;
    for (const hour of elapsed) {
      const description = [
        station.line,
        station.name,
        hour.calendarDate + ' ' + hour.start,
        text(hour.state),
        ...(hour.partial && hour.state !== 'partial' ? [text('partial')] : []),
        text(mode) + ': ' + number(hour.actual),
        ...(mode === 'cumulative' ? [text('hourly') + ': ' + number(hour.hourActual)] : []),
        text('target') + ': ' + number(hour.target),
      ].join(' · ');
      const cx = x(hour),
        cy = y(hour.actual);
      const slotIssues = flagged.get(station.line + '/' + station.group + '/' + hour.startAt);
      const tip = slotIssues
        ? [
            description,
            text('issueList') + ':',
            ...slotIssues.map((issue) => '• ' + issueText(issue)),
          ].join('\n')
        : description;
      const marker = slotIssues
        ? `<polygon class="station-issue-star" points="${starPoints(cx, cy)}"/>`
        : hour.state === 'zero'
          ? `<rect x="${cx - 4}" y="${cy - 4}" width="8" height="8"/>`
          : `<circle cx="${cx}" cy="${cy}" r="${hour.state === 'missing' ? 5 : 3.5}"/>`;
      svg += `<g class="station-point station-point-${hour.state}${slotIssues ? ' station-point-issue' : ''}" tabindex="0" role="img" data-point-state="${hour.state}" data-point-at="${hour.startAt}" data-value="${hour.actual}" data-target="${hour.target ?? ''}"${slotIssues ? ` data-point-issue="${esc(slotIssues.map((issue) => issue.id).join(' '))}"` : ''} data-trend-tip="${esc(tip)}" aria-label="${esc(tip)}"><title>${esc(tip)}</title>${marker}</g>`;
    }
    svg += '</g>';
  });
  if (!series.length)
    svg += `<text x="${w / 2}" y="${h / 2}" text-anchor="middle">${esc(text('chooseStations'))}</text>`;
  return svg + '</svg>';
}

/** The numeric chart view: one row per time slot, numbers only. A slot that
 * started without any received data shows N/A. */
export function stationTrendTable(stations, { mode, esc, number, text }) {
  const series = trendSeries(stations, mode);
  const periods = [
    ...new Map(
      series
        .flatMap((station) => station.points)
        .filter((point) => point.state !== 'future')
        .map((point) => [point.startAt, point]),
    ).values(),
  ].sort((a, b) => a.startAt - b.startAt);
  if (!series.length) return `<p class="analysis-note">${esc(text('chooseStations'))}</p>`;
  if (!periods.length) return `<p class="analysis-note">${esc(text('noStartedHours'))}</p>`;
  const lines = [...new Set(series.map((station) => station.line))];
  const columns = lines.flatMap((line) => {
    const members = series.filter((station) => station.line === line);
    return [
      { line, target: true, station: members[0] },
      ...members.map((station) => ({ line, target: false, station })),
    ];
  });
  const heading = mode === 'cumulative' ? 'cumulativeTable' : 'hourlyTable';
  const prefix = (line) => (lines.length > 1 ? line + ' · ' : '');
  const headers = columns
    .map(({ line, target, station }) => {
      const label = prefix(line) + (target ? text('target') : station.name || station.group);
      const color = `station-color-${series.indexOf(station) % 12}`;
      return `<th scope="col"${target || station.total ? '' : ` data-station-column="${esc(station.line + '/' + station.group)}"`}>${target ? esc(label) : `<span class="station-label ${color}"><i class="station-legend-line"></i>${esc(label)}</span>`}</th>`;
    })
    .join('');
  const rows = periods
    .map((period) => {
      const cells = columns
        .map(({ target, station }) => {
          const point = station.points.find(
            (item) => item.startAt === period.startAt && item.state !== 'future',
          );
          if (!point) return '<td class="number">N/A</td>';
          if (target)
            return `<td class="number" data-table-target="${esc(station.line)}" data-value="${point.target ?? ''}">${number(point.target)}</td>`;
          const value = point.state === 'missing' ? 'N/A' : number(point.actual);
          return `<td class="number" data-station-value="${esc(station.line + '/' + station.group)}" data-table-state="${point.state}" data-value="${point.state === 'missing' ? '' : point.actual}">${value}</td>`;
        })
        .join('');
      return `<tr data-station-period="${period.startAt}"><th scope="row">${esc(period.start)}–${esc(period.end)}</th>${cells}</tr>`;
    })
    .join('');
  // Hourly: the sum of each column (N/A slots do not count; all N/A stays N/A).
  // Cumulative: the running value of the last started slot is already the total.
  const totals = columns
    .map(({ target, station }) => {
      const points = periods
        .map((period) =>
          station.points.find(
            (item) => item.startAt === period.startAt && item.state !== 'future',
          ),
        )
        .filter(Boolean);
      const known = target
        ? points.filter((point) => point.target !== null && point.target !== undefined)
        : points.filter((point) => point.state !== 'missing');
      const value = (point) => (target ? point.target : point.actual);
      if (!known.length) return `<td class="number">${target ? number(null) : 'N/A'}</td>`;
      const total =
        mode === 'cumulative'
          ? value(known.at(-1))
          : known.reduce((sum, point) => sum + value(point), 0);
      return `<td class="number" ${target ? `data-total-target="${esc(station.line)}"` : `data-total-station="${esc(station.line + '/' + station.group)}"`} data-value="${total}">${number(total)}</td>`;
    })
    .join('');
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="${esc(text(heading))}"><table><caption>${esc(text(heading))}</caption><thead><tr><th scope="col">${esc(text('period'))}</th>${headers}</tr></thead><tbody>${rows}</tbody><tfoot><tr data-station-total-row><th scope="row">${esc(text('tableTotal'))}</th>${totals}</tr></tfoot></table></div>`;
}
