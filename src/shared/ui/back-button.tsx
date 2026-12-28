import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';

/** „← Alle Notizen“ als erste Zeile einer Einzelansicht. Auf Handy und iPad steht das Haus-Symbol davor. */
export function BackButton({ onClick, children, className }: { onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <div className={cn('page-top mb-2', className)}>
      <Button variant="ghost" className="max-w-full text-muted-foreground app:px-2 pc:-ml-3" onClick={onClick}>
        <ArrowLeft />
        {children}
      </Button>
    </div>
  );
}
