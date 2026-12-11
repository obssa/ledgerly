/* Module 4: choosing the warehouse on a form that moves goods (151). The API decides again on every call. */

/** A warehouse in use, as a form offers it; `main` marks the company's main warehouse. */
export interface WarehouseChoice { id: string; name: string; main?: boolean }

/** The warehouses in use, the main one first, as the forms offer them. */
export function warehouseChoices(warehouses: { id: string; name: string; is_active: boolean; is_default?: boolean }[]): WarehouseChoice[] {
  return warehouses.filter((w) => w.is_active).map((w) => ({ id: w.id, name: w.name, ...(w.is_default ? { main: true } : {}) }));
}

/**
 * The warehouse a form starts on: the one wanted (the draft's or the order's) while it is offered, else the main
 * warehouse, else the first. Undefined only when none is offered.
 */
export function pickWarehouse(warehouses: WarehouseChoice[], wanted?: string | null): string | undefined {
  if (wanted && warehouses.some((w) => w.id === wanted)) return wanted;
  return (warehouses.find((w) => w.main) ?? warehouses[0])?.id;
}

/** Whether the warehouse a saved draft names is no longer offered (archived since), so the form starts on another. */
export function warehouseReplaced(warehouses: WarehouseChoice[], wanted?: string | null): boolean {
  return Boolean(wanted) && warehouses.length > 0 && !warehouses.some((w) => w.id === wanted);
}
