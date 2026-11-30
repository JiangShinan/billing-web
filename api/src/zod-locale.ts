// 让 zod 的默认错误信息为中文（INVALID_RECORD 的 message 会返回给客户端）。
// 共享模块本身无副作用、不调用 z.config；由各端在自己的入口按需设置。
import * as z from 'zod/mini';
import { zhCN } from 'zod/locales';

z.config(zhCN());
