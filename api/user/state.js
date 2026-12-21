/**
 * 게임 계정 상태 동기화 (영구 저장)
 * GET  /api/user/state → 현재 uc_users 상태
 * POST /api/user/state { points, total_contributed, quiz_count, ticket_claimed }
 *   - 카카오 로그인 세션 필수
 *   - points: 0 ~ 보유 상한(미인증 300P / 학교메일 인증 400P)으로 서버가 클램프
 *   - total_contributed · quiz_count: 감소하지 않음(max)
 *   - ticket_claimed: 한 번 사용하면 유지(verified && !ticket_claimed = 응모권 1장 보유)
 *   - verified/verified_email/school 등 인증 관련 컬럼은 이 API로 바꿀 수 없음
 */
'use strict';
const A = require('../../lib/auth.js');
const S = require('../../lib/supabase.js');

const CAP_UNVERIFIED = 300;
const CAP_VERIFIED = 400;

function clampInt(v, min, max) {
  var n = Math.floor(Number(v));
  if (!isFinite(n)) return null;
  if (n < min) n = min;
  if (n > max) n = max;
  return n;
}

async function currentUser(res, session) {
  let row = await S.getUser(session.k);
  if (!row) {
    row = await S.upsertUser({ kakao_id: String(session.k), nickname: session.n || '카카오 학우', profile_image: session.p || null });
  }
  return row;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'PATCH') {
    return A.json(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED' });
  }
  if (!S.isConfigured()) return A.json(res, 503, { ok: false, error: 'DB_NOT_CONFIGURED' });

  const session = A.readSession(req);
  if (!session) return A.json(res, 401, { ok: false, error: 'LOGIN_REQUIRED', message: '카카오 로그인 후 이용할 수 있어요.' });

  try {
    const row = await currentUser(res, session);
    if (req.method === 'GET') return A.json(res, 200, { ok: true, user: S.rowToUser(row) });

    const body = A.readBody(req);
    const patch = {};

    if (body.points !== undefined) {
      var cap = row.verified ? CAP_VERIFIED : CAP_UNVERIFIED;
      var pts = clampInt(body.points, 0, cap);
      if (pts !== null) patch.points = pts;
    }
    if (body.total_contributed !== undefined) {
      var tc = clampInt(body.total_contributed, 0, 100000000);
      if (tc !== null) patch.total_contributed = Math.max(Number(row.total_contributed) || 0, tc);
    }
    if (body.quiz_count !== undefined) {
      var qc = clampInt(body.quiz_count, 0, 100000000);
      if (qc !== null) patch.quiz_count = Math.max(Number(row.quiz_count) || 0, qc);
    }
    if (body.ticket_claimed !== undefined) {
      patch.ticket_claimed = !!row.ticket_claimed || !!body.ticket_claimed;
    }

    if (!Object.keys(patch).length) {
      return A.json(res, 400, { ok: false, error: 'NO_FIELDS', message: '동기화할 값이 없어요.' });
    }

    const updated = await S.patchUser(session.k, patch);
    return A.json(res, 200, { ok: true, user: S.rowToUser(updated || Object.assign({}, row, patch)) });
  } catch (e) {
    console.error('[user/state] failed', e && e.status, e && e.message);
    return A.json(res, 502, { ok: false, error: 'DB_ERROR', message: '상태 저장에 실패했어요. 잠시 후 다시 시도해 주세요.' });
  }
};
