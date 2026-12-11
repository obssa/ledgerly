-- Evenbooks core schema, part 151: every company has a main warehouse.
--
-- The story so far. A document with stock lines names the warehouse its goods leave from or arrive in (025), and
-- nothing moves stock without one. But a company started with no warehouse at all, and nothing chose one for a
-- document that did not name it: a quote for a stock product became a sales order, was confirmed, and was refused only
-- at its delivery note ("Choose the warehouse the goods leave from"), on a form with no warehouse to choose.
--
-- This part gives the application a warehouse to fall back on, and keeps it there:
--
--   1. warehouses.is_default marks a company's main warehouse: at most one per company, and always an active one
--      (an archived warehouse takes no new stock, so it cannot be the one chosen when none is named).
--   2. A company with no warehouse at all gets "Main warehouse". A company whose warehouses are all archived is left
--      as it is: its owner archived them, and restores one or adds another.
--   3. Each company's oldest active warehouse is marked as its main one.
--
-- New companies get theirs when they are set up (SetUpCompany), and the first warehouse a company adds becomes its
-- main one (WarehouseController); which document takes it is decided in the application (DocumentWarehouse).
-- Row-level security and the grants on warehouses are unchanged: no new table, and the application role still
-- cannot delete a warehouse (024).

ALTER TABLE warehouses ADD COLUMN is_default boolean NOT NULL DEFAULT false;
ALTER TABLE warehouses ADD CONSTRAINT warehouses_default_is_active CHECK (NOT is_default OR is_active);
CREATE UNIQUE INDEX warehouses_one_default ON warehouses (company_id) WHERE is_default;

INSERT INTO warehouses (company_id, name)
SELECT c.id, 'Main warehouse' FROM companies c
 WHERE NOT EXISTS (SELECT 1 FROM warehouses w WHERE w.company_id = c.id);

UPDATE warehouses w SET is_default = true
 WHERE w.id = (SELECT x.id FROM warehouses x WHERE x.company_id = w.company_id AND x.is_active ORDER BY x.created_at, x.id LIMIT 1);
