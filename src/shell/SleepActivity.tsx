/**
 * Uyku zamanlayıcısının canlı kartı — iOS dışı (Android, web, tip denetimi): hiçbir şey yapmaz.
 * Gerçek uygulama SleepActivity.ios.tsx'te (ActivityKit / expo-widgets).
 */
import type { SleepView } from './SleepActivity.types';

export const SleepActivity = {
  async show(_v: SleepView): Promise<void> {},
  async update(_v: SleepView): Promise<void> {},
  async finish(): Promise<void> {},
  async endAll(): Promise<void> {},
};
