import { useId, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { accentClasses } from '@/shared/modules/accent';

/** Bausteine der Seiten „Aufgaben“ und „Putzplan“ */

export function Section({ title, alert, children }: { title: string; alert?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className={cn('px-1 text-sm font-semibold', alert ? 'text-destructive' : 'text-muted-foreground')}>
        {title}
      </h2>
      <ul data-motion-card className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">{children}</ul>
    </section>
  );
}

/** Ansichten der Seite, immer eine davon gewählt */
export function ViewSwitch<V extends string>({ views, active, onChange }: { views: readonly { name: V; label: string }[]; active: V; onChange: (view: V) => void }) {
  return (
    <div role="group" aria-label={t('tasks.view.label')} className="grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-muted p-1">
      {views.map(({ name, label }) => (
        <button
          key={name}
          type="button"
          aria-pressed={active === name}
          onClick={() => onChange(name)}
          className={cn(
            'min-h-11 rounded-lg px-1 text-sm font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
            active === name ? 'bg-primary font-semibold text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Immer sichtbar */
export function SearchField({ accent, label, value, onChange }: { accent: 'tasks' | 'cleaning'; label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative">
      <Search aria-hidden className={cn('pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2', accentClasses[accent].text)} />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        placeholder={label}
        enterKeyHint="search"
        className={cn(selectClass, 'pr-11 pl-11 [&::-webkit-search-cancel-button]:hidden')}
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={t('tasks.search.clear')}
          className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <X aria-hidden className="size-4" />
        </button>
      ) : null}
    </div>
  );
}
