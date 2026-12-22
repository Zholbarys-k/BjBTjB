import { motion } from 'framer-motion';
import {
  ArrowRight,
  BookOpenCheck,
  Clock,
  CloudUpload,
  Cpu,
  Layers,
  Lock,
  ShieldAlert,
  Sparkles,
  Trophy,
  AlertTriangle,
} from 'lucide-react';
import { AnimatedBackground } from '../components/AnimatedBackground';
import { useLanguage } from '../hooks/useLanguage';
import type { AssessmentType, PublicConfig } from '../types';

interface LandingPageProps {
  config: PublicConfig | null;
  selectedSubjectId: string;
  onSelectSubject: (subjectId: string) => void;
  serverConfigured: boolean;
  serverConnected: boolean;
  serverChecking?: boolean;
  onSelectAssessment: (type: AssessmentType) => void;
  onOpenApiSetup: () => void;
}

export function LandingPage({
  config,
  selectedSubjectId,
  onSelectSubject,
  serverConfigured,
  serverConnected,
  serverChecking = false,
  onSelectAssessment,
  onOpenApiSetup,
}: LandingPageProps) {
  const { lang, t } = useLanguage();

  const subjects = config?.subjects && config.subjects.length > 0
    ? config.subjects
    : [{ id: 'informatics', nameKk: 'Информатика', nameRu: 'Информатика', active: true, order: 1 }];
  const currentSubject = subjects.find((s) => s.id === selectedSubjectId) || subjects[0];
  const currentSubjectName = (lang === 'kk' ? currentSubject.nameKk : currentSubject.nameRu).toUpperCase();

  const bjbOpen = config ? config.bjbOpen : true;
  const tjbOpen = config ? config.tjbOpen : true;
  const bjbDuration = config?.bjbDurationMin ?? 40;
  const tjbDuration = config?.tjbDurationMin ?? 40;
  const defaultGrade = currentSubject.id === 'physics' ? '11' : '10';
  const bjbStat = config?.questionStats?.[`${currentSubject.id}|${defaultGrade}|BJB`];
  const tjbStat = config?.questionStats?.[`${currentSubject.id}|${defaultGrade}|TJB`];
  const bjbCount = bjbStat?.count ?? (currentSubject.id === 'physics' ? 15 : config?.bjbQuestionCount ?? 18);
  const tjbCount = tjbStat?.count ?? (currentSubject.id === 'physics' ? 15 : config?.tjbQuestionCount ?? 18);
  const bjbMax = bjbStat?.maxScore ?? config?.bjbMaxScore ?? 30;
  const tjbMax = tjbStat?.maxScore ?? config?.tjbMaxScore ?? 30;
  const tjbLocked = config ? config.tjbAccessEnabled : true;
  const bjbLocked = config ? config.bjbAccessEnabled : false;

  return (
    <div className="relative min-h-[calc(100dvh-68px)] text-white">
      <AnimatedBackground />

      <main className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
        {!serverConfigured && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-8 flex flex-col items-start justify-between gap-4 rounded-2xl border border-amber-400/35 bg-amber-500/15 p-4 backdrop-blur-md sm:flex-row sm:items-center"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <div>
                <p className="text-sm font-bold text-amber-200">{t('serverNotConfiguredTitle')}</p>
                <p className="mt-0.5 text-xs text-amber-100/85 sm:text-sm">
                  {t('serverNotConfiguredDesc')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenApiSetup}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl bg-amber-400 px-4 text-xs font-extrabold text-slate-950 transition hover:bg-amber-300 cursor-pointer"
            >
              {t('apiConfigBtn')}
            </button>
          </motion.div>
        )}

        {serverConfigured && !serverChecking && !serverConnected && (
          <div className="mb-8 flex items-center gap-3 rounded-2xl border border-rose-400/35 bg-rose-500/15 p-4 text-sm text-rose-100 backdrop-blur-md">
            <AlertTriangle className="h-5 w-5 shrink-0 text-rose-300" />
            <span>{t('serverOffline')}</span>
          </div>
        )}

        {/* Hero Section */}
        <section className="mx-auto max-w-4xl text-center">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="mb-5 inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-cyan-200 backdrop-blur-md"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {t('heroBadge')}
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.05 }}
            className="bg-gradient-to-r from-white via-cyan-100 to-indigo-200 bg-clip-text font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-transparent sm:text-6xl lg:text-7xl"
          >
            {t('heroTitle')}
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.12 }}
            className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg"
          >
            {t('heroSubtitle')}
          </motion.p>

          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.18 }}
            className="mt-7 flex flex-wrap items-center justify-center gap-2.5"
          >
            {subjects.length <= 1 ? (
              <div className="inline-flex items-center gap-3 rounded-2xl border border-white/15 bg-white/8 px-6 py-2.5 shadow-xl backdrop-blur-md">
                <Cpu className="h-5 w-5 text-cyan-300" />
                <span className="text-xs font-semibold uppercase tracking-widest text-slate-300">
                  {t('subjectLabel')}:
                </span>
                <span className="font-display text-sm font-extrabold tracking-widest text-white sm:text-base">
                  {currentSubjectName}
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/8 p-2 shadow-xl backdrop-blur-md">
                <span className="inline-flex items-center gap-1.5 px-3 text-xs font-semibold uppercase tracking-wider text-slate-300">
                  <Cpu className="h-4 w-4 text-cyan-300" />
                  {t('subjectLabel')}:
                </span>
                {subjects.map((sub) => {
                  const active = sub.id === currentSubject.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => onSelectSubject(sub.id)}
                      className={`min-h-[38px] rounded-xl px-4 text-xs font-extrabold tracking-wide transition cursor-pointer sm:text-sm ${
                        active
                          ? 'bg-gradient-to-r from-cyan-500 to-indigo-600 text-white shadow-md'
                          : 'text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      {lang === 'kk' ? sub.nameKk : sub.nameRu}
                    </button>
                  );
                })}
              </div>
            )}
          </motion.div>
        </section>

        {/* Two Main Assessment Choice Cards */}
        <section className="mx-auto mt-12 grid max-w-5xl gap-6 md:grid-cols-2">
          {/* Card 1: BJB */}
          <motion.article
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.22 }}
            whileHover={{ y: -6 }}
            className="group relative flex flex-col overflow-hidden rounded-3xl border border-cyan-400/25 bg-slate-900/65 p-7 shadow-2xl backdrop-blur-xl transition-colors hover:border-cyan-400/55 sm:p-8"
          >
            <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-cyan-500/20 blur-3xl transition-opacity group-hover:opacity-100" />

            <div className="flex items-start justify-between gap-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-400 to-blue-600 shadow-lg shadow-cyan-500/30 ring-1 ring-white/25">
                <BookOpenCheck className="h-8 w-8 text-white" />
              </div>

              <div className="flex flex-col items-end gap-1.5">
                {!bjbOpen && (
                  <span className="rounded-full border border-rose-400/40 bg-rose-500/20 px-3 py-1 text-xs font-bold text-rose-200">
                    {t('closedBadge')}
                  </span>
                )}
                {bjbLocked && bjbOpen && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-1 text-[11px] font-semibold text-amber-200">
                    <Lock className="h-3 w-3" />
                    {t('lockedByCode')}
                  </span>
                )}
              </div>
            </div>

            <div className="mt-6">
              <span className="inline-block rounded-lg bg-cyan-500/15 px-2.5 py-1 text-xs font-extrabold tracking-wide text-cyan-300">
                {t('bjbShort')}
              </span>
              <h2 className="mt-3 font-display text-2xl font-extrabold text-white sm:text-3xl">
                {t('bjbTitle')}
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-300 sm:text-base">
                {t('bjbDesc')}
              </p>
            </div>

            <div className="mt-6 flex flex-wrap gap-2 text-xs font-semibold text-slate-200">
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5">
                <Layers className="h-3.5 w-3.5 text-cyan-300" />
                {bjbCount} {t('questionsMeta')}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5">
                <Clock className="h-3.5 w-3.5 text-cyan-300" />
                {bjbDuration} {t('minutesMeta')}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5">
                <Trophy className="h-3.5 w-3.5 text-cyan-300" />
                {bjbMax} {t('pointsMeta')}
              </span>
            </div>

            <div className="mt-8 pt-2">
              <button
                type="button"
                disabled={!bjbOpen}
                onClick={() => onSelectAssessment('BJB')}
                className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 px-6 text-base font-extrabold text-white shadow-xl shadow-cyan-500/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                {t('startBtn')}
                <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
              </button>
            </div>
          </motion.article>

          {/* Card 2: TJB */}
          <motion.article
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.3 }}
            whileHover={{ y: -6 }}
            className="group relative flex flex-col overflow-hidden rounded-3xl border border-purple-400/30 bg-slate-900/65 p-7 shadow-2xl backdrop-blur-xl transition-colors hover:border-purple-400/60 sm:p-8"
          >
            <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-purple-500/25 blur-3xl transition-opacity group-hover:opacity-100" />

            <div className="flex items-start justify-between gap-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-purple-500 to-fuchsia-500 shadow-lg shadow-purple-500/35 ring-1 ring-white/25">
                <Trophy className="h-8 w-8 text-white" />
              </div>

              <div className="flex flex-col items-end gap-1.5">
                {!tjbOpen && (
                  <span className="rounded-full border border-rose-400/40 bg-rose-500/20 px-3 py-1 text-xs font-bold text-rose-200">
                    {t('closedBadge')}
                  </span>
                )}
                {tjbLocked && tjbOpen && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-1 text-[11px] font-semibold text-amber-200">
                    <Lock className="h-3 w-3" />
                    {t('lockedByCode')}
                  </span>
                )}
              </div>
            </div>

            <div className="mt-6">
              <span className="inline-block rounded-lg bg-purple-500/20 px-2.5 py-1 text-xs font-extrabold tracking-wide text-purple-200">
                {t('tjbShort')}
              </span>
              <h2 className="mt-3 font-display text-2xl font-extrabold text-white sm:text-3xl">
                {t('tjbTitle')}
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-300 sm:text-base">
                {t('tjbDesc')}
              </p>
            </div>

            <div className="mt-6 flex flex-wrap gap-2 text-xs font-semibold text-slate-200">
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5">
                <Layers className="h-3.5 w-3.5 text-purple-300" />
                {tjbCount} {t('questionsMeta')}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5">
                <Clock className="h-3.5 w-3.5 text-purple-300" />
                {tjbDuration} {t('minutesMeta')}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5">
                <Trophy className="h-3.5 w-3.5 text-purple-300" />
                {tjbMax} {t('pointsMeta')}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-purple-400/25 bg-purple-500/15 px-3 py-1.5 text-purple-200">
                {t('twoVariantsMeta')}
              </span>
            </div>

            <div className="mt-8 pt-2">
              <button
                type="button"
                disabled={!tjbOpen}
                onClick={() => onSelectAssessment('TJB')}
                className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-500 via-purple-600 to-fuchsia-600 px-6 text-base font-extrabold text-white shadow-xl shadow-purple-500/30 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                {t('startBtn')}
                <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
              </button>
            </div>
          </motion.article>
        </section>

        {/* Highlights row */}
        <section className="mx-auto mt-14 max-w-5xl">
          <h3 className="sr-only">{t('featuresTitle')}</h3>
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              { icon: CloudUpload, title: t('feat1Title'), desc: t('feat1Desc'), color: 'text-cyan-300' },
              { icon: ShieldAlert, title: t('feat2Title'), desc: t('feat2Desc'), color: 'text-purple-300' },
              { icon: Layers, title: t('feat3Title'), desc: t('feat3Desc'), color: 'text-indigo-300' },
            ].map((item) => (
              <div
                key={item.title}
                className="glass-panel rounded-2xl p-5"
              >
                <item.icon className={`h-6 w-6 ${item.color}`} />
                <h4 className="mt-3 font-display text-base font-bold text-white">{item.title}</h4>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300/90 sm:text-sm">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
