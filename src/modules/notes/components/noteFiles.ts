import { createContext, useContext } from 'react';

/** Ein Bild des Textes, auf dem gezeichnet wird */
export type DrawOn = {
  url: string;
  path: string;
  /** Beschreibung mit Größe und Seite */
  alt: string;
  /** Wo es gerade steht */
  getPos: () => number | undefined;
};

/** Öffnet das Zeichenblatt. Es gehört dem Textfeld, nicht dem Bild: Ändert jemand anders das Bild, bleiben die Striche. */
export const DrawContext = createContext<((on: DrawOn) => void) | null>(null);
export const useDraw = () => useContext(DrawContext)!;
