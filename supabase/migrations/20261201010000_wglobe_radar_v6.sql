-- ═══════════════════════════════════════════════════════════════════════
--  wGlobe · Radar (v6). Projeye uygulanmıştır; dosya kaynak kaydıdır.
--  1) Puan ondalıklı (0–100,00), toplam mesafe metre: mesafe WGS84 elipsoidinde milimetre hassasiyetle ölçülür.
--  2) play_at: her elde sesin gerçekten başladığı an. Süre (45 sn) buradan ölçülür; yavaş bağlantı süre kaybettirmez.
--     İstemci bu anı geciktirerek fazladan dinleyemesin diye en geç elin başlamasından 40 sn sonrasına kısılır.
-- ═══════════════════════════════════════════════════════════════════════
alter table public.radar_plays drop constraint if exists radar_plays_score_check;
alter table public.radar_plays alter column score type numeric(5,2) using score::numeric(5,2);
alter table public.radar_plays add constraint radar_plays_score_check check (score between 0 and 100);
alter table public.radar_plays alter column km_total type bigint using km_total::bigint * 1000;   -- artık metre
alter table public.radar_plays rename column km_total to dist_m;
alter table public.radar_plays add column if not exists play_at timestamptz[] not null default '{}';
drop index if exists public.radar_plays_board;
create index radar_plays_board on public.radar_plays (day, score desc, dist_m asc, finished_at asc) where finished_at is not null;

-- Sesin başladığı anı bir kez yazar (sonraki çağrılar ilk değeri döndürür); en geç el başlangıcı + 40 sn.
create or replace function public.radar_hand_play(p_play uuid, p_i int)
returns timestamptz language plpgsql set search_path = '' as $$
declare t timestamptz;
begin
  update public.radar_plays
     set play_at[p_i + 1] = least(now(), hand_at[p_i + 1] + interval '40 seconds')
   where id = p_play and n_done = p_i and coalesce(array_length(hand_at, 1), 0) = p_i + 1 and finished_at is null
     and (coalesce(array_length(play_at, 1), 0) < p_i + 1 or play_at[p_i + 1] is null)
   returning play_at[p_i + 1] into t;
  if t is null then select play_at[p_i + 1] into t from public.radar_plays where id = p_play; end if;
  return t;
end; $$;

drop function if exists public.radar_guess_commit(uuid, int, jsonb, int, int);
create or replace function public.radar_guess_commit(p_play uuid, p_i int, p_guess jsonb, p_pts numeric, p_dist bigint)
returns setof public.radar_plays language sql set search_path = '' as $$
  update public.radar_plays set
      guesses = guesses || jsonb_build_array(p_guess),
      n_done = p_i + 1,
      score = least(100, score + p_pts),
      dist_m = dist_m + p_dist,
      finished_at = case when p_i = 4 then now() else null end
    where id = p_play and n_done = p_i and coalesce(array_length(hand_at, 1), 0) = p_i + 1 and finished_at is null
    returning *;
$$;
revoke all on function public.radar_hand_play(uuid, int) from public, anon, authenticated;
revoke all on function public.radar_guess_commit(uuid, int, jsonb, numeric, bigint) from public, anon, authenticated;
grant execute on function public.radar_hand_play(uuid, int) to service_role;
grant execute on function public.radar_guess_commit(uuid, int, jsonb, numeric, bigint) to service_role;
