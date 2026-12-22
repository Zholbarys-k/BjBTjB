import { useLanguage } from '../hooks/useLanguage';

export function LanguageSwitcher({ dark = false }: { dark?: boolean }) {
  const { lang, setLang } = useLanguage();

  const baseClass = dark
    ? 'bg-white/10 border-white/20 text-white'
    : 'bg-[var(--surface-elevated)] border-[var(--surface-border)] text-[var(--text-primary)]';

  const activeClass =
    'bg-gradient-to-r from-blue-500 to-indigo-600 text-white shadow-sm';

  const inactiveClass = dark
    ? 'text-slate-200 hover:text-white'
    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]';

  return (
    <div
      className={`inline-flex items-center rounded-xl border p-1 ${baseClass}`}
      role="group"
      aria-label="Language switcher"
    >
      <button
        type="button"
        onClick={() => setLang('kk')}
        className={`min-h-[34px] rounded-lg px-3 text-xs font-bold transition-all cursor-pointer ${
          lang === 'kk' ? activeClass : inactiveClass
        }`}
        aria-pressed={lang === 'kk'}
      >
        ҚАЗ
      </button>
      <button
        type="button"
        onClick={() => setLang('ru')}
        className={`min-h-[34px] rounded-lg px-3 text-xs font-bold transition-all cursor-pointer ${
          lang === 'ru' ? activeClass : inactiveClass
        }`}
        aria-pressed={lang === 'ru'}
      >
        РУС
      </button>
    </div>
  );
}
