import { useRef, type RefObject } from 'react';
import { useLocation } from 'react-router';
import { Plus, Search } from 'lucide-react';
import { HouseholdSwitcher } from '@/shared/household/HouseholdSwitcher';
import { t } from '@/shared/i18n';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { useMediaQuery } from '@/shared/lib/useMediaQuery';
import { cn } from '@/shared/lib/utils';
import { currentSide, nextSide, nowKnown, sideAreas } from '@/shared/modules/layout';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useModules } from '@/shared/modules/ModulesContext';
import type { Navigation } from '@/shared/modules/navigation';
import type { ModuleManifest } from '@/shared/modules/types';
import { SEARCH_PATH } from '@/shared/search/types';
import { SyncIndicator } from '@/shared/sync/SyncIndicator';
import { AddList, ArrangeSheet, DragChip, RemoveButton, StepButtons } from '@/shared/ui/arranging';
import { Button } from '@/shared/ui/button';
import { useArrange, useEditFocus, useGlide, useLeave } from '@/shared/ui/useArrange';
import { Logo } from './Logo';
import { isInside, SideAllButton, SideNavItem, toItem } from './NavItem';

const searchItem = { path: SEARCH_PATH, label: t('search.title'), icon: Search, accent: 'default' as const, shortcut: '/' };

/**
 * Seitenleiste (PC): „Start“, „Suche“, selbst gewählte Bereiche, „Alle“ und fest ganz unten die Einstellungen. Einen Bereich lange drücken
 * oder „Alle“ → „Seitenleiste bearbeiten“ bearbeitet sie an Ort und Stelle (docs/VISION.md 6.6c). Die schmale Leiste klappt dabei über der Seite auf.
 */
export function SideBar({
  nav,
  sheetOpen,
  onAll,
  asideRef,
}: {
  nav: Navigation<ModuleManifest>;
  /** Blatt „Alle Bereiche“ ist offen */
  sheetOpen: boolean;
  /** öffnet und schließt es */
  onAll: { show: () => void; hide: () => void };
  asideRef: RefObject<HTMLElement | null>;
}) {
  const { pathname, state } = useLocation();
  const modules = useModules();
  const { change } = useLayout();
  const edit = useHistoryOverlay('side-edit');
  const add = useHistoryOverlay('side-add');
  const editing = edit.open || add.open;
  const compact = !useMediaQuery('(min-width: 64rem)') && !editing;
  const sheet = sheetOpen ? { close: onAll.hide } : undefined;

  const free = nav.areas.filter((m) => !nav.side.includes(m));
  const inOtherArea = free.some((m) => isInside(pathname, m.path));
  const update = (next: (ids: string[]) => string[]) =>
    change((l) => {
      const now = currentSide(l, modules);
      return { side: nextSide(nav.areas, now, next(sideAreas(nav.areas, now).map((m) => m.id))), sideKnown: nowKnown(l.sideKnown, modules) };
    });

  const scroller = useRef<HTMLDivElement>(null);
  const overlay = (state as { overlay?: string } | null)?.overlay;
  const arrange = useArrange({
    saved: nav.side.map((m) => m.id),
    editing,
    onEdit: edit.show,
    // Bearbeitet man gerade die Startseite oder ist etwas anderes offen, bliebe es sonst nicht stehen
    blocked: Boolean(overlay),
    onSave: (ids) => update(() => ids),
    nameOf: (id) => t(nav.side.find((m) => m.id === id)!.title),
    scroller,
  });
  const { grid, ids, dom, dragged, ghost, selected, said } = arrange;
  useGlide(grid, ids.join());
  useLeave(edit.open, edit.hide, () => asideRef.current);

  const doneRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  useEditFocus(editing, arrange.held, doneRef, () => asideRef.current?.querySelector<HTMLElement>('[data-side-all]'));

  const fixed = cn('transition-opacity duration-150', editing && 'opacity-35');
  const row = (item: ReturnType<typeof toItem>, key?: string) => (
    <div key={key ?? item.path} inert={editing} className={cn('shrink-0', fixed)}>
      <SideNavItem item={item} compact={compact} active={sheetOpen ? false : undefined} sheet={sheet} />
    </div>
  );
  const draggedArea = nav.side.find((m) => m.id === dragged);

  return (
    <>
      {editing ? <div aria-hidden onClick={edit.hide} className="fixed inset-0 z-40 hidden bg-overlay pc:block" /> : null}
      {/* Bei offenem Blatt liegt sie darüber, nur ihre Punkte bleiben bedienbar */}
      <aside ref={asideRef} className={cn('sticky top-0 hidden h-dvh w-[76px] shrink-0 pc:block pc-wide:w-64', sheetOpen && 'z-60', editing && 'z-45')}>
        <div
          className={cn(
            'flex h-full flex-col gap-6 border-r border-border bg-background px-3 py-5 pc-wide:px-4 [@media(max-height:560px)]:gap-2 [@media(max-height:560px)]:py-2',
            editing && 'w-64 shadow-float pc-wide:shadow-none',
          )}
        >
          {editing ? (
            <div className="flex h-9 shrink-0 items-center justify-between gap-2 px-1 pc-wide:px-2">
              <h2 className="min-w-0 text-[15px] leading-tight font-bold">{t('side.edit')}</h2>
              <Button ref={doneRef} data-side-done onClick={edit.hide}>
                {t('common.done')}
              </Button>
            </div>
          ) : (
            <div className="flex h-9 shrink-0 items-center gap-2.5 px-1 pc-wide:px-2">
              <Logo className="size-9 shrink-0" />
              <span className="hidden text-[17px] font-bold tracking-[0.02em] pc-wide:inline">{t('app.name')}</span>
            </div>
          )}
          <div inert={editing} className={cn('hidden pc-wide:block', fixed)}>
            <HouseholdSwitcher className="w-full" />
          </div>
          <nav aria-label={t('nav.main')} className={cn('flex min-h-0 flex-1 flex-col gap-2', sheetOpen && 'pointer-events-auto')}>
            {editing ? <p className="sr-only">{t('side.edit.hint')}</p> : null}
            <p aria-live="polite" className="sr-only">
              {said}
            </p>
            {/* Reicht die Höhe nicht, rollen nur die Bereiche; die Einstellungen bleiben immer sichtbar */}
            <div ref={scroller} className="-m-1 flex min-h-0 flex-1 scrollbar-none flex-col gap-1 overflow-y-auto overscroll-contain p-1">
              {nav.start ? row(toItem(nav.start)) : null}
              {row(searchItem)}
              <ul
                ref={grid}
                aria-label={t('side.areas')}
                onDragStart={(event) => event.preventDefault()}
                className={cn('flex shrink-0 flex-col gap-1 select-none [-webkit-touch-callout:none]', !ids.length && 'hidden')}
              >
                {dom.map((id) => {
                  const area = nav.side.find((m) => m.id === id)!;
                  return (
                    <li key={id} data-area={id} style={{ order: ids.indexOf(id) }} className="relative">
                      <div className={cn('rounded-lg', selected === id && 'inset-ring-2 inset-ring-primary', dragged === id && 'opacity-30')}>
                        {/* Immer derselbe Link, sonst verlöre der Finger beim langen Drücken seinen Bereich */}
                        <SideNavItem
                          item={toItem(area)}
                          compact={compact}
                          active={sheetOpen ? false : undefined}
                          sheet={sheet}
                          choose={editing ? { on: selected === id, toggle: () => arrange.toggle(id) } : undefined}
                        />
                      </div>
                      {editing && !dragged ? (
                        <RemoveButton
                          label={t('side.remove', { name: t(area.title) })}
                          onClick={() => {
                            arrange.deselect();
                            update((now) => now.filter((x) => x !== id));
                            doneRef.current?.focus({ preventScroll: true });
                          }}
                          className="top-0 right-0"
                        />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {editing && free.length ? (
                <button
                  ref={addRef}
                  type="button"
                  aria-haspopup="dialog"
                  onClick={add.show}
                  className="flex min-h-11 shrink-0 items-center gap-3 rounded-lg border-2 border-dashed border-input px-2.5 text-[15px] font-medium text-muted-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <Plus aria-hidden className="size-5" />
                  {t('home.icons.add')}
                </button>
              ) : null}
              <div inert={editing} className={cn('shrink-0', fixed)}>
                <SideAllButton compact={compact} active={sheetOpen || inOtherArea} open={sheetOpen} onClick={sheetOpen ? onAll.hide : onAll.show} />
              </div>
            </div>
            {selected ? <StepButtons arrange={arrange} vertical /> : null}
            <div className="border-t border-border pt-2">{nav.fromHome.map((m) => row(toItem(m)))}</div>
          </nav>
          {/* Sync-Zustand unten in der Seitenleiste */}
          <div inert={editing} className={fixed}>
            <SyncIndicator className="pc-wide:hidden" />
            <SyncIndicator withLabel className="hidden pc-wide:flex" />
          </div>
        </div>
      </aside>
      {draggedArea ? <DragChip item={draggedArea} ghost={ghost} /> : null}
      <ArrangeSheet open={add.open} onClose={add.hide} title={t('side.add.title')} hint={t('side.add.hint')} opener={addRef} fallback={doneRef}>
        <AddList
          items={free}
          switchedOff={[]}
          labelOf={(name) => t('side.add', { name })}
          onAdd={(id) => {
            update((now) => (now.includes(id) ? now : [...now, id]));
            if (free.length === 1) add.hide();
          }}
        />
      </ArrangeSheet>
    </>
  );
}
