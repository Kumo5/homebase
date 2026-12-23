import type { CSSProperties, ReactNode } from 'react';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
  type Modifier,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';

/**
 * Sortieren per Drag & Drop (Phase 3b, @dnd-kit).
 * - Gezogen wird nur am Griff (44 px): Scrollen und Antippen der Zeile bleiben zuverlässig, auch auf dem Handy.
 * - Nur senkrecht (außer `freeDirection`); Tastatur geht auch (Leertaste aufnehmen, Pfeile bewegen, Leertaste ablegen).
 * - IDs haben die Form „<bereich>:<id>“. Ein Element kann nur innerhalb seines Bereichs abgelegt werden
 *   (z. B. ein Artikel nur in seiner Kategorie, eine Kategorie nur zwischen Kategorien).
 */

const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 });

export function sortableScope(id: string): string {
  return id.slice(0, id.lastIndexOf(':'));
}
export function sortableKey(id: string): string {
  return id.slice(id.lastIndexOf(':') + 1);
}

const sameScope: CollisionDetection = (args) => {
  const scope = sortableScope(String(args.active.id));
  return closestCenter({
    ...args,
    droppableContainers: args.droppableContainers.filter((c) => sortableScope(String(c.id)) === scope),
  });
};

/**
 * Tastatur: Pfeiltasten springen nur zu Zielen im selben Bereich. Ohne diesen Filter landet eine Kategorie
 * beim Pfeil nach oben auf einer Artikelzeile und bleibt beim Ablegen stehen.
 */
const sameScopeKeyboard: KeyboardCoordinateGetter = (event, args) => {
  const { active, droppableContainers } = args.context;
  if (!active) return sortableKeyboardCoordinates(event, args);
  const scope = sortableScope(String(active.id));
  // sortableKeyboardCoordinates nutzt nur getEnabled() und get()
  const scoped = {
    getEnabled: () => droppableContainers.getEnabled().filter((c) => sortableScope(String(c.id)) === scope),
    get: (id: Parameters<typeof droppableContainers.get>[0]) => droppableContainers.get(id),
  } as unknown as typeof droppableContainers;
  return sortableKeyboardCoordinates(event, { ...args, context: { ...args.context, droppableContainers: scoped } });
};

function label(data: unknown, fallback: string): string {
  return (data as { label?: string } | undefined)?.label ?? fallback;
}

const announcements: Announcements = {
  onDragStart: ({ active }) => t('sort.a11y.start', { name: label(active.data.current, '') }),
  onDragOver: ({ active, over }) =>
    over ? t('sort.a11y.over', { name: label(active.data.current, ''), over: label(over.data.current, '') }) : undefined,
  onDragEnd: ({ active }) => t('sort.a11y.end', { name: label(active.data.current, '') }),
  onDragCancel: ({ active }) => t('sort.a11y.cancel', { name: label(active.data.current, '') }),
};

/** Rahmen für eine oder mehrere sortierbare Listen. onMove bekommt Bereich, gezogenes und Ziel-Element. */
export function SortableRoot({
  children,
  onMove,
  freeDirection = false,
}: {
  children: ReactNode;
  /** für mehrspaltige Listen: auch seitlich ziehen */
  freeDirection?: boolean;
  onMove: (scope: string, activeKey: string, overKey: string) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sameScopeKeyboard }),
  );
  function handleEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const scope = sortableScope(String(active.id));
    if (scope !== sortableScope(String(over.id))) return;
    onMove(scope, sortableKey(String(active.id)), sortableKey(String(over.id)));
  }
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={sameScope}
      modifiers={freeDirection ? [] : [verticalOnly]}
      onDragEnd={handleEnd}
      accessibility={{ announcements, screenReaderInstructions: { draggable: t('sort.a11y.instructions') } }}
    >
      {children}
    </DndContext>
  );
}

/** Für ein sortierbares Element: Ref/Stil fürs Element, Props für den Griff */
export function useSortableRow(id: string, name: string) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id,
    data: { label: name },
  });
  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    position: 'relative',
    zIndex: isDragging ? 20 : undefined,
  };
  return {
    setNodeRef,
    style,
    isDragging,
    handleProps: { ref: setActivatorNodeRef, ...attributes, ...listeners, 'aria-label': t('sort.handle', { name }) },
  };
}

/** Griff ⠿ (44 × 44 px, touch-action: none, damit der Finger zieht statt scrollt) */
export function DragHandle({ className, ...props }: ReturnType<typeof useSortableRow>['handleProps'] & { className?: string }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing',
        className,
      )}
    >
      <GripVertical aria-hidden className="size-5" />
    </button>
  );
}

/** Neue Reihenfolge nach dem Ablegen: activeKey an die Stelle von overKey */
export function moveKey(keys: readonly string[], activeKey: string, overKey: string): string[] {
  const from = keys.indexOf(activeKey);
  const to = keys.indexOf(overKey);
  if (from < 0 || to < 0) return [...keys];
  const next = [...keys];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
