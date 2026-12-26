-- Keep identification and label artwork off the inventory until acceptance.
ALTER TABLE incoming_assets ADD COLUMN serial_number TEXT;
ALTER TABLE incoming_assets ADD COLUMN locator TEXT;
ALTER TABLE incoming_assets ADD COLUMN modules TEXT;

-- One predetermined line per position for the synthetic receipt exercise.
CREATE TABLE stock_deliveries (
  college_id TEXT NOT NULL,
  stock_id TEXT NOT NULL,
  invoice TEXT NOT NULL,
  folio TEXT NOT NULL,
  archive_reference TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  received_on TEXT NOT NULL,
  register_from TEXT,
  PRIMARY KEY (college_id, stock_id),
  UNIQUE (college_id, folio),
  FOREIGN KEY (college_id, stock_id) REFERENCES stock_balances(college_id, id)
) STRICT;

-- Matching, setting aside and reopening a delivery never touch usable stock.
-- A separate revision invalidates any review made before a change of state.
CREATE TABLE delivery_checks (
  college_id TEXT NOT NULL,
  stock_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  state TEXT NOT NULL CHECK (state IN ('matched', 'quarantined', 'pending', 'accepted')),
  actor_id TEXT NOT NULL,
  recorded_at INTEGER NOT NULL DEFAULT (unixepoch()),
  reference TEXT,
  PRIMARY KEY (college_id, stock_id, revision),
  FOREIGN KEY (college_id, stock_id) REFERENCES stock_deliveries(college_id, stock_id),
  FOREIGN KEY (college_id, actor_id) REFERENCES users(college_id, id),
  FOREIGN KEY (college_id, reference) REFERENCES stock_movements(college_id, reference),
  CHECK ((state = 'accepted') = (reference IS NOT NULL))
) STRICT;

CREATE VIEW delivery_status AS
SELECT d.*, coalesce(c.revision, 0) AS revision, coalesce(c.state, 'pending') AS state
FROM stock_deliveries d
LEFT JOIN delivery_checks c ON c.college_id = d.college_id AND c.stock_id = d.stock_id
  AND c.revision = (SELECT max(revision) FROM delivery_checks
                    WHERE college_id = d.college_id AND stock_id = d.stock_id);
