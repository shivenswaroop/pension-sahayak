'use strict';
// ALL RECORDS ARE SYNTHETIC. "ocr" is made-up text standing in for what OCR would read from scanned documents.
const D = (a, b, c, d, e, f) => ({ aadhaar: !!a, age_proof: !!b, income_cert: !!c, bank: !!d, photo: !!e, family_register: !!f });
const base = [
  { id: 'VP-2026-0141', name: 'रामदुलारी देवी', bankName: 'रामदुलारी देवी', village: 'सरायमीर', area: 'ग्रामीण', dob: '1944-03-12', income: 24000, docs: D(1,1,1,1,1,1), otherPension: false, bankActive: true, daysAgo: 41, lives: 'अकेली, बेटा शहर में',
    statement: 'मेरे पति नहीं रहे। बेटा शहर में मज़दूरी करता है, कभी कभी पैसे भेजता है। मेरे पास कोई ज़मीन नहीं है।',
    ocr: { aadhaar: 'नाम: रामदुलारी देवी | जन्म वर्ष: 1944 | पता: सरायमीर', age_proof: 'हाईस्कूल नहीं; परिवार रजिस्टर: रामदुलारी देवी, जन्म 12-03-1944', income_cert: 'तहसील आय प्रमाण: वार्षिक आय रु. 24000', bank: 'खाता धारक: रामदुलारी देवी | खाता चालू' } },
  { id: 'VP-2026-0142', name: 'हरिशंकर यादव', bankName: 'हरि शंकर यादव', village: 'बेलवा', area: 'ग्रामीण', dob: '1960-07-01', income: 40000, docs: D(1,1,1,1,1,0), otherPension: false, bankActive: true, daysAgo: 12, lives: 'परिवार के साथ',
    statement: 'थोड़ी खेती है, दो बीघा। बेटा गुजरात में काम करता है।',
    ocr: { aadhaar: 'नाम: हरिशंकर यादव | जन्म: 01/07/1960', age_proof: 'हाईस्कूल प्रमाण पत्र: हरी शंकर यादव, जन्म 01-07-1960', income_cert: 'वार्षिक आय रु. 40000', bank: 'खाता धारक: हरि शंकर यादव' } },
  { id: 'VP-2026-0143', name: 'फूलमती', bankName: 'फूलमती', village: 'नरहरपुर', area: 'ग्रामीण', dob: '1971-05-20', income: 18000, docs: D(1,1,1,1,1,1), otherPension: false, bankActive: true, daysAgo: 20, lives: 'पति के साथ',
    statement: 'पति बीमार रहते हैं, हम दोनों गरीब हैं, इसलिए पेंशन चाहिए।',
    ocr: { aadhaar: 'नाम: फूलमती | जन्म वर्ष: 1971', age_proof: 'परिवार रजिस्टर: फूलमती, जन्म 20-05-1971', income_cert: 'वार्षिक आय रु. 18000', bank: 'खाता धारक: फूलमती' } },
  { id: 'VP-2026-0144', name: 'मोहम्मद इस्लाम', bankName: 'मोहम्मद इस्लाम', village: 'कस्बा खुर्द', area: 'नगरीय', dob: '1950-11-30', income: 61000, docs: D(1,1,1,1,1,1), otherPension: false, bankActive: true, daysAgo: 8, lives: 'परिवार के साथ',
    statement: 'छोटी दुकान है, बेटा हाथ बँटाता है।',
    ocr: { aadhaar: 'नाम: मोहम्मद इस्लाम | जन्म वर्ष: 1950', age_proof: 'हाईस्कूल: मो० इस्लाम, जन्म 30-11-1950', income_cert: 'वार्षिक आय रु. 61000', bank: 'खाता धारक: मोहम्मद इस्लाम' } },
  { id: 'VP-2026-0145', name: 'सुखदेई', bankName: 'सुखदेई', village: 'पिपरा', area: 'ग्रामीण', dob: '1938-01-15', income: 0, docs: D(1,0,1,1,1,1), otherPension: false, bankActive: false, daysAgo: 55, lives: 'अकेली, चलने में असमर्थ',
    statement: 'कोई नहीं है, पड़ोसी खाना दे जाते हैं। पासबुक खो गई थी, बैंक वाले कहते हैं खाता बंद हो गया।',
    ocr: { aadhaar: 'नाम: सुखदेई | जन्म वर्ष: 1938', age_proof: '(अपलोड नहीं)', income_cert: 'वार्षिक आय रु. 0', bank: 'खाता निष्क्रिय (dormant)' } },
  { id: 'VP-2026-0146', name: 'बृजलाल', bankName: 'बृज लाल', village: 'मदनपुर', area: 'ग्रामीण', dob: '1962-09-09', income: 30000, docs: D(1,1,1,1,1,1), otherPension: true, bankActive: true, daysAgo: 5, lives: 'परिवार के साथ',
    statement: 'मुझे सेना से पेंशन भी आती है लेकिन वो कम है, इसलिए यह भी चाहिए।',
    ocr: { aadhaar: 'नाम: बृजलाल | जन्म: 09-09-1962', age_proof: 'हाईस्कूल: बृज लाल, जन्म 09-09-1962', income_cert: 'वार्षिक आय रु. 30000', bank: 'खाता धारक: बृज लाल' } },
  { id: 'VP-2026-0147', name: 'कमला देवी', bankName: 'कमला देवी', village: 'सरायमीर', area: 'ग्रामीण', dob: '1955-12-02', income: 36000, docs: D(1,1,1,1,1,1), otherPension: false, bankActive: true, daysAgo: 3, lives: 'बेटे के साथ',
    statement: 'बेटा मज़दूरी करता है। बहू सिलाई करती है।',
    ocr: { aadhaar: 'नाम: कमला देवी | जन्म वर्ष: 1955', age_proof: 'स्कूल प्रमाण: कमला देवी, जन्म 02-12-1952', income_cert: 'वार्षिक आय रु. 36000', bank: 'खाता धारक: कमला देवी' } },
  { id: 'VP-2026-0148', name: 'रघुनाथ प्रसाद', bankName: 'रघुनाथ प्रसाद', village: 'बेलवा', area: 'ग्रामीण', dob: '1947-04-18', income: 44000, docs: D(1,1,1,1,0,1), otherPension: false, bankActive: true, daysAgo: 27, lives: 'पत्नी के साथ',
    statement: 'दोनों पति पत्नी हैं, बच्चे बाहर रहते हैं।',
    ocr: { aadhaar: 'नाम: रघुनाथ प्रसाद | जन्म वर्ष: 1947', age_proof: 'हाईस्कूल: रघुनाथ प्रसाद, जन्म 18-04-1947', income_cert: 'वार्षिक आय रु. 44000', bank: 'खाता धारक: रघुनाथ प्रसाद' } },
];
function seedApps(now = Date.now()) {
  return base.map(a => {
    const sub = new Date(now - a.daysAgo * 864e5).toISOString();
    const { daysAgo, ...rest } = a;
    return { ...rest, step: 0, status: 'लंबित', version: 1, submitted: sub, checks: {}, ai: {} };
  });
}
function seedAudit(apps) {
  return apps.map(a => ({ appId: a.id, ts: a.submitted, who: 'नागरिक/CSC', act: 'आवेदन प्राप्त', detail: 'ऑनलाइन आवेदन जमा हुआ', ai: null }));
}
module.exports = { seedApps, seedAudit };
