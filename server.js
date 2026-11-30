'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const rules = require('./lib/rules'), { makeStore, verifyChain } = require('./lib/store'), llm = require('./lib/llm');

const USER = process.env.DEMO_USER || 'karyakarta', PASS = process.env.DEMO_PASS || 'Demo@1234';
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const PUB = path.join(__dirname, 'public');
const WORKER = 'कर्मचारी (डेमो)';
const STEPS = ['दस्तावेज़ जाँच', 'पात्रता जाँच', 'स्थल सत्यापन', 'अंतिम निर्णय'];
const CHECK_KEYS = /^(note0|note1|visit_date|visit_ok|visit_note|final_note|doc_[a-z_]+)$/;
const sign = p => crypto.createHmac('sha256', SECRET).update(p).digest('base64url');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const mkSession = () => { const p = Buffer.from(JSON.stringify({ u: USER, exp: Date.now() + 8 * 3600e3 })).toString('base64url'); return p + '.' + sign(p); };
function session(req) {
  const m = /(?:^|;\s*)ps=([^;]+)/.exec(req.headers.cookie || ''); if (!m) return null;
  const [p, s] = m[1].split('.'); if (!p || !s || !safeEq(sign(p), s)) return null;
  try { const o = JSON.parse(Buffer.from(p, 'base64url').toString()); return o.exp > Date.now() ? o : null; } catch { return null; }
}
const hits = new Map(); // tiny in-memory rate limiter
function limited(key, max, ms) { const now = Date.now(), a = (hits.get(key) || []).filter(t => now - t < ms); a.push(now); hits.set(key, a); return a.length > max; }
const ip = req => (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

function readBody(req) {
  return new Promise((res, rej) => { let n = 0; const c = []; req.on('data', d => { n += d.length; if (n > 64 * 1024) { rej(Object.assign(new Error('too_large'), { code: 413 })); req.destroy(); } else c.push(d); }); req.on('end', () => { try { res(c.length ? JSON.parse(Buffer.concat(c).toString()) : {}); } catch { rej(Object.assign(new Error('bad_json'), { code: 400 })); } }); });
}
function send(res, code, obj, headers = {}) { const b = JSON.stringify(obj); res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }); res.end(b); }
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.ico': 'image/x-icon' };
const SEC = { 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'" };
function serveStatic(req, res) {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html';
  const f = path.normalize(path.join(PUB, p)); if (!f.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404, SEC); return res.end('not found'); } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', ...SEC }); res.end(d); });
}

// view model: never send OCR/internal fields beyond what the UI needs
function view(a, now = Date.now()) {
  const pr = rules.priority(a, now);
  return { id: a.id, name: a.name, village: a.village, area: a.area, age: rules.ageOf(a.dob), dob: a.dob, income: a.income, otherPension: a.otherPension, lives: a.lives, bankName: a.bankName, bankActive: a.bankActive, docs: a.docs, statement: a.statement, step: a.step, status: a.status, version: a.version, submitted: a.submitted, waitDays: rules.waitDays(a, now), priority: pr, checks: a.checks, requiredDocs: rules.config().requiredDocs, final: ['स्वीकृत', 'निरस्त'].includes(a.status) };
}
const MAP = { docs: { pass: 'pass', return: 'return' }, elig: { pass: 'pass', ineligible: 'reject' }, decision: { approve: 'approve', reject: 'reject', return: 'return' } };
const SUGG_LABEL = { pass: 'आगे बढ़ाना', return: 'वापस भेजना', reject: 'अपात्र/निरस्त', approve: 'स्वीकृत', visit: 'सवाल' };

async function main(store) {
  await store.init();
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x'), p = url.pathname;
      if (!p.startsWith('/api/')) return serveStatic(req, res);
      const hdr = { ...SEC };
      if (p === '/api/health') return send(res, 200, { ok: true, store: store.kind, durable: store.durable, llmConfigured: !!process.env.GROQ_API_KEY }, hdr);
      if (p === '/api/login' && req.method === 'POST') {
        if (limited('login:' + ip(req), 10, 15 * 60e3)) return send(res, 429, { error: 'बहुत प्रयास, कुछ देर बाद फिर करें' }, hdr);
        const b = await readBody(req);
        if (safeEq(b.username || '', USER) && safeEq(b.password || '', PASS)) return send(res, 200, { ok: true }, { ...hdr, 'set-cookie': `ps=${mkSession()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${process.env.NODE_ENV === 'production' ? '; Secure' : ''}` });
        return send(res, 401, { error: 'उपयोगकर्ता नाम या पासवर्ड गलत है' }, hdr);
      }
      if (p === '/api/logout' && req.method === 'POST') return send(res, 200, { ok: true }, { ...hdr, 'set-cookie': 'ps=; HttpOnly; Path=/; Max-Age=0' });
      if (!session(req)) return send(res, 401, { error: 'login_required' }, hdr);
      if (req.method !== 'GET' && !/^(application\/json|)$/.test((req.headers['content-type'] || '').split(';')[0])) return send(res, 415, { error: 'json_only' }, hdr);

      if (p === '/api/config' && req.method === 'GET') return send(res, 200, { rules: rules.config(), steps: STEPS, store: store.kind, durable: store.durable, llmConfigured: !!process.env.GROQ_API_KEY, model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b', resetEnabled: process.env.ALLOW_DEMO_RESET === '1' }, hdr);
      if (p === '/api/applications' && req.method === 'GET') { const now = Date.now(); return send(res, 200, { applications: (await store.listApps()).map(a => view(a, now)) }, hdr); }
      if (p === '/api/metrics' && req.method === 'GET') return send(res, 200, await metrics(store), hdr);
      if (p === '/api/audit/verify' && req.method === 'GET') return send(res, 200, await verifyChain(store), hdr);
      if (p === '/api/admin/reset' && req.method === 'POST') { if (process.env.ALLOW_DEMO_RESET !== '1') return send(res, 403, { error: 'disabled' }, hdr); await store.reset(); return send(res, 200, { ok: true }, hdr); }

      const m = /^\/api\/applications\/([A-Za-z0-9-]+)(?:\/(assist|action|checks))?$/.exec(p);
      if (!m) return send(res, 404, { error: 'not_found' }, hdr);
      const app = await store.getApp(m[1]); if (!app) return send(res, 404, { error: 'not_found' }, hdr);
      if (!m[2] && req.method === 'GET') return send(res, 200, { application: view(app), history: await store.listAudit(app.id) }, hdr);
      if (req.method !== 'POST') return send(res, 405, { error: 'method' }, hdr);
      const b = await readBody(req);

      if (m[2] === 'checks') {
        if (app.status === 'स्वीकृत' || app.status === 'निरस्त') return send(res, 409, { error: 'closed' }, hdr);
        for (const [k, v] of Object.entries(b.checks || {})) if (CHECK_KEYS.test(k) && (typeof v === 'string' || typeof v === 'boolean')) app.checks[k] = typeof v === 'string' ? v.slice(0, 2000) : v;
        if (!(await store.saveApp(app, app.version))) return send(res, 409, { error: 'version_conflict' }, hdr);
        return send(res, 200, { ok: true, application: view(await store.getApp(app.id)) }, hdr);
      }
      if (m[2] === 'assist') {
        if (limited('assist:' + ip(req), 40, 60e3)) return send(res, 429, { error: 'rate' }, hdr);
        const step = ['docs', 'elig', 'visit', 'decision'][app.step]; if (b.step && b.step !== step) return send(res, 409, { error: 'wrong_step' }, hdr);
        if (app.status !== 'लंबित') return send(res, 409, { error: 'not_open' }, hdr);
        const r = await llm.assist(store, app, step, { visitNote: b.visitNote });
        return send(res, 200, { step, ...r }, hdr);
      }
      if (m[2] === 'action') return await doAction(store, app, b, res, hdr);
    } catch (e) {
      const code = e.code === 413 || e.code === 400 ? e.code : 500; if (code === 500) console.error(e);
      send(res, code, { error: code === 500 ? 'server_error' : e.message }, SEC);
    }
  });
  const port = Number(process.env.PORT || 8000);
  await new Promise(r => server.listen(port, '0.0.0.0', r));
  return server;
}

async function doAction(store, app, b, res, hdr) {
  const now = new Date().toISOString(), act = String(b.action || ''), note = String(b.note || '').trim().slice(0, 2000);
  const bad = (code, error) => send(res, code, { error }, hdr);
  if (Number(b.version) !== app.version) return bad(409, 'version_conflict');
  const cfg = rules.config();
  let entry = null, ai = null, aiKey = null;
  if (act === 'resubmit') { // DEMO ONLY: stands in for the citizen re-uploading what was missing
    if (app.status !== 'आवेदक से प्रतीक्षित') return bad(409, 'not_waiting');
    for (const [k] of cfg.requiredDocs) app.docs[k] = true; app.checks = {}; app.status = 'लंबित'; app.step = 0;
    if (!(await store.saveApp(app, app.version))) return bad(409, 'version_conflict');
    await store.appendAudit({ appId: app.id, ts: now, who: 'नागरिक/CSC (डेमो अनुकरण)', act: 'दस्तावेज़ दोबारा जमा', detail: 'आवेदक ने कमी वाले दस्तावेज़ जमा किए', ai: null });
    return send(res, 200, { application: view(await store.getApp(app.id)) }, hdr);
  }
  if (app.status !== 'लंबित') return bad(409, 'not_open');
  const stepKey = ['docs', 'elig', 'visit', 'decision'][app.step];
  const need = (n) => note.length >= n;
  if (app.step === 0) {
    const d = rules.checkDocs(app, cfg);
    if (act === 'pass') { if (d.missing) return bad(422, 'documents_missing'); app.step = 1; entry = ['दस्तावेज़ जाँच पूरी', note || 'सभी दस्तावेज़ ठीक']; }
    else if (act === 'return') { if (!need(5)) return bad(422, 'note_required'); app.status = 'आवेदक से प्रतीक्षित'; entry = ['आवेदक को वापस भेजा', note]; }
    else return bad(400, 'bad_action');
  } else if (app.step === 1) {
    const e = rules.checkEligibility(app, cfg);
    if (act === 'pass') { if (e.fail && !need(10)) return bad(422, 'override_note_required'); app.step = 2; entry = ['पात्रता जाँच: पात्र' + (e.fail ? ' (नियम-जाँच के विपरीत, कर्मचारी का निर्णय)' : ''), note || e.flags.map(f => f.text).join('; ')]; }
    else if (act === 'ineligible') { if (!need(5) && !e.fail) return bad(422, 'note_required'); app.step = 3; entry = ['पात्रता जाँच: पात्र नहीं', note || e.flags.filter(f => f.level === 'bad').map(f => f.text).join('; ')]; }
    else return bad(400, 'bad_action');
  } else if (app.step === 2) {
    if (act !== 'complete') return bad(400, 'bad_action');
    const c = app.checks; if (!['yes', 'no'].includes(c.visit_ok)) return bad(422, 'visit_result_required');
    app.step = 3; entry = ['स्थल सत्यापन पूरा', `${c.visit_ok === 'yes' ? 'मेल खाती है' : 'अंतर पाया'}: ${c.visit_note || ''}`];
  } else {
    if (!['approve', 'reject', 'return'].includes(act)) return bad(400, 'bad_action');
    if (act !== 'approve' && !need(5)) return bad(422, 'note_required');
    const sug = rules.draftDecision(app, app.checks, cfg).suggestion;
    if (act === 'approve' && sug !== 'approve' && !need(10)) return bad(422, 'override_note_required');
    const lbl = { approve: 'स्वीकृत', reject: 'निरस्त', return: 'आवेदक से प्रतीक्षित' }[act];
    app.status = lbl; entry = ['अंतिम निर्णय: ' + { approve: 'स्वीकृत', reject: 'निरस्त', return: 'वापस' }[act], note || 'कोई टिप्पणी नहीं'];
    app.checks.final_note = note;
  }
  // link the worker action to the AI event the worker saw (if any) for the agreement metric
  if (b.eventId) { const ev = await store.getAiEvent(b.eventId); if (ev && ev.appId === app.id && ev.step === stepKey) { const sug = ev.rules && ev.rules.suggestion; const mine = (MAP[stepKey] || {})[act]; const agreed = mine ? sug === mine : null; ai = `${ev.meta.source === 'llm' ? 'AI+नियम' : 'केवल नियम (AI उपलब्ध नहीं)'}: ${SUGG_LABEL[sug] || sug}${agreed === null ? '' : agreed ? ', कर्मचारी सहमत' : ', कर्मचारी ने अलग चुना'}`; aiKey = { agreed, source: ev.meta.source }; } }
  if (!(await store.saveApp(app, app.version))) return bad(409, 'version_conflict');
  await store.appendAudit({ appId: app.id, ts: now, who: WORKER, act: entry[0], detail: entry[1], ai });
  if (aiKey) await store.addAiEvent({ type: 'outcome', at: now, appId: app.id, step: stepKey, agreed: aiKey.agreed, meta: { source: 'outcome' }, source: aiKey.source });
  return send(res, 200, { application: view(await store.getApp(app.id)), history: await store.listAudit(app.id) }, hdr);
}

async function metrics(store) {
  const ev = await store.listAiEvents(), asks = ev.filter(e => e.type !== 'outcome'), outs = ev.filter(e => e.type === 'outcome' && e.agreed !== null);
  const llmN = asks.filter(e => e.meta.source === 'llm'), lat = llmN.map(e => e.meta.latencyMs).sort((a, b) => a - b);
  const apps = await store.listApps(), now = Date.now();
  const decided = apps.filter(a => ['स्वीकृत', 'निरस्त'].includes(a.status)).length;
  return { assistCalls: asks.length, llmAnswered: llmN.length, rulesOnlyFallbacks: asks.length - llmN.length, fallbackReasons: asks.filter(e => e.meta.fallbackReason).reduce((m, e) => (m[e.meta.fallbackReason] = (m[e.meta.fallbackReason] || 0) + 1, m), {}), medianLlmLatencyMs: lat.length ? lat[Math.floor(lat.length / 2)] : null, workerDecisionsLinkedToSuggestion: outs.length, agreementRate: outs.length ? Math.round(100 * outs.filter(o => o.agreed).length / outs.length) / 100 : null, applications: apps.length, decided, openOver30Days: apps.filter(a => a.status === 'लंबित' && rules.waitDays(a, now) > 30).length };
}
module.exports = { main, makeStore };
if (require.main === module) main(makeStore()).then(s => console.log('listening', s.address().port)).catch(e => { console.error(e); process.exit(1); });
