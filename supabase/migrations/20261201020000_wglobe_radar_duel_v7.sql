-- ═══════════════════════════════════════════════════════════════════════
--  wGlobe · Radar düello (v7). Projeye uygulanmıştır; dosya kaynak kaydıdır.
--  radar_duels: 1'e 1 canlı maç. Tüm durum makinesi 'radar' edge function'ında (sunucu otoriter); istemcinin tabloya
--  erişimi yok. Rakibin tahmini ve elin cevabı el çözülene kadar istemciye gönderilmez.
--  radar_pool: düello elleri için günlük istasyon havuzu (günün 5 yayını hariç; Günün Yayını'nı bozmasın).
-- ═══════════════════════════════════════════════════════════════════════
create table if not exists public.radar_duels (
  id          uuid primary key default gen_random_uuid(),
  code        text unique check (code is null or code ~ '^[A-Z2-9]{6}$'),   -- davet kodu (rastgele eşleşmede yok)
  mode        text not null check (mode in ('random', 'invite')),
  status      text not null check (status in ('waiting', 'active', 'done', 'abandoned')),
  v           integer not null default 0,                                  -- iyimser eşzamanlılık sürümü
  p1          jsonb not null,                                               -- { key, kind, tag, dh } (oyuncu kimliği, özetli)
  p2          jsonb,
  seen1       timestamptz not null default now(),                            -- son bağlantı (kopma = hükmen yenilgi)
  seen2       timestamptz,
  hp1         numeric(6,2) not null default 100,
  hp2         numeric(6,2) not null default 100,
  round       integer not null default -1,
  rounds      jsonb not null default '[]'::jsonb,
  winner      smallint check (winner in (0, 1, 2)),                          -- 0: berabere
  reason      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists radar_duels_queue on public.radar_duels (mode, created_at) where status = 'waiting';
create index if not exists radar_duels_p1 on public.radar_duels ((p1->>'key'), created_at desc);
create index if not exists radar_duels_p2 on public.radar_duels ((p2->>'key'), created_at desc);

create table if not exists public.radar_pool (
  day         integer primary key,
  items       jsonb not null,
  created_at  timestamptz not null default now()
);

alter table public.radar_duels enable row level security;
alter table public.radar_pool  enable row level security;
revoke all on public.radar_duels from public, anon, authenticated;
revoke all on public.radar_pool  from public, anon, authenticated;
