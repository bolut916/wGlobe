/**
 * Siri / Kestirmeler gelen kutusu.
 *
 * Kestirme (WGlobeShortcuts.swift, uygulamanın kendi sürecinde çalışır) Documents/wglobe-shortcut.json dosyasına
 * { action, at } yazar ve uygulamayı öne getirir. Burada dosya okunur, silinir ve eylem web'e iletilir.
 * Neden dosya: uygulama kestirmeyle sıfırdan açıldığında JS henüz yüklenmemiştir; bir URL olayı o anda kaybolurdu.
 * Dosya ise JS hazır olunca okunur. Bayat (2 dk'dan eski) eylemler yok sayılır: eski bir komut sonradan çalmaz.
 */
import * as FS from 'expo-file-system/legacy';

import { SHORTCUT_ACTIONS, type ShortcutAction } from './bridge';

const FILE = 'wglobe-shortcut.json';
const MAX_AGE_MS = 120_000;

export async function takeShortcut(): Promise<ShortcutAction | null> {
  const dir = FS.documentDirectory;
  if (!dir) return null;
  const uri = dir + FILE;
  try {
    const info = await FS.getInfoAsync(uri);
    if (!info.exists) return null;
    const raw = await FS.readAsStringAsync(uri);
    await FS.deleteAsync(uri, { idempotent: true });
    if (raw.length > 512) return null;
    const o = JSON.parse(raw) as { action?: unknown; at?: unknown };
    const action = typeof o.action === 'string' && (SHORTCUT_ACTIONS as readonly string[]).includes(o.action) ? (o.action as ShortcutAction) : null;
    const at = typeof o.at === 'number' && Number.isFinite(o.at) ? o.at : 0;
    if (!action || Math.abs(Date.now() - at) > MAX_AGE_MS) return null;
    return action;
  } catch {
    try { await FS.deleteAsync(uri, { idempotent: true }); } catch { /* yok */ }
    return null;
  }
}
