import { Link } from 'react-router';
import { MapPinOff } from 'lucide-react';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';

export default function NotFoundPage() {
  return (
    <EmptyState
      icon={MapPinOff}
      title={t('notFound.title')}
      action={
        <Button asChild>
          <Link to="/">{t('notFound.action')}</Link>
        </Button>
      }
    />
  );
}
