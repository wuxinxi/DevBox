// 内置演示数据库：涵盖多表外键、复合索引、视图、触发器、JSON 文本、时间戳与 PNG BLOB
export const SAMPLE_DB_SQL = `
PRAGMA foreign_keys = ON;
PRAGMA user_version = 4;

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'developer',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  settings_json TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  project_id INTEGER NOT NULL,
  order_no TEXT NOT NULL UNIQUE,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CNY',
  status TEXT NOT NULL CHECK(status IN ('pending', 'paid', 'refunded')),
  paid_at INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE TABLE order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  sku TEXT NOT NULL,
  title TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1,
  unit_price_cents INTEGER NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
);

CREATE TABLE api_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  latency_ms REAL NOT NULL,
  payload_json TEXT,
  logged_at INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE app_assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  content BLOB NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX idx_orders_user_status ON orders(user_id, status);
CREATE INDEX idx_api_logs_project_time ON api_logs(project_id, logged_at DESC);
CREATE INDEX idx_order_items_order ON order_items(order_id);

CREATE VIEW v_order_overview AS
SELECT
  o.order_no,
  u.username,
  p.name AS project_name,
  ROUND(o.amount_cents / 100.0, 2) AS amount,
  o.currency,
  o.status,
  o.paid_at
FROM orders o
JOIN users u ON u.id = o.user_id
JOIN projects p ON p.id = o.project_id;

CREATE TRIGGER trg_users_touch
AFTER UPDATE ON users
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE users SET updated_at = CAST(strftime('%s', 'now') AS INTEGER) WHERE id = NEW.id;
END;

INSERT INTO users (username, email, role, created_at, updated_at) VALUES
  ('linus', 'linus@devbox.local', 'admin', 1735689600, 1735689600),
  ('ada_dev', 'ada@devbox.local', 'developer', 1736899200, 1736899200),
  ('chen_ops', 'chen@devbox.local', 'sre', 1738368000, 1738368000),
  ('mira_ai', 'mira@devbox.local', 'ml-engineer', 1739577600, 1739577600);

INSERT INTO projects (owner_id, slug, name, settings_json, is_active) VALUES
  (1, 'devbox-core', 'DevBox 离线工作台', '{"theme":"warm-paper","offline":true,"wasm":true,"rateLimit":120}', 1),
  (2, 'edge-gateway', '边缘 API 网关', '{"region":"cn-hangzhou","tls":"1.3","retries":3,"upstream":["10.0.1.12:8080"]}', 1),
  (4, 'llm-router', '多模型协议网关', '{"providers":["openai","anthropic","deepseek"],"stream":true,"timeoutMs":30000}', 1);

INSERT INTO orders (user_id, project_id, order_no, amount_cents, currency, status, paid_at) VALUES
  (1, 1, 'ORD-2026-0001', 19900, 'CNY', 'paid', 1765100000),
  (2, 2, 'ORD-2026-0002', 49900, 'CNY', 'paid', 1765200000),
  (3, 2, 'ORD-2026-0003', 9900, 'CNY', 'pending', NULL),
  (4, 3, 'ORD-2026-0004', 89900, 'CNY', 'refunded', 1765300000);

INSERT INTO order_items (order_id, sku, title, qty, unit_price_cents) VALUES
  (1, 'PRO-YEAR', 'DevBox Pro 团队版年卡', 1, 19900),
  (2, 'GW-NODE', '边缘网关节点授权', 2, 24950),
  (3, 'SSL-AUTO', '自动证书续期插件', 1, 9900),
  (4, 'LLM-QUOTA', '企业模型路由包', 1, 89900);

INSERT INTO api_logs (project_id, method, path, status_code, latency_ms, payload_json, logged_at) VALUES
  (1, 'GET', '/api/v1/health', 200, 4.2, '{"status":"ok","uptimeSec":84210}', 1765350100),
  (2, 'POST', '/api/v1/auth/token', 200, 18.7, '{"grant_type":"client_credentials","scope":"read:metrics"}', 1765350240),
  (2, 'POST', '/api/v1/webhooks/pay', 502, 412.5, '{"error":"upstream timeout","retryAfter":5}', 1765350360),
  (3, 'POST', '/v1/responses', 200, 128.4, '{"model":"gpt-4o-mini","stream":true,"tokens":{"in":412,"out":198}}', 1765350480),
  (3, 'POST', '/v1/messages', 429, 9.1, '{"type":"error","error":{"type":"rate_limit_error","message":"RPM exceeded"}}', 1765350590);

-- 8x8 橙色品牌像素 PNG BLOB（用于演示二进制预览）
INSERT INTO app_assets (project_id, filename, mime_type, content) VALUES
  (1, 'badge-orange-8x8.png', 'image/png', X'89504E470D0A1A0A0000000D49484452000000080000000808020000004B6D29DC0000001749444154789C63F8EFCB801581A90501E868304860430097DF69ED5908F7780000000049454E44AE426082'),
  (2, 'raw-handshake.bin', 'application/octet-stream', X'DEADBEEFCAFEBABE00010203040506071020304050607080');
`
