import test from 'node:test';
import assert from 'node:assert/strict';

import {
    ACTIVE_ALLIES,
    ENEMIES,
} from '../assets/scripts/config/BattleConfig.ts';
import {
    SeededRandom,
    deriveSeed,
    seedToCode,
} from '../assets/scripts/core/run/SeededRandom.ts';
import {
    RunSimulation,
    getRewardEligibility,
} from '../assets/scripts/core/run/RunSimulation.ts';
import { V03_CONTENT } from '../assets/scripts/core/run/V03Content.ts';
import type {
    BattleTelemetry,
    RewardDefinition,
    RunContentPack,
} from '../assets/scripts/core/run/RunTypes.ts';

function createRun(runSeed = 0x12345678): RunSimulation {
    return new RunSimulation({
        runSeed,
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        allowSyntheticTelemetry: true,
    });
}

function enterFirstBattle(sim: RunSimulation, buildSeedId = 'origin-ember'): void {
    assert.equal(sim.chooseBuildSeed(buildSeedId).ok, true);
    assert.equal(sim.startBattle().ok, true);
}

function winCurrentBattle(sim: RunSimulation): void {
    const result = sim.resolveBattle({ outcome: 'victory' });
    assert.equal(result.ok, true, result.error?.message);
}

function pendingIds(sim: RunSimulation): string[] {
    return sim.getState().pendingRewardChoices.map((choice) => choice.rewardId);
}

function telemetry(
    outcome: BattleTelemetry['outcome'],
    damageDealt = 500,
): BattleTelemetry {
    return {
        outcome,
        elapsedTime: 5,
        damageDealtByTeam: {
            ally: damageDealt,
        },
        damageTakenByTeam: {
            ally: 20,
        },
        healingByTeam: {
            ally: 10,
        },
        shieldGainedByTeam: {
            ally: 30,
        },
        statusAppliedCounts: {
            burn: 4,
            stun: 2,
        },
        ruleTriggerCounts: {
            'ember-death-spread': 3,
        },
        ruleDamageByRule: {
            'ember-death-spread': 12,
        },
        ruleShieldByRule: {},
        maxObservedChainDepth: 2,
        budgetExhaustedCount: 0,
        lastTriggeredRuleId: 'ember-death-spread',
        lastChainDepth: 2,
        ruleEvents: [
            {
                event: 'actor-died',
                ruleId: 'ember-death-spread',
                ruleDefinitionId: 'ember-death-spread',
                originId: 'origin-ember',
                ruleSourceIds: ['origin-ember'],
                sourceActorId: 'enemy-a',
                targetActorId: 'enemy-b',
                chainDepth: 0,
                outcome: 'triggered',
                damage: 4,
            },
            {
                event: 'actor-died',
                ruleId: 'ember-death-spread',
                ruleDefinitionId: 'ember-death-spread',
                originId: 'origin-ember',
                ruleSourceIds: ['origin-ember'],
                sourceActorId: 'enemy-b',
                targetActorId: 'enemy-c',
                chainDepth: 1,
                outcome: 'triggered',
                damage: 4,
            },
            {
                event: 'actor-died',
                ruleId: 'ember-death-spread',
                ruleDefinitionId: 'ember-death-spread',
                originId: 'origin-ember',
                ruleSourceIds: ['origin-ember'],
                sourceActorId: 'enemy-c',
                targetActorId: 'enemy-d',
                chainDepth: 2,
                outcome: 'triggered',
                damage: 4,
            },
        ],
    };
}

test('SeededRandom 显式 seed 可复现且洗牌不修改输入', () => {
    const first = new SeededRandom(0xdecafbad);
    const second = new SeededRandom(0xdecafbad);
    const firstValues = Array.from({ length: 12 }, () => first.nextUint32());
    const secondValues = Array.from({ length: 12 }, () => second.nextUint32());

    assert.deepEqual(firstValues, secondValues);
    assert.notDeepEqual(firstValues, Array.from({ length: 12 }, () => (
        new SeededRandom(0xdecafbee).nextUint32()
    )));

    const source = ['a', 'b', 'c', 'd', 'e'];
    const shuffled = new SeededRandom(7).shuffle(source);
    assert.deepEqual([...shuffled].sort(), [...source].sort());
    assert.deepEqual(source, ['a', 'b', 'c', 'd', 'e']);

    const sample = new SeededRandom(7).sample(source, 3);
    assert.equal(sample.length, 3);
    assert.equal(new Set(sample).size, 3);
    assert.ok(sample.every((item) => source.includes(item)));
});

test('随机流派生稳定、互不混用且种子短码格式固定', () => {
    const rewardSeed = deriveSeed(20261204, 'reward', 1, 'first-slice');
    const battleSeed = deriveSeed(20261204, 'battle', 1, 'first-slice');
    const enemySeed = deriveSeed(20261204, 'encounter', 1, 'first-slice');

    assert.equal(rewardSeed, deriveSeed(20261204, 'reward', 1, 'first-slice'));
    assert.notEqual(rewardSeed, battleSeed);
    assert.notEqual(rewardSeed, enemySeed);
    assert.match(seedToCode(rewardSeed), /^[0-9A-F]{8}$/);
});

test('新 Run 从构筑选择开始且非法转换返回结构化原因', () => {
    const sim = createRun();
    const state = sim.getState();

    assert.equal(state.status, 'active');
    assert.equal(state.phase, 'choose-build-seed');
    assert.equal(state.encounterIndex, 0);
    assert.equal(state.maxEncounters, 3);
    assert.equal(state.selectedBuildSeedId, null);
    assert.equal(sim.getBuildSeedChoices().length, 3);
    assert.deepEqual(
        sim.getBuildSeedChoices().map((choice) => choice.id),
        ['origin-ember', 'origin-symbiosis', 'origin-crystal'],
    );

    const premature = sim.startBattle();
    assert.equal(premature.ok, false);
    assert.equal(premature.error?.code, 'invalid-phase');
    assert.equal(sim.getState().phase, 'choose-build-seed');
});

test('构筑种子修改真实 ActorDefinition，基础配置保持不变且状态可 JSON 序列化', () => {
    const baseBefore = JSON.stringify(ACTIVE_ALLIES);
    const sim = createRun();

    assert.equal(sim.chooseBuildSeed('origin-ember').ok, true);
    const start = sim.startBattle();
    assert.equal(start.ok, true);

    const setup = start.value!;
    const flame = setup.actorDefinitions.find((actor) => actor.id === 'ally-flame')!;
    const moss = setup.actorDefinitions.find((actor) => actor.id === 'ally-moss')!;

    assert.equal(flame.attack, 16);
    assert.equal(flame.passive?.burnOnHit, true);
    assert.ok((flame.passive?.burnDps ?? 0) >= 5);
    assert.equal(moss.maxHp, 108);
    assert.equal(moss.passive?.burnOnHit, true);
    assert.equal(JSON.stringify(ACTIVE_ALLIES), baseBefore);

    const json = JSON.stringify(sim.getState());
    const restored = JSON.parse(json);
    assert.equal(restored.schemaVersion, 1);
    assert.equal(restored.phase, 'battle-running');
    assert.equal(restored.selectedBuildSeedId, 'origin-ember');
    assert.equal(typeof restored.pendingRewardChoices, 'object');
});

test('相同 seed 与选择序列产生相同奖励和战斗 seed', () => {
    const left = createRun(0x87654321);
    const right = createRun(0x87654321);

    enterFirstBattle(left);
    enterFirstBattle(right);
    winCurrentBattle(left);
    winCurrentBattle(right);

    assert.deepEqual(pendingIds(left), pendingIds(right));
    assert.equal(left.getState().battleHistory[0].battleSeed, right.getState().battleHistory[0].battleSeed);

    const rewardId = pendingIds(left)[0];
    assert.equal(left.chooseReward(rewardId).ok, true);
    assert.equal(right.chooseReward(rewardId).ok, true);

    const leftNext = left.startBattle().value!;
    const rightNext = right.startBattle().value!;
    assert.equal(leftNext.battleSeed, rightNext.battleSeed);
    assert.deepEqual(leftNext.actorDefinitions, rightNext.actorDefinitions);
    assert.deepEqual(leftNext.rules, rightNext.rules);
});

test('不同奖励选择不改变下一场战斗 seed，却改变下一场载荷', () => {
    const left = createRun(0xabc00001);
    const right = createRun(0xabc00001);
    enterFirstBattle(left);
    enterFirstBattle(right);
    winCurrentBattle(left);
    winCurrentBattle(right);

    const offers = pendingIds(left);
    assert.ok(offers.length >= 2);
    assert.equal(left.chooseReward(offers[0]).ok, true);
    assert.equal(right.chooseReward(offers[1]).ok, true);

    const leftHistoryBefore = JSON.stringify(left.getState().battleHistory[0]);
    const leftNext = left.startBattle().value!;
    const rightNext = right.startBattle().value!;

    assert.equal(leftNext.battleSeed, rightNext.battleSeed);
    assert.notEqual(
        JSON.stringify({ actors: leftNext.actorDefinitions, rules: leftNext.rules }),
        JSON.stringify({ actors: rightNext.actorDefinitions, rules: rightNext.rules }),
    );
    assert.equal(JSON.stringify(left.getState().battleHistory[0]), leftHistoryBefore);
});

test('胜利后必须从当前 offer 选择奖励，非法或未知奖励不推进状态', () => {
    const sim = createRun(0x11112222);
    enterFirstBattle(sim);
    winCurrentBattle(sim);

    const stateBefore = sim.getState();
    assert.equal(stateBefore.phase, 'reward-choice');
    assert.equal(stateBefore.pendingRewardChoices.length, 3);
    assert.equal(new Set(pendingIds(sim)).size, 3);

    const missing = sim.chooseReward('reward-does-not-exist');
    assert.equal(missing.ok, false);
    assert.equal(missing.error?.code, 'reward-not-offered');

    const notOffered = sim.chooseReward(
        'reward-crystal-shell',
    );
    if (!pendingIds(sim).includes('reward-crystal-shell')) {
        assert.equal(notOffered.ok, false);
        assert.equal(notOffered.error?.code, 'reward-not-offered');
    }
    assert.deepEqual(sim.getState(), stateBefore);
});

test('三场胜利完成 Run，重开生成全新临时状态', () => {
    const sim = createRun(0x33334444);
    enterFirstBattle(sim, 'origin-symbiosis');

    for (let battleIndex = 0; battleIndex < 2; battleIndex += 1) {
        winCurrentBattle(sim);
        assert.equal(sim.getState().phase, 'reward-choice');
        const rewardId = pendingIds(sim)[0];
        assert.equal(sim.chooseReward(rewardId).ok, true);
        assert.equal(sim.startBattle().ok, true);
    }
    winCurrentBattle(sim);

    const completed = sim.getState();
    assert.equal(completed.status, 'victory');
    assert.equal(completed.phase, 'run-victory');
    assert.equal(completed.encounterIndex, 2);
    assert.equal(completed.battleHistory.length, 3);
    assert.deepEqual(completed.pendingRewardChoices, []);

    const oldSeed = completed.runSeed;
    assert.equal(sim.restart(0x55556666).ok, true);
    const restarted = sim.getState();
    assert.equal(restarted.runSeed, 0x55556666);
    assert.notEqual(restarted.runSeed, oldSeed);
    assert.equal(restarted.status, 'active');
    assert.equal(restarted.phase, 'choose-build-seed');
    assert.equal(restarted.selectedBuildSeedId, null);
    assert.deepEqual(restarted.routeTags, []);
    assert.deepEqual(restarted.acquiredRewardIds, []);
    assert.deepEqual(restarted.pendingRewardChoices, []);
    assert.deepEqual(restarted.battleHistory, []);
    assert.equal(restarted.battleOutcome, null);
    assert.equal(restarted.currentBattleSeed, null);
});

test('失败或平局结束 Run，不会生成奖励', () => {
    const defeat = createRun(0x77778888);
    enterFirstBattle(defeat, 'origin-crystal');
    assert.equal(defeat.resolveBattle({ outcome: 'defeat' }).ok, true);
    assert.equal(defeat.getState().status, 'defeat');
    assert.equal(defeat.getState().phase, 'run-defeat');
    assert.deepEqual(defeat.getState().pendingRewardChoices, []);

    const draw = createRun(0x99990000);
    enterFirstBattle(draw, 'origin-crystal');
    assert.equal(draw.resolveBattle({ outcome: 'draw' }).ok, true);
    assert.equal(draw.getState().status, 'defeat');
    assert.equal(draw.getState().phase, 'run-defeat');
    assert.equal(draw.getState().battleOutcome, 'draw');
});

test('奖励可用性处理前置、互斥和最大层数', () => {
    const sim = createRun();
    assert.equal(sim.chooseBuildSeed('origin-ember').ok, true);
    const state = sim.getState();

    const reward: RewardDefinition = {
        id: 'reward-test-gated',
        title: '条件奖励',
        description: '测试前置、互斥和层数',
        rarity: 'rare',
        routeTags: ['ember'],
        maxStacks: 1,
        requiredRouteTags: ['ember', 'crystal'],
        requiredRewardIds: ['reward-test-prerequisite'],
        exclusiveRewardIds: ['reward-test-blocker'],
        modifiers: [],
        ruleIds: [],
    };

    assert.equal(getRewardEligibility(reward, state).available, false);
    assert.equal(getRewardEligibility(reward, state).reason, 'missing-route-tag');

    const routeReady = {
        ...state,
        routeTags: ['ember', 'crystal'] as const,
    };
    assert.equal(getRewardEligibility(reward, routeReady).reason, 'missing-prerequisite');

    const prerequisiteReady = {
        ...routeReady,
        acquiredRewardIds: ['reward-test-prerequisite', 'reward-test-blocker'],
        rewardCounts: {
            'reward-test-prerequisite': 1,
            'reward-test-blocker': 1,
        },
    };
    assert.equal(getRewardEligibility(reward, prerequisiteReady).reason, 'excluded-reward');

    const excludedReady = {
        ...routeReady,
        acquiredRewardIds: ['reward-test-prerequisite'],
        rewardCounts: { 'reward-test-prerequisite': 1 },
    };
    assert.equal(getRewardEligibility(reward, excludedReady).available, true);

    const maxed = {
        ...excludedReady,
        acquiredRewardIds: [...excludedReady.acquiredRewardIds, reward.id],
        rewardCounts: {
            ...excludedReady.rewardCounts,
            [reward.id]: 1,
        },
    };
    assert.equal(getRewardEligibility(reward, maxed).reason, 'max-stacks');
});

test('首战 offer 至少两个当前路线选项，并存在转型选项', () => {
    const routeIdByOrigin = {
        'origin-ember': 'ember',
        'origin-symbiosis': 'symbiosis',
        'origin-crystal': 'crystal',
    } as const;

    for (const [originId, routeTag] of Object.entries(routeIdByOrigin)) {
        const sim = createRun(0x10101010 + Object.keys(routeIdByOrigin).indexOf(originId));
        enterFirstBattle(sim, originId);
        winCurrentBattle(sim);

        const offers = sim.getPendingRewardChoices();
        assert.equal(offers.length, 3);
        assert.ok(offers.filter((reward) => reward.routeTags.includes(routeTag)).length >= 2);
        assert.ok(offers.some((reward) => !reward.routeTags.includes(routeTag)));
    }
});

test('多个 seed 与连续第二场 offer 不耗尽奖励池且全部选项合法', () => {
    const origins = ['origin-ember', 'origin-symbiosis', 'origin-crystal'];

    for (let runSeed = 1; runSeed <= 40; runSeed += 1) {
        const sim = createRun(runSeed * 2654435761);
        enterFirstBattle(sim, origins[runSeed % origins.length]);
        winCurrentBattle(sim);

        const firstOffers = sim.getPendingRewardChoices();
        assert.equal(firstOffers.length, 3);
        assert.equal(new Set(firstOffers.map((reward) => reward.id)).size, 3);
        for (const reward of firstOffers) {
            assert.equal(getRewardEligibility(reward, sim.getState()).available, true);
        }

        assert.equal(sim.chooseReward(firstOffers[0].id).ok, true);
        assert.equal(sim.startBattle().ok, true);
        winCurrentBattle(sim);

        const secondOffers = sim.getPendingRewardChoices();
        assert.equal(secondOffers.length, 3);
        assert.equal(new Set(secondOffers.map((reward) => reward.id)).size, 3);
        for (const reward of secondOffers) {
            assert.equal(getRewardEligibility(reward, sim.getState()).available, true);
        }
    }
});

test('三场战斗使用三套稳定且不同的遭遇配置', () => {
    const sim = createRun(0x42424242);
    assert.equal(sim.chooseBuildSeed('origin-ember').ok, true);
    const encounters: Array<{
        encounterId: string;
        seed: number;
        enemies: string;
    }> = [];

    for (let battleIndex = 0; battleIndex < 3; battleIndex += 1) {
        const setup = sim.startBattle().value!;
        encounters.push({
            encounterId: setup.encounterId,
            seed: setup.battleSeed,
            enemies: JSON.stringify(setup.enemyDefinitions),
        });
        winCurrentBattle(sim);

        if (battleIndex < 2) {
            assert.equal(sim.chooseReward(pendingIds(sim)[0]).ok, true);
        }
    }

    assert.equal(new Set(encounters.map((entry) => entry.encounterId)).size, 3);
    assert.equal(new Set(encounters.map((entry) => entry.enemies)).size, 3);
    assert.equal(new Set(encounters.map((entry) => entry.seed)).size, 3);
});

test('奖励选择不改变后续敌人配置，只改变友军构筑载荷', () => {
    const left = createRun(0x51515151);
    const right = createRun(0x51515151);
    enterFirstBattle(left, 'origin-crystal');
    enterFirstBattle(right, 'origin-crystal');
    winCurrentBattle(left);
    winCurrentBattle(right);

    const offers = pendingIds(left);
    assert.equal(left.chooseReward(offers[0]).ok, true);
    assert.equal(right.chooseReward(offers[1]).ok, true);

    const leftBattle = left.startBattle().value!;
    const rightBattle = right.startBattle().value!;
    assert.equal(leftBattle.encounterId, rightBattle.encounterId);
    assert.equal(leftBattle.battleSeed, rightBattle.battleSeed);
    assert.deepEqual(leftBattle.enemyDefinitions, rightBattle.enemyDefinitions);
    assert.notEqual(
        JSON.stringify(leftBattle.actorDefinitions),
        JSON.stringify(rightBattle.actorDefinitions),
    );
});

test('不同 run seed 产生受控差异，不退回常量奖励或常量战斗 seed', () => {
    const battleSeeds = new Set<number>();
    const firstOfferSignatures = new Set<string>();

    for (let seed = 1; seed <= 8; seed += 1) {
        const sim = createRun(seed * 0x9e3779b1);
        assert.equal(sim.chooseBuildSeed('origin-ember').ok, true);
        const setup = sim.startBattle().value!;
        battleSeeds.add(setup.battleSeed);
        winCurrentBattle(sim);
        firstOfferSignatures.add(JSON.stringify(pendingIds(sim)));
    }

    assert.ok(battleSeeds.size > 1);
    assert.ok(firstOfferSignatures.size > 1);
});

test('第一、第二或第三场失败都会立即结束 Run，且不生成奖励', () => {
    const origins = ['origin-ember', 'origin-symbiosis', 'origin-crystal'];

    for (let failureIndex = 0; failureIndex < 3; failureIndex += 1) {
        const sim = createRun(0x80808080 + failureIndex);
        assert.equal(sim.chooseBuildSeed(origins[failureIndex]).ok, true);

        for (let battleIndex = 0; battleIndex < failureIndex; battleIndex += 1) {
            assert.equal(sim.startBattle().ok, true);
            winCurrentBattle(sim);
            assert.equal(sim.chooseReward(pendingIds(sim)[0]).ok, true);
        }

        assert.equal(sim.startBattle().ok, true);
        assert.equal(sim.resolveBattle({ outcome: 'defeat' }).ok, true);
        const state = sim.getState();
        assert.equal(state.status, 'defeat');
        assert.equal(state.phase, 'run-defeat');
        assert.equal(state.encounterIndex, failureIndex);
        assert.equal(state.battleHistory.length, failureIndex + 1);
        assert.deepEqual(state.pendingRewardChoices, []);
        assert.equal(
            sim.resolveBattle({ outcome: 'victory' }).error?.code,
            'invalid-phase',
        );
    }
});

test('重复提交战斗结果不会重复推进或生成第二份历史', () => {
    const sim = createRun(0xa1a2a3a4);
    enterFirstBattle(sim, 'origin-ember');

    assert.equal(sim.resolveBattle({ outcome: 'victory' }).ok, true);
    const afterVictory = sim.getState();
    assert.equal(afterVictory.battleHistory.length, 1);
    assert.equal(afterVictory.phase, 'reward-choice');

    const duplicate = sim.resolveBattle({ outcome: 'victory' });
    assert.equal(duplicate.ok, false);
    assert.equal(duplicate.error?.code, 'invalid-phase');
    assert.deepEqual(sim.getState(), afterVictory);
});

test('空奖励池记录已结束战斗并返回诊断错误，不生成占位选项', () => {
    const emptyRewardContent: RunContentPack = {
        ...V03_CONTENT,
        rewards: [],
    };
    const sim = new RunSimulation({
        runSeed: 0xdedbeef,
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        content: emptyRewardContent,
        allowSyntheticTelemetry: true,
    });
    enterFirstBattle(sim, 'origin-ember');

    const result = sim.resolveBattle({ outcome: 'victory' });
    assert.equal(result.ok, false);
    assert.equal(result.error?.code, 'reward-pool-empty');
    const state = sim.getState();
    assert.equal(state.status, 'error');
    assert.equal(state.phase, 'run-error');
    assert.equal(state.lastError?.code, 'reward-pool-empty');
    assert.equal(state.battleHistory.length, 1);
    assert.deepEqual(state.pendingRewardChoices, []);
    assert.equal(sim.chooseReward('reward-ember-kindling').error?.code, 'invalid-phase');
    assert.equal(sim.startBattle().error?.code, 'invalid-phase');

    assert.equal(sim.restart(0xfeedbeef).ok, true);
    assert.equal(sim.getState().status, 'active');
    assert.equal(sim.getState().lastError, null);
});

test('遥测 outcome 与战斗结果冲突时拒绝且不写入历史', () => {
    const sim = createRun(0xb001b001);
    enterFirstBattle(sim, 'origin-ember');
    const before = sim.getState();

    const result = sim.resolveBattle({
        outcome: 'victory',
        telemetry: telemetry('defeat'),
    });

    assert.equal(result.ok, false);
    assert.equal(result.error?.code, 'invalid-telemetry');
    assert.deepEqual(sim.getState(), before);
});

test('仅提供遥测时以其为权威派生 metrics 与 RunStatistics', () => {
    const sim = createRun(0xb002b002);
    enterFirstBattle(sim, 'origin-ember');

    const result = sim.resolveBattle({
        outcome: 'victory',
        telemetry: telemetry('victory', 500),
    });

    assert.equal(result.ok, true, result.error?.message);
    const state = sim.getState();
    const record = state.battleHistory[0];
    assert.equal(record.metrics.damageDealt, 500);
    assert.equal(record.metrics.damageTaken, 20);
    assert.equal(record.metrics.healingDone, 10);
    assert.equal(record.metrics.shieldGained, 30);
    assert.equal(record.metrics.statusesApplied, 6);
    assert.equal(record.metrics.ruleTriggers, 3);
    assert.equal(record.metrics.duration, 5);
    assert.equal(record.telemetry.lastTriggeredRuleId, 'ember-death-spread');
    assert.equal(record.telemetry.lastChainDepth, 2);
    assert.equal(state.statistics.totalDamageDealt, 500);
    assert.equal(state.statistics.totalShieldGained, 30);
    assert.equal(state.statistics.totalRuleTriggers, 3);
});

test('metrics 与 telemetry 共享字段矛盾时拒绝提交', () => {
    const sim = createRun(0xb003b003);
    enterFirstBattle(sim, 'origin-ember');
    const before = sim.getState();

    const result = sim.resolveBattle({
        outcome: 'victory',
        metrics: {
            damageDealt: 100,
        },
        telemetry: telemetry('victory', 500),
    });

    assert.equal(result.ok, false);
    assert.equal(result.error?.code, 'invalid-telemetry');
    assert.deepEqual(sim.getState(), before);
});

test('非法 metrics 与遥测统计反例均被拒绝', () => {
    const invalidMetrics = [
        Number.NaN,
        Number.POSITIVE_INFINITY,
        -1,
    ];

    for (const damageDealt of invalidMetrics) {
        const sim = createRun(0xb004b004);
        enterFirstBattle(sim, 'origin-ember');
        const before = sim.getState();
        const result = sim.resolveBattle({
            outcome: 'victory',
            metrics: { damageDealt },
        });
        assert.equal(result.ok, false);
        assert.equal(result.error?.code, 'invalid-metrics');
        assert.deepEqual(sim.getState(), before);
    }

    const invalidTelemetries: BattleTelemetry[] = [
        {
            ...telemetry('victory'),
            elapsedTime: Number.POSITIVE_INFINITY,
        },
        {
            ...telemetry('victory'),
            damageDealtByTeam: { ally: -5 },
        },
        {
            ...telemetry('victory'),
            lastChainDepth: Number.NaN,
        },
    ];
    for (const invalid of invalidTelemetries) {
        const sim = createRun(0xb005b005);
        enterFirstBattle(sim, 'origin-ember');
        const before = sim.getState();
        const result = sim.resolveBattle({
            outcome: 'victory',
            telemetry: invalid,
        });
        assert.equal(result.ok, false);
        assert.equal(result.error?.code, 'invalid-telemetry');
        assert.deepEqual(sim.getState(), before);
    }
});

test('构筑与奖励读取返回深拷贝，不会污染共享内容或新 Run', () => {
    const sim = createRun(0xc001c001);
    const buildChoice = sim.getBuildSeedChoices()[0] as unknown as {
        title: string;
    };
    buildChoice.title = 'MUTATED';
    assert.notEqual(V03_CONTENT.origins[0].title, 'MUTATED');
    assert.notEqual(createRun().getBuildSeedChoices()[0].title, 'MUTATED');

    enterFirstBattle(sim, 'origin-ember');
    winCurrentBattle(sim);
    const rewardChoice = sim.getPendingRewardChoices()[0] as unknown as {
        title: string;
    };
    const originalRewardTitle = rewardChoice.title;
    rewardChoice.title = 'MUTATED_REWARD';
    assert.notEqual(
        V03_CONTENT.rewards.find((reward) => reward.id === pendingIds(sim)[0])?.title,
        'MUTATED_REWARD',
    );
    assert.equal(
        sim.getPendingRewardChoices()[0].title,
        originalRewardTitle,
    );
});

test('正式 Run 默认拒绝无 metrics/telemetry，测试选项才允许合成遥测', () => {
    const strict = new RunSimulation({
        runSeed: 0xd001d001,
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
    });
    assert.equal(strict.chooseBuildSeed('origin-ember').ok, true);
    assert.equal(strict.startBattle().ok, true);
    const before = strict.getState();

    const rejected = strict.resolveBattle({ outcome: 'victory' });
    assert.equal(rejected.ok, false);
    assert.equal(rejected.error?.code, 'invalid-telemetry');
    assert.deepEqual(strict.getState(), before);

    const testOnly = createRun(0xd002d002);
    enterFirstBattle(testOnly, 'origin-ember');
    const accepted = testOnly.resolveBattle({ outcome: 'victory' });
    assert.equal(accepted.ok, true, accepted.error?.message);
    assert.equal(accepted.state.battleHistory[0].metrics.damageDealt, 0);
});

test('遥测计数必须安全整数，聚合与链深不能超过上限', () => {
    const invalidCases: Array<{
        name: string;
        value: BattleTelemetry;
    }> = [
        {
            name: '两个 MAX_VALUE 求和',
            value: {
                ...telemetry('victory'),
                statusAppliedCounts: {
                    first: Number.MAX_VALUE,
                    second: Number.MAX_VALUE,
                },
            },
        },
        {
            name: '深度超过规则上限',
            value: {
                ...telemetry('victory'),
                maxObservedChainDepth: 5,
                lastChainDepth: 5,
            },
        },
        {
            name: '小数计数',
            value: {
                ...telemetry('victory'),
                statusAppliedCounts: {
                    burn: 1.5,
                },
            },
        },
        {
            name: '空 last rule 但有链深',
            value: {
                ...telemetry('victory'),
                lastTriggeredRuleId: null,
                lastChainDepth: 2,
                maxObservedChainDepth: 2,
            },
        },
        {
            name: 'last rule 缺少正计数',
            value: {
                ...telemetry('victory'),
                lastTriggeredRuleId: 'missing-rule',
            },
        },
        {
            name: '空字符串 rule id',
            value: {
                ...telemetry('victory'),
                lastTriggeredRuleId: '',
            },
        },
    ];

    for (const entry of invalidCases) {
        const sim = createRun(0xd003d003);
        enterFirstBattle(sim, 'origin-ember');
        const before = sim.getState();
        const result = sim.resolveBattle({
            outcome: 'victory',
            telemetry: entry.value,
        });
        assert.equal(result.ok, false, entry.name);
        assert.equal(result.error?.code, 'invalid-telemetry', entry.name);
        assert.deepEqual(sim.getState(), before, entry.name);
    }
});

test('RunStatistics 两场累加越过安全上限时拒绝第二场且不写入历史', () => {
    const sim = createRun(0xd004d004);
    enterFirstBattle(sim, 'origin-ember');
    const first = sim.resolveBattle({
        outcome: 'victory',
        telemetry: telemetry('victory', Number.MAX_SAFE_INTEGER),
    });
    assert.equal(first.ok, true, first.error?.message);
    assert.equal(
        sim.getState().statistics.totalDamageDealt,
        Number.MAX_SAFE_INTEGER,
    );
    assert.equal(sim.chooseReward(pendingIds(sim)[0]).ok, true);
    assert.equal(sim.startBattle().ok, true);
    const beforeSecond = sim.getState();

    const second = sim.resolveBattle({
        outcome: 'victory',
        telemetry: telemetry('victory', 1),
    });
    assert.equal(second.ok, false);
    assert.equal(second.error?.code, 'invalid-telemetry');
    assert.deepEqual(sim.getState(), beforeSecond);
    assert.equal(sim.getState().battleHistory.length, 1);
});

test('九项正式奖励的稳定 ID、路线、层数、修正与规则表一致', () => {
    const expected = [
        {
            id: 'reward-ember-kindling',
            routes: ['ember'],
            maxStacks: 2,
            modifiers: ['modifier-reward-ember-kindling'],
            rules: [],
            requiredAny: [],
        },
        {
            id: 'reward-ember-spread',
            routes: ['ember'],
            maxStacks: 1,
            modifiers: [],
            rules: ['ember-death-spread'],
            requiredAny: [],
        },
        {
            id: 'reward-ember-overheat',
            routes: ['ember', 'crystal'],
            maxStacks: 1,
            modifiers: [],
            rules: [],
            requiredAny: ['ember', 'crystal'],
        },
        {
            id: 'reward-symbiosis-thickmoss',
            routes: ['symbiosis'],
            maxStacks: 2,
            modifiers: ['modifier-reward-symbiosis-thickmoss'],
            rules: [],
            requiredAny: [],
        },
        {
            id: 'reward-symbiosis-echo',
            routes: ['symbiosis'],
            maxStacks: 1,
            modifiers: [],
            rules: ['shield-break-heal'],
            requiredAny: [],
        },
        {
            id: 'reward-symbiosis-transmute',
            routes: ['ember', 'symbiosis'],
            maxStacks: 1,
            modifiers: [],
            rules: [],
            requiredAny: ['ember', 'symbiosis'],
        },
        {
            id: 'reward-crystal-prism',
            routes: ['crystal'],
            maxStacks: 2,
            modifiers: ['modifier-reward-crystal-prism'],
            rules: [],
            requiredAny: [],
        },
        {
            id: 'reward-crystal-fracture',
            routes: ['crystal'],
            maxStacks: 1,
            modifiers: [],
            rules: ['stun-break-damage'],
            requiredAny: [],
        },
        {
            id: 'reward-crystal-shell',
            routes: ['symbiosis', 'crystal'],
            maxStacks: 1,
            modifiers: [],
            rules: [],
            requiredAny: ['symbiosis', 'crystal'],
        },
    ];

    assert.equal(V03_CONTENT.rewards.length, expected.length);
    for (const item of expected) {
        const reward = V03_CONTENT.rewards.find((candidate) => candidate.id === item.id);
        assert.ok(reward, item.id);
        assert.deepEqual(reward!.routeTags, item.routes, item.id);
        assert.equal(reward!.maxStacks, item.maxStacks, item.id);
        assert.deepEqual(
            reward!.modifiers.map((modifier) => modifier.id),
            item.modifiers,
            item.id,
        );
        assert.deepEqual(reward!.ruleIds, item.rules, item.id);
        assert.deepEqual(
            [...(reward!.requiredRouteTagsAny ?? [])].sort(),
            [...item.requiredAny].sort(),
            item.id,
        );
    }
});

test('三个正式桥梁奖励通过 chooseReward 进入双路线并激活 cross rule', () => {
    const bridges = [
        {
            rewardId: 'reward-ember-overheat',
            originId: 'origin-ember',
            routeTags: ['ember', 'crystal'],
            crossId: 'cross-thermal-shock',
            ruleId: 'thermal-shock',
        },
        {
            rewardId: 'reward-symbiosis-transmute',
            originId: 'origin-symbiosis',
            routeTags: ['ember', 'symbiosis'],
            crossId: 'cross-ember-shell',
            ruleId: 'ember-shell',
        },
        {
            rewardId: 'reward-crystal-shell',
            originId: 'origin-crystal',
            routeTags: ['symbiosis', 'crystal'],
            crossId: 'cross-crystal-break',
            ruleId: 'crystal-break',
        },
    ];

    for (let bridgeIndex = 0; bridgeIndex < bridges.length; bridgeIndex += 1) {
        const bridge = bridges[bridgeIndex];
        const reward = V03_CONTENT.rewards.find(
            (candidate) => candidate.id === bridge.rewardId,
        )!;
        const content: RunContentPack = {
            ...V03_CONTENT,
            rewards: [reward],
        };
        const sim = new RunSimulation({
            runSeed: 0xe0000000 + bridgeIndex,
            baseAllies: ACTIVE_ALLIES,
            baseEnemies: ENEMIES,
            content,
            allowSyntheticTelemetry: true,
        });
        assert.equal(sim.chooseBuildSeed(bridge.originId).ok, true);
        assert.equal(sim.startBattle().ok, true);
        assert.equal(sim.resolveBattle({ outcome: 'victory' }).ok, true);
        assert.deepEqual(
            pendingIds(sim),
            [bridge.rewardId],
            bridge.rewardId,
        );

        const selected = sim.chooseReward(bridge.rewardId);
        assert.equal(selected.ok, true, selected.error?.message);
        assert.deepEqual(
            [...sim.getState().routeTags].sort(),
            [...bridge.routeTags].sort(),
        );

        const setup = sim.startBattle().value!;
        const crossRule = setup.rules.rules.find(
            (rule) => rule.sourceIds.includes(bridge.crossId),
        );
        assert.ok(crossRule, bridge.crossId);
        assert.equal(crossRule!.definitionId, bridge.ruleId);
        assert.ok(crossRule!.sourceIds.includes(bridge.crossId));
        assert.ok(crossRule!.maxChainDepth > 0);
        assert.ok(crossRule!.maxTriggersPerStep > 0);
        assert.equal(
            setup.rules.budget.maxChainDepth,
            4,
        );
        assert.equal(
            setup.rules.budget.maxTriggersPerStep,
            32,
        );
        assert.equal(setup.actorDefinitions.length, 3);
        for (const actor of setup.actorDefinitions) {
            assert.ok(Number.isFinite(actor.maxHp));
            assert.ok(Number.isFinite(actor.attack));
            assert.ok(Number.isFinite(actor.attackInterval));
        }
    }
});
