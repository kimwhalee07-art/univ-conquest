/**
 * 학교 메일 6자리 인증코드 검증 — 실서비스 연동용 스텁
 * 흐름: 저장된 OTP 해시·만료(5분)·시도횟수(5회) 확인 → students.email_verified=true
 *      → 매칭된 학교 id 반환 → 클라이언트 user.verified / daily 5판·200P·응모권 해금
 */
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' }); return; }
  const missing = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'].filter(k => !process.env[k]);
  if (missing.length) {
    res.status(503).json({ ok: false, error: 'NOT_CONFIGURED', missing });
    return;
  }
  res.status(501).json({ ok: false, error: 'NOT_IMPLEMENTED_IN_MVP', guide: 'OTP 해시 비교·만료 검사 후 학교 매칭 결과를 반환하도록 연결하세요.' });
};
