import test from 'node:test';
import assert from 'node:assert/strict';

import { BattleSimulation } from '../assets/scripts/core/BattleSimulation.ts';
import {
    ACTIVE_ALLIES,
    ALL_BATTLE_DEFINITIONS,
    ARENA_BOUNDS,
} from '../assets/scripts/config/BattleConfig.ts';
import type { ActorDefinition } from '../assets/scripts/core/BattleTypes.ts';

type MovementKind = 'melee' | 'ranged' | 'support';

interface TestBehavior {
    movement: {
        kind: MovementKind;
        chaseRange: number;
        preferredRange: number;
        rangeTolerance: number;
    };
    targeting: {
        retargetInterval: number;
        switchMargin: number;
        focusBonus: number;
    };
    avoidance: {
        friendlyWeight: number;
        hostileWeight: number;
        maxSpeed: number;
        padding: number;
        holdAttackScale: number;
    };
}

type TestActorDefinition = ActorDefinition & {
    behavior: TestBehavior;
};

function behavior(
    movement: Partial<TestBehavior['movement']> = {},
    targeting: Partial<TestBehavior['targeting']> = {},
    avoidance: Partial<TestBehavior['avoidance']> = {},
): TestBehavior {
    return {
        movement: {
            kind: 'melee',
            chaseRange: 320,
            preferredRange: 36,
            rangeTolerance: 5,
            ...movement,
        },
        targeting: {
            retargetInterval: 0.3,
            switchMargin: 20,
            focusBonus: 180,
            ...targeting,
        },
        avoidance: {
            friendlyWeight: 0,
            hostileWeight: 0,
            maxSpeed: 16,
            padding: 5,
            holdAttackScale: 0.3,
            ...avoidance,
        },
    };
}

function actor(
    id: string,
    team: 'ally' | 'enemy',
    overrides: Partial<ActorDefinition> = {},
    combatBehavior = behavior(),
): TestActorDefinition {
    return {
        id,
        team,
        name: id,
        archetype: 'test',
        role: '测试单位',
        maxHp: 1000,
        attack: 1,
        attackRange: 45,
        attackInterval: 1,
        moveSpeed: 40,
        attackKind: 'melee',
        radius: 12,
        start: { x: 0, y: 0 },
        color: team === 'ally' ? '#72d49a' : '#e87565',
        behavior: combatBehavior,
        ...overrides,
    };
}

function distance(sim: BattleSimulation, leftId: string, rightId: string): number {
    const left = sim.getActor(leftId)!;
    const right = sim.getActor(rightId)!;
    return Math.hypot(left.position.x - right.position.x, left.position.y - right.position.y);
}

function simulate(sim: BattleSimulation, seconds: number, step = 1 / 30): void {
    const iterations = Math.ceil(seconds / step);
    for (let index = 0; index < iterations; index += 1) {
        sim.update(step);
    }
}

test('近战单位接近目标后停在攻击停带，不再持续贴近', () => {
    const sim = new BattleSimulation([
        actor(
            'melee',
            'ally',
            { start: { x: 0, y: 0 }, moveSpeed: 60, attackRange: 45, attack: 0 },
            behavior({ kind: 'melee', preferredRange: 40, rangeTolerance: 4 }),
        ),
        actor(
            'target',
            'enemy',
            { start: { x: 220, y: 0 }, moveSpeed: 0, attack: 0 },
        ),
    ]);

    simulate(sim, 4);
    const settledDistance = distance(sim, 'melee', 'target');
    const settledX = sim.getActor('melee')!.position.x;

    simulate(sim, 1);

    assert.ok(settledDistance >= 36);
    assert.ok(settledDistance <= 45);
    assert.ok(Math.abs(sim.getActor('melee')!.position.x - settledX) < 0.5);
});

test('远程单位接近至合理射程后停止，不冲到目标身上', () => {
    const sim = new BattleSimulation([
        actor(
            'ranged',
            'ally',
            {
                start: { x: 0, y: 0 },
                moveSpeed: 100,
                attackRange: 120,
                attack: 0,
            },
            behavior({ kind: 'ranged', preferredRange: 90, rangeTolerance: 8 }),
        ),
        actor(
            'target',
            'enemy',
            { start: { x: 300, y: 0 }, moveSpeed: 0, attack: 0 },
        ),
    ]);

    simulate(sim, 4);
    const settledDistance = distance(sim, 'ranged', 'target');
    const settledX = sim.getActor('ranged')!.position.x;

    simulate(sim, 1);

    assert.ok(settledDistance >= 82);
    assert.ok(settledDistance <= 120);
    assert.ok(Math.abs(sim.getActor('ranged')!.position.x - settledX) < 0.5);
});

test('远程单位被贴得过近时会后撤到有迟滞的射程停带', () => {
    const sim = new BattleSimulation([
        actor(
            'ranged',
            'ally',
            {
                start: { x: 0, y: 0 },
                moveSpeed: 100,
                attackRange: 120,
                attack: 1,
            },
            behavior({ kind: 'ranged', preferredRange: 90, rangeTolerance: 8 }),
        ),
        actor(
            'target',
            'enemy',
            { start: { x: 55, y: 0 }, moveSpeed: 0, attack: 0 },
        ),
    ]);

    simulate(sim, 2);

    assert.ok(distance(sim, 'ranged', 'target') >= 80);
    assert.ok(distance(sim, 'ranged', 'target') <= 98);
});

test('辅助单位保持比远程单位更靠后的自然站位', () => {
    const supportBehavior = behavior(
        {
            kind: 'support',
            chaseRange: 340,
            preferredRange: 130,
            rangeTolerance: 8,
        },
        {},
        { friendlyWeight: 0 },
    );
    const rangedBehavior = behavior(
        {
            kind: 'ranged',
            chaseRange: 340,
            preferredRange: 85,
            rangeTolerance: 8,
        },
        {},
        { friendlyWeight: 0 },
    );
    const sim = new BattleSimulation([
        actor(
            'support',
            'ally',
            { start: { x: -30, y: -50 }, moveSpeed: 80, attackRange: 45, attack: 0 },
            supportBehavior,
        ),
        actor(
            'ranged',
            'ally',
            { start: { x: 30, y: -50 }, moveSpeed: 80, attackRange: 110, attack: 0 },
            rangedBehavior,
        ),
        actor(
            'target',
            'enemy',
            { start: { x: 0, y: 100 }, moveSpeed: 0, attack: 0 },
        ),
    ]);

    simulate(sim, 5);

    const supportDistance = distance(sim, 'support', 'target');
    const rangedDistance = distance(sim, 'ranged', 'target');
    const distances = JSON.stringify({
        supportDistance,
        rangedDistance,
        supportTarget: sim.getActor('support')!.targetId,
        rangedTarget: sim.getActor('ranged')!.targetId,
        supportPosition: sim.getActor('support')!.position,
        rangedPosition: sim.getActor('ranged')!.position,
        elapsed: sim.getElapsedTime(),
        outcome: sim.getOutcome(),
    });
    assert.ok(supportDistance >= 122, distances);
    assert.ok(rangedDistance <= 93, distances);
    assert.ok(supportDistance > rangedDistance + 25, distances);
});

test('辅助单位被贴身且已进入攻击距离时优先保持攻击，而不是持续后撤', () => {
    const sim = new BattleSimulation([
        actor(
            'support',
            'ally',
            { start: { x: 0, y: 0 }, moveSpeed: 60, attackRange: 45, attack: 1 },
            behavior({ kind: 'support', preferredRange: 130, rangeTolerance: 10 }),
        ),
        actor(
            'target',
            'enemy',
            { start: { x: 0, y: 40 }, moveSpeed: 0, attack: 0 },
        ),
    ]);

    simulate(sim, 1);

    assert.ok(distance(sim, 'support', 'target') <= 45);
    assert.ok(Math.abs(sim.getActor('support')!.position.y) < 0.5);
});

test('辅助单位到达安全距离后，不会仅因敌人接近而无限后撤', () => {
    const sim = new BattleSimulation([
        actor(
            'support',
            'ally',
            { start: { x: 0, y: 0 }, moveSpeed: 60, attackRange: 45, attack: 0 },
            behavior({ kind: 'support', preferredRange: 130, rangeTolerance: 10 }),
        ),
        actor(
            'target',
            'enemy',
            { start: { x: 0, y: 100 }, moveSpeed: 0, attack: 0 },
        ),
    ]);

    simulate(sim, 1);

    assert.ok(Math.abs(sim.getActor('support')!.position.y) < 0.5);
});

test('索敌按间隔重算，且不会因轻微距离变化立即切换目标', () => {
    const sim = new BattleSimulation([
        actor(
            'ally',
            'ally',
            { moveSpeed: 0, attack: 0 },
            behavior(
                { chaseRange: 300 },
                { retargetInterval: 1, switchMargin: 20, focusBonus: 0 },
            ),
        ),
        actor('current', 'enemy', { start: { x: 95, y: 0 }, moveSpeed: 0, attack: 0 }),
        actor('rival', 'enemy', { start: { x: 100, y: 0 }, moveSpeed: 0, attack: 0 }),
    ]);

    sim.update(0.01);
    assert.equal(sim.getActor('ally')!.targetId, 'current');

    sim.getActor('rival')!.position.x = 70;
    sim.update(0.2);
    assert.equal(sim.getActor('ally')!.targetId, 'current');

    simulate(sim, 1);
    assert.equal(sim.getActor('ally')!.targetId, 'rival');
});

test('已经能攻击当前目标时，不会为远处集火目标放弃有效攻击', () => {
    const sim = new BattleSimulation([
        actor(
            'ally',
            'ally',
            { moveSpeed: 0, attack: 0, attackRange: 45 },
            behavior(
                { chaseRange: 300, preferredRange: 40, rangeTolerance: 4 },
                { retargetInterval: 1, switchMargin: 20, focusBonus: 180 },
            ),
        ),
        actor('near', 'enemy', { start: { x: 40, y: 0 }, moveSpeed: 0, attack: 0 }),
        actor('focused', 'enemy', { start: { x: 250, y: 0 }, moveSpeed: 0, attack: 0 }),
    ]);

    sim.update(0.01);
    assert.equal(sim.getActor('ally')!.targetId, 'near');
    assert.equal(sim.setFocus('focused'), true);

    sim.update(1.1);
    assert.equal(sim.getActor('ally')!.targetId, 'near');
});

test('集火目标超出追击范围时只参与远距离评分而不被追逐', () => {
    const sim = new BattleSimulation([
        actor(
            'ally',
            'ally',
            { moveSpeed: 50, attack: 0, attackRange: 45 },
            behavior(
                { chaseRange: 180, preferredRange: 40, rangeTolerance: 4 },
                { retargetInterval: 0.2, switchMargin: 20, focusBonus: 500 },
            ),
        ),
        actor('near', 'enemy', { start: { x: 120, y: 0 }, moveSpeed: 0, attack: 0 }),
        actor('focused', 'enemy', { start: { x: 300, y: 0 }, moveSpeed: 0, attack: 0 }),
    ]);

    sim.update(0.01);
    assert.equal(sim.setFocus('focused'), true);
    sim.update(0.2);

    assert.equal(sim.getActor('ally')!.targetId, 'near');
});

test('当前目标失效或超出追击范围时立即重新索敌', () => {
    const sim = new BattleSimulation([
        actor(
            'ally',
            'ally',
            { moveSpeed: 0, attack: 0 },
            behavior(
                { chaseRange: 200 },
                { retargetInterval: 1, switchMargin: 20, focusBonus: 0 },
            ),
        ),
        actor('near', 'enemy', { start: { x: 80, y: 0 }, moveSpeed: 0, attack: 0 }),
        actor('far', 'enemy', { start: { x: 250, y: 0 }, moveSpeed: 0, attack: 0 }),
    ]);

    sim.update(0.01);
    assert.equal(sim.getActor('ally')!.targetId, 'near');

    sim.getActor('near')!.alive = false;
    sim.update(0.01);

    assert.equal(sim.getActor('ally')!.targetId, null);
});

test('目标死亡后会在追击范围内选择新的有效目标', () => {
    const sim = new BattleSimulation([
        actor(
            'ally',
            'ally',
            { moveSpeed: 0, attack: 0 },
            behavior({ chaseRange: 220 }),
        ),
        actor('near', 'enemy', { start: { x: 80, y: 0 }, moveSpeed: 0, attack: 0 }),
        actor('next', 'enemy', { start: { x: 140, y: 0 }, moveSpeed: 0, attack: 0 }),
    ]);

    sim.update(0.01);
    assert.equal(sim.getActor('ally')!.targetId, 'near');

    sim.getActor('near')!.alive = false;
    sim.update(0.01);

    assert.equal(sim.getActor('ally')!.targetId, 'next');
});

test('集火目标死亡后清除集火并恢复自动索敌', () => {
    const sim = new BattleSimulation([
        actor(
            'ally',
            'ally',
            { moveSpeed: 0, attack: 0 },
            behavior(
                { chaseRange: 260 },
                { retargetInterval: 1, switchMargin: 20, focusBonus: 180 },
            ),
        ),
        actor('near', 'enemy', { start: { x: 90, y: 0 }, moveSpeed: 0, attack: 0 }),
        actor('focused', 'enemy', { start: { x: 160, y: 0 }, moveSpeed: 0, attack: 0 }),
    ]);

    assert.equal(sim.setFocus('focused'), true);
    sim.update(0.01);
    assert.equal(sim.getActor('ally')!.targetId, 'focused');

    sim.getActor('focused')!.alive = false;
    sim.update(0.01);

    assert.equal(sim.getFocusTargetId(), null);
    assert.equal(sim.getActor('ally')!.targetId, 'near');
});

test('移动和战斗在暂停时冻结，恢复后继续执行新行为', () => {
    const sim = new BattleSimulation([
        actor(
            'melee',
            'ally',
            { start: { x: 0, y: 0 }, moveSpeed: 60, attack: 0 },
            behavior({ kind: 'melee', preferredRange: 40, rangeTolerance: 4 }),
        ),
        actor(
            'target',
            'enemy',
            { start: { x: 260, y: 0 }, moveSpeed: 0, attack: 0 },
        ),
    ]);

    sim.update(0.5);
    const beforePause = sim.getActor('melee')!.position.x;
    sim.setPaused(true);
    sim.update(1);
    assert.equal(sim.getActor('melee')!.position.x, beforePause);

    sim.setPaused(false);
    sim.update(0.5);
    assert.ok(sim.getActor('melee')!.position.x > beforePause);
});

test('软避让只做有限修正，允许单位短暂保持轻微重叠', () => {
    const avoidance = behavior(
        { kind: 'melee', preferredRange: 36, rangeTolerance: 5 },
        {},
        {
            friendlyWeight: 1,
            hostileWeight: 0,
            maxSpeed: 12,
            padding: 5,
            holdAttackScale: 0.3,
        },
    );
    const sim = new BattleSimulation([
        actor(
            'left',
            'ally',
            { start: { x: -10, y: 0 }, moveSpeed: 0, attack: 0 },
            avoidance,
        ),
        actor(
            'right',
            'ally',
            { start: { x: 10, y: 0 }, moveSpeed: 0, attack: 0 },
            avoidance,
        ),
        actor(
            'target',
            'enemy',
            { start: { x: 0, y: 100 }, moveSpeed: 0, attack: 0 },
        ),
    ]);

    sim.update(0.1);
    const separated = distance(sim, 'left', 'right');

    assert.ok(separated > 20.1);
    assert.ok(separated < 24);
});

test('友方单位不会长期完全重叠，分离后保持稳定而不持续抖动', () => {
    const avoidance = behavior(
        { kind: 'melee', preferredRange: 36, rangeTolerance: 5 },
        {},
        {
            friendlyWeight: 1,
            hostileWeight: 0,
            maxSpeed: 12,
            padding: 5,
            holdAttackScale: 0.3,
        },
    );
    const sim = new BattleSimulation([
        actor(
            'left',
            'ally',
            { start: { x: 0, y: 0 }, moveSpeed: 0, attack: 0 },
            avoidance,
        ),
        actor(
            'right',
            'ally',
            { start: { x: 0, y: 0 }, moveSpeed: 0, attack: 0 },
            avoidance,
        ),
        actor(
            'target',
            'enemy',
            { start: { x: 0, y: 120 }, moveSpeed: 0, attack: 0 },
        ),
    ]);

    simulate(sim, 4);
    const settled = distance(sim, 'left', 'right');
    const observations: number[] = [];
    for (let index = 0; index < 10; index += 1) {
        simulate(sim, 0.1);
        observations.push(distance(sim, 'left', 'right'));
    }

    const spread = Math.max(...observations) - Math.min(...observations);
    const detail = JSON.stringify({ settled, spread, observations });
    assert.ok(settled > 8, detail);
    assert.ok(spread < 0.25, detail);
});

test('攻击保持状态下的避让不会持续把单位推出攻击距离', () => {
    const avoidance = behavior(
        { kind: 'melee', preferredRange: 40, rangeTolerance: 4 },
        {},
        {
            friendlyWeight: 1,
            hostileWeight: 0,
            maxSpeed: 20,
            padding: 5,
            holdAttackScale: 0.3,
        },
    );
    const sim = new BattleSimulation([
        actor(
            'attacker',
            'ally',
            { start: { x: 0, y: 40 }, moveSpeed: 0, attack: 0, attackRange: 45 },
            avoidance,
        ),
        actor(
            'friendly',
            'ally',
            { start: { x: 0, y: 20 }, moveSpeed: 0, attack: 0, attackRange: 45 },
            avoidance,
        ),
        actor(
            'target',
            'enemy',
            { start: { x: 0, y: 0 }, moveSpeed: 0, attack: 0 },
        ),
    ]);

    simulate(sim, 0.5);

    assert.ok(distance(sim, 'attacker', 'friendly') > 20.1);
    assert.ok(distance(sim, 'attacker', 'target') <= 45);
});

test('友方和敌对避让权重可以独立配置', () => {
    const friendlyOnly = behavior(
        {},
        {},
        {
            friendlyWeight: 0,
            hostileWeight: 1,
            maxSpeed: 12,
            padding: 5,
            holdAttackScale: 0.3,
        },
    );
    const allies = new BattleSimulation([
        actor(
            'left',
            'ally',
            { start: { x: 0, y: 0 }, moveSpeed: 0, attack: 0 },
            friendlyOnly,
        ),
        actor(
            'right',
            'ally',
            { start: { x: 0, y: 0 }, moveSpeed: 0, attack: 0 },
            friendlyOnly,
        ),
        actor(
            'target',
            'enemy',
            { start: { x: 0, y: 120 }, moveSpeed: 0, attack: 0 },
        ),
    ]);
    simulate(allies, 1);
    assert.ok(distance(allies, 'left', 'right') < 0.01);

    const hostileOnly = behavior(
        {},
        {},
        {
            friendlyWeight: 0,
            hostileWeight: 1,
            maxSpeed: 12,
            padding: 5,
            holdAttackScale: 0.3,
        },
    );
    const opposing = new BattleSimulation([
        actor(
            'ally',
            'ally',
            { start: { x: 0, y: 0 }, moveSpeed: 0, attack: 0, attackRange: 45 },
            hostileOnly,
        ),
        actor(
            'enemy',
            'enemy',
            { start: { x: 0, y: 0 }, moveSpeed: 0, attack: 0, attackRange: 45 },
        ),
    ]);

    simulate(opposing, 1);
    assert.ok(distance(opposing, 'ally', 'enemy') > 2);
});

test('正式战斗数据为各定位提供独立且完整的 AI Profile', () => {
    for (const definition of ALL_BATTLE_DEFINITIONS) {
        assert.ok(definition.behavior, `${definition.id} 缺少 behavior`);
        const { movement, targeting, avoidance } = definition.behavior!;
        assert.ok(movement.chaseRange > movement.preferredRange);
        assert.ok(movement.preferredRange > 0);
        assert.ok(movement.rangeTolerance >= 0);
        assert.ok(targeting.retargetInterval > 0);
        assert.ok(targeting.switchMargin >= 0);
        assert.ok(targeting.focusBonus >= 0);
        assert.ok(avoidance.friendlyWeight >= 0);
        assert.ok(avoidance.hostileWeight >= 0);
        assert.ok(avoidance.maxSpeed > 0);
        assert.ok(avoidance.padding >= 0);
        assert.ok(avoidance.holdAttackScale >= 0);
    }

    const allyKinds = new Set(ACTIVE_ALLIES.map((definition) => definition.behavior!.movement.kind));
    assert.deepEqual([...allyKinds].sort(), ['melee', 'ranged', 'support']);

    const sim = new BattleSimulation(ALL_BATTLE_DEFINITIONS, 20261203, ARENA_BOUNDS);
    simulate(sim, 45);
    assert.notEqual(sim.getOutcome(), 'ongoing');
});
