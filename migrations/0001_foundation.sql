CREATE TABLE colleges (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  synthetic INTEGER NOT NULL DEFAULT 0 CHECK (synthetic IN (0, 1))
) STRICT;

-- Composite references prevent assignments and inventory from crossing colleges.
CREATE TABLE departments (
  id TEXT PRIMARY KEY,
  college_id TEXT NOT NULL REFERENCES colleges(id),
  name TEXT NOT NULL,
  UNIQUE (college_id, id)
) STRICT;

CREATE TABLE labs (
  id TEXT PRIMARY KEY,
  college_id TEXT NOT NULL,
  department_id TEXT NOT NULL,
  name TEXT NOT NULL,
  UNIQUE (college_id, id),
  FOREIGN KEY (college_id, department_id) REFERENCES departments(college_id, id)
) STRICT;

CREATE TABLE locations (
  id TEXT PRIMARY KEY,
  college_id TEXT NOT NULL,
  lab_id TEXT NOT NULL,
  name TEXT NOT NULL,
  UNIQUE (college_id, lab_id, id),
  FOREIGN KEY (college_id, lab_id) REFERENCES labs(college_id, id)
) STRICT;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  college_id TEXT NOT NULL REFERENCES colleges(id),
  issuer TEXT NOT NULL,
  subject TEXT NOT NULL,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
  UNIQUE (issuer, subject),
  UNIQUE (college_id, id)
) STRICT;

-- All timestamps are UTC Unix seconds. Only lab assignments are active in this slice.
CREATE TABLE role_grants (
  id TEXT PRIMARY KEY,
  college_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  lab_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN (
    'administrator', 'principal', 'lab_in_charge', 'storekeeper',
    'purchase_officer', 'auditor', 'faculty', 'technician',
    'head_of_department', 'inspector', 'committee_member', 'finance_delegate'
  )),
  starts_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > starts_at),
  revoked_at INTEGER,
  FOREIGN KEY (college_id, user_id) REFERENCES users(college_id, id),
  FOREIGN KEY (college_id, lab_id) REFERENCES labs(college_id, id)
) STRICT;

CREATE INDEX role_grants_by_user ON role_grants (user_id, college_id, lab_id);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
) STRICT;

CREATE INDEX sessions_by_expiry ON sessions (expires_at);

CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  college_id TEXT NOT NULL,
  lab_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  tag TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL,
  model TEXT NOT NULL,
  serial_number TEXT COLLATE NOCASE,
  condition TEXT NOT NULL CHECK (condition IN ('working', 'in_repair', 'faulty')),
  UNIQUE (college_id, tag),
  UNIQUE (college_id, serial_number),
  FOREIGN KEY (college_id, lab_id, location_id) REFERENCES locations(college_id, lab_id, id)
) STRICT;

CREATE INDEX assets_by_lab ON assets (college_id, lab_id, id);
