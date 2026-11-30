/**
 * Yerel küre (yalnız iOS): Apple Haritalar uydu küresi web arayüzünün ARKASINDA çizilir (modules/wglobe-globe).
 *
 *   <GlobeLayer/>                  ← tam ekran küre
 *   <TouchHost><WebView/></…>      ← şeffaf web arayüzü; boş alana düşen dokunuş küreye geçer
 *
 * Web ↔ küre konuşması köprüden geçer: web 'globe:cmd' gönderir (şehre uç, kadraj, seçili şehir…), küre olayları
 * ('tap', 'user', 'ready'…) 'globe:event' olarak web'e döner. Yerel modül yoksa (Android, eski derleme) hiçbiri
 * yüklenmez ve web kendi MapLibre küresini kullanır.
 */
import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { ComponentType, ReactNode } from 'react';
import { Platform, StyleSheet, View, type NativeSyntheticEvent, type ViewProps } from 'react-native';

import type { GlobeCommand, GlobeEvent, GlobeHitMaskMessage } from './bridge';

type GlobeModule = {
  command(cmd: GlobeCommand): void;
  setHitMask(active: boolean, cols: number, rows: number, cell: number, bits: string): void;
};

const mod = Platform.OS === 'ios' ? requireOptionalNativeModule<GlobeModule>('WGlobeGlobe') : null;
const touchMod = Platform.OS === 'ios' ? requireOptionalNativeModule('WGlobeTouchHost') : null;

type MapProps = ViewProps & { onGlobeEvent?: (e: NativeSyntheticEvent<Record<string, unknown>>) => void };
type HostProps = ViewProps & { passthrough?: boolean; children?: ReactNode };

const NativeMap: ComponentType<MapProps> | null = mod && touchMod ? requireNativeView<MapProps>('WGlobeGlobe') : null;
const NativeHost: ComponentType<HostProps> | null = mod && touchMod ? requireNativeView<HostProps>('WGlobeTouchHost') : null;

/** Bu derlemede yerel küre var mı (web'e `nativeGlobe: true` olarak bildirilir) */
export const nativeGlobeAvailable = !!(NativeMap && NativeHost);

export function sendGlobeCommand(cmd: GlobeCommand): void {
  try { mod?.command(cmd); } catch { /* küre yoksa sessizce geç */ }
}

export function setGlobeHitMask(m: GlobeHitMaskMessage): void {
  try { mod?.setHitMask(m.active, m.cols, m.rows, m.cell, m.bits); } catch { /* yok say */ }
}

/** Yerel olay → web'e gidecek temiz nesne (yalnız bilinen alanlar, sonlu sayılar) */
function cleanEvent(raw: Record<string, unknown> | undefined): GlobeEvent | null {
  if (!raw || typeof raw.type !== 'string') return null;
  switch (raw.type) {
    case 'tap': {
      const lat = Number(raw.lat), lng = Number(raw.lng);
      return Number.isFinite(lat) && Number.isFinite(lng) ? { type: 'tap', lat, lng } : null;
    }
    case 'ready': case 'user': case 'moveend': case 'flightend':
      return { type: raw.type };
    default:
      return null;
  }
}

export function GlobeLayer({ onEvent }: { onEvent: (e: GlobeEvent) => void }) {
  if (!NativeMap) return null;
  return (
    <NativeMap
      style={StyleSheet.absoluteFill}
      onGlobeEvent={(e) => { const ev = cleanEvent(e.nativeEvent); if (ev) onEvent(ev); }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

/** Web görünümünü saran kap: yerel küre yoksa sıradan bir View */
export function TouchHost({ style, children }: { style?: ViewProps['style']; children: ReactNode }) {
  if (!NativeHost) return <View style={style}>{children}</View>;
  return <NativeHost style={style} passthrough>{children}</NativeHost>;
}
