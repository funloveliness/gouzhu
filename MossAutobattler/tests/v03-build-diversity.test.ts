import test from 'node:test';
import assert from 'node:assert/strict';

import {
    ACTIVE_ALLIES,
    ENEMIES,
} from '../assets/scripts/config/BattleConfig.ts';
import { RunSimulation } from '../assets/scripts/core/run/RunSimulation.ts';
import {
    V03_CONTENT,
} from '../assets/scripts/core/run/V03Content.ts';
import {
    createRuleTriggerGuard,
    resolveRunLoadout,
} from '../assets/scripts/core/run/RunModifiers.ts';
import type {
    ModifierDefinition,
    ModifierOperation,
    RunContentPack,
} from '../assets/scripts/core/run/RunTypes.ts';

function loadout(
    originId: string,
    rewardIds: string[] = [],
) {
    return resolveRunLoadout({
        baseAllies: ACTIVE_ALLIES,
        selectedBuildSeedId: originId,
        acquiredRewardIds: rewardIds,
        content: V03_CONTENT,
    });
}

function actorById(definitions: ReturnType<typeof loadout>['allies'], id: string) {
    return definitions.find((actor) => actor.id === id)!;
}

test('三个构筑种子产生不同且真实的单位参数', () => {
    const base = JSON.stringify(ACTIVE_ALLIES);
    const ember = loadout('origin-ember');
    const symbiosis = loadout('origin-symbiosis');
    const crystal = loadout('origin-crystal');

    const emberFlame = actorById(ember.allies, 'ally-flame');
    const emberMoss = actorById(ember.allies, 'ally-moss');
    const symbiosisMoss = actorById(symbiosis.allies, 'ally-moss');
    const crystalHorn = actorById(crystal.allies, 'ally-crystal');
    const crystalMoss = actorById(crystal.allies, 'ally-moss');

    assert.equal(emberFlame.attack, 16);
    assert.equal(emberFlame.passive?.burnOnHit, true);
    assert.equal(emberMoss.passive?.burnOnHit, true);
    assert.equal(emberMoss.maxHp, 108);

    assert.ok((symbiosisMoss.passive?.shieldReceivedMultiplier ?? 0) >= 1.4);
    assert.ok(
        Math.abs((symbiosisMoss.autoSkill?.amount ?? 0) - 28.8) < 1e-9,
        `autoSkill.amount=${symbiosisMoss.autoSkill?.amount}`,
    );
    assert.ok((symbiosisMoss.activeSkill?.amount ?? 0) >= 42);
    assert.ok(symbiosis.rules.rules.some((rule) => rule.definitionId === 'initial-shield'));

    assert.ok((crystalHorn.passive?.reflectMeleeChance ?? 0) >= 0.5);
    assert.ok((crystalHorn.passive?.reflectMeleeDamage ?? 0) >= 6);
    assert.ok((crystalHorn.activeSkill?.duration ?? 0) >= 2.75);
    assert.ok(crystalMoss.attackInterval > 1);
    assert.ok(Math.abs(crystalMoss.attackInterval - 1.08) < 1e-9);

    assert.notEqual(JSON.stringify(ember.allies), JSON.stringify(symbiosis.allies));
    assert.notEqual(JSON.stringify(symbiosis.allies), JSON.stringify(crystal.allies));
    assert.notEqual(JSON.stringify(ember.allies), JSON.stringify(crystal.allies));
    assert.equal(JSON.stringify(ACTIVE_ALLIES), base);
});

test('路线定义与规则装配产生可量化差异，实际触发留待战斗接入', () => {
    const ember = loadout('origin-ember');
    const symbiosis = loadout('origin-symbiosis');
    const crystal = loadout('origin-crystal');

    assert.deepEqual(ember.routeTags, ['ember']);
    assert.deepEqual(symbiosis.routeTags, ['symbiosis']);
    assert.deepEqual(crystal.routeTags, ['crystal']);
    assert.deepEqual(ember.rules.rules, []);
    assert.equal(
        symbiosis.rules.rules.filter(
            (rule) => rule.definitionId === 'initial-shield',
        ).length,
        1,
    );
    assert.deepEqual(crystal.rules.rules, []);

    assert.equal(
        ember.allies.find((actor) => actor.id === 'ally-flame')?.attack,
        16,
    );
    assert.equal(
        symbiosis.allies.find((actor) => actor.id === 'ally-moss')?.maxHp,
        120,
    );
    assert.equal(
        Math.abs(
            (crystal.allies.find((actor) => actor.id === 'ally-crystal')?.attackInterval ?? 0)
            - 1.62,
        ) < 1e-9,
        true,
    );
});

test('奖励按获取顺序累计真实参数，来源追踪可解释', () => {
    const result = loadout('origin-ember', [
        'reward-ember-kindling',
        'reward-ember-kindling',
    ]);
    const moss = actorById(result.allies, 'ally-moss');
    const flame = actorById(result.allies, 'ally-flame');

    assert.ok((moss.passive?.burnDps ?? 0) >= 3);
    assert.ok((moss.passive?.burnDuration ?? 0) >= 1.5);
    assert.ok((flame.passive?.burnDps ?? 0) >= 7);
    assert.ok((flame.passive?.burnDuration ?? 0) >= 3);
    const kindlingTrace = result.trace.filter(
        (entry) => entry.sourceId === 'reward-ember-kindling',
    );
    assert.equal(kindlingTrace.length, 12);
    assert.ok(kindlingTrace.every((entry) => (
        entry.field === 'passive.burnDps' || entry.field === 'passive.burnDuration'
    )));
    assert.ok(result.sourceIds.includes('origin-ember'));
    assert.ok(result.sourceIds.includes('reward-ember-kindling'));
    const lastOriginTraceIndex = result.trace.findLastIndex(
        (entry) => entry.sourceId === 'origin-ember',
    );
    const firstRewardTraceIndex = result.trace.findIndex(
        (entry) => entry.sourceId === 'reward-ember-kindling',
    );
    assert.equal(
        lastOriginTraceIndex < firstRewardTraceIndex,
        true,
    );
});

test('交叉规则只在路线条件满足后激活，并按稳定 ID 去重', () => {
    const emberOnly = loadout('origin-ember', ['reward-ember-kindling']);
    assert.equal(
        emberOnly.rules.rules.some((rule) => rule.definitionId === 'ember-shell'),
        false,
    );

    const emberSymbiosis = loadout('origin-ember', ['reward-symbiosis-thickmoss']);
    assert.deepEqual(emberSymbiosis.routeTags, ['ember', 'symbiosis']);
    const emberShellRules = emberSymbiosis.rules.rules.filter(
        (rule) => rule.definitionId === 'ember-shell',
    );
    assert.equal(emberShellRules.length, 1);
    assert.ok(emberShellRules[0].sourceIds.includes('cross-ember-shell'));

    const emberCrystal = loadout('origin-ember', ['reward-crystal-prism']);
    assert.ok(
        emberCrystal.rules.rules.some((rule) => rule.definitionId === 'thermal-shock'),
    );

    const symbiosisCrystal = loadout('origin-symbiosis', ['reward-crystal-fracture']);
    assert.ok(
        symbiosisCrystal.rules.rules.some((rule) => rule.definitionId === 'crystal-break'),
    );
});

test('规则触发预算同时限制链深度和每步触发次数', () => {
    const result = loadout('origin-ember', [
        'reward-ember-spread',
        'reward-symbiosis-echo',
        'reward-crystal-fracture',
    ]);
    assert.ok(result.rules.rules.length >= 3);
    assert.ok(result.rules.budget.maxChainDepth > 0);
    assert.ok(result.rules.budget.maxTriggersPerStep > 0);
    for (const rule of result.rules.rules) {
        assert.ok(rule.maxChainDepth > 0);
        assert.ok(rule.maxChainDepth <= result.rules.budget.maxChainDepth);
        assert.ok(rule.maxTriggersPerStep > 0);
        assert.ok(rule.sourceIds.length > 0);
    }

    const guard = createRuleTriggerGuard(result.rules);
    const rule = result.rules.rules[0];
    for (let index = 0; index < rule.maxTriggersPerStep; index += 1) {
        assert.equal(guard.tryTrigger(rule.id, 1).allowed, true);
    }
    const overBudget = guard.tryTrigger(rule.id, 1);
    assert.equal(overBudget.allowed, false);
    assert.equal(overBudget.reason, 'step-budget-exceeded');
    assert.equal(overBudget.ruleId, rule.id);
    assert.equal(overBudget.chainDepth, 1);
    assert.equal(overBudget.lastTriggeredRuleId, rule.id);
    assert.equal(overBudget.lastChainDepth, 1);

    guard.beginStep();
    const tooDeep = guard.tryTrigger(rule.id, rule.maxChainDepth + 1);
    assert.equal(tooDeep.allowed, false);
    assert.equal(tooDeep.reason, 'chain-depth-exceeded');

    const selfDerived = guard.tryTrigger(rule.id, 1, rule.id);
    assert.equal(selfDerived.allowed, false);
    assert.equal(selfDerived.reason, 'self-trigger-blocked');
});

test('所有非法非有限修正值都抛出可定位错误且不污染 ActorDefinition', () => {
    const invalidOperations: Array<{
        label: string;
        operation: ModifierOperation;
    }> = [
        {
            label: '生命 NaN',
            operation: {
                kind: 'scale-max-hp',
                selector: { team: 'ally' },
                multiplier: Number.NaN,
                minimum: 1,
            },
        },
        {
            label: '生命极大乘数',
            operation: {
                kind: 'scale-max-hp',
                selector: { team: 'ally' },
                multiplier: Number.MAX_VALUE,
                minimum: 1,
            },
        },
        {
            label: '攻击 Infinity',
            operation: {
                kind: 'add-attack',
                selector: { team: 'ally' },
                amount: Number.POSITIVE_INFINITY,
                minimum: 1,
            },
        },
        {
            label: '攻击间隔 -Infinity',
            operation: {
                kind: 'scale-attack-interval',
                selector: { team: 'ally' },
                multiplier: Number.NEGATIVE_INFINITY,
                minimum: 0.08,
            },
        },
        {
            label: '技能量极大乘数',
            operation: {
                kind: 'scale-skill-amount',
                selector: { archetype: 'moss' },
                skill: 'both',
                multiplier: Number.MAX_VALUE,
                minimum: 0,
            },
        },
        {
            label: '灼烧 NaN',
            operation: {
                kind: 'add-burn',
                selector: { team: 'ally' },
                dpsDelta: Number.NaN,
                durationDelta: 0.5,
                enableOnHit: true,
            },
        },
        {
            label: '反伤 Infinity',
            operation: {
                kind: 'add-reflect',
                selector: { team: 'ally' },
                chance: Number.POSITIVE_INFINITY,
                damage: 1,
            },
        },
        {
            label: '眩晕 -Infinity',
            operation: {
                kind: 'add-active-stun-duration',
                selector: { team: 'ally' },
                amount: Number.NEGATIVE_INFINITY,
            },
        },
        {
            label: '护盾 NaN',
            operation: {
                kind: 'add-starting-shield',
                selector: { team: 'ally' },
                amount: Number.NaN,
                duration: 3,
            },
        },
    ];

    const baseBefore = JSON.stringify(ACTIVE_ALLIES);
    for (const entry of invalidOperations) {
        const modifier: ModifierDefinition = {
            id: `modifier-invalid-${entry.label}`,
            operations: [entry.operation],
        };
        const content: RunContentPack = {
            origins: [{
                id: 'origin-invalid',
                title: '非法修正',
                description: '仅用于测试',
                routeTag: 'ember',
                accentColor: '#ffffff',
                modifiers: [modifier],
                startingRuleIds: [],
            }],
            rewards: [],
            encounters: V03_CONTENT.encounters,
            rules: V03_CONTENT.rules,
            crossRules: [],
        };
        assert.throws(
            () => resolveRunLoadout({
                baseAllies: ACTIVE_ALLIES,
                selectedBuildSeedId: 'origin-invalid',
                acquiredRewardIds: [],
                content,
            }),
            /非有限|有限数|invalid/i,
            entry.label,
        );
        assert.equal(JSON.stringify(ACTIVE_ALLIES), baseBefore, entry.label);
    }
});

test('非法修正由 RunSimulation 转为结构化错误并保持 battle-ready', () => {
    const content: RunContentPack = {
        origins: [{
            id: 'origin-invalid',
            title: '非法修正',
            description: '仅用于测试',
            routeTag: 'ember',
            accentColor: '#ffffff',
            modifiers: [{
                id: 'modifier-invalid',
                operations: [{
                    kind: 'scale-max-hp',
                    selector: { team: 'ally' },
                    multiplier: Number.NaN,
                    minimum: 1,
                }],
            }],
            startingRuleIds: [],
        }],
        rewards: [],
        encounters: V03_CONTENT.encounters,
        rules: V03_CONTENT.rules,
        crossRules: [],
    };
    const sim = new RunSimulation({
        runSeed: 0x12345678,
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        content,
    });
    assert.equal(sim.chooseBuildSeed('origin-invalid').ok, true);
    const before = sim.getState();
    const result = sim.startBattle();

    assert.equal(result.ok, false);
    assert.equal(result.error?.code, 'invalid-modifier');
    assert.deepEqual(sim.getState(), before);
    assert.equal(sim.getState().phase, 'battle-ready');
});

test('有限但越界的 minimum、duration 与非全队起始护盾 selector 被拒绝', () => {
    const invalidOperations: Array<{
        label: string;
        operation: ModifierOperation;
    }> = [
        {
            label: '负攻击 minimum',
            operation: {
                kind: 'add-attack',
                selector: { team: 'ally' },
                amount: -100,
                minimum: -10,
            },
        },
        {
            label: '负技能 minimum',
            operation: {
                kind: 'scale-skill-amount',
                selector: { archetype: 'moss' },
                skill: 'both',
                multiplier: -2,
                minimum: -10,
            },
        },
        {
            label: 'minimum 高于最大技能量',
            operation: {
                kind: 'scale-skill-amount',
                selector: { archetype: 'moss' },
                skill: 'both',
                multiplier: 1,
                minimum: 1001,
            },
        },
        {
            label: '起始护盾超长 duration',
            operation: {
                kind: 'add-starting-shield',
                selector: { team: 'ally' },
                amount: 10,
                duration: 31,
            },
        },
        {
            label: '起始护盾 archetype selector',
            operation: {
                kind: 'add-starting-shield',
                selector: { archetype: 'moss' },
                amount: 12,
                duration: 3,
            },
        },
    ];

    for (const entry of invalidOperations) {
        const content: RunContentPack = {
            origins: [{
                id: 'origin-invalid-range',
                title: '越界测试',
                description: '仅用于测试',
                routeTag: 'ember',
                accentColor: '#ffffff',
                modifiers: [{
                    id: `modifier-${entry.label}`,
                    operations: [entry.operation],
                }],
                startingRuleIds: [],
            }],
            rewards: [],
            encounters: V03_CONTENT.encounters,
            rules: V03_CONTENT.rules,
            crossRules: [],
        };
        assert.throws(
            () => resolveRunLoadout({
                baseAllies: ACTIVE_ALLIES,
                selectedBuildSeedId: 'origin-invalid-range',
                acquiredRewardIds: [],
                content,
            }),
            /范围|minimum|duration|selector|invalid/i,
            entry.label,
        );
    }
});

test('有限累积结果被钳制到各字段业务上限', () => {
    const modifier: ModifierDefinition = {
        id: 'modifier-clamp-business-bounds',
        operations: [
            {
                kind: 'scale-max-hp',
                selector: { team: 'ally' },
                multiplier: 1_000_000,
                minimum: 1,
            },
            {
                kind: 'add-attack',
                selector: { team: 'ally' },
                amount: 100_000,
                minimum: 1,
            },
            {
                kind: 'scale-attack-interval',
                selector: { team: 'ally' },
                multiplier: 1000,
                minimum: 0.08,
            },
            {
                kind: 'scale-skill-amount',
                selector: { archetype: 'moss' },
                skill: 'both',
                multiplier: 100,
                minimum: 0,
            },
            {
                kind: 'add-shield-received',
                selector: { team: 'ally' },
                amount: 100,
            },
            {
                kind: 'add-burn',
                selector: { team: 'ally' },
                dpsDelta: 1000,
                durationDelta: 100,
                enableOnHit: true,
            },
            {
                kind: 'add-reflect',
                selector: { team: 'ally' },
                chance: 10,
                damage: 100000,
            },
            {
                kind: 'add-active-stun-duration',
                selector: { team: 'ally' },
                amount: 100,
            },
        ],
    };
    const content: RunContentPack = {
        origins: [{
            id: 'origin-clamp-bounds',
            title: '边界钳制',
            description: '仅用于测试',
            routeTag: 'ember',
            accentColor: '#ffffff',
            modifiers: [modifier],
            startingRuleIds: [],
        }],
        rewards: [],
        encounters: V03_CONTENT.encounters,
        rules: V03_CONTENT.rules,
        crossRules: [],
    };
    const result = resolveRunLoadout({
        baseAllies: ACTIVE_ALLIES,
        selectedBuildSeedId: 'origin-clamp-bounds',
        acquiredRewardIds: [],
        content,
    });

    for (const actor of result.allies) {
        assert.equal(actor.maxHp, 10_000_000);
        assert.equal(actor.attack, 10_000);
        assert.equal(actor.attackInterval, 60);
        assert.equal(actor.passive?.shieldReceivedMultiplier, 3);
        assert.equal(actor.passive?.burnDps, 100);
        assert.equal(actor.passive?.burnDuration, 30);
        assert.equal(actor.passive?.reflectMeleeChance, 1);
        assert.equal(actor.passive?.reflectMeleeDamage, 1000);
    }
    const moss = result.allies.find((actor) => actor.id === 'ally-moss')!;
    assert.equal(moss.autoSkill?.amount, 1000);
    assert.equal(moss.activeSkill?.amount, 1000);
    const crystal = result.allies.find((actor) => actor.id === 'ally-crystal')!;
    assert.equal(crystal.activeSkill?.duration, 30);
});

test('起始护盾由 operation 参数生成，origin 与 reward 共用路径', () => {
    const originModifier: ModifierDefinition = {
        id: 'modifier-origin-starting-shield',
        operations: [{
            kind: 'add-starting-shield',
            selector: { team: 'ally' },
            amount: 12,
            duration: 3,
        }],
    };
    const rewardModifier: ModifierDefinition = {
        id: 'modifier-reward-starting-shield',
        operations: [{
            kind: 'add-starting-shield',
            selector: { team: 'ally' },
            amount: 20,
            duration: 5,
        }],
    };
    const content: RunContentPack = {
        origins: [{
            id: 'origin-starting-shield',
            title: '起始护盾',
            description: '仅用于测试',
            routeTag: 'symbiosis',
            accentColor: '#ffffff',
            modifiers: [originModifier],
            startingRuleIds: [],
        }],
        rewards: [{
            id: 'reward-starting-shield',
            title: '更强起始护盾',
            description: '仅用于测试',
            rarity: 'rare',
            routeTags: ['symbiosis'],
            maxStacks: 1,
            modifiers: [rewardModifier],
            ruleIds: [],
        }],
        encounters: V03_CONTENT.encounters,
        rules: V03_CONTENT.rules,
        crossRules: [],
    };

    const result = resolveRunLoadout({
        baseAllies: ACTIVE_ALLIES,
        selectedBuildSeedId: 'origin-starting-shield',
        acquiredRewardIds: ['reward-starting-shield'],
        content,
    });
    const shieldRules = result.rules.rules.filter(
        (rule) => rule.definitionId === 'initial-shield',
    );

    assert.equal(shieldRules.length, 2);
    assert.deepEqual(
        shieldRules.map((rule) => ({
            source: rule.sourceIds[0],
            parameters: rule.parameters,
            action: rule.actions[0],
        })),
        [
            {
                source: 'origin-starting-shield',
                parameters: { amount: 12, duration: 3 },
                action: {
                    kind: 'add-shield',
                    target: 'all-allies',
                    amount: 12,
                    duration: 3,
                    maxTargets: 8,
                },
            },
            {
                source: 'reward-starting-shield',
                parameters: { amount: 20, duration: 5 },
                action: {
                    kind: 'add-shield',
                    target: 'all-allies',
                    amount: 20,
                    duration: 5,
                    maxTargets: 8,
                },
            },
        ],
    );
    assert.ok(
        result.trace.some((entry) => (
            entry.sourceId === 'origin-starting-shield'
            && entry.field === 'battleRule.initial-shield.amount'
            && entry.after === 12
        )),
    );
    assert.ok(
        result.trace.some((entry) => (
            entry.sourceId === 'reward-starting-shield'
            && entry.field === 'battleRule.initial-shield.amount'
            && entry.after === 20
        )),
    );

    const guard = createRuleTriggerGuard(result.rules);
    assert.equal(
        guard.tryTrigger('initial-shield', 1).allowed,
        false,
        'definitionId 不是实例调用键',
    );
    for (const rule of shieldRules) {
        for (let index = 0; index < rule.maxTriggersPerStep; index += 1) {
            const decision = guard.tryTrigger(rule.id, 1);
            assert.equal(
                decision.allowed,
                true,
                `${rule.sourceIds[0]} 第 ${index + 1} 次触发应使用独立实例预算`,
            );
        }
        const exhausted = guard.tryTrigger(rule.id, 1);
        assert.equal(exhausted.allowed, false);
        assert.equal(exhausted.reason, 'step-budget-exceeded');
        assert.equal(exhausted.ruleId, rule.id);
    }
});

test('修正对非法数值钳制且不修改基础数组', () => {
    const baseBefore = JSON.stringify(ACTIVE_ALLIES);
    const clampModifier: ModifierDefinition = {
        id: 'modifier-test-clamp',
        operations: [
            {
                kind: 'scale-max-hp',
                selector: { team: 'ally' },
                multiplier: 0.001,
                minimum: 1,
            },
            {
                kind: 'scale-attack-interval',
                selector: { team: 'ally' },
                multiplier: 0.001,
                minimum: 0.08,
            },
            {
                kind: 'add-reflect',
                selector: { team: 'ally' },
                chance: 1,
                damage: 1000,
            },
        ],
    };
    const syntheticContent: RunContentPack = {
        origins: [{
            id: 'origin-clamp',
            title: '钳制测试',
            description: '测试钳制',
            routeTag: 'crystal',
            accentColor: '#ffffff',
            modifiers: [clampModifier],
            startingRuleIds: [],
        }],
        rewards: [],
        encounters: [],
        rules: {},
        crossRules: [],
    };
    const result = resolveRunLoadout({
        baseAllies: ACTIVE_ALLIES,
        selectedBuildSeedId: 'origin-clamp',
        acquiredRewardIds: [],
        content: syntheticContent,
    });

    for (const actor of result.allies) {
        assert.equal(actor.maxHp, 1);
        assert.ok(actor.attackInterval >= 0.08);
        assert.ok((actor.passive?.reflectMeleeChance ?? 0) <= 1);
        assert.ok((actor.passive?.reflectMeleeDamage ?? 0) >= 0);
    }
    assert.equal(JSON.stringify(ACTIVE_ALLIES), baseBefore);
});

test('内容规格包含三种起源、九项奖励和三条交叉规则', () => {
    assert.equal(V03_CONTENT.origins.length, 3);
    assert.equal(V03_CONTENT.rewards.length, 9);
    assert.equal(V03_CONTENT.crossRules.length, 3);
    assert.deepEqual(
        V03_CONTENT.rewards.map((reward) => reward.id).sort(),
        [
            'reward-crystal-fracture',
            'reward-crystal-prism',
            'reward-crystal-shell',
            'reward-ember-kindling',
            'reward-ember-overheat',
            'reward-ember-spread',
            'reward-symbiosis-echo',
            'reward-symbiosis-thickmoss',
            'reward-symbiosis-transmute',
        ],
    );
});
