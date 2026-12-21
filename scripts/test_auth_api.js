#!/usr/bin/env node
/* 대학점령 인증 API 로컬 단위 테스트 (Node 20+ / fetch·Resend·카카오 스텁)
   실행: node scripts/test_auth_api.js
   - 실제 네트워크 호출 없이 kakao token/user/me·Resend 응답을 스텁으로 대체한다.
*/
'use strict';
const assert = require('assert');
const path = require('path');

process.env.KAKAO_REST_API_KEY = 'test-rest-key';
process.env.KAKAO_CLIENT_SECRET = 'test-client-secret';
process.env.KAKAO_REDIRECT_URI = 'https://univ-conquest.vercel.app/api/auth/kakao-callback';
process.env.SESSION_SECRET = 'a'.repeat(64);
process.env.OTP_SECRET = 'b'.repeat(64);
process.env.RESEND_API_KEY = 're_test_key';
process.env.MAIL_FROM = '대학점령 <no-reply@mail.bossmargin.kr>';

const root = path.join(__dirname, '..');
const A = require(path.join(root, 'lib/auth.js'));
const kakao = require(path.join(root, 'api/auth/kakao.js'));
const kakaoCallback = require(path.join(root, 'api/auth/kakao-callback.js'));
const meHandler = require(path.join(root, 'api/auth/me.js'));
const logoutHandler = require(path.join(root, 'api/auth/logout.js'));
const sendHandler = require(path.join(root, 'api/auth/school-otp/send.js'));
const verifyHandler = require(path.join(root, 'api/auth/school-otp/verify.js'));

/* ---------- fetch 스텁 ---------- */
let lastMail = null;
let mailCount = 0;
global.fetch = async function (url, opts) {
  url = String(url);
  opts = opts || {};
  if (url.startsWith('https://kauth.kakao.com/oauth/token')) {
    const b = opts.body;
    const params = b instanceof URLSearchParams ? b : new URLSearchParams(String(b));
    const ok = params.get('client_secret') === 'test-client-secret' && params.get('code') === 'good-code';
    return { ok: ok, status: ok ? 200 : 400, json: async () => (ok ? { access_token: 'at-123', token_type: 'bearer' } : { error: 'invalid_grant' }) };
  }
  if (url.startsWith('https://kapi.kakao.com/v2/user/me')) {
    const auth = (opts.headers && (opts.headers.Authorization || opts.headers.authorization)) || '';
    if (auth !== 'Bearer at-123') return { ok: false, status: 401, json: async () => ({ msg: 'bad token' }) };
    return { ok: true, status: 200, json: async () => ({ id: 987654321, properties: { nickname: '테스트학우', profile_image: 'https://x/p.png', thumbnail_image: 'https://x/t.png' } }) };
  }
  if (url.startsWith('https://api.resend.com/emails')) {
    mailCount++;
    lastMail = JSON.parse(opts.body);
    return { ok: true, status: 200, json: async () => ({ id: 'mail_' + mailCount }) };
  }
  throw new Error('unexpected fetch: ' + url);
};

/* ---------- req/res 목 ---------- */
function makeReq(opts) {
  opts = opts || {};
  return {
    method: opts.method || 'GET',
    query: opts.query || {},
    body: opts.body,
    headers: Object.assign({ host: 'univ-conquest.vercel.app', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'univ-conquest.vercel.app' }, opts.headers || {})
  };
}
function makeRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    body: null,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    getHeader(k) { return headers[k.toLowerCase()]; },
    end(b) { this.body = b == null ? '' : String(b); },
    json() { try { return JSON.parse(this.body); } catch (e) { return null; } }
  };
}
function setCookies(res) {
  const sc = res.headers['set-cookie'];
  if (!sc) return [];
  return Array.isArray(sc) ? sc : [sc];
}
function cookieJarUpdate(jar, res, req) {
  for (const line of setCookies(res)) {
    const first = line.split(';')[0];
    const i = first.indexOf('=');
    const k = first.slice(0, i).trim();
    const v = first.slice(i + 1).trim();
    if (!v || /Max-Age=0/i.test(line)) delete jar[k]; else jar[k] = v;
  }
  return jar;
}
function cookieHeader(jar) { return Object.keys(jar).map(k => k + '=' + jar[k]).join('; '); }

/* ---------- 테스트 ---------- */
(async function main() {
  let pass = 0;
  function ok(name, cond, extra) {
    if (!cond) { console.error('FAIL:', name, extra === undefined ? '' : extra); process.exitCode = 1; }
    else { pass++; console.log('ok  -', name); }
  }

  // 0) 학교 도메인 매칭
  ok('matchSchool yonsei', A.matchSchool('20261234@yonsei.ac.kr').schoolId === 'yonsei');
  ok('matchSchool wildcard ac.kr', A.matchSchool('x@somewhere.ac.kr').valid === true && A.matchSchool('x@somewhere.ac.kr').wildcard === true);
  ok('matchSchool skku.edu', A.matchSchool('x@skku.edu').schoolId === 'skku');
  ok('matchSchool rejects gmail', A.matchSchool('x@gmail.com').valid === false);

  // 1) /api/auth/kakao → 302 authorize
  let res = makeRes();
  await kakao(makeReq(), res);
  ok('kakao start 302', res.statusCode === 302, res.statusCode);
  const loc = new URL(res.headers.location);
  ok('kakao authorize url', loc.origin === 'https://kauth.kakao.com' && loc.pathname === '/oauth/authorize');
  ok('kakao authorize params', loc.searchParams.get('client_id') === 'test-rest-key' && loc.searchParams.get('redirect_uri') === process.env.KAKAO_REDIRECT_URI && loc.searchParams.get('response_type') === 'code' && !!loc.searchParams.get('state'));
  const state = loc.searchParams.get('state');
  let jar = {};
  cookieJarUpdate(jar, res);
  ok('state cookie set', !!jar.uc_oauth_state && jar.uc_oauth_state === state);

  // 2) callback with wrong state → error bounce
  res = makeRes();
  await kakaoCallback(makeReq({ query: { code: 'good-code', state: 'wrong' }, headers: { cookie: 'uc_oauth_state=' + state } }), res);
  ok('callback bad state error redirect', res.statusCode === 302 && res.headers.location === '/?login=error&reason=state', res.headers.location);

  // 3) callback good → session
  res = makeRes();
  await kakaoCallback(makeReq({ query: { code: 'good-code', state: state }, headers: { cookie: cookieHeader(jar) } }), res);
  ok('callback ok redirect', res.statusCode === 302 && res.headers.location === '/?login=kakao', res.headers.location);
  jar = cookieJarUpdate({}, res);
  ok('session cookie set', !!jar.uc_session);
  const setSc = setCookies(res).find(x => x.startsWith('uc_session=')) || '';
  ok('session cookie flags HttpOnly/SameSite/Secure', /HttpOnly/i.test(setSc) && /SameSite=Lax/i.test(setSc) && /Secure/i.test(setSc));

  // 4) /api/auth/me
  res = makeRes();
  await meHandler(makeReq({ headers: { cookie: cookieHeader(jar) } }), res);
  let me = res.json();
  ok('me returns user', me && me.ok && me.user && me.user.kakaoId === '987654321' && me.user.nickname === '테스트학우' && me.user.verified === false, JSON.stringify(me));

  res = makeRes();
  await meHandler(makeReq({}), res);
  ok('me without cookie → user null', res.json().ok === true && res.json().user === null);

  // 5) send without session → 401
  res = makeRes();
  await sendHandler(makeReq({ method: 'POST', body: { email: 'test@yonsei.ac.kr' } }), res);
  ok('send without session 401', res.statusCode === 401, res.statusCode);

  // 6) send invalid domain → 400
  res = makeRes();
  await sendHandler(makeReq({ method: 'POST', body: { email: 'x@gmail.com' }, headers: { cookie: cookieHeader(jar) } }), res);
  ok('send gmail domain 400', res.statusCode === 400, res.statusCode);

  // 7) send valid → mail sent with 6-digit code
  lastMail = null;
  res = makeRes();
  await sendHandler(makeReq({ method: 'POST', body: { email: '20261234@yonsei.ac.kr' }, headers: { cookie: cookieHeader(jar) } }), res);
  let body = res.json();
  ok('send ok', res.statusCode === 200 && body.ok === true && body.match && body.match.schoolId === 'yonsei' && body.match.domain === 'yonsei.ac.kr', JSON.stringify(body));
  ok('mail captured', lastMail && lastMail.to[0] === '20261234@yonsei.ac.kr' && /no-reply@mail\.bossmargin\.kr/.test(lastMail.from), lastMail && lastMail.from);
  const mm = /인증코드:\s*(\d{6})/.exec(lastMail.text || '');
  const code = mm ? mm[1] : null;
  ok('mail text has 6-digit code', /^\d{6}$/.test(code || ''), lastMail && lastMail.text.slice(0, 200));
  ok('mail html has same code', !!code && lastMail.html.indexOf('>' + code + '<') >= 0);
  cookieJarUpdate(jar, res);
  ok('otp cookie + cooldown set', !!jar.uc_otp && !!jar.uc_otp_cd);

  // 8) immediate resend → 429 cooldown
  res = makeRes();
  await sendHandler(makeReq({ method: 'POST', body: { email: '20261234@yonsei.ac.kr' }, headers: { cookie: cookieHeader(jar) } }), res);
  ok('resend immediate 429', res.statusCode === 429, res.statusCode);

  // 9) verify wrong code → 400 attemptsLeft
  res = makeRes();
  await verifyHandler(makeReq({ method: 'POST', body: { email: '20261234@yonsei.ac.kr', code: '000000' }, headers: { cookie: cookieHeader(jar) } }), res);
  body = res.json();
  ok('verify wrong code 400', res.statusCode === 400 && body.ok === false && body.attemptsLeft === 4, JSON.stringify(body));
  cookieJarUpdate(jar, res);

  // 10) verify correct code → ok + session verified
  res = makeRes();
  await verifyHandler(makeReq({ method: 'POST', body: { email: '20261234@yonsei.ac.kr', code: code }, headers: { cookie: cookieHeader(jar) } }), res);
  body = res.json();
  ok('verify ok', res.statusCode === 200 && body.ok === true && body.match.schoolId === 'yonsei' && body.match.domain === 'yonsei.ac.kr', JSON.stringify(body));
  cookieJarUpdate(jar, res);
  ok('otp cookie cleared after verify', !jar.uc_otp);

  res = makeRes();
  await meHandler(makeReq({ headers: { cookie: cookieHeader(jar) } }), res);
  me = res.json();
  ok('me now verified', me.user && me.user.verified === true && me.user.verifiedEmail === '20261234@yonsei.ac.kr' && me.user.verifiedDomain === 'yonsei.ac.kr' && me.user.verifiedSchool === 'yonsei', JSON.stringify(me));

  // 11) logout clears session cookie
  res = makeRes();
  await logoutHandler(makeReq({ method: 'POST', headers: { cookie: cookieHeader(jar) } }), res);
  ok('logout ok', res.statusCode === 200 && res.json().ok === true);
  cookieJarUpdate(jar, res);
  ok('session cookie cleared', !jar.uc_session);
  res = makeRes();
  await meHandler(makeReq({ headers: { cookie: cookieHeader(jar) } }), res);
  ok('me after logout null', res.json().user === null);

  // 12) tampered session cookie rejected
  res = makeRes();
  await meHandler(makeReq({ headers: { cookie: 'uc_session=' + encodeURIComponent('eyJrIjoiMSJ9.bad') } }), res);
  ok('tampered cookie rejected', res.json().user === null);

  console.log('\n' + pass + ' checks passed');
})();
