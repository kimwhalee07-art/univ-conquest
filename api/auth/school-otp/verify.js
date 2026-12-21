/**
 * 학교 메일 6자리 인증코드 검증 (실서비스)
 * POST /api/auth/school-otp/verify  { email, code }
 *   - uc_otp 서명 쿠키의 해시·만료(10분)·시도 횟수(최대 5회) 확인
 *   - 일치하면 uc_session 세션에 학교 메일 인증 정보 저장(verified, email, domain, schoolId)
 *   응답: { ok:true, match:{ valid:true, schoolId, domain, wildcard } }
 */
'use strict';
const crypto = require('crypto');
const A = require('../../../lib/auth.js');

const MAX_TRIES = 5;

function failCookie(req, res, payload, remainingMs) {
  const token = A.sign(payload, A.otpSecret());
  A.appendCookie(res, A.cookie(A.OTP_COOKIE, token, { maxAge: Math.max(1, Math.ceil(remainingMs / 1000)), secure: A.isSecureReq(req) }));
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return A.json(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED' });

  const body = A.readBody(req);
  const email = A.normalizeEmail(body.email);
  const code = String(body.code || '').replace(/\D/g, '');

  if (!/^\d{6}$/.test(code)) return A.json(res, 400, { ok: false, error: '6자리 코드를 입력해 주세요.' });

  const session = A.readSession(req);
  if (!session) return A.json(res, 401, { ok: false, error: '카카오 로그인 후 학교 메일을 인증할 수 있어요.' });

  const cookies = A.parseCookies(req);
  const payload = A.unsign(cookies[A.OTP_COOKIE], A.otpSecret());
  if (!payload || !payload.e || !payload.h) {
    return A.json(res, 400, { ok: false, error: '먼저 인증코드를 받아 주세요.' });
  }
  const now = Date.now();
  const remainingMs = (payload.exp || 0) - now;
  if (remainingMs <= 0) {
    A.clearCookie(res, A.OTP_COOKIE);
    return A.json(res, 400, { ok: false, error: '인증코드가 만료됐어요. 다시 받아 주세요.' });
  }
  if (payload.e !== email) {
    return A.json(res, 400, { ok: false, error: '인증코드를 요청한 메일 주소와 달라요.' });
  }
  if ((payload.t || 0) >= MAX_TRIES) {
    A.clearCookie(res, A.OTP_COOKIE);
    return A.json(res, 429, { ok: false, error: '시도 횟수를 초과했어요. 코드를 다시 받아 주세요.' });
  }

  const h = crypto.createHmac('sha256', A.otpSecret()).update(email + '|' + code + '|' + payload.n).digest('hex');
  const a = Buffer.from(h, 'hex');
  const b = Buffer.from(String(payload.h), 'hex');
  const matchOk = a.length === b.length && crypto.timingSafeEqual(a, b);

  if (!matchOk) {
    payload.t = (payload.t || 0) + 1;
    failCookie(req, res, payload, remainingMs);
    const left = MAX_TRIES - payload.t;
    return A.json(res, 400, {
      ok: false,
      error: left > 0 ? ('코드가 일치하지 않아요. (남은 시도 ' + left + '회)') : '시도 횟수를 초과했어요. 코드를 다시 받아 주세요.',
      attemptsLeft: left
    });
  }

  // 성공 → OTP 쿠키 제거, 세션에 학교 메일 인증 정보 저장
  A.clearCookie(res, A.OTP_COOKIE);
  A.writeSession(req, res, {
    k: session.k,
    n: session.n,
    p: session.p,
    v: true,
    e: payload.e,
    d: payload.d,
    s: payload.s || session.s || null
  });

  return A.json(res, 200, {
    ok: true,
    match: {
      valid: true,
      schoolId: payload.s || null,
      domain: payload.d,
      wildcard: !!payload.w
    }
  });
};
