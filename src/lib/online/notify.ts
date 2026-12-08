// Notifications that it's a player's turn at an online table. The server sends them (see supabase/online-5.sql); here,
// this phone says where its own go, and a tapped one opens its table.
import Constants from 'expo-constants';
import { requireOptionalNativeModule } from 'expo';

import { ONLINE } from './config';
import { isRoomOpen, keepDevice, tableOfRoom } from './room';

type Lib = typeof import('expo-notifications');
let found: Lib | null | undefined;
/** (Not in builds from before there were notifications, which get updates all the same.) */
function lib(): Lib | null {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  if (found === undefined) found = ONLINE && requireOptionalNativeModule('ExpoPushTokenManager') ? (require('expo-notifications') as Lib) : null;
  return found;
}

const roomOf = (data: unknown) => {
  const room = (data as { room?: unknown } | null | undefined)?.room;
  return typeof room === 'string' ? room : undefined;
};

/** As the app opens: a notification that's tapped opens its table (`open`, given its id). Returns what stops it. */
export function startNotifications(open: (id: string) => void): () => void {
  const n = lib();
  if (!n) return () => {};
  n.setNotificationHandler({
    // With the app open, it's shown unless it's about the table on screen, which says so itself.
    handleNotification: async ({ request }) => {
      const room = roomOf(request.content.data);
      const show = !room || !isRoomOpen(room);
      return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
    },
  });
  const opened = new Set<string>();
  const tapped = (response: { notification: { request: { identifier: string; content: { data?: unknown } } } } | null) => {
    if (!response) return;
    const { identifier, content } = response.notification.request;
    if (opened.has(identifier)) return;
    opened.add(identifier);
    const room = roomOf(content.data);
    const id = room && !isRoomOpen(room) ? tableOfRoom(room) : undefined;
    if (id) open(id);
  };
  const heard = n.addNotificationResponseReceivedListener(tapped);
  // The one that opened the app. (Forgotten, or it'd be taken for tapped again next time.)
  n.getLastNotificationResponseAsync()
    .then((response) => {
      tapped(response);
      if (response) return n.clearLastNotificationResponseAsync();
    })
    .catch((e) => console.warn('Could not get the notification', e));
  return () => heard.remove();
}

let kept = false;
/** Has this player told when it's their turn: iOS asks them if that's all right, the first time. */
export async function wantNotifications() {
  const n = lib();
  if (!n || kept) return;
  try {
    const now = await n.getPermissionsAsync();
    const { granted } = now.granted || !now.canAskAgain ? now : await n.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
    if (!granted) return;
    const { data } = await n.getExpoPushTokenAsync({ projectId: Constants.expoConfig?.extra?.eas?.projectId });
    await keepDevice(data);
    kept = true;
  } catch (e) {
    console.warn('Could not set up notifications', e);
  }
}

/** Takes away any about a room, now it's being looked at. */
export async function clearNotifications(room: string) {
  const n = lib();
  if (!n) return;
  try {
    for (const { request } of await n.getPresentedNotificationsAsync()) {
      if (roomOf(request.content.data) === room) await n.dismissNotificationAsync(request.identifier);
    }
  } catch (e) {
    console.warn('Could not clear notifications', e);
  }
}
