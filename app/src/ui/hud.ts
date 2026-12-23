export interface HudState {
  coins?: number;
  pressure?: number;
  bustP?: number;
  discovered?: number;
  totalLandmarks?: number;
  hour?: number;
}
export function formatHud(state: HudState = {}): string {
  const {
    coins = 0,
    pressure = 0,
    bustP = 0,
    discovered = 0,
    totalLandmarks = 0,
    hour = 0,
  } = state;
  const hh = String(Math.floor(hour)).padStart(2, '0');
  const mm = String(Math.floor((hour % 1) * 60)).padStart(2, '0');
  return [
    `🐱 焗米貓城 ${hh}:${mm}`,
    `罐頭幣 ${String(Math.floor(coins))}｜金庫壓力 ${String(Math.floor(pressure))}（爆掉機率 ${String(Math.round(bustP * 100))}%）`,
    `地標 ${String(discovered)}/${String(totalLandmarks)}｜WASD/方向鍵移動，空白鍵蓄力`,
  ].join('\n');
}
export interface Hud {
  update(state: HudState): void;
}
export function createHud(el: HTMLElement): Hud {
  let last = '';
  return {
    update(state: HudState): void {
      const text = formatHud(state);
      if (text !== last) {
        el.textContent = text;
        last = text;
      }
    },
  };
}
