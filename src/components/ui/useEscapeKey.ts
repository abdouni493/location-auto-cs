import { useEffect, useRef } from 'react';

/**
 * Ferme une fenêtre avec la touche Échap. Les fenêtres empilées (une
 * confirmation ouverte au-dessus d'une fiche) ne se ferment qu'une à la fois :
 * seule la plus récente réagit.
 */
const stack: Array<() => void> = [];

export function useEscapeKey(active: boolean, onClose: () => void): void {
  const latest = useRef(onClose);
  latest.current = onClose;

  useEffect(() => {
    if (!active) return;
    const handler = () => latest.current();
    stack.push(handler);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && stack[stack.length - 1] === handler) handler();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const i = stack.lastIndexOf(handler);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [active]);
}
