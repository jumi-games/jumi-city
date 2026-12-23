export interface HudState {
  coins?: number;
  happiness?: number;
  stock?: number;
  price?: number;
  population?: number;
  caps?: number;
  boostLabel?: string;
  discovered?: number;
  totalLandmarks?: number;
  hour?: number;
}
export function formatHud(state: HudState = {}): string {
  const {
    coins = 0,
    happiness = 0,
    stock = 0,
    price = 0,
    population = 0,
    caps = 0,
    boostLabel = '',
    discovered = 0,
    totalLandmarks = 0,
    hour = 0,
  } = state;
  const hh = String(Math.floor(hour)).padStart(2, '0');
  const mm = String(Math.floor((hour % 1) * 60)).padStart(2, '0');
  return [
    `🐱 焗米貓城 ${hh}:${mm}`,
    `😊 幸福 ${String(Math.round(happiness))}｜📦 庫存 ${String(Math.round(stock))}｜💰 物價 ${String(price)}`,
    `👥 人口 ${String(population)}｜🥫 罐蓋 ${String(caps)}｜罐頭幣 ${String(Math.floor(coins))}${boostLabel === '' ? '' : `｜⚡ ${boostLabel}`}`,
    `地標 ${String(discovered)}/${String(totalLandmarks)}｜WASD 移動，空白蓄力，1/2/3 加速市場/夜市/港邊（8 罐蓋）`,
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
