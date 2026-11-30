import type { Channel } from './core/types';
export const CHANNEL_LABEL: Record<Channel, string> = {
  wechat: '微信',
  alipay: '支付宝',
  bank: '银行卡',
  cash: '现金',
  other: '其他',
};
export const CHANNELS = Object.keys(CHANNEL_LABEL) as Channel[];
