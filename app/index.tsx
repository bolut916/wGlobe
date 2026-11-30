/**
 * wGlobe uygulaması: web sitesiyle aynı arayüz, yerel bir kabuğun içinde.
 *
 * Tek kaynak → iki ürün: arayüz https://wglobe.app/app/ adresinden (uygulama kanalı) gelir. Web sitesi her yayında
 * güncellenir; uygulama kanalı yalnız app-channel.txt ilerletilince değişir (bkz. .github/workflows/deploy-pages.yml).
 * Böylece web'deki bir deneme, bilerek kanala alınana kadar uygulamaya ulaşmaz.
 * Kabuk, web'in tek başına yapamadıklarını üstlenir:
 *   • Ses yerel çalar: arka planda ve kilit ekranında sürer; kilit ekranı/kulaklık tuşları çalışır (NativeRadio)
 *   • Dokunuş titreşimi (expo-haptics)
 *   • Paylaşım kartı sistemin paylaşım menüsüyle (görsel + bağlantı)
 *   • wglobe://… bağlantıları uygulamayı o şehirde açar
 */
import * as Haptics from 'expo-haptics';
import * as Linking from 'expo-linking';
import * as Notifications from 'expo-notifications';
import * as Sharing from 'expo-sharing';
import * as StoreReview from 'expo-store-review';
import * as FS from 'expo-file-system/legacy';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import { ActivityIndicator, Animated, AppState, BackHandler, Easing, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

import { NativeRadio } from '@/shell/NativeRadio';
import { configureAlarm, isAlarmResponse, setAlarm } from '@/shell/Alarm';
import { linkParams, parseWebMessage, type GlobeEvent, type HapticName, type NativeMessage, type ShareMessage, type ShortcutAction } from '@/shell/bridge';
import { ensureWidget, updateFromWeb } from '@/widgets/store';
import { Tips } from '@/shell/Tips';
import { SleepTimer } from '@/shell/Sleep';
import { SleepActivity } from '@/shell/SleepActivity';
import { takeShortcut } from '@/shell/Shortcuts';
import { deviceLang } from '@/widgets/model';
import { GlobeLayer, TouchHost, nativeGlobeAvailable, sendGlobeCommand, setGlobeHitMask } from '@/shell/NativeGlobe';

// DENEME DERLEMESİ: arayüz deneme kanalından (/beta/, beta-channel.txt) gelir; yerel küreyi bilen web orada.
// Yayına alırken app-channel.txt aynı commit'e ilerletilir ve burası yeniden '/app/' yapılır.
const SITE_URL = 'https://wglobe.app/beta/';
// Bu kabuğun yetenekleri, sayfa betiği çalışmadan önce bildirilir. Web arayüzü buna bakarak istasyon seçer:
// httpAudio/hls yoksa (eski bir derleme) yalnız https + HLS olmayan yayınlar gönderilir, böylece hiçbir istasyon sessiz kalmaz.
// Yalnız iOS: AVPlayer http'yi ATS medya istisnasıyla (app.json) ve HLS'yi çalar. Android varsayılan olarak açık metin
// (http) trafiğini engeller; orada izin verilene kadar yetenek bildirilmez.
// sleep: uyku zamanlayıcısı yerelde sayılır (ekran kilitliyken de radyoyu kapatır); web yalnız arayüzü gösterir.
// shortcuts: Siri / Kestirmeler eylemleri (wglobe://?a=…) bu kabukta tanımlı.
// nativeGlobe: küre sekmesi Apple uydu küresiyle web'in ARKASINDA yerelde çizilir (src/shell/NativeGlobe.tsx);
// web bunu görünce MapLibre'yi hiç yüklemez. Bildirmeyen eski kabuklarda web küresi aynen çalışır.
const SHELL_CAPS = Platform.OS === 'ios'
  ? `window.__wglobeShell = Object.freeze({ v: 5, httpAudio: true, hls: true, sleep: true, shortcuts: true, review: true, nativeGlobe: ${nativeGlobeAvailable} }); true;`
  : "window.__wglobeShell = Object.freeze({ v: 4, httpAudio: false, hls: false, sleep: true, shortcuts: false, review: true }); true;";
// Yalnız bu adres ağacı uygulamanın içinde açılır ve yerel köprüye mesaj gönderebilir. Düz metin karşılaştırması
// (startsWith) 'https://wglobe.app.kotu.com' gibi sahte adresleri de geçirirdi; kalıp ana makineyi kesin sınırlar.
const SITE_RE = /^https:\/\/wglobe\.app(?:[/?#]|$)/;
const isSite = (url: string | undefined): boolean => typeof url === 'string' && SITE_RE.test(url);
// Sitenin belge sayfaları (gizlilik, destek, hesap silme) uygulamanın içinde değil sistem tarayıcısında açılır:
// WebView'da açılsalar kullanıcı (iPhone'da geri tuşu olmadan) uygulamaya dönemezdi.
const DOC_RE = /\/(?:privacy|support|delete-account)\/?(?:[?#]|$)/;
// Dış bağlantılar sistemde yalnız bu şemalarla açılır (intent:, file:, tel: vb. sayfa tarafından tetiklenemez)
const EXTERNAL_RE = /^(?:https:\/\/|mailto:)/i;
const BG = '#050B18';
// Yerel ekranların metni cihaz diliyle (web arayüzüyle aynı kural: Türkçe değilse İngilizce)
const TEXT = deviceLang() === 'tr'
  ? { offTitle: 'Bağlantı yok', offBody: 'Dünyanın radyolarına ulaşmak için internet gerekiyor.', retry: 'Tekrar dene', loading: 'wGlobe yükleniyor' }
  : { offTitle: 'No connection', offBody: 'wGlobe needs the internet to reach the world’s radio stations.', retry: 'Try again', loading: 'Loading wGlobe' };
// react-native-webview 14 tür tanımında props `never`e çöküyor; bileşenin gerçek imzasıyla sarmalanır.
const NativeWebView = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebView> }>;

/** Açılış adresi: paylaşılan bir bağlantıyla gelindiyse parametreleri siteye aktar. */
function startUri(initial: string | null): string {
  const p = linkParams(initial);
  if (!p) return SITE_URL;
  return SITE_URL + '?' + Object.entries(p).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}

const ignore = () => undefined;
const impact = (style: Haptics.ImpactFeedbackStyle) => void Haptics.impactAsync(style).catch(ignore);
const notify = (type: Haptics.NotificationFeedbackType) => void Haptics.notificationAsync(type).catch(ignore);
const later = (ms: number, fn: () => void) => { setTimeout(fn, ms); };

/** Web'in titreşim dili → iOS/Android titreşim motoru. Anlamlı adlar hissin kendisini taşır. */
function haptic(p: number | number[] | HapticName): void {
  if (typeof p === 'string') {
    switch (p) {
      case 'error': notify(Haptics.NotificationFeedbackType.Error); return;
      case 'warning': notify(Haptics.NotificationFeedbackType.Warning); return;
      case 'success': notify(Haptics.NotificationFeedbackType.Success); return;
      // Yayın bağlandı: yumuşak vuruş + 70 ms sonra hafif ikinci vuruş (kalp atışı)
      case 'connect': impact(Haptics.ImpactFeedbackStyle.Soft); later(70, () => impact(Haptics.ImpactFeedbackStyle.Light)); return;
      // Şehre varış: küre yerine oturdu — sert, kısa tek vuruş
      case 'arrive': impact(Haptics.ImpactFeedbackStyle.Rigid); return;
      // Küre/rozet açıldı: başarı + iki yükselen vuruş
      case 'unlock': notify(Haptics.NotificationFeedbackType.Success); later(160, () => impact(Haptics.ImpactFeedbackStyle.Light)); later(260, () => impact(Haptics.ImpactFeedbackStyle.Medium)); return;
      case 'double': impact(Haptics.ImpactFeedbackStyle.Light); later(60, () => impact(Haptics.ImpactFeedbackStyle.Light)); return;
      default: return;
    }
  }
  // Eski dizi biçimi (güncellenmemiş sayfa): başarı sayılır
  if (Array.isArray(p)) { notify(Haptics.NotificationFeedbackType.Success); return; }
  if (p <= 6) void Haptics.selectionAsync().catch(ignore);
  else if (p <= 10) impact(Haptics.ImpactFeedbackStyle.Light);
  else impact(Haptics.ImpactFeedbackStyle.Medium);
}

/** Apple/Google'ın kendi puan penceresi. Sistem göstermemeye karar verebilir (yılda en çok 3 kez); hata yutulur. */
let reviewAskedThisRun = false;
async function requestReview(): Promise<void> {
  if (reviewAskedThisRun) return;
  reviewAskedThisRun = true;
  try {
    if (await StoreReview.isAvailableAsync() && await StoreReview.hasAction()) await StoreReview.requestReview();
  } catch { /* pencere açılamadı: sessizce geç */ }
}

async function shareCard(m: ShareMessage): Promise<void> {
  const b64 = /^data:image\/jpeg;base64,(.+)$/.exec(m.image)?.[1];
  const file = b64 && FS.cacheDirectory ? `${FS.cacheDirectory}wglobe-paylas.jpg` : null;
  if (file && b64) { try { await FS.writeAsStringAsync(file, b64, { encoding: FS.EncodingType.Base64 }); } catch { /* görselsiz paylaşılır */ } }
  if (Platform.OS === 'ios') {
    // iOS: görsel + metin + bağlantı tek paylaşım menüsünde
    await Share.share(file ? { url: file, message: `${m.text}\n${m.url}` } : { message: `${m.text}\n${m.url}` }).catch(() => undefined);
    return;
  }
  // Android: görsel paylaşılır (bağlantı kartın üstünde yazılı); görsel yoksa metin + bağlantı
  if (file && (await Sharing.isAvailableAsync().catch(() => false))) {
    await Sharing.shareAsync(file, { mimeType: 'image/jpeg', dialogTitle: m.text }).catch(() => undefined);
  } else {
    await Share.share({ message: `${m.text}\n${m.url}` }).catch(() => undefined);
  }
}

export default function WGlobeShell() {
  const insets = useSafeAreaInsets();
  const web = useRef<WebView>(null);
  const radio = useRef<NativeRadio | null>(null);
  const canGoBack = useRef(false);
  const initialUrl = Linking.useLinkingURL();
  const [uri] = useState(() => startUri(initialUrl));
  const [phase, setPhase] = useState<'loading' | 'ready' | 'offline'>('loading');
  const [reloadKey, setReloadKey] = useState(0);
  const cover = useRef(new Animated.Value(1)).current;
  const bootFallback = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (bootFallback.current) clearTimeout(bootFallback.current); }, []);

  /** Yerel → web */
  const toWeb = useCallback((msg: NativeMessage) => {
    const js = `window.wglobeNative && window.wglobeNative(${JSON.stringify(JSON.stringify(msg))}); true;`;
    web.current?.injectJavaScript(js);
  }, []);

  // Radyolu alarm: bildirime dokunulunca web güneşin doğduğu şehri çalar. Uygulama bildirimle sıfırdan açıldıysa
  // mesaj sayfa yüklenene kadar bekletilir (web tarafı ayrıca açılış animasyonunun bitmesini bekler).
  const pendingAlarm = useRef(false);
  const pageReady = useRef(false);
  useEffect(() => {
    void configureAlarm();
    const fire = () => { if (pageReady.current) toWeb({ type: 'alarm:fire' }); else pendingAlarm.current = true; };
    const sub = Notifications.addNotificationResponseReceivedListener((r) => { if (isAlarmResponse(r)) fire(); });
    void Notifications.getLastNotificationResponseAsync().then((r) => {
      // Yalnız yeni dokunuş (son 2 dk): eski bir alarm her açılışta yeniden çalmasın
      if (isAlarmResponse(r) && r && Date.now() - r.notification.date < 120000) { fire(); void Notifications.clearLastNotificationResponseAsync().catch(() => undefined); }
    }).catch(() => undefined);
    return () => sub.remove();
  }, [toWeb]);

  // Siri / Kestirmeler: kestirme bir dosya bırakıp uygulamayı öne getirir. Açılışta ve her öne gelişte birkaç kez
  // bakılır (kestirmenin yazması uygulamanın öne gelmesinden biraz sonra bitebilir). Sayfa hazır değilse bekletilir.
  const pendingShortcut = useRef<ShortcutAction | null>(null);
  useEffect(() => {
    let timers: ReturnType<typeof setTimeout>[] = [];
    const deliver = (action: ShortcutAction) => {
      if (pageReady.current) toWeb({ type: 'shortcut', action }); else pendingShortcut.current = action;
    };
    const check = () => {
      timers.forEach(clearTimeout);
      timers = [0, 700, 1600].map((ms) => setTimeout(() => { void takeShortcut().then((a) => { if (a) deliver(a); }); }, ms));
    };
    check();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') check(); });
    return () => { sub.remove(); timers.forEach(clearTimeout); };
  }, [toWeb]);

  // Geliştiriciye destek (uygulama içi bahşiş): mağaza bağlantısı ancak web ilk istediğinde kurulur
  const tips = useRef<Tips | null>(null);
  useEffect(() => {
    tips.current = new Tips(toWeb);
    return () => { tips.current?.destroy(); tips.current = null; };
  }, [toWeb]);

  // Ana ekran widget'ı: kayıt yoksa boş durumu cihaz dilinde yaz, varsa tazele (hata uygulamayı etkilemez)
  useEffect(() => { void ensureWidget(); }, []);

  useEffect(() => {
    void NativeRadio.configure();
    radio.current = new NativeRadio(toWeb);
    return () => { radio.current?.destroy(); radio.current = null; };
  }, [toWeb]);

  // Uyku zamanlayıcısı: yerelde sayar (kilitli ekranda radyo olaylarıyla), canlı kartı yönetir. Uygulama yeniden
  // açıldıysa önceki oturumdan kalmış bir kart (zamanlayıcısı artık yok) hemen kaldırılır.
  const sleep = useRef<SleepTimer | null>(null);
  useEffect(() => {
    void SleepActivity.endAll();
    sleep.current = new SleepTimer(() => radio.current, toWeb);
    return () => { sleep.current?.destroy(); sleep.current = null; };
  }, [toWeb]);

  // Uygulama açıkken gelen paylaşım bağlantısı: o şehre git
  const handled = useRef<string | null>(initialUrl);
  useEffect(() => {
    if (!initialUrl || initialUrl === handled.current) return;
    handled.current = initialUrl;
    const p = linkParams(initialUrl);
    if (p) toWeb({ type: 'link', params: p });
  }, [initialUrl, toWeb]);

  // Android geri tuşu: önce web içinde geri, sonra uygulamadan çık
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack.current) { web.current?.goBack(); return true; }
      return false;
    });
    return () => sub.remove();
  }, []);

  // Yükleme örtüsü: arayüz hazır olunca 420 ms'de söner (beyaz bir kare asla görünmez)
  useEffect(() => {
    if (phase !== 'ready') return;
    Animated.timing(cover, { toValue: 0, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [phase, cover]);

  const onMessage = useCallback((e: WebViewMessageEvent) => {
    if (!isSite(e.nativeEvent.url)) return;   // köprüye yalnız wGlobe sayfası konuşabilir
    const m = parseWebMessage(e.nativeEvent.data);
    if (!m) return;
    const r = radio.current;
    switch (m.type) {
      case 'audio:load': void r?.load(m); break;
      case 'audio:skipTo': r?.skipTo(m.loadId, m.index); break;
      case 'audio:pause': r?.pause(m.loadId); break;
      case 'audio:volume': r?.setVolume(m.v); break;
      case 'audio:art': void r?.setArtwork(m.loadId, m.artwork); break;
      case 'audio:nowplaying': r?.nowPlaying(m.loadId, m.index, m.title); break;
      case 'haptic': haptic(m.p); break;
      case 'share': void shareCard(m); break;
      case 'alarm:set': void setAlarm(m, toWeb); break;
      case 'widget:update': void updateFromWeb(m); break;
      case 'tip:load': void tips.current?.load(); break;
      case 'tip:buy': void tips.current?.buy(m.id); break;
      case 'sleep:set': sleep.current?.set(m); break;
      case 'review:request': void requestReview(); break;
      case 'boot:ready': setPhase((p) => (p === 'offline' ? p : 'ready')); break;
      case 'globe:cmd': sendGlobeCommand(m.cmd); break;
      case 'globe:mask': setGlobeHitMask(m); break;
    }
  }, [toWeb]);

  // Sayfa yeniden yüklenirken yerel küre gizlenir ve dokunuş ızgarası silinir: yeni sayfa küreyi kendisi yeniden kurar
  const resetGlobe = useCallback(() => {
    if (!nativeGlobeAvailable) return;
    sendGlobeCommand({ type: 'hide' });
    setGlobeHitMask({ type: 'globe:mask', active: false, cols: 1, rows: 1, cell: 16, bits: '0' });
  }, []);
  const onGlobeEvent = useCallback((ev: GlobeEvent) => toWeb({ type: 'globe:event', ev }), [toWeb]);

  const retry = () => { resetGlobe(); setPhase('loading'); cover.setValue(1); setReloadKey((k) => k + 1); };

  return (
    // iOS: web görünümü kenardan kenara uzanır; çentik ve ana ekran çubuğu boşluklarını sayfa kendisi
    // env(safe-area-inset-*) ile bırakır (viewport-fit=cover). Android web görünümü bu değerleri güvenilir
    // vermediği için orada boşluk kabukta kalır.
    <View style={[styles.root, Platform.OS === 'ios' ? null : { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <StatusBar style="light" />
      <GlobeLayer onEvent={onGlobeEvent} />
      <TouchHost style={styles.host}>
      <NativeWebView
        key={reloadKey}
        ref={web}
        source={{ uri }}
        style={nativeGlobeAvailable ? styles.webClear : styles.web}
        containerStyle={nativeGlobeAvailable ? styles.webClear : styles.web}
        originWhitelist={['https://*']}
        injectedJavaScriptBeforeContentLoaded={SHELL_CAPS}
        javaScriptEnabled
        domStorageEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        allowsBackForwardNavigationGestures={false}
        bounces={false}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        overScrollMode="never"
        pullToRefreshEnabled={false}
        setSupportMultipleWindows={false}
        textZoom={100}
        webviewDebuggingEnabled={__DEV__}
        onMessage={onMessage}
        onLoadStart={resetGlobe}
        onLoadEnd={() => {
          // Örtü, web açılış animasyonunu başlatınca ('boot:ready') kalkar: arada boş siyah ekran görünmez.
          // Eski bir web sürümü bu mesajı göndermezse 3,5 sn sonra yine kalkar.
          if (bootFallback.current) clearTimeout(bootFallback.current);
          bootFallback.current = setTimeout(() => setPhase((p) => (p === 'offline' ? p : 'ready')), 3500);
          pageReady.current = true;
          if (pendingAlarm.current) { pendingAlarm.current = false; setTimeout(() => toWeb({ type: 'alarm:fire' }), 600); }
          const sc = pendingShortcut.current; if (sc) { pendingShortcut.current = null; setTimeout(() => toWeb({ type: 'shortcut', action: sc }), 600); }
        }}
        // iOS bellek baskısında web içerik sürecini kapatabilir: ekran boş kalmasın, sayfa sessizce yeniden yüklenir
        onContentProcessDidTerminate={() => { pageReady.current = false; resetGlobe(); web.current?.reload(); }}
        onRenderProcessGone={() => { pageReady.current = false; resetGlobe(); setReloadKey((k) => k + 1); return true; }}
        onError={() => setPhase('offline')}
        onHttpError={(e) => { if (e.nativeEvent.statusCode >= 500 || e.nativeEvent.url.replace(/[?#].*$/, '') === SITE_URL) setPhase('offline'); }}
        onNavigationStateChange={(s) => { canGoBack.current = s.canGoBack; }}
        onShouldStartLoadWithRequest={(req) => {
          // Site içinde kal; dış bağlantılar sistem tarayıcısında açılır
          if (isSite(req.url) && DOC_RE.test(req.url)) { void Linking.openURL(req.url).catch(() => undefined); return false; }
          if (isSite(req.url) || req.url === 'about:blank') return true;
          // Gömülü çerçeveler hiçbir yere gidemez; üst sayfadan çıkan dış bağlantı sistemde açılır
          if (req.isTopFrame !== false && EXTERNAL_RE.test(req.url)) void Linking.openURL(req.url).catch(() => undefined);
          return false;
        }}
      />
      </TouchHost>
      <Animated.View pointerEvents={phase === 'ready' ? 'none' : 'auto'} style={[StyleSheet.absoluteFill, styles.cover, { opacity: cover }]}>
        <Text style={styles.logo}>w<Text style={styles.logoAccent}>Globe</Text></Text>
        {phase === 'offline' ? (
          <View style={styles.offline}>
            <Text style={styles.offTitle} accessibilityRole="header">{TEXT.offTitle}</Text>
            <Text style={styles.offBody}>{TEXT.offBody}</Text>
            <Pressable onPress={retry} style={({ pressed }) => [styles.retry, pressed && { opacity: 0.6 }]} accessibilityRole="button">
              <Text style={styles.retryText}>{TEXT.retry}</Text>
            </Pressable>
          </View>
        ) : (
          <ActivityIndicator color="#CFE5FF" style={styles.spinner} accessibilityLabel={TEXT.loading} />
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  web: { flex: 1, backgroundColor: BG },
  // Yerel küre arkada: web görünümü şeffaf (sayfa küre dışındaki ekranlarda kendi zeminini çizer)
  webClear: { flex: 1, backgroundColor: 'transparent' },
  host: { flex: 1 },
  cover: { backgroundColor: BG, alignItems: 'center', justifyContent: 'center' },
  logo: { color: '#F2F7FF', fontSize: 34, fontWeight: '800', letterSpacing: -1.5 },
  logoAccent: { color: '#A9D3FF' },
  spinner: { marginTop: 28 },
  offline: { marginTop: 28, alignItems: 'center', paddingHorizontal: 32, gap: 10 },
  offTitle: { color: '#F2F7FF', fontSize: 20, fontWeight: '700' },
  offBody: { color: 'rgba(232,240,255,0.66)', fontSize: 15, lineHeight: 21, textAlign: 'center' },
  retry: { marginTop: 14, paddingHorizontal: 28, minHeight: 48, borderRadius: 24, backgroundColor: '#DCEEFF', justifyContent: 'center' },
  retryText: { color: '#061226', fontSize: 16, fontWeight: '700' },
});
