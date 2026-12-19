import { Suspense, useState } from 'react';
import { Sprout } from 'lucide-react';
import { t } from '@/shared/i18n';
import { formatLongDate, partOfDay } from '@/shared/i18n/format';
import { HouseholdSwitcher } from '@/shared/household/HouseholdSwitcher';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { useModules } from '@/shared/modules/ModulesContext';
import { EmptyState } from '@/shared/ui/empty-state';
import { PageHeader } from '@/shared/ui/page-header';

/**
 * Startseite: Begrüßung und die Kacheln der Bereiche (Manifest `dashboardTile`), die auf diesem Gerät
 * nicht ausgeblendet sind. Ohne Kacheln bleibt der freundliche Leerzustand.
 */
export default function DashboardPage() {
  const [now] = useState(() => new Date());
  const greeting = t(`dashboard.greeting.${partOfDay(now)}`);
  const modules = useModules();
  const { hidden } = useHiddenModules();
  const tiles = modules
    .filter((m) => m.dashboardTile && !hidden.has(m.id))
    .sort((a, b) => a.order - b.order);

  return (
    <>
      <PageHeader kicker={formatLongDate(now)} title={greeting} />
      {/* Handy und Tablet: Wechsler hier; am PC steht er in der Seitenleiste */}
      <HouseholdSwitcher className="mb-5 lg:hidden" />
      {tiles.length ? (
        <section aria-label={t('dashboard.tiles')} className="grid max-w-4xl gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tiles.map((m) => {
            const Tile = m.dashboardTile!;
            return (
              <Suspense key={m.id} fallback={<div className="h-32 rounded-2xl border border-border bg-card" aria-hidden />}>
                <Tile />
              </Suspense>
            );
          })}
        </section>
      ) : (
        <EmptyState icon={Sprout} title={t('dashboard.empty.title')} text={t('dashboard.empty.text')} />
      )}
    </>
  );
}
