// HUD：純格式化（可測）+ DOM 更新分離。舊版 HUD/戰書/圖卡邏輯搬移時進這裡，
// 不准再把工程詞直接攤給玩家（翻成人話）。
export function formatHud({ coins = 0, pressure = 0, bustP = 0, discovered = 0, totalLandmarks = 0, hour = 0 } = {}) {
  const hh = String(Math.floor(hour)).padStart(2, '0');
  const mm = String(Math.floor((hour % 1) * 60)).padStart(2, '0');
  return [
    `🐱 焗米貓城 ${hh}:${mm}`,
    `罐頭幣 ${Math.floor(coins)}｜金庫壓力 ${Math.floor(pressure)}（爆掉機率 ${Math.round(bustP * 100)}%）`,
    `地標 ${discovered}/${totalLandmarks}｜WASD/方向鍵移動，空白鍵蓄力`,
  ].join('\n');
}

export function createHud(el) {
  let last = '';
  return {
    update(state) {
      const text = formatHud(state);
      if (text !== last) { el.textContent = text; last = text; }
    },
  };
}
