/**
 * What is typed against each thing owed on Pay bills and Receive a payment, kept by the id of the bill, invoice or
 * journal item and not by its place in the list. The list is drawn again when a credit is applied above the form (a
 * bill settled in full leaves it, another owes less): kept by id, every amount typed stays with its own row and the
 * form is not started again, so nothing typed is lost.
 */
export type TypedById = Record<string, string>;

/** The amounts in the order of the rows shown; a row with nothing typed is empty. */
export function typedList(by: TypedById, ids: string[]): string[] {
  return ids.map((id) => by[id] ?? "");
}

/** Amounts given in the order of the rows shown (a spread, pay all), by id. */
export function typedById(ids: string[], list: string[]): TypedById {
  return Object.fromEntries(ids.map((id, i) => [id, list[i] ?? ""]));
}
