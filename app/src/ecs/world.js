// 簡易 ECS：entity = 整數 id，component = 純資料物件（以字串 type 為鍵），
// system = (world, dt) => void。刻意不做 archetype/typed-array 優化——
// 先把邊界立起來，市民數量真的爆了再換儲存層，system 介面不變。

export function createWorld() {
  let nextId = 1;
  const entities = new Set();
  const stores = new Map(); // type -> Map<entityId, component>
  const systems = [];

  const store = (type) => {
    if (!stores.has(type)) stores.set(type, new Map());
    return stores.get(type);
  };

  const world = {
    addEntity(components = {}) {
      const id = nextId++;
      entities.add(id);
      for (const [type, data] of Object.entries(components)) {
        store(type).set(id, data);
      }
      return id;
    },
    removeEntity(id) {
      entities.delete(id);
      for (const s of stores.values()) s.delete(id);
    },
    addComponent(id, type, data) {
      if (!entities.has(id)) throw new Error(`unknown entity ${id}`);
      store(type).set(id, data);
      return data;
    },
    getComponent(id, type) {
      return stores.get(type)?.get(id);
    },
    hasComponent(id, type) {
      return stores.get(type)?.has(id) ?? false;
    },
    removeComponent(id, type) {
      stores.get(type)?.delete(id);
    },
    // 回傳同時擁有全部指定 component 的 [id, compA, compB, ...]
    query(...types) {
      if (types.length === 0) return [...entities].map((id) => [id]);
      const [first, ...rest] = types;
      const out = [];
      for (const [id, comp] of store(first)) {
        const row = [id, comp];
        let ok = true;
        for (const t of rest) {
          const c = stores.get(t)?.get(id);
          if (c === undefined) { ok = false; break; }
          row.push(c);
        }
        if (ok) out.push(row);
      }
      return out;
    },
    addSystem(system) {
      systems.push(system);
      return world;
    },
    step(dt) {
      for (const system of systems) system(world, dt);
    },
    get size() { return entities.size; },
  };
  return world;
}

// 常用 component 工廠（純資料，渲染物件不進 ECS，另存 render 層對照表）
export const Position = (x = 0, z = 0) => ({ x, z });
export const Velocity = (x = 0, z = 0) => ({ x, z });
