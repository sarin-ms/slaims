-- One position per tagged unit or lot in the two-lab pilot.
CREATE TABLE stock_balances (
  college_id TEXT NOT NULL,
  id TEXT NOT NULL,
  lab_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  item_code TEXT NOT NULL,
  lot_code TEXT,
  asset_id TEXT,
  on_hand INTEGER NOT NULL CHECK (on_hand BETWEEN 0 AND 2147483647),
  version INTEGER NOT NULL CHECK (version >= 0),
  PRIMARY KEY (college_id, id),
  UNIQUE (college_id, lab_id, location_id, id),
  UNIQUE (college_id, lot_code),
  UNIQUE (college_id, asset_id),
  FOREIGN KEY (college_id, lab_id, location_id) REFERENCES locations(college_id, lab_id, id),
  FOREIGN KEY (college_id, item_code) REFERENCES catalogue_items(college_id, code),
  FOREIGN KEY (college_id, lot_code) REFERENCES consumable_lots(college_id, code),
  FOREIGN KEY (college_id, asset_id) REFERENCES assets(college_id, id),
  CHECK (
    (lot_code IS NOT NULL AND lot_code = id AND asset_id IS NULL)
    OR (asset_id IS NOT NULL AND asset_id = id AND lot_code IS NULL AND on_hand = 1)
    OR (asset_id IS NULL AND lot_code IS NULL AND version = 0 AND on_hand = 0)
  )
) STRICT;

-- A pre-identified delivery stays out of the equipment register until accepted.
CREATE TABLE incoming_assets (
  college_id TEXT NOT NULL,
  stock_id TEXT NOT NULL,
  tag TEXT NOT NULL COLLATE NOCASE,
  kind TEXT NOT NULL,
  model TEXT NOT NULL,
  PRIMARY KEY (college_id, stock_id),
  UNIQUE (college_id, tag),
  FOREIGN KEY (college_id, stock_id) REFERENCES stock_balances(college_id, id)
) STRICT;

CREATE TABLE command_receipts (
  college_id TEXT NOT NULL,
  command_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  lab_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  result TEXT NOT NULL CHECK (json_valid(result)),
  guard_ok INTEGER NOT NULL CONSTRAINT stock_precondition CHECK (guard_ok = 1),
  PRIMARY KEY (college_id, command_id),
  FOREIGN KEY (college_id, actor_id) REFERENCES users(college_id, id),
  FOREIGN KEY (college_id, lab_id) REFERENCES labs(college_id, id)
) STRICT;

CREATE TABLE stock_movements (
  sequence INTEGER PRIMARY KEY,
  college_id TEXT NOT NULL,
  lab_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  stock_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  command_id TEXT,
  reference TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('opening','receipt','issue','return')),
  delta INTEGER NOT NULL,
  unit TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  evidence TEXT NOT NULL COLLATE NOCASE,
  issue_reference TEXT,
  posted_at INTEGER NOT NULL DEFAULT (unixepoch()),
  effective_on TEXT,
  UNIQUE (college_id, reference),
  UNIQUE (college_id, command_id),
  UNIQUE (college_id, stock_id, version),
  FOREIGN KEY (college_id, lab_id, location_id, stock_id)
    REFERENCES stock_balances(college_id, lab_id, location_id, id),
  FOREIGN KEY (college_id, command_id) REFERENCES command_receipts(college_id, command_id),
  FOREIGN KEY (college_id, actor_id) REFERENCES users(college_id, id),
  FOREIGN KEY (college_id, issue_reference) REFERENCES stock_movements(college_id, reference),
  CHECK ((operation = 'return') = (issue_reference IS NOT NULL)),
  CHECK ((operation = 'issue' AND delta < 0) OR
         (operation IN ('receipt','return') AND delta > 0) OR
         (operation = 'opening' AND delta >= 0 AND version = 1))
) STRICT;

CREATE UNIQUE INDEX stock_receipt_lines ON stock_movements (college_id, stock_id, evidence)
  WHERE operation = 'receipt';
CREATE INDEX stock_returns ON stock_movements (college_id, issue_reference);

CREATE TABLE stock_audit (
  college_id TEXT NOT NULL,
  reference TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  recorded_at INTEGER NOT NULL DEFAULT (unixepoch()),
  before_quantity INTEGER NOT NULL,
  after_quantity INTEGER NOT NULL,
  PRIMARY KEY (college_id, reference),
  FOREIGN KEY (college_id, reference) REFERENCES stock_movements(college_id, reference),
  FOREIGN KEY (college_id, actor_id) REFERENCES users(college_id, id)
) STRICT;

CREATE TRIGGER preserve_stock_movements BEFORE UPDATE ON stock_movements
BEGIN
  SELECT RAISE(ABORT, 'Posted movements are immutable');
END;
CREATE TRIGGER retain_stock_movements BEFORE DELETE ON stock_movements
BEGIN
  SELECT RAISE(ABORT, 'Posted movements are immutable');
END;
