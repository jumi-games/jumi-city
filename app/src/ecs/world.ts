import type { ComponentKey, ComponentMap } from './components.js';

export type EntityId = number;
export type System = (world: World, dt: number) => void;
type QueryRow<K extends readonly ComponentKey[]> = [
  EntityId,
  ...{ [I in keyof K]: ComponentMap[K[I]] },
];

export interface World {
  addEntity(components?: Partial<ComponentMap>): EntityId;
  removeEntity(id: EntityId): void;
  addComponent<K extends ComponentKey>(
    id: EntityId,
    type: K,
    data: ComponentMap[K],
  ): ComponentMap[K];
  getComponent<K extends ComponentKey>(id: EntityId, type: K): ComponentMap[K] | undefined;
  requireComponent<K extends ComponentKey>(id: EntityId, type: K): ComponentMap[K];
  hasComponent(id: EntityId, type: ComponentKey): boolean;
  removeComponent(id: EntityId, type: ComponentKey): void;
  query<K extends readonly ComponentKey[]>(...types: K): QueryRow<K>[];
  addSystem(system: System): World;
  step(dt: number): void;
  readonly size: number;
}

export function createWorld(): World {
  let nextId: EntityId = 1;
  const entities = new Set<EntityId>();
  const stores = new Map<ComponentKey, Map<EntityId, ComponentMap[ComponentKey]>>();
  const systems: System[] = [];

  const store = (type: ComponentKey): Map<EntityId, ComponentMap[ComponentKey]> => {
    let existing = stores.get(type);
    if (!existing) {
      existing = new Map();
      stores.set(type, existing);
    }
    return existing;
  };

  const world: World = {
    addEntity(components: Partial<ComponentMap> = {}): EntityId {
      const id = nextId++;
      entities.add(id);
      for (const [type, data] of Object.entries(components) as [
        ComponentKey,
        ComponentMap[ComponentKey],
      ][]) {
        store(type).set(id, data);
      }
      return id;
    },
    removeEntity(id) {
      entities.delete(id);
      for (const s of stores.values()) s.delete(id);
    },
    addComponent(id, type, data) {
      if (!entities.has(id)) throw new Error(`unknown entity ${String(id)}`);
      store(type).set(id, data);
      return data;
    },
    getComponent(id, type) {
      return stores.get(type)?.get(id) as ComponentMap[typeof type] | undefined;
    },
    requireComponent(id, type) {
      const component = world.getComponent(id, type);
      if (component === undefined) {
        throw new Error(`entity ${String(id)} missing component ${type}`);
      }
      return component;
    },
    hasComponent(id, type) {
      return stores.get(type)?.has(id) ?? false;
    },
    removeComponent(id, type) {
      stores.get(type)?.delete(id);
    },
    query(...types) {
      if (types.length === 0) {
        return [...entities].map((id) => [id]) as unknown as QueryRow<typeof types>[];
      }
      const [first, ...rest] = types;
      if (first === undefined) return [];
      const out: unknown[][] = [];
      for (const [id, component] of store(first)) {
        const row: unknown[] = [id, component];
        let ok = true;
        for (const type of rest) {
          const found = stores.get(type)?.get(id);
          if (found === undefined) {
            ok = false;
            break;
          }
          row.push(found);
        }
        if (ok) out.push(row);
      }
      return out as QueryRow<typeof types>[];
    },
    addSystem(system) {
      systems.push(system);
      return world;
    },
    step(dt) {
      if (!Number.isFinite(dt) || dt < 0) throw new Error(`invalid dt ${String(dt)}`);
      for (const system of systems) system(world, dt);
    },
    get size(): number {
      return entities.size;
    },
  };
  return world;
}

export const Position = (x = 0, z = 0): ComponentMap['position'] => ({ x, z });
export const Velocity = (x = 0, z = 0): ComponentMap['velocity'] => ({ x, z });
