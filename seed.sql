INSERT INTO colleges (id, name, synthetic) VALUES ('demo', 'Demo College', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO departments (id, college_id, name) VALUES
  ('el', 'demo', 'Electronics'),
  ('cs', 'demo', 'Computer Science')
ON CONFLICT (id) DO NOTHING;

INSERT INTO labs (id, college_id, department_id, name) VALUES
  ('electronics', 'demo', 'el', 'Electronics Lab'),
  ('computer', 'demo', 'cs', 'Computer Lab')
ON CONFLICT (id) DO NOTHING;

INSERT INTO locations (id, college_id, lab_id, name) VALUES
  ('bay-02', 'demo', 'electronics', 'Bay 02'),
  ('bay-04', 'demo', 'electronics', 'Bay 04'),
  ('bay-06', 'demo', 'electronics', 'Bay 06'),
  ('bay-07', 'demo', 'electronics', 'Bay 07'),
  ('bay-08', 'demo', 'electronics', 'Bay 08'),
  ('shelf-a04', 'demo', 'electronics', 'Shelf A-04'),
  ('desk-12', 'demo', 'computer', 'Desk 12'),
  ('desk-14', 'demo', 'computer', 'Desk 14'),
  ('desk-16', 'demo', 'computer', 'Desk 16'),
  ('fab', 'demo', 'computer', 'Fab station')
ON CONFLICT (id) DO NOTHING;

INSERT INTO users (id, college_id, issuer, subject, name, active) VALUES
  ('faculty', 'demo', 'local-demo', 'faculty', 'Maya Iyer', 1),
  ('storekeeper', 'demo', 'local-demo', 'storekeeper', 'Joseph Mathew', 1),
  ('lab-lead', 'demo', 'local-demo', 'lab-lead', 'Meera Shah', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_grants (id, college_id, user_id, lab_id, role, starts_at, expires_at, revoked_at) VALUES
  ('faculty-el', 'demo', 'faculty', 'electronics', 'faculty', 0, 4102444800, NULL),
  ('stores-el', 'demo', 'storekeeper', 'electronics', 'storekeeper', 0, 4102444800, NULL),
  ('stores-cs', 'demo', 'storekeeper', 'computer', 'storekeeper', 0, 4102444800, NULL),
  ('lead-cs', 'demo', 'lab-lead', 'computer', 'lab_in_charge', 0, 4102444800, NULL),
  ('expired-cs', 'demo', 'faculty', 'computer', 'faculty', 0, 1577836800, NULL),
  ('revoked-el', 'demo', 'faculty', 'electronics', 'storekeeper', 0, 4102444800, 1577836800)
ON CONFLICT (id) DO NOTHING;

INSERT INTO assets (id, college_id, lab_id, location_id, kind, tag, name, model, serial_number, condition) VALUES
  ('a-002', 'demo', 'electronics', 'bay-02', 'meter', 'EL-0164', 'Digital multimeter', 'Fluke 117', 'SN-26-0164', 'in_repair'),
  ('a-003', 'demo', 'electronics', 'bay-07', 'microscope', 'EL-0086', 'Stereo microscope', 'Olympus SZ61', 'SN-26-0086', 'working'),
  ('a-004', 'demo', 'electronics', 'bay-06', 'supply', 'EL-0021', 'DC power supply', 'Keysight E36312A', 'SN-26-0021', 'faulty'),
  ('a-005', 'demo', 'electronics', 'bay-08', 'board', 'EL-0038', 'Development board', 'Arduino Uno R3', 'SN-26-0038', 'working'),
  ('a-006', 'demo', 'computer', 'desk-12', 'pc', 'CS-0127', 'Desktop computer', 'Dell OptiPlex 7010', 'SN-26-0127', 'working'),
  ('a-007', 'demo', 'computer', 'fab', 'printer', 'CS-0105', '3D printer', 'Creality Ender 3', 'SN-26-0105', 'working'),
  ('a-008', 'demo', 'computer', 'desk-14', 'pc', 'CS-0142', 'Lab workstation', 'Lenovo ThinkStation P3', 'SN-26-0142', 'in_repair'),
  ('a-009', 'demo', 'computer', 'desk-16', 'pc', 'CS-0196', 'Desktop computer', 'Dell OptiPlex 7010', NULL, 'working')
ON CONFLICT (id) DO NOTHING;

INSERT INTO catalogue_items (college_id, code, name, unit) VALUES
  ('demo', 'OSC-DS1054Z', 'Digital oscilloscope', 'unit'),
  ('demo', 'DMM-117', 'Digital multimeter', 'unit'),
  ('demo', 'MIC-SZ61', 'Stereo microscope', 'unit'),
  ('demo', 'PSU-E36312A', 'DC power supply', 'unit'),
  ('demo', 'UNO-R3', 'Development board', 'unit'),
  ('demo', 'PC-7010', 'Desktop computer', 'unit'),
  ('demo', 'PRINT-E3', '3D printer', 'unit'),
  ('demo', 'WS-P3', 'Lab workstation', 'unit'),
  ('demo', 'FUSE-GLASS', 'Glass fuses', 'pieces'),
  ('demo', 'RJ45', 'RJ45 connectors', 'pieces')
ON CONFLICT (college_id, code) DO NOTHING;

WITH links (tag, item_code) AS (VALUES
  ('EL-0248', 'OSC-DS1054Z'), ('EL-0164', 'DMM-117'), ('EL-0086', 'MIC-SZ61'),
  ('EL-0021', 'PSU-E36312A'), ('EL-0038', 'UNO-R3'), ('CS-0127', 'PC-7010'),
  ('CS-0105', 'PRINT-E3'), ('CS-0142', 'WS-P3'), ('CS-0196', 'PC-7010')
)
INSERT INTO asset_catalogue (college_id, asset_id, item_code)
SELECT a.college_id, a.id, links.item_code
FROM assets a JOIN links ON a.tag = links.tag WHERE a.college_id = 'demo'
ON CONFLICT (college_id, asset_id) DO NOTHING;

-- Replace only the untouched Week 3 placeholder with the reconciled pilot lot.
UPDATE consumable_lots SET code = 'FU-092', location_id = 'shelf-a04', quantity = 0
WHERE college_id = 'demo' AND lab_id = 'electronics' AND location_id = 'bay-08'
  AND code = 'FUSE-DEMO-01' AND item_code = 'FUSE-GLASS' AND quantity = 24 AND received_on IS NULL
  AND NOT EXISTS (SELECT 1 FROM consumable_lots WHERE college_id = 'demo' AND code = 'FU-092')
  AND NOT EXISTS (SELECT 1 FROM stock_balances WHERE college_id = 'demo' AND lot_code = 'FUSE-DEMO-01');

INSERT INTO consumable_lots (college_id, code, lab_id, location_id, item_code, quantity, received_on)
SELECT 'demo', 'FU-092', 'electronics', 'shelf-a04', 'FUSE-GLASS', 0, NULL
WHERE NOT EXISTS (SELECT 1 FROM consumable_lots WHERE college_id = 'demo' AND code IN ('FUSE-DEMO-01','FU-092'));

INSERT INTO consumable_lots (college_id, code, lab_id, location_id, item_code, quantity, received_on) VALUES
  ('demo', 'RJ45-DEMO-01', 'computer', 'desk-14', 'RJ45', 40, NULL)
ON CONFLICT (college_id, code) DO NOTHING;

WITH events (id, tag, lab_id, occurred_on, title, notes, register_ref, archive_ref) AS (VALUES
  ('cs-0127-handover', 'CS-0127', 'computer', '2026-12-17',
   'Handover confirmed', 'One working desktop computer accepted at Desk 12.', 'TR-032', NULL)
)
INSERT INTO asset_history (
  id, college_id, asset_id, lab_id, occurred_on, title, notes, register_reference, archive_reference
)
SELECT events.id, a.college_id, a.id, events.lab_id, occurred_on, title, notes, register_ref, archive_ref
FROM assets a JOIN events ON a.tag = events.tag WHERE a.college_id = 'demo'
ON CONFLICT (id) DO NOTHING;

INSERT INTO stock_balances (college_id, id, lab_id, location_id, item_code, asset_id, on_hand, version)
SELECT a.college_id, a.id, a.lab_id, a.location_id, ac.item_code, a.id, 1, 1
FROM assets a JOIN asset_catalogue ac ON ac.college_id = a.college_id AND ac.asset_id = a.id
WHERE a.college_id = 'demo'
ON CONFLICT (college_id, id) DO NOTHING;

INSERT INTO stock_balances (college_id, id, lab_id, location_id, item_code, lot_code, on_hand, version)
SELECT college_id, code, lab_id, location_id, item_code, code, quantity,
  CASE WHEN code = 'FU-092' AND quantity = 0 THEN 0 ELSE 1 END
FROM consumable_lots WHERE college_id = 'demo'
ON CONFLICT (college_id, id) DO NOTHING;

-- Preserve Week 3 assets, including any oscilloscope already received.
INSERT INTO stock_movements (college_id, stock_id, lab_id, location_id, version, reference,
  operation, delta, unit, actor_id, reason, evidence, effective_on)
SELECT b.college_id, b.id, b.lab_id, b.location_id, 1,
  coalesce(h.register_reference, 'OP-' || b.id),
  CASE WHEN h.id IS NULL THEN 'opening' ELSE 'receipt' END,
  b.on_hand, i.unit, 'storekeeper', coalesce(h.notes, 'Verified pilot opening'),
  coalesce(h.archive_reference, 'DEMO/OPEN/' || b.id), h.occurred_on
FROM stock_balances b JOIN catalogue_items i ON i.college_id = b.college_id AND i.code = b.item_code
LEFT JOIN asset_history h ON h.college_id = b.college_id AND h.lab_id = b.lab_id
  AND h.asset_id = b.asset_id AND h.id = 'el-0248-receipt'
WHERE b.college_id = 'demo' AND b.version = 1
  AND NOT EXISTS (SELECT 1 FROM stock_movements WHERE college_id = b.college_id AND stock_id = b.id);

INSERT INTO stock_audit (college_id, reference, actor_id, before_quantity, after_quantity)
SELECT college_id, reference, actor_id, running - delta, running FROM (
  SELECT college_id, reference, actor_id, delta,
    sum(delta) OVER (PARTITION BY stock_id ORDER BY version) AS running
  FROM stock_movements WHERE college_id = 'demo' AND command_id IS NULL
) WHERE 1
ON CONFLICT (college_id, reference) DO NOTHING;

INSERT INTO stock_balances (college_id, id, lab_id, location_id, item_code, on_hand, version)
SELECT 'demo', 'a-001', 'electronics', 'bay-04', 'OSC-DS1054Z', 0, 0
WHERE NOT EXISTS (SELECT 1 FROM assets WHERE college_id = 'demo' AND tag = 'EL-0248')
ON CONFLICT (college_id, id) DO NOTHING;
INSERT INTO incoming_assets (college_id, stock_id, tag, kind, model, serial_number)
SELECT 'demo', 'a-001', 'EL-0248', 'scope', 'Rigol DS1054Z', 'SN-26-0248'
WHERE EXISTS (SELECT 1 FROM stock_balances WHERE college_id = 'demo' AND id = 'a-001' AND version = 0)
ON CONFLICT (college_id, stock_id) DO NOTHING;

WITH lines (id, invoice, folio, archive, quantity, received, register_from) AS (VALUES
  ('a-001', 'INV-2026-041', 'SR-26 / 048', 'LAB/26/0048', 1, '2026-02-18', NULL),
  ('FU-092', 'INV-2026-092', 'GR-092', 'LAB/26/0092', 30, '2026-11-30', '2026-12-01')
)
INSERT INTO stock_deliveries (college_id, stock_id, invoice, folio, archive_reference, quantity, received_on, register_from)
SELECT b.college_id, b.id, invoice, folio, archive, quantity, received, register_from
FROM stock_balances b JOIN lines ON b.id = lines.id
WHERE b.college_id = 'demo' AND b.lab_id = 'electronics' AND b.version = 0
ON CONFLICT (college_id, stock_id) DO NOTHING;

-- QR modules encode the canonical loopback URL followed by # and the locator.
-- The print view supplies the four-module quiet zone.
WITH labels (tag, locator, modules) AS (VALUES
  ('EL-0248', 'e048c93cd8cc056b5d5fe2c6e4307313', '111111100100100110011001001111111
100000101001100100101111101000001
101110101111101111101011001011101
101110100111000110111001101011101
101110101000010100101001001011101
100000101101001111011000101000001
111111101010101010101010101111111
000000001100101001000100000000000
110100110010000000101100101110110
001010011011000001100100101101101
100100111110000000010010011010011
010111011000001100101111101010011
111110100000100001001111101000001
010110011111100011011100111110111
100010110100100001001011001010010
110101011100111001000100111101010
111011111101011011111101111110001
110010000000000000100111100101100
110010111000010010001000111001011
001000000011010101100111110001000
001101110001101000011110100000010
010011001101110001000010101101001
110000100011111011011000011001101
011100011001110110010101101100011
111110101001001011001101111111000
000000001001011001011111100011001
111111101001011011001110101011010
100000100111000011100111100011000
101110100010110011111100111111000
101110101110111000100011111011000
101110100101101001100010110011001
100000101100101011010100110101000
111111101100000010001111111101010')
)
UPDATE incoming_assets SET (locator, modules) = (SELECT locator, modules FROM labels)
WHERE college_id = 'demo' AND tag = 'EL-0248' AND locator IS NULL;

WITH labels (tag, locator, modules) AS (VALUES
  ('CS-0127', '29c888ef5b64a87a05889946e43656fc', '111111100010100010010111001111111
100000101010011101000100001000001
101110100000100010000100001011101
101110101110111111011000001011101
101110100100000000110101001011101
100000101101110110101000001000001
111111101010101010101010101111111
000000000111001110000111100000000
111110111101000111100001110101010
000011001010110000011111011100011
010011101010011100100000000110000
101101011000110010101101010010100
100110101110101111101001100110000
101011011100000000010011011101011
010111101001100110000100001101010
100001001001001000011111001100100
101000111101000111101011100010010
000101010010111001010101011101011
101000111100011100100000110111010
110110001100110110110110010010100
011010100010101111100001100111010
111010001100000001011011011100111
101011110011100110101100000101110
101111010111001110101101010100100
111001100011000101101001111111001
000000001010111011010010100010101
111111101000011100100101101010010
100000100000110010011100100010110
101110101010101111100000111111011
101110101000000001011011000011111
101110101011100100101100111101000
100000101011001110001101010110100
111111101111000111100010111010010')
)
INSERT INTO asset_qr_labels (college_id, asset_id, locator, modules)
SELECT a.college_id, a.id, labels.locator, labels.modules
FROM assets a JOIN labels ON a.tag = labels.tag WHERE a.college_id = 'demo'
ON CONFLICT (college_id, asset_id) DO NOTHING;
