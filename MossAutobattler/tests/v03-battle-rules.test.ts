import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import {
    ACTIVE_ALLIES,
    ALL_BATTLE_DEFINITIONS,
    ARENA_BOUNDS,
    ENEMIES,
} from '../assets/scripts/config/BattleConfig.ts';
import { BattleSimulation } from '../assets/scripts/core/BattleSimulation.ts';
import { RunSimulation } from '../assets/scripts/core/run/RunSimulation.ts';
import type {
    ActorDefinition,
    BattleEvent,
    BattleRuleTraceEvent,
    BattleTelemetry,
    RuntimeActor,
    Team,
} from '../assets/scripts/core/BattleTypes.ts';
import { resolveRunLoadout } from '../assets/scripts/core/run/RunModifiers.ts';
import {
    RUN_RULE_MAX_CHAIN_DEPTH,
    RUN_RULE_MAX_TRIGGERS_PER_STEP,
} from '../assets/scripts/core/run/RunTypes.ts';
import type {
    BattleRuleInstance,
    BattleRuleSet,
} from '../assets/scripts/core/run/RunTypes.ts';
import { V03_CONTENT } from '../assets/scripts/core/run/V03Content.ts';
import {
    V02_AREA_STUN_GOLDEN,
    V02_AUTO_SHIELD_GOLDEN,
    V02_NO_RULE_3V3_GOLDEN,
    V02_TEAM_SHIELD_GOLDEN,
    type V02BaseEventSignature,
} from './fixtures/V02BattleEventsGolden.ts';

function behavior(attackRange = 100) {
    return {
        movement: {
            kind: 'melee' as const,
            chaseRange: 400,
            preferredRange: Math.max(1, attackRange - 5),
            rangeTolerance: 5,
        },
        targeting: {
            retargetInterval: 0.1,
            switchMargin: 10,
            focusBonus: 100,
        },
        avoidance: {
            friendlyWeight: 0,
            hostileWeight: 0,
            maxSpeed: 1,
            padding: 0,
            holdAttackScale: 0,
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
        archetype: 'test',
        role: '测试',
        maxHp: 100,
        attack: 0,
        attackRange: 100,
        attackInterval: 0.1,
        moveSpeed: 0,
        attackKind: 'melee',
        radius: 10,
        start: { x: 0, y: 0 },
        color: team === 'ally' ? '#72d49a' : '#e87565',
        behavior: behavior(),
        ...overrides,
    };
}

function cloneRule(definitionId: string): BattleRuleInstance {
    const definition = V03_CONTENT.rules[definitionId];
    assert.ok(definition, definitionId);
    return {
        ...JSON.parse(JSON.stringify(definition)),
        id: `test-${definitionId}`,
        definitionId,
        sourceIds: [`source-${definitionId}`],
    };
}

function rule(
    definitionId: string,
    overrides: Partial<BattleRuleInstance> = {},
): BattleRuleInstance {
    return {
        ...cloneRule(definitionId),
        ...overrides,
    };
}

function ruleSet(...rules: BattleRuleInstance[]): BattleRuleSet {
    return {
        schemaVersion: 1,
        rules,
        budget: {
            maxChainDepth: RUN_RULE_MAX_CHAIN_DEPTH,
            maxTriggersPerStep: RUN_RULE_MAX_TRIGGERS_PER_STEP,
        },
    };
}

function createSimulation(
    definitions: ActorDefinition[],
    rules: BattleRuleSet,
    seed = 20261204,
): BattleSimulation {
    return new BattleSimulation(definitions, seed, ARENA_BOUNDS, rules);
}

function primeAttack(sim: BattleSimulation, actorId: string): void {
    sim.getActor(actorId)!.attackCooldownRemaining = 0;
}

function runBattle(sim: BattleSimulation, seconds = 60, step = 1 / 30): BattleEvent[] {
    const events: BattleEvent[] = [];
    let elapsed = 0;
    while (sim.getOutcome() === 'ongoing' && elapsed < seconds) {
        events.push(...sim.update(step));
        elapsed += step;
    }
    return events;
}

function eventSnapshot(events: BattleEvent[]): string {
    return JSON.stringify(events);
}

function baseEventSignature(event: BattleEvent): V02BaseEventSignature {
    return JSON.parse(JSON.stringify({
        type: event.type,
        sourceId: event.sourceId,
        targetId: event.targetId,
        targetIds: event.targetIds,
        amount: event.amount,
        attackKind: event.attackKind,
        label: event.label,
        outcome: event.outcome,
        position: event.position,
        color: event.color,
        radius: event.radius,
    })) as V02BaseEventSignature;
}

function simulationSnapshot(sim: BattleSimulation): string {
    return JSON.stringify({
        outcome: sim.getOutcome(),
        elapsed: sim.getElapsedTime(),
        actors: sim.actors.map((runtimeActor) => ({
            id: runtimeActor.id,
            hp: runtimeActor.hp,
            shield: runtimeActor.shield,
            shieldDuration: runtimeActor.shieldDuration,
            shieldCycleId: runtimeActor.shieldCycleId,
            stunRemaining: runtimeActor.stunRemaining,
            stunCycleId: runtimeActor.stunCycleId,
            burnRemaining: runtimeActor.burnRemaining,
            burnDps: runtimeActor.burnDps,
            burnSourceId: runtimeActor.burnSourceId,
            position: runtimeActor.position,
            targetId: runtimeActor.targetId,
            alive: runtimeActor.alive,
        })),
    });
}

function validRuleTrace(
    overrides: Partial<BattleRuleTraceEvent> = {},
): BattleRuleTraceEvent {
    return {
        event: 'damage-applied',
        ruleId: 'trace-rule',
        ruleDefinitionId: 'trace-definition',
        originId: 'trace-origin',
        ruleSourceIds: ['trace-origin'],
        sourceActorId: 'ally',
        targetActorId: 'enemy',
        chainDepth: 0,
        outcome: 'triggered',
        damage: 1,
        ...overrides,
    };
}

function validSkippedRuleTrace(
    overrides: Partial<BattleRuleTraceEvent> = {},
): BattleRuleTraceEvent {
    const trace = validRuleTrace({
        outcome: 'skipped',
        skippedReason: 'no-effective-target',
        ...overrides,
    });
    delete trace.damage;
    return trace;
}

function validTelemetryWithRules(
    ruleEvents: BattleRuleTraceEvent[],
): BattleTelemetry {
    const triggered = ruleEvents.filter((entry) => entry.outcome === 'triggered');
    const ruleTriggerCounts: Record<string, number> = {};
    const ruleDamageByRule: Record<string, number> = {};
    const ruleShieldByRule: Record<string, number> = {};
    for (const entry of triggered) {
        ruleTriggerCounts[entry.ruleId] = (ruleTriggerCounts[entry.ruleId] ?? 0) + 1;
        if (entry.damage !== undefined) {
            ruleDamageByRule[entry.ruleId]
                = (ruleDamageByRule[entry.ruleId] ?? 0) + entry.damage;
        }
        if (entry.shield !== undefined) {
            ruleShieldByRule[entry.ruleId]
                = (ruleShieldByRule[entry.ruleId] ?? 0) + entry.shield;
        }
    }
    const lastTriggered = triggered.length > 0
        ? triggered[triggered.length - 1]
        : undefined;
    return {
        outcome: 'victory',
        elapsedTime: 1,
        damageDealtByTeam: { ally: 10 },
        damageTakenByTeam: { enemy: 10 },
        healingByTeam: {},
        shieldGainedByTeam: {},
        statusAppliedCounts: {},
        ruleTriggerCounts,
        ruleDamageByRule,
        ruleShieldByRule,
        maxObservedChainDepth: triggered.reduce(
            (maximum, entry) => Math.max(maximum, entry.chainDepth),
            0,
        ),
        budgetExhaustedCount: ruleEvents.filter((entry) => (
            entry.outcome === 'skipped'
            && (
                entry.skippedReason === 'chain-depth-exceeded'
                || entry.skippedReason === 'step-budget-exceeded'
            )
        )).length,
        lastTriggeredRuleId: lastTriggered?.ruleId ?? null,
        lastChainDepth: lastTriggered?.chainDepth ?? 0,
        ruleEvents,
    };
}

test('T04 initial-shield 使用统一护盾获得倍率，共生实际为 9.2', () => {
    const loadout = resolveRunLoadout({
        baseAllies: ACTIVE_ALLIES,
        selectedBuildSeedId: 'origin-symbiosis',
        acquiredRewardIds: [],
        content: V03_CONTENT,
    });
    const sim = createSimulation(
        [
            ...loadout.allies,
            ...ENEMIES.map((enemy) => ({ ...enemy, start: { ...enemy.start } })),
        ],
        loadout.rules,
    );
    const initialEvents = sim.update(0);
    const flame = sim.getActor('ally-flame')!;
    const moss = sim.getActor('ally-moss')!;

    assert.ok(Math.abs(flame.shield - 9.2) < 1e-9);
    assert.ok(Math.abs(moss.shield - 11.2) < 1e-9);
    assert.ok(initialEvents.some((event) => event.type === 'shield'));
    assert.equal(
        sim.getTelemetry().ruleTriggerCounts[
            loadout.rules.rules.find(
                (candidate) => candidate.definitionId === 'initial-shield',
            )!.id
        ],
        1,
    );
});

test('基础 auto shield 保留显示 amount，但按目标倍率记录实际护盾量', () => {
    const sim = createSimulation([
        actor('caster-auto', 'ally', {
            autoSkill: {
                id: 'auto',
                name: 'auto',
                kind: 'lowest-shield',
                cooldown: 0.1,
                amount: 7,
                duration: 5,
            },
            passive: { shieldReceivedMultiplier: 2 },
        }),
        actor('enemy', 'enemy', { start: { x: 300, y: 0 } }),
    ], ruleSet());

    const events = sim.update(0.1);
    const shieldEvents = events.filter((event) => event.type === 'shield');
    assert.equal(sim.getActor('caster-auto')!.shield, 14);
    assert.equal(sim.getTelemetry().shieldGainedByTeam.ally, 14);
    assert.equal(shieldEvents.length, 1);
    assert.deepEqual(shieldEvents[0].targetIds, ['caster-auto']);
    assert.equal(shieldEvents[0].amount, 7);
    assert.equal(shieldEvents[0].label, 'auto');
});

test('基础 team shield 对多目标按各自倍率累计实际护盾量', () => {
    const sim = createSimulation([
        actor('caster', 'ally', {
            activeSkill: {
                id: 'team-shield',
                name: 'team',
                kind: 'team-shield',
                cooldown: 10,
                amount: 10,
                duration: 5,
            },
        }),
        actor('double', 'ally', {
            passive: { shieldReceivedMultiplier: 2 },
            start: { x: 20, y: 0 },
        }),
        actor('half', 'ally', {
            passive: { shieldReceivedMultiplier: 0.5 },
            start: { x: 40, y: 0 },
        }),
        actor('enemy', 'enemy', { start: { x: 300, y: 0 } }),
    ], ruleSet());

    const events = sim.castActive('caster').events;
    const shieldEvents = events.filter((event) => event.type === 'shield');
    const totalShield = ['caster', 'double', 'half'].reduce(
        (sum, actorId) => sum + sim.getActor(actorId)!.shield,
        0,
    );
    assert.equal(sim.getActor('caster')!.shield, 10);
    assert.equal(sim.getActor('double')!.shield, 20);
    assert.equal(sim.getActor('half')!.shield, 5);
    assert.equal(totalShield, 35);
    assert.equal(sim.getTelemetry().shieldGainedByTeam.ally, 35);
    assert.equal(shieldEvents.length, 1);
    assert.deepEqual(shieldEvents[0].targetIds, ['caster', 'double', 'half']);
    assert.equal(shieldEvents[0].amount, 10);
    assert.equal(shieldEvents[0].label, 'team');
});

test('正式共生苔灯兽自动盾实际 40.32 完整进入 Telemetry', () => {
    const loadout = resolveRunLoadout({
        baseAllies: ACTIVE_ALLIES,
        selectedBuildSeedId: 'origin-symbiosis',
        acquiredRewardIds: [],
        content: V03_CONTENT,
    });
    const sim = createSimulation(
        [
            ...loadout.allies,
            ...V03_CONTENT.encounters[0].enemies.map((enemy) => ({
                ...enemy,
                start: { ...enemy.start },
            })),
        ],
        loadout.rules,
    );
    sim.update(0);
    const moss = sim.getActor('ally-moss')!;
    const shieldBefore = moss.shield;
    const telemetryBefore = sim.getTelemetry().shieldGainedByTeam.ally;
    moss.autoCooldownRemaining = 0;

    const events = sim.update(0);
    const shieldDelta = moss.shield - shieldBefore;
    const telemetryDelta = sim.getTelemetry().shieldGainedByTeam.ally - telemetryBefore;
    const autoEvent = events.find((event) => (
        event.type === 'shield' && event.label === moss.autoSkill!.name
    ));
    assert.ok(Math.abs(shieldDelta - 40.32) < 1e-9);
    assert.ok(Math.abs(telemetryDelta - 40.32) < 1e-9);
    assert.ok(autoEvent);
    assert.deepEqual(autoEvent.targetIds, ['ally-moss']);
    assert.ok(Math.abs(autoEvent.amount! - 28.8) < 1e-9);
});

test('P2 duration=0 的规则护盾不产生护盾且不消耗触发', () => {
    const zeroShield = rule('initial-shield', {
        id: 'zero-duration-shield',
        actions: [{
            kind: 'add-shield',
            target: 'all-allies',
            amount: 5,
            duration: 0,
            maxTargets: 3,
        }],
        parameters: {
            amount: 5,
            duration: 0,
        },
    });
    const sim = createSimulation([
        actor('ally', 'ally'),
        actor('enemy', 'enemy', { start: { x: 40, y: 0 } }),
    ], ruleSet(zeroShield));
    sim.update(2);
    assert.equal(sim.getActor('ally')!.shield, 0);
    assert.equal(sim.getTelemetry().ruleTriggerCounts['zero-duration-shield'], undefined);
    assert.ok(sim.getTelemetry().ruleEvents.some((entry) => (
        entry.ruleId === 'zero-duration-shield'
        && entry.outcome === 'skipped'
        && entry.skippedReason === 'no-effective-target'
    )));
});

test('T04-401 余烬死亡扩散有限、选敌不伤友军、扩散不自递归且 self skip 不计预算', () => {
    const spread = rule('ember-death-spread', {
        id: 'test-spread',
        actions: [
            {
                kind: 'damage',
                target: 'nearest-enemy',
                amount: 3,
                damageType: 'fixed',
                maxTargets: 2,
            },
            {
                kind: 'add-burn',
                target: 'nearest-enemy',
                dps: 3,
                duration: 1,
                maxTargets: 2,
                selfTriggering: false,
            },
        ],
        parameters: {
            radius: 80,
            maxTargets: 2,
        },
    });
    const sim = createSimulation([
        actor('attacker', 'ally', { attack: 100, start: { x: 0, y: 0 } }),
        actor('victim', 'enemy', { maxHp: 5, start: { x: 40, y: 0 } }),
        actor('near-a', 'enemy', { maxHp: 3, start: { x: 70, y: 0 } }),
        actor('near-b', 'enemy', { maxHp: 20, start: { x: 78, y: 0 } }),
        actor('far', 'enemy', { maxHp: 20, start: { x: 160, y: 0 } }),
        actor('ally-bystander', 'ally', { maxHp: 20, start: { x: 75, y: 10 } }),
    ], ruleSet(spread));
    const victim = sim.getActor('victim')!;
    victim.burnRemaining = 2;
    victim.burnDps = 0;
    victim.burnSourceId = 'attacker';
    sim.getActor('near-a')!.burnRemaining = 1;
    primeAttack(sim, 'attacker');

    const events = sim.update(0.01);

    assert.equal(victim.alive, false);
    assert.equal(sim.getActor('ally-bystander')!.hp, 20);
    assert.equal(sim.getActor('ally-bystander')!.burnRemaining, 0);
    assert.equal(sim.getActor('near-a')?.alive, false);
    assert.ok((sim.getActor('near-b')?.burnRemaining ?? 0) > 0);
    assert.equal(sim.getActor('far')?.burnRemaining, 0);
    const telemetry = sim.getTelemetry();
    assert.equal(telemetry.ruleTriggerCounts['test-spread'], 1);
    assert.ok(
        telemetry.ruleEvents.some((entry) => (
            entry.outcome === 'skipped'
            && entry.skippedReason === 'self-trigger-blocked'
        )),
    );
    assert.equal(telemetry.budgetExhaustedCount, 0);
    assert.ok(events.some((event) => event.ruleId === 'test-spread'));
});

test('T04-401 死亡扩散几何中心为死亡敌人，击杀者范围外仍命中 80 边界', () => {
    const spread = rule('ember-death-spread', {
        id: 'death-center-spread',
        actions: [
            {
                kind: 'damage',
                target: 'nearest-enemy',
                amount: 3,
                damageType: 'fixed',
                maxTargets: 1,
            },
            {
                kind: 'add-burn',
                target: 'nearest-enemy',
                dps: 3,
                duration: 1,
                maxTargets: 1,
                selfTriggering: false,
            },
        ],
        parameters: { radius: 80 },
    });
    const sim = createSimulation([
        actor('attacker', 'ally', { attack: 10, start: { x: 0, y: 0 } }),
        actor('victim', 'enemy', { maxHp: 1, start: { x: 100, y: 0 } }),
        actor('boundary-target', 'enemy', {
            maxHp: 20,
            start: { x: 180, y: 0 },
        }),
    ], ruleSet(spread));
    sim.getActor('victim')!.burnRemaining = 1;
    primeAttack(sim, 'attacker');

    sim.update(0.01);

    assert.equal(sim.getActor('boundary-target')!.hp, 17);
    assert.ok((sim.getActor('boundary-target')!.burnRemaining ?? 0) > 0);
    assert.equal(sim.getTelemetry().ruleTriggerCounts['death-center-spread'], 1);
});

test('T04-402 ember-shell 使用实际灼烧伤害、倍率后新增量 cap4 且每秒每来源一次', () => {
    const shell = rule('ember-shell', {
        id: 'test-shell',
        sourceIds: ['cross-ember-shell'],
    });
    const sim = createSimulation([
        actor('burner', 'ally', { start: { x: 0, y: 0 } }),
        actor('target', 'enemy', { maxHp: 1000, start: { x: 50, y: 0 } }),
    ], ruleSet(shell));
    const target = sim.getActor('target')!;
    target.burnDps = 100;
    target.burnRemaining = 2;
    target.burnSourceId = 'burner';

    sim.update(0.25);

    assert.equal(sim.getActor('burner')!.shield, 4);
    assert.equal(sim.getTelemetry().ruleShieldByRule['test-shell'], 4);
    assert.equal(sim.getTelemetry().ruleTriggerCounts['test-shell'], 1);

    sim.update(0.25);
    assert.equal(sim.getActor('burner')!.shield, 4);
    assert.equal(sim.getTelemetry().ruleTriggerCounts['test-shell'], 1);

    sim.update(0.25);
    sim.update(0.25);
    sim.update(0.25);
    assert.ok(sim.getActor('burner')!.shield >= 8);
    assert.ok(
        sim.getTelemetry().ruleEvents
            .filter((entry) => entry.outcome === 'triggered')
            .every((entry) => entry.shield === undefined || entry.shield <= 4),
    );
});

test('T04-402 ember-shell 先应用护盾接受倍率，再执行最终 cap', () => {
    const shell = rule('ember-shell', {
        id: 'test-shell-multiplier',
        sourceIds: ['cross-ember-shell'],
    });
    const sim = createSimulation([
        actor('burner', 'ally', {
            passive: { shieldReceivedMultiplier: 2 },
            start: { x: 0, y: 0 },
        }),
        actor('target', 'enemy', { maxHp: 1000, start: { x: 50, y: 0 } }),
    ], ruleSet(shell));
    const target = sim.getActor('target')!;
    target.burnDps = 75;
    target.burnRemaining = 2;
    target.burnSourceId = 'burner';

    sim.update(0.1);

    assert.equal(sim.getActor('burner')!.shield, 3);
    assert.equal(sim.getTelemetry().ruleShieldByRule['test-shell-multiplier'], 3);
});

test('T04-403 thermal-shock 只对基础攻击/主动技能/灼烧生效且每次伤害最多一次', () => {
    const thermal = rule('thermal-shock', {
        id: 'test-thermal',
        sourceIds: ['cross-thermal-shock'],
    });
    const run = (burn: boolean, stun: boolean) => {
        const sim = createSimulation([
            actor('attacker', 'ally', { attack: 10, start: { x: 0, y: 0 } }),
            actor('target', 'enemy', { maxHp: 100, start: { x: 40, y: 0 } }),
        ], ruleSet(thermal));
        const target = sim.getActor('target')!;
        target.burnRemaining = burn ? 1 : 0;
        target.burnDps = 0;
        target.stunRemaining = stun ? 1 : 0;
        primeAttack(sim, 'attacker');
        const events = sim.update(0.01);
        return { sim, target, events };
    };

    const burnOnly = run(true, false);
    const stunOnly = run(false, true);
    const both = run(true, true);

    assert.equal(100 - burnOnly.target.hp, 10);
    assert.equal(100 - stunOnly.target.hp, 10);
    assert.ok(Math.abs((100 - both.target.hp) - 11.5) < 1e-9);
    assert.equal(both.sim.getTelemetry().ruleTriggerCounts['test-thermal'], 1);
    assert.ok(both.sim.getTelemetry().ruleDamageByRule['test-thermal'] > 0);
    assert.ok(both.events.some((event) => (
        event.type === 'damage' && event.ruleId === 'test-thermal'
    )));
});

test('T04-403 thermal-shock 覆盖主动技能与灼烧 tick，规则伤害不二次放大', () => {
    const thermal = rule('thermal-shock', {
        id: 'thermal-all-kinds',
        sourceIds: ['cross-thermal-shock'],
    });
    const active = createSimulation([
        actor('caster', 'ally', {
            activeSkill: {
                id: 'damage',
                name: '伤害',
                kind: 'area-damage',
                cooldown: 10,
                amount: 10,
                radius: 100,
            },
            start: { x: 0, y: 0 },
        }),
        actor('target', 'enemy', { maxHp: 100, start: { x: 50, y: 0 } }),
    ], ruleSet(thermal));
    const activeTarget = active.getActor('target')!;
    activeTarget.burnRemaining = 1;
    activeTarget.stunRemaining = 1;
    active.castActive('caster', { x: 50, y: 0 });
    assert.ok(Math.abs((100 - activeTarget.hp) - 11.5) < 1e-9);
    assert.equal(active.getTelemetry().ruleTriggerCounts['thermal-all-kinds'], 1);

    const burnTick = createSimulation([
        actor('burned', 'enemy', { maxHp: 100, start: { x: 0, y: 0 } }),
    ], ruleSet(thermal));
    const burned = burnTick.getActor('burned')!;
    burned.burnDps = 10;
    burned.burnRemaining = 1;
    burned.stunRemaining = 1;
    burnTick.update(0.1);
    assert.ok(Math.abs((100 - burned.hp) - 1.15) < 1e-9);
    assert.equal(burnTick.getTelemetry().ruleTriggerCounts['thermal-all-kinds'], 1);

    const spread = rule('ember-death-spread', {
        id: 'rule-damage',
        actions: [{
            kind: 'damage',
            target: 'nearest-enemy',
            amount: 3,
            damageType: 'fixed',
            maxTargets: 1,
        }],
        parameters: { radius: 100 },
    });
    const chain = createSimulation([
        actor('attacker', 'ally', { attack: 100, start: { x: 0, y: 0 } }),
        actor('victim', 'enemy', { maxHp: 1, start: { x: 40, y: 0 } }),
        actor('rule-target', 'enemy', { maxHp: 100, start: { x: 70, y: 0 } }),
    ], ruleSet(thermal, spread));
    chain.getActor('victim')!.burnRemaining = 1;
    const ruleTarget = chain.getActor('rule-target')!;
    ruleTarget.burnRemaining = 1;
    ruleTarget.stunRemaining = 1;
    primeAttack(chain, 'attacker');
    chain.update(0.01);
    assert.equal(100 - ruleTarget.hp, 3);
    assert.equal(chain.getTelemetry().ruleTriggerCounts['thermal-all-kinds'], undefined);
});

test('origin-crystal 来源的规则眩晕在运行时额外增加 0.25s', () => {
    const stunRule = rule('crystal-break', {
        id: 'origin-rule-stun',
        event: 'status-applied',
        sourceIds: ['origin-crystal'],
        actions: [{
            kind: 'add-stun',
            target: 'trigger-target',
            duration: 0.4,
            maxTargets: 1,
        }],
        parameters: {
            radius: 70,
            duration: 0.4,
        },
    });
    const sim = createSimulation([
        actor('stunner', 'ally', {
            passive: {
                stunOnHitChance: 1,
                stunDuration: 0.1,
            },
            start: { x: 0, y: 0 },
        }),
        actor('target', 'enemy', { maxHp: 1000, start: { x: 40, y: 0 } }),
    ], ruleSet(stunRule));
    primeAttack(sim, 'stunner');
    sim.update(0.01);

    assert.ok(Math.abs((sim.getActor('target')!.stunRemaining) - 0.65) < 1e-9);
});

test('致命伤害在 damage-applied 前成为终态，治疗规则不能复活且 death 只一次', () => {
    const resurrect = rule('shield-break-heal', {
        id: 'damage-applied-resurrect',
        event: 'damage-applied',
        actions: [{
            kind: 'heal',
            target: 'trigger-target',
            amount: 1,
            maxTargets: 1,
        }],
        parameters: {},
    });
    const sim = createSimulation([
        actor('killer', 'ally', { attack: 10, start: { x: 0, y: 0 } }),
        actor('victim', 'enemy', { maxHp: 10, start: { x: 40, y: 0 } }),
    ], ruleSet(resurrect));
    primeAttack(sim, 'killer');

    const events = sim.update(0.01);
    const victim = sim.getActor('victim')!;

    assert.equal(victim.alive, false);
    assert.equal(victim.hp, 0);
    assert.equal(events.filter((event) => event.type === 'death').length, 1);
    assert.equal(sim.getTelemetry().ruleTriggerCounts['damage-applied-resurrect'], undefined);
    assert.ok(sim.getTelemetry().ruleEvents.some((entry) => (
        entry.ruleId === 'damage-applied-resurrect'
        && entry.outcome === 'skipped'
        && entry.skippedReason === 'no-effective-target'
    )));
});

test('致命伤害同时破盾时 shield-broken 治疗不能复活', () => {
    const resurrect = rule('shield-break-heal', {
        id: 'shield-break-resurrect',
        event: 'shield-broken',
        actions: [{
            kind: 'heal',
            target: 'trigger-target',
            amount: 5,
            maxTargets: 1,
        }],
        parameters: {
            oncePerShieldCycle: true,
        },
    });
    const sim = createSimulation([
        actor('holder', 'ally', { maxHp: 5, start: { x: 0, y: 0 } }),
        actor('killer', 'enemy', { attack: 10, start: { x: 40, y: 0 } }),
    ], ruleSet(resurrect));
    sim.getActor('holder')!.shield = 1;
    sim.getActor('holder')!.shieldDuration = 10;
    sim.getActor('holder')!.shieldCycleId = 1;
    primeAttack(sim, 'killer');

    const events = sim.update(0.01);
    const holder = sim.getActor('holder')!;

    assert.equal(holder.alive, false);
    assert.equal(holder.hp, 0);
    assert.equal(events.filter((event) => event.type === 'death').length, 1);
    assert.equal(sim.getTelemetry().ruleTriggerCounts['shield-break-resurrect'], undefined);
});

test('T04-404 破壳回响每护盾周期一次，只治疗其他最低血量友军', () => {
    const healRule = rule('shield-break-heal', { id: 'test-heal' });
    const sim = createSimulation([
        actor('holder', 'ally', { maxHp: 100, start: { x: 0, y: 0 } }),
        actor('low', 'ally', { maxHp: 100, start: { x: 100, y: 0 } }),
        actor('enemy-a', 'enemy', { attack: 20, start: { x: 40, y: 0 } }),
        actor('enemy-b', 'enemy', { attack: 20, start: { x: 45, y: 0 } }),
    ], ruleSet(healRule));
    sim.getActor('holder')!.hp = 60;
    sim.getActor('holder')!.shield = 5;
    sim.getActor('holder')!.shieldDuration = 10;
    sim.getActor('holder')!.shieldCycleId = 1;
    sim.getActor('low')!.hp = 20;
    primeAttack(sim, 'enemy-a');
    primeAttack(sim, 'enemy-b');

    sim.update(0.01);

    assert.equal(sim.getActor('low')!.hp, 28);
    assert.equal(sim.getTelemetry().ruleTriggerCounts['test-heal'], 1);
    const healingEvents = sim
        .getTelemetry()
        .ruleEvents
        .filter((entry) => entry.outcome === 'triggered');
    assert.equal(healingEvents.length, 1);
    assert.equal(healingEvents[0].healing, 8);
});

test('T04-405 晶壳爆裂中心半径 70、0.4s 眩晕且每护盾周期不递归', () => {
    const shellRule = rule('crystal-break', {
        id: 'test-crystal-break',
        sourceIds: ['cross-crystal-break'],
    });
    const sim = createSimulation([
        actor('holder', 'ally', { start: { x: 0, y: 0 } }),
        actor('enemy-a', 'enemy', { attack: 5, start: { x: 70, y: 0 } }),
        actor('enemy-b', 'enemy', { attack: 5, start: { x: 70.01, y: 0 } }),
    ], ruleSet(shellRule));
    sim.getActor('holder')!.shield = 1;
    sim.getActor('holder')!.shieldDuration = 10;
    sim.getActor('holder')!.shieldCycleId = 1;
    primeAttack(sim, 'enemy-a');
    primeAttack(sim, 'enemy-b');

    sim.update(0.01);

    assert.equal(sim.getActor('enemy-a')!.stunRemaining, 0.4);
    assert.equal(sim.getActor('enemy-b')!.stunRemaining, 0);
    assert.equal(sim.getTelemetry().ruleTriggerCounts['test-crystal-break'], 1);
    assert.equal(sim.getTelemetry().budgetExhaustedCount, 0);
});

test('规则目标同距时按 code-unit actor ID 升序，不含 locale 行为', () => {
    const spread = rule('ember-death-spread', {
        id: 'same-distance-spread',
        actions: [{
            kind: 'damage',
            target: 'nearest-enemy',
            amount: 1,
            damageType: 'fixed',
            maxTargets: 3,
        }],
        parameters: { radius: 80 },
    });
    const sim = createSimulation([
        actor('attacker', 'ally', { attack: 100, start: { x: 0, y: 0 } }),
        actor('victim', 'enemy', { maxHp: 1, start: { x: 20, y: 0 } }),
        actor('Ä-target', 'enemy', { maxHp: 20, start: { x: -20, y: 0 } }),
        actor('a-target', 'enemy', { maxHp: 20, start: { x: 20, y: 40 } }),
        actor('Z-target', 'enemy', { maxHp: 20, start: { x: 20, y: -40 } }),
    ], ruleSet(spread));
    sim.getActor('victim')!.burnRemaining = 1;
    primeAttack(sim, 'attacker');

    const events = sim.update(0.01);

    assert.deepEqual(
        events
            .filter((event) => (
                event.type === 'damage'
                && event.ruleId === 'same-distance-spread'
            ))
            .map((event) => event.targetId),
        ['Z-target', 'a-target', 'Ä-target'],
    );
});

test('T04-406 霜裂每个眩晕周期最多 6 点，退出后新周期可再次触发', () => {
    const fracture = rule('stun-break-damage', { id: 'test-fracture' });
    const sim = createSimulation([
        actor('stunner', 'ally', {
            passive: {
                stunOnHitChance: 1,
                stunDuration: 0.2,
            },
            start: { x: 0, y: 0 },
        }),
        actor('target', 'enemy', { maxHp: 100, start: { x: 40, y: 0 } }),
    ], ruleSet(fracture));
    primeAttack(sim, 'stunner');

    sim.update(0.01);
    assert.equal(sim.getActor('target')!.hp, 94);
    assert.equal(sim.getTelemetry().ruleTriggerCounts['test-fracture'], 1);

    primeAttack(sim, 'stunner');
    sim.update(0.01);
    assert.equal(sim.getActor('target')!.hp, 94);
    assert.equal(sim.getTelemetry().ruleTriggerCounts['test-fracture'], 1);

    sim.getActor('stunner')!.attackCooldownRemaining = 999;
    for (let index = 0; index < 3; index += 1) {
        sim.update(0.1);
    }
    assert.equal(sim.getActor('target')!.stunRemaining, 0);
    primeAttack(sim, 'stunner');
    sim.update(0.01);
    assert.equal(sim.getActor('target')!.hp, 88);
    assert.equal(sim.getTelemetry().ruleTriggerCounts['test-fracture'], 2);
});

test('T04-407 单步全局预算 32，按规则数组顺序执行并记录跳过', () => {
    const rules = Array.from({ length: 40 }, (_, index) => (
        rule('ember-death-spread', {
            id: `budget-rule-${String(index).padStart(2, '0')}`,
            maxTriggersPerStep: 1,
            actions: [{
                kind: 'damage',
                target: 'nearest-enemy',
                amount: 1,
                damageType: 'fixed',
                maxTargets: 1,
            }],
            parameters: {
                radius: 100,
            },
        })
    ));
    const sim = createSimulation([
        actor('attacker', 'ally', { attack: 100, start: { x: 0, y: 0 } }),
        actor('victim', 'enemy', { maxHp: 1, start: { x: 40, y: 0 } }),
        actor('other', 'enemy', { maxHp: 1000, start: { x: 80, y: 0 } }),
    ], ruleSet(...rules));
    sim.getActor('victim')!.burnRemaining = 1;
    primeAttack(sim, 'attacker');

    sim.update(0.01);
    const telemetry = sim.getTelemetry();
    assert.equal(
        Object.values(telemetry.ruleTriggerCounts).reduce((sum, value) => sum + value, 0),
        32,
    );
    assert.equal(telemetry.budgetExhaustedCount, 8);
    assert.deepEqual(
        telemetry.ruleEvents
            .filter((entry) => entry.outcome === 'triggered')
            .map((entry) => entry.ruleId),
        rules.slice(0, 32).map((candidate) => candidate.id),
    );
});

test('T04-408 真实派生链覆盖 depth 0..4、depth5 拒绝且战斗正常结束', () => {
    const rules = ['chain-a', 'chain-b'].map((id) => (
        rule('initial-shield', {
            id,
            event: 'damage-applied',
            maxTriggersPerStep: 8,
            actions: [{
                kind: 'damage',
                target: 'trigger-target',
                amount: 1,
                damageType: 'fixed',
                maxTargets: 1,
            }],
            parameters: {},
        })
    ));
    const sim = createSimulation([
        actor('attacker', 'ally', { attack: 10, start: { x: 0, y: 0 } }),
        actor('target', 'enemy', { maxHp: 1000, start: { x: 40, y: 0 } }),
    ], ruleSet(...rules));
    primeAttack(sim, 'attacker');

    runBattle(sim);
    const telemetry = sim.getTelemetry();
    const triggeredDepths = telemetry.ruleEvents
        .filter((entry) => entry.outcome === 'triggered')
        .map((entry) => entry.chainDepth);

    assert.deepEqual(
        [...new Set(triggeredDepths)].sort((left, right) => left - right),
        [0, 1, 2, 3, 4],
    );
    assert.ok(telemetry.ruleEvents.some((entry) => (
        entry.outcome === 'skipped'
        && entry.chainDepth >= 5
        && entry.skippedReason === 'chain-depth-exceeded'
    )));
    const depthLimitAttempts = telemetry.ruleEvents.filter((entry) => (
        entry.chainDepth > RUN_RULE_MAX_CHAIN_DEPTH
    ));
    assert.ok(depthLimitAttempts.length > 0);
    assert.ok(depthLimitAttempts.every((entry) => (
        entry.chainDepth === RUN_RULE_MAX_CHAIN_DEPTH + 1
        && entry.outcome === 'skipped'
        && entry.skippedReason === 'chain-depth-exceeded'
    )));
    assert.ok(telemetry.budgetExhaustedCount > 0);
    assert.equal(sim.getOutcome(), 'victory');

    const run = new RunSimulation({
        runSeed: 0x71715b9,
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
    });
    assert.equal(run.chooseBuildSeed('origin-ember').ok, true);
    assert.equal(run.startBattle().ok, true);
    const resolved = run.resolveBattle({
        outcome: 'victory',
        telemetry,
    });
    assert.equal(resolved.ok, true, resolved.error?.message);
    const savedTelemetry = run.getState().battleHistory[0].telemetry;
    const savedTrace = savedTelemetry.ruleEvents.find((entry) => (
        entry.chainDepth === 5
        && entry.outcome === 'skipped'
        && entry.skippedReason === 'chain-depth-exceeded'
    ));
    assert.ok(savedTrace);
    assert.equal(savedTrace.outcome, 'skipped');
    assert.equal(
        savedTelemetry.budgetExhaustedCount,
        savedTelemetry.ruleEvents.filter((entry) => (
            entry.outcome === 'skipped'
            && (
                entry.skippedReason === 'chain-depth-exceeded'
                || entry.skippedReason === 'step-budget-exceeded'
            )
        )).length,
    );
});

test('T04-409 Telemetry 与原始伤害/规则事件贡献一致且可复核', () => {
    const spread = rule('ember-death-spread', {
        id: 'stats-spread',
        actions: [{
            kind: 'damage',
            target: 'nearest-enemy',
            amount: 3,
            damageType: 'fixed',
            maxTargets: 2,
        }],
        parameters: { radius: 80 },
    });
    const sim = createSimulation([
        actor('attacker', 'ally', { attack: 100, start: { x: 0, y: 0 } }),
        actor('victim', 'enemy', { maxHp: 1, start: { x: 40, y: 0 } }),
        actor('near-a', 'enemy', { maxHp: 50, start: { x: 70, y: 0 } }),
        actor('near-b', 'enemy', { maxHp: 50, start: { x: 80, y: 0 } }),
    ], ruleSet(spread));
    sim.getActor('victim')!.burnRemaining = 1;
    primeAttack(sim, 'attacker');
    const events = sim.update(0.01);
    const telemetry = sim.getTelemetry();
    const triggered = telemetry.ruleEvents.filter((entry) => entry.outcome === 'triggered');
    const traceDamage = triggered.reduce((sum, entry) => sum + (entry.damage ?? 0), 0);
    const damageEvents = events.filter((event) => event.type === 'damage');
    const allyDamage = damageEvents
        .filter((event) => event.sourceId === 'attacker')
        .reduce((sum, event) => sum + (event.actualAmount ?? event.amount ?? 0), 0);

    assert.equal(telemetry.ruleTriggerCounts['stats-spread'], 1);
    assert.equal(telemetry.ruleDamageByRule['stats-spread'], traceDamage);
    assert.equal(telemetry.damageDealtByTeam.ally, allyDamage);
    assert.equal(telemetry.damageTakenByTeam.enemy, allyDamage);
});

test('T04-410 灼烧来源按 DPS 决定、等 DPS 新来源胜出、duration 取最大', () => {
    const sim = createSimulation([
        actor('burn-a', 'ally', {
            passive: { burnOnHit: true, burnDps: 5, burnDuration: 5 },
            start: { x: 0, y: 0 },
        }),
        actor('burn-b', 'ally', {
            passive: { burnOnHit: true, burnDps: 3, burnDuration: 8 },
            start: { x: 10, y: 0 },
        }),
        actor('burn-c', 'ally', {
            passive: { burnOnHit: true, burnDps: 5, burnDuration: 2 },
            start: { x: 20, y: 0 },
        }),
        actor('target', 'enemy', { maxHp: 1000, start: { x: 50, y: 0 } }),
    ], ruleSet());
    primeAttack(sim, 'burn-a');
    primeAttack(sim, 'burn-b');
    primeAttack(sim, 'burn-c');

    sim.update(0);
    const target = sim.getActor('target')!;
    assert.equal(target.burnDps, 5);
    assert.equal(target.burnRemaining, 8);
    assert.equal(target.burnSourceId, 'burn-c');

    sim.getActor('burn-c')!.passive!.burnDuration = 3;
    primeAttack(sim, 'burn-c');
    sim.update(0);
    assert.equal(target.burnRemaining, 8);
  });

test('T04-411 眩晕取较长剩余时间，过期后开启新周期', () => {
    const sim = createSimulation([
        actor('stunner', 'ally', {
            passive: { stunOnHitChance: 1, stunDuration: 2 },
            start: { x: 0, y: 0 },
        }),
        actor('target', 'enemy', { maxHp: 1000, start: { x: 40, y: 0 } }),
    ], ruleSet());
    primeAttack(sim, 'stunner');
    sim.update(0.01);
    const target = sim.getActor('target')!;
    assert.ok(target.stunRemaining >= 1.99);
    assert.equal(target.stunCycleId, 1);

    sim.getActor('stunner')!.passive!.stunDuration = 1;
    primeAttack(sim, 'stunner');
    sim.update(0.01);
    assert.ok(target.stunRemaining >= 1.99);
    assert.equal(target.stunCycleId, 1);

    sim.getActor('stunner')!.attackCooldownRemaining = 999;
    for (let index = 0; index < 9; index += 1) {
        sim.update(0.25);
    }
    assert.equal(target.stunRemaining, 0);
    sim.getActor('stunner')!.passive!.stunDuration = 0.5;
    primeAttack(sim, 'stunner');
    sim.update(0.01);
    assert.equal(target.stunRemaining, 0.5);
    assert.equal(target.stunCycleId, 2);
});

test('T04-412 护盾量相加、时长取最大，伤害破盾开启下一周期；自然到期不触发破盾规则', () => {
    const healRule = rule('shield-break-heal', { id: 'cycle-heal' });
    const sim = createSimulation([
        actor('caster', 'ally', {
            activeSkill: {
                id: 'shield',
                name: '护盾',
                kind: 'team-shield',
                cooldown: 1,
                amount: 5,
                duration: 2,
            },
            start: { x: 0, y: 0 },
        }),
        actor('other', 'ally', { maxHp: 100, start: { x: 100, y: 0 } }),
        actor('enemy', 'enemy', { attack: 20, start: { x: 50, y: 0 } }),
    ], ruleSet(healRule));
    sim.getActor('other')!.hp = 50;
    sim.castActive('caster');
    sim.getActor('caster')!.activeCooldownRemaining = 0;
    sim.castActive('caster');
    assert.equal(sim.getActor('caster')!.shield, 10);
    assert.equal(sim.getActor('caster')!.shieldDuration, 2);
    assert.equal(sim.getActor('caster')!.shieldCycleId, 1);

    primeAttack(sim, 'enemy');
    sim.update(0.01);
    assert.equal(sim.getActor('caster')!.shield, 0);
    assert.equal(sim.getTelemetry().ruleTriggerCounts['cycle-heal'], 1);

    sim.getActor('caster')!.activeCooldownRemaining = 0;
    sim.castActive('caster');
    assert.equal(sim.getActor('caster')!.shield, 5);
    assert.equal(sim.getActor('caster')!.shieldCycleId, 2);

    sim.getActor('caster')!.activeCooldownRemaining = 999;
    sim.getActor('enemy')!.attackCooldownRemaining = 999;
    for (let index = 0; index < 9; index += 1) {
        sim.update(0.25);
    }
    assert.equal(sim.getActor('caster')!.shield, 0);
    assert.equal(sim.getTelemetry().ruleTriggerCounts['cycle-heal'], 1);
});

test('T04-413 空 RuleSet 对齐 71715b9 独立 V0.2 golden 基础事件', () => {
    const emptyRules: BattleRuleSet = {
        schemaVersion: 1,
        rules: [],
        budget: {
            maxChainDepth: RUN_RULE_MAX_CHAIN_DEPTH,
            maxTriggersPerStep: RUN_RULE_MAX_TRIGGERS_PER_STEP,
        },
    };

    const teamShield = createSimulation([
        actor('caster', 'ally', {
            color: '#ffffff',
            activeSkill: {
                id: 'shield',
                name: 'shield',
                kind: 'team-shield',
                cooldown: 10,
                amount: 10,
                duration: 5,
            },
        }),
        actor('ally-b', 'ally', { start: { x: 20, y: 0 } }),
        actor('enemy', 'enemy', { start: { x: 300, y: 0 } }),
    ], emptyRules);
    assert.deepEqual(
        teamShield.castActive('caster').events.map(baseEventSignature),
        V02_TEAM_SHIELD_GOLDEN,
    );

    const autoShield = createSimulation([
        actor('caster-auto', 'ally', {
            color: '#ffffff',
            autoSkill: {
                id: 'auto',
                name: 'auto',
                kind: 'lowest-shield',
                cooldown: 0.1,
                amount: 7,
                duration: 5,
            },
        }),
        actor('ally-b', 'ally', { start: { x: 20, y: 0 } }),
        actor('enemy', 'enemy', { start: { x: 300, y: 0 } }),
    ], emptyRules);
    assert.deepEqual(
        autoShield.update(0.1).map(baseEventSignature),
        V02_AUTO_SHIELD_GOLDEN,
    );

    const areaStun = createSimulation([
        actor('caster-stun', 'ally', {
            color: '#ffffff',
            activeSkill: {
                id: 'area-stun',
                name: '定身',
                kind: 'area-stun',
                cooldown: 10,
                radius: 80,
                duration: 2,
            },
        }),
        actor('enemy-stun', 'enemy', { start: { x: 40, y: 0 } }),
    ], emptyRules);
    assert.deepEqual(
        areaStun.castActive('caster-stun', { x: 40, y: 0 }).events.map(baseEventSignature),
        V02_AREA_STUN_GOLDEN,
    );

    const battle = createSimulation(
        ALL_BATTLE_DEFINITIONS.map((definition) => ({
            ...definition,
            start: { ...definition.start },
        })),
        emptyRules,
        20261203,
    );
    const battleEvents = runBattle(battle);
    const battleSignatures = battleEvents.map(baseEventSignature);
    const battleHash = createHash('sha256')
        .update(JSON.stringify(battleSignatures))
        .digest('hex');

    assert.equal(battleEvents.length, V02_NO_RULE_3V3_GOLDEN.eventCount);
    assert.equal(battle.getOutcome(), V02_NO_RULE_3V3_GOLDEN.outcome);
    assert.equal(battleHash, V02_NO_RULE_3V3_GOLDEN.signatureSha256);
    const telemetry = battle.getTelemetry();
    assert.deepEqual(telemetry.ruleTriggerCounts, {});
    assert.equal(telemetry.budgetExhaustedCount, 0);
    assert.equal(telemetry.lastTriggeredRuleId, null);
    assert.deepEqual(telemetry.ruleEvents, []);
});

test('T04 no-effective-target 不消耗触发预算，只记录 skipped trace', () => {
    const spread = rule('ember-death-spread', {
        id: 'empty-spread',
        actions: [{
            kind: 'damage',
            target: 'nearest-enemy',
            amount: 3,
            damageType: 'fixed',
            maxTargets: 2,
        }],
        parameters: { radius: 80 },
    });
    const sim = createSimulation([
        actor('attacker', 'ally', { attack: 100, start: { x: 0, y: 0 } }),
        actor('victim', 'enemy', { maxHp: 1, start: { x: 40, y: 0 } }),
    ], ruleSet(spread));
    sim.getActor('victim')!.burnRemaining = 1;
    primeAttack(sim, 'attacker');
    sim.update(0.01);
    const telemetry = sim.getTelemetry();
    assert.equal(telemetry.ruleTriggerCounts['empty-spread'], undefined);
    assert.equal(telemetry.budgetExhaustedCount, 0);
    assert.ok(
        telemetry.ruleEvents.some((entry) => (
            entry.ruleId === 'empty-spread'
            && entry.outcome === 'skipped'
            && entry.skippedReason === 'no-effective-target'
        )),
    );
});

test('100 seeds x 3 routes 无卡局、非有限值、越界或链深溢出', () => {
    const origins = ['origin-ember', 'origin-symbiosis', 'origin-crystal'];
    for (let seed = 1; seed <= 100; seed += 1) {
        for (const originId of origins) {
            const loadout = resolveRunLoadout({
                baseAllies: ACTIVE_ALLIES,
                selectedBuildSeedId: originId,
                acquiredRewardIds: [],
                content: V03_CONTENT,
            });
            const sim = new BattleSimulation(
                [
                    ...loadout.allies,
                    ...V03_CONTENT.encounters[0].enemies.map((enemy) => ({
                        ...enemy,
                        start: { ...enemy.start },
                    })),
                ],
                seed,
                ARENA_BOUNDS,
                loadout.rules,
            );
            let steps = 0;
            while (sim.getOutcome() === 'ongoing' && steps < 1800) {
                sim.update(1 / 30);
                steps += 1;
                for (const runtimeActor of sim.actors) {
                    assert.ok(Number.isFinite(runtimeActor.hp));
                    assert.ok(Number.isFinite(runtimeActor.shield));
                    assert.ok(Number.isFinite(runtimeActor.stunRemaining));
                    assert.ok(Number.isFinite(runtimeActor.burnRemaining));
                    assert.ok(runtimeActor.position.x >= ARENA_BOUNDS.minX - 1e-9);
                    assert.ok(runtimeActor.position.x <= ARENA_BOUNDS.maxX + 1e-9);
                    assert.ok(runtimeActor.position.y >= ARENA_BOUNDS.minY - 1e-9);
                    assert.ok(runtimeActor.position.y <= ARENA_BOUNDS.maxY + 1e-9);
                }
            }
            assert.notEqual(sim.getOutcome(), 'ongoing', `seed=${seed}, origin=${originId}`);
            const telemetry = sim.getTelemetry();
            assert.ok(telemetry.maxObservedChainDepth <= RUN_RULE_MAX_CHAIN_DEPTH);
            assert.ok(Number.isFinite(telemetry.elapsedTime));
        }
    }
});

test('4 seeds x 3 routes 真实战斗事件与 Telemetry 可逐字段复现', () => {
    const seeds = [42, 20261204, 3735928559, 987654321];
    const origins = ['origin-ember', 'origin-symbiosis', 'origin-crystal'];
    for (const seed of seeds) {
        for (const originId of origins) {
            const runOnce = () => {
                const loadout = resolveRunLoadout({
                    baseAllies: ACTIVE_ALLIES,
                    selectedBuildSeedId: originId,
                    acquiredRewardIds: [],
                    content: V03_CONTENT,
                });
                const sim = new BattleSimulation(
                    [
                        ...loadout.allies,
                        ...V03_CONTENT.encounters[0].enemies.map((enemy) => ({
                            ...enemy,
                            start: { ...enemy.start },
                        })),
                    ],
                    seed,
                    ARENA_BOUNDS,
                    loadout.rules,
                );
                const events = runBattle(sim);
                return {
                    events,
                    telemetry: sim.getTelemetry(),
                    snapshot: simulationSnapshot(sim),
                };
            };
            const first = runOnce();
            const second = runOnce();
            assert.deepEqual(second.events, first.events, `seed=${seed}, origin=${originId}`);
            assert.deepEqual(second.telemetry, first.telemetry);
            assert.equal(second.snapshot, first.snapshot);
        }
    }
});

test('30 Runs x 3 battles 真实 BattleSimulation Telemetry 回交 RunSimulation', () => {
    const origins = ['origin-ember', 'origin-symbiosis', 'origin-crystal'];
    let battleCount = 0;
    for (let runIndex = 0; runIndex < 30; runIndex += 1) {
        const originId = origins[runIndex % origins.length];
        const run = new RunSimulation({
            runSeed: 0x90000000 + runIndex,
            baseAllies: ACTIVE_ALLIES,
            baseEnemies: ENEMIES,
        });
        assert.equal(run.chooseBuildSeed(originId).ok, true);
        while (
            run.getState().phase !== 'run-victory'
            && run.getState().phase !== 'run-defeat'
            && run.getState().phase !== 'run-error'
        ) {
            const battleStart = run.startBattle();
            assert.equal(battleStart.ok, true, battleStart.error?.message);
            const setup = battleStart.value!;
            const battle = new BattleSimulation(
                [...setup.actorDefinitions, ...setup.enemyDefinitions],
                setup.battleSeed,
                ARENA_BOUNDS,
                setup.rules,
            );
            runBattle(battle);
            const outcome = battle.getOutcome();
            assert.notEqual(outcome, 'ongoing');
            const resolved = run.resolveBattle({
                outcome: outcome as Exclude<typeof outcome, 'ongoing'>,
                telemetry: battle.getTelemetry(),
            });
            battleCount += 1;
            assert.equal(resolved.ok, true, resolved.error?.message);
            if (run.getState().phase === 'reward-choice') {
                const rewardId = run.getState().pendingRewardChoices[0]?.rewardId;
                assert.ok(rewardId);
                assert.equal(run.chooseReward(rewardId).ok, true);
            }
        }
        assert.equal(run.getState().status, 'victory');
    }
    assert.equal(battleCount, 90);
});

test('三种正式路线在相同战斗 seed 下产生不同真实 Telemetry', () => {
    const origins = ['origin-ember', 'origin-symbiosis', 'origin-crystal'];
    const signatures: string[] = [];
    for (const originId of origins) {
        const loadout = resolveRunLoadout({
            baseAllies: ACTIVE_ALLIES,
            selectedBuildSeedId: originId,
            acquiredRewardIds: [],
            content: V03_CONTENT,
        });
        const sim = new BattleSimulation(
            [
                ...loadout.allies,
                ...V03_CONTENT.encounters[0].enemies.map((enemy) => ({
                    ...enemy,
                    start: { ...enemy.start },
                })),
            ],
            20261204,
            ARENA_BOUNDS,
            loadout.rules,
        );
        runBattle(sim);
        const telemetry = sim.getTelemetry();
        signatures.push(JSON.stringify({
            damage: telemetry.damageDealtByTeam,
            shield: telemetry.shieldGainedByTeam,
            statuses: telemetry.statusAppliedCounts,
            rules: telemetry.ruleTriggerCounts,
        }));
    }
    assert.equal(new Set(signatures).size, 3);
});

test('BattleRuleSet 入口拒绝重复 ID、空来源和非法预算', () => {
    const valid = rule('ember-death-spread', { id: 'validation-rule' });
    const cases: Array<{
        label: string;
        rules: BattleRuleSet;
        field: string;
    }> = [
        {
            label: '重复 rule id',
            rules: ruleSet(valid, { ...valid }),
            field: 'rules[1].id',
        },
        {
            label: '空 sourceIds',
            rules: ruleSet({ ...valid, sourceIds: [] }),
            field: 'rules[0].sourceIds',
        },
        {
            label: '预算 maxChainDepth 越界',
            rules: {
                ...ruleSet(valid),
                budget: {
                    maxChainDepth: 5,
                    maxTriggersPerStep: 32,
                },
            },
            field: 'budget.maxChainDepth',
        },
        {
            label: '预算 maxTriggersPerStep 越界',
            rules: {
                ...ruleSet(valid),
                budget: {
                    maxChainDepth: 4,
                    maxTriggersPerStep: 33,
                },
            },
            field: 'budget.maxTriggersPerStep',
        },
    ];

    for (const entry of cases) {
        assert.throws(
            () => createSimulation([
                actor('ally', 'ally'),
                actor('enemy', 'enemy', { start: { x: 40, y: 0 } }),
            ], entry.rules),
            (error: unknown) => {
                const structured = error as {
                    name?: string;
                    issue?: { field?: string; message?: string };
                    message?: string;
                };
                return structured.name === 'BattleRuleValidationError'
                    && structured.issue?.field === entry.field
                    && Boolean(structured.issue?.message);
            },
            entry.label,
        );
    }
});

test('BattleRuleSet 入口拒绝未知类型、非法 action 与目标边界', () => {
    const valid = rule('ember-death-spread', {
        id: 'validation-action-rule',
        actions: [{
            kind: 'damage',
            target: 'nearest-enemy',
            amount: 3,
            damageType: 'fixed',
            maxTargets: 2,
        }],
    });
    const withRule = (value: unknown): BattleRuleSet => ({
        ...ruleSet(valid),
        rules: [value] as BattleRuleInstance[],
    });
    const actionCases: Array<{
        label: string;
        value: BattleRuleInstance;
        field: string;
    }> = [
        {
            label: '未知 kind',
            value: { ...valid, kind: 'unknown-kind' } as unknown as BattleRuleInstance,
            field: 'rules[0].kind',
        },
        {
            label: '未知 event',
            value: { ...valid, event: 'unknown-event' } as unknown as BattleRuleInstance,
            field: 'rules[0].event',
        },
        {
            label: '未知 action kind',
            value: {
                ...valid,
                actions: [{
                    kind: 'unknown-action',
                    target: 'trigger-target',
                }],
            } as unknown as BattleRuleInstance,
            field: 'rules[0].actions[0].kind',
        },
        {
            label: '未知 action target',
            value: {
                ...valid,
                actions: [{
                    kind: 'damage',
                    target: 'unknown-target',
                    amount: 1,
                    damageType: 'fixed',
                }],
            } as unknown as BattleRuleInstance,
            field: 'rules[0].actions[0].target',
        },
        {
            label: '负 damage',
            value: {
                ...valid,
                actions: [{
                    kind: 'damage',
                    target: 'trigger-target',
                    amount: -1,
                    damageType: 'fixed',
                }],
            } as unknown as BattleRuleInstance,
            field: 'rules[0].actions[0].amount',
        },
        {
            label: 'NaN heal',
            value: {
                ...valid,
                kind: 'shield-break-heal',
                actions: [{
                    kind: 'heal',
                    target: 'lowest-hp-ally',
                    amount: Number.NaN,
                }],
            } as unknown as BattleRuleInstance,
            field: 'rules[0].actions[0].amount',
        },
        {
            label: '无限 shield',
            value: {
                ...valid,
                kind: 'initial-shield',
                actions: [{
                    kind: 'add-shield',
                    target: 'all-allies',
                    amount: Number.POSITIVE_INFINITY,
                    duration: 8,
                }],
            } as unknown as BattleRuleInstance,
            field: 'rules[0].actions[0].amount',
        },
        {
            label: '负 duration',
            value: {
                ...valid,
                actions: [{
                    kind: 'add-burn',
                    target: 'trigger-target',
                    dps: 1,
                    duration: -1,
                    selfTriggering: false,
                }],
            } as unknown as BattleRuleInstance,
            field: 'rules[0].actions[0].duration',
        },
        {
            label: '非法 maxTargets',
            value: {
                ...valid,
                actions: [{
                    kind: 'damage',
                    target: 'nearest-enemy',
                    amount: 1,
                    damageType: 'fixed',
                    maxTargets: 1.5,
                }],
            } as unknown as BattleRuleInstance,
            field: 'rules[0].actions[0].maxTargets',
        },
        {
            label: '负 radius',
            value: {
                ...valid,
                parameters: {
                    ...valid.parameters,
                    radius: -1,
                },
            } as unknown as BattleRuleInstance,
            field: 'rules[0].parameters.radius',
        },
        {
            label: '无限 radius',
            value: {
                ...valid,
                parameters: {
                    ...valid.parameters,
                    radius: Number.POSITIVE_INFINITY,
                },
            } as unknown as BattleRuleInstance,
            field: 'rules[0].parameters.radius',
        },
        {
            label: '每规则链深越界',
            value: { ...valid, maxChainDepth: 5 },
            field: 'rules[0].maxChainDepth',
        },
        {
            label: '每规则每步预算为 0',
            value: { ...valid, maxTriggersPerStep: 0 },
            field: 'rules[0].maxTriggersPerStep',
        },
        {
            label: '每规则每步预算越界',
            value: { ...valid, maxTriggersPerStep: 33 },
            field: 'rules[0].maxTriggersPerStep',
        },
    ];

    for (const entry of actionCases) {
        assert.throws(
            () => createSimulation([
                actor('ally', 'ally'),
                actor('enemy', 'enemy', { start: { x: 40, y: 0 } }),
            ], withRule(entry.value)),
            (error: unknown) => {
                const structured = error as {
                    name?: string;
                    issue?: { field?: string; message?: string };
                };
                return structured.name === 'BattleRuleValidationError'
                    && structured.issue?.field === entry.field
                    && Boolean(structured.issue?.message);
            },
            entry.label,
        );
    }
});

test('正式 V03 RuleSet 与空 RuleSet 通过入口校验', () => {
    for (const originId of ['origin-ember', 'origin-symbiosis', 'origin-crystal']) {
        const loadout = resolveRunLoadout({
            baseAllies: ACTIVE_ALLIES,
            selectedBuildSeedId: originId,
            acquiredRewardIds: [],
            content: V03_CONTENT,
        });
        assert.doesNotThrow(() => createSimulation(
            [...loadout.allies],
            loadout.rules,
        ));
    }
    assert.doesNotThrow(() => createSimulation(
        [actor('ally', 'ally'), actor('enemy', 'enemy')],
        ruleSet(),
    ));
});

test('RunSimulation 完整校验 ruleEvents，非法 trace 原子拒绝', () => {
    const invalidCases: Array<{
        label: string;
        telemetry: BattleTelemetry;
    }> = [
        {
            label: 'ruleEvents 非数组',
            telemetry: {
                ...validTelemetryWithRules([]),
                ruleEvents: {} as unknown as BattleRuleTraceEvent[],
            },
        },
        {
            label: 'NaN damage',
            telemetry: validTelemetryWithRules([
                validRuleTrace({ damage: Number.NaN }),
            ]),
        },
        {
            label: 'Infinity healing',
            telemetry: validTelemetryWithRules([
                validRuleTrace({ healing: Number.POSITIVE_INFINITY }),
            ]),
        },
        {
            label: '负 shield contribution',
            telemetry: validTelemetryWithRules([
                validRuleTrace({ shield: -1 }),
            ]),
        },
        {
            label: 'depth 5',
            telemetry: {
                ...validTelemetryWithRules([
                    validRuleTrace({ chainDepth: 5 }),
                ]),
                maxObservedChainDepth: 5,
                lastChainDepth: 5,
            },
        },
        {
            label: '未知 event',
            telemetry: validTelemetryWithRules([
                validRuleTrace({ event: 'unknown-event' }),
            ]),
        },
        {
            label: '未知 outcome',
            telemetry: validTelemetryWithRules([
                validRuleTrace({
                    outcome: 'unknown-outcome',
                } as unknown as BattleRuleTraceEvent['outcome']),
            ]),
        },
        {
            label: '非法 sourceIds',
            telemetry: validTelemetryWithRules([
                validRuleTrace({ ruleSourceIds: [] }),
            ]),
        },
        {
            label: '非法 skipped reason',
            telemetry: validTelemetryWithRules([
                validRuleTrace({
                    outcome: 'skipped',
                    skippedReason: 'made-up-reason',
                }),
            ]),
        },
        {
            label: 'triggered 带 skip reason',
            telemetry: validTelemetryWithRules([
                validRuleTrace({ skippedReason: 'step-budget-exceeded' }),
            ]),
        },
        {
            label: 'maxObservedChainDepth 低于 trace 实际深度',
            telemetry: {
                ...validTelemetryWithRules([
                    validRuleTrace({ chainDepth: 4 }),
                ]),
                maxObservedChainDepth: 0,
                lastChainDepth: 0,
            },
        },
        {
            label: 'ruleDamageByRule 与 trace damage 不一致',
            telemetry: {
                ...validTelemetryWithRules([
                    validRuleTrace({ damage: 1 }),
                ]),
                ruleDamageByRule: { 'trace-rule': 999 },
            },
        },
        {
            label: 'ruleShieldByRule 与 trace shield 不一致',
            telemetry: {
                ...validTelemetryWithRules([
                    validRuleTrace({ shield: 1 }),
                ]),
                ruleShieldByRule: { 'trace-rule': 999 },
            },
        },
        {
            label: 'ruleDamageByRule 包含额外键',
            telemetry: {
                ...validTelemetryWithRules([
                    validRuleTrace({ damage: 1 }),
                ]),
                ruleDamageByRule: { 'trace-rule': 1, ghost: 0 },
            },
        },
        {
            label: 'ruleShieldByRule 包含额外键',
            telemetry: {
                ...validTelemetryWithRules([
                    validRuleTrace(),
                ]),
                ruleShieldByRule: { ghost: 0 },
            },
        },
        {
            label: 'lastChainDepth 未对应最后一个 triggered trace',
            telemetry: {
                ...validTelemetryWithRules([
                    validRuleTrace({ chainDepth: 4 }),
                ]),
                lastChainDepth: 0,
            },
        },
        {
            label: 'skipped 之后的 last trigger 仍须对应最后 triggered trace',
            telemetry: {
                ...validTelemetryWithRules([
                    validRuleTrace({
                        ruleId: 'rule-a',
                        chainDepth: 0,
                        damage: 1,
                    }),
                    validRuleTrace({
                        ruleId: 'rule-b',
                        chainDepth: 1,
                        damage: 2,
                    }),
                    validSkippedRuleTrace({
                        ruleId: 'rule-c',
                        chainDepth: 2,
                    }),
                ]),
                lastTriggeredRuleId: 'rule-a',
                lastChainDepth: 0,
            },
        },
    ];

    for (const entry of invalidCases) {
        const sim = new RunSimulation({
            runSeed: 0x71715b9,
            baseAllies: ACTIVE_ALLIES,
            baseEnemies: ENEMIES,
        });
        assert.equal(sim.chooseBuildSeed('origin-ember').ok, true);
        assert.equal(sim.startBattle().ok, true);
        const before = sim.getState();
        const result = sim.resolveBattle({
            outcome: 'victory',
            telemetry: entry.telemetry,
        });
        assert.equal(result.ok, false, entry.label);
        assert.equal(result.error?.code, 'invalid-telemetry', entry.label);
        assert.deepEqual(sim.getState(), before, entry.label);
    }
});

test('非法交叉摘要校验不会改写输入 Telemetry', () => {
    const telemetry = {
        ...validTelemetryWithRules([
            validRuleTrace({ chainDepth: 4 }),
        ]),
        maxObservedChainDepth: 0,
        lastChainDepth: 0,
    };
    const telemetryBefore = JSON.parse(JSON.stringify(telemetry)) as BattleTelemetry;
    const sim = new RunSimulation({
        runSeed: 0x71715b9,
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
    });
    assert.equal(sim.chooseBuildSeed('origin-ember').ok, true);
    assert.equal(sim.startBattle().ok, true);

    const result = sim.resolveBattle({
        outcome: 'victory',
        telemetry,
    });
    assert.equal(result.ok, false);
    assert.equal(result.error?.code, 'invalid-telemetry');
    assert.deepEqual(telemetry, telemetryBefore);
});

const budgetValidationCases: Array<{
    label: string;
    telemetry: BattleTelemetry;
}> = (() => {
    const budgetTrace = validSkippedRuleTrace({
        chainDepth: RUN_RULE_MAX_CHAIN_DEPTH + 1,
        skippedReason: 'chain-depth-exceeded',
    });
    return [
        {
            label: 'budget=0',
            telemetry: {
                ...validTelemetryWithRules([budgetTrace]),
                budgetExhaustedCount: 0,
            },
        },
        {
            label: 'budget=999',
            telemetry: {
                ...validTelemetryWithRules([budgetTrace]),
                budgetExhaustedCount: 999,
            },
        },
        {
            label: 'chain-depth-exceeded depth=2',
            telemetry: validTelemetryWithRules([
                validSkippedRuleTrace({
                    chainDepth: 2,
                    skippedReason: 'chain-depth-exceeded',
                }),
            ]),
        },
        {
            label: 'step-budget-exceeded depth=5',
            telemetry: validTelemetryWithRules([
                validSkippedRuleTrace({
                    chainDepth: RUN_RULE_MAX_CHAIN_DEPTH + 1,
                    skippedReason: 'step-budget-exceeded',
                }),
            ]),
        },
    ];
})();

for (const entry of budgetValidationCases) {
    test(`预算摘要与 skip trace 不一致时原子拒绝：${entry.label}`, () => {
        const sim = new RunSimulation({
            runSeed: 0x71715b9,
            baseAllies: ACTIVE_ALLIES,
            baseEnemies: ENEMIES,
        });
        assert.equal(sim.chooseBuildSeed('origin-ember').ok, true);
        assert.equal(sim.startBattle().ok, true);
        const stateBefore = sim.getState();
        const telemetryBefore = JSON.parse(JSON.stringify(entry.telemetry)) as BattleTelemetry;

        const result = sim.resolveBattle({
            outcome: 'victory',
            telemetry: entry.telemetry,
        });

        assert.equal(result.ok, false, entry.label);
        assert.equal(result.error?.code, 'invalid-telemetry', entry.label);
        assert.deepEqual(sim.getState(), stateBefore, entry.label);
        assert.deepEqual(entry.telemetry, telemetryBefore, entry.label);
    });
}

function ALL_V02_DEFINITIONS(): ActorDefinition[] {
    return [
        ...ACTIVE_ALLIES.map((definition) => ({
            ...definition,
            start: { ...definition.start },
        })),
        ...ENEMIES.map((definition) => ({
            ...definition,
            start: { ...definition.start },
        })),
    ];
}
