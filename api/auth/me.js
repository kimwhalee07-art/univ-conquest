/**
 * 현재 로그인 세션 조회 (실서비스)
 * GET /api/auth/me
 *   → { ok:true, user:{ kakaoId, nickname, profileImage, verified, verifiedEmail, verifiedDomain, verifiedSchool } }
 *   로그인 안 됨 → { ok:true, user:null } (200)
 */
'use strict';
const A = require('../../lib/auth.js');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return A.json(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED' });
  const s = A.readSession(req);
  if (!s) return A.json(res, 200, { ok: true, user: null });
  return A.json(res, 200, {
    ok: true,
    user: {
      kakaoId: String(s.k),
      nickname: s.n || '카카오 학우',
      profileImage: s.p || null,
      verified: !!s.v,
      verifiedEmail: s.e || null,
      verifiedDomain: s.d || null,
      verifiedSchool: s.s || null
    }
  });
};
