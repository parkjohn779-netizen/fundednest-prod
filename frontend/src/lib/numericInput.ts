/**
 * Sanitizers for numeric form fields rendered as type="text".
 *
 * These fields are deliberately NOT type="number": number inputs silently
 * swallow anything they can't parse mid-keystroke - a pasted "4,407", a
 * comma typed from a locale habit, even a stray space - which reads as
 * "the field is frozen" to the user, and in the worst case leaves the
 * field empty right before a submit (this exact failure wiped a trader's
 * take profit in production: the input rejected their typing, the field
 * went blank, and the blank was submitted as a "clear"). Text inputs
 * accept every keystroke and these strip the value to a valid number
 * instead. Pair with inputMode="decimal"/"numeric" so mobile keyboards
 * still show digits.
 */
export function sanitizeDecimal(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  const firstDot = cleaned.indexOf(".");
  if (firstDot === -1) return cleaned;
  return cleaned.slice(0, firstDot + 1) + cleaned.slice(firstDot + 1).replace(/\./g, "");
}

export function sanitizeInteger(raw: string): string {
  return raw.replace(/[^0-9]/g, "");
}
