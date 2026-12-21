/**
 * 소속 대학 1회 확정 (영구 저장 · school_locked)
 * POST /api/user/school  { schoolId }
 *   - 카카오 로그인 세션 필수
 *   - school_locked=false 일 때만 확정 가능 → uc_users.school_id 저장 + school_locked=true
 *   - 이미 확정된 계정은 다른 학교로 변경 불가(409 SCHOOL_LOCKED)
 *   - 같은 학교로 다시 요청하면 현재 상태 그대로 200
 */
'use strict';
const A = require('../../lib/auth.js');
const S = require('../../lib/supabase.js');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return A.json(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED' });
  if (!S.isConfigured()) return A.json(res, 503, { ok: false, error: 'DB_NOT_CONFIGURED', message: '서버 DB가 아직 연결되지 않았어요.' });

  const session = A.readSession(req);
  if (!session) return A.json(res, 401, { ok: false, error: 'LOGIN_REQUIRED', message: '카카오 로그인 후 소속 대학을 확정할 수 있어요.' });

  const body = A.readBody(req);
  const schoolId = String(body.schoolId || '').trim();
  if (!A.isKnownSchool(schoolId)) {
    return A.json(res, 400, { ok: false, error: 'INVALID_SCHOOL', message: '목록에 있는 대학을 선택해 주세요.' });
  }

  try {
    let row = await S.getUser(session.k);
    if (!row) {
      row = await S.upsertUser({ kakao_id: String(session.k), nickname: session.n || '카카오 학우', profile_image: session.p || null });
    }

    if (row.school_locked) {
      if (row.school_id === schoolId) {
        return A.json(res, 200, { ok: true, alreadyLocked: true, user: S.rowToUser(row) });
      }
      return A.json(res, 409, {
        ok: false,
        error: 'SCHOOL_LOCKED',
        schoolId: row.school_id || null,
        message: '내 소속 대학은 이미 ' + (row.school_id || '선택한 대학') + '(으)로 고정되어 있어요. 한 번 확정한 대학은 변경할 수 없어요.',
        user: S.rowToUser(row)
      });
    }

    const updated = await S.patchUser(session.k, { school_id: schoolId, school_locked: true });
    const user = S.rowToUser(updated || Object.assign({}, row, { school_id: schoolId, school_locked: true }));

    // 세션 쿠키도 최신 상태로 갱신
    A.writeSession(req, res, {
      k: session.k,
      n: user.nickname,
      p: user.profileImage,
      v: user.verified,
      e: user.verifiedEmail,
      d: user.verifiedDomain,
      s: user.schoolId,
      sl: true
    });

    return A.json(res, 200, { ok: true, user: user });
  } catch (e) {
    console.error('[user/school] failed', e && e.status, e && e.message);
    return A.json(res, 502, { ok: false, error: 'DB_ERROR', message: '대학 확정 저장에 실패했어요. 잠시 후 다시 시도해 주세요.' });
  }
};
