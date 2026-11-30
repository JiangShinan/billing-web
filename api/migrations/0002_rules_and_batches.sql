-- 0002：导入相关的两张可同步表（对齐前端 Dexie v2 计划：docs/09-iter1-frontend-plan.md 4.1，以及 PRD 第 9 节）
-- 只新增表与索引，不改已有表 → 向前兼容，旧版客户端不受影响。

CREATE TABLE category_rules (
  user_id           TEXT    NOT NULL,
  id                TEXT    NOT NULL,
  keyword           TEXT    NOT NULL,
  match_field       TEXT    NOT NULL DEFAULT 'any' CHECK (match_field IN ('counterparty', 'product', 'any')),
  category_id       TEXT    NOT NULL,
  priority          INTEGER NOT NULL DEFAULT 0,
  hit_count         INTEGER NOT NULL DEFAULT 0,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  deleted_at        INTEGER,
  device_id         TEXT    NOT NULL,
  server_seq        INTEGER NOT NULL,
  server_updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
) STRICT, WITHOUT ROWID;
CREATE INDEX idx_rule_user_seq ON category_rules (user_id, server_seq);

CREATE TABLE import_batches (
  user_id           TEXT    NOT NULL,
  id                TEXT    NOT NULL,
  source            TEXT    NOT NULL CHECK (source IN ('wechat', 'alipay')),
  file_name         TEXT    NOT NULL DEFAULT '',
  period_start      INTEGER,
  period_end        INTEGER,
  count_new         INTEGER NOT NULL DEFAULT 0,
  count_dup         INTEGER NOT NULL DEFAULT 0,
  count_skipped     INTEGER NOT NULL DEFAULT 0,
  count_pending     INTEGER NOT NULL DEFAULT 0,
  imported_at       INTEGER NOT NULL,
  reverted_at       INTEGER,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  deleted_at        INTEGER,
  device_id         TEXT    NOT NULL,
  server_seq        INTEGER NOT NULL,
  server_updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
) STRICT, WITHOUT ROWID;
CREATE INDEX idx_batch_user_seq ON import_batches (user_id, server_seq);
