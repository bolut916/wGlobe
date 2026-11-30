-- ═══════════════════════════════════════════════════════════════════════
--  wGlobe · Radar (v5) — "Günün Yayını" oyunu. Projeye uygulanmıştır; dosya kaynak kaydıdır.
--
--  İki tablo, ikisine de istemciden DOĞRUDAN ERİŞİM YOK (RLS açık, hiçbir politika yok, yetkiler geri alındı).
--  Tüm okuma/yazma 'radar' edge function'ı üzerinden, hizmet anahtarıyla yapılır:
--    radar_days  — her UTC günü için 5 el × 3 istasyon (asıl + 2 yedek) ve CEVAPLARI (koordinat, ad, ülke).
--                  İstemci bir elin yayın adreslerini yalnız o el başlarken, cevabı yalnız tahmin gönderildikten sonra alır.
--    radar_plays — oyuncu başına günde bir oyun. Puanı sunucu hesaplar.
--
--  Kişisel veri: e-posta ya da IP SAKLANMAZ. Misafir cihaz kimliği ve IP yalnız tuzlanmış özet (sha-256) olarak
--  tutulur; IP özeti her gün değişen tuzla alınır (günler arasında eşleştirilemez). Hesap silinirse oyunları da silinir.
-- ═══════════════════════════════════════════════════════════════════════

create table if not exists public.radar_days (
  day         integer     primary key,            -- 1970-01-01'den bu yana UTC gün sayısı
  num         integer     not null,               -- "Günün Yayını #num"
  hands       jsonb       not null,               -- [{ opts: [{ uuid, url, name, country, cc, state, lat, lng }, …3] }, …5]
  created_at  timestamptz not null default now()
);

create table if not exists public.radar_plays (
  id           uuid        primary key default gen_random_uuid(),
  day          integer     not null references public.radar_days(day) on delete cascade,
  player_key   text        not null check (char_length(player_key) <= 80),   -- 'u:<kullanıcı>' ya da 'g:<cihaz özeti>'
  user_id      uuid        references auth.users(id) on delete cascade,
  device_hash  text        not null check (char_length(device_hash) = 64),
  ip_hash      text        check (ip_hash is null or char_length(ip_hash) = 64),
  kind         text        not null check (kind in ('g', 'm')),              -- misafir / üye (sıralamada gösterilen etiket)
  tag          integer     not null check (tag between 1000 and 9999),       -- "Misafir · 4821"
  hand_at      timestamptz[] not null default '{}',                           -- her elin başladığı an (sunucu saati)
  n_done       smallint    not null default 0 check (n_done between 0 and 5),
  guesses      jsonb       not null default '[]'::jsonb,                      -- [{ lat, lng, opt, km, pts, late }]
  score        smallint    not null default 0 check (score between 0 and 100),
  km_total     integer     not null default 0,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  unique (day, player_key)
);
create index if not exists radar_plays_board on public.radar_plays (day, score desc, km_total asc, finished_at asc) where finished_at is not null;
create index if not exists radar_plays_device on public.radar_plays (day, device_hash);
create index if not exists radar_plays_ip on public.radar_plays (day, ip_hash);
create index if not exists radar_plays_player on public.radar_plays (player_key, day desc);
create index if not exists radar_plays_user on public.radar_plays (user_id) where user_id is not null;

alter table public.radar_days  enable row level security;
alter table public.radar_plays enable row level security;
revoke all on public.radar_days  from public, anon, authenticated;
revoke all on public.radar_plays from public, anon, authenticated;

-- Atomik adımlar (yalnız hizmet rolü çağırır). Aynı el iki kez başlatılamaz / iki kez tahmin edilemez:
-- koşul tutmazsa hiçbir satır değişmez, fonksiyon null döner.
create or replace function public.radar_hand_start(p_play uuid, p_i int)
returns timestamptz language plpgsql set search_path = '' as $$
declare t timestamptz;
begin
  update public.radar_plays set hand_at = hand_at || now()
    where id = p_play and n_done = p_i and coalesce(array_length(hand_at, 1), 0) = p_i and finished_at is null
    returning hand_at[p_i + 1] into t;
  if t is null then
    select hand_at[p_i + 1] into t from public.radar_plays where id = p_play and n_done = p_i;
  end if;
  return t;
end; $$;

create or replace function public.radar_guess_commit(p_play uuid, p_i int, p_guess jsonb, p_pts int, p_km int)
returns setof public.radar_plays language sql set search_path = '' as $$
  update public.radar_plays set
      guesses = guesses || jsonb_build_array(p_guess),
      n_done = p_i + 1,
      score = score + p_pts,
      km_total = km_total + p_km,
      finished_at = case when p_i = 4 then now() else null end
    where id = p_play and n_done = p_i and coalesce(array_length(hand_at, 1), 0) = p_i + 1 and finished_at is null
    returning *;
$$;

revoke all on function public.radar_hand_start(uuid, int) from public, anon, authenticated;
revoke all on function public.radar_guess_commit(uuid, int, jsonb, int, int) from public, anon, authenticated;
grant execute on function public.radar_hand_start(uuid, int) to service_role;
grant execute on function public.radar_guess_commit(uuid, int, jsonb, int, int) to service_role;
