// 探索系統：地標發現（地標即動詞）。靠近才算發現，發現給獎勵並開新委託，
// 不是開地圖就全亮——空間要真的走過。
export const EXPLORE = Object.freeze({
  discoverRadius: 26,     // 世界單位
  rewardPerLandmark: 40,  // 發現獎勵（罐頭幣骨架值）
  worldHalf: 308,         // 與舊版 N=44, P=14, HALF=308 對齊
});

export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export const inDiscoverRange = (playerPos, landmark) =>
  distance(playerPos, landmark) <= EXPLORE.discoverRadius;

// 純函數：給玩家位置與地標清單，回傳新發現的 id 與總獎勵
export function scanDiscoveries(playerPos, landmarks) {
  const found = landmarks.filter((l) => !l.discovered && inDiscoverRange(playerPos, l));
  return {
    foundIds: found.map((l) => l.id),
    reward: found.length * EXPLORE.rewardPerLandmark,
  };
}

export const explorationRatio = (landmarks) =>
  landmarks.length === 0 ? 0
  : landmarks.filter((l) => l.discovered).length / landmarks.length;

export function createExploreSystem(onDiscover = () => {}) {
  return (world) => {
    const player = world.query('player', 'position')[0];
    if (!player) return;
    const [, playerState, pos] = player;
    const landmarks = world.query('landmark', 'position')
      .map(([id, lm, p]) => ({ id, ...lm, x: p.x, z: p.z }));
    const { foundIds, reward } = scanDiscoveries(pos, landmarks);
    for (const id of foundIds) {
      const lm = world.getComponent(id, 'landmark');
      lm.discovered = true;
      onDiscover(lm);
    }
    if (reward > 0) playerState.coins = (playerState.coins ?? 0) + reward;
  };
}
