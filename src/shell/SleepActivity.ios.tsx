/**
 * Uyku zamanlayıcısının canlı kartı: kilit ekranı + Dynamic Island (ActivityKit, expo-widgets → SwiftUI).
 *
 * Neden uyku zamanlayıcısı: çalan radyo zaten iOS'un kendi "Şu an çalıyor" kartında (kilit ekranı ve Dynamic
 * Island) görünür; ikinci bir kart aynı bilgiyi tekrarlardı. Uyku zamanlayıcısının ise belli bir başı ve sonu
 * vardır (Live Activity'nin tam amacı): kilitli telefonda "radyo ne zaman susacak" sorusunu yanıtlar.
 *
 * Tasarım (widget ile aynı dil: gece mavisi zemin, buz mavisi vurgu):
 *  - Kilit ekranı: solda ay (yumuşak halka içinde), ortada küçük başlık + şehir + istasyon, sağda büyük
 *    yuvarlak hatlı geri sayım. Rakamlar eşit genişlikte (monospacedDigit): sayarken yazı titremez.
 *  - Dynamic Island: kompakt solda ay, sağda geri sayım; en küçük hâlde yalnız ay; açılınca şehir, sayaç, istasyon.
 *  - Bitiş: ay "yıldızlı aya" döner, "İyi geceler" görünür, kart kısa süre sonra kendiliğinden kapanır.
 *  - Eskime (isStale): uygulama güncelleyemediyse yazılar soluklaşır; yanlış bir süre parlak görünmez.
 *
 * ÖNEMLİ: Yerleşim işlevi 'widget' yönergesiyle metne çevrilir ve widget uzantısının JS ortamında çalışır.
 * İşlev dışındaki hiçbir değişkene erişemez; renkler ve yardımcılar bu yüzden işlevin içindedir.
 */
import { HStack, Image, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  activityBackgroundTint, background, font, foregroundStyle, frame, kerning, lineLimit, monospacedDigit, multilineTextAlignment, opacity, padding, shapes,
} from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivity, type LiveActivityEnvironment, type LiveActivityFactory } from 'expo-widgets';

import { toActivityProps, type SleepActivityProps, type SleepView } from './SleepActivity.types';

const SleepLayout = (p: SleepActivityProps, env: LiveActivityEnvironment) => {
  'widget';
  const fg = '#EAF4FF', fg2 = '#E8F0FFA8', accent = '#A9D3FF', halo = '#A9D3FF29', tintBg = '#0A1428';
  const dim = env.isStale ? 0.55 : 1;
  const range = { lower: new Date(p.start), upper: new Date(p.end) };
  const symbol = p.done ? 'moon.stars.fill' : 'moon.zzz.fill';

  const moon = (size: number) => (
    <Image systemName={symbol} modifiers={[font({ size, weight: 'semibold' }), foregroundStyle(accent)]} />
  );
  // Geri sayım: SwiftUI zamanlayıcı metni kendiliğinden azalır (uygulama çalışmasa da); genişliği sabitlenir,
  // yoksa tüm satırı kaplar.
  const countdown = (size: number, width: number) => p.done
    ? <Text modifiers={[font({ size: Math.round(size * 0.62), weight: 'semibold', design: 'rounded' }), foregroundStyle(fg2), lineLimit(1), multilineTextAlignment('trailing'), frame({ width, alignment: 'trailing' })]}>{p.doneLabel}</Text>
    : <Text timerInterval={range} countsDown modifiers={[font({ size, weight: 'semibold', design: 'rounded' }), monospacedDigit(), foregroundStyle(fg), lineLimit(1), multilineTextAlignment('trailing'), frame({ width, alignment: 'trailing' })]} />;

  const eyebrow = (
    <Text modifiers={[font({ size: 10, weight: 'semibold', design: 'monospaced' }), kerning(1.1), foregroundStyle(accent), lineLimit(1)]}>{p.label}</Text>
  );
  const city = (size: number) => (
    <Text modifiers={[font({ size, weight: 'bold' }), foregroundStyle(fg), lineLimit(1)]}>{p.city}</Text>
  );
  const station = (size: number) => (
    <Text modifiers={[font({ size }), foregroundStyle(fg2), lineLimit(1)]}>{[p.station, p.place].filter((x) => !!x).join(' · ')}</Text>
  );

  return {
    banner: (
      <HStack spacing={12} modifiers={[padding({ horizontal: 16, vertical: 14 }), opacity(dim), activityBackgroundTint(tintBg)]}>
        <ZStack modifiers={[frame({ width: 46, height: 46 }), background(halo, shapes.circle())]}>
          {moon(20)}
        </ZStack>
        <VStack alignment="leading" spacing={2}>
          {eyebrow}
          {city(17)}
          {station(12.5)}
        </VStack>
        <Spacer />
        {countdown(30, 96)}
      </HStack>
    ),
    compactLeading: (
      <ZStack modifiers={[padding({ leading: 2 })]}>{moon(14)}</ZStack>
    ),
    compactTrailing: p.done
      ? <Image systemName="checkmark" modifiers={[font({ size: 12, weight: 'bold' }), foregroundStyle(accent)]} />
      : <Text timerInterval={range} countsDown modifiers={[font({ size: 14, weight: 'semibold', design: 'rounded' }), monospacedDigit(), foregroundStyle(accent), lineLimit(1), multilineTextAlignment('trailing'), frame({ width: 46, alignment: 'trailing' })]} />,
    minimal: moon(13),
    expandedLeading: (
      <HStack spacing={8} modifiers={[padding({ leading: 6, top: 4 })]}>
        <ZStack modifiers={[frame({ width: 34, height: 34 }), background(halo, shapes.circle())]}>{moon(15)}</ZStack>
        <VStack alignment="leading" spacing={0}>
          {eyebrow}
          {city(16)}
        </VStack>
      </HStack>
    ),
    expandedTrailing: (
      <ZStack modifiers={[padding({ trailing: 6, top: 4 })]}>{countdown(26, 88)}</ZStack>
    ),
    expandedBottom: (
      <HStack modifiers={[padding({ horizontal: 8, bottom: 4 })]}>
        {station(12.5)}
        <Spacer />
      </HStack>
    ),
  };
};

/** Fabrika uygulama açılırken bir kez kurulur (düzen paylaşılan depoya yazılır). */
let factory: LiveActivityFactory<SleepActivityProps> | null = null;
function getFactory() {
  if (!factory) factory = createLiveActivity<SleepActivityProps>('SleepTimer', SleepLayout);
  return factory;
}

let current: LiveActivity<SleepActivityProps> | null = null;
let lastView: SleepView | null = null;

/** Süre dolunca kart "İyi geceler" ile birkaç saniye kalır, sonra kendiliğinden kalkar (kilit ekranı gece boyu dolu kalmaz). */
const DONE_LINGER_MS = 6000;

function instances(): LiveActivity<SleepActivityProps>[] {
  try { return getFactory().getInstances(); } catch { return []; }
}

export const SleepActivity = {
  /** Zamanlayıcı kuruldu: eski kartlar kapatılır, yenisi açılır. Live Activity kapalıysa sessizce geçilir. */
  async show(v: SleepView): Promise<void> {
    lastView = v;
    await SleepActivity.endAll(true);
    try {
      // staleDate: bitişten 1 dk sonra hâlâ güncellenmediyse sistem kartı eskimiş sayar (uygulama kapatılmış olabilir)
      current = getFactory().start(toActivityProps(v), 'wglobe://', new Date(v.endsAt + 60_000));
    } catch {
      current = null;   // kullanıcı Live Activity'leri kapatmış ya da cihaz desteklemiyor
    }
  },

  /** Süre uzatıldı ya da istasyon/şehir değişti */
  async update(v: SleepView): Promise<void> {
    lastView = v;
    if (!current) { await SleepActivity.show(v); return; }
    try { await current.update(toActivityProps(v), new Date(v.endsAt + 60_000)); }
    catch { await SleepActivity.show(v); }
  },

  /** Süre doldu: kısa bir "iyi geceler" anı, sonra kart kalkar. */
  async finish(): Promise<void> {
    const a = current, v = lastView;
    current = null; lastView = null;
    if (!a) { await SleepActivity.endAll(); return; }
    try {
      const final = v ? toActivityProps(v, true) : undefined;
      await a.end({ after: new Date(Date.now() + DONE_LINGER_MS) }, final, new Date());
    } catch {
      try { await a.end('immediate'); } catch { /* zaten kapalı */ }
    }
  },

  /** Zamanlayıcı iptal edildi ya da uygulama yeniden açıldı: bu türden bütün kartlar hemen kalkar. */
  async endAll(keepLast = false): Promise<void> {
    const list = instances();
    if (!keepLast) { current = null; lastView = null; }
    await Promise.all(list.map((a) => a.end('immediate').catch(() => undefined)));
    if (keepLast) current = null;
  },
};
