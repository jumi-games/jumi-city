/**
 * 貓城經濟系統（完整搬移自 live `city3d/index.html` 的 economy 段）。
 *
 * 單一真相：本檔是唯一實作。app/ 直接 import；live 單檔 import 由本檔
 * 以 `npm run build:live` 編譯出的 `city3d/economy.js`（check 閘門驗證
 * 產物與本檔同步，漂移即紅）。本檔刻意零 import，才能單檔編譯給 live。
 *
 * 規則（與搬移前 live 逐條相同）：
 * - 市場+港邊生產、夜市消費；加速（boost）花 8 罐蓋、持續 20 秒，
 *   生產區產量 ×2、夜市消費 ×1.35。
 * - 建築倒塌（rubble）壓低該區產量，最低剩 25%。
 * - 缺貨（庫存 <15）幸福掉；庫存健康（28–86）幸福漲。
 * - 盈餘（庫存 >88）港邊出口，每出口 6 單位換 4 罐蓋。
 * - 物價隨庫存反向、人口隨幸福浮動（updateEconHUD 的推導式）。
 * - 罐蓋（caps）是跨班次持久錢包，reset 不清；其餘狀態 reset 回初值。
 *
 * 純規則層：不碰 DOM / three / localStorage。持久化與 HUD 由呼叫端
 * （live 的 addCaps/updateEconHUD 轉接層、app 的 main/hud）負責。
 */
export const ECONOMY = {
    initialHappiness: 72,
    initialStock: 60,
    initialPrice: 10,
    basePopulation: 274,
    defaultCaps: 40,
    tickIntervalSec: 0.5,
    marketProdRate: 2.1,
    portProdRate: 1.5,
    consumptionRate: 3.3,
    boostProdMultiplier: 2,
    boostConsumptionMultiplier: 1.35,
    boostCostCaps: 8,
    boostDurationSec: 20,
    rubbleCutPerBuilding: 0.045,
    rubbleCutFloor: 0.25,
    stockCap: 110,
    shortageStock: 15,
    shortageHappinessPerSec: 1.1,
    healthyStockMin: 28,
    healthyStockMax: 86,
    healthyHappinessPerSec: 0.32,
    exportStockThreshold: 88,
    exportStockFloor: 84,
    exportRatePerSec: 3.2,
    exportUnit: 6,
    exportCapsPerUnit: 4,
};
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
export function createEconomy(caps = ECONOMY.defaultCaps) {
    return {
        happiness: ECONOMY.initialHappiness,
        stock: ECONOMY.initialStock,
        price: ECONOMY.initialPrice,
        population: ECONOMY.basePopulation,
        caps: Math.max(0, caps | 0),
        produced: 0,
        consumed: 0,
        delivered: 0,
        exported: 0,
        boost: { market: 0, night: 0, port: 0 },
        districtDamage: {},
        exportAcc: 0,
        tickAcc: 0,
    };
}
/** 新班次重置：罐蓋錢包保留（city_caps 持久化），其餘回初值。 */
export function resetEconomy(state) {
    state.happiness = ECONOMY.initialHappiness;
    state.stock = ECONOMY.initialStock;
    state.produced = 0;
    state.consumed = 0;
    state.delivered = 0;
    state.exported = 0;
    state.boost = { market: 0, night: 0, port: 0 };
    state.districtDamage = {};
    state.exportAcc = 0;
}
/** 罐蓋增減（不低於 0）。回傳增減後的罐蓋數；持久化由呼叫端做。 */
export function addCaps(state, n) {
    state.caps = Math.max(0, state.caps + n);
    return state.caps;
}
export const derivePrice = (stock) => Math.round(clamp(19 - stock * 0.13, 4, 22));
export const derivePopulation = (happiness) => ECONOMY.basePopulation + clamp(Math.round((happiness - 50) / 8), -18, 12);
/** 物價/人口是推導值：每次 HUD 更新前重算（live updateEconHUD 開頭）。 */
export function refreshDerived(state) {
    state.price = derivePrice(state.stock);
    state.population = derivePopulation(state.happiness);
}
/** 倒塌建築壓低產量：每棟 -4.5%，最低剩 25%。 */
export const rubbleCut = (destroyedInDistrict) => clamp(1 - destroyedInDistrict * ECONOMY.rubbleCutPerBuilding, ECONOMY.rubbleCutFloor, 1);
/** 貨箱堆高度跟庫存走：顯示幾箱（live crateMesh.count）。 */
export const crateCount = (stock, totalCrates) => Math.round((clamp(stock, 0, 100) / 100) * totalCrates);
export const boostedDistricts = (state) => Object.keys(state.boost).filter((k) => state.boost[k] > 0);
/** 花 8 罐蓋加速一區 20 秒。罐蓋不夠不扣、不加速（toast 由呼叫端）。 */
export function tryBoostDistrict(state, key) {
    if (state.caps < ECONOMY.boostCostCaps)
        return { ok: false, cost: ECONOMY.boostCostCaps };
    addCaps(state, -ECONOMY.boostCostCaps);
    state.boost[key] = ECONOMY.boostDurationSec;
    return { ok: true, cost: ECONOMY.boostCostCaps };
}
export function tickEconomy(state, dt, options) {
    if (!options.running)
        return { stepped: false, capsEarned: 0 };
    for (const k of Object.keys(state.boost)) {
        state.boost[k] = Math.max(0, state.boost[k] - dt);
    }
    state.tickAcc += dt;
    if (state.tickAcc < ECONOMY.tickIntervalSec)
        return { stepped: false, capsEarned: 0 };
    const step = state.tickAcc;
    state.tickAcc = 0;
    const destroyed = options.destroyedByDistrict ?? {};
    const prodRate = ECONOMY.marketProdRate *
        (state.boost.market > 0 ? ECONOMY.boostProdMultiplier : 1) *
        rubbleCut(destroyed.market ?? 0) +
        ECONOMY.portProdRate *
            (state.boost.port > 0 ? ECONOMY.boostProdMultiplier : 1) *
            rubbleCut(destroyed.port ?? 0);
    const consRate = ECONOMY.consumptionRate * (state.boost.night > 0 ? ECONOMY.boostConsumptionMultiplier : 1);
    const produced = prodRate * step;
    state.stock = clamp(state.stock + produced, 0, ECONOMY.stockCap);
    state.produced += produced;
    const consumed = Math.min(state.stock, consRate * step);
    state.stock -= consumed;
    state.consumed += consumed;
    if (state.stock < ECONOMY.shortageStock) {
        state.happiness -= step * ECONOMY.shortageHappinessPerSec; // 缺貨：物價漲、幸福掉
    }
    else if (state.stock > ECONOMY.healthyStockMin && state.stock < ECONOMY.healthyStockMax) {
        state.happiness += step * ECONOMY.healthyHappinessPerSec;
    }
    let capsEarned = 0;
    if (state.stock > ECONOMY.exportStockThreshold) {
        // 盈餘：港邊出口換罐蓋
        const ex = Math.min(state.stock - ECONOMY.exportStockFloor, step * ECONOMY.exportRatePerSec);
        state.stock -= ex;
        state.exportAcc += ex;
        while (state.exportAcc >= ECONOMY.exportUnit) {
            state.exportAcc -= ECONOMY.exportUnit;
            state.exported += ECONOMY.exportUnit;
            addCaps(state, ECONOMY.exportCapsPerUnit);
            capsEarned += ECONOMY.exportCapsPerUnit;
        }
    }
    state.happiness = clamp(state.happiness, 0, 100);
    return { stepped: true, capsEarned };
}
