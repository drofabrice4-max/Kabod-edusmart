// Netlify Function — validation des codes d'accès EduSmart.
// Le code n'est jamais stocké en clair dans le HTML : il est signé (HMAC-SHA256)
// et vérifié ici, côté serveur. Format : <PLAN>-<JJJJ>-<8 caractères base32>
//   PLAN  : J (jour), S (semaine), M (mois), A (année)
//   JJJJ  : numéro de jour depuis le 01/01/2026 (date d'expiration du code)
//   XXXXXXXX : 8 premiers caractères base32 du HMAC-SHA256 de "<PLAN>-<JJJJ>"
// La clé secrète est lue dans la variable d'environnement EDUSMART_CODE_SECRET.

const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const EPOCH = Date.UTC(2026, 0, 1);
const PLANS = { J: 1, S: 7, M: 30, A: 365 };

function base32(buf, len) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5 && out.length < len) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    if (out.length >= len) break;
  }
  return out;
}

function sign(payload, secret) {
  return base32(crypto.createHmac('sha256', secret).update(payload).digest(), 8);
}

exports.handler = async (event) => {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ ok: false, error: 'Méthode non autorisée.' }) };
  }
  let code = '';
  try {
    code = String(JSON.parse(event.body || '{}').code || '').trim().toUpperCase();
  } catch (e) {
    return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Requête invalide.' }) };
  }
  const m = /^([JSMA])-(\d{4})-([A-Z2-7]{8})$/.exec(code);
  if (!m) {
    return { statusCode: 200, headers, body: JSON.stringify({ ok: false, error: 'Code invalide.' }) };
  }
  const secret = process.env.EDUSMART_CODE_SECRET;
  if (!secret) {
    return { statusCode: 500, headers, body: JSON.stringify({ ok: false, error: 'Service non configuré.' }) };
  }
  const payload = m[1] + '-' + m[2];
  const expected = sign(payload, secret);
  const a = Buffer.from(expected), b = Buffer.from(m[3]);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { statusCode: 200, headers, body: JSON.stringify({ ok: false, error: 'Code invalide.' }) };
  }
  const day = parseInt(m[2], 10);
  const expires = EPOCH + day * 86400000;
  if (Date.now() > expires) {
    return { statusCode: 200, headers, body: JSON.stringify({ ok: false, error: 'Ce code a expiré.' }) };
  }
  return {
    statusCode: 200,
    headers,
    body: JSON.stringify({ ok: true, plan: m[1], days: PLANS[m[1]], expires: new Date(expires).toISOString() })
  };
};
