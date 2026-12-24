import { useLayoutEffect, useState, type RefObject } from 'react';

/** Oberkante im Dokument. Bewusst ohne getBoundingClientRect: Das zählte Rollen und laufende Bewegungen mit. */
function topOf(element: HTMLElement): number {
  let top = 0;
  for (let node: Element | null = element; node instanceof HTMLElement; node = node.offsetParent) top += node.offsetTop;
  return top;
}

/** Platz in Pixeln von der Oberkante des Elements bis zum unteren Rand (am Handy bis zur Leiste), damit die Seite selbst nicht rollt */
export function useRoom(ref: RefObject<HTMLElement | null>): number {
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    const main = element?.closest('main');
    const page = element?.closest('[data-calendar]');
    const content = page?.parentElement;
    if (!element || !main || !page || !content) return;
    const measure = () => {
      const below = parseFloat(getComputedStyle(main).paddingBottom) + parseFloat(getComputedStyle(page).marginBottom);
      setRoom(Math.floor(window.innerHeight - topOf(element) - below));
    };
    measure();
    // Darüber kann etwas wachsen oder schrumpfen: ganztägige Termine, ein Hinweis. Nicht `main` beobachten, das ist am PC nie niedriger als der Bildschirm.
    const watcher = new ResizeObserver(measure);
    watcher.observe(content);
    window.addEventListener('resize', measure);
    return () => {
      watcher.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [ref]);
  return room;
}
