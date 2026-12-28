import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createApp } from '../server.js';

const course = { course_code: 'MATH', start_time: '09:00', end_time: '10:00', day: 'Friday' };
const draft = { schedule: [course], termStart: '2026-09-01', termEnd: '2026-11-23', batch: randomUUID() };

async function start(t) {
  const writes = [];
  const app = createApp({
    oauth: () => ({
      generateAuthUrl: ({ state }) => '/fake?state=' + state,
      getToken: async code => ({ tokens: { access_token: code } }),
    }),
    insert: async (tokens, batch, events) => writes.push({ tokens, batch, events }),
    scan: async () => [course],
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  function browser() {
    let cookie = '';
    return async (path, data) => {
      const options = { redirect: 'manual', headers: { cookie, 'X-Schedulo': '1' } };
      if (data) {
        options.method = 'POST';
        if (data instanceof FormData) options.body = data;
        else {
          options.headers['Content-Type'] = 'application/json';
          options.body = JSON.stringify(data);
        }
      }
      const result = await fetch(base + path, options);
      const update = result.headers.get('set-cookie');
      if (update) cookie = update.split(';')[0];
      return result;
    };
  }
  return { browser, writes, base };
}

test('OAuth state, user isolation, sign-out and export validation', async t => {
  const { browser, writes } = await start(t);
  const alice = browser();
  const bob = browser();
  const { url } = await (await alice('/api/auth/google', {})).json();
  const callback = '/oauth2callback?' + url.split('?')[1] + '&code=alice';
  assert.equal((await bob(callback)).headers.get('location'), '/index.html?auth=error');
  assert.equal((await alice(callback)).headers.get('location'), '/index.html?auth=success');
  assert.equal((await alice(callback)).headers.get('location'), '/index.html?auth=error');
  assert.equal((await bob('/api/create-events', draft)).status, 401);
  assert.equal((await alice('/api/create-events', { ...draft, schedule: [] })).status, 400);
  assert.equal((await alice('/api/create-events', draft)).status, 200);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].tokens.access_token, 'alice');
  assert.equal(writes[0].events[0].summary, 'MATH');
  assert.equal((await alice('/api/logout', {})).status, 204);
  assert.equal((await alice('/api/create-events', draft)).status, 401);
});

test('validates file content before passing the image to the scanner', async t => {
  const { browser } = await start(t);
  const client = browser();
  const form = new FormData();
  form.set('timetable', new Blob(['text'], { type: 'image/png' }), 'wrong.png');
  assert.equal((await client('/api/extract-schedule', form)).status, 400);
  const png = await readFile(new URL('./fixture.png', import.meta.url));
  form.set('timetable', new Blob([png], { type: 'image/png' }), 'real.png');
  const result = await client('/api/extract-schedule', form);
  assert.deepEqual(await result.json(), { schedule: [course] });
});

test('allows file downloads without Google and keeps server files private', async t => {
  const { browser, base } = await start(t);
  const client = browser();
  const result = await client('/api/calendar.ics', draft);
  assert.match(await result.text(), /SUMMARY:MATH/);
  assert.equal((await client('/server.js')).status, 404);
  assert.equal((await client('/.env')).status, 404);
  assert.equal((await fetch(base + '/api/logout', { method: 'POST' })).status, 403);
});

test('the served page contains the controls and modules referenced by the client', async t => {
  const { browser } = await start(t);
  const client = browser();
  const html = await (await client('/')).text();
  const script = await (await client('/script.js')).text();
  assert.match(html, /src="script.js"/);
  const ids = new Set(Array.from(html.matchAll(/\bid="([^"]+)"/g), match => match[1]));
  for (const [, id] of script.matchAll(/\$\('([^']+)'\)/g)) {
    assert.ok(ids.has(id), 'Missing control #' + id);
  }
  for (const [, path] of script.matchAll(/from '\.\/([^']+)'/g)) {
    assert.equal((await client('/' + path)).status, 200, 'Missing module ' + path);
  }
});
