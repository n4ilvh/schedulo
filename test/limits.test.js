import test from 'node:test';
import assert from 'node:assert/strict';
import { hosting } from '../hosting.js';

test('reserve one slot and refund only the network counter on provider failure', async t => {
  const calls = [];
  const results = [1, 0, 'visitor', 'site'];
  t.mock.method(globalThis, 'fetch', async (_, opts) => {
    calls.push(JSON.parse(opts.body));
    return Response.json({result: results.shift()});
  });
  const {limit} = hosting({KV_REST_API_URL:'https://example.test',KV_REST_API_TOKEN:'mock',SESSION_SECRET:'x'.repeat(32)});
  const req = {ip:'127.0.0.1'};
  const res = {locals:{}, status(code){assert.equal(code,429);return this},json(data){this.message=data.error}};
  await limit(req,res,()=>{});
  await res.locals.refundScan();
  assert.match(calls[0][1],/>= 15 /);
  assert.match(calls[0][1],/>= 50 /);
  assert.deepEqual(calls[1].slice(2),[1,calls[0][3]]);
  for(const label of [/15 daily/,/50 scans/]){
    await limit(req,res,()=>assert.fail());
    assert.match(res.message,label);
  }
});
