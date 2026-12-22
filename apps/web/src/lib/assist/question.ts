/**
 * Whether what is typed in the search box reads as a question for the guide and not a page's name: it starts with a
 * question word, ends with a question mark, or is three words or more. Kept apart from the search itself, so the
 * search box can tell without loading what the assistant knows.
 */
export function looksLikeQuestion(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (t.length < 4) return false;
  return /^(how|what|why|where|when|who|which|can|could|do|does|is|are|should|i)\b/.test(t) || t.endsWith("?") || t.split(/\s+/).length >= 3;
}
