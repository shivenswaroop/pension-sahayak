'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = iso => new Date(iso).toLocaleString('hi-IN', { dateStyle: 'medium', timeStyle: 'short' });
const rs = n => '₹' + Number(n).toLocaleString('hi-IN');
const main = $('#main');
let CFG = null, filter = 'all', assistState = {}; // assistState[appId+step] = last assist result

async function api(path, opt = {}) {
  const r = await fetch('/api' + path, { method: opt.body ? 'POST' : (opt.method || 'GET'), headers: opt.body ? { 'content-type': 'application/json' } : {}, body: opt.body ? JSON.stringify(opt.body) : undefined, credentials: 'same-origin' });
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (r.status === 401 && path !== '/login') { CFG = null; location.hash = '#/login'; throw new Error('login_required'); }
  if (!r.ok) { const e = new Error(j.error || 'error'); e.status = r.status; throw e; }
  return j;
}
const ERR = { documents_missing: 'ज़रूरी दस्तावेज़ अपलोड नहीं हैं। आवेदक को वापस भेजें।', note_required: 'कारण/टिप्पणी लिखना ज़रूरी है।', override_note_required: 'सहायक/नियम से अलग निर्णय के लिए कम से कम 10 अक्षर का कारण लिखें।', visit_result_required: 'कृपया बताएँ कि जानकारी मेल खाती है या नहीं।', version_conflict: 'किसी और ने यह आवेदन बदल दिया है। पेज नया करें।', not_open: 'यह आवेदन अभी खुला नहीं है।', rate: 'बहुत जल्दी-जल्दी अनुरोध। थोड़ा रुकें।' };
const errText = e => ERR[e.message] || 'कुछ गड़बड़ हुई। फिर कोशिश करें। (' + esc(e.message) + ')';

function chrome() {
  $('#userbox').innerHTML = CFG ? `<a href="#/metrics" style="color:#fff">प्रभाव/मीट्रिक</a> <button id="out" class="y" style="min-height:40px;background:#fff">बाहर निकलें</button>` : '';
  if (CFG) $('#out').onclick = async () => { await api('/logout', { body: {} }); CFG = null; location.hash = '#/login'; };
}
function notices() {
  let h = '';
  if (CFG && !CFG.durable) h += `<div class="banner">डेमो चेतावनी: डेटा अस्थायी भंडार (फ़ाइल) में है, सर्वर रीस्टार्ट पर मिट सकता है।</div>`;
  if (CFG && !CFG.llmConfigured) h += `<div class="banner">AI मॉडल जुड़ा नहीं है, केवल नियम-आधारित सुझाव मिलेंगे।</div>`;
  return h;
}
function viewLogin(err) {
  chrome();
  main.innerHTML = `<div class="card" style="max-width:460px;margin:24px auto"><h1>लॉगिन</h1><p>क्षेत्र कर्मचारी (लेखपाल/पंचायत सहायक) के रूप में प्रवेश करें।</p>
  <form id="lf"><label for="u">उपयोगकर्ता नाम</label><input id="u" type="text" autocomplete="username"><label for="p">पासवर्ड</label><input id="p" type="password" autocomplete="current-password">
  ${err ? `<p class="err" role="alert">${esc(err)}</p>` : ''}<p style="margin-top:14px"><button class="p" type="submit">प्रवेश करें</button></p></form>
  <p style="font-size:15px;color:#5b6760">परीक्षण: उपयोगकर्ता <b>karyakarta</b> · पासवर्ड <b>Demo@1234</b></p></div>`;
  $('#lf').onsubmit = async e => { e.preventDefault(); try { await api('/login', { body: { username: $('#u').value.trim(), password: $('#p').value } }); location.hash = '#/'; route(); } catch (x) { viewLogin(x.status === 429 ? 'बहुत प्रयास, कुछ देर बाद फिर करें' : 'उपयोगकर्ता नाम या पासवर्ड गलत है'); } };
}
const STEPN = () => CFG.steps.map((s, i) => `${i + 1}. ${s}`);
async function viewList() {
  const { applications: all } = await api('/applications');
  const fin = a => a.final, openA = all.filter(a => !fin(a) && a.status === 'लंबित');
  let list = all.slice().sort((x, y) => (fin(x) - fin(y)) || ((x.status !== 'लंबित') - (y.status !== 'लंबित')) || y.priority.score - x.priority.score);
  if (filter === 'done') list = list.filter(fin); else if (filter === 'wait') list = list.filter(a => a.status === 'आवेदक से प्रतीक्षित'); else if (filter !== 'all') list = list.filter(a => a.status === 'लंबित' && String(a.step) === filter);
  const st = STEPN();
  main.innerHTML = notices() + `<h1>आवेदनों का अवलोकन</h1>
  <div class="stats"><div class="stat"><b>${openA.length}</b>कार्रवाई हेतु</div><div class="stat"><b>${openA.filter(a => a.priority.level === 'hi').length}</b>पहले देखें</div><div class="stat"><b>${all.filter(a => a.status === 'आवेदक से प्रतीक्षित').length}</b>आवेदक से प्रतीक्षित</div><div class="stat"><b>${all.filter(fin).length}</b>निर्णय हो चुका</div></div>
  <div class="card"><label for="flt">देखें</label><select id="flt"><option value="all">सभी</option>${st.map((s, i) => `<option value="${i}">${esc(s)}</option>`).join('')}<option value="wait">आवेदक से प्रतीक्षित</option><option value="done">निर्णय हो चुका</option></select></div>
  <ul style="list-style:none;padding:0;margin:0">${list.map(a => `<li class="app"><div><b>${esc(a.name)}</b> · ${esc(a.village)} · ${a.age} वर्ष<br>${a.final ? `<span class="tag t-done">${esc(a.status)}</span>` : a.status !== 'लंबित' ? `<span class="tag t-md">${esc(a.status)}</span>` : `<span class="tag t-${a.priority.level}">${a.priority.label}</span><span class="tag t-done">${esc(st[a.step])}</span>`}<div class="why">${a.final || a.status !== 'लंबित' ? esc(a.id) : esc(a.priority.why)}</div></div><a href="#/app/${esc(a.id)}"><button class="p" type="button">${a.final ? 'इतिहास देखें' : 'खोलें'}</button></a></li>`).join('')}</ul>
  ${CFG.resetEnabled ? `<p><button id="reset" class="y" type="button">डेमो डेटा रीसेट करें</button> <span id="rc"></span></p>` : ''}`;
  $('#flt').value = filter; $('#flt').onchange = e => { filter = e.target.value; viewList(); };
  const rb = $('#reset'); if (rb) rb.onclick = async () => { if (!rb.dataset.s) { rb.dataset.s = 1; $('#rc').textContent = 'पूरा डेटा और इतिहास मिट जाएगा। पुष्टि के लिए फिर दबाएँ'; return; } await api('/admin/reset', { body: {} }); assistState = {}; viewList(); };
}
async function viewMetrics() {
  const [m, v] = await Promise.all([api('/metrics'), api('/audit/verify')]);
  main.innerHTML = notices() + `<p><a href="#/">← सभी आवेदन</a></p><h1>सहायक का प्रभाव (मीट्रिक)</h1><div class="card"><table class="metrics">
  <tr><td>सहायक से कुल सुझाव माँगे गए</td><td>${m.assistCalls}</td></tr><tr><td>AI मॉडल ने उत्तर दिया</td><td>${m.llmAnswered}</td></tr><tr><td>केवल नियम (AI उपलब्ध नहीं)</td><td>${m.rulesOnlyFallbacks} ${Object.keys(m.fallbackReasons).length ? '(' + esc(Object.entries(m.fallbackReasons).map(([k, n]) => k + ':' + n).join(', ')) + ')' : ''}</td></tr>
  <tr><td>AI का मध्य उत्तर-समय (ms)</td><td>${m.medianLlmLatencyMs ?? '-'}</td></tr><tr><td>कर्मचारी के निर्णय जो सुझाव से जुड़े</td><td>${m.workerDecisionsLinkedToSuggestion}</td></tr>
  <tr><td>कर्मचारी की सहमति दर</td><td>${m.agreementRate == null ? '-' : Math.round(m.agreementRate * 100) + '%'}</td></tr><tr><td>30 दिन से अधिक लंबित</td><td>${m.openOver30Days}</td></tr><tr><td>निर्णय हो चुके / कुल</td><td>${m.decided} / ${m.applications}</td></tr>
  <tr><td>इतिहास की श्रृंखला जाँच (hash chain)</td><td>${v.ok ? '✔ सही (' + v.count + ' प्रविष्टियाँ)' : '✖ गड़बड़ी'}</td></tr></table>
  <p style="font-size:15px;color:#5b6760">सहमति दर बहुत अधिक हो तो आँख मूँदकर मानना हो सकता है, बहुत कम हो तो सुझाव उपयोगी नहीं। दोनों पर नज़र रखें।</p></div>
  <div class="card"><h2>नियम सीमाएँ (कॉन्फ़िगर योग्य)</h2><p>न्यूनतम आयु ${CFG.rules.minAge} वर्ष · आय सीमा: ग्रामीण ${rs(CFG.rules.incomeLimit['ग्रामीण'])}, नगरीय ${rs(CFG.rules.incomeLimit['नगरीय'])}.</p><p class="err">ये सीमाएँ सार्वजनिक सरकारी पृष्ठों से ली गई हैं, आधिकारिक वर्तमान आदेश नहीं हैं। असली उपयोग से पहले समाज कल्याण विभाग के ताज़ा शासनादेश से मिलाएँ।</p></div>`;
}
const flagsHtml = fl => fl.map(x => `<div class="flag ${x.level}">${x.level === 'ok' ? '✔' : x.level === 'bad' ? '✖' : '⚠'} ${esc(x.text)}</div>`).join('');
function aiPanel(a, stepKey) {
  const s = assistState[a.id + stepKey];
  const btn = `<button id="ask" type="button">${s ? 'सहायक से दोबारा सुझाव लें' : 'सहायक से सुझाव लें'}</button>`;
  if (!s) return `<div class="ai"><h3>सहायक (सुझाव, निर्णय आपका)</h3><p>बटन दबाने पर सहायक इस आवेदन के दस्तावेज़ों और बयान को पढ़कर सुझाव देगा।</p>${btn}<div id="aibusy" role="status"></div></div>`;
  const l = s.llm, badge = s.meta.source === 'llm' ? `<span class="badge">AI मॉडल + नियम</span>` : `<span class="badge fb">केवल नियम (AI उपलब्ध नहीं: ${esc(s.meta.fallbackReason)})</span>`;
  let h = `<div class="ai"><h3>सहायक (सुझाव, निर्णय आपका)</h3><p>${badge}</p>`;
  if (s.rules.flags && s.rules.flags.length) h += `<h3>नियम-जाँच</h3>${flagsHtml(s.rules.flags)}`;
  if (stepKey === 'visit') h += `<h3>घर पर पूछने के सवाल</h3><ol>${((l && l.questions.length ? l.questions : s.rules.questions) || []).map(q => `<li>${esc(q)}</li>`).join('')}</ol>`;
  if (l) { if (l.flags.length) h += `<h3>AI की पढ़ाई</h3>${flagsHtml(l.flags)}`; if (l.summary) h += `<p>${esc(l.summary)}</p>`; }
  if (s.rules.suggestion && s.rules.suggestion !== 'visit') h += `<p><b>नियम के अनुसार सुझाव: ${{ pass: 'आगे बढ़ाएँ', return: 'वापस भेजें', reject: 'अपात्र/निरस्त', approve: 'स्वीकृत' }[s.rules.suggestion]}</b></p>`;
  return h + `<p style="font-size:15px">AI गलत हो सकता है। असली दस्तावेज़ और घर की स्थिति आप ही जाँचें।</p>${btn}<div id="aibusy" role="status"></div></div>`;
}
async function viewApp(id) {
  const { application: a, history } = await api('/applications/' + encodeURIComponent(id));
  const sk = ['docs', 'elig', 'visit', 'decision'][a.step], open = a.status === 'लंबित', c = a.checks, st = STEPN();
  const steps = `<ol class="steps">${st.map((s, i) => `<li class="${a.final || i < a.step ? 'done' : i === a.step && open ? 'cur' : ''}" ${i === a.step && open ? 'aria-current="step"' : ''}>${esc(s)}</li>`).join('')}</ol>`;
  let body = '';
  if (a.final) body = `<h2>निर्णय: ${esc(a.status)}</h2><p>${esc(c.final_note || '')}</p>`;
  else if (!open) body = `<h2>आवेदक से प्रतीक्षित</h2><p>आवेदन आवेदक को वापस भेजा जा चुका है। दस्तावेज़ दोबारा आने पर ही आगे की जाँच होगी।</p><button id="resub" type="button" class="y">डेमो: आवेदक ने दस्तावेज़ दोबारा जमा किए</button>`;
  else if (a.step === 0) body = `<h2>${esc(st[0])}</h2><p>जो दस्तावेज़ अपलोड हैं वही गिने जाते हैं।</p>` + a.requiredDocs.map(([k, n]) => `<div class="chk"><input type="checkbox" id="d_${k}" data-k="doc_${k}" ${(c['doc_' + k] ?? a.docs[k]) ? 'checked' : ''} ${a.docs[k] ? '' : 'disabled'}><label for="d_${k}" style="margin:0;font-weight:400">${esc(n)} ${a.docs[k] ? '' : '<span class="err">(अपलोड नहीं)</span>'}</label></div>`).join('') + `<label for="n0">आपकी टिप्पणी</label><textarea id="n0" data-k="note0" rows="2">${esc(c.note0 || '')}</textarea><div class="row" style="margin-top:12px"><button class="p" data-act="pass" type="button">दस्तावेज़ ठीक, अगले चरण पर</button><button class="y" data-act="return" type="button">आवेदक को वापस भेजें</button></div>`;
  else if (a.step === 1) body = `<h2>${esc(st[1])}</h2><table><tr><th>आयु (जन्म ${esc(a.dob)})</th><td>${a.age} वर्ष</td></tr><tr><th>वार्षिक आय</th><td>${rs(a.income)}</td></tr><tr><th>क्षेत्र</th><td>${esc(a.area)}</td></tr><tr><th>अन्य पेंशन</th><td>${a.otherPension ? 'हाँ' : 'नहीं'}</td></tr><tr><th>आवेदक का बयान</th><td>${esc(a.statement)}</td></tr></table><label for="n1">आपका निष्कर्ष / टिप्पणी</label><textarea id="n1" data-k="note1" rows="2">${esc(c.note1 || '')}</textarea><div class="row" style="margin-top:12px"><button class="p" data-act="pass" type="button">पात्र, स्थल सत्यापन पर जाएँ</button><button class="d" data-act="ineligible" type="button">पात्र नहीं, अंतिम निर्णय पर जाएँ</button></div>`;
  else if (a.step === 2) body = `<h2>${esc(st[2])}</h2><p><b>आवेदक का बयान:</b> ${esc(a.statement)}</p><label for="vd">सत्यापन की तारीख</label><input id="vd" type="text" data-k="visit_date" value="${esc(c.visit_date || new Date().toLocaleDateString('hi-IN'))}"><label for="vo">क्या जानकारी मेल खाती है?</label><select id="vo" data-k="visit_ok"><option value="">चुनें</option><option value="yes" ${c.visit_ok === 'yes' ? 'selected' : ''}>हाँ, मेल खाती है</option><option value="no" ${c.visit_ok === 'no' ? 'selected' : ''}>नहीं, अंतर है</option></select><label for="vn">आपने क्या देखा/पाया (बोलकर या लिखकर)</label><textarea id="vn" data-k="visit_note" rows="4">${esc(c.visit_note || '')}</textarea><div class="row" style="margin-top:12px"><button class="p" data-act="complete" type="button">सत्यापन पूरा, अंतिम निर्णय पर</button></div>`;
  else body = `<h2>${esc(st[3])}</h2><label for="rem">निर्णय का कारण / टिप्पणी (निरस्त या वापस के लिए ज़रूरी)</label><textarea id="rem" data-k="final_note" rows="4">${esc(c.final_note || '')}</textarea><div class="row" style="margin-top:12px"><button id="fill" type="button">सहायक का मसौदा नोट में भरें</button></div><div class="row" style="margin-top:12px"><button class="p" data-act="approve" type="button">स्वीकृत करें</button><button class="d p" data-act="reject" type="button">निरस्त करें</button><button class="y" data-act="return" type="button">वापस भेजें</button></div>`;
  const hist = `<div class="card"><h2>इतिहास (किसने, कब, क्या किया)</h2><ol class="hist">${history.slice().reverse().map(h => `<li><b>${esc(h.act)}</b>, ${esc(h.detail)}<br><small>${fmt(h.ts)} · ${esc(h.who)}${h.ai ? ' · ' + esc(h.ai) : ''}</small></li>`).join('')}</ol></div>`;
  main.innerHTML = notices() + `<p><a href="#/">← सभी आवेदन</a></p><h1>${esc(a.name)} <small style="font-weight:400;font-size:16px">${esc(a.id)}</small></h1><p>${esc(a.village)} · ${a.age} वर्ष · ${esc(a.area)} · ${a.waitDays} दिन से लंबित · ${esc(a.lives)} <span class="tag t-${a.priority.level}">${a.priority.label}</span></p>${steps}<div class="card">${open ? aiPanel(a, sk) : ''}${body}<p id="msg" class="err" role="alert"></p><p id="conf" role="status"></p></div>${hist}`;
  wire(a, sk);
}
function collect() { const o = {}; main.querySelectorAll('[data-k]').forEach(el => { if (!el.disabled) o[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value; }); return o; }
function wire(a, sk) {
  const msg = t => { $('#msg').textContent = t || ''; };
  const ask = $('#ask');
  if (ask) ask.onclick = async () => { ask.disabled = true; $('#aibusy').textContent = 'सहायक पढ़ रहा है… (10-20 सेकंड लग सकते हैं)'; try { await api('/applications/' + a.id + '/checks', { body: { checks: collect() } }); const r = await api('/applications/' + a.id + '/assist', { body: { step: sk, visitNote: collect().visit_note } }); assistState[a.id + sk] = r; viewApp(a.id); } catch (e) { ask.disabled = false; $('#aibusy').textContent = ''; msg(errText(e)); } };
  const rb = $('#resub'); if (rb) rb.onclick = async () => { try { await api('/applications/' + a.id + '/action', { body: { action: 'resubmit', version: a.version } }); viewApp(a.id); } catch (e) { msg(errText(e)); } };
  const fill = $('#fill'); if (fill) fill.onclick = () => { const s = assistState[a.id + 'decision']; if (!s) { msg('पहले "सहायक से सुझाव लें" दबाएँ।'); return; } $('#rem').value = (s.llm && s.llm.note) || s.rules.note || ''; $('#rem').dispatchEvent(new Event('change')); };
  main.querySelectorAll('[data-k]').forEach(el => el.addEventListener('change', () => api('/applications/' + a.id + '/checks', { body: { checks: collect() } }).catch(() => {})));
  main.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
    const act = b.dataset.act; msg('');
    const risky = a.step === 3 || ['return', 'ineligible'].includes(act);
    if (risky && b.dataset.arm !== '1') { main.querySelectorAll('[data-act]').forEach(x => delete x.dataset.arm); b.dataset.arm = '1'; $('#conf').textContent = `"${b.textContent.trim()}": पुष्टि के लिए वही बटन फिर दबाएँ।`; return; }
    const c = collect(), note = c.note0 ?? c.note1 ?? c.final_note ?? '';
    const s = assistState[a.id + sk];
    try { await api('/applications/' + a.id + '/checks', { body: { checks: c } }); await api('/applications/' + a.id + '/action', { body: { action: act, note, version: (await api('/applications/' + a.id)).application.version, eventId: s && s.eventId } }); viewApp(a.id); }
    catch (e) { msg(errText(e)); }
  });
}
async function route() {
  try {
    if (!CFG) { try { CFG = await api('/config'); } catch (e) { if (e.message === 'login_required') return viewLogin(); throw e; } }
    chrome();
    const h = location.hash; const m = h.match(/^#\/app\/(.+)$/);
    if (h === '#/login') { location.hash = '#/'; return; }
    if (m) await viewApp(decodeURIComponent(m[1])); else if (h === '#/metrics') await viewMetrics(); else await viewList();
    main.focus({ preventScroll: true });
  } catch (e) { if (e.message !== 'login_required') main.innerHTML = `<p class="err" role="alert">लोड नहीं हो सका: ${esc(e.message)}</p>`; }
}
window.addEventListener('hashchange', route);
route();
