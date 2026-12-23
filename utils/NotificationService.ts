import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Document } from '../contexts/DataContext';

// How long before expiry to remind, as the user picks in Settings. Long leads
// matter at sea: a 6-month contract with 2 months' validity required on top
// means checking documents 8–9 months ahead.
export const EXPIRY_LEAD_OPTIONS: { days: number; key: string }[] = [
  { days: 365, key: 'm12' }, { days: 270, key: 'm9' }, { days: 180, key: 'm6' },
  { days: 90, key: 'm3' }, { days: 30, key: 'm1' }, { days: 14, key: 'w2' }, { days: 7, key: 'w1' },
];
// The fixed set before leads could be chosen.
export const DEFAULT_LEAD_DAYS = [90, 30, 7];
const LEAD_KEY = '@sdm_expiry_lead_days';
// The Settings switch: 'on' / 'off'. Missing on installs from before it was
// stored, when «on» meant «something is scheduled».
const ENABLED_KEY = '@sdm_expiry_notifications';
// iOS keeps at most 64 pending local notifications; leave room for the test one.
const MAX_SCHEDULED = 60;

const leadText = (days: number): string => {
  if (days >= 30) {
    const months = Math.round(days / 30);
    return months === 1 ? '1 month' : `${months} months`;
  }
  if (days % 7 === 0) return days === 7 ? '1 week' : `${days / 7} weeks`;
  return `${days} days`;
};

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export class NotificationService {
  static async requestPermissions(): Promise<boolean> {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Document Expiry Notifications',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#1976d2',
      });
    }

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    return finalStatus === 'granted';
  }

  static async cancelAllNotifications(): Promise<void> {
    await Notifications.cancelAllScheduledNotificationsAsync();
  }

  private static getDaysUntilExpiry(expiryDate: string): number {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const expiry = new Date(expiryDate);
    expiry.setHours(0, 0, 0, 0);
    return Math.ceil((expiry.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  }

  static async getLeadDays(): Promise<number[]> {
    try {
      const raw = await AsyncStorage.getItem(LEAD_KEY);
      const list = raw ? JSON.parse(raw) : null;
      const valid = Array.isArray(list)
        ? list.filter((d: any) => EXPIRY_LEAD_OPTIONS.some(o => o.days === d))
        : [];
      return valid.length ? valid : DEFAULT_LEAD_DAYS;
    } catch {
      return DEFAULT_LEAD_DAYS;
    }
  }

  static async setLeadDays(days: number[]): Promise<void> {
    await AsyncStorage.setItem(LEAD_KEY, JSON.stringify(days));
  }

  static async getEnabledSetting(): Promise<boolean | null> {
    try {
      const v = await AsyncStorage.getItem(ENABLED_KEY);
      return v === 'on' ? true : v === 'off' ? false : null;
    } catch {
      return null;
    }
  }

  static async setEnabledSetting(on: boolean): Promise<void> {
    await AsyncStorage.setItem(ENABLED_KEY, on ? 'on' : 'off');
  }

  // Every chosen lead of every document that is still ahead, soonest first,
  // capped at the iOS limit. Rescheduled whenever documents change, so leads
  // cut by the cap come back as earlier ones fire.
  static async scheduleExpiryNotifications(documents: Document[]): Promise<number> {
    await this.cancelAllNotifications();
    // Switched off in Settings: editing documents must not bring them back.
    if ((await this.getEnabledSetting()) === false) return 0;

    const leads = await this.getLeadDays();
    const now = new Date();
    const due: { doc: Document; lead: number; date: Date }[] = [];

    for (const doc of documents) {
      if (!doc.expiryDate || doc.noExpiryDate) continue;
      if (this.getDaysUntilExpiry(doc.expiryDate) <= 0) continue;
      for (const lead of leads) {
        const triggerDate = new Date(doc.expiryDate);
        triggerDate.setHours(10, 0, 0, 0);
        triggerDate.setDate(triggerDate.getDate() - lead);
        if (triggerDate > now) due.push({ doc, lead, date: triggerDate });
      }
    }
    due.sort((a, b) => a.date.getTime() - b.date.getTime());

    let scheduledCount = 0;
    for (const { doc, lead, date } of due.slice(0, MAX_SCHEDULED)) {
      try {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: '⚠️ Document Expiry Alert',
            body: `${doc.name} expires in ${leadText(lead)}!`,
            data: { docId: doc.id },
            sound: true,
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date,
          },
        });
        scheduledCount++;
      } catch (error) {
        console.error(`Failed to schedule for ${doc.name}:`, error);
      }
    }

    return scheduledCount;
  }

  static async scheduleNotificationsForAllDocuments(documents: Document[]): Promise<number> {
    return this.scheduleExpiryNotifications(documents);
  }

  static async getScheduledNotifications(): Promise<Notifications.NotificationRequest[]> {
    return Notifications.getAllScheduledNotificationsAsync();
  }

  static async sendTestNotification(): Promise<void> {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Test Notification ✅',
        body: 'Notifications are working correctly!',
        data: { test: true },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: 2,
      },
    });
  }
}
