import test from 'node:test';
import assert from 'node:assert/strict';

import { BattleSimulation } from '../assets/scripts/core/BattleSimulation.ts';
import type {
    ActorDefinition,
    AutoSkillDefinition,
    CombatBehaviorDefinition,
    Team,
} from '../assets/scripts/core/BattleTypes.ts';

const AUTO_SHIELD: AutoSkillDefinition = {
    id: 'review-auto-shield',
    name: '审查自动护盾',
    kind: 'lowest-shield',
    cooldown: 0.01,
    amount: 10,
    duration: 1,
};

function behavior(
    overrides: Partial<CombatBehaviorDefinition> = {},
): CombatBehaviorDefinition {
    return {
        movement: {
            kind: 'melee',
            chaseRange: 320,
            preferredRange: 36,
            rangeTolerance: 5,
            ...overrides.movement,
        },
        targeting: {
            retargetInterval: 0.3,
            switchMargin: 20,
            focusBonus: 180,
            ...overrides.targeting,
        },
        avoidance: {
            friendlyWeight: 0,
            hostileWeight: 0,
            maxSpeed: 12,
            padding: 0,
            holdAttackScale: 0.3,
            ...overrides.avoidance,
        },
    };
}

function actor(
    id: string,
    team: Team,
    overrides: Partial<ActorDefinition> = {},
): ActorDefinition {
    return {
        id,
        team,
        name: id,
        archetype: 'review',
        role: '审查测试单位',
        maxHp: 100,
        attack: 10,
        attackRange: 50,
        attackInterval: 1,
        moveSpeed: 0,
        attackKind: 'melee',
        radius: 10,
        start: { x: 0, y: 0 },
        color: team === 'ally' ? '#72d49a' : '#e87565',
        behavior: behavior(),
        ...overrides,
    };
}

function distanceBetween(
    left: { x: number; y: number },
    right: { x: number; y: number },
): number {
    return Math.hypot(left.x - right.x, left.y - right.y);
}

test('一击击杀带反击灼烧的目标后不再灼烧攻击者', () => {
    const sim = new BattleSimulation([
        actor('attacker', 'ally', {
            start: { x: 0, y: 0 },
            attackInterval: 0,
        }),
        actor('target', 'enemy', {
            start: { x: 40, y: 0 },
            maxHp: 1,
            passive: { counterBurnOnMelee: true },
        }),
    ]);

    sim.update(0.01);

    assert.equal(sim.getActor('target')?.alive, false);
    assert.equal(
        sim.getActor('attacker')?.burnRemaining,
        0,
        '目标死亡后不应再由反击灼烧攻击者',
    );
});

test('一击击杀带近战反弹的目标后不再反弹伤害', () => {
    const sim = new BattleSimulation([
        actor('attacker', 'ally', {
            start: { x: 0, y: 0 },
            attackInterval: 0,
        }),
        actor('target', 'enemy', {
            start: { x: 40, y: 0 },
            maxHp: 1,
            passive: {
                reflectMeleeChance: 1,
                reflectMeleeDamage: 5,
            },
        }),
    ]);

    sim.update(0.01);

    assert.equal(sim.getActor('target')?.alive, false);
    assert.equal(
        sim.getActor('attacker')?.hp,
        100,
        '目标死亡后不应再反弹近战伤害',
    );
});

test('单位被灼烧致死时不会释放自动技能', () => {
    const sim = new BattleSimulation([
        actor('burning', 'ally', {
            start: { x: 0, y: 0 },
            autoSkill: AUTO_SHIELD,
        }),
        actor('other', 'ally', {
            start: { x: 20, y: 0 },
        }),
    ]);
    const burning = sim.getActor('burning')!;
    burning.hp = 1;
    burning.burnDps = 100;
    burning.burnRemaining = 0.1;

    sim.update(0.01);

    assert.equal(burning.alive, false);
    assert.equal(
        sim.getActor('other')?.shield,
        0,
        '灼烧致死发生的同一时间步不应继续执行自动技能',
    );
});

test('victory 结束后焦点和存活单位不保留死亡目标引用', () => {
    const sim = new BattleSimulation([
        actor('attacker', 'ally', {
            start: { x: 0, y: 0 },
            attackInterval: 0,
        }),
        actor('target', 'enemy', {
            start: { x: 40, y: 0 },
            maxHp: 1,
        }),
    ]);

    assert.equal(sim.setFocus('target'), true);
    sim.update(0.01);

    const staleTargets = sim.actors
        .filter((runtimeActor) => runtimeActor.alive && runtimeActor.targetId !== null)
        .filter((runtimeActor) => sim.getActor(runtimeActor.targetId!)?.alive !== true)
        .map((runtimeActor) => ({
            actorId: runtimeActor.id,
            targetId: runtimeActor.targetId,
        }));

    assert.equal(sim.getOutcome(), 'victory');
    assert.deepEqual(
        {
            focusTargetId: sim.getFocusTargetId(),
            staleTargets,
        },
        {
            focusTargetId: null,
            staleTargets: [],
        },
        'victory 终局应清理焦点和所有指向死亡单位的目标引用',
    );
});

test('padding 扩展影响带会产生有限避让且不要求固定修正公式', () => {
    const padding = 6;
    const sharedAvoidance = behavior({
        movement: {
            kind: 'melee',
            chaseRange: 10,
            preferredRange: 36,
            rangeTolerance: 5,
        },
        avoidance: {
            friendlyWeight: 1,
            hostileWeight: 0,
            maxSpeed: 12,
            padding,
            holdAttackScale: 0.3,
        },
    });
    const sim = new BattleSimulation([
        actor('left', 'ally', {
            start: { x: -11, y: 0 },
            behavior: sharedAvoidance,
        }),
        actor('right', 'ally', {
            start: { x: 11, y: 0 },
            behavior: sharedAvoidance,
        }),
        actor('enemy', 'enemy', {
            start: { x: 100, y: 0 },
        }),
    ]);
    const left = sim.getActor('left')!;
    const right = sim.getActor('right')!;
    const contactDistance = left.radius + right.radius;
    const influenceDistance = contactDistance + padding;
    const distanceBefore = distanceBetween(left.position, right.position);
    const leftBefore = { ...left.position };
    const rightBefore = { ...right.position };

    assert.ok(distanceBefore > contactDistance);
    assert.ok(distanceBefore < influenceDistance);

    sim.update(0.01);

    const distanceAfter = distanceBetween(left.position, right.position);
    const leftMoved = left.position.x !== leftBefore.x || left.position.y !== leftBefore.y;
    const rightMoved = right.position.x !== rightBefore.x || right.position.y !== rightBefore.y;

    assert.ok(
        leftMoved && rightMoved,
        `padding 额外影响带内应产生避让：before=${distanceBefore}, after=${distanceAfter}`,
    );
    assert.ok(Number.isFinite(left.position.x) && Number.isFinite(left.position.y));
    assert.ok(Number.isFinite(right.position.x) && Number.isFinite(right.position.y));
    assert.ok(distanceAfter > distanceBefore);
    assert.ok(
        distanceAfter - distanceBefore <= 2 * sharedAvoidance.avoidance.maxSpeed * 0.01 + 1e-9,
        '避让结果应是有限修正，不要求特定调参公式',
    );
});

test('攻击者存活时命中眩晕仍按配置正常施加', () => {
    const stunDuration = 0.8;
    const sim = new BattleSimulation([
        actor('attacker', 'ally', {
            start: { x: 0, y: 0 },
            attackInterval: 0,
            passive: {
                stunOnHitChance: 1,
                stunDuration,
            },
        }),
        actor('target', 'enemy', {
            start: { x: 40, y: 0 },
        }),
    ], 20261203);

    sim.update(0.01);

    assert.equal(sim.getActor('attacker')?.alive, true);
    assert.equal(sim.getActor('target')?.alive, true);
    assert.equal(
        sim.getActor('target')?.stunRemaining,
        stunDuration,
        '攻击者存活时应正常施加命中眩晕',
    );
});

test('近战反弹击杀攻击者后不再施加命中眩晕', () => {
    const stunDuration = 0.8;
    const sim = new BattleSimulation([
        actor('attacker', 'ally', {
            start: { x: 0, y: 0 },
            maxHp: 1,
            attackInterval: 0,
            passive: {
                stunOnHitChance: 1,
                stunDuration,
            },
        }),
        actor('target', 'enemy', {
            start: { x: 40, y: 0 },
            passive: {
                reflectMeleeChance: 1,
                reflectMeleeDamage: 5,
            },
        }),
    ], 20261203);

    sim.update(0.01);

    assert.equal(sim.getActor('attacker')?.alive, false);
    assert.equal(sim.getActor('target')?.alive, true);
    assert.equal(
        sim.getActor('target')?.stunRemaining,
        0,
        '攻击者被反弹击杀后不应再施加命中眩晕',
    );
});
