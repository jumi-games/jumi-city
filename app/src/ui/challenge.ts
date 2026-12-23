/**
 * 結算戰書（純函數，live 的 city3d/index.html 內嵌同一套文案/連結規則；
 * 遷移完成後 city3d 改 import 這支，消滅第二份）。
 * 規則：分享連結帶 seed（同一座城市佈局）+ vs（要打的分數）+ dur（同班次長度），
 * 落地頁據此顯示戰書、結算時判定輸贏。輸請罐頭、贏傳下一個。
 */
export interface ChallengeParams {
  seed: number;
  vs: number | null;
  dur: number;
}

export const DEFAULT_SEED = 20261222;
export const FIRST_SHIFT_SEC = 60;
export const FULL_SHIFT_SEC = 120;

export function parseChallenge(search: string, shiftsDone: number): ChallengeParams {
  const q = new URLSearchParams(search);
  const seedRaw = Number.parseInt(q.get('seed') ?? '', 10);
  const seed = Number.isFinite(seedRaw) && seedRaw > 0 ? seedRaw : DEFAULT_SEED;
  const vsRaw = Number.parseInt(q.get('vs') ?? '', 10);
  const vs = Number.isFinite(vsRaw) && vsRaw >= 0 ? vsRaw : null;
  const durRaw = Number.parseInt(q.get('dur') ?? '', 10);
  const dur =
    durRaw === FIRST_SHIFT_SEC || durRaw === FULL_SHIFT_SEC
      ? durRaw
      : shiftsDone <= 0
        ? FIRST_SHIFT_SEC
        : FULL_SHIFT_SEC;
  return { seed, vs, dur };
}

export function challengeUrl(base: string, p: ChallengeParams, score: number): string {
  const u = new URL(base);
  u.searchParams.set('seed', String(p.seed));
  u.searchParams.set('vs', String(Math.max(0, Math.floor(score))));
  u.searchParams.set('dur', String(p.dur));
  u.searchParams.set('utm_source', 'share');
  u.searchParams.set('utm_medium', 'result');
  u.searchParams.set('utm_campaign', 'city-city3d');
  return u.toString();
}

export function challengeText(
  score: number,
  killed: number,
  destroyed: number,
  dur: number,
): string {
  return (
    `焗米戰書📣 我守貓城 ${String(dur)} 秒拿 ${String(Math.floor(score))} 分` +
    `（炸掉 ${String(killed)} 個危機、房子倒 ${String(destroyed)} 棟）。` +
    `同一個城市、同一個 seed，換你守：打不贏我，輸了請焗米吃罐頭；贏了，傳給下一個！`
  );
}

export function verdict(score: number, vs: number | null): string {
  if (vs === null) return '';
  return score > vs
    ? `🏆 你贏了戰書：${String(Math.floor(score))} > ${String(vs)} 分！下戰書傳給下一個，別讓他躲。`
    : `😿 戰書沒打贏：${String(Math.floor(score))} ≤ ${String(vs)} 分。欠焗米一個罐頭，或再守一班討回來。`;
}
