-- 0003：PM 裁定 B1（2026-11-30）——原始账单行 raw 不上云，只留在设备本地（隐私最小化；导入去重只靠 external_id）。
-- 为什么新增迁移而不是改 0001：迁移文件一经应用即不可修改（本地开发库、CI、他人的 .wrangler 状态可能已应用 0001）；
-- 新增 0003 在“0001 已应用”与“全新库”两种情况下结果一致，是更稳妥的做法。
-- raw 列无索引、无约束引用，SQLite ≥ 3.35 的 DROP COLUMN 可直接执行（D1 支持）。
ALTER TABLE transactions DROP COLUMN raw;
