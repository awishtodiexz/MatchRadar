import { useEffect, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Match } from './types';
import { useApp } from './store';

export interface NotificationTarget {
  requestId: number;
  matchId: string | null;
  match: Match | null;
}

export function useNotificationNavigation(native: boolean, onOpen: (target: NotificationTarget) => void) {
  const callback = useRef(onOpen);
  useEffect(() => {
    callback.current = onOpen;
  }, [onOpen]);
  useEffect(() => {
    if (!native) return;
    let disposed = false,
      running = false,
      requested = false;
    let unlisten: (() => void) | undefined;
    // A target whose acknowledgement failed is presented again by the backend;
    // remembering opened request IDs lets the next click acknowledge it without
    // reopening the same match a second time.
    const deliveredIds = new Set<number>();
    const consume = async () => {
      if (disposed) return;
      if (running) {
        requested = true;
        return;
      }
      running = true;
      try {
        do {
          requested = false;
          let target: NotificationTarget | null;
          try {
            target = await invoke<NotificationTarget | null>('get_notification_target');
          } catch {
            if (!disposed)
              useApp.setState({
                error: 'Could not open the notification destination. Open the match from the fixture list.',
              });
            break;
          }
          if (disposed) return;
          if (target && !deliveredIds.has(target.requestId)) {
            try {
              callback.current(target);
              deliveredIds.add(target.requestId);
            } catch {
              if (!disposed)
                useApp.setState({
                  error: 'Could not open the notification destination. Open the match from the fixture list.',
                });
              // Not delivered, so not acknowledged: the next click retries it.
            }
          }
          if (target && deliveredIds.has(target.requestId)) {
            try {
              await invoke('acknowledge_notification_target', { requestId: target.requestId });
              deliveredIds.delete(target.requestId);
            } catch {
              // Already opened; keep the delivered mark so the re-presented
              // target is acknowledged on the next click instead of reopened.
            }
          }
        } while (requested && !disposed);
      } finally {
        running = false;
      }
    };
    // Subscribe before reading pending state, covering clicks during startup.
    void listen('notification-opened', () => {
      void consume();
    })
      .then((stop) => {
        if (disposed) {
          stop();
          return;
        }
        unlisten = stop;
        void consume();
      })
      .catch(() => {
        if (!disposed) useApp.setState({ error: 'Could not listen for notification clicks.' });
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [native]);
}
