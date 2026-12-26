-- Tagged assets remain indivisible stock units. Lots count whole base units.
CREATE UNIQUE INDEX assets_by_college_id ON assets (college_id, id);

CREATE TABLE catalogue_items (
  college_id TEXT NOT NULL REFERENCES colleges(id),
  code TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL,
  unit TEXT NOT NULL CHECK (length(trim(unit)) > 0),
  PRIMARY KEY (college_id, code)
) STRICT;

CREATE TABLE asset_catalogue (
  college_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  item_code TEXT NOT NULL,
  PRIMARY KEY (college_id, asset_id),
  FOREIGN KEY (college_id, asset_id) REFERENCES assets(college_id, id),
  FOREIGN KEY (college_id, item_code) REFERENCES catalogue_items(college_id, code)
) STRICT;

CREATE TABLE consumable_lots (
  college_id TEXT NOT NULL,
  code TEXT NOT NULL COLLATE NOCASE,
  lab_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  item_code TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  received_on TEXT,
  PRIMARY KEY (college_id, code),
  FOREIGN KEY (college_id, item_code) REFERENCES catalogue_items(college_id, code),
  FOREIGN KEY (college_id, lab_id, location_id) REFERENCES locations(college_id, lab_id, id)
) STRICT;

CREATE INDEX lots_by_lab ON consumable_lots (college_id, lab_id, code);

ALTER TABLE assets ADD COLUMN purchased_on TEXT;

CREATE TABLE asset_history (
  id TEXT PRIMARY KEY,
  college_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  lab_id TEXT NOT NULL,
  occurred_on TEXT,
  title TEXT NOT NULL,
  notes TEXT NOT NULL,
  register_reference TEXT,
  archive_reference TEXT,
  FOREIGN KEY (college_id, asset_id) REFERENCES assets(college_id, id),
  FOREIGN KEY (college_id, lab_id) REFERENCES labs(college_id, id)
) STRICT;

CREATE INDEX history_by_asset ON asset_history (college_id, asset_id, lab_id, occurred_on, id);

CREATE TABLE asset_qr_labels (
  college_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  locator TEXT PRIMARY KEY CHECK (length(locator) = 32 AND locator NOT GLOB '*[^0-9a-f]*'),
  modules TEXT NOT NULL,
  UNIQUE (college_id, asset_id),
  FOREIGN KEY (college_id, asset_id) REFERENCES assets(college_id, id)
) STRICT;
