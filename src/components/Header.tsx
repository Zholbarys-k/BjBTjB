import { ShieldCheck } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { LanguageSwitcher } from './LanguageSwitcher';
import { ThemeToggle } from './ThemeToggle';
import { useLanguage } from '../hooks/useLanguage';

interface HeaderProps {
  dark?: boolean;
  onLogoClick: () => void;
  onOpenAdmin: () => void;
  showAdminButton?: boolean;
}

export function Header({
  dark = false,
  onLogoClick,
  onOpenAdmin,
  showAdminButton = true,
}: HeaderProps) {
  const { t } = useLanguage();

  return (
    <header
      className={`no-print sticky top-0 z-30 border-b transition-colors ${
        dark
          ? 'border-white/10 bg-[#070b1a]/75 backdrop-blur-xl'
          : 'border-[var(--surface-border)] bg-[var(--surface-card)]/85 backdrop-blur-xl'
      }`}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <button
          type="button"
          onClick={onLogoClick}
          className="flex min-w-0 items-center gap-3 text-left cursor-pointer"
        >
          <BrandLogo size={38} />
          <div className="min-w-0">
            <div
              className={`truncate font-display text-sm font-extrabold tracking-tight sm:text-base ${
                dark ? 'text-white' : 'text-[var(--text-primary)]'
              }`}
            >
              БЖБ / ТЖБ ONLINE
            </div>
            <div
              className={`hidden truncate text-xs sm:block ${
                dark ? 'text-slate-300/85' : 'text-[var(--text-muted)]'
              }`}
            >
              {t('brandSubtitle')}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-2">
          {showAdminButton && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition cursor-pointer ${
                dark
                  ? 'border-indigo-400/35 bg-indigo-500/20 text-indigo-100 hover:bg-indigo-500/30'
                  : 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 hover:bg-indigo-500/15'
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
              <span className="hidden sm:inline">{t('teacherLoginBtn')}</span>
            </button>
          )}

          {!dark && <ThemeToggle />}
          <LanguageSwitcher dark={dark} />
        </div>
      </div>
    </header>
  );
}
