export interface Env {
  DB: D1Database;
  BACKUPS: R2Bucket;
  /** 形如 https://<team>.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN: string;
  /** Access 应用的 Application Audience (AUD) Tag */
  ACCESS_AUD: string;
  /** 可选：逗号分隔的邮箱白名单（纵深防御，Access 策略之外再校验一次） */
  ALLOWED_EMAILS?: string;
  BACKUP_RETENTION_DAYS?: string;
}

export interface AuthUser {
  /** Access JWT 的 sub（用户在 Access 中的稳定 ID），作为 user_id 做数据隔离 */
  id: string;
  email: string | null;
}
