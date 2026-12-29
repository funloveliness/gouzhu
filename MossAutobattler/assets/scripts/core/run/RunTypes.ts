import type {
    ActorDefinition,
    BattleOutcome,
    BattleTelemetry,
} from '../BattleTypes';
export type { BattleTelemetry } from '../BattleTypes';

export const RUN_SCHEMA_VERSION = 1;
export const RUN_MAX_ENCOUNTERS = 3;
export const RUN_RULE_MAX_CHAIN_DEPTH = 4;
export const RUN_RULE_MAX_TRIGGERS_PER_STEP = 32;

export type RouteTag = 'ember' | 'symbiosis' | 'crystal';
export type RunMode = 'first-slice' | 'long-run';
export type RunStatus = 'active' | 'victory' | 'defeat' | 'error';
export type RunPhase =
    | 'choose-build-seed'
    | 'map-choice'
    | 'battle-ready'
    | 'battle-running'
    | 'reward-choice'
    | 'shop'
    | 'rest'
    | 'event'
    | 'run-victory'
    | 'run-defeat'
    | 'run-error';
export type RunBattleResult = Exclude<BattleOutcome, 'ongoing'>;
export type RewardRarity = 'common' | 'rare' | 'epic';
export type RunMapNodeKind =
    | 'battle'
    | 'elite'
    | 'shop'
    | 'rest'
    | 'event'
    | 'boss';

export interface RunMapNode {
    id: string;
    layer: number;
    index: number;
    kind: RunMapNodeKind;
    title: string;
    description: string;
    nextNodeIds: string[];
    encounterId?: string;
    shopId?: string;
    restId?: string;
    eventId?: string;
}

export interface RunMapState {
    schemaVersion: 1;
    nodes: RunMapNode[];
    layerCount: number;
    pathLength: number;
    branchLayerCount: number;
    bossNodeId: string;
    visitedNodeIds: string[];
    completedNodeIds: string[];
    currentNodeId: string | null;
    availableNodeIds: string[];
}

export interface RunMapNodePresentation {
    title: string;
    description: string;
}

export interface RunMapTemplate {
    pathLength: number;
    baseKinds: readonly RunMapNodeKind[];
    decisionLayers: readonly number[];
}

export interface RunMapConfig {
    schemaVersion: 1;
    minPathLength: number;
    maxPathLength: number;
    minBranchLayers: number;
    templates: readonly RunMapTemplate[];
    nodePresentation: Readonly<Record<RunMapNodeKind, RunMapNodePresentation>>;
    encounterIds: Readonly<{
        battle: readonly string[];
        elite: readonly string[];
        boss: string;
    }>;
    shopIds: readonly string[];
    restIds: readonly string[];
    eventIds: readonly string[];
}

export interface RunAllyHealth {
    actorId: string;
    hp: number;
    maxHp: number;
}

export interface RunAllyBattleState extends RunAllyHealth {
    alive: boolean;
}

export interface RunResources {
    gold: number;
    maxGold: number;
    totalGoldEarned: number;
    totalGoldSpent: number;
    rewardRefreshCount: number;
}

export interface RunPostBattleVictoryConfig {
    reviveHpRatio: number;
    healMaxHpRatio: number;
}

export interface RunEconomyDefinition {
    schemaVersion: 1;
    initialGold: number;
    maxGold: number;
    rewardRefreshCost: number;
    rewardSkipGold: number;
    shopRefreshCost: number;
    battleGold: Readonly<Record<'battle' | 'elite' | 'boss', number>>;
    postBattleVictory: RunPostBattleVictoryConfig;
}

export interface RunShopDefinition {
    id: string;
    title: string;
    minOffers: number;
    maxOffers: number;
    maxRefreshes: number;
    priceByRarity: Readonly<Record<RewardRarity, number>>;
}

export interface RunShopOffer {
    offerId: string;
    rewardId: string;
    price: number;
}

export interface RunShopState {
    shopId: string;
    offers: RunShopOffer[];
    purchasedOfferIds: string[];
    purchasedRewardIds: string[];
    refreshCount: number;
}

export interface RunUpgradeDefinition {
    id: string;
    title: string;
    description: string;
    modifier: ModifierDefinition;
}

export interface RunRestDefinition {
    id: string;
    title: string;
    healMaxHpRatio: number;
    upgradePrice: number;
    upgradeId: string;
}

export interface RunEventOptionDefinition {
    id: string;
    title: string;
    description: string;
    goldDelta: number;
    healthRatioDelta: number;
    rewardId?: string;
    upgradeId?: string;
}

export interface RunEventDefinition {
    id: string;
    title: string;
    description: string;
    options: readonly RunEventOptionDefinition[];
}

export interface RunEventState {
    eventId: string;
    resolvedOptionId: string | null;
}

export interface ActorSelector {
    team?: 'ally' | 'enemy';
    archetype?: string;
}

export type ModifierOperation =
    | {
        kind: 'add-attack';
        selector: ActorSelector;
        amount: number;
        minimum?: number;
    }
    | {
        kind: 'scale-max-hp';
        selector: ActorSelector;
        multiplier: number;
        minimum: number;
    }
    | {
        kind: 'scale-attack-interval';
        selector: ActorSelector;
        multiplier: number;
        minimum: number;
    }
    | {
        kind: 'add-shield-received';
        selector: ActorSelector;
        amount: number;
    }
    | {
        kind: 'scale-skill-amount';
        selector: ActorSelector;
        skill: 'auto' | 'active' | 'both';
        multiplier: number;
        minimum: number;
    }
    | {
        kind: 'add-burn';
        selector: ActorSelector;
        dpsDelta: number;
        durationDelta: number;
        enableOnHit: boolean;
    }
    | {
        kind: 'add-reflect';
        selector: ActorSelector;
        chance: number;
        damage: number;
    }
    | {
        kind: 'add-active-stun-duration';
        selector: ActorSelector;
        amount: number;
    }
    | {
        kind: 'add-passive-stun-duration';
        selector: ActorSelector;
        amount: number;
    }
    | {
        kind: 'add-starting-shield';
        // 首片仅支持全队友军起始护盾；窄 selector 需要扩展 RuleAction 目标结构后再启用。
        selector: ActorSelector;
        amount: number;
        duration: number;
    };

export interface ModifierDefinition {
    id: string;
    operations: readonly ModifierOperation[];
}

export interface OriginBuildDefinition {
    id: string;
    title: string;
    description: string;
    routeTag: RouteTag;
    accentColor: string;
    modifiers: readonly ModifierDefinition[];
    startingRuleIds: readonly string[];
}

export interface RewardDefinition {
    id: string;
    title: string;
    description: string;
    rarity: RewardRarity;
    routeTags: readonly RouteTag[];
    maxStacks: number;
    requiredRouteTags?: readonly RouteTag[];
    requiredRouteTagsAny?: readonly RouteTag[];
    requiredRewardIds?: readonly string[];
    exclusiveRewardIds?: readonly string[];
    modifiers: readonly ModifierDefinition[];
    ruleIds: readonly string[];
}

export type BattleRuleKind =
    | 'initial-shield'
    | 'ember-death-spread'
    | 'damage-vs-burning-stunned'
    | 'burn-damage-to-shield'
    | 'shield-break-heal'
    | 'shield-break-stun'
    | 'stun-break-damage';

export type BattleRuleEvent =
    | 'battle-start'
    | 'attack-hit'
    | 'damage-applied'
    | 'status-applied'
    | 'status-expired'
    | 'shield-gained'
    | 'shield-broken'
    | 'actor-died';

export type BattleRuleActionTarget =
    | 'source'
    | 'trigger-target'
    | 'nearest-enemy'
    | 'lowest-hp-ally'
    | 'all-allies'
    | 'all-enemies';

export type BattleRuleAction =
    | {
        kind: 'damage';
        target: BattleRuleActionTarget;
        amount: number;
        damageType: 'fixed' | 'multiplier';
        maxTargets?: number;
    }
    | {
        kind: 'amplify-damage';
        target: 'trigger-target';
        multiplier: number;
        oncePerDamageEvent: true;
    }
    | {
        kind: 'add-burn';
        target: BattleRuleActionTarget;
        dps: number;
        duration: number;
        maxTargets?: number;
        selfTriggering: false;
    }
    | {
        kind: 'add-stun';
        target: BattleRuleActionTarget;
        duration: number;
        maxTargets?: number;
    }
    | {
        kind: 'add-shield';
        target: BattleRuleActionTarget;
        amount: number;
        duration: number;
        maxTargets?: number;
    }
    | {
        kind: 'heal';
        target: BattleRuleActionTarget;
        amount: number;
        maxTargets?: number;
    };

export interface BattleRuleDefinition {
    id: string;
    kind: BattleRuleKind;
    event: BattleRuleEvent;
    actions: readonly BattleRuleAction[];
    maxChainDepth: number;
    maxTriggersPerStep: number;
    parameters: Readonly<Record<string, number | string | boolean>>;
}

export interface CrossRuleDefinition {
    id: string;
    requiredRouteTags: readonly [RouteTag, RouteTag];
    ruleId: string;
}

export interface BattleRuleInstance extends BattleRuleDefinition {
    definitionId: string;
    sourceIds: string[];
}

export interface BattleRuleSet {
    schemaVersion: 1;
    rules: BattleRuleInstance[];
    budget: {
        maxChainDepth: number;
        maxTriggersPerStep: number;
    };
}

export interface ModifierTraceEntry {
    sourceId: string;
    modifierId: string;
    operationKind: ModifierOperation['kind'];
    actorId: string;
    field: string;
    before: number | boolean;
    after: number | boolean;
    clamped: boolean;
}

export interface RunLoadout {
    allies: ActorDefinition[];
    reserveAlly: ActorDefinition | null;
    routeTags: RouteTag[];
    rules: BattleRuleSet;
    sourceIds: string[];
    trace: ModifierTraceEntry[];
}

export interface RunBattleSetup {
    encounterIndex: number;
    encounterId: string;
    nodeId?: string;
    nodeKind?: RunMapNodeKind;
    mapPathIndex?: number;
    battleOrdinal?: number;
    battleSeed: number;
    actorDefinitions: ActorDefinition[];
    enemyDefinitions: ActorDefinition[];
    allyCurrentHp?: Record<string, number>;
    reserveActorDefinition?: ActorDefinition;
    reserveCurrentHp?: number;
    rules: BattleRuleSet;
    selectedBuildSeedId: string;
    routeTags: RouteTag[];
    acquiredRewardIds: string[];
}

export interface RunBattleMetrics {
    damageDealt?: number;
    damageTaken?: number;
    shieldGained?: number;
    healingDone?: number;
    statusesApplied?: number;
    ruleTriggers?: number;
    aliveAllies?: number;
    duration?: number;
}

export interface RunBattleRecord {
    encounterIndex: number;
    battleSeed: number;
    nodeId?: string;
    nodeKind?: RunMapNodeKind;
    mapPathIndex?: number;
    battleOrdinal?: number;
    outcome: RunBattleResult;
    metrics: RunBattleMetrics;
    telemetry: BattleTelemetry;
    completedAt: number;
}

export interface RewardOfferItem {
    rewardId: string;
    disabledReason: Exclude<RunErrorCode, 'invalid-phase'> | null;
}

export interface RunStatistics {
    battlesWon: number;
    battlesLost: number;
    rewardsChosen: number;
    totalDamageDealt: number;
    totalShieldGained: number;
    totalRuleTriggers: number;
}

export type RunErrorCode =
    | 'invalid-phase'
    | 'invalid-modifier'
    | 'invalid-content'
    | 'invalid-metrics'
    | 'invalid-telemetry'
    | 'unknown-build-seed'
    | 'unknown-reward'
    | 'reward-not-offered'
    | 'missing-route-tag'
    | 'missing-prerequisite'
    | 'excluded-reward'
    | 'max-stacks'
    | 'reward-pool-empty'
    | 'invalid-battle-outcome'
    | 'battle-not-ready'
    | 'unknown-map-node'
    | 'map-node-not-available'
    | 'node-already-resolved'
    | 'not-enough-gold'
    | 'shop-item-unavailable'
    | 'shop-refresh-limit'
    | 'rest-option-unavailable'
    | 'event-option-unavailable'
    | 'event-already-resolved';

export interface RunError {
    code: RunErrorCode;
    message: string;
}

export class RunContentError extends Error {
    readonly code: 'invalid-modifier' | 'invalid-content';

    constructor(
        code: 'invalid-modifier' | 'invalid-content',
        message: string,
    ) {
        super(message);
        this.name = 'RunContentError';
        this.code = code;
    }
}

export interface RewardEligibility {
    available: boolean;
    reason: Exclude<RunErrorCode, 'invalid-phase'> | null;
    message: string;
}

export interface RunState {
    schemaVersion: 1;
    runMode: RunMode;
    runSeed: number;
    runCode: string;
    status: RunStatus;
    phase: RunPhase;
    encounterIndex: number;
    maxEncounters: number;
    selectedBuildSeedId: string | null;
    routeTags: RouteTag[];
    acquiredRewardIds: string[];
    rewardCounts: Record<string, number>;
    pendingRewardChoices: RewardOfferItem[];
    rewardOfferOrdinal: number;
    battleOutcome: BattleOutcome | null;
    currentBattleSeed: number | null;
    currentBattleActorIds: string[];
    battleHistory: RunBattleRecord[];
    lastSelectedRewardId: string | null;
    lastError: RunError | null;
    statistics: RunStatistics;
    map: RunMapState | null;
    resources: RunResources;
    allyHealth: RunAllyHealth[];
    acquiredUpgradeIds: string[];
    shop: RunShopState | null;
    event: RunEventState | null;
    restResolved: boolean;
}

export interface RunActionResult<T = undefined> {
    ok: boolean;
    state: RunState;
    value?: T;
    error?: RunError;
}

export interface RuleTriggerDecision {
    allowed: boolean;
    reason?:
        | 'rule-not-active'
        | 'chain-depth-exceeded'
        | 'self-trigger-blocked'
        | 'step-budget-exceeded';
    ruleId: string;
    chainDepth: number;
    lastTriggeredRuleId: string | null;
    lastChainDepth: number;
}

export interface RunContentPack {
    origins: readonly OriginBuildDefinition[];
    rewards: readonly RewardDefinition[];
    encounters: readonly EncounterDefinition[];
    rules: Readonly<Record<string, BattleRuleDefinition>>;
    crossRules: readonly CrossRuleDefinition[];
    map?: RunMapConfig;
    economy?: RunEconomyDefinition;
    shops?: readonly RunShopDefinition[];
    rests?: readonly RunRestDefinition[];
    events?: readonly RunEventDefinition[];
    upgrades?: readonly RunUpgradeDefinition[];
    longRunEncounters?: Readonly<Record<string, EncounterDefinition>>;
}

export interface EncounterDefinition {
    id: string;
    title: string;
    enemies: readonly ActorDefinition[];
}

export interface RunSimulationOptions {
    runSeed: number;
    runMode?: RunMode;
    baseAllies: readonly ActorDefinition[];
    baseEnemies: readonly ActorDefinition[];
    content?: RunContentPack;
    // 仅供纯状态机测试；正式 UI/战斗接入必须保持 false 并提供真实 metrics/telemetry。
    allowSyntheticTelemetry?: boolean;
}
