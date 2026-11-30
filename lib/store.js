'use strict';
// Storage adapter. Postgres (DATABASE_URL) is durable. Without it a JSON file is used: fine locally,
// NOT durable on hosts with ephemeral disks (the API reports durable:false so the UI can say so).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { seedApps, seedAudit } = require('./seed');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const chain = (prev, e) => sha(prev + '|' + JSON.stringify([e.appId, e.ts, e.who, e.act, e.detail, e.ai]));

class FileStore {
  constructor(dir) { this.durable = false; this.kind = 'file'; this.f = path.join(dir, 'data.json'); fs.mkdirSync(dir, { recursive: true }); this.db = fs.existsSync(this.f) ? JSON.parse(fs.readFileSync(this.f, 'utf8')) : null; }
  async init() { if (!this.db) await this.reset(); }
  _save() { fs.writeFileSync(this.f, JSON.stringify(this.db)); }
  async reset() { const apps = seedApps(); const audit = []; let prev = 'GENESIS'; for (const e of seedAudit(apps)) { e.hash = chain(prev, e); prev = e.hash; audit.push(e); } this.db = { apps, audit, aiEvents: [], seq: 1 }; this._save(); }
  async listApps() { return JSON.parse(JSON.stringify(this.db.apps)); }
  async getApp(id) { const a = this.db.apps.find(x => x.id === id); return a ? JSON.parse(JSON.stringify(a)) : null; }
  async saveApp(app, expectedVersion) { const i = this.db.apps.findIndex(x => x.id === app.id); if (i < 0 || this.db.apps[i].version !== expectedVersion) return false; this.db.apps[i] = { ...app, version: expectedVersion + 1 }; this._save(); return true; }
  async appendAudit(e) { const prev = this.db.audit.length ? this.db.audit[this.db.audit.length - 1].hash : 'GENESIS'; e.hash = chain(prev, e); this.db.audit.push(e); this._save(); }
  async listAudit(appId) { return this.db.audit.filter(e => !appId || e.appId === appId).map(e => ({ ...e })); }
  async addAiEvent(ev) { ev.id = this.db.seq++; this.db.aiEvents.push(ev); this._save(); return ev.id; }
  async getAiEvent(id) { return this.db.aiEvents.find(e => e.id === Number(id)) || null; }
  async listAiEvents() { return this.db.aiEvents.map(e => ({ ...e })); }
}

class PgStore {
  constructor(url, pool) { this.durable = true; this.kind = 'postgres'; if (pool) { this.pool = pool; this.emulated = true; return; } const { Pool } = require('pg'); this.pool = new Pool({ connectionString: url, ssl: process.env.PGSSL === 'disable' ? false : (/localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false }) }); }
  async init() {
    await this.pool.query(`CREATE TABLE IF NOT EXISTS applications(id text PRIMARY KEY, version int NOT NULL, data jsonb NOT NULL);
      CREATE TABLE IF NOT EXISTS audit(seq bigserial PRIMARY KEY, app_id text NOT NULL, ts timestamptz NOT NULL, who text, act text, detail text, ai text, hash text NOT NULL);
      CREATE TABLE IF NOT EXISTS ai_events(id bigserial PRIMARY KEY, data jsonb NOT NULL);`);
    const { rows } = await this.pool.query('SELECT count(*)::int AS n FROM applications');
    if (!rows[0].n) await this.reset();
  }
  async reset() {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN'); for (const t of ['applications', 'audit', 'ai_events']) await c.query(`TRUNCATE TABLE ${t} RESTART IDENTITY`);
      const apps = seedApps(); let prev = 'GENESIS';
      for (const a of apps) await c.query('INSERT INTO applications(id,version,data) VALUES($1,$2,$3)', [a.id, 1, a]);
      for (const e of seedAudit(apps)) { e.hash = chain(prev, e); prev = e.hash; await c.query('INSERT INTO audit(app_id,ts,who,act,detail,ai,hash) VALUES($1,$2,$3,$4,$5,$6,$7)', [e.appId, e.ts, e.who, e.act, e.detail, e.ai, e.hash]); }
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }
  async listApps() { const { rows } = await this.pool.query('SELECT version,data FROM applications ORDER BY id'); return rows.map(r => ({ ...r.data, version: r.version })); }
  async getApp(id) { const { rows } = await this.pool.query('SELECT version,data FROM applications WHERE id=$1', [id]); return rows[0] ? { ...rows[0].data, version: rows[0].version } : null; }
  async saveApp(app, v) { const { rowCount } = await this.pool.query('UPDATE applications SET data=$1, version=version+1 WHERE id=$2 AND version=$3', [app, app.id, v]); return rowCount === 1; }
  async appendAudit(e) {
    const c = await this.pool.connect();
    try { await c.query('BEGIN'); if (!this.emulated) await c.query('LOCK TABLE audit IN EXCLUSIVE MODE'); const { rows } = await c.query('SELECT hash FROM audit ORDER BY seq DESC LIMIT 1'); e.hash = chain(rows[0] ? rows[0].hash : 'GENESIS', e); await c.query('INSERT INTO audit(app_id,ts,who,act,detail,ai,hash) VALUES($1,$2,$3,$4,$5,$6,$7)', [e.appId, e.ts, e.who, e.act, e.detail, e.ai, e.hash]); await c.query('COMMIT'); }
    catch (x) { await c.query('ROLLBACK'); throw x; } finally { c.release(); }
  }
  async listAudit(appId) { const { rows } = await this.pool.query(`SELECT app_id,ts,who,act,detail,ai,hash FROM audit ${appId ? 'WHERE app_id=$1' : ''} ORDER BY seq`, appId ? [appId] : []); return rows.map(r => ({ appId: r.app_id, ts: new Date(r.ts).toISOString(), who: r.who, act: r.act, detail: r.detail, ai: r.ai, hash: r.hash })); }
  async addAiEvent(ev) { const { rows } = await this.pool.query('INSERT INTO ai_events(data) VALUES($1) RETURNING id', [ev]); return Number(rows[0].id); }
  async getAiEvent(id) { const { rows } = await this.pool.query('SELECT id,data FROM ai_events WHERE id=$1', [id]); return rows[0] ? { ...rows[0].data, id: Number(rows[0].id) } : null; }
  async listAiEvents() { const { rows } = await this.pool.query('SELECT id,data FROM ai_events ORDER BY id'); return rows.map(r => ({ ...r.data, id: Number(r.id) })); }
}
function makeStore() { return process.env.DATABASE_URL ? new PgStore(process.env.DATABASE_URL) : new FileStore(process.env.DATA_DIR || path.join(__dirname, '..', '.data')); }
// Full-chain verification: recompute every hash in order.
async function verifyChain(store) {
  const all = await store.listAudit(); let prev = 'GENESIS';
  for (const e of all) { if (chain(prev, e) !== e.hash) return { ok: false, brokenAt: e.ts, count: all.length }; prev = e.hash; }
  return { ok: true, count: all.length };
}
module.exports = { makeStore, verifyChain, PgStore, FileStore };
