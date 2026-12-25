import { ArrowLeft, Info, LayoutDashboard, PanelBottom, PanelLeft, Shapes } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { t } from '@/shared/i18n';
import { useIsPhone } from '@/shared/lib/useMediaQuery';
import { cn } from '@/shared/lib/utils';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useModules } from '@/shared/modules/ModulesContext';
import { buildNavigation } from '@/shared/modules/navigation';
import { useTheme } from '@/shared/theme/ThemeProvider';
import type { ThemePreference } from '@/shared/theme/theme';
import { Button } from '@/shared/ui/button';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { type NoticeLevel, useNoticeLevel } from '@/shared/ui/notify';
import { PageHeader } from '@/shared/ui/page-header';
import { Switch } from '@/shared/ui/switch';
import { AccountSection } from '../components/AccountSection';
import { ExportSection } from '../components/ExportSection';
import { HouseholdsSection } from '../components/HouseholdsSection';
import { ImportSection } from '../components/ImportSection';
import { PhotoUsageRow } from '../components/PhotoUsageRow';
import { SettingsGroup, SettingsRow, SettingsSheetRow } from '../components/SettingsGroup';
import { SyncSection } from '../components/SyncSection';

const themeOptions: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: t('settings.theme.system') },
  { value: 'light', label: t('settings.theme.light') },
  { value: 'dark', label: t('settings.theme.dark') },
];

const noticeOptions: { value: NoticeLevel; label: string }[] = [
  { value: 'all', label: t('settings.notices.all') },
  { value: 'fewer', label: t('settings.notices.fewer') },
  { value: 'none', label: t('settings.notices.none') },
];

/** Auswahl aus drei Möglichkeiten nebeneinander (Darstellung, Meldungen) */
function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="mt-2 grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
      {options.map(({ value: v, label: text }) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn(
            'min-h-11 rounded-lg px-1 text-[15px] font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50',
            value === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** Bereiche auf diesem Gerät ganz abschalten */
function AreasRow() {
  const { hidden, setHidden } = useHiddenModules();
  const hideable = useModules().filter((m) => m.hideable);
  const off = hideable.filter((m) => hidden.has(m.id)).length;
  return (
    <SettingsSheetRow
      name="areas"
      icon={Shapes}
      title={t('settings.modules')}
      text={off === 0 ? t('settings.modules.allOn') : off === 1 ? t('settings.modules.offOne') : t('settings.modules.off', { count: off })}
      hint={t('settings.modules.hint')}
    >
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {hideable.map((m) => {
          const name = t(m.title);
          return (
            <li key={m.id} className="flex min-h-14 items-center gap-3 px-4 py-1">
              <ModuleIcon icon={m.icon} accent={m.accent} size="sm" />
              <span className="flex-1">{name}</span>
              <Switch checked={!hidden.has(m.id)} onCheckedChange={(on) => setHidden(m.id, !on)} aria-label={t('settings.modules.visible', { name })} />
            </li>
          );
        })}
      </ul>
    </SettingsSheetRow>
  );
}

/** Startseite und die Leiste dieses Geräts: führt zu den Stellen, an denen man sie anpasst */
function StartGroup() {
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const modules = useModules();
  const { hidden } = useHiddenModules();
  const { layout } = useLayout();
  const { bar, side } = buildNavigation(modules, hidden, layout);
  const shown = isPhone ? bar : side;
  return (
    <SettingsGroup title={t('settings.group.start')}>
      <SettingsRow
        icon={LayoutDashboard}
        title={t('home.edit')}
        text={t(isPhone ? 'settings.start.edit.phone' : 'settings.start.edit.hint')}
        onClick={() => void navigate('/', { state: { overlay: 'home-edit' } })}
      />
      <SettingsRow
        icon={isPhone ? PanelBottom : PanelLeft}
        title={t(isPhone ? 'settings.start.bar' : 'settings.start.side')}
        text={shown.length ? shown.map((m) => t(m.title)).join(', ') : t(isPhone ? 'settings.start.bar.empty' : 'settings.start.side.empty')}
        onClick={() => void navigate('/einstellungen', { state: { overlay: isPhone ? 'areas' : 'side-edit' } })}
      />
      <AreasRow />
    </SettingsGroup>
  );
}

export default function SettingsPage() {
  const { preference, setPreference } = useTheme();
  const { level: noticeLevel, setLevel: setNoticeLevel } = useNoticeLevel();

  return (
    <>
      {/* Nur am Handy: Dort kommt man über die Startseite hierher */}
      <Button asChild variant="ghost" className="-ml-3 mb-2 text-muted-foreground md:hidden">
        <Link to="/">
          <ArrowLeft aria-hidden />
          {t('settings.back')}
        </Link>
      </Button>
      <PageHeader notFirst title={t('module.settings')} />
      <div className="max-w-2xl gap-8 lg:max-w-none lg:columns-2">
        <SettingsGroup title={t('settings.account')}>
          <AccountSection />
        </SettingsGroup>
        <SettingsGroup title={t('settings.group.households')} hint={t('households.hint')}>
          <HouseholdsSection />
        </SettingsGroup>
        <SettingsGroup title={t('settings.appearance')} hint={t('settings.appearance.hint')}>
          <div className="px-4 py-3">
            <p className="font-medium">{t('settings.theme')}</p>
            <Choice label={t('settings.theme')} options={themeOptions} value={preference} onChange={setPreference} />
          </div>
        </SettingsGroup>
        <StartGroup />
        <SettingsGroup title={t('settings.group.notices')} hint={t('settings.notices.hint')}>
          <div className="px-4 py-3">
            <p className="font-medium">{t('settings.notices')}</p>
            <Choice label={t('settings.notices')} options={noticeOptions} value={noticeLevel} onChange={setNoticeLevel} />
            <p className="mt-2 text-sm text-muted-foreground">{t(`settings.notices.text.${noticeLevel}`)}</p>
          </div>
        </SettingsGroup>
        <SettingsGroup title={t('settings.group.data')}>
          <SyncSection />
          <ExportSection />
          <ImportSection />
          <PhotoUsageRow />
        </SettingsGroup>
        <SettingsGroup title={t('settings.about')}>
          <SettingsRow icon={Info} title={t('app.name')} text={t('settings.about.version', { version: __APP_VERSION__ })} />
        </SettingsGroup>
      </div>
    </>
  );
}
