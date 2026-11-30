-- 0001_init：记账 App 云端主库初始结构（D1 / SQLite）
-- 约定：字段名与前端 Dexie（app/src/core/types.ts）一致；时间为 UTC 毫秒；金额为整数分。
-- 所有业务表主键为 (user_id, id)，user_id 来自 Access JWT 的 sub，绝不取自请求体。
-- 不建外键：同步时记录到达顺序不确定（交易可能先于分类到达），引用完整性由客户端保证。

-- 每个用户的同步状态：seq 为服务端单调游标，epoch 在“覆盖式恢复”时 +1，迫使客户端全量重拉。
CREATE TABLE user_state (
  user_id    TEXT    NOT NULL PRIMARY KEY,
  seq        INTEGER NOT NULL DEFAULT 0,
  epoch      INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE transactions (
  user_id            TEXT    NOT NULL,
  id                 TEXT    NOT NULL,
  type               TEXT    NOT NULL CHECK (type IN ('expense', 'income')),
  amount_cents       INTEGER NOT NULL CHECK (amount_cents <> 0 AND abs(amount_cents) <= 999999999),
  category_id        TEXT    NOT NULL,
  occurred_at        INTEGER NOT NULL,
  note               TEXT    NOT NULL DEFAULT '',
  channel            TEXT    CHECK (channel IS NULL OR channel IN ('wechat', 'alipay', 'bank', 'cash', 'other')),
  exclude_from_stats INTEGER NOT NULL DEFAULT 0 CHECK (exclude_from_stats IN (0, 1)),
  source             TEXT    NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'wechat', 'alipay')),
  external_id        TEXT,
  counterparty       TEXT,
  raw_channel        TEXT,
  refund_of          TEXT,
  import_batch_id    TEXT,
  raw                TEXT,
  created_at         INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL,
  deleted_at         INTEGER,
  device_id          TEXT    NOT NULL,
  server_seq         INTEGER NOT NULL,
  server_updated_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
) STRICT, WITHOUT ROWID;
-- 增量拉取：WHERE user_id = ? AND server_seq > ? ORDER BY server_seq
CREATE INDEX idx_tx_user_seq ON transactions (user_id, server_seq);
-- 导入去重 DR-1：同一用户、同一来源、同一交易单号只允许一条“未删除”记录（整批撤销后可重新导入）
CREATE UNIQUE INDEX uq_tx_user_external ON transactions (user_id, source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE categories (
  user_id           TEXT    NOT NULL,
  id                TEXT    NOT NULL,
  type              TEXT    NOT NULL CHECK (type IN ('expense', 'income')),
  name              TEXT    NOT NULL,
  icon              TEXT    NOT NULL,
  color             TEXT,
  sort_order        INTEGER NOT NULL DEFAULT 0,
  hidden            INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  is_system         INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  deleted_at        INTEGER,
  device_id         TEXT    NOT NULL,
  server_seq        INTEGER NOT NULL,
  server_updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
) STRICT, WITHOUT ROWID;
CREATE INDEX idx_cat_user_seq ON categories (user_id, server_seq);

CREATE TABLE budgets (
  user_id           TEXT    NOT NULL,
  id                TEXT    NOT NULL,
  category_id       TEXT,
  amount_cents      INTEGER NOT NULL CHECK (amount_cents >= 0 AND amount_cents <= 999999999),
  effective_from    TEXT    NOT NULL CHECK (effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  deleted_at        INTEGER,
  device_id         TEXT    NOT NULL,
  server_seq        INTEGER NOT NULL,
  server_updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
) STRICT, WITHOUT ROWID;
CREATE INDEX idx_budget_user_seq ON budgets (user_id, server_seq);

-- push 幂等：同一 Idempotency-Key 重放时直接返回首次响应；保留 7 天，由每日 Cron 清理。
CREATE TABLE push_log (
  user_id      TEXT    NOT NULL,
  key          TEXT    NOT NULL,
  request_hash TEXT    NOT NULL,
  response     TEXT    NOT NULL,
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
) STRICT, WITHOUT ROWID;
CREATE INDEX idx_push_log_created ON push_log (created_at);
