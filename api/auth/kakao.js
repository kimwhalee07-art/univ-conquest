/**
 * 카카오 OAuth 시작점 — 실서비스 연동용 스텁
 * 환경변수: KAKAO_REST_API_KEY, KAKAO_REDIRECT_URI(선택)
 * 카카오 개발자 콘솔 > 내 애플리케이션 > 카카오 로그인 > Redirect URI 에
 * https://<도메인>/api/auth/kakao-callback 등록 필요.
 */
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) {
    res.status(503).json({
      ok: false,
      error: 'KAKAO_REST_API_KEY_NOT_CONFIGURED',
      guide: '카카오 개발자 콘솔에서 REST API 키를 발급해 Vercel 환경변수 KAKAO_REST_API_KEY 에 넣어 주세요. MVP 테스트 모드에서는 이 엔드포인트를 사용하지 않습니다.'
    });
    return;
  }
  const host = req.headers.host || 'localhost:3000';
  const redirect = process.env.KAKAO_REDIRECT_URI || `https://${host}/api/auth/kakao-callback`;
  const url = 'https://kauth.kakao.com/oauth/authorize'
    + '?client_id=' + encodeURIComponent(key)
    + '&redirect_uri=' + encodeURIComponent(redirect)
    + '&response_type=code'
    + '&scope=' + encodeURIComponent('profile_nickname,account_email');
  res.redirect(302, url);
};
