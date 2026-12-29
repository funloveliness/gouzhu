import test from 'node:test';
import assert from 'node:assert/strict';

import { BattleSimulation } from '../assets/scripts/core/BattleSimulation.ts';
import {
    ALL_BATTLE_DEFINITIONS,
    ARENA_BOUNDS,
} from '../assets/scripts/config/BattleConfig.ts';
import type {
    BattleOutcome,
    RuntimeActor,
    Team,
} from '../assets/scripts/core/BattleTypes.ts';

const FIXED_SEED = 20261203;
const FIXED_STEP = 1 / 60;
const MAX_SIMULATION_STEPS = 60 * 60;
const REPEAT_COUNT = 8;
const BOUNDS_EPSILON = 1e-9;

interface ActorSnapshot {
    id: string;
    team: Team;
    alive: boolean;
    hp: number;
    shield: number;
    shieldDuration: number;
    position: {
        x: number;
        y: number;
    };
    targetId: string | null;
    attackCooldownRemaining: number;
    autoCooldownRemaining: number;
    activeCooldownRemaining: number;
    retargetRemaining: number;
    stunRemaining: number;
    burnRemaining: number;
    burnDps: number;
}

interface BattleSnapshot {
    outcome: BattleOutcome;
    elapsedTime: number;
    focusTargetId: string | null;
    actors: ActorSnapshot[];
}

interface BattleRun {
    simulation: BattleSimulation;
    steps: number;
    snapshot: BattleSnapshot;
}

function snapshotActor(actor: RuntimeActor): ActorSnapshot {
    return {
        id: actor.id,
        team: actor.team,
        alive: actor.alive,
        hp: actor.hp,
        shield: actor.shield,
        shieldDuration: actor.shieldDuration,
        position: {
            x: actor.position.x,
            y: actor.position.y,
        },
        targetId: actor.targetId,
        attackCooldownRemaining: actor.attackCooldownRemaining,
        autoCooldownRemaining: actor.autoCooldownRemaining,
        activeCooldownRemaining: actor.activeCooldownRemaining,
        retargetRemaining: actor.retargetRemaining,
        stunRemaining: actor.stunRemaining,
        burnRemaining: actor.burnRemaining,
        burnDps: actor.burnDps,
    };
}

function snapshotBattle(sim: BattleSimulation): BattleSnapshot {
    return {
        outcome: sim.getOutcome(),
        elapsedTime: sim.getElapsedTime(),
        focusTargetId: sim.getFocusTargetId(),
        actors: sim.actors
            .map(snapshotActor)
            .sort((left, right) => left.id.localeCompare(right.id)),
    };
}

function assertFinite(value: number, label: string): void {
    assert.ok(Number.isFinite(value), `${label} 不是有限数：${value}`);
}

function assertNonNegative(value: number, label: string): void {
    assertFinite(value, label);
    assert.ok(value >= 0, `${label} 为负数：${value}`);
}

function assertSimulationInvariants(sim: BattleSimulation, step: number): void {
    const context = `第 ${step} 个固定时间步`;
    assert.equal(sim.actors.length, 6, `${context} 单位总数发生变化`);
    assert.equal(new Set(sim.actors.map((actor) => actor.id)).size, 6, `${context} 单位 ID 重复`);
    assert.equal(sim.actors.filter((actor) => actor.team === 'ally').length, 3, `${context} 我方数量变化`);
    assert.equal(sim.actors.filter((actor) => actor.team === 'enemy').length, 3, `${context} 敌方数量变化`);
    assertNonNegative(sim.getElapsedTime(), `${context} 模拟时间`);
    assert.ok(
        ['ongoing', 'victory', 'defeat', 'draw'].includes(sim.getOutcome()),
        `${context} 战斗结果非法：${sim.getOutcome()}`,
    );

    for (const actor of sim.actors) {
        const actorContext = `${context} ${actor.id}`;
        assertFinite(actor.maxHp, `${actorContext} maxHp`);
        assert.ok(actor.maxHp > 0, `${actorContext} maxHp 必须大于 0`);
        assertFinite(actor.hp, `${actorContext} hp`);
        assert.ok(actor.hp >= 0 && actor.hp <= actor.maxHp, `${actorContext} hp 越界：${actor.hp}`);
        assert.equal(actor.alive, actor.hp > 0, `${actorContext} alive 与 hp 不一致`);

        assertFinite(actor.position.x, `${actorContext} position.x`);
        assertFinite(actor.position.y, `${actorContext} position.y`);
        assert.ok(
            actor.position.x >= ARENA_BOUNDS.minX - BOUNDS_EPSILON
                && actor.position.x <= ARENA_BOUNDS.maxX + BOUNDS_EPSILON,
            `${actorContext} position.x 越界：${actor.position.x}`,
        );
        assert.ok(
            actor.position.y >= ARENA_BOUNDS.minY - BOUNDS_EPSILON
                && actor.position.y <= ARENA_BOUNDS.maxY + BOUNDS_EPSILON,
            `${actorContext} position.y 越界：${actor.position.y}`,
        );

        assertNonNegative(actor.shield, `${actorContext} shield`);
        assertNonNegative(actor.shieldDuration, `${actorContext} shieldDuration`);
        assertNonNegative(actor.attackCooldownRemaining, `${actorContext} attackCooldownRemaining`);
        assertNonNegative(actor.autoCooldownRemaining, `${actorContext} autoCooldownRemaining`);
        assertNonNegative(actor.activeCooldownRemaining, `${actorContext} activeCooldownRemaining`);
        assertNonNegative(actor.retargetRemaining, `${actorContext} retargetRemaining`);
        assertNonNegative(actor.stunRemaining, `${actorContext} stunRemaining`);
        assertNonNegative(actor.burnRemaining, `${actorContext} burnRemaining`);
        assertNonNegative(actor.burnDps, `${actorContext} burnDps`);

        if (actor.targetId !== null) {
            const target = sim.getActor(actor.targetId);
            assert.ok(target, `${actorContext} 指向不存在的目标：${actor.targetId}`);
            assert.notEqual(target.team, actor.team, `${actorContext} 指向了同阵营目标`);
        }
    }
}

function runFixedBattle(): BattleRun {
    const sim = new BattleSimulation(ALL_BATTLE_DEFINITIONS, FIXED_SEED, ARENA_BOUNDS);
    let steps = 0;

    while (sim.getOutcome() === 'ongoing' && steps < MAX_SIMULATION_STEPS) {
        sim.update(FIXED_STEP);
        steps += 1;
        assertSimulationInvariants(sim, steps);
    }

    assert.notEqual(
        sim.getOutcome(),
        'ongoing',
        `${MAX_SIMULATION_STEPS} 个固定时间步后战斗仍未结束`,
    );

    return {
        simulation: sim,
        steps,
        snapshot: snapshotBattle(sim),
    };
}

test('固定种子和固定时间步的重复 3v3 模拟得到一致的终态', () => {
    const baseline = runFixedBattle();

    for (let repeat = 1; repeat < REPEAT_COUNT; repeat += 1) {
        const current = runFixedBattle();
        assert.equal(
            current.steps,
            baseline.steps,
            `第 ${repeat + 1} 次模拟的结束步数不同`,
        );
        assert.deepEqual(
            current.snapshot,
            baseline.snapshot,
            `第 ${repeat + 1} 次模拟的终态与基线不同`,
        );
    }
});

test('3v3 战斗结束后继续推进固定时间步不会改变终态', () => {
    const run = runFixedBattle();
    const beforeUpdate = snapshotBattle(run.simulation);

    const events = run.simulation.update(FIXED_STEP);

    assert.deepEqual(events, []);
    assert.deepEqual(snapshotBattle(run.simulation), beforeUpdate);
});
