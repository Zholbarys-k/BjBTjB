import type { AttemptStatus } from '../types';
import { useLanguage } from '../hooks/useLanguage';
import type { TranslationKey } from '../translations';

const STYLES: Record<AttemptStatus, string> = {
  in_progress: 'bg-sky-500/15 text-sky-700 border-sky-500/30 dark:text-sky-300',
  completed: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300',
  auto_submitted: 'bg-amber-500/15 text-amber-800 border-amber-500/30 dark:text-amber-300',
  violation: 'bg-rose-500/15 text-rose-700 border-rose-500/30 dark:text-rose-300',
  pending_review: 'bg-violet-500/15 text-violet-700 border-violet-500/30 dark:text-violet-300',
};

export function StatusBadge({ status }: { status: AttemptStatus }) {
  const { t } = useLanguage();
  const label = t(`status_${status}` as TranslationKey);

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${
        STYLES[status] || STYLES.completed
      }`}
    >
      {label}
    </span>
  );
}
