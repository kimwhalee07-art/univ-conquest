/**
 * 학교 메일 6자리 인증코드 발송 — 실서비스 연동용 스텁
 * 필요한 환경변수: RESEND_API_KEY, MAIL_FROM, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 * 흐름: 이메일 도메인 검증(*.ac.kr / skku.edu 등) → 6자리 코드 생성(5분 유효)
 *      → Supabase(또는 Upstash)에 해시 저장 → Resend 로 메일 발송
 */
const ALLOWED_EXTRA = ['skku.edu', 'dongguk.edu', 'korea.edu'];
function isSchoolDomain(domain) {
  return domain.endsWith('.ac.kr') || ALLOWED_EXTRA.includes(domain);
}
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' }); return; }
  const missing = ['RESEND_API_KEY', 'MAIL_FROM', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'].filter(k => !process.env[k]);
  if (missing.length) {
    res.status(503).json({ ok: false, error: 'NOT_CONFIGURED', missing });
    return;
  }
  const email = String((req.body && req.body.email) || '').trim().toLowerCase();
  const m = /^[^\s@]+@([^\s@]+\.[^\s@]+)$/.exec(email);
  if (!m || !isSchoolDomain(m[1])) {
    res.status(400).json({ ok: false, error: '학교 메일(*.ac.kr · skku.edu 등)만 인증할 수 있어요.' });
    return;
  }
  res.status(501).json({ ok: false, error: 'NOT_IMPLEMENTED_IN_MVP', guide: 'Resend 발송 + OTP 해시 저장 로직을 연결하세요.' });
};
