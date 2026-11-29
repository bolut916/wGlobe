/**
 * Yerel radyo: web arayüzünün istasyon sırası, kilit ekranına bağlı bir yerel çalma listesi olur.
 *
 * - Uygulama arka plandayken ve ekran kilitliyken çalmaya devam eder.
 * - Kilit ekranı / Denetim Merkezi / kulaklık tuşları: oynat-duraklat; ileri-geri web'e iletilir ('remote'),
 *   web de sitedeki gibi dünyanın başka bir yerine (ya da bir önceki yere) gider.
 * - Bir istasyon 9 sn içinde çalmaya başlamazsa sıradakine geçilir; hepsi düşerse web'e bildirilir.
 * - Her durum değişikliği (çalıyor / tamponda / sıra değişti) web'e 'audio:state' olarak gider.
 */
import { createAudioPlaylist, setAudioModeAsync, type AudioPlaylist, type AudioPlaylistStatus } from 'expo-audio';
import * as FS from 'expo-file-system/legacy';

import type { AudioLoadMessage, AudioStateMessage, NativeMessage, Track } from './bridge';

const START_TIMEOUT_MS = 9000;
const RESUME_RELOAD_MS = 30000;   // uzun duraklatmadan sonra canlı yayın baştan bağlanır (bayat tampon çalmasın)
const NATURAL_END_MS = 1500;      // yayın kendiliğinden bittiyse (iOS didJustFinish) sıradaki istasyona geçiş tuş sayılmaz

type Sub = { remove: () => void };

export class NativeRadio {
  private pl: AudioPlaylist | null = null;
  private subs: Sub[] = [];
  private loadId = 0;
  private tracks: Track[] = [];
  private artist = '';
  private album = 'wGlobe';
  private artworkUrl: string | undefined;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private tried = 0;
  private lastSent = '';
  private pausedAt = 0;
  private everPlayed = false;
  /** Bizim istediğimiz parça değişimi (yükleme, web'in skipTo'su, bekçi). Bunun dışındaki değişim kilit ekranı tuşudur. */
  private expect: number | null = null;
  private expectAt = 0;
  private finishedAt = 0;
  /** Şu an çalan şarkı (web'den): yalnız aynı parça (istasyon) çalarken kilit ekranında başlık olur */
  private now: { index: number; title: string } | null = null;
  /** Ses: web çarpanı × uyku sönüşü */
  private base = 1;
  private sleepLevel = 1;
  /** Çalarken her durum olayında (≈500 ms, ekran kilitliyken de) çağrılır: uyku zamanlayıcısının saati */
  onTick: (() => void) | null = null;

  constructor(private readonly emit: (msg: NativeMessage) => void) {}

  static async configure(): Promise<void> {
    try {
      await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
    } catch {
      // Ses modu ayarlanamazsa çalma yine de denenir (yalnız arka plan/kilit ekranı etkilenir).
    }
  }

  async load(msg: AudioLoadMessage): Promise<void> {
    this.destroy();
    if (!msg.tracks.length) { this.send({ failed: true }); return; }
    this.loadId = msg.loadId;
    this.tracks = msg.tracks;
    this.artist = msg.meta.artist;
    this.album = msg.meta.album || 'wGlobe';
    this.artworkUrl = await saveArtwork(msg.meta.artwork, msg.loadId);
    this.tried = 0; this.everPlayed = false;
    // loop 'all': listenin başında/sonunda da ileri-geri tuşu her zaman bir parça değişimi üretir (tuş yakalanabilsin)
    const pl = createAudioPlaylist({ sources: msg.tracks.map((t) => ({ uri: t.url })), loop: 'all', updateInterval: 500 });
    this.pl = pl;
    this.applyVolume();
    this.subs.push(
      pl.addListener('playlistStatusUpdate', (s: AudioPlaylistStatus) => this.onStatus(s)),
      pl.addListener('trackChanged', (d: { previousIndex: number; currentIndex: number }) => this.onTrack(d.previousIndex, d.currentIndex)),
    );
    const index = clampIndex(msg.index, msg.tracks.length);
    this.expect = index; this.expectAt = Date.now(); pl.skipTo(index);
    pl.play();
    pl.setActiveForLockScreen(true, this.metadata(index), { showNextTrack: true, showPreviousTrack: true, isLiveStream: true });
    this.arm();
  }

  /** Web'deki oynat/sonraki/önceki: aynı istasyon kısa süre duraklatıldıysa kaldığı yerden, değilse yeniden bağlanır. */
  skipTo(loadId: number, index: number): void {
    const pl = this.pl; if (!pl || loadId !== this.loadId) return;
    const i = clampIndex(index, this.tracks.length);
    const resume = i === pl.currentIndex && this.pausedAt && Date.now() - this.pausedAt < RESUME_RELOAD_MS;
    if (!resume) { this.expect = i; this.expectAt = Date.now(); pl.skipTo(i); }
    pl.play(); this.pausedAt = 0; this.tried = 0;
    this.arm();
  }

  pause(loadId?: number): void {
    const pl = this.pl; if (!pl || (loadId !== undefined && loadId !== this.loadId)) return;
    this.disarm(); pl.pause(); this.pausedAt = Date.now();
  }

  /** Kilit ekranı kapağı sonradan gelir (web onu küre görüntüsünden çizer) */
  async setArtwork(loadId: number, dataUrl: string): Promise<void> {
    if (loadId !== this.loadId || !this.pl) return;
    const uri = await saveArtwork(dataUrl, loadId);
    if (!uri || loadId !== this.loadId || !this.pl) return;
    this.artworkUrl = uri;
    try { this.pl.updateLockScreenMetadata(this.metadata(this.pl.currentIndex)); } catch { /* kilit ekranı kapalı */ }
  }

  /** Web, yayının ICY başlığından şarkıyı okudu (ya da şarkı bilgisi bitti: null) */
  nowPlaying(loadId: number, index: number, title: string | null): void {
    const pl = this.pl; if (!pl || loadId !== this.loadId) return;
    const t = title && title.trim() ? title.trim().slice(0, 300) : null;
    this.now = t ? { index, title: t } : null;
    try { pl.updateLockScreenMetadata(this.metadata(pl.currentIndex)); } catch { /* kilit ekranı kapalı */ }
  }

  /** Web'in ses çarpanı (eski kabukta uyku sönüşü de buradan gelir) */
  setVolume(v: number): void { this.base = clamp01(v); this.applyVolume(); }

  /** Yerel uyku zamanlayıcısının sönüşü (0–1). Web çarpanıyla çarpılır; ikisi birbirini ezmez. */
  setSleepLevel(level: number): void { this.sleepLevel = clamp01(level); this.applyVolume(); }

  /** Uyku zamanlayıcısı süresi doldu: radyo durur, ses bir sonraki dinleyiş için eski düzeyine döner. */
  stopForSleep(): void {
    this.pause();
    this.sleepLevel = 1; this.applyVolume();
  }

  private applyVolume(): void { if (this.pl) { try { this.pl.volume = this.base * this.sleepLevel; } catch { /* yok edilmiş */ } } }

  destroy(): void {
    this.disarm();
    this.subs.forEach((s) => s.remove()); this.subs = [];
    if (this.pl) {
      try { this.pl.clearLockScreenControls(); } catch { /* zaten temiz */ }
      try { this.pl.pause(); this.pl.destroy(); } catch { /* yok edilmiş */ }
    }
    this.pl = null; this.lastSent = ''; this.expect = null; this.finishedAt = 0; this.now = null;
  }

  private metadata(index: number) {
    const t = this.tracks[index];
    // Şarkı biliniyorsa: başlık = şarkı, alt satır = istasyon · şehir · ülke
    if (t && this.now && this.now.index === index) return { title: this.now.title, artist: `${t.title} · ${this.artist}`, albumTitle: this.album, artworkUrl: this.artworkUrl };
    return { title: t ? t.title : 'wGlobe', artist: this.artist, albumTitle: this.album, artworkUrl: this.artworkUrl };
  }

  private onTrack(previous: number, index: number): void {
    const pl = this.pl; if (!pl) return;
    const ours = this.expect !== null && this.expect === index && Date.now() - this.expectAt < 4000;
    this.expect = null;
    const natural = Date.now() - this.finishedAt < NATURAL_END_MS;
    if (!ours && !natural && this.tracks.length > 1 && previous !== index) {
      // Kilit ekranı / kulaklık tuşu: eski yerin sıradaki istasyonu duyulmasın; web yeni yeri yükler
      const n = this.tracks.length, action = (previous + 1) % n === index ? 'next' : 'prev';
      this.disarm(); try { pl.pause(); } catch { /* yok edilmiş */ }
      this.emit({ type: 'remote', action });
      return;
    }
    try { pl.updateLockScreenMetadata(this.metadata(index)); } catch { /* kilit ekranı kapalı */ }
    this.arm();
    this.report(pl.currentStatus);
  }

  private onStatus(s: AudioPlaylistStatus): void {
    try { this.onTick?.(); } catch { /* zamanlayıcı hatası radyoyu etkilemez */ }
    if (s.didJustFinish) this.finishedAt = Date.now();
    if (s.playing && !s.isBuffering) { this.disarm(); this.tried = 0; this.everPlayed = true; this.pausedAt = 0; }
    else if (!s.playing && this.everPlayed && !this.watchdog && !this.pausedAt) this.pausedAt = Date.now();   // kilit ekranından duraklatıldı
    this.report(s);
  }

  private report(s: AudioPlaylistStatus): void {
    this.send({ index: s.currentIndex, playing: s.playing && !s.isBuffering, buffering: s.isBuffering || (s.playing && !s.isLoaded) });
  }

  private send(part: Partial<AudioStateMessage>): void {
    const msg: AudioStateMessage = { type: 'audio:state', loadId: this.loadId, index: part.index ?? 0, playing: !!part.playing, buffering: !!part.buffering, failed: !!part.failed };
    const key = JSON.stringify(msg);
    if (key === this.lastSent) return;
    this.lastSent = key; this.emit(msg);
  }

  /** Bekçi: istasyon 9 sn'de çalmazsa sıradakine; hepsi denendiyse 'failed' */
  private arm(): void {
    this.disarm();
    this.watchdog = setTimeout(() => {
      this.watchdog = null;
      const pl = this.pl; if (!pl) return;
      const s = pl.currentStatus;
      if (s.playing && !s.isBuffering) return;
      this.tried += 1;
      if (this.tried >= this.tracks.length) { pl.pause(); this.send({ index: s.currentIndex, failed: true }); return; }
      this.expect = (s.currentIndex + 1) % this.tracks.length; this.expectAt = Date.now(); pl.skipTo(this.expect); pl.play();
      this.arm();
    }, START_TIMEOUT_MS);
  }

  private disarm(): void { if (this.watchdog) { clearTimeout(this.watchdog); this.watchdog = null; } }
}

function clamp01(v: number): number { return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1; }
function clampIndex(i: number, n: number): number { return Number.isInteger(i) && i >= 0 && i < n ? i : 0; }

const ARTWORK_MAX = 1_500_000;

/** Kilit ekranı kapağı: web'in gönderdiği küre görüntüsü önbellekte bir dosyaya yazılır. */
async function saveArtwork(dataUrl: string | null | undefined, id: number): Promise<string | undefined> {
  if (!dataUrl || !FS.cacheDirectory) return undefined;
  // Yalnız küçük bir JPEG/PNG kabul edilir (kapak ~40 KB): bozuk ya da dev veri diske yazılmaz.
  if (dataUrl.length > ARTWORK_MAX) return undefined;
  const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!m || !m[2]) return undefined;
  const slot = Number.isInteger(id) ? Math.abs(id) % 4 : 0;
  const uri = `${FS.cacheDirectory}wglobe-kapak-${slot}.${m[1] === 'png' ? 'png' : 'jpg'}`;
  try { await FS.writeAsStringAsync(uri, m[2], { encoding: FS.EncodingType.Base64 }); return uri; } catch { return undefined; }
}
