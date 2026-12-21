/**
 * 학교 메일 6자리 인증코드 검증 (실서비스 — Supabase uc_users 영구 저장)
 * POST /api/auth/school-otp/verify  { email, code }
 *   - 카카오 로그인 세션 + DB 확정 소속 대학(school_locked) 필수
 *   - uc_otp 서명 쿠키의 해시·만료(10분)·시도 횟수(최대 5회) 확인
 *   - 도메인이 확정된 소속 대학의 SCHOOL_DOMAINS 에 속하는지 재검증
 *   - 1메일=1계정: verified_email 이 이미 다른 kakao_id 에 쓰였으면 409
 *   - 성공 시 uc_users 에 verified=true, verified_email, verified_domain 영구 저장 + 세션 쿠키 갱신
 *   응답: { ok:true, match:{ valid:true, schoolId, domain, wildcard:false }, user }
 */
'use strict';
const crypto = require('crypto');
const A = require('../../../lib/auth.js');
const S = require('../../../lib/supabase.js');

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

  if (!S.isConfigured()) {
    return A.json(res, 503, { ok: false, error: 'DB_NOT_CONFIGURED', message: '서버 DB가 아직 연결되지 않았어요.' });
  }

  let row = null;
  try {
    row = await S.getUser(session.k);
  } catch (e) {
    console.error('[school-otp/verify] uc_users read failed', e && e.status, e && e.message);
    return A.json(res, 502, { ok: false, error: 'DB_ERROR', message: '서버 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.' });
  }
  if (!row || !row.school_locked || !row.school_id) {
    return A.json(res, 409, {
      ok: false,
      error: 'SCHOOL_LOCK_REQUIRED',
      message: '먼저 소속 대학을 선택하고 [이 대학으로 확정]을 눌러 주세요.'
    });
  }
  if (!A.isKnownSchool(row.school_id) || !A.emailMatchesSchool(email, row.school_id)) {
    return A.json(res, 400, {
      ok: false,
      error: 'SCHOOL_DOMAIN_MISMATCH',
      message: '확정된 소속 대학의 학교 메일만 인증할 수 있어요.'
    });
  }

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
  if (String(payload.s || '') !== String(row.school_id)) {
    return A.json(res, 400, { ok: false, error: 'SCHOOL_DOMAIN_MISMATCH', message: '확정된 소속 대학의 학교 메일이 아니에요. 코드를 다시 받아 주세요.' });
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

  // 1메일=1계정 재확인 (동시 인증 레이스는 DB 유니크 인덱스가 최종 차단)
  try {
    const owner = await S.findVerifiedEmailOwner(email);
    if (owner && String(owner.kakao_id) !== String(session.k)) {
      return A.json(res, 409, {
        ok: false,
        error: 'EMAIL_IN_USE',
        message: '이미 다른 계정에 인증된 학교 메일이에요. (1개 메일 = 1개 계정)'
      });
    }
  } catch (e) {
    console.error('[school-otp/verify] email owner check failed', e && e.status, e && e.message);
    return A.json(res, 502, { ok: false, error: 'DB_ERROR', message: '서버 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.' });
  }

  let updated;
  try {
    updated = await S.patchUser(session.k, {
      verified: true,
      verified_email: email,
      verified_domain: payload.d,
      school_id: row.school_id
    });
  } catch (e) {
    const dup = e && (e.status === 409 || e.code === '23505');
    if (dup) {
      return A.json(res, 409, {
        ok: false,
        error: 'EMAIL_IN_USE',
        message: '이미 다른 계정에 인증된 학교 메일이에요. (1개 메일 = 1개 계정)'
      });
    }
    console.error('[school-otp/verify] uc_users update failed', e && e.status, e && e.message);
    return A.json(res, 502, { ok: false, error: 'DB_ERROR', message: '인증 정보를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.' });
  }

  const userRow = updated || Object.assign({}, row, { verified: true, verified_email: email, verified_domain: payload.d });

  // 성공 → OTP 쿠키 제거, 세션에 학교 메일 인증 정보 저장
  A.clearCookie(res, A.OTP_COOKIE);
  A.writeSession(req, res, {
    k: session.k,
    n: session.n,
    p: session.p,
    v: true,
    e: email,
    d: payload.d,
    s: row.school_id,
    sl: true
  });

  return A.json(res, 200, {
    ok: true,
    match: {
      valid: true,
      schoolId: row.school_id,
      domain: payload.d,
      wildcard: false
    },
    user: S.rowToUser(userRow)
  });
};
