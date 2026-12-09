// "34 1/2" -> 34.5, "3/4" -> 0.75, "24" -> 24
export function fractionToDecimal(text: string): number {
  const s = text.trim();
  const m = s.match(/^(?:(\d+)\s)?(\d+)\/(\d+)$/);
  if (m) return (m[1] ? Number(m[1]) : 0) + Number(m[2]) / Number(m[3]);
  return parseFloat(s);
}
