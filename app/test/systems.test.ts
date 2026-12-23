import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, Position, Velocity } from '../src/ecs/world.js';
import { vaultBustP, vaultEV, bombCost, tickEconomy } from '../src/systems/economy.js';
import { phaseAtHour, decideAction, tickNeeds } from '../src/systems/citizens.js';
import { tickCrisis, minWorkersToContain, crisisLevel } from '../src/systems/crisis.js';
import { scanDiscoveries, explorationRatio } from '../src/systems/explore.js';
import { stepMovement, stepCharge, blastMultiplier, PLAYER } from '../src/systems/player.js';
import { formatHud } from '../src/ui/hud.js';

void test('ecs query/add/remove', () => {
  const w = createWorld();
  const a = w.addEntity({ position: Position(1, 2), velocity: Velocity() });
  w.addEntity({ position: Position(3, 4) });
  assert.equal(w.query('position', 'velocity').length, 1);
  assert.equal(w.requireComponent(a, 'position').x, 1);
  w.removeEntity(a);
  assert.equal(w.query('position').length, 1);
  let ran = 0;
  w.addSystem(() => {
    ran++;
  });
  w.step(0.016);
  assert.equal(ran, 1);
});

void test('economy formulas bounded & monotonic', () => {
  assert.ok(vaultBustP(0) >= 0.02 && vaultBustP(600, 5) <= 0.85);
  assert.ok(vaultBustP(300) > vaultBustP(100));
  assert.ok(vaultEV(100) > 0);
  assert.equal(bombCost(10), 5);
  const s = tickEconomy({ pressure: 599, bombs: 0, bustP: 0 }, 10);
  assert.equal(s.pressure, 600);
});

void test('citizens phase & decisions', () => {
  assert.equal(phaseAtHour(3), 'sleep');
  assert.equal(phaseAtHour(10), 'work');
  assert.equal(decideAction({ hunger: 90, energy: 80 }, 10), 'eat');
  assert.equal(decideAction({ hunger: 0, energy: 10 }, 10), 'sleep');
  assert.equal(decideAction({ hunger: 0, energy: 80 }, 10, true), 'evacuate');
  const n = tickNeeds({ hunger: 99, energy: 1, action: 'work' }, 10);
  assert.equal(n.hunger, 100);
  assert.equal(n.energy, 0);
});

void test('crisis escalates, workers contain, resolves', () => {
  const up = tickCrisis({ active: true, severity: 50, level: 'warning' }, 10, 0);
  assert.ok(up.severity > 50);
  const down = tickCrisis(
    { active: true, severity: 50, level: 'warning' },
    10,
    minWorkersToContain(),
  );
  assert.ok(down.severity < 50);
  const done = tickCrisis({ active: true, severity: 1, level: 'minor' }, 10, 4);
  assert.equal(done.resolved, true);
  assert.equal(crisisLevel(95), 'disaster');
});

void test('explore discovery radius & ratio', () => {
  const lms = [
    { id: 1, x: 10, z: 0, discovered: false },
    { id: 2, x: 500, z: 0, discovered: false },
  ];
  const { foundIds, reward } = scanDiscoveries({ x: 0, z: 0 }, lms);
  assert.deepEqual(foundIds, [1]);
  assert.ok(reward > 0);
  assert.equal(explorationRatio([{ discovered: true }, { discovered: false }]), 0.5);
});

void test('player movement clamped, charge multiplier', () => {
  let pos = { x: 0, z: 0 },
    vel = { x: 0, z: 0 };
  for (let i = 0; i < 600; i++) {
    const n = stepMovement(pos, vel, { x: 1, z: 0 }, 1 / 60);
    pos = n.pos;
    vel = n.vel;
    assert.ok(n.speed <= PLAYER.maxSpeed + 1e-9);
  }
  assert.equal(pos.x, PLAYER.worldHalf);
  assert.equal(stepCharge(0.9, true, 1), 1);
  assert.ok(blastMultiplier(1) > blastMultiplier(0));
});

void test('hud format human-readable', () => {
  const text = formatHud({
    coins: 12.7,
    pressure: 40,
    bustP: 0.1,
    discovered: 1,
    totalLandmarks: 5,
    hour: 9.5,
  });
  assert.match(text, /09:30/);
  assert.match(text, /爆掉機率 10%/);
});

import { clamp, createRng } from '../src/shared/index.js';
void test('shared clamp & deterministic rng', () => {
  assert.equal(clamp(9, 0, 5), 5);
  const a = createRng(42);
  const b = createRng(42);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
});
