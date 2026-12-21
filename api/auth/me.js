/**
 * 현재 로그인 세션 조회 (실서비스 — Supabase uc_users 영구 저장 기반)
 * GET /api/auth/me
 *   → { ok:true, user:{ kakaoId, nickname, profileImage, schoolId, schoolLocked,
 *                       verified, verifiedEmail, verifiedDomain, verifiedSchool,
 *                       points, totalContributed, quizCount, ticketClaimed, db:true } }
 *   로그인 안 됨 → { ok:true, user:null } (200)
 *   DB 미설정/일시 오류 → 세션 쿠키 정보 기반 폴백(user.db=false)
 */
'use strict';
const A = require('../../lib/auth.js');
const S = require('../../lib/supabase.js');

function sessionFallback(s) {
  return {
    kakaoId: String(s.k),
    nickname: s.n || '카카오 학우',
    profileImage: s.p || null,
    schoolId: s.s || null,
    schoolLocked: !!s.sl,
    verified: !!s.v,
    verifiedEmail: s.e || null,
    verifiedDomain: s.d || null,
    verifiedSchool: s.v ? (s.s || null) : null,
    points: 0,
    totalContributed: 0,
    quizCount: 0,
    ticketClaimed: false,
    db: false
  };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return A.json(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED' });
  const s = A.readSession(req);
  if (!s) return A.json(res, 200, { ok: true, user: null });

  if (S.isConfigured()) {
    try {
      let row = await S.getUser(s.k);
      if (!row) {
        // 세션만 있고 DB 행이 없는 레거시 세션 → 행 생성
        row = await S.upsertUser({ kakao_id: String(s.k), nickname: s.n || '카카오 학우', profile_image: s.p || null });
      }
      if (row) return A.json(res, 200, { ok: true, user: S.rowToUser(row) });
    } catch (e) {
      console.error('[auth/me] uc_users read failed', e && e.status, e && e.message);
    }
  }
  return A.json(res, 200, { ok: true, user: sessionFallback(s) });
};
