export function wheelScrollX(strip: HTMLElement | null) {
  if (!strip) return;
  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const max = strip.scrollWidth - strip.clientWidth;
    if (max <= 0) return;
    const delta = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 16 : event.deltaY;
    if ((delta < 0 && strip.scrollLeft <= 0) || (delta > 0 && strip.scrollLeft >= max - 1)) return;
    event.preventDefault();
    strip.scrollBy({ left: delta });
  };
  strip.addEventListener('wheel', onWheel, { passive: false });
  return () => strip.removeEventListener('wheel', onWheel);
}
