/**
 * "Tependen geçiyor": Uzay İstasyonu'nun seçilen yerin üstünden görünür geçişleri için yerel bildirimler.
 *
 * Geçişleri web arayüzü hesaplar (TLE + SGP4, cihazda); kabuk yalnız verilen anlara bildirim kurar. Her çağrı
 * öncekileri siler ve listeyi baştan kurar (boş liste = kapat). Web her açılışta sessizce yeniden gönderir, böylece
 * 5 günlük pencere kayarak tazelenir. Sonuç 'iss:status' ile web'e bildirilir; hiçbir durumda fırlatmaz.
 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { configureAlarm } from './Alarm';
import type { IssScheduleMessage, NativeMessage } from './bridge';

const KIND = 'wglobe-iss-pass';
const CHANNEL = 'wglobe-iss';

export async function scheduleIssPasses(m: IssScheduleMessage, emit: (msg: NativeMessage) => void): Promise<void> {
  try {
    await configureAlarm();
    if (Platform.OS === 'android') {
      try { await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Uzay İstasyonu', importance: Notifications.AndroidImportance.DEFAULT, sound: 'default' }); } catch { /* varsayılan kanal */ }
    }
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(scheduled
      .filter((n) => (n.content.data as Record<string, unknown> | null)?.kind === KIND)
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
    const now = Date.now();
    const list = m.passes.filter((p) => p.at > now + 30_000);
    if (!list.length) { emit({ type: 'iss:status', ok: true, count: 0, quiet: m.quiet }); return; }
    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain && !m.quiet) perm = await Notifications.requestPermissionsAsync();
    if (!perm.granted) { emit({ type: 'iss:status', ok: false, count: 0, reason: 'permission', quiet: m.quiet }); return; }
    for (const p of list) {
      await Notifications.scheduleNotificationAsync({
        content: { title: p.title, body: p.body, sound: 'default', data: { kind: KIND } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(p.at), ...(Platform.OS === 'android' ? { channelId: CHANNEL } : {}) },
      });
    }
    emit({ type: 'iss:status', ok: true, count: list.length, quiet: m.quiet });
  } catch {
    emit({ type: 'iss:status', ok: false, count: 0, reason: 'error', quiet: m.quiet });
  }
}
