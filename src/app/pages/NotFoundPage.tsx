import { MapPinOff } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useGoHome } from '@/shared/lib/homeEntry';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';

export default function NotFoundPage() {
  return (
    <EmptyState
      icon={MapPinOff}
      title={t('notFound.title')}
      action={
        <Button onClick={useGoHome()}>{t('notFound.action')}</Button>
      }
    />
  );
}
