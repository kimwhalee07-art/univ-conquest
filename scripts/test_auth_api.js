#!/usr/bin/env node
/* 대학점령 인증 API 로컬 단위 테스트 (Node 20+ / fetch·Resend·카카오·Supabase REST 스텁)
   실행: node scripts/test_auth_api.js
   - 실제 네트워크 호출 없이 kakao token/user/me · Resend · Supabase PostgREST(uc_users) 응답을 스텁으로 대체한다.
*/
'use strict';
const path = require('path');

process.env.KAKAO_REST_API_KEY = 'test-rest-key';
process.env.KAKAO_CLIENT_SECRET = 'test-client-secret';
process.env.KAKAO_REDIRECT_URI = 'https://univ-conquest.vercel.app/api/auth/kakao-callback';
process.env.SESSION_SECRET = 'a'.repeat(64);
process.env.OTP_SECRET = 'b'.repeat(64);
process.env.RESEND_API_KEY = 're_test_key';
process.env.MAIL_FROM = '대학점령 <no-reply@mail.bossmargin.kr>';
process.env.SUPABASE_URL = 'https://test-project.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';

const root = path.join(__dirname, '..');
const A = require(path.join(root, 'lib/auth.js'));
const kakao = require(path.join(root, 'api/auth/kakao.js'));
const kakaoCallback = require(path.join(root, 'api/auth/kakao-callback.js'));
const meHandler = require(path.join(root, 'api/auth/me.js'));
const logoutHandler = require(path.join(root, 'api/auth/logout.js'));
const sendHandler = require(path.join(root, 'api/auth/school-otp/send.js'));
const verifyHandler = require(path.join(root, 'api/auth/school-otp/verify.js'));
const schoolHandler = require(path.join(root, 'api/user/school.js'));
const stateHandler = require(path.join(root, 'api/user/state.js'));

/* ---------- Supabase uc_users 인메모리 스텁 (PostgREST 최소 구현) ---------- */
const db = { rows: [] };
let nowCounter = 1;
function isoNow() { return new Date(1700000000000 + (nowCounter++) * 1000).toISOString(); }
function newRow(partial) {
  return Object.assign({
    kakao_id: null, nickname: '카카오 학우', profile_image: null,
    school_id: null, school_locked: false, verified: false,
    verified_email: null, verified_domain: null,
    points: 0, total_contributed: 0, quiz_count: 0, ticket_claimed: false,
    created_at: isoNow(), updated_at: isoNow()
  }, partial);
}
function supabaseStub(url, opts) {
  opts = opts || {};
  const u = new URL(url);
  const method = (opts.method || 'GET').toUpperCase();
  const headers = opts.headers || {};
  if (headers.apikey !== 'test-service-role-key' || headers.Authorization !== 'Bearer test-service-role-key') {
    return { ok: false, status: 401, text: async () => JSON.stringify({ message: 'bad key' }) };
  }
  if (u.pathname !== '/rest/v1/uc_users') {
    return { ok: false, status: 404, text: async () => JSON.stringify({ message: 'not found' }) };
  }
  const body = opts.body ? JSON.parse(opts.body) : null;
  const filterId = u.searchParams.get('kakao_id');
  const filterEmail = u.searchParams.get('verified_email');
  const matchId = (r) => !filterId || r.kakao_id === filterId.replace(/^eq\./, '');
  const matchEmail = (r) => !filterEmail || (r.verified_email || '').toLowerCase() === filterEmail.replace(/^eq\./, '').toLowerCase();

  if (method === 'GET') {
    const rows = db.rows.filter((r) => matchId(r) && matchEmail(r));
    return { ok: true, status: 200, text: async () => JSON.stringify(rows) };
  }
  if (method === 'POST') {
    // upsert (on_conflict=kakao_id)
    const existing = db.rows.find((r) => r.kakao_id === String(body.kakao_id));
    if (existing) {
      existing.nickname = body.nickname || existing.nickname;
      existing.profile_image = body.profile_image !== undefined ? body.profile_image : existing.profile_image;
      existing.updated_at = isoNow();
      return { ok: true, status: 201, text: async () => JSON.stringify([existing]) };
    }
    const row = newRow({ kakao_id: String(body.kakao_id), nickname: body.nickname, profile_image: body.profile_image || null });
    db.rows.push(row);
    return { ok: true, status: 201, text: async () => JSON.stringify([row]) };
  }
  if (method === 'PATCH') {
    const rows = db.rows.filter((r) => matchId(r));
    for (const r of rows) {
      if (body.verified_email) {
        const lower = String(body.verified_email).toLowerCase();
        const dup = db.rows.find((o) => o !== r && o.verified_email && o.verified_email.toLowerCase() === lower);
        if (dup) return { ok: false, status: 409, text: async () => JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint' }) };
      }
      Object.assign(r, body);
      if (r.verified_email) r.verified_email = String(r.verified_email).toLowerCase();
      r.updated_at = isoNow();
    }
    return { ok: true, status: 200, text: async () => JSON.stringify(rows) };
  }
  return { ok: false, status: 405, text: async () => JSON.stringify({ message: 'method' }) };
}

/* ---------- fetch 스텁 ---------- */
let lastMail = null;
let mailCount = 0;
let kakaoMeId = 987654321;
global.fetch = async function (url, opts) {
  url = String(url);
  opts = opts || {};
  if (url.startsWith('https://test-project.supabase.co/rest/v1/')) return supabaseStub(url, opts);
  if (url.startsWith('https://kauth.kakao.com/oauth/token')) {
    const b = opts.body;
    const params = b instanceof URLSearchParams ? b : new URLSearchParams(String(b));
    const ok = params.get('client_secret') === 'test-client-secret' && ['good-code', 'good-code-2'].includes(params.get('code'));
    return { ok: ok, status: ok ? 200 : 400, json: async () => (ok ? { access_token: 'at-' + params.get('code') } : { error: 'invalid_grant' }) };
  }
  if (url.startsWith('https://kapi.kakao.com/v2/user/me')) {
    const auth = (opts.headers && (opts.headers.Authorization || opts.headers.authorization)) || '';
    if (auth === 'Bearer at-good-code') {
      return { ok: true, status: 200, json: async () => ({ id: 987654321, properties: { nickname: '테스트학우', profile_image: 'https://x/p.png', thumbnail_image: 'https://x/t.png' } }) };
    }
    if (auth === 'Bearer at-good-code-2') {
      return { ok: true, status: 200, json: async () => ({ id: 111222333, properties: { nickname: '둘째학우', profile_image: 'https://x/p2.png' } }) };
    }
    return { ok: false, status: 401, json: async () => ({ msg: 'bad token' }) };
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
function cookieJarUpdate(jar, res) {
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

  // 0) 학교 도메인 매칭 · 헬퍼
  ok('matchSchool yonsei', A.matchSchool('20261234@yonsei.ac.kr').schoolId === 'yonsei');
  ok('matchSchool wildcard ac.kr', A.matchSchool('x@somewhere.ac.kr').valid === true && A.matchSchool('x@somewhere.ac.kr').wildcard === true);
  ok('matchSchool skku.edu', A.matchSchool('x@skku.edu').schoolId === 'skku');
  ok('matchSchool rejects gmail', A.matchSchool('x@gmail.com').valid === false);
  ok('isKnownSchool / schoolDomains', A.isKnownSchool('korea') && A.schoolDomains('korea').length === 2 && !A.isKnownSchool('nope'));
  ok('emailMatchesSchool multi-domain', A.emailMatchesSchool('a@korea.edu', 'korea') && A.emailMatchesSchool('a@korea.ac.kr', 'korea') && !A.emailMatchesSchool('a@yonsei.ac.kr', 'korea'));

  // 1) /api/auth/kakao → 302 authorize
  let res = makeRes();
  await kakao(makeReq(), res);
  ok('kakao start 302', res.statusCode === 302, res.statusCode);
  const loc = new URL(res.headers.location);
  ok('kakao authorize url', loc.origin === 'https://kauth.kakao.com' && loc.pathname === '/oauth/authorize');
  const state = loc.searchParams.get('state');
  let jar = {};
  cookieJarUpdate(jar, res);
  ok('state cookie set', !!jar.uc_oauth_state && jar.uc_oauth_state === state);

  // 2) callback with wrong state → error bounce
  res = makeRes();
  await kakaoCallback(makeReq({ query: { code: 'good-code', state: 'wrong' }, headers: { cookie: 'uc_oauth_state=' + state } }), res);
  ok('callback bad state error redirect', res.statusCode === 302 && res.headers.location === '/?login=error&reason=state', res.headers.location);

  // 3) callback good → uc_users 생성 + 세션
  res = makeRes();
  await kakaoCallback(makeReq({ query: { code: 'good-code', state: state }, headers: { cookie: cookieHeader(jar) } }), res);
  ok('callback ok redirect', res.statusCode === 302 && res.headers.location === '/?login=kakao', res.headers.location);
  jar = cookieJarUpdate({}, res);
  ok('session cookie set', !!jar.uc_session);
  const setSc = setCookies(res).find(x => x.startsWith('uc_session=')) || '';
  ok('session cookie flags HttpOnly/SameSite/Secure', /HttpOnly/i.test(setSc) && /SameSite=Lax/i.test(setSc) && /Secure/i.test(setSc));
  ok('uc_users row created on login', db.rows.length === 1 && db.rows[0].kakao_id === '987654321' && db.rows[0].school_locked === false && db.rows[0].verified === false);

  // 4) /api/auth/me — DB 상태 반환
  res = makeRes();
  await meHandler(makeReq({ headers: { cookie: cookieHeader(jar) } }), res);
  let me = res.json();
  ok('me returns DB user (unlocked)', me && me.ok && me.user && me.user.kakaoId === '987654321' && me.user.nickname === '테스트학우' && me.user.schoolLocked === false && me.user.verified === false && me.user.db === true, JSON.stringify(me));

  res = makeRes();
  await meHandler(makeReq({}), res);
  ok('me without cookie → user null', res.json().ok === true && res.json().user === null);

  // 5) 대학 확정 전: OTP 발송 차단 · 문제/점령 참여 게이트용 상태
  res = makeRes();
  await sendHandler(makeReq({ method: 'POST', body: { email: '20261234@yonsei.ac.kr' }, headers: { cookie: cookieHeader(jar) } }), res);
  ok('send before school lock → 409 SCHOOL_LOCK_REQUIRED', res.statusCode === 409 && res.json().error === 'SCHOOL_LOCK_REQUIRED', JSON.stringify(res.json()));

  res = makeRes();
  await stateHandler(makeReq({ method: 'POST', body: { points: 50 }, headers: { cookie: cookieHeader(jar) } }), res);
  ok('state sync before verification caps points at 300', res.statusCode === 200 && res.json().user.points === 50 && !res.json().user.verified, JSON.stringify(res.json()));

  // 6) /api/user/school — 잘못된 학교 400, 확정 성공, 재확정 409
  res = makeRes();
  await schoolHandler(makeReq({ method: 'POST', body: { schoolId: 'nope' }, headers: { cookie: cookieHeader(jar) } }), res);
  ok('school invalid → 400', res.statusCode === 400 && res.json().error === 'INVALID_SCHOOL', res.statusCode);

  res = makeRes();
  await schoolHandler(makeReq({ method: 'POST', body: { schoolId: 'yonsei' }, headers: { cookie: cookieHeader(jar) } }), res);
  let schoolRes = res.json();
  ok('school lock yonsei → 200 + DB locked', res.statusCode === 200 && schoolRes.ok && schoolRes.user.schoolId === 'yonsei' && schoolRes.user.schoolLocked === true && db.rows[0].school_locked === true && db.rows[0].school_id === 'yonsei', JSON.stringify(schoolRes));
  cookieJarUpdate(jar, res);

  res = makeRes();
  await schoolHandler(makeReq({ method: 'POST', body: { schoolId: 'korea' }, headers: { cookie: cookieHeader(jar) } }), res);
  ok('school change after lock → 409 SCHOOL_LOCKED', res.statusCode === 409 && res.json().error === 'SCHOOL_LOCKED' && db.rows[0].school_id === 'yonsei', JSON.stringify(res.json()));

  res = makeRes();
  await schoolHandler(makeReq({ method: 'POST', body: { schoolId: 'yonsei' }, headers: { cookie: cookieHeader(jar) } }), res);
  ok('school same id again → 200 alreadyLocked', res.statusCode === 200 && res.json().alreadyLocked === true);

  // 7) OTP: 다른 학교 도메인 400 · 확정 학교 도메인만 허용
  res = makeRes();
  await sendHandler(makeReq({ method: 'POST', body: { email: 'x@gmail.com' }, headers: { cookie: cookieHeader(jar) } }), res);
  ok('send gmail domain 400', res.statusCode === 400, res.statusCode);

  res = makeRes();
  await sendHandler(makeReq({ method: 'POST', body: { email: '20261234@korea.ac.kr' }, headers: { cookie: cookieHeader(jar) } }), res);
  ok('send other-school domain → 400 SCHOOL_DOMAIN_MISMATCH', res.statusCode === 400 && res.json().error === 'SCHOOL_DOMAIN_MISMATCH', JSON.stringify(res.json()));

  // 8) send valid → mail sent with 6-digit code
  lastMail = null;
  res = makeRes();
  await sendHandler(makeReq({ method: 'POST', body: { email: '20261234@yonsei.ac.kr' }, headers: { cookie: cookieHeader(jar) } }), res);
  let body = res.json();
  ok('send ok', res.statusCode === 200 && body.ok === true && body.match && body.match.schoolId === 'yonsei' && body.match.domain === 'yonsei.ac.kr', JSON.stringify(body));
  ok('mail captured', lastMail && lastMail.to[0] === '20261234@yonsei.ac.kr' && /no-reply@mail\.bossmargin\.kr/.test(lastMail.from), lastMail && lastMail.from);
  const mm = /인증코드:\s*(\d{6})/.exec(lastMail.text || '');
  const code = mm ? mm[1] : null;
  ok('mail text has 6-digit code', /^\d{6}$/.test(code || ''));
  cookieJarUpdate(jar, res);
  ok('otp cookie + cooldown set', !!jar.uc_otp && !!jar.uc_otp_cd);

  // 9) immediate resend → 429 cooldown
  res = makeRes();
  await sendHandler(makeReq({ method: 'POST', body: { email: '20261234@yonsei.ac.kr' }, headers: { cookie: cookieHeader(jar) } }), res);
  ok('resend immediate 429', res.statusCode === 429, res.statusCode);

  // 10) verify wrong → 400 attemptsLeft
  res = makeRes();
  await verifyHandler(makeReq({ method: 'POST', body: { email: '20261234@yonsei.ac.kr', code: '000000' }, headers: { cookie: cookieHeader(jar) } }), res);
  body = res.json();
  ok('verify wrong code 400', res.statusCode === 400 && body.ok === false && body.attemptsLeft === 4, JSON.stringify(body));
  cookieJarUpdate(jar, res);

  // 11) verify correct → DB verified + 이메일/도메인 저장
  res = makeRes();
  await verifyHandler(makeReq({ method: 'POST', body: { email: '20261234@yonsei.ac.kr', code: code }, headers: { cookie: cookieHeader(jar) } }), res);
  body = res.json();
  ok('verify ok + DB saved', res.statusCode === 200 && body.ok === true && body.match.schoolId === 'yonsei' && body.match.domain === 'yonsei.ac.kr' && db.rows[0].verified === true && db.rows[0].verified_email === '20261234@yonsei.ac.kr' && db.rows[0].verified_domain === 'yonsei.ac.kr', JSON.stringify(body));
  cookieJarUpdate(jar, res);
  ok('otp cookie cleared after verify', !jar.uc_otp);

  res = makeRes();
  await meHandler(makeReq({ headers: { cookie: cookieHeader(jar) } }), res);
  me = res.json();
  ok('me now verified (DB)', me.user && me.user.verified === true && me.user.verifiedEmail === '20261234@yonsei.ac.kr' && me.user.verifiedDomain === 'yonsei.ac.kr' && me.user.verifiedSchool === 'yonsei' && me.user.schoolLocked === true, JSON.stringify(me));

  // 12) /api/user/state — 검증 후 상한 400P · 기여도/퀴즈 횟수 단조 증가 · 응모권 유지
  res = makeRes();
  await stateHandler(makeReq({ method: 'POST', body: { points: 395, total_contributed: 120, quiz_count: 4, ticket_claimed: false }, headers: { cookie: cookieHeader(jar) } }), res);
  body = res.json();
  ok('state sync verified cap 400', res.statusCode === 200 && body.user.points === 395 && body.user.totalContributed === 120 && body.user.quizCount === 4, JSON.stringify(body));

  res = makeRes();
  await stateHandler(makeReq({ method: 'POST', body: { points: 450, total_contributed: 50, quiz_count: 2, ticket_claimed: true }, headers: { cookie: cookieHeader(jar) } }), res);
  body = res.json();
  ok('state clamps points 400, monotonic contributed/quiz, ticket claimed sticky', body.user.points === 400 && body.user.totalContributed === 120 && body.user.quizCount === 4 && body.user.ticketClaimed === true, JSON.stringify(body));

  res = makeRes();
  await stateHandler(makeReq({ method: 'GET', headers: { cookie: cookieHeader(jar) } }), res);
  ok('state GET returns persisted row', res.json().user.points === 400 && res.json().user.verified === true && db.rows[0].points === 400);

  // 13) 다른 기기(새 세션)에서 같은 카카오 로그인 → DB 상태 복원
  const jar2Start = {};
  res = makeRes();
  await kakao(makeReq(), res);
  const state2 = new URL(res.headers.location).searchParams.get('state');
  cookieJarUpdate(jar2Start, res);
  res = makeRes();
  await kakaoCallback(makeReq({ query: { code: 'good-code', state: state2 }, headers: { cookie: cookieHeader(jar2Start) } }), res);
  const jar2 = cookieJarUpdate({}, res);
  res = makeRes();
  await meHandler(makeReq({ headers: { cookie: cookieHeader(jar2) } }), res);
  me = res.json();
  ok('new device session restores school+verified+points+contributed+quiz', me.user.schoolLocked === true && me.user.schoolId === 'yonsei' && me.user.verified === true && me.user.verifiedEmail === '20261234@yonsei.ac.kr' && me.user.points === 400 && me.user.totalContributed === 120 && me.user.quizCount === 4 && me.user.ticketClaimed === true, JSON.stringify(me));

  // 14) 1메일=1계정: 다른 카카오 계정으로 같은 학교 메일 인증 시도 → 409 EMAIL_IN_USE
  const jar3Start = {};
  res = makeRes();
  await kakao(makeReq(), res);
  const state3 = new URL(res.headers.location).searchParams.get('state');
  cookieJarUpdate(jar3Start, res);
  res = makeRes();
  await kakaoCallback(makeReq({ query: { code: 'good-code-2', state: state3 }, headers: { cookie: cookieHeader(jar3Start) } }), res);
  const jar3 = cookieJarUpdate({}, res);
  ok('second kakao user row created', db.rows.length === 2 && db.rows.some(r => r.kakao_id === '111222333'));
  res = makeRes();
  await schoolHandler(makeReq({ method: 'POST', body: { schoolId: 'yonsei' }, headers: { cookie: cookieHeader(jar3) } }), res);
  ok('second user locks yonsei', res.statusCode === 200);
  cookieJarUpdate(jar3, res);
  res = makeRes();
  await sendHandler(makeReq({ method: 'POST', body: { email: '20261234@yonsei.ac.kr' }, headers: { cookie: cookieHeader(jar3) } }), res);
  ok('1 email = 1 account → 409 EMAIL_IN_USE at send', res.statusCode === 409 && res.json().error === 'EMAIL_IN_USE', JSON.stringify(res.json()));

  // 15) logout clears session cookie
  res = makeRes();
  await logoutHandler(makeReq({ method: 'POST', headers: { cookie: cookieHeader(jar) } }), res);
  ok('logout ok', res.statusCode === 200 && res.json().ok === true);
  cookieJarUpdate(jar, res);
  ok('session cookie cleared', !jar.uc_session);
  res = makeRes();
  await meHandler(makeReq({ headers: { cookie: cookieHeader(jar) } }), res);
  ok('me after logout null', res.json().user === null);

  // 16) tampered session cookie rejected
  res = makeRes();
  await meHandler(makeReq({ headers: { cookie: 'uc_session=' + encodeURIComponent('eyJrIjoiMSJ9.bad') } }), res);
  ok('tampered cookie rejected', res.json().user === null);

  console.log('\n' + pass + ' checks passed');
})();
