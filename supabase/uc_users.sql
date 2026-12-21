-- =========================================================
-- 대학점령(univ-conquest) 영구 계정 테이블
-- Supabase 프로젝트: stealth-ta-db (ref: todmjxjijkskrelkdnaz, ap-northeast-2 / Seoul)
-- 기존 stealth-ta 테이블과 충돌 없는 독립 테이블(public.uc_users).
-- RLS 활성화 + anon/authenticated 권한 회수 → Vercel 서버리스(service_role/secret key)만 접근.
-- =========================================================

create table if not exists public.uc_users (
  kakao_id text primary key,
  nickname text not null default '카카오 학우',
  profile_image text,
  school_id text,
  school_locked boolean not null default false,
  verified boolean not null default false,
  verified_email text,
  verified_domain text,
  points integer not null default 0,
  total_contributed integer not null default 0,
  quiz_count integer not null default 0,
  ticket_claimed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 1메일=1계정: verified_email 대소문자 무시 유니크 (NULL 다수 허용)
create unique index if not exists uc_users_verified_email_lower_uidx
  on public.uc_users (lower(verified_email))
  where verified_email is not null;

alter table public.uc_users enable row level security;

revoke all on table public.uc_users from anon, authenticated;
grant select, insert, update, delete on table public.uc_users to service_role;

create or replace function public.uc_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_uc_users_updated_at on public.uc_users;
create trigger trg_uc_users_updated_at
before update on public.uc_users
for each row execute function public.uc_touch_updated_at();

notify pgrst, 'reload schema';
