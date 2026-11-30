/**
 * 把 R2 备份（.json.gz 或 .json）转换为恢复 SQL。
 * 用法：node scripts/backup-to-sql.ts <备份文件> --user <user_id> --mode merge|replace [--out restore.sql]
 * 然后：npx wrangler d1 execute DB --local --file restore.sql   （生产用 --remote，须经 PM/Jason 批准）
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildRestoreSql, type RestoreMode } from '../src/restore.ts';

const args = process.argv.slice(2);
const file = args[0];
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const user = opt('user');
const mode = (opt('mode') ?? 'merge') as RestoreMode;
const out = opt('out') ?? 'restore.sql';
if (!file || !user || !['merge', 'replace'].includes(mode)) {
  console.error('用法：node scripts/backup-to-sql.ts <备份文件> --user <user_id> --mode merge|replace [--out restore.sql]');
  process.exit(2);
}
const buf = readFileSync(file);
const text = buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf).toString('utf8') : buf.toString('utf8');
const sql = buildRestoreSql(JSON.parse(text), user, mode);
writeFileSync(out, sql.map((s) => s + ';').join('\n') + '\n');
console.error(`已生成 ${out}：${sql.length} 条语句（mode=${mode}）`);
