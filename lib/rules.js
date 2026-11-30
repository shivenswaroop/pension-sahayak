'use strict';
// Deterministic rules engine. This is the authority for eligibility arithmetic.
// The LLM never decides eligibility; it only reads messy text and explains.
// Thresholds are CONFIGURABLE and NOT authoritative: verify against the current
// Social Welfare Department government order before real use (see README sources).
const DEFAULT = {
  minAge: 60,
  incomeLimit: { 'ग्रामीण': 46080, 'नगरीय': 56460 },
  requiredDocs: [
    ['aadhaar', 'आधार कार्ड'],
    ['age_proof', 'आयु प्रमाण (हाईस्कूल/जन्म प्रमाण/चिकित्सा अधिकारी)'],
    ['income_cert', 'आय प्रमाण पत्र (तहसील)'],
    ['bank', 'बैंक पासबुक'],
    ['photo', 'पासपोर्ट फोटो'],
    ['family_register', 'परिवार रजिस्टर की नकल (ग्रामीण)'],
  ],
  verified: false,
};
function config() {
  const c = JSON.parse(JSON.stringify(DEFAULT));
  if (process.env.RULES_MIN_AGE) c.minAge = Number(process.env.RULES_MIN_AGE);
  if (process.env.RULES_INCOME_RURAL) c.incomeLimit['ग्रामीण'] = Number(process.env.RULES_INCOME_RURAL);
  if (process.env.RULES_INCOME_URBAN) c.incomeLimit['नगरीय'] = Number(process.env.RULES_INCOME_URBAN);
  return c;
}
const ageOf = (dob, now = new Date()) => {
  const d = new Date(dob); let a = now.getFullYear() - d.getFullYear();
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) a--; return a;
};
const waitDays = (a, now = Date.now()) => Math.floor((now - new Date(a.submitted)) / 864e5);
const norm = s => String(s || '').replace(/\s+/g, '');

function priority(a, now = Date.now()) {
  let s = 0; const why = []; const age = ageOf(a.dob), w = waitDays(a, now);
  if (age >= 80) { s += 40; why.push('आयु 80+'); } else if (age >= 70) { s += 15; why.push('आयु 70+'); }
  if (w >= 30) { s += 35; why.push(`${w} दिन से लंबित`); } else if (w >= 15) { s += 15; why.push(`${w} दिन लंबित`); } else why.push(`${w} दिन लंबित`);
  if (/अकेली|अकेला|असमर्थ/.test(a.lives || '')) { s += 20; why.push('अकेले/असमर्थ'); }
  const lvl = s >= 60 ? 'hi' : s >= 30 ? 'md' : 'lo';
  return { score: s, level: lvl, label: { hi: 'पहले देखें', md: 'जल्दी', lo: 'सामान्य' }[lvl], why: why.join(' · ') };
}
function checkDocs(a, cfg = config()) {
  const flags = [];
  for (const [k, n] of cfg.requiredDocs) {
    if (!a.docs[k]) {
      if (k === 'family_register' && a.area !== 'ग्रामीण') continue;
      flags.push({ level: 'bad', text: `${n} अपलोड नहीं है` });
    }
  }
  if (norm(a.name) !== norm(a.bankName)) flags.push({ level: 'warn', text: `आवेदन में नाम "${a.name}" है, पासबुक में "${a.bankName}"` });
  if (!a.bankActive) flags.push({ level: 'bad', text: 'बैंक खाता सक्रिय नहीं दिखता, पेंशन नहीं भेजी जा सकती' });
  const missing = flags.some(f => f.level === 'bad');
  if (!flags.length) flags.push({ level: 'ok', text: 'सभी ज़रूरी दस्तावेज़ मौजूद हैं' });
  return { flags, suggestion: missing ? 'return' : 'pass', missing };
}
function checkEligibility(a, cfg = config(), now = new Date()) {
  const age = ageOf(a.dob, now), lim = cfg.incomeLimit[a.area], flags = [];
  flags.push({ level: age >= cfg.minAge ? 'ok' : 'bad', text: `आयु ${age} वर्ष (न्यूनतम ${cfg.minAge})` });
  flags.push({ level: a.income < lim ? 'ok' : 'bad', text: `वार्षिक आय ₹${a.income} (${a.area} सीमा ₹${lim} से कम होनी चाहिए)` });
  flags.push({ level: a.otherPension ? 'bad' : 'ok', text: a.otherPension ? 'दूसरी पेंशन मिल रही है' : 'अन्य पेंशन नहीं दिखती' });
  const fail = flags.some(f => f.level === 'bad');
  return { flags, suggestion: fail ? 'reject' : 'pass', fail, age, limit: lim };
}
function visitQuestions(a) {
  const q = [`नाम और चेहरा आधार/फोटो से मिलाएँ (${a.name})`, `${a.village} में निवास की पुष्टि करें`, `घोषित आय ₹${a.income}: परिवार में कमाने वाले सदस्य और असली आय पूछें`, 'क्या कोई और सरकारी पेंशन (विधवा/दिव्यांग/किसान) मिल रही है?', 'बैंक पासबुक देखें: खाता आवेदक के नाम पर और चालू है'];
  if (/असमर्थ/.test(a.lives || '')) q.push('आवेदक चलने में असमर्थ है: घर जाकर सत्यापन करें');
  return q;
}
function draftDecision(a, checks, cfg = config()) {
  const d = checkDocs(a, cfg), e = checkEligibility(a, cfg), reasons = [];
  if (d.missing) reasons.push('दस्तावेज़ अधूरे: ' + d.flags.filter(f => f.level === 'bad').map(f => f.text).join('; '));
  if (e.fail) reasons.push('पात्रता: ' + e.flags.filter(f => f.level === 'bad').map(f => f.text).join('; '));
  if (checks && checks.visit_ok === 'no') reasons.push('स्थल सत्यापन में अंतर: ' + (checks.visit_note || ''));
  if (e.fail || (checks && checks.visit_ok === 'no')) return { suggestion: 'reject', note: `आवेदन निरस्त: ${reasons.join(' | ')}` };
  if (d.missing) return { suggestion: 'return', note: `आवेदन वापस: ${reasons.join(' | ')}. कृपया दस्तावेज़ पूरे कर पुनः जमा करें।` };
  return { suggestion: 'approve', note: `आवेदक ${a.name} (${a.village}) पात्रता व स्थल सत्यापन के बाद पेंशन हेतु संस्तुत।` };
}
module.exports = { config, ageOf, waitDays, priority, checkDocs, checkEligibility, visitQuestions, draftDecision, norm };
