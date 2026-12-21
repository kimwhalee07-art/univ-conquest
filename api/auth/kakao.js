/**
 * 카카오 OAuth 시작점 (실서비스)
 * GET /api/auth/kakao
 *   → https://kauth.kakao.com/oauth/authorize 로 302 리다이렉트
 * 환경변수: KAKAO_REST_API_KEY, KAKAO_REDIRECT_URI(선택)
 * 카카오 개발자 콘솔(앱 대학점령 1703899) → 플랫폼 키 → REST API 키
 *   리다이렉트 URI 에 https://univ-conquest.vercel.app/api/auth/kakao-callback 등록됨.
 */
'use strict';
const crypto = require('crypto');
const A = require('../../lib/auth.js');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) {
    return A.json(res, 503, {
      ok: false,
      error: 'KAKAO_REST_API_KEY_NOT_CONFIGURED',
      guide: 'Vercel 환경변수 KAKAO_REST_API_KEY 를 설정해 주세요.'
    });
  }
  const state = crypto.randomBytes(16).toString('hex');
  A.appendCookie(res, A.cookie(A.STATE_COOKIE, state, { maxAge: 600, secure: A.isSecureReq(req) }));

  const params = new URLSearchParams({
    client_id: key,
    redirect_uri: A.redirectUri(req),
    response_type: 'code',
    state: state
  });
  res.statusCode = 302;
  res.setHeader('Location', 'https://kauth.kakao.com/oauth/authorize?' + params.toString());
  res.end();
};
