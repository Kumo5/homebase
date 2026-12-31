import { describe, expect, it, vi } from 'vitest';
import { catchShared } from './shareTarget';

function open(search: string) {
  const setItem = vi.fn();
  const replaceState = vi.fn();
  catchShared({ location: { href: `https://kumo5.github.io/homebase/${search}` }, history: { state: null, replaceState }, sessionStorage: { setItem } });
  return { stored: setItem.mock.calls[0]?.[1] as string | undefined, address: replaceState.mock.calls[0]?.[2] ? String(replaceState.mock.calls[0][2]) : null };
}

describe('Teilen-Menü', () => {
  it('nimmt den Text aus der Adresse und merkt ihn', () => {
    const text = encodeURIComponent('Schau mal: https://rezepte.example.com/lasagne?x=1');
    expect(open(`?geteilt_titel=Lasagne&geteilt_text=${text}#/einkauf`)).toEqual({
      stored: 'Lasagne\nSchau mal: https://rezepte.example.com/lasagne?x=1',
      address: 'https://kumo5.github.io/homebase/#/einkauf',
    });
  });
  it('Leeres wird entfernt, aber nicht gemerkt; andere Adressen bleiben unberührt', () => {
    expect(open('?geteilt_text=')).toEqual({ stored: undefined, address: 'https://kumo5.github.io/homebase/' });
    expect(open('?q=1#/rezepte')).toEqual({ stored: undefined, address: null });
  });
});
