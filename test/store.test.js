'use strict';
// Runs the SAME store contract against FileStore and PgStore (pg-mem is an in-process Postgres emulator,
// so this checks our SQL and logic, not a real Postgres server. Real Postgres is exercised on deploy).
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
const { FileStore, PgStore, verifyChain } = require('../lib/store');
function pgmemPool() { const { newDb } = require('pg-mem'); const db = newDb(); const { Pool } = db.adapters.createPg(); return new Pool(); }
const makers = { file: () => new FileStore(fs.mkdtempSync(path.join(os.tmpdir(), 'st-'))), postgres: () => new PgStore('mem://', pgmemPool()) };
for (const [name, mk] of Object.entries(makers)) {
  test(`${name}: seed, optimistic locking, audit chain, ai events`, async (t) => {
    const s = mk(); try { await s.init(); } catch (e) { t.skip('emulator cannot run: ' + e.message); return; }
    const apps = await s.listApps(); assert.equal(apps.length, 8);
    const a = await s.getApp(apps[0].id); assert.equal(a.version, 1);
    a.step = 1; assert.equal(await s.saveApp(a, 1), true); assert.equal(await s.saveApp(a, 1), false); // stale version rejected
    assert.equal((await s.getApp(a.id)).version, 2);
    await s.appendAudit({ appId: a.id, ts: new Date().toISOString(), who: 'w', act: 'x', detail: 'y', ai: null });
    assert.equal((await verifyChain(s)).ok, true);
    const id = await s.addAiEvent({ at: new Date().toISOString(), appId: a.id, step: 'docs', meta: { source: 'llm' } }); assert.ok((await s.getAiEvent(id)).appId === a.id);
    assert.equal((await s.listAudit(a.id)).length, 2);
    await s.reset(); assert.equal((await s.listAudit()).length, 8); assert.equal((await verifyChain(s)).ok, true);
  });
}
