/**
 * Uyku zamanlayıcısı (yerel). Web arayüzü süreyi seçer; sayma, sönüş ve durdurma burada yapılır.
 *
 * Neden yerelde: ekran kilitlenince WebView'daki sayfa askıya alınır, yerel radyo ise çalmaya devam eder. Web'deki
 * zamanlayıcı bu yüzden radyoyu kapatamazdı. iOS'ta uygulama arka plandayken JS zamanlayıcıları (setTimeout) da
 * durabildiği için asıl saat, radyo çalarken oynatıcının yaklaşık 500 ms'de bir gönderdiği durum olayıdır
 * (NativeRadio.onTick); ön planda ayrıca kısa bir zamanlayıcı çalışır. Radyo çalmıyorsa beklenecek bir şey yoktur:
 * yeniden başladığında ilk olayda süre denetlenir.
 *
 * Sönüş: son fadeMs içinde ses karesel eğriyle kısılır (kulak doğrusal kısmayı ani duyar), süre dolunca radyo durur,
 * ses düzeyi bir sonraki dinleyiş için geri gelir ve web'e 'sleep:done' gider. Kilit ekranı ve Dynamic Island'da
 * canlı kart (SleepActivity) geri sayımı gösterir.
 */
import type { NativeMessage, SleepSetMessage } from './bridge';
import type { NativeRadio } from './NativeRadio';
import { SleepActivity } from './SleepActivity';

const FG_TICK_MS = 250;

export class SleepTimer {
  private endsAt: number | null = null;
  private fadeMs = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly radio: () => NativeRadio | null,
    private readonly emit: (m: NativeMessage) => void,
  ) {}

  /** Web'den: kur, değiştir (süre uzatıldı / istasyon değişti) ya da iptal et. Hiçbir durumda fırlatmaz. */
  set(m: SleepSetMessage): void {
    if (m.endsAt === null) { this.cancel(); return; }
    const wasActive = this.endsAt !== null;
    this.endsAt = m.endsAt; this.fadeMs = m.fadeMs;
    // Süre uzatıldıysa (sönüş başlamıştı) ses geri gelir; kalan süre sönüşten kısaysa tick düzeyi yeniden kurar
    this.radio()?.setSleepLevel(1);
    this.hook();
    if (!this.timer) this.timer = setInterval(() => this.tick(), FG_TICK_MS);
    const view = { startedAt: m.startedAt, endsAt: m.endsAt, lang: m.lang, city: m.city, country: m.country, station: m.station };
    void (wasActive ? SleepActivity.update(view) : SleepActivity.show(view));
    this.tick();
  }

  /** Radyonun her durum olayında ve ön planda zamanlayıcıyla çağrılır. */
  tick(): void {
    const end = this.endsAt; if (end === null) return;
    const remain = end - Date.now();
    if (remain <= 0) { this.finish(); return; }
    if (this.fadeMs > 0 && remain <= this.fadeMs) {
      const l = remain / this.fadeMs;
      this.radio()?.setSleepLevel(l * l);
    }
  }

  /** Kullanıcı zamanlayıcıyı kapattı */
  cancel(): void {
    if (this.endsAt === null) { void SleepActivity.endAll(); return; }
    this.reset();
    this.radio()?.setSleepLevel(1);
    void SleepActivity.endAll();
  }

  destroy(): void { this.reset(); void SleepActivity.endAll(); }

  private finish(): void {
    this.reset();
    this.radio()?.stopForSleep();
    this.emit({ type: 'sleep:done' });
    void SleepActivity.finish();
  }

  private reset(): void {
    this.endsAt = null;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    const r = this.radio(); if (r && r.onTick) r.onTick = null;
  }

  /** Radyonun durum olaylarına bağlan (radyo nesnesi yeniden kurulmuş olabilir) */
  private hook(): void {
    const r = this.radio(); if (r) r.onTick = () => this.tick();
  }
}
