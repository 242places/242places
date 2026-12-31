import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { test } from 'node:test';
import { installShutdown } from '../src/shutdown.ts';
import { buildApp } from '../src/app.ts';
import { Pool } from 'pg';
import { contributionAccess } from '../src/contributions/config.ts';

test('a lost idle contribution connection is handled without logging connection details', async t => {
  const warning = t.mock.method(console, 'warn', () => {});
  const on = t.mock.method(Pool.prototype, 'on');
  const access = contributionAccess({
    CONTRIBUTIONS_DATABASE_URL: 'postgres://test@127.0.0.1/places',
    CONTRIBUTIONS_RECEIPT_SECRET: 'a'.repeat(64),
  });
  assert.ok(access.close);
  t.after(access.close);
  const pool = on.mock.calls.find(call => call.arguments[0] === 'error')?.this;
  assert.ok(pool instanceof Pool);
  assert.doesNotThrow(() => pool.emit('error', new Error('synthetic connection details')));
  assert.deepEqual(warning.mock.calls.map(call => call.arguments), [['Contribution database connection closed']]);
});

test('SIGTERM drains once and removes shutdown listeners', async () => {
  const app = await buildApp();
  const runtime = Object.assign(new EventEmitter(), { exitCode: undefined as number | undefined,
    exit(code: number) { this.exitCode = code; } });
  let closes = 0;
  installShutdown({ log: app.log, close: async () => { closes++; } }, runtime);
  runtime.emit('SIGTERM');
  runtime.emit('SIGTERM');
  await nextTurn();
  assert.equal(closes, 1);
  assert.equal(runtime.exitCode, 0);
  assert.equal(runtime.listenerCount('SIGTERM'), 0);
  assert.equal(runtime.listenerCount('SIGINT'), 0);
  await app.close();
});

test('invalid staff configuration disables R2 without stopping public requests', {timeout:30000}, async t => {
  const socket = createServer().listen(0,'127.0.0.1');
  await once(socket,'listening');
  const address = socket.address();
  assert.ok(address && typeof address !== 'string');
  socket.close();
  await once(socket,'close');
  const child = spawn(process.execPath,[fileURLToPath(new URL('../src/server.ts',import.meta.url))],{
    env:{SystemRoot:process.env.SystemRoot,PORT:String(address.port),STAFF_OIDC_CLIENT_ID:'incomplete',
      R2_ACCOUNT_ID:'a'.repeat(32),R2_BUCKET:'synthetic',R2_ACCESS_KEY_ID:'test',R2_SECRET_ACCESS_KEY:'test'}});
  t.after(()=>{child.kill()});
  const origin='http://127.0.0.1:'+address.port;
  let log='';
  child.stdout.on('data', chunk=>{log+=chunk});
  child.stderr.on('data', chunk=>{log+=chunk});
  for(let n=0;n<120 && child.exitCode===null;n++){
    if(await fetch(origin+'/health/ready').then(r=>r.ok).catch(()=>false)) break;
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  assert.equal(child.exitCode,null,log);
  assert.equal((await fetch(origin+'/v1/dataset')).status,200);
  assert.equal((await fetch(origin+'/staff/session')).status,503);
  assert.match(log,/R2 transfers disabled/);
});

test('a running HTTP server answers probes and closes its socket', async t => {
  const app = await buildApp();
  t.after(() => app.close());
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const response = await fetch(`${address}/health/ready`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
  await app.close();
  assert.equal(app.server.listening, false);
});
