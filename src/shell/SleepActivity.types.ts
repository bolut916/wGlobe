/** Uyku zamanlayıcısının canlı kartı (kilit ekranı + Dynamic Island) — iki platformun ortak tipi. */
export type SleepView = { startedAt: number; endsAt: number; lang: 'tr' | 'en'; city: string; country: string; station: string };

/** Live Activity'nin çizim verisi. Tarihler epoch ms; metinler cihaz dilinde gelir. */
export type SleepActivityProps = {
  start: number;
  end: number;
  city: string;
  place: string;
  station: string;
  label: string;
  doneLabel: string;
  done: boolean;
};

export const SLEEP_TEXT = {
  tr: { label: 'UYKU ZAMANLAYICISI', done: 'İyi geceler' },
  en: { label: 'SLEEP TIMER', done: 'Good night' },
} as const;

export function toActivityProps(v: SleepView, done = false): SleepActivityProps {
  const t = SLEEP_TEXT[v.lang];
  const start = Math.min(v.startedAt, v.endsAt);
  return {
    start, end: v.endsAt,
    city: v.city || 'wGlobe',
    place: v.country,
    station: v.station,
    label: t.label, doneLabel: t.done, done,
  };
}
