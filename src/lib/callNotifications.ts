import type { CallType } from '../types/chat';

export type CallNotificationPermissionState = NotificationPermission | 'unsupported';

const activeFallbackNotifications = new Map<string, Notification>();
let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function getCallNotificationPermission(): CallNotificationPermissionState {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestCallNotificationPermission(): Promise<CallNotificationPermissionState> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission;
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export function ensureCallNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator)
  ) {
    return Promise.resolve(null);
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register('/call-sw.js', { scope: '/' })
      .catch(() => null);
  }
  return swRegistrationPromise;
}

export async function showIncomingCallPushNotification(params: {
  callId: string;
  peerName: string;
  peerCode: string;
  callType: CallType;
  onFocus?: () => void;
}): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  const { callId, peerName, peerCode, callType, onFocus } = params;
  const tag = `chatterlite-call-${callId}`;
  const title = `Incoming ${callType === 'video' ? 'video' : 'voice'} call`;
  const body = `${peerName} (${peerCode}) is calling you on Chatter Lite`;

  // Prefer Service Worker notifications when available so OS action buttons (Answer / Decline) work
  const reg = await ensureCallNotificationServiceWorker();
  if (reg && typeof reg.showNotification === 'function') {
    try {
      await reg.showNotification(title, {
        body,
        tag,
        renotify: true,
        requireInteraction: true,
        data: { callId },
        actions: [
          { action: 'accept', title: 'Answer' },
          { action: 'decline', title: 'Decline' },
        ],
      } as NotificationOptions);
      return true;
    } catch {
      // Fall back to standard window Notification
    }
  }

  try {
    const prev = activeFallbackNotifications.get(callId);
    if (prev) {
      prev.close();
      activeFallbackNotifications.delete(callId);
    }
    const notif = new Notification(title, {
      body,
      tag,
      requireInteraction: true,
    });
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // Ignore focus restriction
      }
      notif.close();
      activeFallbackNotifications.delete(callId);
      onFocus?.();
    };
    notif.onclose = () => {
      activeFallbackNotifications.delete(callId);
    };
    activeFallbackNotifications.set(callId, notif);
    return true;
  } catch {
    return false;
  }
}

export async function closeIncomingCallPushNotification(callId: string): Promise<void> {
  const existing = activeFallbackNotifications.get(callId);
  if (existing) {
    try {
      existing.close();
    } catch {
      // Ignore close error
    }
    activeFallbackNotifications.delete(callId);
  }

  if (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator
  ) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.getNotifications === 'function') {
        const list = await reg.getNotifications({ tag: `chatterlite-call-${callId}` });
        list.forEach((n) => n.close());
      }
    } catch {
      // Ignore SW notification lookup errors
    }
  }
}

export async function sendTestCallPushNotification(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }
  const title = 'Incoming voice call (Test)';
  const body = 'Chatter Lite call push notifications are active.';
  const reg = await ensureCallNotificationServiceWorker();
  if (reg && typeof reg.showNotification === 'function') {
    try {
      await reg.showNotification(title, {
        body,
        tag: 'chatterlite-call-test',
        renotify: true,
      } as NotificationOptions);
      return true;
    } catch {
      // Fall through to window Notification
    }
  }
  try {
    const n = new Notification(title, {
      body,
      tag: 'chatterlite-call-test',
    });
    n.onclick = () => {
      try {
        window.focus();
      } catch {
        // Ignore
      }
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}
