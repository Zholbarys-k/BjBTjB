import { useEffect, useRef, useState } from 'react';

interface UseExamTimerOptions {
  expiresAtIso: string;
  serverTimeOffsetMs: number;
  active: boolean;
  onExpire: () => void;
}

export function useExamTimer({
  expiresAtIso,
  serverTimeOffsetMs,
  active,
  onExpire,
}: UseExamTimerOptions) {
  const expiredFiredRef = useRef(false);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  const computeRemaining = () => {
    const expMs = new Date(expiresAtIso).getTime();
    if (Number.isNaN(expMs)) return 0;
    const approxServerNow = Date.now() + serverTimeOffsetMs;
    return Math.max(0, Math.floor((expMs - approxServerNow) / 1000));
  };

  const [remainingSec, setRemainingSec] = useState<number>(computeRemaining);

  useEffect(() => {
    if (!active) return;
    expiredFiredRef.current = false;

    const tick = () => {
      const rem = computeRemaining();
      setRemainingSec(rem);
      if (rem <= 0 && !expiredFiredRef.current) {
        expiredFiredRef.current = true;
        onExpireRef.current();
      }
    };

    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expiresAtIso, serverTimeOffsetMs, active]);

  const minutes = Math.floor(remainingSec / 60);
  const seconds = remainingSec % 60;
  const formatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const isWarning = remainingSec > 0 && remainingSec <= 300; // last 5 min
  const isCritical = remainingSec > 0 && remainingSec <= 60; // last 1 min

  return { remainingSec, formatted, isWarning, isCritical };
}
