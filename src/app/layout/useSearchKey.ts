import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { SEARCH_PATH } from '@/shared/search/types';

/** Taste „/“ öffnet die Suche, aber nie beim Schreiben, bei offenem Blatt oder Menü oder zusammen mit Strg, Alt, Cmd */
export function useSearchKey(): void {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.altKey || event.metaKey || event.isComposing || event.defaultPrevented) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.isContentEditable || target?.closest('input, textarea, select')) return;
      if (document.querySelector('[role=dialog], [role=alertdialog], [role=menu]')) return;
      // Firefox öffnet sonst seine Schnellsuche
      event.preventDefault();
      if (pathname !== SEARCH_PATH) return void navigate(SEARCH_PATH);
      const input = document.querySelector<HTMLInputElement>('input[data-global-search]');
      input?.focus();
      input?.select();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [navigate, pathname]);
}
