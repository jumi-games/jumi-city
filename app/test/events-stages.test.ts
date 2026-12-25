import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CITY_EVENTS,
  EVENT_ABANDON_DIST,
  EVENT_ABANDON_SEC,
  EVENT_FINISH_BONUS_CAPS,
  EVENT_RUN_BUDGET_SEC,
  advanceEventRun,
  createEventRun,
  eventStages,
  type EventRun,
} from '../src/systems/events.js';

void test('stages: every kind has 3 stages summing to def reward, loop offsets', () => {
  for (const def of CITY_EVENTS) {
    const stages = eventStages(def.kind);
    assert.equal(stages.length, 3, def.kind);
    assert.equal(
      stages.reduce((s, x) => s + x.caps, 0),
      def.caps,
      def.kind,
    );
    assert.equal(
      stages.reduce((s, x) => s + x.happiness, 0),
      def.happiness,
      def.kind,
    );
    for (const s of stages) {
      assert.ok(s.prompt.length > 0 && s.doneLine.length > 0 && s.verb.length > 0);
      const d = Math.hypot(s.dx, s.dz);
      assert.ok(d >= 8 && d <= 20, def.kind);
    }
    // 段目標彼此分開，玩家要真的跑位不是站著連按
    for (let i = 1; i < stages.length; i++) {
      const a = stages[i - 1];
      const b = stages[i];
      assert.ok(a && b && Math.hypot(a.dx - b.dx, a.dz - b.dz) >= 12, def.kind);
    }
  }
});

function runToStageDone(run: EventRun): EventRun {
  const stage = eventStages(run.kind)[run.stageIdx];
  assert.ok(stage);
  let cur = run;
  for (let t = 0; t < 400 && cur.stageIdx === run.stageIdx && cur.status === 'active'; t++) {
    cur = advanceEventRun(cur, {
      distToTarget: 0,
      distToSpot: 5,
      speed: stage.mode === 'dash' ? stage.dashSpeed + 4 : 0,
      dt: 0.1,
    }).run;
  }
  return cur;
}

void test('stages: full run pays def caps + finish bonus, never negative', () => {
  for (const def of CITY_EVENTS) {
    let run = createEventRun(def.kind);
    let paid = 0;
    for (let i = 0; i < 3; i++) {
      const before = run.capsEarned;
      run = runToStageDone(run);
      assert.ok(run.capsEarned >= before);
      paid = run.capsEarned;
    }
    assert.equal(run.status, 'done', def.kind);
    assert.equal(paid, def.caps + EVENT_FINISH_BONUS_CAPS, def.kind);
    assert.equal(run.happinessEarned, def.happiness, def.kind);
  }
});

void test('stages: abandon keeps partial reward, zero penalty', () => {
  let run = runToStageDone(createEventRun('festival'));
  const partial = run.capsEarned;
  assert.ok(partial > 0);
  let fired: string | null = null;
  for (let t = 0; t <= EVENT_ABANDON_SEC * 10 + 2; t++) {
    const step = advanceEventRun(run, {
      distToTarget: 500,
      distToSpot: EVENT_ABANDON_DIST + 50,
      speed: 20,
      dt: 0.1,
    });
    run = step.run;
    assert.ok(step.capsDelta >= 0);
    if (step.fired) fired = step.fired;
  }
  assert.equal(fired, 'abandoned');
  assert.equal(run.capsEarned, partial);
});

void test('stages: budget expiry keeps partial; dash needs speed; dwell decays not resets', () => {
  // dash 段慢慢走進去不算，給 need-dash 提示
  let run = runToStageDone(createEventRun('delivery-help'));
  run = runToStageDone(run); // 現在在 dash 段
  const slow = advanceEventRun(run, { distToTarget: 0, distToSpot: 5, speed: 3, dt: 0.1 });
  assert.equal(slow.fired, 'need-dash');
  assert.equal(slow.run.stageIdx, 2);

  // dwell 被擠出圈快速衰減不歸零
  let r2 = createEventRun('citizen-help');
  r2 = advanceEventRun(r2, { distToTarget: 0, distToSpot: 5, speed: 0, dt: 1 }).run;
  assert.ok(r2.dwell > 0);
  r2 = advanceEventRun(r2, { distToTarget: 99, distToSpot: 5, speed: 0, dt: 0.2 }).run;
  assert.ok(r2.dwell > 0 && r2.dwell < 1);

  // 時限到保留部分
  let r3 = runToStageDone(createEventRun('market-rush'));
  const partial = r3.capsEarned;
  for (let t = 0; t < EVENT_RUN_BUDGET_SEC * 10 + 20 && r3.status === 'active'; t++) {
    r3 = advanceEventRun(r3, { distToTarget: 99, distToSpot: 5, speed: 0, dt: 0.1 }).run;
  }
  assert.equal(r3.status, 'expired');
  assert.equal(r3.capsEarned, partial);
});

void test('stages: dash mercy fallback lets slow walker finish, no soft-lock', () => {
  let run = runToStageDone(createEventRun('delivery-help'));
  run = runToStageDone(run);
  for (let t = 0; t < 60 && run.status === 'active'; t++) {
    run = advanceEventRun(run, { distToTarget: 0, distToSpot: 5, speed: 3, dt: 0.1 }).run;
  }
  assert.equal(run.status, 'done');
});
