import test from 'node:test';
import assert from 'node:assert/strict';

import {
    ACTIVE_ALLIES,
    RESERVE_ALLY,
} from '../assets/scripts/config/BattleConfig.ts';
import {
    applyBattleVictoryHealth,
    applyGoldDelta,
    applyHealthRatio,
    battleGoldReward,
    createInitialAllyHealth,
    validateEventDefinition,
    validateEconomyDefinition,
    validateRestDefinition,
    validateShopDefinition,
} from '../assets/scripts/core/run/RunEconomy.ts';
import { resolveRunLoadout } from '../assets/scripts/core/run/RunModifiers.ts';
import type {
    RunAllyHealth,
} from '../assets/scripts/core/run/RunTypes.ts';
import {
    V03_CONTENT,
    V03_EVENTS,
    V03_RESTS,
    V03_SHOPS,
} from '../assets/scripts/core/run/V03Content.ts';

test('M1 经济定义有限合法且所有价格、掉落与恢复均来自内容', () => {
    assert.deepEqual(validateEconomyDefinition(V03_CONTENT.economy), []);
    const economy = V03_CONTENT.economy;

    assert.ok(economy.initialGold >= 0);
    assert.ok(economy.maxGold >= economy.initialGold);
    assert.ok(economy.rewardRefreshCost > 0);
    assert.ok(economy.rewardSkipGold > 0);
    assert.ok(economy.shopRefreshCost > 0);
    assert.ok(economy.postBattleVictory.reviveHpRatio > 0);
    assert.ok(economy.postBattleVictory.healMaxHpRatio > 0);
    assert.ok(Object.keys(economy.battleGold).length >= 3);
});

test('M1 初始队伍生命完整 JSON 可序列化', () => {
    const combatRoster = [...ACTIVE_ALLIES, RESERVE_ALLY];
    const health = createInitialAllyHealth(combatRoster, V03_CONTENT.economy);
    assert.equal(health.length, combatRoster.length);
    assert.ok(health.some((entry) => entry.actorId === RESERVE_ALLY.id));
    assert.ok(health.every((entry) => entry.hp === entry.maxHp && entry.hp > 0));
    assert.deepEqual(JSON.parse(JSON.stringify(health)), health);
});

test('M1 战斗胜利后存活保血、阵亡 30% 复活且全队再恢复 10% 上限', () => {
    const economy = V03_CONTENT.economy;
    const health: RunAllyHealth[] = [
        { actorId: 'a', hp: 0, maxHp: 100 },
        { actorId: 'b', hp: 50, maxHp: 100 },
        { actorId: 'c', hp: 100, maxHp: 100 },
    ];
    const battleHealth = [
        { actorId: 'a', hp: 0, maxHp: 100, alive: false },
        { actorId: 'b', hp: 50, maxHp: 100, alive: true },
        { actorId: 'c', hp: 100, maxHp: 100, alive: true },
    ];

    const next = applyBattleVictoryHealth(health, battleHealth, economy);
    assert.deepEqual(
        next.map((entry) => [entry.actorId, entry.hp, entry.maxHp]),
        [
            ['a', 40, 100],
            ['b', 60, 100],
            ['c', 100, 100],
        ],
    );
});

test('M1 未参战预备位保留原生命，只应用战后 10% 补给', () => {
    const economy = V03_CONTENT.economy;
    const health: RunAllyHealth[] = [
        { actorId: 'ally-a', hp: 0, maxHp: 100 },
        { actorId: RESERVE_ALLY.id, hp: 50, maxHp: 100 },
    ];
    const battleHealth = [
        { actorId: 'ally-a', hp: 0, maxHp: 100, alive: false },
    ];

    const next = applyBattleVictoryHealth(health, battleHealth, economy);
    assert.deepEqual(next, [
        { actorId: 'ally-a', hp: 40, maxHp: 100 },
        { actorId: RESERVE_ALLY.id, hp: 60, maxHp: 100 },
    ]);
});

test('M1 生命比例恢复与扣除有上限、不会产生负值或非有限值', () => {
    const health: RunAllyHealth[] = [
        { actorId: 'a', hp: 20, maxHp: 100 },
        { actorId: 'b', hp: 80, maxHp: 100 },
    ];
    const economy = V03_CONTENT.economy;

    assert.deepEqual(
        applyHealthRatio(health, 0.5, economy).map((entry) => entry.hp),
        [70, 100],
    );
    assert.deepEqual(
        applyHealthRatio(health, -1, economy).map((entry) => entry.hp),
        [0, 0],
    );
    assert.throws(() => applyHealthRatio(health, Number.NaN, economy));
    assert.throws(() => applyHealthRatio(health, Number.POSITIVE_INFINITY, economy));
});

test('M1 战斗金币按节点类型读取内容且金币增减原子钳制', () => {
    const economy = V03_CONTENT.economy;
    assert.equal(battleGoldReward('battle', economy), economy.battleGold.battle);
    assert.equal(battleGoldReward('elite', economy), economy.battleGold.elite);
    assert.equal(battleGoldReward('boss', economy), economy.battleGold.boss);

    assert.equal(applyGoldDelta(economy.initialGold, 5, economy), economy.initialGold + 5);
    assert.equal(applyGoldDelta(1, -2, economy), null);
    assert.equal(applyGoldDelta(economy.maxGold - 1, 5, economy), economy.maxGold);
    assert.equal(applyGoldDelta(1, Number.NaN, economy), null);
});

test('M1 预备位使用同一 origin/reward/upgrade 修正路径但不占初始上场位', () => {
    const loadout = resolveRunLoadout({
        baseAllies: ACTIVE_ALLIES,
        reserveAlly: RESERVE_ALLY,
        selectedBuildSeedId: 'origin-ember',
        acquiredRewardIds: ['reward-symbiosis-thickmoss'],
        acquiredUpgradeIds: [
            'upgrade-rest-vitality',
            'upgrade-event-spore-edge',
        ],
        content: V03_CONTENT,
    });

    assert.equal(loadout.allies.length, ACTIVE_ALLIES.length);
    assert.ok(loadout.reserveAlly);
    assert.ok(loadout.reserveAlly!.attack > RESERVE_ALLY.attack);
    assert.ok(loadout.reserveAlly!.maxHp > RESERVE_ALLY.maxHp);
    assert.ok(loadout.trace.some((entry) => (
        entry.actorId === RESERVE_ALLY.id
        && entry.sourceId === 'upgrade-event-spore-edge'
    )));
});

test('M1 商店、休整和事件内容在执行交易前拒绝负价与缺失引用', () => {
    const badShop = {
        ...V03_SHOPS[0],
        minOffers: -1,
        maxOffers: 0,
        maxRefreshes: -1,
        priceByRarity: {
            common: -6,
            rare: Number.NaN,
            epic: 1.5,
        },
    };
    assert.ok(validateShopDefinition(badShop).length > 0);

    const badRest = {
        ...V03_RESTS[0],
        healMaxHpRatio: 2,
        upgradePrice: -8,
        upgradeId: 'upgrade-missing',
    };
    assert.ok(validateRestDefinition(badRest, V03_CONTENT.upgrades ?? []).length > 0);

    const badEvent = {
        ...V03_EVENTS[0],
        options: [
            {
                ...V03_EVENTS[0].options[0],
                goldDelta: 1.5,
                healthRatioDelta: Number.POSITIVE_INFINITY,
                rewardId: 'reward-missing',
                upgradeId: 'upgrade-missing',
            },
            ...V03_EVENTS[0].options.slice(1),
        ],
    };
    assert.ok(validateEventDefinition(
        badEvent,
        V03_CONTENT.rewards,
        V03_CONTENT.upgrades ?? [],
    ).length > 0);
});
