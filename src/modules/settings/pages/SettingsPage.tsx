import { GraduationCap, Info, LayoutDashboard, PanelLeft, Shapes, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router';
import { t } from '@/shared/i18n';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { useIsApp } from '@/shared/lib/useMediaQuery';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useModules } from '@/shared/modules/ModulesContext';
import { buildNavigation } from '@/shared/modules/navigation';
import { useTheme } from '@/shared/theme/ThemeProvider';
import type { ThemePreference } from '@/shared/theme/theme';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { type NoticeLevel, useNoticeLevel } from '@/shared/ui/notify';
import { PageHeader } from '@/shared/ui/page-header';
import { Switch } from '@/shared/ui/switch';
import { Intro } from '@/shared/welcome/Intro';
import { editionDay, NewsList } from '@/shared/welcome/NewsList';
import { useEditions } from '@/shared/welcome/useNews';
import { AccountSection } from '../components/AccountSection';
import { Choice } from '../components/Choice';
import { ExportSection } from '../components/ExportSection';
import { HouseholdsSection } from '../components/HouseholdsSection';
import { ImportSection } from '../components/ImportSection';
import { PhotoUsageRow } from '../components/PhotoUsageRow';
import { PushRow } from '../components/PushRow';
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

/** Startseite und am PC die Seitenleiste: führt zu den Stellen, an denen man sie bearbeitet */
function StartGroup() {
  const navigate = useNavigate();
  const isApp = useIsApp();
  const modules = useModules();
  const { hidden } = useHiddenModules();
  const { layout } = useLayout();
  const { side } = buildNavigation(modules, hidden, layout);
  return (
    <SettingsGroup title={t(isApp ? 'settings.group.start' : 'settings.group.startSide')}>
      <SettingsRow
        icon={LayoutDashboard}
        title={t('home.edit')}
        text={t(isApp ? 'settings.start.edit.phone' : 'settings.start.edit.hint')}
        onClick={() => void navigate('/', { state: { overlay: 'home-edit' } })}
      />
      {isApp ? null : (
        <SettingsRow
          icon={PanelLeft}
          title={t('settings.start.side')}
          text={side.length ? side.map((m) => t(m.title)).join(', ') : t('settings.start.side.empty')}
          onClick={() => void navigate('/einstellungen', { state: { overlay: 'side-edit' } })}
        />
      )}
      <AreasRow />
    </SettingsGroup>
  );
}

/** „Was ist neu“ zum Nachlesen und die Einführung noch einmal */
function WelcomeRows() {
  const editions = useEditions();
  const intro = useHistoryOverlay('settings-intro');
  return (
    <>
      <SettingsSheetRow name="news" icon={Sparkles} title={t('news.title')} text={editions[0] ? t('news.latest', { date: editionDay(editions[0].id) }) : t('news.none')}>
        <NewsList editions={editions} dated />
      </SettingsSheetRow>
      <SettingsRow icon={GraduationCap} title={t('intro.title')} text={t('intro.row')} onClick={intro.show} />
      <Intro ownStep open={intro.open} onClose={intro.hide} />
    </>
  );
}

export default function SettingsPage() {
  const { preference, setPreference } = useTheme();
  const { level: noticeLevel, setLevel: setNoticeLevel } = useNoticeLevel();

  return (
    <>
      <PageHeader title={t('module.settings')} />
      <div className="pc:max-w-2xl gap-8 pc-wide:max-w-none pc-wide:columns-2">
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
        <SettingsGroup title={t('settings.group.notices')}>
          <PushRow />
          <div className="px-4 py-3">
            <p className="font-medium">{t('settings.notices')}</p>
            <Choice label={t('settings.notices')} options={noticeOptions} value={noticeLevel} onChange={setNoticeLevel} />
            <p className="mt-2 text-sm text-muted-foreground">{t(`settings.notices.text.${noticeLevel}`)} {t('settings.notices.hint')}</p>
          </div>
        </SettingsGroup>
        <SettingsGroup title={t('settings.group.data')}>
          <SyncSection />
          <ExportSection />
          <ImportSection />
          <PhotoUsageRow />
        </SettingsGroup>
        <SettingsGroup title={t('settings.about')}>
          <WelcomeRows />
          <SettingsRow icon={Info} title={t('app.name')} text={t('settings.about.version', { version: __APP_VERSION__ })} />
        </SettingsGroup>
      </div>
    </>
  );
}
