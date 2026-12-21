/**
 * 카카오 OAuth 콜백 (실서비스)
 * GET /api/auth/kakao-callback?code=...&state=...
 *   1) state 쿠키 검증(CSRF)
 *   2) code → https://kauth.kakao.com/oauth/token (client_secret 포함) 액세스 토큰 교환
 *   3) https://kapi.kakao.com/v2/user/me → 카카오 id·닉네임·프로필사진
 *   4) HMAC 서명 세션 쿠키(uc_session, HttpOnly) 발급 후 /?login=kakao 로 302
 * 실패 시 /?login=error&reason=... 로 302 (브라우저 플로우 유지)
 * 환경변수: KAKAO_REST_API_KEY, KAKAO_CLIENT_SECRET, KAKAO_REDIRECT_URI(선택), SESSION_SECRET
 */
'use strict';
const A = require('../../lib/auth.js');
const S = require('../../lib/supabase.js');

function bounce(res, query) {
  res.statusCode = 302;
  res.setHeader('Location', '/?' + query);
  res.end();
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.KAKAO_REST_API_KEY;
  const secret = process.env.KAKAO_CLIENT_SECRET || '';
  if (!key) return A.json(res, 503, { ok: false, error: 'KAKAO_REST_API_KEY_NOT_CONFIGURED' });

  const q = req.query || {};
  const code = q.code;
  const state = q.state;
  const cookies = A.parseCookies(req);

  if (q.error) return bounce(res, 'login=error&reason=kakao_denied');
  if (!code) return bounce(res, 'login=error&reason=missing_code');
  if (!state || !cookies[A.STATE_COOKIE] || cookies[A.STATE_COOKIE] !== state) {
    return bounce(res, 'login=error&reason=state');
  }
  A.clearCookie(res, A.STATE_COOKIE);

  let token;
  try {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: key,
      redirect_uri: A.redirectUri(req),
      code: String(code)
    });
    if (secret) body.set('client_secret', secret);
    const tokenRes = await fetch('https://kauth.kakao.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: body
    });
    token = await tokenRes.json();
    if (!tokenRes.ok || !token.access_token) {
      console.error('[kakao-callback] token exchange failed', tokenRes.status, token && (token.error || token.error_description));
      return bounce(res, 'login=error&reason=token');
    }
  } catch (e) {
    console.error('[kakao-callback] token request error', e && e.message);
    return bounce(res, 'login=error&reason=token_network');
  }

  let me;
  try {
    const meRes = await fetch('https://kapi.kakao.com/v2/user/me', {
      headers: { 'Authorization': 'Bearer ' + token.access_token }
    });
    me = await meRes.json();
    if (!meRes.ok || !me || me.id == null) {
      console.error('[kakao-callback] user/me failed', meRes.status, me && (me.msg || me.code));
      return bounce(res, 'login=error&reason=user');
    }
  } catch (e) {
    console.error('[kakao-callback] user/me error', e && e.message);
    return bounce(res, 'login=error&reason=user_network');
  }

  const kakaoId = String(me.id);
  const props = me.properties || {};
  const nickname = props.nickname || '카카오 학우';
  const profileImage = props.thumbnail_image || props.profile_image || null;

  // DB(uc_users) 조회/생성 — 다른 기기에서 같은 카카오로 로그인해도 학교·인증·포인트가 그대로 복원된다
  let row = null;
  if (S.isConfigured()) {
    try {
      row = await S.upsertUser({ kakao_id: kakaoId, nickname: nickname, profile_image: profileImage });
    } catch (e) {
      console.error('[kakao-callback] uc_users upsert failed', e && e.status, e && e.message);
    }
  }

  if (row) {
    A.writeSession(req, res, {
      k: kakaoId,
      n: nickname,
      p: profileImage,
      v: !!row.verified,
      e: row.verified_email || null,
      d: row.verified_domain || null,
      s: row.school_id || null,
      sl: !!row.school_locked
    });
    return bounce(res, 'login=kakao');
  }

  // DB 미설정/일시 오류 시: 기존과 동일하게 같은 카카오 세션이면 학교 메일 인증 정보만 이어서 유지
  const prev = A.readSession(req);
  const keep = prev && String(prev.k) === kakaoId;

  A.writeSession(req, res, {
    k: kakaoId,
    n: nickname,
    p: profileImage,
    v: keep ? !!prev.v : false,
    e: keep ? prev.e : null,
    d: keep ? prev.d : null,
    s: keep ? prev.s : null,
    sl: keep ? !!prev.sl : false
  });
  return bounce(res, 'login=kakao');
};
