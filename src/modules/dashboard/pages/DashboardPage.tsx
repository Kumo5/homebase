import { useState } from 'react';
import { Sprout } from 'lucide-react';
import { t } from '@/shared/i18n';
import { formatLongDate, partOfDay } from '@/shared/i18n/format';
import { EmptyState } from '@/shared/ui/empty-state';
import { PageHeader } from '@/shared/ui/page-header';

export default function DashboardPage() {
  const [now] = useState(() => new Date());
  const greeting = t(`dashboard.greeting.${partOfDay(now)}`);

  return (
    <>
      <PageHeader kicker={formatLongDate(now)} title={greeting} />
      <EmptyState icon={Sprout} title={t('dashboard.empty.title')} text={t('dashboard.empty.text')} />
    </>
  );
}
