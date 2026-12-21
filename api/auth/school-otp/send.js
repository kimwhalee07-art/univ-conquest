/**
 * 학교 메일 6자리 인증코드 발송 (실서비스 — Resend 직접 발송)
 * POST /api/auth/school-otp/send  { email }
 *   1) 카카오 로그인 세션(uc_session) + DB(uc_users) 소속 대학 확정(school_locked) 확인
 *   2) 이메일 도메인이 확정된 소속 대학(school_id)의 SCHOOL_DOMAINS 에 속하는지 검증
 *      → 사용자가 직접 @도메인을 칠 필요 없이, 확정된 학교 도메인만 통과
 *   3) 1메일=1계정: verified_email 이 이미 다른 kakao_id 에 쓰였으면 409 EMAIL_IN_USE
 *   4) 6자리 코드 생성(10분 유효) → HMAC(OTP_SECRET) 해시 서명 쿠키(uc_otp)
 *   5) Resend API 로 실제 메일 발송
 *   응답: { ok:true, expiresIn:600, match:{ valid, schoolId, domain, wildcard:false } }
 * 환경변수: RESEND_API_KEY, MAIL_FROM, OTP_SECRET, SESSION_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 */
'use strict';
const crypto = require('crypto');
const A = require('../../../lib/auth.js');
const S = require('../../../lib/supabase.js');

const OTP_TTL_MS = 10 * 60 * 1000;      // 10분 유효
const RESEND_COOLDOWN_MS = 30 * 1000;   // 같은 메일 재요청 30초 쿨다운
const MAX_PER_HOUR_PER_EMAIL = 5;
const MAX_PER_HOUR_PER_IP = 30;

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return A.json(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED' });

  const missing = ['RESEND_API_KEY', 'MAIL_FROM', 'OTP_SECRET'].filter(function (k) { return !process.env[k]; });
  if (missing.length) {
    return A.json(res, 503, { ok: false, error: 'NOT_CONFIGURED', missing: missing });
  }

  const body = A.readBody(req);
  const email = A.normalizeEmail(body.email);
  const match = A.matchSchool(email);
  if (!match.valid) {
    return A.json(res, 400, { ok: false, error: match.reason || '학교 메일(*.ac.kr · skku.edu 등)만 인증할 수 있어요.' });
  }

  const session = A.readSession(req);
  if (!session) {
    return A.json(res, 401, { ok: false, error: '카카오 로그인 후 학교 메일을 인증할 수 있어요.' });
  }

  if (!S.isConfigured()) {
    return A.json(res, 503, { ok: false, error: 'DB_NOT_CONFIGURED', message: '서버 DB가 아직 연결되지 않았어요.' });
  }

  // DB에서 확정된 소속 대학 확인 (school_locked=true 인 school_id 기준 도메인만 허용)
  let row = null;
  try {
    row = await S.getUser(session.k);
  } catch (e) {
    console.error('[school-otp/send] uc_users read failed', e && e.status, e && e.message);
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
    const allowed = A.schoolDomains(row.school_id).map(function (d) { return '@' + d; }).join(' · ');
    return A.json(res, 400, {
      ok: false,
      error: 'SCHOOL_DOMAIN_MISMATCH',
      message: '확정된 소속 대학의 학교 메일(' + (allowed || '학교 메일') + ')만 인증할 수 있어요.'
    });
  }

  // 1메일=1계정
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
    console.error('[school-otp/send] email owner check failed', e && e.status, e && e.message);
    return A.json(res, 502, { ok: false, error: 'DB_ERROR', message: '서버 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.' });
  }

  // 쿨다운(쿠키 서명 타임스탬프) + 인메모리 레이트리밋
  const cookies = A.parseCookies(req);
  const cd = A.unsign(cookies[A.CD_COOKIE], A.otpSecret());
  const now = Date.now();
  if (cd && cd.t && now - cd.t < RESEND_COOLDOWN_MS) {
    return A.json(res, 429, {
      ok: false,
      error: '인증코드를 방금 보냈어요. ' + Math.ceil((RESEND_COOLDOWN_MS - (now - cd.t)) / 1000) + '초 후에 다시 요청해 주세요.',
      retryAfter: Math.ceil((RESEND_COOLDOWN_MS - (now - cd.t)) / 1000)
    });
  }
  const ip = String((req.headers && (req.headers['x-forwarded-for'] || '')) || '').split(',')[0].trim() || 'unknown';
  if (!A.rateLimit('send:email:' + email, 60 * 60 * 1000, MAX_PER_HOUR_PER_EMAIL) ||
      !A.rateLimit('send:ip:' + ip, 60 * 60 * 1000, MAX_PER_HOUR_PER_IP)) {
    return A.json(res, 429, { ok: false, error: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.' });
  }

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const nonce = crypto.randomBytes(12).toString('hex');
  const codeHash = crypto.createHmac('sha256', A.otpSecret()).update(email + '|' + code + '|' + nonce).digest('hex');
  const otpPayload = {
    e: email,
    s: row.school_id,
    d: match.domain,
    w: false,
    n: nonce,
    h: codeHash,
    t: 0,
    iat: now,
    exp: now + OTP_TTL_MS
  };
  const otpToken = A.sign(otpPayload, A.otpSecret());

  let mail;
  try {
    mail = await A.sendOtpMail(email, code, match.domain);
  } catch (e) {
    console.error('[school-otp/send] mail error', e && e.message);
    mail = { ok: false, error: 'MAIL_NETWORK' };
  }
  if (!mail.ok) {
    console.error('[school-otp/send] resend failed', mail.status, JSON.stringify(mail.detail || {}).slice(0, 300));
    return A.json(res, 502, { ok: false, error: '인증 메일 발송에 실패했어요. 잠시 후 다시 시도해 주세요.' });
  }

  const secure = A.isSecureReq(req);
  A.appendCookie(res, A.cookie(A.OTP_COOKIE, otpToken, { maxAge: OTP_TTL_MS / 1000, secure: secure }));
  A.appendCookie(res, A.cookie(A.CD_COOKIE, A.sign({ t: now }, A.otpSecret()), { maxAge: RESEND_COOLDOWN_MS / 1000, secure: secure }));

  return A.json(res, 200, {
    ok: true,
    expiresIn: OTP_TTL_MS / 1000,
    mailId: mail.id || null,
    match: { valid: true, schoolId: row.school_id, domain: match.domain, wildcard: false }
  });
};
