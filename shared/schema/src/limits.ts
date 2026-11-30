/** 纯常量（不依赖 zod）：只引用这些时，打包结果里不会出现 zod。 */
/** 与 PRD FR-1.1 一致：最多 ¥9,999,999.99 */
export const MAX_AMOUNT_CENTS = 999_999_999;
export const MAX_PUSH_RECORDS = 200;
export const MAX_BODY_BYTES = 1_048_576;
export const DEFAULT_PULL_LIMIT = 500;
export const MAX_PULL_LIMIT = 1000;
/** 允许客户端时钟比服务端快的最大值；超过则单条拒绝（CLOCK_SKEW） */
export const MAX_CLOCK_SKEW_MS = 5 * 60_000;
/** 本机原始账单行 raw 的长度上限（只存本机，不上传） */
export const MAX_RAW_LENGTH = 16_384;
/** 当前备份文件格式版本（与 app/src/backup.ts、api/src/backup.ts 一致） */
export const BACKUP_SCHEMA = 2;
/**
 * 恢复 / 导入文件的大小上限：5 MiB（5 * 1024 * 1024 = 5,242,880 字节，PM 裁定 5 MB，SEC-05）。
 * 必须在 `file.text()` / FileReader 读取**之前**用 `file.size` 判断，`size > MAX_BACKUP_FILE_BYTES` 即拒绝（正好等于上限允许）。
 * 与前端 07b93c7 的 `MAX_RESTORE_BYTES = 5 * 1024 * 1024` 取值一致；1 万条完整备份约 3 MB。
 */
export const MAX_BACKUP_FILE_BYTES = 5 * 1024 * 1024;
/** 单个备份文件里每类记录的条数上限（防止超大文件卡死页面，SEC-05） */
export const MAX_BACKUP_ROWS_PER_TABLE = 200_000;

export const SYNC_TABLES = ['transactions', 'categories', 'budgets', 'category_rules', 'import_batches'] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

