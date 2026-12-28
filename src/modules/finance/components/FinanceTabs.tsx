import { useLayoutEffect, useRef } from 'react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { VIEWS, type View } from './views';

/** Die fünf Reiter in einer Zeile. Am Handy lässt sie sich schieben, der gewählte rückt ins Bild. */
export function FinanceTabs({ active, onChange }: { active: View; onChange: (view: View) => void }) {
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tab = bar.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (bar.current && tab) bar.current.scrollLeft = tab.offsetLeft - (bar.current.clientWidth - tab.offsetWidth) / 2;
  }, [active]);
  return (
    <div ref={bar} role="group" aria-label={t('finance.tab.label')} className="relative scrollbar-none flex overflow-x-auto border-b border-border app:-mx-4 app:px-4">
      {VIEWS.map((view) => (
        <button
          key={view}
          type="button"
          aria-pressed={active === view}
          onClick={() => onChange(view)}
          className={cn(
            'min-h-12 shrink-0 rounded-t-lg border-b-3 px-3 whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset',
            active === view ? 'border-mod-finance font-semibold' : 'border-transparent font-medium text-muted-foreground hover:text-foreground',
          )}
        >
          {t(`finance.tab.${view}`)}
        </button>
      ))}
    </div>
  );
}
