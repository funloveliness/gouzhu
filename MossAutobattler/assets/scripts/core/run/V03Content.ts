import {
    RUN_RULE_MAX_CHAIN_DEPTH,
    RUN_RULE_MAX_TRIGGERS_PER_STEP,
} from './RunTypes.ts';
import { ENEMIES } from '../../config/BattleConfig.ts';
import type { ActorDefinition } from '../BattleTypes';
import type {
    BattleRuleDefinition,
    CrossRuleDefinition,
    EncounterDefinition,
    OriginBuildDefinition,
    RewardDefinition,
    RunContentPack,
    RunEconomyDefinition,
    RunEventDefinition,
    RunMapConfig,
    RunRestDefinition,
    RunShopDefinition,
    RunUpgradeDefinition,
} from './RunTypes';

function scaledEnemies(
    maxHpMultiplier: number,
    attackMultiplier: number,
    moveSpeedMultiplier: number,
): ActorDefinition[] {
    return ENEMIES.map((enemy) => ({
        ...enemy,
        maxHp: Math.max(1, Math.round(enemy.maxHp * maxHpMultiplier)),
        attack: enemy.attack * attackMultiplier,
        moveSpeed: enemy.moveSpeed * moveSpeedMultiplier,
        start: { ...enemy.start },
        autoSkill: enemy.autoSkill ? { ...enemy.autoSkill } : undefined,
        activeSkill: enemy.activeSkill ? { ...enemy.activeSkill } : undefined,
        passive: enemy.passive ? { ...enemy.passive } : undefined,
        behavior: enemy.behavior
            ? {
                movement: { ...enemy.behavior.movement },
                targeting: { ...enemy.behavior.targeting },
                avoidance: { ...enemy.behavior.avoidance },
            }
            : undefined,
    }));
}

export const V03_ENCOUNTERS: readonly EncounterDefinition[] = [
    {
        id: 'encounter-grove-1',
        title: '古树入口',
        enemies: scaledEnemies(1, 1, 1),
    },
    {
        id: 'encounter-grove-2',
        title: '孢子回廊',
        enemies: scaledEnemies(1.08, 1.1, 1.02),
    },
    {
        id: 'encounter-grove-3',
        title: '根系核心',
        enemies: scaledEnemies(1.18, 1.2, 1.04),
    },
];

export const V03_LONG_RUN_ENCOUNTERS: Readonly<Record<string, EncounterDefinition>> = {
    'encounter-grove-1': V03_ENCOUNTERS[0],
    'encounter-grove-2': V03_ENCOUNTERS[1],
    'encounter-grove-3': V03_ENCOUNTERS[2],
    'encounter-elite-1': {
        id: 'encounter-elite-1',
        title: '精英 · 苔甲守卫',
        enemies: scaledEnemies(1.26, 1.16, 1.04),
    },
    'encounter-elite-2': {
        id: 'encounter-elite-2',
        title: '精英 · 孢子猎手',
        enemies: scaledEnemies(1.34, 1.22, 1.05),
    },
    'encounter-boss': {
        id: 'encounter-boss',
        title: 'Boss · 古树根系',
        enemies: scaledEnemies(1.46, 1.32, 1.08),
    },
};

export const V03_MAP_CONFIG: RunMapConfig = {
    schemaVersion: 1,
    minPathLength: 8,
    maxPathLength: 10,
    minBranchLayers: 3,
    templates: [
        {
            pathLength: 8,
            baseKinds: [
                'battle',
                'shop',
                'battle',
                'rest',
                'event',
                'battle',
                'elite',
                'boss',
            ],
            decisionLayers: [1, 2, 5],
        },
        {
            pathLength: 9,
            baseKinds: [
                'battle',
                'shop',
                'battle',
                'rest',
                'event',
                'battle',
                'event',
                'elite',
                'boss',
            ],
            decisionLayers: [1, 2, 5],
        },
        {
            pathLength: 10,
            baseKinds: [
                'battle',
                'shop',
                'battle',
                'rest',
                'event',
                'battle',
                'event',
                'battle',
                'elite',
                'boss',
            ],
            decisionLayers: [1, 2, 5, 7],
        },
    ],
    nodePresentation: {
        battle: { title: '战斗', description: '普通敌群，胜利获得金币与构筑奖励。' },
        elite: { title: '精英', description: '强化敌群，胜利获得更高金币。' },
        shop: { title: '商店', description: '花费金币购买构筑强化，可刷新一次。' },
        rest: { title: '休整', description: '恢复队伍生命，或付费训练。' },
        event: { title: '事件', description: '在可见代价与收益之间选择。' },
        boss: { title: 'Boss', description: '终点战；胜利后完成本局。' },
    },
    encounterIds: {
        battle: [
            'encounter-grove-1',
            'encounter-grove-2',
            'encounter-grove-3',
        ],
        elite: ['encounter-elite-1', 'encounter-elite-2'],
        boss: 'encounter-boss',
    },
    shopIds: ['shop-grove-1', 'shop-grove-2'],
    restIds: ['rest-grove-1', 'rest-grove-2'],
    eventIds: [
        'event-old-well',
        'event-spore-trader',
        'event-crystal-pulse',
    ],
};

export const V03_ECONOMY: RunEconomyDefinition = {
    schemaVersion: 1,
    initialGold: 20,
    maxGold: 200,
    rewardRefreshCost: 2,
    rewardSkipGold: 4,
    shopRefreshCost: 2,
    battleGold: {
        battle: 8,
        elite: 14,
        boss: 20,
    },
    postBattleVictory: {
        reviveHpRatio: 0.3,
        healMaxHpRatio: 0.1,
    },
};

export const V03_UPGRADES: readonly RunUpgradeDefinition[] = [
    {
        id: 'upgrade-rest-vitality',
        title: '根须训练',
        description: '全队最大生命提高 8%。',
        modifier: {
            id: 'modifier-upgrade-rest-vitality',
            operations: [{
                kind: 'scale-max-hp',
                selector: { team: 'ally' },
                multiplier: 1.08,
                minimum: 1,
            }],
        },
    },
    {
        id: 'upgrade-event-spore-edge',
        title: '孢子锋刃',
        description: '全队攻击提高 1。',
        modifier: {
            id: 'modifier-upgrade-event-spore-edge',
            operations: [{
                kind: 'add-attack',
                selector: { team: 'ally' },
                amount: 1,
                minimum: 1,
            }],
        },
    },
];

export const V03_SHOPS: readonly RunShopDefinition[] = [
    {
        id: 'shop-grove-1',
        title: '苔商货摊',
        minOffers: 4,
        maxOffers: 4,
        maxRefreshes: 1,
        priceByRarity: {
            common: 6,
            rare: 9,
            epic: 12,
        },
    },
    {
        id: 'shop-grove-2',
        title: '根脉交换所',
        minOffers: 4,
        maxOffers: 4,
        maxRefreshes: 1,
        priceByRarity: {
            common: 6,
            rare: 9,
            epic: 12,
        },
    },
];

export const V03_RESTS: readonly RunRestDefinition[] = [
    {
        id: 'rest-grove-1',
        title: '苔泉',
        healMaxHpRatio: 0.25,
        upgradePrice: 8,
        upgradeId: 'upgrade-rest-vitality',
    },
    {
        id: 'rest-grove-2',
        title: '根须营地',
        healMaxHpRatio: 0.25,
        upgradePrice: 8,
        upgradeId: 'upgrade-rest-vitality',
    },
];

export const V03_EVENTS: readonly RunEventDefinition[] = [
    {
        id: 'event-old-well',
        title: '古井回声',
        description: '井水带着微弱孢子光。',
        options: [
            {
                id: 'drink',
                title: '饮用井水',
                description: '支付 3 金币，恢复全队 25% 最大生命。',
                goldDelta: -3,
                healthRatioDelta: 0.25,
            },
            {
                id: 'salvage',
                title: '打捞井底',
                description: '获得 8 金币，全队损失 10% 最大生命。',
                goldDelta: 8,
                healthRatioDelta: -0.1,
            },
        ],
    },
    {
        id: 'event-spore-trader',
        title: '孢子行商',
        description: '行商出售一份可直接应用的攻击训练。',
        options: [
            {
                id: 'trade',
                title: '交换训练',
                description: '支付 10 金币，获得一次全队攻击 +1 强化。',
                goldDelta: -10,
                healthRatioDelta: 0,
                upgradeId: 'upgrade-event-spore-edge',
            },
            {
                id: 'decline',
                title: '婉拒',
                description: '不支付资源，也不会获得收益。',
                goldDelta: 0,
                healthRatioDelta: 0,
            },
        ],
    },
    {
        id: 'event-crystal-pulse',
        title: '晶脉脉冲',
        description: '晶光中悬浮着一枚可吸收的棱面。',
        options: [
            {
                id: 'absorb',
                title: '吸收棱面',
                description: '获得「棱面」，全队损失 15% 最大生命。',
                goldDelta: 0,
                healthRatioDelta: -0.15,
                rewardId: 'reward-crystal-prism',
            },
            {
                id: 'ground',
                title: '导入根须',
                description: '获得 5 金币。',
                goldDelta: 5,
                healthRatioDelta: 0,
            },
        ],
    },
];

export const V03_ORIGINS: readonly OriginBuildDefinition[] = [
    {
        id: 'origin-ember',
        title: '余烬',
        description: '以灼烧、死亡扩散和高频触发压低敌方生存。',
        routeTag: 'ember',
        accentColor: '#ff8b5c',
        modifiers: [
            {
                id: 'modifier-origin-ember-burn',
                operations: [{
                    kind: 'add-burn',
                    selector: { team: 'ally' },
                    dpsDelta: 1,
                    durationDelta: 0.5,
                    enableOnHit: true,
                }],
            },
            {
                id: 'modifier-origin-ember-flame',
                operations: [{
                    kind: 'add-attack',
                    selector: { archetype: 'flame' },
                    amount: 1,
                    minimum: 1,
                }],
            },
            {
                id: 'modifier-origin-ember-fragility',
                operations: [{
                    kind: 'scale-max-hp',
                    selector: { team: 'ally' },
                    multiplier: 0.9,
                    minimum: 1,
                }],
            },
        ],
        startingRuleIds: [],
    },
    {
        id: 'origin-symbiosis',
        title: '共生',
        description: '以护盾、持续作战和全队保护换取较低爆发。',
        routeTag: 'symbiosis',
        accentColor: '#69d18f',
        modifiers: [
            {
                id: 'modifier-origin-symbiosis-received',
                operations: [{
                    kind: 'add-shield-received',
                    selector: { team: 'ally' },
                    amount: 0.15,
                }],
            },
            {
                id: 'modifier-origin-symbiosis-moss-skills',
                operations: [{
                    kind: 'scale-skill-amount',
                    selector: { archetype: 'moss' },
                    skill: 'both',
                    multiplier: 1.2,
                    minimum: 0,
                }],
            },
            {
                id: 'modifier-origin-symbiosis-initial-shield',
                operations: [{
                    kind: 'add-starting-shield',
                    selector: { team: 'ally' },
                    amount: 8,
                    duration: 8,
                }],
            },
            {
                id: 'modifier-origin-symbiosis-cost',
                operations: [{
                    kind: 'add-attack',
                    selector: { team: 'ally' },
                    amount: -1,
                    minimum: 1,
                }],
            },
        ],
        startingRuleIds: [],
    },
    {
        id: 'origin-crystal',
        title: '晶脉',
        description: '以眩晕、反击和减伤反制近战威胁。',
        routeTag: 'crystal',
        accentColor: '#70d9ef',
        modifiers: [
            {
                id: 'modifier-origin-crystal-reflect',
                operations: [{
                    kind: 'add-reflect',
                    selector: { archetype: 'crystal' },
                    chance: 0.15,
                    damage: 2,
                }],
            },
            {
                id: 'modifier-origin-crystal-stun',
                operations: [{
                    kind: 'add-active-stun-duration',
                    selector: { team: 'ally' },
                    amount: 0.25,
                }],
            },
            {
                id: 'modifier-origin-crystal-cost',
                operations: [{
                    kind: 'scale-attack-interval',
                    selector: { team: 'ally' },
                    multiplier: 1.08,
                    minimum: 0.08,
                }],
            },
        ],
        startingRuleIds: [],
    },
];

export const V03_REWARDS: readonly RewardDefinition[] = [
    {
        id: 'reward-ember-kindling',
        title: '火种回响',
        description: '全部友军灼烧伤害 +1、持续时间 +0.5 秒。',
        rarity: 'common',
        routeTags: ['ember'],
        maxStacks: 2,
        modifiers: [{
            id: 'modifier-reward-ember-kindling',
            operations: [{
                kind: 'add-burn',
                selector: { team: 'ally' },
                dpsDelta: 1,
                durationDelta: 0.5,
                enableOnHit: true,
            }],
        }],
        ruleIds: [],
    },
    {
        id: 'reward-ember-spread',
        title: '烬火扩散',
        description: '被灼烧的敌人死亡时，向附近最多两名敌人传播有限伤害与灼烧。',
        rarity: 'rare',
        routeTags: ['ember'],
        maxStacks: 1,
        modifiers: [],
        ruleIds: ['ember-death-spread'],
    },
    {
        id: 'reward-ember-overheat',
        title: '过热',
        description: '灼烧且眩晕的目标承受额外伤害，并将构筑转为余烬与晶脉双路线。',
        rarity: 'epic',
        routeTags: ['ember', 'crystal'],
        maxStacks: 1,
        requiredRouteTagsAny: ['ember', 'crystal'],
        modifiers: [],
        ruleIds: [],
    },
    {
        id: 'reward-symbiosis-thickmoss',
        title: '厚苔',
        description: '全部友军最大生命提高 8%。',
        rarity: 'common',
        routeTags: ['symbiosis'],
        maxStacks: 2,
        modifiers: [{
            id: 'modifier-reward-symbiosis-thickmoss',
            operations: [{
                kind: 'scale-max-hp',
                selector: { team: 'ally' },
                multiplier: 1.08,
                minimum: 1,
            }],
        }],
        ruleIds: [],
    },
    {
        id: 'reward-symbiosis-echo',
        title: '破壳回响',
        description: '友军护盾破碎时，为生命比例最低的其他友军恢复 8 点生命。',
        rarity: 'rare',
        routeTags: ['symbiosis'],
        maxStacks: 1,
        modifiers: [],
        ruleIds: ['shield-break-heal'],
    },
    {
        id: 'reward-symbiosis-transmute',
        title: '余烬护壳',
        description: '灼烧伤害的一部分转化为施加者护盾，并将构筑转为余烬与共生双路线。',
        rarity: 'epic',
        routeTags: ['ember', 'symbiosis'],
        maxStacks: 1,
        requiredRouteTagsAny: ['ember', 'symbiosis'],
        modifiers: [],
        ruleIds: [],
    },
    {
        id: 'reward-crystal-prism',
        title: '棱面',
        description: '全部友军近战反弹概率 +10%、反弹伤害 +1。',
        rarity: 'common',
        routeTags: ['crystal'],
        maxStacks: 2,
        modifiers: [{
            id: 'modifier-reward-crystal-prism',
            operations: [{
                kind: 'add-reflect',
                selector: { team: 'ally' },
                chance: 0.1,
                damage: 1,
            }],
        }],
        ruleIds: [],
    },
    {
        id: 'reward-crystal-fracture',
        title: '霜裂',
        description: '目标首次进入眩晕时受到一次晶体伤害，每个眩晕周期最多一次。',
        rarity: 'rare',
        routeTags: ['crystal'],
        maxStacks: 1,
        modifiers: [],
        ruleIds: ['stun-break-damage'],
    },
    {
        id: 'reward-crystal-shell',
        title: '晶壳爆裂',
        description: '友军护盾破碎时眩晕附近敌人，并将构筑转为共生与晶脉双路线。',
        rarity: 'epic',
        routeTags: ['symbiosis', 'crystal'],
        maxStacks: 1,
        requiredRouteTagsAny: ['symbiosis', 'crystal'],
        modifiers: [],
        ruleIds: [],
    },
];

export const V03_BATTLE_RULES: Readonly<Record<string, BattleRuleDefinition>> = {
    'initial-shield': {
        id: 'initial-shield',
        kind: 'initial-shield',
        event: 'battle-start',
        actions: [{
            kind: 'add-shield',
            target: 'all-allies',
            amount: 8,
            duration: 8,
            maxTargets: 8,
        }],
        maxChainDepth: RUN_RULE_MAX_CHAIN_DEPTH,
        maxTriggersPerStep: 8,
        parameters: {
            amount: 8,
            duration: 8,
        },
    },
    'ember-death-spread': {
        id: 'ember-death-spread',
        kind: 'ember-death-spread',
        event: 'actor-died',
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
        maxChainDepth: RUN_RULE_MAX_CHAIN_DEPTH,
        maxTriggersPerStep: 8,
        parameters: {
            radius: 80,
            maxTargets: 2,
            damage: 3,
            burnDps: 3,
            burnDuration: 1,
        },
    },
    'thermal-shock': {
        id: 'thermal-shock',
        kind: 'damage-vs-burning-stunned',
        event: 'damage-applied',
        actions: [{
            kind: 'amplify-damage',
            target: 'trigger-target',
            multiplier: 1.15,
            oncePerDamageEvent: true,
        }],
        maxChainDepth: RUN_RULE_MAX_CHAIN_DEPTH,
        maxTriggersPerStep: 16,
        parameters: {
            bonus: 0.15,
            requiresBurn: true,
            requiresStun: true,
        },
    },
    'ember-shell': {
        id: 'ember-shell',
        kind: 'burn-damage-to-shield',
        event: 'damage-applied',
        actions: [{
            kind: 'add-shield',
            target: 'source',
            amount: 4,
            duration: 6,
        }],
        maxChainDepth: RUN_RULE_MAX_CHAIN_DEPTH,
        maxTriggersPerStep: 8,
        parameters: {
            conversion: 0.2,
            maxShieldPerTrigger: 4,
            cooldownPerActor: 1,
        },
    },
    'shield-break-heal': {
        id: 'shield-break-heal',
        kind: 'shield-break-heal',
        event: 'shield-broken',
        actions: [{
            kind: 'heal',
            target: 'lowest-hp-ally',
            amount: 8,
            maxTargets: 1,
        }],
        maxChainDepth: RUN_RULE_MAX_CHAIN_DEPTH,
        maxTriggersPerStep: 8,
        parameters: {
            heal: 8,
            oncePerShieldCycle: true,
        },
    },
    'crystal-break': {
        id: 'crystal-break',
        kind: 'shield-break-stun',
        event: 'shield-broken',
        actions: [{
            kind: 'add-stun',
            target: 'nearest-enemy',
            duration: 0.4,
            maxTargets: 4,
        }],
        maxChainDepth: RUN_RULE_MAX_CHAIN_DEPTH,
        maxTriggersPerStep: 8,
        parameters: {
            radius: 70,
            duration: 0.4,
            oncePerShieldCycle: true,
        },
    },
    'stun-break-damage': {
        id: 'stun-break-damage',
        kind: 'stun-break-damage',
        event: 'status-applied',
        actions: [{
            kind: 'damage',
            target: 'trigger-target',
            amount: 6,
            damageType: 'fixed',
            maxTargets: 1,
        }],
        maxChainDepth: RUN_RULE_MAX_CHAIN_DEPTH,
        maxTriggersPerStep: 8,
        parameters: {
            damage: 6,
            oncePerStunCycle: true,
        },
    },
};

export const V03_CROSS_RULES: readonly CrossRuleDefinition[] = [
    {
        id: 'cross-thermal-shock',
        requiredRouteTags: ['ember', 'crystal'],
        ruleId: 'thermal-shock',
    },
    {
        id: 'cross-ember-shell',
        requiredRouteTags: ['ember', 'symbiosis'],
        ruleId: 'ember-shell',
    },
    {
        id: 'cross-crystal-break',
        requiredRouteTags: ['symbiosis', 'crystal'],
        ruleId: 'crystal-break',
    },
];

export const V03_CONTENT: RunContentPack = {
    origins: V03_ORIGINS,
    rewards: V03_REWARDS,
    encounters: V03_ENCOUNTERS,
    rules: V03_BATTLE_RULES,
    crossRules: V03_CROSS_RULES,
    map: V03_MAP_CONFIG,
    economy: V03_ECONOMY,
    shops: V03_SHOPS,
    rests: V03_RESTS,
    events: V03_EVENTS,
    upgrades: V03_UPGRADES,
    longRunEncounters: V03_LONG_RUN_ENCOUNTERS,
};
