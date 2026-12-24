import { Component, createRef, type ReactNode } from 'react';
import { calm, drawCheck, EASING } from '@/shared/lib/motion';
import { cn } from '@/shared/lib/utils';
import { planMotion, type Box } from './list-motion-plan';

const DURATION = 220;
const FADE = 130;
/** So lange nach einer Handlung zählt die nächste Änderung der Liste als deren Folge */
const ARMED = 800;
/** Bewegt sich mehr als das auf einmal, springt die Liste lieber gleich an ihren Platz */
const MOST = 60;

type Snapshot = { boxes: Box<HTMLElement>[]; top: number; height: number };

type Props = {
  /**
   * Was gerade gezeigt wird (Liste, Filter, Suche …). Ändert es sich, ist es eine andere Ansicht: Sie steht sofort da.
   */
  scope: string;
  className?: string;
  children: ReactNode;
};

/**
 * Lässt Listeneinträge nach einer eigenen Handlung an ihren neuen Platz gleiten (docs/DESIGN.md §3).
 *
 * - Vor dem Speichern `ref.current?.arm()` aufrufen. Ohne das bewegt sich nichts, also auch nicht, wenn Änderungen
 *   anderer Personen ankommen, gefiltert oder gesucht wird.
 * - Einträge tragen `data-motion="<Schlüssel>"`, ihre Karte `data-motion-card`. Direkte Kinder zählen von selbst; was sonst
 *   unter einer Karte steht (Knopf), braucht auch `data-motion`, sonst fährt es nicht mit.
 * - Flüssig auch bei langen Listen: Die neue Liste steht sofort fertig da, danach verschiebt und überblendet nur noch
 *   die Grafikeinheit (`transform`, `opacity`), und nur, was zu sehen ist. Höhen werden nie animiert, denn dabei müsste
 *   der Browser die ganze Liste in jedem Bild neu ausrechnen.
 * - Tippen geht währenddessen weiter. Kommt die nächste Änderung, geht es von der Stelle aus weiter, die man gerade sieht.
 */
export class ListMotion extends Component<Props> {
  private root = createRef<HTMLDivElement>();
  private armedUntil = 0;
  private running: Animation[] = [];
  private undo: (() => void)[] = [];
  private rims = new Map<Element, Element>();
  private timer = 0;

  arm() {
    if (!calm()) this.armedUntil = performance.now() + ARMED;
  }

  override getSnapshotBeforeUpdate(prev: Props): Snapshot | null {
    if (prev.scope !== this.props.scope) {
      this.armedUntil = 0;
      this.settle();
      return null;
    }
    return performance.now() < this.armedUntil ? { boxes: this.measure(), ...this.frame() } : null;
  }

  override componentDidUpdate(_props: Props, _state: unknown, snapshot: Snapshot | null) {
    const root = this.root.current;
    if (!snapshot || !root) return;
    const before = snapshot.boxes;
    // Neu gezeichnet, aber nichts verschoben: Laufendes ungestört lassen
    const now = this.elements();
    const { top, height } = this.frame();
    const same = now.length === before.length && now.every((el, i) => el === before[i]!.id);
    if (same && Math.abs(top - snapshot.top) < 0.5 && height === snapshot.height) return;

    this.settle();
    const after = this.measure();
    const plan = planMotion(before, after, { top: 0, bottom: window.innerHeight });
    if (plan.moves.length + plan.fresh.length + plan.gone.length > MOST) return;
    const parents = new Map(after.map((b) => [b.id, b.parent]));

    for (const { id, by } of plan.resized) this.growCard(id, by);
    for (const move of plan.moves) {
      if (move.flown) {
        this.lift(move.id, parents);
        // Nur gerade Abgehaktes; was schon einen Haken hatte, wandert bloß (z. B. beim Öffnen des Verlaufs)
        const was = move.source!;
        if ('motionTicked' in was.dataset || !was.querySelector('[aria-checked="true"]')) drawCheck(move.id);
      }
      this.play(move.id, [
        { transform: `translateY(${move.from}px)`, opacity: 1 },
        { transform: `translateY(${move.to}px)`, opacity: move.to ? 0 : 1 },
      ]);
    }
    const landing = new Set(plan.moves.filter((m) => m.flown).flatMap((m) => ancestors(m.id, parents)));
    for (const id of plan.fresh) {
      // Eine neue Gruppe, in die gerade etwas hineingleitet, steht gleich da; sonst sähe man das Gleiten nicht
      if (!landing.has(id)) this.play(id, [{ transform: 'translateY(-10px)', opacity: 0 }, { transform: 'none', opacity: 1 }]);
    }
    // Was weiterlebt, ist im verblassenden Abbild seiner alten Gruppe nicht noch einmal zu sehen
    const alive = new Set(after.map((b) => b.key));
    for (const move of plan.moves) if (move.source) alive.add(move.source.dataset.motion);
    const tops = (boxes: Box<HTMLElement>[]) => new Map(boxes.map((b) => [b.id, b.top]));
    const [topBefore, topAfter] = [tops(before), tops(after)];
    for (const box of plan.gone) {
      // Fährt mit der Karte mit, in der es stand (z. B. wenn die Seite kürzer wird und nachrutscht)
      const card = box.parent && topAfter.has(box.parent) ? box.parent : null;
      const shift = card ? topBefore.get(card)! - topAfter.get(card)! : snapshot.top - top;
      this.fadeOut(root, box, shift, alive);
    }

    if (this.running.length || this.undo.length) this.timer = window.setTimeout(() => this.settle(), DURATION + 80);
  }

  override componentWillUnmount() {
    this.settle();
  }

  private frame() {
    const root = this.root.current;
    return { top: root?.getBoundingClientRect().top ?? 0, height: root?.offsetHeight ?? 0 };
  }

  private elements(): HTMLElement[] {
    const root = this.root.current;
    if (!root) return [];
    const all = root.querySelectorAll<HTMLElement>(':scope > *, [data-motion], [data-motion-card]');
    return [...all].filter((el) => !el.closest('[data-motion-helper]'));
  }

  /** Wo alles gerade zu sehen ist, laufende Bewegungen eingerechnet */
  private measure(): Box<HTMLElement>[] {
    const root = this.root.current;
    const elements = this.elements();
    const known = new Set(elements);
    return elements.map((el) => {
      let parent = el.parentElement;
      while (parent && parent !== root && !known.has(parent)) parent = parent.parentElement;
      const rect = el.getBoundingClientRect();
      const rim = this.rims.get(el);
      return {
        id: el,
        key: el.dataset.motion,
        from: el.dataset.motionFrom,
        parent: parent === root ? null : parent,
        card: 'motionCard' in el.dataset,
        top: rect.top,
        height: rim ? rim.getBoundingClientRect().bottom - rect.top : rect.height,
      };
    });
  }

  private play(el: Element, frames: Keyframe[], duration = DURATION) {
    this.running.push(el.animate(frames, { duration, easing: EASING, fill: 'forwards' }));
  }

  /** Alles sofort an seinen Platz und Hilfselemente weg */
  private settle() {
    window.clearTimeout(this.timer);
    for (const animation of this.running) animation.cancel();
    for (const step of this.undo.reverse()) step();
    this.running = [];
    this.undo = [];
    this.rims.clear();
  }

  private style(el: HTMLElement, styles: Partial<Record<'position' | 'zIndex' | 'overflow' | 'isolation' | 'background', string>>) {
    for (const [name, value] of Object.entries(styles) as [keyof typeof styles, string][]) {
      const old = el.style[name];
      el.style[name] = value;
      this.undo.push(() => {
        el.style[name] = old;
      });
    }
  }

  /** Wandernder Eintrag: über allem anderen und nicht von seiner neuen Karte abgeschnitten */
  private lift(el: HTMLElement, parents: ReadonlyMap<HTMLElement, HTMLElement | null>) {
    // Deckend, aber im Ton der neuen Karte (die abgehakte ist halb durchsichtig)
    const card = el.closest('[data-motion-card]');
    const tone = card ? getComputedStyle(card).backgroundColor : 'var(--card)';
    this.style(el, { position: 'relative', zIndex: '1', background: `linear-gradient(${tone}, ${tone}) var(--background)` });
    for (const outer of ancestors(el, parents)) {
      this.style(outer, 'motionCard' in outer.dataset ? { overflow: 'visible' } : { position: 'relative', zIndex: '1' });
    }
  }

  private add(parent: Element, el: HTMLElement, first = false) {
    el.dataset.motionHelper = '';
    el.setAttribute('aria-hidden', 'true');
    el.inert = true;
    if (first) parent.prepend(el);
    else parent.append(el);
    this.undo.push(() => el.remove());
  }

  /**
   * Der untere Kartenrand fährt mit. Die Karte hat schon ihre neue Höhe; ein nachgemachter Rand gleitet vom alten zum
   * neuen Platz, und ein gestreckter Streifen füllt das Stück dazwischen (Karte schrumpft) oder deckt es ab (sie wächst).
   */
  private growCard(card: HTMLElement, by: number) {
    const look = getComputedStyle(card);
    const radius = parseFloat(look.borderBottomLeftRadius) || 0;
    const line = parseFloat(look.borderBottomWidth) || 0;
    const gap = Math.abs(by);
    const shrinks = by < 0;
    const strip = (bottom: number, height: number, inner: string) => {
      const el = document.createElement('div');
      el.style.cssText = `position:absolute;z-index:-1;pointer-events:none;border:0;left:${-line}px;right:${-line}px;bottom:${bottom}px;height:${height}px;background:var(--background)`;
      if (inner) {
        const fill = document.createElement('div');
        fill.style.cssText = `position:absolute;inset:0;box-sizing:border-box;background:${look.backgroundColor};border:${line}px solid ${look.borderBottomColor};border-top:0;${inner}`;
        el.append(fill);
      }
      this.add(card, el, true);
      return el;
    };
    this.style(card, { position: 'relative', isolation: 'isolate', overflow: 'visible' });
    const bar = strip(shrinks ? radius - line - gap : -line, gap, shrinks ? 'border-bottom:0' : '');
    const rim = strip(-line, radius, `border-radius:0 0 ${radius}px ${radius}px`);
    bar.style.transformOrigin = shrinks ? 'top' : 'bottom';
    this.play(bar, [{ transform: 'scaleY(1)' }, { transform: 'scaleY(0)' }]);
    this.play(rim, [{ transform: `translateY(${-by}px)` }, { transform: 'none' }]);
    this.rims.set(card, rim);
  }

  /** Weggefallenes blendet als Abbild an seinem alten Platz aus */
  private fadeOut(root: HTMLElement, box: Box<HTMLElement>, shift: number, alive: ReadonlySet<string | undefined>) {
    const copy = box.id.cloneNode(true) as HTMLElement;
    for (const el of copy.querySelectorAll<HTMLElement>('[data-motion]')) {
      if (alive.has(el.dataset.motion)) el.style.visibility = 'hidden';
    }
    for (const el of [copy, ...copy.querySelectorAll('[id]')]) el.removeAttribute('id');
    const frame = root.getBoundingClientRect();
    Object.assign(copy.style, {
      position: 'absolute',
      left: '0',
      right: '0',
      top: `${box.top - shift - frame.top}px`,
      height: `${box.height}px`,
      margin: '0',
      pointerEvents: 'none',
    });
    this.add(root, copy);
    // Gerade abgehakt: Den Haken kurz stehen lassen, sonst sähe man ihn nicht
    const ticked = 'motionTicked' in box.id.dataset;
    if (ticked) drawCheck(copy);
    this.play(copy, [{ transform: `translateY(${shift}px)` }, { transform: 'none' }]);
    this.play(copy, [{ opacity: 1 }, ...(ticked ? [{ opacity: 1, offset: 0.4 }] : []), { opacity: 0 }], ticked ? DURATION : FADE);
  }

  override render() {
    return (
      <div ref={this.root} className={cn('relative', this.props.className)}>
        {this.props.children}
      </div>
    );
  }
}

function ancestors<T>(id: T, parents: ReadonlyMap<T, T | null>): T[] {
  const chain: T[] = [];
  for (let up = parents.get(id) ?? null; up !== null; up = parents.get(up) ?? null) chain.push(up);
  return chain;
}
