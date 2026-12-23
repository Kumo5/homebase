import { useEffect, useRef, useState, type ReactNode } from 'react';
import { rectSortingStrategy, SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import type { ModuleManifest } from '@/shared/modules/types';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { DragHandle, moveKey, SortableRoot, useSortableRow } from '@/shared/ui/sortable';

type AreaItem = Pick<ModuleManifest, 'id' | 'title' | 'icon' | 'accent'>;

/** Bereiche ordnen: eine Zeile je Bereich mit Griff links und einer Aktion rechts (Startseite, Handy-Leiste). */
export function ArrangeList<M extends AreaItem>({
  items,
  label,
  onReorder,
  renderAction,
  gridClassName,
}: {
  items: readonly M[];
  label: string;
  onReorder: (ids: string[]) => void;
  renderAction: (item: M) => ReactNode;
  /** mehrspaltig (Tablet/PC), dann darf auch seitlich gezogen werden */
  gridClassName?: string;
}) {
  // Sofort umsortieren; sobald die gespeicherten Daten zurückkommen, gelten diese
  const [order, setOrder] = useState(items);
  const [saved, setSaved] = useState(items);
  if (saved !== items) {
    setSaved(items);
    setOrder(items);
  }

  function handleMove(_scope: string, activeKey: string, overKey: string) {
    const next = moveKey(order.map((m) => m.id), activeKey, overKey);
    setOrder(next.map((id) => order.find((m) => m.id === id)!));
    onReorder(next);
  }

  return (
    <SortableRoot onMove={handleMove} freeDirection={Boolean(gridClassName)}>
      <ul aria-label={label} className={cn('grid gap-2', gridClassName)}>
        <SortableContext
          items={order.map((m) => `area:${m.id}`)}
          strategy={gridClassName ? rectSortingStrategy : verticalListSortingStrategy}
        >
          {order.map((m) => (
            <ArrangeRow key={m.id} item={m} action={renderAction(m)} />
          ))}
        </SortableContext>
      </ul>
    </SortableRoot>
  );
}

function ArrangeRow({ item, action }: { item: AreaItem; action: ReactNode }) {
  const name = t(item.title);
  const sortable = useSortableRow(`area:${item.id}`, name);
  return (
    <li
      ref={sortable.setNodeRef}
      style={sortable.style}
      className={cn(
        'flex min-h-[60px] min-w-0 items-center gap-2 rounded-xl border border-border bg-card py-1 pr-1.5 pl-0.5',
        sortable.isDragging && 'shadow-float ring-2 ring-primary',
      )}
    >
      <DragHandle {...sortable.handleProps} />
      <ModuleIcon icon={item.icon} accent={item.accent} size="sm" />
      <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{name}</span>
      {action}
    </li>
  );
}

/** Zeile ohne Griff für alles, was gerade nicht gezeigt wird (gestrichelt), mit Aktion zum Hinzufügen */
export function InactiveRow({ item, action }: { item: AreaItem; action?: ReactNode }) {
  return (
    <li className="flex min-h-[60px] min-w-0 items-center gap-2 rounded-xl border border-dashed border-input py-1 pr-1.5 pl-3">
      <ModuleIcon icon={item.icon} accent={item.accent} size="sm" />
      <span className="min-w-0 flex-1 font-semibold text-muted-foreground [overflow-wrap:anywhere]">{t(item.title)}</span>
      {action}
    </li>
  );
}

/**
 * Tastatur: Aus- und Einblenden setzt die Zeile in eine andere Liste, der Fokus ginge dabei verloren. Vor der Änderung
 * `keepFocus(id)` aufrufen; sobald sich `changed` ändert, bekommt der Knopf mit `data-area-action={id}` den Fokus zurück.
 */
export function useKeepFocus(changed: unknown): (id: string) => void {
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    if (!wanted.current) return;
    document.querySelector<HTMLElement>(`[data-area-action="${wanted.current}"]`)?.focus({ preventScroll: true });
    wanted.current = null;
  }, [changed]);
  return (id) => {
    wanted.current = id;
  };
}

/** Wird gerade per Tastatur gezogen? Dann bricht Escape nur das Verschieben ab und schließt nicht das Blatt. */
export function isSorting(): boolean {
  return Boolean(document.querySelector('[aria-roledescription="sortable"][aria-pressed="true"]'));
}
