import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { t } from '@/shared/i18n';
import { buildNavigation } from '@/shared/modules/navigation';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { useModules } from '@/shared/modules/ModulesContext';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { PageHeader } from '@/shared/ui/page-header';

/** „Mehr“: alle Bereiche, die nicht in der unteren Leiste Platz haben. */
export default function MorePage() {
  const { hidden } = useHiddenModules();
  const { more } = buildNavigation(useModules(), hidden);

  return (
    <>
      <PageHeader title={t('nav.moreTitle')} />
      <p className="max-w-[60ch] pb-6 text-muted-foreground">{t('nav.moreIntro')}</p>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {more.map((m) => (
          <li key={m.id} className="min-w-0">
            <Link
              to={m.path}
              className="flex min-h-[72px] items-center gap-4 rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:bg-accent"
            >
              <ModuleIcon icon={m.icon} accent={m.accent} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{t(m.title)}</span>
                {m.description ? (
                  <span className="block truncate text-sm text-muted-foreground">{t(m.description)}</span>
                ) : null}
              </span>
              <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
