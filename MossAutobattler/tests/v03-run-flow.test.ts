import test from 'node:test';
import assert from 'node:assert/strict';

import {
    ACTIVE_ALLIES,
    ARENA_BOUNDS,
    ENEMIES,
} from '../assets/scripts/config/BattleConfig.ts';
import { BattleSimulation } from '../assets/scripts/core/BattleSimulation.ts';
import {
    RunFlowController,
    buildRewardChoiceViewModel,
    describeRewardOfferAvailability,
} from '../assets/scripts/run/RunFlowController.ts';
import type { RewardDefinition } from '../assets/scripts/core/run/RunTypes.ts';
import { V03_CONTENT } from '../assets/scripts/core/run/V03Content.ts';

const ACCEPTANCE_SEED = 0x90000000;
const ACCEPTANCE_REWARDS = [
    'reward-ember-overheat',
    'reward-symbiosis-transmute',
];

function createFlow(
    forceFirstBattleDefeat = false,
    runSeed = ACCEPTANCE_SEED,
): RunFlowController {
    return new RunFlowController({
        runSeed,
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        forceFirstBattleDefeat,
    });
}

function advanceUntilStable(
    flow: RunFlowController,
    maxSteps = 5000,
): number {
    let steps = 0;
    while (flow.getSnapshot().screen === 'battle' && steps < maxSteps) {
        flow.update(1 / 30);
        steps += 1;
    }
    assert.ok(steps < maxSteps, '战斗未在安全步数内结束');
    return steps;
}

function enterFirstBattle(flow: RunFlowController): void {
    assert.equal(flow.selectBuildSeed('origin-ember').ok, true);
    const started = flow.startBattle();
    assert.equal(started.ok, true, started.error?.message);
}

function winBattleAndChoose(
    flow: RunFlowController,
    rewardId: string,
): void {
    advanceUntilStable(flow);
    assert.equal(flow.getSnapshot().screen, 'reward');
    assert.ok(flow.getRewardChoices().some((reward) => reward.id === rewardId));
    assert.equal(flow.selectReward(rewardId).ok, true);
    const committed = flow.commitReward();
    assert.equal(committed.ok, true, committed.error?.message);
}

test('T10 初始未选构筑不能开战，合法选择只创建一场真实 Battle', () => {
    const flow = createFlow();
    assert.equal(flow.getSnapshot().screen, 'build');
    assert.deepEqual(
        flow.getBuildSeeds().map((origin) => origin.id),
        ['origin-ember', 'origin-symbiosis', 'origin-crystal'],
    );
    assert.equal(flow.getSnapshot().selectedBuildSeedId, null);

    const premature = flow.startBattle();
    assert.equal(premature.ok, false);
    assert.equal(flow.getBattle(), null);

    assert.equal(flow.selectBuildSeed('origin-ember').ok, true);
    const started = flow.startBattle();
    assert.equal(started.ok, true, started.error?.message);
    const setup = started.value!;
    const battle = flow.getBattle();
    assert.ok(battle);
    assert.equal(flow.getSnapshot().screen, 'battle');
    assert.equal(flow.getBattleSetup()?.battleSeed, setup.battleSeed);
    assert.equal(battle!.actors.length, setup.actorDefinitions.length + setup.enemyDefinitions.length);
    assert.equal(battle!.getActor('ally-flame')!.attack, setup.actorDefinitions
        .find((actor) => actor.id === 'ally-flame')!.attack);

    const duplicate = flow.startBattle();
    assert.equal(duplicate.ok, false);
    assert.equal(flow.getBattle(), battle);
});

test('T10 unknown build seed 保留结构化原因且首战前重选原子拒绝', () => {
    const flow = createFlow();
    const initial = flow.selectBuildSeed('origin-unknown');
    assert.equal(initial.ok, false);
    assert.equal(initial.error?.code, 'unknown-build-seed');

    assert.equal(flow.selectBuildSeed('origin-ember').ok, true);
    const before = flow.getSnapshot();
    const reselect = flow.selectBuildSeed('origin-unknown');
    assert.equal(reselect.ok, false);
    assert.equal(reselect.error?.code, 'unknown-build-seed');
    assert.deepEqual(flow.getSnapshot(), before);
});

test('T10 reward view model 暴露 max-stacks、前置和互斥原因', () => {
    const baseState = createFlow().getSnapshot().run;
    const maxStacksReward: RewardDefinition = {
        id: 'reward-max-stack',
        title: '满层',
        description: '测试满层',
        rarity: 'common',
        routeTags: ['ember'],
        maxStacks: 1,
        modifiers: [],
        ruleIds: [],
    };
    const prerequisiteReward: RewardDefinition = {
        ...maxStacksReward,
        id: 'reward-prerequisite',
        requiredRewardIds: ['reward-missing'],
    };
    const exclusiveReward: RewardDefinition = {
        ...maxStacksReward,
        id: 'reward-exclusive',
        exclusiveRewardIds: ['reward-blocker'],
    };

    const maxStacks = buildRewardChoiceViewModel(
        maxStacksReward,
        {
            ...baseState,
            rewardCounts: { 'reward-max-stack': 1 },
        },
        true,
    );
    const prerequisite = buildRewardChoiceViewModel(
        prerequisiteReward,
        baseState,
        true,
    );
    const exclusive = buildRewardChoiceViewModel(
        exclusiveReward,
        {
            ...baseState,
            acquiredRewardIds: ['reward-blocker'],
            rewardCounts: { 'reward-blocker': 1 },
        },
        true,
    );

    assert.equal(maxStacks.selectable, false);
    assert.equal(maxStacks.disabledReason, 'max-stacks');
    assert.match(maxStacks.message, /最大层数/);
    assert.equal(prerequisite.selectable, false);
    assert.equal(prerequisite.disabledReason, 'missing-prerequisite');
    assert.match(prerequisite.message, /reward-missing/);
    assert.equal(exclusive.selectable, false);
    assert.equal(exclusive.disabledReason, 'excluded-reward');
    assert.match(exclusive.message, /互斥/);
});

test('T10 reward offer availability 对 0/1/2/3 项给出准确摘要', () => {
    assert.deepEqual(
        [0, 1, 2, 3].map((count) => {
            const view = describeRewardOfferAvailability(count);
            return [view.count, view.insufficient, view.message];
        }),
        [
            [0, true, '可用 0 项 · 可选奖励不足'],
            [1, true, '可用 1 项 · 可选奖励不足'],
            [2, true, '可用 2 项 · 可选奖励不足'],
            [3, false, '可用 3 项'],
        ],
    );
});

test('T10 零合法奖励进入 run-error 诊断且只能重开', () => {
    const flow = new RunFlowController({
        runSeed: ACCEPTANCE_SEED,
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        content: {
            ...V03_CONTENT,
            rewards: [],
        },
    });
    enterFirstBattle(flow);
    advanceUntilStable(flow);

    const state = flow.getSnapshot();
    assert.equal(state.screen, 'error');
    assert.equal(state.run.status, 'error');
    assert.equal(state.run.phase, 'run-error');
    assert.equal(state.run.battleHistory.length, 1);
    assert.equal(state.run.lastError?.code, 'reward-pool-empty');
    assert.deepEqual(flow.getRewardChoiceViews(), []);
    assert.equal(flow.selectReward('reward-ember-kindling').ok, false);
    assert.equal(flow.startBattle().ok, false);
    assert.equal(flow.restart().ok, true);
    assert.equal(flow.getSnapshot().screen, 'build');
});

test('T10 首战开始前允许重选构筑，只使用最终稳定 origin', () => {
    const flow = createFlow();
    assert.equal(flow.selectBuildSeed('origin-ember').ok, true);
    const first = flow.getSnapshot();
    assert.equal(first.run.phase, 'battle-ready');
    assert.equal(first.run.runSeed, ACCEPTANCE_SEED);

    const switched = flow.selectBuildSeed('origin-symbiosis');
    assert.equal(switched.ok, true, switched.error?.message);
    const selected = flow.getSnapshot();
    assert.equal(selected.run.runSeed, first.run.runSeed);
    assert.equal(selected.run.selectedBuildSeedId, 'origin-symbiosis');
    assert.deepEqual(selected.run.routeTags, ['symbiosis']);
    assert.equal(selected.run.encounterIndex, 0);
    assert.deepEqual(selected.run.battleHistory, []);
    assert.equal(selected.battleActive, false);

    const beforeInvalidReselect = flow.getSnapshot();
    const invalidReselect = flow.selectBuildSeed('origin-unknown');
    assert.equal(invalidReselect.ok, false);
    assert.deepEqual(flow.getSnapshot().run, beforeInvalidReselect.run);

    const started = flow.startBattle();
    assert.equal(started.ok, true, started.error?.message);
    const setup = started.value!;
    assert.equal(setup.selectedBuildSeedId, 'origin-symbiosis');
    assert.deepEqual(setup.routeTags, ['symbiosis']);
    assert.ok(setup.actorDefinitions.every(
        (actor) => (actor.passive?.shieldReceivedMultiplier ?? 1) >= 1.15,
    ));

    const rejectedAfterStart = flow.selectBuildSeed('origin-crystal');
    assert.equal(rejectedAfterStart.ok, false);
    assert.equal(flow.getSnapshot().run.selectedBuildSeedId, 'origin-symbiosis');
});

test('T10 Battle 构造失败时原子回滚 battle-ready，不保留半提交状态', () => {
    const flow = new RunFlowController({
        runSeed: ACCEPTANCE_SEED,
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        battleFactory: () => {
            throw new Error('injected battle construction failure');
        },
    });
    assert.equal(flow.selectBuildSeed('origin-ember').ok, true);
    const before = flow.getSnapshot();
    assert.equal(before.screen, 'build');
    assert.equal(before.run.phase, 'battle-ready');

    const started = flow.startBattle();
    assert.equal(started.ok, false);
    assert.equal(started.error?.code, 'battle-construction-failed');
    assert.match(started.error?.message ?? '', /injected battle construction failure/);
    const after = flow.getSnapshot();
    assert.equal(after.screen, 'build');
    assert.equal(after.run.phase, 'battle-ready');
    assert.equal(after.run.status, 'active');
    assert.equal(after.run.battleOutcome, null);
    assert.equal(after.battleActive, false);
    assert.equal(after.currentBattleSeed, before.run.currentBattleSeed);
    assert.equal(flow.getBattle(), null);
    assert.equal(flow.getBattleSetup(), null);
    assert.equal(after.run.lastError, null);
});

test('T10 真实战斗结束后使用 getTelemetry 回交 Run 并生成三项奖励', () => {
    const flow = createFlow();
    enterFirstBattle(flow);
    const setup = flow.getBattleSetup()!;
    const battle = flow.getBattle()!;
    const steps = advanceUntilStable(flow);

    assert.ok(steps > 0);
    assert.equal(flow.getSnapshot().screen, 'reward');
    const state = flow.getSnapshot().run;
    assert.equal(state.phase, 'reward-choice');
    assert.equal(state.battleHistory.length, 1);
    assert.equal(state.battleHistory[0].battleSeed, setup.battleSeed);
    assert.equal(state.battleHistory[0].outcome, 'victory');
    assert.deepEqual(state.battleHistory[0].telemetry, battle.getTelemetry());
    assert.equal(flow.getRewardChoices().length, 3);
    assert.equal(new Set(flow.getRewardChoices().map((reward) => reward.id)).size, 3);
});

test('T10 第二战构造失败时 reward commit 原子保持 reward-choice 与旧战斗', () => {
    let battleConstructionCount = 0;
    const flow = new RunFlowController({
        runSeed: ACCEPTANCE_SEED,
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        battleFactory: (setup) => {
            battleConstructionCount += 1;
            if (battleConstructionCount === 2) {
                throw new Error('injected second battle construction failure');
            }
            return new BattleSimulation(
                [...setup.actorDefinitions, ...setup.enemyDefinitions],
                setup.battleSeed,
                ARENA_BOUNDS,
                setup.rules,
            );
        },
    });
    enterFirstBattle(flow);
    advanceUntilStable(flow);
    assert.equal(flow.getSnapshot().screen, 'reward');
    assert.equal(flow.selectReward(ACCEPTANCE_REWARDS[0]).ok, true);

    const completedBattle = flow.getBattle();
    const completedSetup = flow.getBattleSetup();
    const before = flow.getSnapshot();
    assert.ok(completedBattle);
    assert.ok(completedSetup);
    assert.equal(before.run.phase, 'reward-choice');
    assert.equal(before.selectedRewardId, ACCEPTANCE_REWARDS[0]);

    const failed = flow.commitReward();
    assert.equal(failed.ok, false);
    assert.equal(failed.error?.code, 'battle-construction-failed');
    assert.match(failed.error?.message ?? '', /injected second battle construction failure/);

    assert.deepEqual(flow.getSnapshot(), before);
    assert.equal(flow.getBattle(), completedBattle);
    assert.deepEqual(flow.getBattleSetup(), completedSetup);
    assert.equal(flow.getSnapshot().run.acquiredRewardIds.includes(ACCEPTANCE_REWARDS[0]), false);
    assert.equal(flow.getSnapshot().run.encounterIndex, 0);
    assert.equal(flow.getSnapshot().run.currentBattleSeed, before.run.currentBattleSeed);

    const retried = flow.commitReward();
    assert.equal(retried.ok, true, retried.error?.message);
    assert.equal(flow.getSnapshot().run.phase, 'battle-running');
    assert.equal(flow.getSnapshot().run.encounterIndex, 1);
    assert.deepEqual(
        flow.getSnapshot().run.acquiredRewardIds,
        [ACCEPTANCE_REWARDS[0]],
    );
});

test('T10 奖励提交幂等且第一战后交叉规则进入第二战载荷', () => {
    const flow = createFlow();
    enterFirstBattle(flow);
    advanceUntilStable(flow);
    assert.equal(flow.selectReward(ACCEPTANCE_REWARDS[0]).ok, true);

    const firstCommit = flow.commitReward();
    assert.equal(firstCommit.ok, true, firstCommit.error?.message);
    const battleAfterCommit = flow.getBattle();
    assert.ok(battleAfterCommit);
    assert.equal(flow.getSnapshot().run.phase, 'battle-running');
    assert.equal(flow.getSnapshot().run.encounterIndex, 1);
    assert.deepEqual(
        [...flow.getSnapshot().run.routeTags].sort(),
        ['crystal', 'ember'],
    );
    const ruleIds = flow.getBattleSetup()!.rules.rules.map((rule) => rule.definitionId);
    assert.ok(ruleIds.includes('thermal-shock'));

    const duplicate = flow.commitReward();
    assert.equal(duplicate.ok, false);
    assert.equal(flow.getBattle(), battleAfterCommit);
    assert.equal(flow.getSnapshot().run.encounterIndex, 1);
    assert.deepEqual(flow.getSnapshot().run.acquiredRewardIds, [ACCEPTANCE_REWARDS[0]]);
});

test('T10 两战交叉后进入第三战，三胜总结至少两个真实构筑量化值', () => {
    const flow = createFlow();
    enterFirstBattle(flow);
    winBattleAndChoose(flow, ACCEPTANCE_REWARDS[0]);
    winBattleAndChoose(flow, ACCEPTANCE_REWARDS[1]);

    const thirdSetup = flow.getBattleSetup()!;
    const thirdRuleIds = thirdSetup.rules.rules.map((rule) => rule.definitionId);
    assert.ok(thirdRuleIds.includes('thermal-shock'));
    assert.ok(thirdRuleIds.includes('ember-shell'));
    assert.deepEqual(
        [...flow.getSnapshot().run.routeTags].sort(),
        ['crystal', 'ember', 'symbiosis'],
    );

    advanceUntilStable(flow);
    assert.equal(flow.getSnapshot().screen, 'victory');
    assert.equal(flow.getSnapshot().run.phase, 'run-victory');
    assert.equal(flow.getSnapshot().run.battleHistory.length, 3);

    const summary = flow.getVictorySummary();
    assert.equal(summary.battleOutcomes.length, 3);
    assert.ok(summary.battleOutcomes.every((outcome) => outcome === 'victory'));
    assert.deepEqual(
        summary.acquiredRewards.map((reward) => reward.id),
        ACCEPTANCE_REWARDS,
    );
    assert.ok(summary.acquiredRewards.every((reward) => reward.title.length > 0));
    const positiveMechanisms = summary.mechanisms.filter((entry) => entry.value > 0);
    assert.ok(positiveMechanisms.length >= 2);
    assert.ok(summary.mechanisms.some((entry) => (
        entry.id === 'rule-triggers' && entry.value === 79
    )));
    assert.ok(summary.mechanisms.some((entry) => (
        entry.id === 'rule-damage' && entry.value > 0
    )));
    const ruleDamage = summary.mechanisms.find((entry) => entry.id === 'rule-damage')!;
    assert.ok(ruleDamage.ruleIds.includes('thermal-shock'));
    assert.ok(ruleDamage.sourceIds.length > 0);
    assert.ok(ruleDamage.sourceLabels.length > 0);
    assert.ok(ruleDamage.sourceLabels.some((label) => (
        label.includes('过热') || label.includes('cross-thermal-shock')
    )));
});

test('T10 固定 oracle 将全状态与规则状态贡献拆分归因', () => {
    const flow = createFlow(false, 20261212);
    enterFirstBattle(flow);
    winBattleAndChoose(flow, 'reward-ember-kindling');
    winBattleAndChoose(flow, 'reward-symbiosis-transmute');
    advanceUntilStable(flow);

    const summary = flow.getVictorySummary();
    assert.equal(flow.getSnapshot().screen, 'victory');
    assert.equal(summary.mechanisms.find((entry) => entry.id === 'rule-triggers')?.value, 18);
    const ruleShield = summary.mechanisms.find((entry) => entry.id === 'rule-shield');
    assert.ok(ruleShield);
    assert.ok(Math.abs(ruleShield.value - 0.476) < 1e-9);
    assert.deepEqual(ruleShield.ruleIds, ['ember-shell']);
    assert.deepEqual(ruleShield.sourceIds, ['cross-ember-shell']);

    const allStatuses = summary.mechanisms.find((entry) => entry.id === 'status-applied');
    assert.equal(allStatuses?.value, 56);
    assert.deepEqual(allStatuses?.ruleIds, []);
    assert.deepEqual(allStatuses?.sourceIds, []);

    const ruleStatuses = summary.mechanisms.find((entry) => entry.id === 'rule-status');
    assert.equal(ruleStatuses?.value, 0);
    assert.deepEqual(ruleStatuses?.ruleIds, []);
    assert.deepEqual(ruleStatuses?.sourceIds, []);
    assert.deepEqual(ruleStatuses?.sourceLabels, []);
});

test('T10 rule-status 只累计 triggered burn/stun trace 并保持同源归因', () => {
    const flow = createFlow(false, 1);
    assert.equal(flow.selectBuildSeed('origin-symbiosis').ok, true);
    assert.equal(flow.startBattle().ok, true);
    advanceUntilStable(flow);
    assert.equal(flow.getSnapshot().screen, 'reward');
    assert.equal(flow.selectReward('reward-crystal-shell').ok, true);
    assert.equal(flow.commitReward().ok, true);
    advanceUntilStable(flow);
    assert.equal(flow.getSnapshot().screen, 'reward');

    const ruleStatusTraces = flow.getSnapshot().run.battleHistory.flatMap(
        (record) => record.telemetry.ruleEvents.filter((trace) => (
            trace.outcome === 'triggered'
            && (trace.status === 'burn' || trace.status === 'stun')
        )),
    );
    const expectedRuleIds = [...new Set(ruleStatusTraces.map((trace) => trace.ruleId))];
    const expectedSourceIds = [...new Set(
        ruleStatusTraces.flatMap((trace) => trace.ruleSourceIds),
    )];
    assert.equal(ruleStatusTraces.length, 2);

    const summary = flow.getVictorySummary();
    const ruleStatuses = summary.mechanisms.find((entry) => entry.id === 'rule-status');
    assert.ok(ruleStatuses);
    assert.equal(ruleStatuses.label, '规则状态贡献（灼烧/眩晕）');
    assert.equal(ruleStatuses.value, ruleStatusTraces.length);
    assert.deepEqual(ruleStatuses.ruleIds, expectedRuleIds);
    assert.deepEqual(ruleStatuses.sourceIds, expectedSourceIds);
    assert.deepEqual(ruleStatuses.ruleIds, ['crystal-break']);
    assert.deepEqual(ruleStatuses.sourceIds, ['cross-crystal-break']);
});

test('T10 开发失败夹具进入失败总结且不发奖励', () => {
    const flow = createFlow(true);
    enterFirstBattle(flow);
    advanceUntilStable(flow);

    assert.equal(flow.getSnapshot().screen, 'defeat');
    assert.equal(flow.getSnapshot().run.phase, 'run-defeat');
    assert.equal(flow.getSnapshot().run.battleHistory.length, 1);
    assert.deepEqual(flow.getSnapshot().run.pendingRewardChoices, []);
    assert.deepEqual(flow.getRewardChoices(), []);
});

test('T10 重开清理旧 Run/Battle/选择并生成不同 seed', () => {
    const flow = createFlow();
    enterFirstBattle(flow);
    advanceUntilStable(flow);
    flow.selectReward(ACCEPTANCE_REWARDS[0]);
    flow.commitReward();
    advanceUntilStable(flow);

    const oldBattle = flow.getBattle();
    const oldSeed = flow.getSnapshot().run.runSeed;
    const oldRewards = flow.getSnapshot().run.acquiredRewardIds;
    const restarted = flow.restart();
    assert.equal(restarted.ok, true, restarted.error?.message);
    assert.notEqual(restarted.value, oldSeed);

    const state = flow.getSnapshot();
    assert.equal(state.screen, 'build');
    assert.equal(state.run.runSeed, restarted.value);
    assert.equal(state.run.selectedBuildSeedId, null);
    assert.deepEqual(state.run.acquiredRewardIds, []);
    assert.deepEqual(state.run.pendingRewardChoices, []);
    assert.deepEqual(state.run.battleHistory, []);
    assert.equal(state.selectedRewardId, null);
    assert.equal(flow.getBattle(), null);
    assert.equal(flow.getBattleSetup(), null);
    assert.notDeepEqual(oldRewards, state.run.acquiredRewardIds);
    assert.ok(oldBattle);
    assert.deepEqual(flow.update(1), []);
});

test('T10 重开递增 interaction generation，旧回调令牌必然失配', () => {
    const flow = createFlow();
    const initialGeneration = flow.getInteractionGeneration();
    assert.equal(flow.selectBuildSeed('origin-ember').ok, true);
    const restarted = flow.restart();
    assert.equal(restarted.ok, true);
    const currentGeneration = flow.getInteractionGeneration();
    assert.equal(currentGeneration, initialGeneration + 1);
    assert.notEqual(initialGeneration, currentGeneration);
    assert.equal(flow.getSnapshot().screen, 'build');
    assert.equal(flow.getSnapshot().run.phase, 'choose-build-seed');
});
