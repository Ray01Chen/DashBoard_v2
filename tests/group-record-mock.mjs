// Shared GROUPRECORD gateway mock for sync tests.
const route = /\/GROUPRECORD\/LINE_NAME\/([^/]+)\/START_TIME\/([^/]+)\/END_TIME\/([^/]+)$/;

/** Parse a GROUPRECORD URL into { factory, line, start, end } (decoded). */
export function groupRecordRequest(input) {
  const url = new URL(input);
  const match = url.pathname.match(route);
  if (!match || url.search) throw new Error('Not a GROUPRECORD URL: ' + url);
  const [line, start, end] = match.slice(1).map(decodeURIComponent);
  const factory = decodeURIComponent(url.pathname.split('/').at(-8));
  return { factory, line, start, end };
}

/** A successful GROUPRECORD body: stations maps GROUP_NAME → PASS_QTY (or a
 * function of the request), all stamped inside the requested hour. */
export function groupRecordBody(input, stations, model = 'M1') {
  const request = groupRecordRequest(input);
  const LASTDATE = request.start.slice(0, 13) + ':05:00';
  return {
    RESULT: 'OK',
    MESSAGE: Object.entries(typeof stations === 'function' ? stations(request) : stations).map(
      ([GROUP_NAME, quantity]) => ({
        LINE_NAME: request.line,
        MO_NUMBER: 'MO-1',
        MODEL_NAME: model,
        GROUP_NAME,
        PASS_QTY: quantity,
        FAIL_QTY: 0,
        REPASS_QTY: 0,
        REFAIL_QTY: 0,
        LASTDATE,
      }),
    ),
  };
}

export const groupRecordResponse = (input, stations, model) =>
  Response.json(groupRecordBody(input, stations, model));
