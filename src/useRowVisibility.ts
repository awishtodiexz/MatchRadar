import { useCallback, useState } from 'react';

const lists = new WeakMap<Element, IntersectionObserver>();
const notify = new WeakMap<Element, (visible: boolean) => void>();

function observe(list: Element) {
  let observer = lists.get(list);
  if (!observer) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) notify.get(entry.target)?.(entry.isIntersecting);
      },
      { root: list, rootMargin: '200px 0px 360px' },
    );
    lists.set(list, observer);
  }
  return observer;
}

export function useRowVisibility(dense: boolean, initiallyVisible: boolean) {
  const [nearby, setNearby] = useState(initiallyVisible);
  const watch = useCallback((row: HTMLElement | null) => {
    const list = row?.closest('.match-list');
    if (!row || !list) return;
    const observer = observe(list);
    notify.set(row, setNearby);
    observer.observe(row);
    return () => {
      observer.unobserve(row);
      notify.delete(row);
    };
  }, []);
  const enabled = dense && typeof IntersectionObserver !== 'undefined';
  return { watch: enabled ? watch : undefined, visible: !enabled || nearby };
}
