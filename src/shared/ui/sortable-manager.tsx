import { useEffect, useState, type ReactNode } from 'react';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { ArrowLeft, Pencil, Plus } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { PageHeader } from '@/shared/ui/page-header';
import { DragHandle, moveKey, SortableRoot, useSortableRow } from '@/shared/ui/sortable';

export type ManagerRow = {
  id: string;
  name: string;
  /** Symbol links (z. B. Kategorie-Symbol) */
  leading?: ReactNode;
  /** kleine Zusatzzeile unter dem Namen */
  sub?: ReactNode;
  /** Vorlesetext des Bearbeiten-Knopfs, muss den sichtbaren Namen enthalten */
  editLabel: string;
};

/**
 * Verwaltungsseite mit Reihenfolge per Griff (Kategorien, Geschäfte, Prioritäten, Lagerorte): Zurück, Titel,
 * „Neu …“, Hinweis, sortierbare Liste; antippen = bearbeiten.
 * Die neue Reihenfolge erscheint sofort (lokaler Zustand); sobald die gespeicherten Daten zurückkommen, gelten diese.
 */
export function SortableManager({
  backLabel,
  title,
  hint,
  newLabel,
  rows,
  empty,
  onBack,
  onNew,
  onEdit,
  onReorder,
}: {
  /** Text des Zurück-Knopfs (jedes Modul nennt sein Ziel) */
  backLabel: string;
  title: string;
  hint: string;
  newLabel: string;
  rows: readonly ManagerRow[];
  /** Text, wenn es noch nichts gibt */
  empty?: string;
  onBack: () => void;
  onNew: () => void;
  onEdit: (id: string) => void;
  onReorder: (ids: string[]) => void;
}) {
  const [order, setOrder] = useState(rows);
  useEffect(() => setOrder(rows), [rows]);

  function handleMove(_scope: string, activeKey: string, overKey: string) {
    const ids = moveKey(
      order.map((r) => r.id),
      activeKey,
      overKey,
    );
    const byId = new Map(order.map((r) => [r.id, r]));
    setOrder(ids.map((id) => byId.get(id)!));
    onReorder(ids);
  }

  return (
    <div className="max-w-2xl">
      <Button variant="ghost" className="-ml-3 mb-2 text-muted-foreground" onClick={onBack}>
        <ArrowLeft />
        {backLabel}
      </Button>
      <PageHeader
        notFirst
        title={title}
        actions={
          <Button onClick={onNew}>
            <Plus />
            {newLabel}
          </Button>
        }
      />
      <p className="pb-4 text-muted-foreground">{hint}</p>
      {order.length === 0 && empty ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-5 text-muted-foreground">{empty}</p>
      ) : (
        <SortableRoot onMove={handleMove}>
          <ul className="rounded-2xl border border-border bg-card">
            <SortableContext items={order.map((r) => `c:${r.id}`)} strategy={verticalListSortingStrategy}>
              {order.map((row) => (
                <ManagerRowItem key={row.id} row={row} onEdit={onEdit} />
              ))}
            </SortableContext>
          </ul>
        </SortableRoot>
      )}
    </div>
  );
}

function ManagerRowItem({ row, onEdit }: { row: ManagerRow; onEdit: (id: string) => void }) {
  const sortable = useSortableRow(`c:${row.id}`, row.name);
  return (
    <li
      ref={sortable.setNodeRef}
      style={sortable.style}
      className={cn(
        'flex min-h-14 items-center gap-1 border-b border-border bg-card pr-1 first:rounded-t-2xl last:rounded-b-2xl last:border-b-0',
        sortable.isDragging && 'rounded-xl shadow-lg',
      )}
    >
      <button
        type="button"
        onClick={() => onEdit(row.id)}
        aria-label={row.editLabel}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-lg py-2 pl-4 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {row.leading}
        <span className="min-w-0 flex-1">
          <span className="block break-words">{row.name}</span>
          {row.sub ? <span className="block text-sm text-muted-foreground">{row.sub}</span> : null}
        </span>
        <Pencil aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <DragHandle {...sortable.handleProps} />
    </li>
  );
}
