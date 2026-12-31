/** A chunky progress bar. The numbers are always written beside it, so screen readers skip the bar. */
export function Meter({ part, whole }: { part: number; whole: number }) {
  const done = whole ? Math.round((part / whole) * 100) : 0
  return <span className="meter" aria-hidden>{done > 0 && <i style={{ width: `${done}%` }} />}</span>
}
