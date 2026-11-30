/** 最小 ULID 实现（Crockford Base32，48 位时间 + 80 位随机），单调递增以保证同毫秒内有序。 */
const ENC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
let lastTime = -1;
let lastRand: number[] = [];

function randomChars(): number[] {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b % 32);
}

export function ulid(now: number = Date.now()): string {
  let rand: number[];
  if (now === lastTime) {
    rand = lastRand.slice();
    for (let i = 15; i >= 0; i--) {
      if (rand[i]! < 31) {
        rand[i]!++;
        break;
      }
      rand[i] = 0;
    }
  } else rand = randomChars();
  lastTime = now;
  lastRand = rand;
  let t = now,
    time = '';
  for (let i = 0; i < 10; i++) {
    time = ENC[t % 32] + time;
    t = Math.floor(t / 32);
  }
  return time + rand.map((r) => ENC[r]).join('');
}

export const ulidTime = (id: string) =>
  id
    .slice(0, 10)
    .split('')
    .reduce((acc, c) => acc * 32 + ENC.indexOf(c), 0);
