/**
 * 학교 메일 6자리 인증코드 발송 (실서비스 — Resend 직접 발송)
 * POST /api/auth/school-otp/send  { email }
 *   1) 이메일 도메인 검증 (*.ac.kr / skku.edu·dongguk.edu·korea.edu 등)
 *   2) 카카오 로그인 세션(uc_session) 확인
 *   3) 6자리 코드 생성(10분 유효) → HMAC(OTP_SECRET) 해시를 담은 서명 토큰 쿠키(uc_otp, HttpOnly)
 *   4) Resend API 로 실제 메일 발송 (from: MAIL_FROM, 예: 대학점령 <no-reply@mail.bossmargin.kr>)
 *   응답: { ok:true, expiresIn:600, match:{ valid, schoolId, domain, wildcard } }
 * 환경변수: RESEND_API_KEY, MAIL_FROM, OTP_SECRET, SESSION_SECRET
 */
'use strict';
const crypto = require('crypto');
const A = require('../../../lib/auth.js');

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
    s: match.schoolId || null,
    d: match.domain,
    w: !!match.wildcard,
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
    match: { valid: true, schoolId: match.schoolId || null, domain: match.domain, wildcard: !!match.wildcard }
  });
};
