import type { ReactNode } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { useModules } from '@/shared/modules/ModulesContext';
import { useData } from '@/shared/sync/DataProvider';
import { useTheme } from '@/shared/theme/ThemeProvider';
import type { ThemePreference } from '@/shared/theme/theme';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { PageHeader } from '@/shared/ui/page-header';
import { AccountSection } from '../components/AccountSection';
import { ExportSection } from '../components/ExportSection';
import { HouseholdsSection } from '../components/HouseholdsSection';
import { MembersSection } from '../components/MembersSection';
import { SyncSection } from '../components/SyncSection';

const themeOptions: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: 'system', label: t('settings.theme.system'), icon: Monitor },
  { value: 'light', label: t('settings.theme.light'), icon: Sun },
  { value: 'dark', label: t('settings.theme.dark'), icon: Moon },
];

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <div>
        <h2 className="text-[19px] leading-snug font-semibold">{title}</h2>
        {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

export default function SettingsPage() {
  const { preference, setPreference } = useTheme();
  const modules = useModules();
  const { hidden, setHidden } = useHiddenModules();
  const hideable = modules.filter((m) => m.hideable);
  const { households, householdId } = useData();
  const active = households.find((h) => h.id === householdId);

  return (
    <>
      <PageHeader title={t('module.settings')} />
      <div className="flex max-w-2xl flex-col gap-10">
        <Section title={t('households.title')} hint={t('households.hint')}>
          <HouseholdsSection />
        </Section>

        <Section title={t('members.title')} hint={active && !active.personal ? t('members.hint', { name: active.name }) : undefined}>
          <MembersSection />
        </Section>

        <Section title={t('settings.appearance')} hint={t('settings.appearance.hint')}>
          <div role="radiogroup" aria-label={t('settings.appearance')} className="grid grid-cols-3 gap-2">
            {themeOptions.map(({ value, label, icon: Icon }) => {
              const active = preference === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setPreference(value)}
                  className={cn(
                    'flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-lg border px-2 py-3 text-[15px] font-medium transition-colors',
                    active
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}
                >
                  <Icon className={cn('size-5', active && 'text-primary')} aria-hidden />
                  {label}
                </button>
              );
            })}
          </div>
        </Section>

        <Section title={t('settings.modules')} hint={t('settings.modules.hint')}>
          {hideable.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border px-4 py-5 text-muted-foreground">
              {t('settings.modules.empty')}
            </p>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {hideable.map((m) => {
                const name = t(m.title);
                const id = `module-visible-${m.id}`;
                return (
                  <li key={m.id}>
                    <label htmlFor={id} className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2">
                      <ModuleIcon icon={m.icon} accent={m.accent} size="sm" />
                      <span className="flex-1">{name}</span>
                      <input
                        id={id}
                        type="checkbox"
                        className="size-5 accent-[var(--primary)]"
                        checked={!hidden.has(m.id)}
                        onChange={(e) => setHidden(m.id, !e.target.checked)}
                        aria-label={t('settings.modules.visible', { name })}
                      />
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <Section title={t('settings.sync')} hint={t('settings.sync.hint')}>
          <SyncSection />
        </Section>

        <Section title={t('settings.export')} hint={t('settings.export.hint')}>
          <ExportSection />
        </Section>

        <Section title={t('settings.account')}>
          <AccountSection />
        </Section>

        <Section title={t('settings.about')}>
          <p className="text-muted-foreground tabular">{t('settings.about.version', { version: __APP_VERSION__ })}</p>
        </Section>
      </div>
    </>
  );
}
