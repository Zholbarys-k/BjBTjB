import type { AdminAttempt, Language } from '../types';
import { getTranslation, type TranslationKey } from '../translations';

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDateTime(iso: string, lang: Language): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(lang === 'kk' ? 'kk-KZ' : 'ru-RU', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildRows(attempts: AdminAttempt[], lang: Language) {
  return attempts.map((a, idx) => ({
    '№': idx + 1,
    [lang === 'kk' ? 'Аты-жөні' : 'ФИО']: a.fullName,
    [lang === 'kk' ? 'Сыныбы' : 'Класс']: a.className,
    [lang === 'kk' ? 'Пәні' : 'Предмет']: a.subject || 'Информатика',
    [lang === 'kk' ? 'Бағалау түрі' : 'Тип']: a.assessmentType,
    [lang === 'kk' ? 'Нұсқасы' : 'Вариант']: a.variant,
    [lang === 'kk' ? 'Авто балл' : 'Авто балл']: a.autoScore,
    [lang === 'kk' ? 'Қолмен балл' : 'Ручной балл']: a.manualScore,
    [lang === 'kk' ? 'Жалпы балл' : 'Итого балл']: a.totalScore,
    [lang === 'kk' ? 'Макс. балл' : 'Макс. балл']: a.maxScore,
    [lang === 'kk' ? 'Пайыз (%)' : 'Процент (%)']: a.percentage,
    [lang === 'kk' ? 'Баға' : 'Оценка']: a.grade || '',
    [lang === 'kk' ? 'Уақыты' : 'Время']: formatDuration(a.durationSec),
    [lang === 'kk' ? 'Мәртебесі' : 'Статус']: getTranslation(lang, `status_${a.status}` as TranslationKey),
    [lang === 'kk' ? 'Бұзушылық саны' : 'Нарушений']: a.violationCount,
    [lang === 'kk' ? 'Себебі' : 'Причина']: a.violationReason || '',
    'Attempt ID': a.attemptId,
    [lang === 'kk' ? 'Басталды' : 'Начало']: formatDateTime(a.startedAt, lang),
    [lang === 'kk' ? 'Аяқталды' : 'Окончание']: formatDateTime(a.finishedAt, lang),
  }));
}

export function exportAttemptsToCsv(attempts: AdminAttempt[], lang: Language): void {
  const rows = buildRows(attempts, lang);
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const escape = (val: unknown) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [
    headers.map(escape).join(','),
    ...rows.map((r) => headers.map((h) => escape(r[h as keyof typeof r])).join(',')),
  ].join('\r\n');

  // UTF-8 BOM guarantees Cyrillic Kazakh/Russian characters display cleanly in Excel
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `BJB-TJB-results-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function exportAttemptsToExcel(attempts: AdminAttempt[], lang: Language): Promise<void> {
  const rows = buildRows(attempts, lang);
  if (rows.length === 0) return;
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, lang === 'kk' ? 'Нәтижелер' : 'Результаты');
  XLSX.writeFile(wb, `BJB-TJB-results-${new Date().toISOString().slice(0, 10)}.xlsx`);
}
