/* =========================================================
   대학점령 인증 공통 헬퍼 (Vercel Node.js Functions, CJS)
   - HMAC 서명 세션 쿠키(uc_session) · OTP 토큰 쿠키(uc_otp)
   - 학교 도메인 매칭 (프론트 js/auth.js 와 동일 규칙)
   - Resend 메일 발송 · 간단한 인메모리 레이트리밋
   환경변수: SESSION_SECRET, OTP_SECRET, KAKAO_REST_API_KEY, KAKAO_CLIENT_SECRET,
             KAKAO_REDIRECT_URI, RESEND_API_KEY, MAIL_FROM
   ========================================================= */
'use strict';

const crypto = require('crypto');

/* ---------- 학교 도메인 자동 매칭 (js/auth.js SCHOOL_DOMAINS 와 1:1) ---------- */
const SCHOOL_DOMAINS = {
  snu: ['snu.ac.kr'],
  yonsei: ['yonsei.ac.kr'],
  korea: ['korea.ac.kr', 'korea.edu'],
  sogang: ['sogang.ac.kr'],
  ewha: ['ewha.ac.kr'],
  skku: ['skku.edu', 'skku.ac.kr'],
  hanyang: ['hanyang.ac.kr'],
  cau: ['cau.ac.kr'],
  kyunghee: ['khu.ac.kr'],
  hufs: ['hufs.ac.kr'],
  uos: ['uos.ac.kr'],
  konkuk: ['konkuk.ac.kr'],
  dongguk: ['dongguk.edu'],
  hongik: ['hongik.ac.kr'],
  kookmin: ['kookmin.ac.kr'],
  soongsil: ['ssu.ac.kr'],
  sejong: ['sejong.ac.kr'],
  kwangwoon: ['kw.ac.kr'],
  myongji: ['mju.ac.kr'],
  sangmyung: ['smu.ac.kr'],
  seoultech: ['seoultech.ac.kr'],
  swu: ['swu.ac.kr'],
  sungshin: ['sungshin.ac.kr'],
  sookmyung: ['sookmyung.ac.kr'],
  duksung: ['duksung.ac.kr'],
  dongduk: ['dongduk.ac.kr'],
  sahmyook: ['sahmyook.ac.kr'],
  seokyeong: ['skuniv.ac.kr'],
  hansung: ['hansung.ac.kr'],
  catholic: ['catholic.ac.kr'],
  knsu: ['knsu.ac.kr'],
  chugye: ['chugye.ac.kr'],
  snue: ['snue.ac.kr'],
  chongshin: ['chongshin.ac.kr'],
  puts: ['puts.ac.kr']
};
const EXTRA_DOMAINS = ['skku.edu', 'dongguk.edu', 'korea.edu', 'snu.ac.kr', 'yonsei.ac.kr'];

function normalizeEmail(email) { return String(email || '').trim().toLowerCase(); }
function isEmailShape(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email); }

/* 소속 대학 확정(school_locked) 검증용 — 프론트 js/auth.js SCHOOL_DOMAINS 와 1:1 */
function isKnownSchool(schoolId) {
  return !!schoolId && Object.prototype.hasOwnProperty.call(SCHOOL_DOMAINS, schoolId);
}
function schoolDomains(schoolId) {
  return isKnownSchool(schoolId) ? SCHOOL_DOMAINS[schoolId].slice() : [];
}
/* 이메일 도메인이 해당 대학의 허용 도메인(또는 그 서브도메인)인지 */
function emailMatchesSchool(email, schoolId) {
  if (!isKnownSchool(schoolId)) return false;
  var e = normalizeEmail(email);
  if (!isEmailShape(e)) return false;
  var domain = e.split('@')[1];
  var list = SCHOOL_DOMAINS[schoolId];
  for (var i = 0; i < list.length; i++) {
    var d = list[i];
    if (domain === d || domain.slice(-(d.length + 1)) === '.' + d) return true;
  }
  return false;
}

function matchSchool(email) {
  const e = normalizeEmail(email);
  if (!isEmailShape(e)) return { valid: false, reason: '이메일 형식을 확인해 주세요.' };
  const domain = e.split('@')[1];
  const ids = Object.keys(SCHOOL_DOMAINS);
  for (let i = 0; i < ids.length; i++) {
    const list = SCHOOL_DOMAINS[ids[i]];
    for (let j = 0; j < list.length; j++) {
      const d = list[j];
      if (domain === d || domain.slice(-(d.length + 1)) === '.' + d) {
        return { valid: true, schoolId: ids[i], domain: domain, wildcard: false };
      }
    }
  }
  if (domain.slice(-6) === '.ac.kr' || EXTRA_DOMAINS.indexOf(domain) >= 0) {
    return { valid: true, schoolId: null, domain: domain, wildcard: true };
  }
  return { valid: false, reason: '학교 메일(*.ac.kr · skku.edu 등)만 인증할 수 있어요.' };
}

/* ---------- 서명 토큰 (payload.signature) ---------- */
function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s) {
  s = String(s).replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(s, 'base64');
}
function hmac(data, secret) {
  return crypto.createHmac('sha256', secret).update(data).digest();
}
function sign(obj, secret) {
  const payload = b64url(JSON.stringify(obj));
  return payload + '.' + b64url(hmac(payload, secret));
}
function unsign(token, secret) {
  if (!token || String(token).indexOf('.') < 0) return null;
  const idx = token.indexOf('.');
  const payload = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expect = hmac(payload, secret);
  let got;
  try { got = fromB64url(sig); } catch (e) { return null; }
  if (got.length !== expect.length || !crypto.timingSafeEqual(got, expect)) return null;
  try { return JSON.parse(fromB64url(payload).toString('utf8')); } catch (e) { return null; }
}

/* ---------- 쿠키 ---------- */
const SESSION_COOKIE = 'uc_session';
const OTP_COOKIE = 'uc_otp';
const STATE_COOKIE = 'uc_oauth_state';
const CD_COOKIE = 'uc_otp_cd';

function parseCookies(req) {
  const header = (req && req.headers && req.headers.cookie) || '';
  const out = {};
  header.split(';').forEach(function (part) {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (!k) return;
    try { out[k] = decodeURIComponent(v); } catch (e) { out[k] = v; }
  });
  return out;
}

function isSecureReq(req) {
  const proto = String((req.headers && (req.headers['x-forwarded-proto'] || '')) || '').split(',')[0].trim();
  if (proto === 'https') return true;
  const host = String((req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '');
  return !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
}

function cookie(name, value, opts) {
  opts = opts || {};
  let s = name + '=' + encodeURIComponent(value) + '; Path=' + (opts.path || '/');
  if (opts.maxAge != null) s += '; Max-Age=' + Math.max(0, Math.floor(opts.maxAge));
  s += '; HttpOnly; SameSite=' + (opts.sameSite || 'Lax');
  if (opts.secure) s += '; Secure';
  return s;
}

function appendCookie(res, c) {
  const prev = res.getHeader('Set-Cookie');
  const arr = prev ? (Array.isArray(prev) ? prev.slice() : [String(prev)]) : [];
  arr.push(c);
  res.setHeader('Set-Cookie', arr);
}

function clearCookie(res, name) {
  appendCookie(res, name + '=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure');
}

/* ---------- 세션 ---------- */
function sessionSecret() { return process.env.SESSION_SECRET || process.env.OTP_SECRET || ''; }
function otpSecret() { return process.env.OTP_SECRET || process.env.SESSION_SECRET || ''; }

function readSession(req) {
  const secret = sessionSecret();
  if (!secret) return null;
  const c = parseCookies(req)[SESSION_COOKIE];
  const s = unsign(c, secret);
  if (!s || !s.k || !s.exp || s.exp < Date.now()) return null;
  return s;
}

function writeSession(req, res, payload) {
  const secret = sessionSecret();
  const now = Date.now();
  const body = {
    k: payload.k,
    n: payload.n || '카카오 학우',
    p: payload.p || null,
    v: !!payload.v,
    e: payload.e || null,
    d: payload.d || null,
    s: payload.s || null,
    sl: !!payload.sl,
    iat: now,
    exp: now + 30 * 24 * 3600 * 1000
  };
  appendCookie(res, cookie(SESSION_COOKIE, sign(body, secret), { maxAge: 30 * 24 * 3600, secure: isSecureReq(req) }));
  return body;
}

function clearSession(req, res) {
  clearCookie(res, SESSION_COOKIE);
  clearCookie(res, OTP_COOKIE);
  clearCookie(res, CD_COOKIE);
}

/* ---------- 응답/요청 ---------- */
function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  let b = req && req.body;
  if (typeof b === 'string') {
    try { b = JSON.parse(b); } catch (e) { b = {}; }
  }
  if (!b || typeof b !== 'object') b = {};
  return b;
}

function baseOrigin(req) {
  const host = (req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || 'localhost:3000';
  const proto = String((req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim() || (/^localhost|^127\./i.test(host) ? 'http' : 'https');
  return proto + '://' + host;
}

function redirectUri(req) {
  return process.env.KAKAO_REDIRECT_URI || (baseOrigin(req) + '/api/auth/kakao-callback');
}

/* ---------- 인메모리 레이트리밋 (웜 인스턴스 기준 보조 방어 — 쿠키 쿨다운과 함께 사용) ---------- */
const buckets = new Map();
function rateLimit(key, windowMs, max) {
  const now = Date.now();
  const arr = (buckets.get(key) || []).filter(function (t) { return now - t < windowMs; });
  if (arr.length >= max) { buckets.set(key, arr); return false; }
  arr.push(now);
  buckets.set(key, arr);
  if (buckets.size > 5000) {
    // 오래된 키 정리
    for (const k of buckets.keys()) { if (buckets.size <= 4000) break; buckets.delete(k); }
  }
  return true;
}

/* ---------- Resend 메일 발송 ---------- */
function otpMailHtml(code, schoolName) {
  const c = String(code);
  return '' +
    '<div style="margin:0;padding:24px;background:#F4EFE0;font-family:Apple SD Gothic Neo,Malgun Gothic,sans-serif;color:#1E1A16">' +
    '<div style="max-width:440px;margin:0 auto;background:#FFFDF7;border:3px solid #2B2520;padding:24px">' +
    '<h2 style="margin:0 0 8px;font-size:20px">👾 대학점령 학교 메일 인증</h2>' +
    '<p style="margin:0 0 16px;font-size:14px;line-height:1.6">' + (schoolName ? '<b>' + schoolName + '</b> ' : '') + '학교 메일 주소 확인을 위한 인증코드입니다.</p>' +
    '<div style="font-size:34px;font-weight:800;letter-spacing:10px;padding:14px 0;text-align:center;background:#F4EFE0;border:2px dashed #2B2520">' + c + '</div>' +
    '<p style="margin:16px 0 0;font-size:13px;line-height:1.7;color:#5C5145">' +
    '· 인증코드는 <b>10분</b> 동안만 유효합니다.<br>' +
    '· 대학점령 화면에 이 6자리 코드를 입력해 주세요.<br>' +
    '· 본인이 요청하지 않았다면 이 메일을 무시하시면 됩니다.</p>' +
    '<p style="margin:18px 0 0;font-size:12px;color:#8C7F6B">대학점령 — 서울 대학 대항전 · https://univ-conquest.vercel.app</p>' +
    '</div></div>';
}

function otpMailText(code, schoolName) {
  return [
    '대학점령 학교 메일 인증코드입니다.',
    '',
    (schoolName ? schoolName + ' ' : '') + '인증코드: ' + code,
    '',
    '· 인증코드는 10분 동안만 유효합니다.',
    '· 대학점령 화면에 이 6자리 코드를 입력해 주세요.',
    '· 본인이 요청하지 않았다면 이 메일을 무시하시면 됩니다.',
    '',
    '대학점령 — 서울 대학 대항전 · https://univ-conquest.vercel.app'
  ].join('\n');
}

async function sendOtpMail(email, code, schoolName) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, error: 'RESEND_API_KEY_NOT_CONFIGURED' };
  const from = process.env.MAIL_FROM || '대학점령 <no-reply@mail.bossmargin.kr>';
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: from,
      to: [email],
      subject: '[대학점령] 학교 메일 인증코드 안내',
      html: otpMailHtml(code, schoolName),
      text: otpMailText(code, schoolName)
    })
  });
  let data = null;
  try { data = await resp.json(); } catch (e) {}
  if (!resp.ok) {
    return { ok: false, error: 'MAIL_SEND_FAILED', status: resp.status, detail: data };
  }
  return { ok: true, id: data && data.id };
}

module.exports = {
  SCHOOL_DOMAINS,
  normalizeEmail,
  matchSchool,
  isKnownSchool,
  schoolDomains,
  emailMatchesSchool,
  sign,
  unsign,
  hmac,
  parseCookies,
  isSecureReq,
  cookie,
  appendCookie,
  clearCookie,
  SESSION_COOKIE,
  OTP_COOKIE,
  STATE_COOKIE,
  CD_COOKIE,
  sessionSecret,
  otpSecret,
  readSession,
  writeSession,
  clearSession,
  json,
  readBody,
  baseOrigin,
  redirectUri,
  rateLimit,
  sendOtpMail
};
