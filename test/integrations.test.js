import test from 'node:test';
import assert from 'node:assert/strict';
import { OAuth2Client } from 'google-auth-library';
import { scanTimetable, addEvents } from '../integrations.js';

test('Gemini receives a structured request with the image and returns validated classes', async t => {
  const key = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test';
  t.after(() => {
    if (key === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = key;
  });
  const expected = [{ day: 'Tuesday', course_code: 'CS', room: '', start_time: '10:00', end_time: '11:00' }];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.equal(request.generationConfig.responseMimeType, 'application/json');
    assert.equal(request.generationConfig.responseJsonSchema.type, 'array');
    assert.equal(request.contents[0].parts[1].inlineData.mimeType, 'image/png');
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(expected) }] } }] });
  });
  const result = await scanTimetable({ mimetype: 'image/png', buffer: Buffer.from('local test') });
  assert.deepEqual(result, expected);
});

test('a partial Google export can retry unchanged classes without duplicate inserts', async t => {
  const events = [{ summary: 'Math' }, { summary: 'Comp' }];
  const inserted = new Set();
  let failed = false;
  t.mock.method(OAuth2Client.prototype, 'request', async ({ data }) => {
    if (inserted.has(data.id)) throw Object.assign(new Error('Already inserted'), { response: { status: 409 } });
    if (data.summary === 'Comp' && !failed) {
      failed = true;
      throw new Error('Interrupted');
    }
    inserted.add(data.id);
  });
  await assert.rejects(addEvents({}, 'batch', events), /Interrupted/);
  assert.equal(inserted.size, 1);
  await addEvents({}, 'batch', events);
  assert.equal(inserted.size, 2);
});

test('an unavailable legacy Flash model retries on the current Flash alias', async t => {
  const old = process.env;
  process.env = { ...old, GEMINI_API_KEY: 'test', GEMINI_MODEL: 'gemini-2.5-flash' };
  t.after(() => { process.env = old; });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(String(url));
    if (calls.length === 1) return Response.json({ error: { code: 404, message: 'Unavailable' } }, { status: 404 });
    const text = JSON.stringify([{ day:'Monday',course_code:'A',start_time:'10:00',end_time:'11:00',room:'' }]);
    return Response.json({ candidates:[{content:{parts:[{text}]}}] });
  });
  const classes = await scanTimetable({mimetype:'image/png',buffer:Buffer.from('test')});
  assert.equal(classes.length, 1);
  assert.match(calls[1], /gemini-flash-latest/);
});

test('503 switches to Flash-Lite once and 429 stops immediately', async t => {
  const old = process.env;
  process.env = { ...old, GEMINI_API_KEY: 'test', GEMINI_MODEL: 'gemini-flash-latest' };
  t.after(() => { process.env = old; });
  const urls = [];
  let status = 503;
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(String(url));
    return Response.json({ error: { code: status, message: 'Busy' } }, { status });
  });
  const file = { mimetype:'image/png', buffer:Buffer.from('test') };
  await assert.rejects(scanTimetable(file), {status:503});
  assert.equal(urls.length, 2);
  assert.match(urls[1], /gemini-flash-lite-latest/);
  status = 429;
  await assert.rejects(scanTimetable(file), {status:429});
  assert.equal(urls.length, 3);
});
