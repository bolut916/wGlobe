-- ═══════════════════════════════════════════════════════════════════════
--  wGlobe istasyon bildirimleri (v4). Projeye uygulanmıştır; dosya kaynak kaydıdır.
--
--  Uygulamadaki "Bildir" (Çalmıyor / Uygunsuz / Telif) buraya anonim bir satır yazar. Hesap, kullanıcı kimliği
--  ya da IP adresi SAKLANMAZ. İstemci yalnız ekleyebilir: okuyamaz, değiştiremez, silemez (raporları yalnız
--  proje sahibi panelden görür). Çok bildirilen istasyonlar uygulamadaki engel listesine (STATION_BLOCK) eklenir.
--
--  Kötüye kullanım sınırları (tetikleyici):
--    - aynı istasyon için saatte en çok 30 bildirim
--    - tüm tabloya dakikada en çok 120 bildirim
--  Aşılırsa ekleme sessizce reddedilir (kod WG002); uygulama yine de istasyonu cihazda gizler.
-- ═══════════════════════════════════════════════════════════════════════

create table if not exists public.station_reports (
  id            bigint generated always as identity primary key,
  station_uuid  uuid        not null,
  reason        text        not null check (reason in ('broken', 'inappropriate', 'rights')),
  station_name  text        check (station_name is null or char_length(station_name) <= 120),
  city_id       text        check (city_id is null or char_length(city_id) <= 60),
  app_version   text        check (app_version is null or char_length(app_version) <= 40),
  created_at    timestamptz not null default now()
);
create index if not exists station_reports_station_time on public.station_reports (station_uuid, created_at desc);
create index if not exists station_reports_time on public.station_reports (created_at desc);

alter table public.station_reports enable row level security;

-- Yalnız ekleme: varsayılan yetkiler geri alınır, sütun bazında INSERT verilir (id ve created_at istemciden yazılamaz)
revoke all on public.station_reports from public, anon, authenticated;
grant insert (station_uuid, reason, station_name, city_id, app_version) on public.station_reports to anon, authenticated;

drop policy if exists "station_reports_insert_only" on public.station_reports;
create policy "station_reports_insert_only" on public.station_reports
  for insert to anon, authenticated
  with check (true);

-- Sel koruması. SECURITY DEFINER: istemcinin okuma yetkisi yok, sayım tablo sahibi olarak yapılır.
create or replace function public.wg_station_report_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  per_station int;
  per_minute  int;
begin
  perform pg_advisory_xact_lock(hashtextextended('wg_station_reports', 0));
  select count(*) into per_minute from public.station_reports where created_at > now() - interval '1 minute';
  if per_minute >= 120 then
    raise exception 'wGlobe: bildirim sınırı' using errcode = 'WG002';
  end if;
  select count(*) into per_station from public.station_reports
    where station_uuid = new.station_uuid and created_at > now() - interval '1 hour';
  if per_station >= 30 then
    raise exception 'wGlobe: bildirim sınırı' using errcode = 'WG002';
  end if;
  return new;
end; $$;
revoke all on function public.wg_station_report_limit() from public, anon, authenticated;

drop trigger if exists station_reports_limit on public.station_reports;
create trigger station_reports_limit before insert on public.station_reports
  for each row execute function public.wg_station_report_limit();
