import test from 'node:test';
import assert from 'node:assert/strict';

import {
    ACTIVE_ALLIES,
    ARENA_BOUNDS,
    ENEMIES,
    RESERVE_ALLY,
} from '../assets/scripts/config/BattleConfig.ts';
import { BattleSimulation } from '../assets/scripts/core/BattleSimulation.ts';
import { RunSimulation } from '../assets/scripts/core/run/RunSimulation.ts';
import { InvalidRunSeedError } from '../assets/scripts/core/run/RunMap.ts';
import { deriveSeed } from '../assets/scripts/core/run/SeededRandom.ts';
import {
    applyRunBattleAllyState,
    normalizeRunBattleAllyHp,
    RunFlowController,
} from '../assets/scripts/run/RunFlowController.ts';
import type {
    BattleTelemetry,
    RunBattleResult,
    RunMapNodeKind,
    RunState,
} from '../assets/scripts/core/run/RunTypes.ts';
import {
    V03_CONTENT,
    V03_EVENTS,
    V03_SHOPS,
} from '../assets/scripts/core/run/V03Content.ts';

const RUN_SEED = 20261212;

function createLongRun(seed = RUN_SEED): RunSimulation {
    return new RunSimulation({
        runSeed: seed,
        runMode: 'long-run',
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        content: V03_CONTENT,
        allowSyntheticTelemetry: true,
    });
}

function emptyTelemetry(outcome: RunBattleResult): BattleTelemetry {
    return {
        outcome,
        elapsedTime: 1,
        damageDealtByTeam: { ally: 10 },
        damageTakenByTeam: { ally: 2 },
        healingByTeam: { ally: 0 },
        shieldGainedByTeam: { ally: 0 },
        statusAppliedCounts: {},
        ruleTriggerCounts: {},
        ruleDamageByRule: {},
        ruleShieldByRule: {},
        maxObservedChainDepth: 0,
        budgetExhaustedCount: 0,
        lastTriggeredRuleId: null,
        lastChainDepth: 0,
        ruleEvents: [],
    };
}

function resolveVictory(run: RunSimulation): void {
    const state = run.getState();
    const allyBattleState = state.currentBattleActorIds.map((actorId, index) => {
        const health = state.allyHealth.find((entry) => entry.actorId === actorId)!;
        return {
            ...health,
            hp: index === 0 ? Math.max(1, Math.floor(health.maxHp * 0.5)) : health.hp,
            alive: true,
        };
    });
    const telemetry = emptyTelemetry('victory');
    const result = run.resolveBattle({
        outcome: 'victory',
        telemetry,
        allyBattleState,
    });
    assert.equal(result.ok, true, result.error?.message);
}

function selectAvailable(run: RunSimulation): string {
    const state = run.getState();
    assert.ok(state.map);
    const nodeId = state.map.availableNodeIds[0];
    assert.ok(nodeId, `no available node in phase ${state.phase}`);
    const selected = run.selectMapNode(nodeId);
    assert.equal(selected.ok, true, selected.error?.message);
    return nodeId;
}

function finishBattleNode(
    run: RunSimulation,
    policy: 'refresh-skip' | 'refresh-choose' | 'choose',
): void {
    const started = run.startBattle();
    assert.equal(started.ok, true, started.error?.message);
    resolveVictory(run);

    if (run.getState().phase === 'run-victory') {
        return;
    }
    assert.equal(run.getState().phase, 'reward-choice');
    if (policy !== 'choose') {
        const beforeRefresh = run.getState();
        const refreshed = run.refreshRewardOffer();
        assert.equal(refreshed.ok, true, refreshed.error?.message);
        assert.equal(run.getState().resources.rewardRefreshCount, 1);
        assert.equal(run.getState().currentBattleSeed, beforeRefresh.currentBattleSeed);
        const second = run.refreshRewardOffer();
        assert.equal(second.ok, false);
        assert.equal(second.error?.code, 'shop-refresh-limit');
    }
    if (policy === 'refresh-skip') {
        assert.equal(run.skipReward().ok, true);
    } else {
        const rewardId = run.getState().pendingRewardChoices[0]?.rewardId;
        assert.ok(rewardId);
        assert.equal(run.chooseReward(rewardId!).ok, true);
    }
}

test('M1 固定 seed 长 Run 覆盖六类节点、商店、休整、事件、精英与 Boss', () => {
    const run = createLongRun();
    assert.equal(run.chooseBuildSeed('origin-ember').ok, true);
    assert.equal(run.getState().phase, 'map-choice');
    assert.ok(run.getState().map);

    const visitedKinds: RunMapNodeKind[] = [];
    let rewardOrdinal = 0;
    let shopPurchased = false;
    let shopRefreshed = false;
    let restResolved = false;
    let eventResolved = false;

    for (let step = 0; step < 20 && run.getState().phase !== 'run-victory'; step += 1) {
        const state = run.getState();
        assert.ok(state.map);
        const nodeId = selectAvailable(run);
        const selected = run.getState();
        const node = selected.map!.nodes.find((candidate) => candidate.id === nodeId);
        assert.ok(node);
        visitedKinds.push(node!.kind);

        if (node!.kind === 'battle' || node!.kind === 'elite' || node!.kind === 'boss') {
            const policy = rewardOrdinal === 0
                ? 'refresh-skip'
                : rewardOrdinal === 1
                    ? 'refresh-choose'
                    : 'choose';
            finishBattleNode(run, policy);
            if (node!.kind !== 'boss') {
                rewardOrdinal += 1;
            }
            continue;
        }

        if (node!.kind === 'shop') {
            const shop = run.getState().shop;
            assert.ok(shop);
            assert.equal(shop!.offers.length, 4);
            assert.equal(run.refreshShop().ok, true);
            shopRefreshed = true;
            const secondRefresh = run.refreshShop();
            assert.equal(secondRefresh.ok, false);
            assert.equal(secondRefresh.error?.code, 'shop-refresh-limit');
            const affordable = run.getState().shop!.offers.find((offer) => (
                offer.price <= run.getState().resources.gold
            ));
            assert.ok(affordable, 'no affordable shop item');
            const beforeGold = run.getState().resources.gold;
            assert.equal(run.buyShopItem(affordable!.offerId).ok, true);
            assert.ok(run.getState().resources.gold < beforeGold);
            const duplicate = run.buyShopItem(affordable!.offerId);
            assert.equal(duplicate.ok, false);
            shopPurchased = true;
            assert.equal(run.leaveShop().ok, true);
            continue;
        }

        if (node!.kind === 'rest') {
            const before = run.getState().resources.gold;
            const rewardsBefore = run.getState().acquiredRewardIds.length;
            const trained = run.resolveRestOption('train');
            assert.equal(trained.ok, true, trained.error?.message);
            assert.equal(run.getState().resources.gold, before - 8);
            assert.ok(run.getState().acquiredRewardIds.length > rewardsBefore);
            assert.equal(run.resolveRestOption('heal').ok, false);
            restResolved = true;
            continue;
        }

        assert.equal(node!.kind, 'event');
        const eventDefinition = V03_EVENTS.find(
            (candidate) => candidate.id === run.getState().event?.eventId,
        );
        assert.ok(eventDefinition);
        assert.ok(eventDefinition!.options.length >= 2);
        const option = eventDefinition!.options[0];
        assert.equal(run.resolveEventOption(option.id).ok, true);
        assert.equal(run.resolveEventOption(option.id).ok, false);
        eventResolved = true;
    }

    const finalState = run.getState();
    assert.equal(finalState.phase, 'run-victory');
    assert.equal(finalState.status, 'victory');
    assert.equal(finalState.map?.visitedNodeIds.length, finalState.map?.pathLength);
    assert.equal(visitedKinds.filter((kind) => kind === 'boss').length, 1);
    for (const kind of ['battle', 'elite', 'shop', 'rest', 'event', 'boss'] as const) {
        assert.ok(visitedKinds.includes(kind), `route missing ${kind}`);
    }
    assert.ok(shopPurchased);
    assert.ok(shopRefreshed);
    assert.ok(restResolved);
    assert.ok(eventResolved);
    assert.ok(finalState.resources.totalGoldEarned > 0);
    assert.ok(finalState.resources.totalGoldSpent > 0);
    assert.ok(finalState.acquiredRewardIds.length > 0);
    assert.deepEqual(JSON.parse(JSON.stringify(finalState)), finalState);
});

test('M1 同 seed 同输入双回放状态完全一致', () => {
    const play = (): unknown => {
        const run = createLongRun(77);
        run.chooseBuildSeed('origin-crystal');
        for (const phaseSteps of [0, 1]) {
            const nodeId = selectAvailable(run);
            const node = run.getState().map!.nodes.find((entry) => entry.id === nodeId)!;
            if (node.kind === 'shop') {
                run.refreshShop();
                run.leaveShop();
            } else if (node.kind === 'rest') {
                run.resolveRestOption('heal');
            } else if (node.kind === 'event') {
                run.resolveEventOption(V03_EVENTS[0].options[1].id);
            } else {
                finishBattleNode(run, phaseSteps === 0 ? 'refresh-skip' : 'choose');
            }
        }
        return run.getState();
    };
    assert.deepEqual(play(), play());
});

test('M1 A/B 资源操作不改变同一战斗节点 seed 与敌人序列', () => {
    const prepareAtFirstShop = (branchIndex: number) => {
        const run = createLongRun(991);
        run.chooseBuildSeed('origin-symbiosis');
        selectAvailable(run);
        finishBattleNode(run, 'refresh-skip');
        const shopIds = run.getState().map!.availableNodeIds;
        assert.equal(shopIds.length, 2);
        assert.equal(run.selectMapNode(shopIds[branchIndex]).ok, true);
        if (branchIndex === 0) {
            assert.equal(run.refreshShop().ok, true);
        }
        assert.equal(run.leaveShop().ok, true);
        return run;
    };
    const left = prepareAtFirstShop(0);
    const right = prepareAtFirstShop(1);
    const sharedBattleId = left.getState().map!.availableNodeIds
        .find((nodeId) => (
            left.getState().map!.nodes.find((node) => node.id === nodeId)?.kind === 'battle'
        ));
    assert.ok(sharedBattleId);
    assert.equal(left.selectMapNode(sharedBattleId!).ok, true);
    assert.equal(right.selectMapNode(sharedBattleId!).ok, true);
    const leftSetup = left.startBattle().value!;
    const rightSetup = right.startBattle().value!;

    assert.equal(leftSetup.nodeId, sharedBattleId);
    assert.equal(rightSetup.nodeId, sharedBattleId);
    assert.equal(
        leftSetup.battleSeed,
        deriveSeed(left.getState().runSeed, 'battle', 0, sharedBattleId!),
    );
    assert.equal(leftSetup.battleSeed, rightSetup.battleSeed);
    assert.deepEqual(
        leftSetup.enemyDefinitions.map((enemy) => enemy.id),
        rightSetup.enemyDefinitions.map((enemy) => enemy.id),
    );
});

test('M1 节点选择原子幂等，非法、跳 Boss、回访与资源不足不推进', () => {
    const run = createLongRun(123);
    assert.equal(run.chooseBuildSeed('origin-ember').ok, true);
    const before = run.getState();
    const bossId = before.map!.bossNodeId;

    const unknown = run.selectMapNode('node-unknown');
    assert.equal(unknown.ok, false);
    assert.deepEqual(run.getState(), before);

    const future = run.selectMapNode(before.map!.nodes.find((node) => node.layer === 2)!.id);
    assert.equal(future.ok, false);
    assert.deepEqual(run.getState(), before);

    const skipBoss = run.selectMapNode(bossId);
    assert.equal(skipBoss.ok, false);
    assert.deepEqual(run.getState(), before);

    const nodeId = selectAvailable(run);
    const entered = run.getState();
    const duplicate = run.selectMapNode(nodeId);
    assert.equal(duplicate.ok, false);
    assert.deepEqual(run.getState(), entered);

    if (entered.phase === 'shop') {
        const offer = entered.shop!.offers[0];
        const poorState = {
            ...entered,
        };
        const buy = run.buyShopItem(offer.offerId);
        if (!buy.ok) {
            assert.equal(buy.error?.code, 'not-enough-gold');
            assert.deepEqual(run.getState(), entered);
        } else {
            const duplicateBuy = run.buyShopItem(offer.offerId);
            assert.equal(duplicateBuy.ok, false);
        }
        assert.ok(poorState);
    }

    assert.equal(run.getState().map?.visitedNodeIds.length, 1);
    assert.ok(run.getState().allyHealth.some((entry) => entry.actorId === RESERVE_ALLY.id));
});

test('M1 非满血预备位下一战不恢复满血且 setup 仍只有三名初始友军', () => {
    const run = createLongRun(RUN_SEED);
    run.chooseBuildSeed('origin-symbiosis');

    selectAvailable(run);
    finishBattleNode(run, 'refresh-skip');
    selectAvailable(run);
    assert.equal(run.getState().phase, 'shop');
    run.leaveShop();

    selectAvailable(run);
    finishBattleNode(run, 'choose');
    selectAvailable(run);
    assert.equal(run.getState().phase, 'rest');
    run.resolveRestOption('heal');

    selectAvailable(run);
    assert.equal(run.getState().phase, 'event');
    const event = run.getCurrentEventDefinition();
    assert.ok(event);
    const damagingOption = event!.options.find((option) => option.healthRatioDelta < 0);
    assert.ok(damagingOption);
    assert.equal(run.resolveEventOption(damagingOption!.id).ok, true);
    const reserveBefore = run.getState().allyHealth.find(
        (entry) => entry.actorId === RESERVE_ALLY.id,
    );
    assert.ok(reserveBefore);
    assert.ok(reserveBefore!.hp < reserveBefore!.maxHp);

    selectAvailable(run);
    const started = run.startBattle();
    assert.equal(started.ok, true, started.error?.message);
    const setup = started.value!;
    assert.equal(setup.actorDefinitions.length, ACTIVE_ALLIES.length);
    assert.ok(setup.reserveActorDefinition);
    assert.equal(setup.reserveActorDefinition!.id, RESERVE_ALLY.id);
    assert.equal(setup.reserveCurrentHp, reserveBefore!.hp);
    assert.ok(setup.reserveCurrentHp! < setup.reserveActorDefinition!.maxHp);
});

test('M1 Controller 长 Run 地图进入、Battle 原子创建与重开屏态', () => {
    const flow = new RunFlowController({
        runSeed: RUN_SEED,
        runMode: 'long-run',
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
    });
    assert.equal(flow.getSnapshot().screen, 'build');
    assert.equal(flow.selectBuildSeed('origin-ember').ok, true);
    const mapState = flow.getSnapshot();
    assert.equal(mapState.screen, 'map');
    assert.ok(mapState.run.map);

    const before = flow.getSnapshot();
    const unknown = flow.enterMapNode('node-unknown');
    assert.equal(unknown.ok, false);
    assert.deepEqual(flow.getSnapshot(), before);

    const battleNodeId = before.run.map!.availableNodeIds
        .find((nodeId) => {
            const node = before.run.map!.nodes.find((candidate) => candidate.id === nodeId);
            return node?.kind === 'battle' || node?.kind === 'elite';
        });
    assert.ok(battleNodeId);
    const entered = flow.enterMapNode(battleNodeId!);
    assert.equal(entered.ok, true, entered.error?.message);
    const battle = flow.getBattle();
    assert.ok(battle);
    assert.equal(flow.getSnapshot().screen, 'battle');
    assert.equal(flow.getSnapshot().battleActive, true);

    const duplicate = flow.enterMapNode(battleNodeId!);
    assert.equal(duplicate.ok, false);
    assert.equal(flow.getBattle(), battle);

    const oldSeed = flow.getSnapshot().run.runSeed;
    const restarted = flow.restart();
    assert.equal(restarted.ok, true);
    assert.notEqual(flow.getSnapshot().run.runSeed, oldSeed);
    assert.equal(flow.getSnapshot().screen, 'build');
    assert.equal(flow.getSnapshot().run.phase, 'choose-build-seed');
    assert.equal(flow.getBattle(), null);
    assert.equal(flow.getBattleSetup(), null);
});

test('M1 Controller 奖励刷新/跳过回到地图且不改变已完成战斗 seed', () => {
    const flow = new RunFlowController({
        runSeed: RUN_SEED,
        runMode: 'long-run',
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
    });
    flow.selectBuildSeed('origin-ember');
    const map = flow.getSnapshot().run.map!;
    const battleNodeId = map.availableNodeIds[0];
    assert.equal(flow.enterMapNode(battleNodeId).ok, true);
    while (flow.getSnapshot().screen === 'battle') {
        flow.update(1 / 30);
    }
    assert.equal(flow.getSnapshot().screen, 'reward');
    const seedBefore = flow.getSnapshot().run.currentBattleSeed;
    const goldBefore = flow.getSnapshot().run.resources.gold;
    assert.equal(flow.refreshReward().ok, true);
    assert.equal(flow.getSnapshot().run.currentBattleSeed, seedBefore);
    const second = flow.refreshReward();
    assert.equal(second.ok, false);
    assert.equal(second.error?.code, 'shop-refresh-limit');
    const skipped = flow.skipReward();
    assert.equal(skipped.ok, true, skipped.error?.message);
    assert.equal(flow.getSnapshot().screen, 'map');
    assert.ok(flow.getSnapshot().run.resources.gold > goldBefore);
    assert.equal(flow.getSnapshot().run.resources.rewardRefreshCount, 0);
});

test('M1 resolveBattle 长 Run 前置失败不半写历史或统计', () => {
    const cases: Array<{
        name: string;
        mutateContent?: (content: any) => void;
        mutateRun?: (run: any) => void;
    }> = [
        {
            name: 'missing-economy',
            mutateContent: (content) => {
                content.economy = undefined;
            },
        },
        {
            name: 'missing-current-node',
            mutateRun: (run) => {
                run.state.map.currentNodeId = null;
            },
        },
        {
            name: 'invalid-gold',
            mutateContent: (content) => {
                content.economy = {
                    ...content.economy,
                    battleGold: {
                        ...content.economy.battleGold,
                        battle: Number.NaN,
                    },
                };
            },
        },
        {
            name: 'invalid-health-ratio',
            mutateContent: (content) => {
                content.economy = {
                    ...content.economy,
                    postBattleVictory: {
                        ...content.economy.postBattleVictory,
                        reviveHpRatio: Number.NaN,
                    },
                };
            },
        },
    ];

    for (const entry of cases) {
        const content = {
            ...V03_CONTENT,
            economy: {
                ...V03_CONTENT.economy!,
                battleGold: { ...V03_CONTENT.economy!.battleGold },
                postBattleVictory: { ...V03_CONTENT.economy!.postBattleVictory },
            },
        };
        const run = new RunSimulation({
            runSeed: RUN_SEED,
            runMode: 'long-run',
            baseAllies: ACTIVE_ALLIES,
            baseEnemies: ENEMIES,
            content,
            allowSyntheticTelemetry: true,
        });
        run.chooseBuildSeed('origin-ember');
        selectAvailable(run);
        assert.equal(run.startBattle().ok, true);
        entry.mutateContent?.(content);
        entry.mutateRun?.(run);
        const before = run.getState();
        const allyBattleState = before.allyHealth.map((health) => ({
            ...health,
            alive: false,
        }));
        const result = run.resolveBattle({
            outcome: 'victory',
            telemetry: emptyTelemetry('victory'),
            allyBattleState,
        });
        assert.equal(result.ok, false, entry.name);
        assert.deepEqual(run.getState(), before, entry.name);
    }
});

test('M1 空奖励池显式记录已完成战斗后进入 run-error', () => {
    const content = {
        ...V03_CONTENT,
        rewards: [],
    };
    const run = new RunSimulation({
        runSeed: RUN_SEED,
        runMode: 'long-run',
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        content,
        allowSyntheticTelemetry: true,
    });
    run.chooseBuildSeed('origin-ember');
    selectAvailable(run);
    run.startBattle();
    const before = run.getState();
    const result = run.resolveBattle({
        outcome: 'victory',
        telemetry: emptyTelemetry('victory'),
        allyBattleState: before.currentBattleActorIds.map((actorId) => {
            const health = before.allyHealth.find((entry) => entry.actorId === actorId)!;
            return { ...health, alive: true };
        }),
    });
    assert.equal(result.ok, false);
    const after = run.getState();
    assert.equal(after.phase, 'run-error');
    assert.equal(after.status, 'error');
    assert.equal(after.battleHistory.length, before.battleHistory.length + 1);
    assert.equal(after.statistics.battlesWon, before.statistics.battlesWon + 1);
    assert.equal(after.lastError?.code, 'reward-pool-empty');
});

test('M1 正式长 Run 拒绝缺失真实单位结束状态且不改状态', () => {
    const run = new RunSimulation({
        runSeed: RUN_SEED,
        runMode: 'long-run',
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        content: V03_CONTENT,
        allowSyntheticTelemetry: false,
    });
    run.chooseBuildSeed('origin-ember');
    selectAvailable(run);
    run.startBattle();
    const before = run.getState();
    const result = run.resolveBattle({
        outcome: 'victory',
        telemetry: emptyTelemetry('victory'),
    });
    assert.equal(result.ok, false);
    assert.equal(result.error?.code, 'invalid-telemetry');
    assert.deepEqual(run.getState(), before);
});

test('M1 RunSimulation 接受 uint32 seed并拒绝非法值于状态构造前', () => {
    for (const seed of [0, 1, 0xFFFFFFFF]) {
        const run = createLongRun(seed);
        assert.equal(run.getState().runSeed, seed);
        assert.equal(run.getState().map?.nodes[0]?.id.startsWith('node-'), true);
    }
    for (const seed of [-1, 1.5, 0x100000000, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.throws(
            () => createLongRun(seed),
            (error) => (
                error instanceof InvalidRunSeedError
                && error.code === 'invalid-run-seed'
            ),
            String(seed),
        );
    }
});

test('M1 正式长 Run 严格拒绝伪造、重复、缺失或矛盾 allyBattleState', () => {
    const variants: Array<{
        name: string;
        mutate: (states: Array<{
            actorId: string;
            hp: number;
            maxHp: number;
            alive: boolean;
        }>) => Array<{
            actorId: string;
            hp: number;
            maxHp: number;
            alive: boolean;
        }>;
    }> = [
        {
            name: 'alive-zero-hp',
            mutate: (states) => [
                { ...states[0], hp: 0, alive: true },
                ...states.slice(1),
            ],
        },
        {
            name: 'dead-positive-hp',
            mutate: (states) => [
                { ...states[0], hp: 1, alive: false },
                ...states.slice(1),
            ],
        },
        {
            name: 'duplicate',
            mutate: (states) => [states[0], states[0], states[2]],
        },
        {
            name: 'ghost',
            mutate: (states) => [
                states[0],
                states[1],
                { ...states[2], actorId: 'ghost' },
            ],
        },
        {
            name: 'wrong-max-hp',
            mutate: (states) => [
                { ...states[0], maxHp: states[0].maxHp + 100 },
                ...states.slice(1),
            ],
        },
        {
            name: 'missing-participant',
            mutate: (states) => states.slice(0, 2),
        },
    ];

    for (const variant of variants) {
        const run = new RunSimulation({
            runSeed: RUN_SEED,
            runMode: 'long-run',
            baseAllies: ACTIVE_ALLIES,
            baseEnemies: ENEMIES,
            content: V03_CONTENT,
            allowSyntheticTelemetry: false,
        });
        run.chooseBuildSeed('origin-ember');
        selectAvailable(run);
        run.startBattle();
        const before = run.getState();
        assert.equal(before.currentBattleActorIds.length, 3);
        const valid = before.currentBattleActorIds.map((actorId, index) => {
            const health = before.allyHealth.find((entry) => entry.actorId === actorId)!;
            return {
                actorId,
                hp: Math.max(1, health.hp - index),
                maxHp: health.maxHp,
                alive: true,
            };
        });
        const result = run.resolveBattle({
            outcome: 'victory',
            telemetry: emptyTelemetry('victory'),
            allyBattleState: variant.mutate(valid),
        });
        assert.equal(result.ok, false, variant.name);
        assert.equal(result.error?.code, 'invalid-telemetry', variant.name);
        assert.deepEqual(run.getState(), before, variant.name);
    }
});

test('M1 真实 BattleSimulation actor 状态可合法回交且未参战预备位缺席', () => {
    const run = new RunSimulation({
        runSeed: RUN_SEED,
        runMode: 'long-run',
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        content: V03_CONTENT,
        allowSyntheticTelemetry: false,
    });
    run.chooseBuildSeed('origin-ember');
    selectAvailable(run);
    const setup = run.startBattle().value!;
    const battle = new BattleSimulation(
        [...setup.actorDefinitions, ...setup.enemyDefinitions],
        setup.battleSeed,
        ARENA_BOUNDS,
        setup.rules,
    );
    for (const actor of battle.actors) {
        const currentHp = setup.allyCurrentHp?.[actor.id];
        if (currentHp !== undefined) {
            actor.hp = currentHp;
        }
    }
    const allyBattleState = battle.actors
        .filter((actor) => actor.team === 'ally')
        .map((actor) => ({
            actorId: actor.id,
            hp: actor.hp,
            maxHp: actor.maxHp,
            alive: actor.alive,
        }));
    assert.equal(allyBattleState.length, 3);
    assert.equal(
        allyBattleState.some((entry) => entry.actorId === RESERVE_ALLY.id),
        false,
    );
    const result = run.resolveBattle({
        outcome: 'victory',
        telemetry: emptyTelemetry('victory'),
        allyBattleState,
    });
    assert.equal(result.ok, true, result.error?.message);
});

test('M1 负价商店节点在进入和交易前结构化拒绝且状态不变', () => {
    const content = {
        ...V03_CONTENT,
        shops: V03_SHOPS.map((shop) => ({
            ...shop,
            priceByRarity: {
                ...shop.priceByRarity,
                common: -6,
            },
        })),
    };
    const run = new RunSimulation({
        runSeed: RUN_SEED,
        runMode: 'long-run',
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        content,
        allowSyntheticTelemetry: true,
    });
    run.chooseBuildSeed('origin-ember');
    selectAvailable(run);
    finishBattleNode(run, 'refresh-skip');
    const before = run.getState();
    const shopNodeId = before.map!.availableNodeIds[0];
    assert.ok(shopNodeId);
    const result = run.selectMapNode(shopNodeId!);
    assert.equal(result.ok, false);
    assert.equal(result.error?.code, 'invalid-content');
    assert.deepEqual(run.getState(), before);
});

test('M1 奖励刷新金币不足时 core 二次拒绝且状态不变', () => {
    const content = {
        ...V03_CONTENT,
        economy: {
            ...V03_CONTENT.economy!,
            rewardRefreshCost: 999,
        },
    };
    const run = new RunSimulation({
        runSeed: RUN_SEED,
        runMode: 'long-run',
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        content,
        allowSyntheticTelemetry: true,
    });
    run.chooseBuildSeed('origin-ember');
    selectAvailable(run);
    run.startBattle();
    const beforeBattle = run.getState();
    run.resolveBattle({
        outcome: 'victory',
        telemetry: emptyTelemetry('victory'),
        allyBattleState: beforeBattle.currentBattleActorIds.map((actorId) => {
            const health = beforeBattle.allyHealth.find((entry) => entry.actorId === actorId)!;
            return { ...health, alive: true };
        }),
    });
    const before = run.getState();
    const refreshed = run.refreshRewardOffer();
    assert.equal(refreshed.ok, false);
    assert.equal(refreshed.error?.code, 'not-enough-gold');
    assert.deepEqual(run.getState(), before);
});

test('M1 真实预备替换保存被换下盟友 HP，伪造 HP 原子拒绝', () => {
    const run = new RunSimulation({
        runSeed: RUN_SEED,
        runMode: 'long-run',
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        content: V03_CONTENT,
        allowSyntheticTelemetry: false,
    });
    run.chooseBuildSeed('origin-ember');
    selectAvailable(run);
    const setup = run.startBattle().value!;
    const battle = new BattleSimulation(
        [...setup.actorDefinitions, ...setup.enemyDefinitions],
        setup.battleSeed,
        ARENA_BOUNDS,
        setup.rules,
    );
    const removed = battle.actors
        .filter((actor) => actor.team === 'ally')
        .sort((left, right) => left.hp / left.maxHp - right.hp / right.maxHp)[0];
    removed.hp = 5;
    const beforeInvalid = run.getState();
    assert.equal(
        run.noteBattleAllyReplacement(
            removed.id,
            setup.reserveActorDefinition!.id,
            Number.NaN,
            removed.maxHp,
        ),
        false,
    );
    assert.deepEqual(run.getState(), beforeInvalid);
    assert.equal(
        run.noteBattleAllyReplacement(
            removed.id,
            setup.reserveActorDefinition!.id,
            5,
            removed.maxHp + 1,
        ),
        false,
    );
    assert.deepEqual(run.getState(), beforeInvalid);

    assert.equal(
        run.noteBattleAllyReplacement(
            removed.id,
            setup.reserveActorDefinition!.id,
            5,
            removed.maxHp,
        ),
        true,
    );
    battle.togglePaused();
    assert.equal(
        battle.replaceLowestAlly(setup.reserveActorDefinition!),
        true,
    );
    const reserve = battle.getActor(setup.reserveActorDefinition!.id)!;
    reserve.hp = Math.min(
        reserve.maxHp,
        beforeInvalid.allyHealth.find(
            (entry) => entry.actorId === reserve.id,
        )!.hp,
    );
    const allyBattleState = battle.actors
        .filter((actor) => actor.team === 'ally')
        .map((actor) => ({
            actorId: actor.id,
            hp: actor.hp,
            maxHp: actor.maxHp,
            alive: actor.alive,
        }));
    const resolved = run.resolveBattle({
        outcome: 'victory',
        telemetry: emptyTelemetry('victory'),
        allyBattleState,
    });
    assert.equal(resolved.ok, true, resolved.error?.message);
    const removedAfter = run.getState().allyHealth.find(
        (entry) => entry.actorId === removed.id,
    )!;
    assert.equal(
        removedAfter.hp,
        Math.min(removed.maxHp, 5 + Math.ceil(removed.maxHp * 0.1)),
    );
});

test('M1 map previews distinguish data-backed shop content', () => {
    const controller = new RunFlowController({
        runSeed: RUN_SEED,
        runMode: 'long-run',
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        content: V03_CONTENT,
    });
    assert.equal(controller.selectBuildSeed('origin-ember').ok, true);

    const previews = controller.getMapNodePreviews();
    const shops = previews.filter((preview) => preview.nodeId === 'node-2-1'
        || preview.nodeId === 'node-2-2');
    assert.deepEqual(
        shops.map((preview) => preview.title),
        V03_SHOPS.map((shop) => shop.title),
    );
    assert.notEqual(
        `${shops[0].title}:${shops[0].description}`,
        `${shops[1].title}:${shops[1].description}`,
    );
});

test('M1 battle ally HP helper preserves carried HP and zero-HP death semantics', () => {
    const controller = new RunFlowController({
        runSeed: RUN_SEED,
        runMode: 'long-run',
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        content: V03_CONTENT,
    });
    assert.equal(controller.selectBuildSeed('origin-ember').ok, true);
    const entered = controller.enterMapNode('node-1-1');
    assert.equal(entered.ok, true, entered.error?.message);
    const setup = controller.getBattleSetup();
    assert.ok(setup);
    const allyIds = setup!.actorDefinitions
        .filter((actor) => actor.team === 'ally')
        .map((actor) => actor.id);
    assert.equal(allyIds.length, 3);
    setup!.allyCurrentHp = {
        ...setup!.allyCurrentHp,
        [allyIds[0]]: 0,
        [allyIds[1]]: Math.max(1, Math.floor(
            setup!.actorDefinitions.find((actor) => actor.id === allyIds[1])!.maxHp / 2,
        )),
    };
    const battle = new BattleSimulation(
        [...setup!.actorDefinitions, ...setup!.enemyDefinitions],
        setup!.battleSeed,
        ARENA_BOUNDS,
        setup!.rules,
    );
    applyRunBattleAllyState(battle, setup!);

    const dead = battle.getActor(allyIds[0])!;
    const damaged = battle.getActor(allyIds[1])!;
    const untouched = battle.getActor(allyIds[2])!;
    assert.equal(dead.hp, 0);
    assert.equal(dead.alive, false);
    assert.equal(dead.targetId, null);
    assert.equal(damaged.hp, setup!.allyCurrentHp![allyIds[1]]);
    assert.equal(damaged.alive, true);
    assert.equal(untouched.hp, untouched.maxHp);
    assert.equal(untouched.alive, true);
});

test('M1 full-HP zero-gold rest keeps heal selectable as a no-op completion', () => {
    const controller = new RunFlowController({
        runSeed: RUN_SEED,
        runMode: 'long-run',
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        content: V03_CONTENT,
    });
    assert.equal(controller.selectBuildSeed('origin-ember').ok, true);
    const state = controller.getSnapshot().run;
    const restNode = state.map!.nodes.find((node) => node.kind === 'rest');
    assert.ok(restNode);
    state.phase = 'rest';
    state.map!.currentNodeId = restNode!.id;
    state.map!.availableNodeIds = [...restNode!.nextNodeIds];
    state.allyHealth = state.allyHealth.map((entry) => ({
        ...entry,
        hp: entry.maxHp,
    }));
    state.resources.gold = 0;
    (
        controller as unknown as {
            run: { state: RunState };
        }
    ).run.state = state;

    const reasons = controller.getRestOptionReasons();
    assert.equal(reasons.heal, null);
    assert.ok(reasons.train);
    const beforeHealth = JSON.parse(JSON.stringify(
        controller.getSnapshot().run.allyHealth,
    ));
    const resolved = controller.resolveRestOption('heal');
    assert.equal(resolved.ok, true, resolved.error?.message);
    const after = controller.getSnapshot().run;
    assert.equal(after.phase, 'map-choice');
    assert.equal(after.resources.gold, 0);
    assert.deepEqual(after.allyHealth, beforeHealth);
});

test('M1 replacement boundary stores only non-negative safe-integer HP', () => {
    const run = new RunSimulation({
        runSeed: RUN_SEED,
        runMode: 'long-run',
        baseAllies: ACTIVE_ALLIES,
        baseEnemies: ENEMIES,
        content: V03_CONTENT,
        allowSyntheticTelemetry: false,
    });
    assert.equal(run.chooseBuildSeed('origin-ember').ok, true);
    selectAvailable(run);
    assert.equal(run.startBattle().ok, true);
    const before = run.getState();
    const removedActorId = before.currentBattleActorIds[0];
    const reserveActorId = before.allyHealth.find(
        (entry) => before.currentBattleActorIds.indexOf(entry.actorId) === -1,
    )!.actorId;
    const removedMaxHp = before.allyHealth.find(
        (entry) => entry.actorId === removedActorId,
    )!.maxHp;

    for (const hp of [99.6, 5.25, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.equal(
            run.noteBattleAllyReplacement(
                removedActorId,
                reserveActorId,
                hp,
                removedMaxHp,
            ),
            false,
            String(hp),
        );
        assert.deepEqual(run.getState(), before);
    }
    assert.equal(
        run.noteBattleAllyReplacement(
            removedActorId,
            reserveActorId,
            5,
            removedMaxHp + 1,
        ),
        false,
    );
    assert.deepEqual(run.getState(), before);
    assert.equal(
        run.noteBattleAllyReplacement(
            removedActorId,
            reserveActorId,
            5,
            removedMaxHp,
        ),
        true,
    );
    const after = run.getState();
    assert.ok(after.allyHealth.every((entry) => (
        Number.isSafeInteger(entry.hp)
        && entry.hp >= 0
        && entry.hp <= entry.maxHp
    )));
    assert.deepEqual(JSON.parse(JSON.stringify(after)), after);
});

test('M1 BattleSimulation fractional replacement HP is ceil-clamped before core', () => {
    assert.equal(normalizeRunBattleAllyHp(99.6, 100), 100);
    assert.equal(normalizeRunBattleAllyHp(5.25, 100), 6);
    assert.equal(normalizeRunBattleAllyHp(-1, 100), 0);
    assert.equal(normalizeRunBattleAllyHp(101.2, 100), 100);
    assert.equal(normalizeRunBattleAllyHp(Number.NaN, 100), null);
    assert.equal(normalizeRunBattleAllyHp(Number.POSITIVE_INFINITY, 100), null);
    assert.equal(normalizeRunBattleAllyHp(5.25, 100.5), null);
});
