/**
 * 153: what the API said when it would not print a delivery note ("A void invoice has no delivery note."), as plain
 * text for the browser tab it opened in; its own words when it gave them.
 */
export function deliveryNoteRefusal(status: number, body: unknown): string {
  if (status === 404) return "Not found.";
  if (status === 403) return "Your role cannot print it.";
  const errors = (body as { errors?: Record<string, unknown> } | null)?.errors;
  const first = errors ? Object.values(errors).flat().find((m): m is string => typeof m === "string") : undefined;
  return first ?? "Only a posted invoice or cash sale prints a delivery note.";
}
