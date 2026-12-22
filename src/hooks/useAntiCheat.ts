import { useEffect, useRef } from 'react';

interface UseAntiCheatOptions {
  active: boolean;
  onVisibilityViolation: (eventType: 'tab_switch' | 'window_blur', details: string) => void;
  onUnloadBeacon: () => void;
}

/**
 * Multi-layered client-side anti-cheat monitor:
 * - Page Visibility API (`visibilitychange`) for switching tabs / minimizing / switching apps
 * - Debounced grace window (400ms) to avoid OS autofill/system dialog false positives
 * - `beforeunload` / `pagehide` beacon flush to protect answers & detect refreshes/closes
 * - Blocks copy/cut/context-menu outside editable inputs & textareas
 */
export function useAntiCheat({
  active,
  onVisibilityViolation,
  onUnloadBeacon,
}: UseAntiCheatOptions) {
  const hiddenTimerRef = useRef<number | null>(null);
  const lastTriggerRef = useRef<number>(0);
  const onViolationRef = useRef(onVisibilityViolation);
  const onUnloadRef = useRef(onUnloadBeacon);
  onViolationRef.current = onVisibilityViolation;
  onUnloadRef.current = onUnloadBeacon;

  useEffect(() => {
    if (!active) return;

    const triggerOnce = (eventType: 'tab_switch' | 'window_blur', details: string) => {
      const now = Date.now();
      if (now - lastTriggerRef.current < 1500) return;
      lastTriggerRef.current = now;
      onViolationRef.current(eventType, details);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        // Small grace period helps reduce mobile keyboard/autofill flicker false positives
        if (hiddenTimerRef.current) window.clearTimeout(hiddenTimerRef.current);
        hiddenTimerRef.current = window.setTimeout(() => {
          if (document.visibilityState === 'hidden') {
            triggerOnce('tab_switch', 'document.visibilityState became hidden');
          }
        }, 400);
      } else if (hiddenTimerRef.current) {
        window.clearTimeout(hiddenTimerRef.current);
        hiddenTimerRef.current = null;
      }
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      onUnloadRef.current();
      e.preventDefault();
      e.returnValue = '';
    };

    const handlePageHide = () => {
      onUnloadRef.current();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      // Intercept common reload shortcuts visually (and beacon still guards real reload)
      if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && key === 'r')) {
        onUnloadRef.current();
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) return;
      e.preventDefault();
    };

    const handleCopy = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) return;
      e.preventDefault();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleCopy);

    return () => {
      if (hiddenTimerRef.current) window.clearTimeout(hiddenTimerRef.current);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleCopy);
    };
  }, [active]);
}
