/**
 * 카카오 OAuth 콜백 — 실서비스 연동용 스텁
 * 1) code → https://kauth.kakao.com/oauth/token 로 액세스 토큰 교환
 * 2) https://kapi.kakao.com/v2/user/me 로 사용자 정보 조회
 * 3) 세션 쿠키(HttpOnly) 발급 후 '/' 로 리다이렉트
 * 필요한 환경변수: KAKAO_REST_API_KEY, (선택) KAKAO_CLIENT_SECRET, SESSION_SECRET
 */
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.KAKAO_REST_API_KEY;
  const code = req.query && req.query.code;
  if (!key) {
    res.status(503).json({ ok: false, error: 'KAKAO_REST_API_KEY_NOT_CONFIGURED' });
    return;
  }
  if (!code) {
    res.status(400).json({ ok: false, error: 'MISSING_CODE' });
    return;
  }
  res.status(501).json({
    ok: false,
    error: 'NOT_IMPLEMENTED_IN_MVP',
    guide: '토큰 교환·세션 쿠키·Supabase users upsert 를 여기에 연결하세요. docs/EXTERNAL_KEYS.md 참고.'
  });
};
