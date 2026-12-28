import { House } from 'lucide-react';
import { Link } from 'react-router';
import { t } from '@/shared/i18n';
import { useGoHome } from '@/shared/lib/homeEntry';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';

/** Haus-Symbol auf Handy und iPad, oben links auf jeder Seite außer der Startseite (AppShell). Der Platz daneben: `page-top` in globals.css. */
export function HomeButton({ className }: { className?: string }) {
  const goHome = useGoHome();
  return (
    <Button asChild variant="ghost" size="icon" className={cn('text-muted-foreground pc:hidden', className)}>
      <Link
        to="/"
        aria-label={t('nav.home')}
        title={t('nav.home')}
        onClick={(event) => {
          event.preventDefault();
          goHome();
        }}
      >
        <House aria-hidden className="size-[22px]" />
      </Link>
    </Button>
  );
}
