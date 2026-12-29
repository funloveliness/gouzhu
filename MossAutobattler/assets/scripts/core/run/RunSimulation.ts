import type { ActorDefinition } from '../BattleTypes';
import {
    SeededRandom,
    deriveSeed,
    seedToCode,
} from './SeededRandom.ts';
import {
    RUN_MAX_ENCOUNTERS,
    RUN_RULE_MAX_CHAIN_DEPTH,
    RUN_SCHEMA_VERSION,
    RunContentError,
} from './RunTypes.ts';
import type {
    BattleTelemetry,
    OriginBuildDefinition,
    RewardDefinition,
    RewardEligibility,
    RewardOfferItem,
    RouteTag,
    RunAllyBattleState,
    RunAllyHealth,
    RunActionResult,
    RunBattleMetrics,
    RunBattleRecord,
    RunBattleResult,
    RunBattleSetup,
    RunContentPack,
    RunErrorCode,
    RunEventDefinition,
    RunEventOptionDefinition,
    RunMapNode,
    RunSimulationOptions,
    RunState,
    RunUpgradeDefinition,
} from './RunTypes';
import { resolveRunLoadout } from './RunModifiers.ts';
import {
    V03_CONTENT,
    V03_ECONOMY,
} from './V03Content.ts';
import { RESERVE_ALLY } from '../../config/BattleConfig.ts';
import {
    applyBattleVictoryHealth,
    applyGoldDelta,
    applyHealthRatio,
    battleGoldReward,
    createInitialAllyHealth,
    createInitialResources,
    totalAllyHealth,
    validateEconomyDefinition,
    validateEventDefinition,
    validateRestDefinition,
    validateShopDefinition,
} from './RunEconomy.ts';
import {
    generateRunMap,
    normalizeRunSeed,
    validateRunMap,
} from './RunMap.ts';
import {
    completeCurrentRunMapNode,
    createRunEventState,
    getRunMapNode,
    rollShopState,
    selectRunMapNode,
} from './RunNodeResolver.ts';

function contains<T>(items: readonly T[], value: T): boolean {
    return items.indexOf(value) >= 0;
}

function cloneJson<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}

function cloneActor(actor: ActorDefinition): ActorDefinition {
    return {
        ...actor,
        start: { ...actor.start },
        autoSkill: actor.autoSkill ? { ...actor.autoSkill } : undefined,
        activeSkill: actor.activeSkill ? { ...actor.activeSkill } : undefined,
        passive: actor.passive ? { ...actor.passive } : undefined,
        behavior: actor.behavior
            ? {
                movement: { ...actor.behavior.movement },
                targeting: { ...actor.behavior.targeting },
                avoidance: { ...actor.behavior.avoidance },
            }
            : undefined,
    };
}

function cloneState(state: RunState): RunState {
    return cloneJson(state);
}

function emptyStatistics(): RunState['statistics'] {
    return {
        battlesWon: 0,
        battlesLost: 0,
        rewardsChosen: 0,
        totalDamageDealt: 0,
        totalShieldGained: 0,
        totalRuleTriggers: 0,
    };
}

function combatRoster(baseAllies: readonly ActorDefinition[]): ActorDefinition[] {
    const result: ActorDefinition[] = [];
    for (const actor of [...baseAllies, RESERVE_ALLY]) {
        if (!result.some((candidate) => candidate.id === actor.id)) {
            result.push(actor);
        }
    }
    return result;
}

function createInitialState(
    runSeed: number,
    runMode: RunState['runMode'],
    content: RunContentPack,
    baseAllies: readonly ActorDefinition[],
): RunState {
    const normalizedSeed = runMode === 'first-slice'
        ? (runSeed >>> 0)
        : normalizeRunSeed(runSeed);
    const economy = content.economy ?? V03_ECONOMY;
    if (runMode === 'long-run' && !content.economy) {
        throw new Error('长 Run 内容缺少 economy 配置');
    }
    const map = runMode === 'long-run'
        ? generateRunMap(normalizedSeed, (() => {
            if (!content.map) {
                throw new Error('长 Run 内容缺少 map 配置');
            }
            return content.map;
        })())
        : null;
    if (map) {
        const issues = validateRunMap(map);
        if (issues.length > 0) {
            throw new Error(`RunMap 非法：${issues.join('; ')}`);
        }
    }
    return {
        schemaVersion: RUN_SCHEMA_VERSION,
        runMode,
        runSeed: normalizedSeed,
        runCode: seedToCode(normalizedSeed),
        status: 'active',
        phase: 'choose-build-seed',
        encounterIndex: 0,
        maxEncounters: map?.pathLength ?? RUN_MAX_ENCOUNTERS,
        selectedBuildSeedId: null,
        routeTags: [],
        acquiredRewardIds: [],
        rewardCounts: {},
        pendingRewardChoices: [],
        rewardOfferOrdinal: 0,
        battleOutcome: null,
        currentBattleSeed: null,
        currentBattleActorIds: [],
        battleHistory: [],
        lastSelectedRewardId: null,
        lastError: null,
        statistics: emptyStatistics(),
        map,
        resources: createInitialResources(economy),
        allyHealth: createInitialAllyHealth(combatRoster(baseAllies), economy),
        acquiredUpgradeIds: [],
        shop: null,
        event: null,
        restResolved: false,
    };
}

function createEmptyTelemetry(
    outcome: RunBattleResult,
    metrics: RunBattleMetrics,
): BattleTelemetry {
    return {
        outcome,
        elapsedTime: metrics.duration ?? 0,
        damageDealtByTeam: {
            ally: metrics.damageDealt ?? 0,
        },
        damageTakenByTeam: {
            ally: metrics.damageTaken ?? 0,
        },
        healingByTeam: {
            ally: metrics.healingDone ?? 0,
        },
        shieldGainedByTeam: {
            ally: metrics.shieldGained ?? 0,
        },
        statusAppliedCounts: {
            applied: metrics.statusesApplied ?? 0,
        },
        ruleTriggerCounts: {
            total: metrics.ruleTriggers ?? 0,
        },
        ruleDamageByRule: {},
        ruleShieldByRule: {},
        maxObservedChainDepth: 0,
        budgetExhaustedCount: 0,
        lastTriggeredRuleId: null,
        lastChainDepth: 0,
        ruleEvents: [],
    };
}

class BattleInputError extends Error {
    readonly code: 'invalid-metrics' | 'invalid-telemetry';

    constructor(
        code: 'invalid-metrics' | 'invalid-telemetry',
        message: string,
    ) {
        super(message);
        this.name = 'BattleInputError';
        this.code = code;
    }
}

function validateNonNegativeFinite(
    value: unknown,
    path: string,
    code: 'invalid-metrics' | 'invalid-telemetry',
): number {
    if (
        typeof value !== 'number'
        || !Number.isFinite(value)
        || value < 0
        || value > Number.MAX_SAFE_INTEGER
    ) {
        throw new BattleInputError(
            code,
            `${path} 必须是不超过安全上限的非负有限数，实际为 ${String(value)}`,
        );
    }
    return value;
}

function validateNonNegativeSafeInteger(
    value: unknown,
    path: string,
    code: 'invalid-metrics' | 'invalid-telemetry',
): number {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        throw new BattleInputError(
            code,
            `${path} 必须是非负安全整数，实际为 ${String(value)}`,
        );
    }
    return value;
}

function safeAdd(
    current: number,
    increment: number,
    path: string,
    integer: boolean,
): number {
    const validatedCurrent = integer
        ? validateNonNegativeSafeInteger(current, `${path}.current`, 'invalid-telemetry')
        : validateNonNegativeFinite(current, `${path}.current`, 'invalid-telemetry');
    const validatedIncrement = integer
        ? validateNonNegativeSafeInteger(
            increment,
            `${path}.increment`,
            'invalid-telemetry',
        )
        : validateNonNegativeFinite(
            increment,
            `${path}.increment`,
            'invalid-telemetry',
        );
    const total = validatedCurrent + validatedIncrement;
    if (
        !Number.isFinite(total)
        || total > Number.MAX_SAFE_INTEGER
        || (integer && !Number.isSafeInteger(total))
    ) {
        throw new BattleInputError(
            'invalid-telemetry',
            `${path} 累加后越过安全上限：${validatedCurrent} + ${validatedIncrement}`,
        );
    }
    return total;
}

function validateOptionalMetrics(metrics: RunBattleMetrics): void {
    const fields: Array<keyof RunBattleMetrics> = [
        'damageDealt',
        'damageTaken',
        'shieldGained',
        'healingDone',
        'statusesApplied',
        'ruleTriggers',
        'aliveAllies',
        'duration',
    ];
    for (const field of fields) {
        const value = metrics[field];
        if (value !== undefined) {
            if (
                field === 'statusesApplied'
                || field === 'ruleTriggers'
                || field === 'aliveAllies'
            ) {
                validateNonNegativeSafeInteger(
                    value,
                    `metrics.${field}`,
                    'invalid-metrics',
                );
            } else {
                validateNonNegativeFinite(value, `metrics.${field}`, 'invalid-metrics');
            }
        }
    }
}

function hasMetricEvidence(metrics: RunBattleMetrics | undefined): boolean {
    if (!metrics) {
        return false;
    }
    const fields: Array<keyof RunBattleMetrics> = [
        'damageDealt',
        'damageTaken',
        'shieldGained',
        'healingDone',
        'statusesApplied',
        'ruleTriggers',
        'aliveAllies',
        'duration',
    ];
    return fields.some((field) => metrics[field] !== undefined);
}

function sumNumberRecord(
    record: Record<string, number>,
    path: string,
    integer: boolean,
): number {
    let total = 0;
    for (const key in record) {
        const value = integer
            ? validateNonNegativeSafeInteger(
                record[key],
                `${path}.${key}`,
                'invalid-telemetry',
            )
            : validateNonNegativeFinite(
                record[key],
                `${path}.${key}`,
                'invalid-telemetry',
            );
        total = safeAdd(
            total,
            value,
            `${path}.sum`,
            integer,
        );
    }
    return total;
}

function validateNumberRecord(
    record: Record<string, number>,
    path: string,
    integer = false,
): void {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
        throw new BattleInputError('invalid-telemetry', `${path} 必须是数字记录`);
    }
    sumNumberRecord(record, path, integer);
}

const ALLOWED_RULE_EVENTS = [
    'battle-start',
    'attack-hit',
    'damage-applied',
    'status-applied',
    'status-expired',
    'shield-gained',
    'shield-broken',
    'actor-died',
] as const;
const ALLOWED_RULE_SKIP_REASONS = [
    'rule-not-active',
    'chain-depth-exceeded',
    'self-trigger-blocked',
    'step-budget-exceeded',
    'cycle-or-cooldown-limit',
    'no-effective-target',
] as const;

function validateRuleEvents(
    ruleEvents: BattleTelemetry['ruleEvents'],
    telemetry: BattleTelemetry,
): void {
    if (!Array.isArray(ruleEvents)) {
        throw new BattleInputError('invalid-telemetry', 'ruleEvents 必须是数组');
    }
    const eventCounts: Record<string, number> = {};
    const ruleDamageByRule: Record<string, number> = {};
    const ruleShieldByRule: Record<string, number> = {};
    let observedMaxChainDepth = 0;
    let lastTriggeredRuleId: string | null = null;
    let lastChainDepth = 0;
    let expectedBudgetCount = 0;
    for (let index = 0; index < ruleEvents.length; index += 1) {
        const entry = ruleEvents[index];
        const path = `ruleEvents[${index}]`;
        if (!entry || typeof entry !== 'object') {
            throw new BattleInputError('invalid-telemetry', `${path} 必须是对象`);
        }
        for (const field of ['ruleId', 'ruleDefinitionId', 'originId'] as const) {
            if (typeof entry[field] !== 'string' || entry[field].trim().length === 0) {
                throw new BattleInputError(
                    'invalid-telemetry',
                    `${path}.${field} 必须是非空字符串`,
                );
            }
        }
        if (
            !Array.isArray(entry.ruleSourceIds)
            || entry.ruleSourceIds.length === 0
            || entry.ruleSourceIds.some((sourceId) => (
                typeof sourceId !== 'string' || sourceId.trim().length === 0
            ))
        ) {
            throw new BattleInputError(
                'invalid-telemetry',
                `${path}.ruleSourceIds 必须是非空字符串数组`,
            );
        }
        if (
            ALLOWED_RULE_EVENTS.indexOf(
                entry.event as typeof ALLOWED_RULE_EVENTS[number],
            ) === -1
        ) {
            throw new BattleInputError(
                'invalid-telemetry',
                `${path}.event 未知：${String(entry.event)}`,
            );
        }
        for (const field of ['sourceActorId', 'targetActorId'] as const) {
            const value = entry[field];
            if (
                value !== undefined
                && (typeof value !== 'string' || value.trim().length === 0)
            ) {
                throw new BattleInputError(
                    'invalid-telemetry',
                    `${path}.${field} 必须是非空字符串`,
                );
            }
        }
        const isDepthLimitAttempt = entry.outcome === 'skipped'
            && entry.skippedReason === 'chain-depth-exceeded'
            && entry.chainDepth === RUN_RULE_MAX_CHAIN_DEPTH + 1;
        if (
            !Number.isSafeInteger(entry.chainDepth)
            || entry.chainDepth < 0
            || (
                entry.chainDepth > RUN_RULE_MAX_CHAIN_DEPTH
                && !isDepthLimitAttempt
            )
        ) {
            throw new BattleInputError(
                'invalid-telemetry',
                `${path}.chainDepth 必须是 0..${RUN_RULE_MAX_CHAIN_DEPTH} 的安全整数`,
            );
        }
        if (entry.outcome !== 'triggered' && entry.outcome !== 'skipped') {
            throw new BattleInputError(
                'invalid-telemetry',
                `${path}.outcome 未知：${String(entry.outcome)}`,
            );
        }
        if (
            entry.outcome === 'triggered'
            && entry.skippedReason !== undefined
        ) {
            throw new BattleInputError(
                'invalid-telemetry',
                `${path}.triggered 不能包含 skippedReason`,
            );
        }
        if (
            entry.outcome === 'skipped'
            && ALLOWED_RULE_SKIP_REASONS.indexOf(
                entry.skippedReason as typeof ALLOWED_RULE_SKIP_REASONS[number],
            ) === -1
        ) {
            throw new BattleInputError(
                'invalid-telemetry',
                `${path}.skippedReason 未知或缺失`,
            );
        }
        if (
            entry.outcome === 'skipped'
            && entry.skippedReason === 'chain-depth-exceeded'
            && entry.chainDepth !== RUN_RULE_MAX_CHAIN_DEPTH + 1
        ) {
            throw new BattleInputError(
                'invalid-telemetry',
                `${path}.chain-depth-exceeded 必须对应 depth ${RUN_RULE_MAX_CHAIN_DEPTH + 1}`,
            );
        }
        if (
            entry.outcome === 'skipped'
            && (
                entry.skippedReason === 'chain-depth-exceeded'
                || entry.skippedReason === 'step-budget-exceeded'
            )
        ) {
            expectedBudgetCount += 1;
        }
        for (const field of ['damage', 'healing', 'shield', 'statusDuration'] as const) {
            const value = entry[field];
            if (value !== undefined) {
                validateNonNegativeFinite(
                    value,
                    `${path}.${field}`,
                    'invalid-telemetry',
                );
                if (entry.outcome === 'skipped' && value > 0) {
                    throw new BattleInputError(
                        'invalid-telemetry',
                        `${path}.skipped 不能包含正 ${field}`,
                    );
                }
            }
        }
        if (
            entry.status !== undefined
            && entry.status !== 'burn'
            && entry.status !== 'stun'
            && entry.status !== 'shield'
        ) {
            throw new BattleInputError(
                'invalid-telemetry',
                `${path}.status 未知：${String(entry.status)}`,
            );
        }
        if (entry.outcome === 'triggered') {
            eventCounts[entry.ruleId] = (eventCounts[entry.ruleId] ?? 0) + 1;
            observedMaxChainDepth = Math.max(
                observedMaxChainDepth,
                entry.chainDepth,
            );
            lastTriggeredRuleId = entry.ruleId;
            lastChainDepth = entry.chainDepth;
            if (entry.damage !== undefined) {
                ruleDamageByRule[entry.ruleId]
                    = (ruleDamageByRule[entry.ruleId] ?? 0) + entry.damage;
            }
            if (entry.shield !== undefined) {
                ruleShieldByRule[entry.ruleId]
                    = (ruleShieldByRule[entry.ruleId] ?? 0) + entry.shield;
            }
        }
    }
    if (telemetry.maxObservedChainDepth !== observedMaxChainDepth) {
        throw new BattleInputError(
            'invalid-telemetry',
            'telemetry.maxObservedChainDepth 与 triggered ruleEvents 不一致',
        );
    }
    if (telemetry.lastTriggeredRuleId !== lastTriggeredRuleId) {
        throw new BattleInputError(
            'invalid-telemetry',
            'telemetry.lastTriggeredRuleId 与 triggered ruleEvents 顺序不一致',
        );
    }
    if (telemetry.lastChainDepth !== lastChainDepth) {
        throw new BattleInputError(
            'invalid-telemetry',
            'telemetry.lastChainDepth 与最后一个 triggered ruleEvent 不一致',
        );
    }
    if (telemetry.budgetExhaustedCount !== expectedBudgetCount) {
        throw new BattleInputError(
            'invalid-telemetry',
            'telemetry.budgetExhaustedCount 与预算 skip ruleEvents 不一致',
        );
    }
    const assertRecordMatches = (
        actual: Record<string, number>,
        expected: Record<string, number>,
        field: string,
    ): void => {
        for (const key of Object.keys(expected)) {
            if (actual[key] !== expected[key]) {
                throw new BattleInputError(
                    'invalid-telemetry',
                    `telemetry.${field}.${key} 与 triggered ruleEvents 不一致`,
                );
            }
        }
        for (const key of Object.keys(actual)) {
            if (!Object.prototype.hasOwnProperty.call(expected, key)) {
                throw new BattleInputError(
                    'invalid-telemetry',
                    `telemetry.${field}.${key} 缺少对应 triggered ruleEvent`,
                );
            }
        }
    };
    assertRecordMatches(
        telemetry.ruleDamageByRule,
        ruleDamageByRule,
        'ruleDamageByRule',
    );
    assertRecordMatches(
        telemetry.ruleShieldByRule,
        ruleShieldByRule,
        'ruleShieldByRule',
    );
    for (const ruleId of Object.keys(telemetry.ruleTriggerCounts)) {
        if ((eventCounts[ruleId] ?? 0) !== telemetry.ruleTriggerCounts[ruleId]) {
            throw new BattleInputError(
                'invalid-telemetry',
                `ruleEvents.${ruleId} 与 ruleTriggerCounts 不一致`,
            );
        }
    }
    for (const ruleId of Object.keys(eventCounts)) {
        if ((telemetry.ruleTriggerCounts[ruleId] ?? 0) !== eventCounts[ruleId]) {
            throw new BattleInputError(
                'invalid-telemetry',
                `ruleEvents.${ruleId} 缺少 ruleTriggerCounts`,
            );
        }
    }
}

function validateTelemetry(
    telemetry: BattleTelemetry,
    outcome: RunBattleResult,
): void {
    if (!telemetry || typeof telemetry !== 'object') {
        throw new BattleInputError('invalid-telemetry', 'telemetry 必须是对象');
    }
    if (telemetry.outcome !== outcome) {
        throw new BattleInputError(
            'invalid-telemetry',
            `telemetry.outcome=${telemetry.outcome} 与战斗结果 ${outcome} 不一致`,
        );
    }

    validateNonNegativeFinite(
        telemetry.elapsedTime,
        'telemetry.elapsedTime',
        'invalid-telemetry',
    );
    validateNumberRecord(telemetry.damageDealtByTeam, 'telemetry.damageDealtByTeam');
    validateNumberRecord(telemetry.damageTakenByTeam, 'telemetry.damageTakenByTeam');
    validateNumberRecord(telemetry.healingByTeam, 'telemetry.healingByTeam');
    validateNumberRecord(telemetry.shieldGainedByTeam, 'telemetry.shieldGainedByTeam');
    validateNumberRecord(
        telemetry.statusAppliedCounts,
        'telemetry.statusAppliedCounts',
        true,
    );
    validateNumberRecord(
        telemetry.ruleTriggerCounts,
        'telemetry.ruleTriggerCounts',
        true,
    );
    validateNumberRecord(telemetry.ruleDamageByRule, 'telemetry.ruleDamageByRule');
    validateNumberRecord(telemetry.ruleShieldByRule, 'telemetry.ruleShieldByRule');
    const maxDepth = validateNonNegativeSafeInteger(
        telemetry.maxObservedChainDepth,
        'telemetry.maxObservedChainDepth',
        'invalid-telemetry',
    );
    validateNonNegativeSafeInteger(
        telemetry.budgetExhaustedCount,
        'telemetry.budgetExhaustedCount',
        'invalid-telemetry',
    );
    const lastDepth = validateNonNegativeSafeInteger(
        telemetry.lastChainDepth,
        'telemetry.lastChainDepth',
        'invalid-telemetry',
    );
    if (maxDepth > RUN_RULE_MAX_CHAIN_DEPTH || lastDepth > RUN_RULE_MAX_CHAIN_DEPTH) {
        throw new BattleInputError(
            'invalid-telemetry',
            `链深不能超过 ${RUN_RULE_MAX_CHAIN_DEPTH}`,
        );
    }
    if (lastDepth > maxDepth) {
        throw new BattleInputError(
            'invalid-telemetry',
            'telemetry.lastChainDepth 不能大于 maxObservedChainDepth',
        );
    }
    if (
        telemetry.lastTriggeredRuleId !== null
        && typeof telemetry.lastTriggeredRuleId !== 'string'
    ) {
        throw new BattleInputError(
            'invalid-telemetry',
            'telemetry.lastTriggeredRuleId 必须是字符串或 null',
        );
    }
    if (telemetry.lastTriggeredRuleId === null && lastDepth !== 0) {
        throw new BattleInputError(
            'invalid-telemetry',
            'lastTriggeredRuleId 为 null 时 lastChainDepth 必须为 0',
        );
    }
    if (
        typeof telemetry.lastTriggeredRuleId === 'string'
        && telemetry.lastTriggeredRuleId.trim().length === 0
    ) {
        throw new BattleInputError(
            'invalid-telemetry',
            'lastTriggeredRuleId 不能为空字符串',
        );
    }
    if (
        typeof telemetry.lastTriggeredRuleId === 'string'
        && (telemetry.ruleTriggerCounts[telemetry.lastTriggeredRuleId] ?? 0) <= 0
    ) {
        throw new BattleInputError(
            'invalid-telemetry',
            'lastTriggeredRuleId 必须在 ruleTriggerCounts 中有正计数',
        );
    }
    validateRuleEvents(telemetry.ruleEvents, telemetry);
}

function deriveMetricsFromTelemetry(
    telemetry: BattleTelemetry,
): RunBattleMetrics {
    return {
        damageDealt: telemetry.damageDealtByTeam.ally ?? 0,
        damageTaken: telemetry.damageTakenByTeam.ally ?? 0,
        shieldGained: telemetry.shieldGainedByTeam.ally ?? 0,
        healingDone: telemetry.healingByTeam.ally ?? 0,
        statusesApplied: sumNumberRecord(
            telemetry.statusAppliedCounts,
            'telemetry.statusAppliedCounts',
            true,
        ),
        ruleTriggers: sumNumberRecord(
            telemetry.ruleTriggerCounts,
            'telemetry.ruleTriggerCounts',
            true,
        ),
        duration: telemetry.elapsedTime,
    };
}

function assertMetricsMatchTelemetry(
    metrics: RunBattleMetrics,
    derived: RunBattleMetrics,
): void {
    const fields: Array<keyof RunBattleMetrics> = [
        'damageDealt',
        'damageTaken',
        'shieldGained',
        'healingDone',
        'statusesApplied',
        'ruleTriggers',
        'duration',
    ];
    for (const field of fields) {
        const supplied = metrics[field];
        if (supplied !== undefined && supplied !== derived[field]) {
            throw new BattleInputError(
                'invalid-telemetry',
                `metrics.${field}=${supplied} 与 telemetry 派生值 ${derived[field]} 不一致`,
            );
        }
    }
}

export function getRewardEligibility(
    reward: RewardDefinition,
    state: RunState,
): RewardEligibility {
    const acquired = new Set(state.acquiredRewardIds);

    if (
        reward.requiredRouteTags
        && !reward.requiredRouteTags.every((tag) => contains(state.routeTags, tag))
    ) {
        return {
            available: false,
            reason: 'missing-route-tag',
            message: `需要路线：${reward.requiredRouteTags.join(' + ')}`,
        };
    }

    if (
        reward.requiredRouteTagsAny
        && reward.requiredRouteTagsAny.length > 0
        && !reward.requiredRouteTagsAny.some((tag) => contains(state.routeTags, tag))
    ) {
        return {
            available: false,
            reason: 'missing-route-tag',
            message: `需要任一路线：${reward.requiredRouteTagsAny.join(' / ')}`,
        };
    }

    const missingPrerequisite = reward.requiredRewardIds?.find(
        (rewardId) => !acquired.has(rewardId),
    );
    if (missingPrerequisite) {
        return {
            available: false,
            reason: 'missing-prerequisite',
            message: `需要先取得：${missingPrerequisite}`,
        };
    }

    const excludedReward = reward.exclusiveRewardIds?.find(
        (rewardId) => acquired.has(rewardId),
    );
    if (excludedReward) {
        return {
            available: false,
            reason: 'excluded-reward',
            message: `与已选奖励互斥：${excludedReward}`,
        };
    }

    if ((state.rewardCounts[reward.id] ?? 0) >= reward.maxStacks) {
        return {
            available: false,
            reason: 'max-stacks',
            message: `已达到最大层数 ${reward.maxStacks}`,
        };
    }

    return {
        available: true,
        reason: null,
        message: '可选',
    };
}

function takeUnique(
    target: RewardDefinition[],
    source: readonly RewardDefinition[],
    count: number,
): void {
    for (const reward of source) {
        if (target.length >= count) {
            return;
        }
        if (!target.some((existing) => existing.id === reward.id)) {
            target.push(reward);
        }
    }
}

function createRewardOffers(
    state: RunState,
    content: RunContentPack,
    refreshOrdinal = 0,
): RewardOfferItem[] {
    const available = content.rewards.filter(
        (reward) => getRewardEligibility(reward, state).available,
    );
    if (available.length === 0) {
        return [];
    }

    const rng = new SeededRandom(deriveSeed(
        state.runSeed,
        refreshOrdinal > 0 ? 'reward-refresh' : 'reward',
        state.encounterIndex,
        refreshOrdinal > 0
            ? `offer-${state.rewardOfferOrdinal}|refresh-${refreshOrdinal}`
            : `offer-${state.rewardOfferOrdinal}`,
    ));
    const primaryRoute = state.routeTags[0];
    const currentRouteRewards = rng.shuffle(available.filter((reward) => (
        primaryRoute ? contains(reward.routeTags, primaryRoute) : false
    )));
    const transitionRewards = rng.shuffle(available.filter((reward) => (
        primaryRoute ? !contains(reward.routeTags, primaryRoute) : true
    )));
    const crossRouteRewards = currentRouteRewards.filter(
        (reward) => reward.routeTags.length > 1,
    );
    const focusedRouteRewards = currentRouteRewards.filter(
        (reward) => reward.routeTags.length === 1,
    );
    const selected: RewardDefinition[] = [];

    if (state.rewardOfferOrdinal === 0) {
        takeUnique(selected, currentRouteRewards, 2);
        takeUnique(selected, transitionRewards, 3);
    } else {
        takeUnique(selected, crossRouteRewards, 1);
        takeUnique(selected, focusedRouteRewards, 2);
        takeUnique(selected, currentRouteRewards, 2);
        takeUnique(selected, transitionRewards, 3);
    }
    takeUnique(selected, rng.shuffle(available), 3);

    return selected.map((reward) => ({
        rewardId: reward.id,
        disabledReason: null,
    }));
}

function mergeRouteTags(
    existing: readonly RouteTag[],
    additions: readonly RouteTag[],
): RouteTag[] {
    const result = [...existing];
    for (const tag of additions) {
        if (!contains(result, tag)) {
            result.push(tag);
        }
    }
    return result;
}

export class RunSimulation {
    private readonly content: RunContentPack;
    private readonly baseAllies: readonly ActorDefinition[];
    private readonly baseEnemies: readonly ActorDefinition[];
    private readonly runMode: RunState['runMode'];
    private readonly allowSyntheticTelemetry: boolean;
    private state: RunState;

    constructor(options: RunSimulationOptions) {
        this.content = options.content ?? V03_CONTENT;
        this.baseAllies = options.baseAllies;
        this.baseEnemies = options.baseEnemies;
        this.runMode = options.runMode ?? 'first-slice';
        this.allowSyntheticTelemetry = options.allowSyntheticTelemetry === true;
        this.state = createInitialState(
            options.runSeed,
            this.runMode,
            this.content,
            this.baseAllies,
        );
    }

    getState(): RunState {
        return cloneState(this.state);
    }

    clone(): RunSimulation {
        const copy = new RunSimulation({
            runSeed: this.state.runSeed,
            runMode: this.runMode,
            baseAllies: this.baseAllies,
            baseEnemies: this.baseEnemies,
            content: this.content,
            allowSyntheticTelemetry: this.allowSyntheticTelemetry,
        });
        copy.state = cloneState(this.state);
        return copy;
    }

    getBuildSeedChoices(): readonly OriginBuildDefinition[] {
        return this.content.origins.map((origin) => cloneJson(origin));
    }

    getPendingRewardChoices(): RewardDefinition[] {
        return this.state.pendingRewardChoices.map((offer) => {
            const reward = this.content.rewards.find(
                (candidate) => candidate.id === offer.rewardId,
            );
            if (!reward) {
                throw new Error(`当前 offer 引用了不存在的奖励：${offer.rewardId}`);
            }
            return cloneJson(reward);
        });
    }

    chooseBuildSeed(buildSeedId: string): RunActionResult {
        if (this.state.phase !== 'choose-build-seed') {
            return this.failure('invalid-phase', '当前阶段不能选择构筑种子');
        }
        const origin = this.content.origins.find((candidate) => candidate.id === buildSeedId);
        if (!origin) {
            return this.failure('unknown-build-seed', `未知构筑种子：${buildSeedId}`);
        }

        this.state.selectedBuildSeedId = origin.id;
        this.state.routeTags = [origin.routeTag];
        if (this.runMode === 'long-run') {
            this.state.phase = 'map-choice';
            this.state.currentBattleSeed = null;
        } else {
            this.state.phase = 'battle-ready';
            this.state.currentBattleSeed = deriveSeed(
                this.state.runSeed,
                'battle',
                this.state.encounterIndex,
                'first-slice',
            );
        }
        return this.success();
    }

    startBattle(): RunActionResult<RunBattleSetup> {
        if (this.state.phase !== 'battle-ready') {
            return this.failure('invalid-phase', '当前阶段不能开始战斗');
        }
        if (!this.state.selectedBuildSeedId) {
            return this.failure('invalid-phase', '尚未选择构筑种子');
        }

        let loadout;
        try {
            loadout = resolveRunLoadout({
                baseAllies: this.baseAllies,
                reserveAlly: RESERVE_ALLY,
                selectedBuildSeedId: this.state.selectedBuildSeedId,
                acquiredRewardIds: this.state.acquiredRewardIds,
                acquiredUpgradeIds: this.state.acquiredUpgradeIds,
                content: this.content,
            });
        } catch (error) {
            if (error instanceof RunContentError) {
                return this.failure(error.code, error.message);
            }
            return this.failure(
                'invalid-content',
                error instanceof Error ? error.message : String(error),
            );
        }
        const currentNode = this.runMode === 'long-run' && this.state.map?.currentNodeId
            ? getRunMapNode(this.state.map, this.state.map.currentNodeId)
            : null;
        if (this.runMode === 'long-run' && !currentNode) {
            return this.failure('map-node-not-available', '长 Run 缺少当前战斗节点');
        }
        const battleSeed = this.state.currentBattleSeed ?? deriveSeed(
            this.state.runSeed,
            'battle',
            this.runMode === 'long-run' ? 0 : this.state.encounterIndex,
            currentNode?.id ?? 'first-slice',
        );
        const encounter = currentNode
            ? this.content.longRunEncounters?.[currentNode.encounterId ?? '']
            : this.content.encounters[this.state.encounterIndex];
        const enemyDefinitions = encounter
            ? encounter.enemies.map(cloneActor)
            : this.baseEnemies.map(cloneActor);
        const allyCurrentHp: Record<string, number> = {};
        for (const actor of loadout.allies) {
            const health = this.state.allyHealth.find(
                (entry) => entry.actorId === actor.id,
            );
            if (!health) {
                continue;
            }
            const scaledHp = health.maxHp === actor.maxHp
                ? health.hp
                : Math.ceil((health.hp / health.maxHp) * actor.maxHp);
            allyCurrentHp[actor.id] = Math.max(0, Math.min(actor.maxHp, scaledHp));
        }
        const reserveHealth = loadout.reserveAlly
            ? this.state.allyHealth.find(
                (entry) => entry.actorId === loadout.reserveAlly!.id,
            )
            : undefined;
        const reserveCurrentHp = reserveHealth && loadout.reserveAlly
            ? Math.max(
                0,
                Math.min(
                    loadout.reserveAlly.maxHp,
                    reserveHealth.maxHp === loadout.reserveAlly.maxHp
                        ? reserveHealth.hp
                        : Math.ceil(
                            (reserveHealth.hp / reserveHealth.maxHp)
                            * loadout.reserveAlly.maxHp,
                        ),
                ),
            )
            : undefined;
        this.state.allyHealth = this.state.allyHealth.map((entry) => {
            const active = loadout.allies.find((actor) => actor.id === entry.actorId);
            if (active) {
                return {
                    actorId: entry.actorId,
                    hp: allyCurrentHp[entry.actorId] ?? 0,
                    maxHp: active.maxHp,
                };
            }
            if (loadout.reserveAlly?.id === entry.actorId) {
                return {
                    actorId: entry.actorId,
                    hp: reserveCurrentHp ?? 0,
                    maxHp: loadout.reserveAlly.maxHp,
                };
            }
            return entry;
        });
        this.state.currentBattleActorIds = loadout.allies.map((actor) => actor.id);
        const setup: RunBattleSetup = {
            encounterIndex: this.runMode === 'long-run'
                ? this.state.battleHistory.length
                : this.state.encounterIndex,
            encounterId: encounter?.id ?? `fallback-encounter-${this.state.encounterIndex + 1}`,
            nodeId: currentNode?.id,
            nodeKind: currentNode?.kind,
            mapPathIndex: currentNode?.layer,
            battleOrdinal: this.runMode === 'long-run'
                ? this.state.battleHistory.length
                : undefined,
            battleSeed,
            actorDefinitions: loadout.allies,
            enemyDefinitions,
            allyCurrentHp: this.runMode === 'long-run' ? allyCurrentHp : undefined,
            reserveActorDefinition: loadout.reserveAlly ?? undefined,
            reserveCurrentHp,
            rules: loadout.rules,
            selectedBuildSeedId: this.state.selectedBuildSeedId,
            routeTags: [...loadout.routeTags],
            acquiredRewardIds: [...this.state.acquiredRewardIds],
        };

        this.state.currentBattleSeed = battleSeed;
        this.state.battleOutcome = 'ongoing';
        this.state.phase = 'battle-running';
        return this.success(setup);
    }

    resolveBattle(input: {
        outcome: RunBattleResult;
        metrics?: RunBattleMetrics;
        telemetry?: BattleTelemetry;
        allyBattleState?: readonly RunAllyBattleState[];
    }): RunActionResult<RunBattleRecord> {
        if (this.state.phase !== 'battle-running') {
            return this.failure('invalid-phase', '当前阶段不能提交战斗结果');
        }
        if (!contains(['victory', 'defeat', 'draw'] as const, input.outcome)) {
            return this.failure('invalid-battle-outcome', `非法战斗结果：${input.outcome}`);
        }
        if (
            !this.allowSyntheticTelemetry
            && input.telemetry === undefined
            && !hasMetricEvidence(input.metrics)
        ) {
            return this.failure(
                'invalid-telemetry',
                '正式战斗结果必须提供 metrics 或 telemetry；合成遥测仅供显式测试模式',
            );
        }

        let metrics: RunBattleMetrics;
        let telemetry: BattleTelemetry;
        let allyBattleState: RunAllyBattleState[] | undefined;
        try {
            if (
                input.metrics !== undefined
                && (!input.metrics || typeof input.metrics !== 'object' || Array.isArray(input.metrics))
            ) {
                throw new BattleInputError('invalid-metrics', 'metrics 必须是对象');
            }
            if (input.metrics) {
                validateOptionalMetrics(input.metrics);
            }
            if (
                input.telemetry !== undefined
                && (!input.telemetry || typeof input.telemetry !== 'object')
            ) {
                throw new BattleInputError('invalid-telemetry', 'telemetry 必须是对象');
            }
            if (input.telemetry) {
                validateTelemetry(input.telemetry, input.outcome);
                const derived = deriveMetricsFromTelemetry(input.telemetry);
                if (input.metrics) {
                    assertMetricsMatchTelemetry(input.metrics, derived);
                }
                metrics = {
                    ...derived,
                    aliveAllies: input.metrics?.aliveAllies,
                };
                telemetry = cloneJson(input.telemetry);
            } else {
                metrics = input.metrics
                    ? cloneJson(input.metrics)
                    : {
                        damageDealt: 0,
                        damageTaken: 0,
                        shieldGained: 0,
                        healingDone: 0,
                        statusesApplied: 0,
                        ruleTriggers: 0,
                        aliveAllies: 0,
                        duration: 0,
                    };
                telemetry = createEmptyTelemetry(input.outcome, metrics);
            }
            if (input.allyBattleState !== undefined) {
                if (!Array.isArray(input.allyBattleState)) {
                    throw new BattleInputError(
                        'invalid-metrics',
                        'allyBattleState 必须是数组',
                    );
                }
                allyBattleState = input.allyBattleState.map((entry, index) => {
                    if (
                        !entry
                        || typeof entry.actorId !== 'string'
                        || entry.actorId.trim().length === 0
                        || typeof entry.alive !== 'boolean'
                    ) {
                        throw new BattleInputError(
                            'invalid-metrics',
                            `allyBattleState[${index}] 非法`,
                        );
                    }
                    const maxHp = validateNonNegativeSafeInteger(
                        entry.maxHp,
                        `allyBattleState[${index}].maxHp`,
                        'invalid-metrics',
                    );
                    const hp = validateNonNegativeFinite(
                        entry.hp,
                        `allyBattleState[${index}].hp`,
                        'invalid-metrics',
                    );
                    if (maxHp <= 0 || hp > maxHp) {
                        throw new BattleInputError(
                            'invalid-metrics',
                            `allyBattleState[${index}] 生命范围非法`,
                        );
                    }
                    return {
                        actorId: entry.actorId,
                        hp,
                        maxHp,
                        alive: entry.alive,
                    };
                });
            }
            if (
                this.runMode === 'long-run'
                && !this.allowSyntheticTelemetry
                && allyBattleState === undefined
            ) {
                throw new BattleInputError(
                    'invalid-telemetry',
                    '正式长 Run 必须回交真实 allyBattleState',
                );
            }
            if (this.runMode === 'long-run' && allyBattleState) {
                const ids = allyBattleState.map((entry) => entry.actorId);
                if (new Set(ids).size !== ids.length) {
                    throw new BattleInputError(
                        'invalid-telemetry',
                        'allyBattleState actorId 不能重复',
                    );
                }
                const expected = this.state.currentBattleActorIds;
                if (
                    ids.length !== expected.length
                    || expected.some((actorId) => ids.indexOf(actorId) === -1)
                ) {
                    throw new BattleInputError(
                        'invalid-telemetry',
                        'allyBattleState 必须且只能包含本场三个参战 actor',
                    );
                }
                for (const entry of allyBattleState) {
                    const health = this.state.allyHealth.find(
                        (candidate) => candidate.actorId === entry.actorId,
                    );
                    if (!health) {
                        throw new BattleInputError(
                            'invalid-telemetry',
                            `allyBattleState 包含未知 actor：${entry.actorId}`,
                        );
                    }
                    if (entry.maxHp !== health.maxHp) {
                        throw new BattleInputError(
                            'invalid-telemetry',
                            `allyBattleState.${entry.actorId}.maxHp 与 Run 不一致`,
                        );
                    }
                    if (entry.alive !== (entry.hp > 0)) {
                        throw new BattleInputError(
                            'invalid-telemetry',
                            `allyBattleState.${entry.actorId} alive 与 hp 矛盾`,
                        );
                    }
                }
            }
        } catch (error) {
            if (error instanceof BattleInputError) {
                return this.failure(error.code, error.message);
            }
            return this.failure(
                'invalid-telemetry',
                error instanceof Error ? error.message : String(error),
            );
        }
        const currentNode = this.runMode === 'long-run' && this.state.map?.currentNodeId
            ? getRunMapNode(this.state.map, this.state.map.currentNodeId)
            : null;
        const record: RunBattleRecord = {
            encounterIndex: this.runMode === 'long-run'
                ? this.state.battleHistory.length
                : this.state.encounterIndex,
            battleSeed: this.state.currentBattleSeed!,
            nodeId: currentNode?.id,
            nodeKind: currentNode?.kind,
            mapPathIndex: currentNode?.layer,
            battleOrdinal: this.runMode === 'long-run'
                ? this.state.battleHistory.length
                : undefined,
            outcome: input.outcome,
            metrics: cloneJson(metrics),
            telemetry: cloneJson(telemetry),
            completedAt: this.state.battleHistory.length,
        };

        let nextStatistics: RunState['statistics'];
        try {
            nextStatistics = {
                ...this.state.statistics,
                battlesWon: this.state.statistics.battlesWon,
                battlesLost: this.state.statistics.battlesLost,
                totalDamageDealt: safeAdd(
                    this.state.statistics.totalDamageDealt,
                    metrics.damageDealt ?? 0,
                    'statistics.totalDamageDealt',
                    false,
                ),
                totalShieldGained: safeAdd(
                    this.state.statistics.totalShieldGained,
                    metrics.shieldGained ?? 0,
                    'statistics.totalShieldGained',
                    false,
                ),
                totalRuleTriggers: safeAdd(
                    this.state.statistics.totalRuleTriggers,
                    metrics.ruleTriggers ?? 0,
                    'statistics.totalRuleTriggers',
                    true,
                ),
            };
            if (input.outcome === 'victory') {
                nextStatistics.battlesWon = safeAdd(
                    nextStatistics.battlesWon,
                    1,
                    'statistics.battlesWon',
                    true,
                );
            } else {
                nextStatistics.battlesLost = safeAdd(
                    nextStatistics.battlesLost,
                    1,
                    'statistics.battlesLost',
                    true,
                );
            }
        } catch (error) {
            if (error instanceof BattleInputError) {
                return this.failure(error.code, error.message);
            }
            return this.failure(
                'invalid-telemetry',
                error instanceof Error ? error.message : String(error),
            );
        }

        if (this.runMode === 'long-run') {
            return this.resolveLongRunBattle(
                record,
                nextStatistics,
                allyBattleState,
                currentNode,
            );
        }

        this.state.battleOutcome = input.outcome;
        this.state.battleHistory.push(record);
        this.state.statistics = nextStatistics;
        this.state.currentBattleActorIds = [];

        if (input.outcome !== 'victory') {
            this.state.status = 'defeat';
            this.state.phase = 'run-defeat';
            this.state.pendingRewardChoices = [];
            this.state.currentBattleSeed = null;
            return this.success(record);
        }

        if (this.state.encounterIndex + 1 >= this.state.maxEncounters) {
            this.state.status = 'victory';
            this.state.phase = 'run-victory';
            this.state.pendingRewardChoices = [];
            this.state.currentBattleSeed = null;
            return this.success(record);
        }

        const offers = createRewardOffers(this.state, this.content);
        if (offers.length === 0) {
            this.state.status = 'error';
            this.state.phase = 'run-error';
            this.state.pendingRewardChoices = [];
            this.state.currentBattleSeed = null;
            this.state.lastError = {
                code: 'reward-pool-empty',
                message: '合法奖励池为空，Run 无法继续',
            };
            return this.failure('reward-pool-empty', this.state.lastError.message);
        }
        this.state.pendingRewardChoices = offers;
        this.state.phase = 'reward-choice';
        this.state.rewardOfferOrdinal += 1;
        return this.success(record);
    }

    chooseReward(rewardId: string): RunActionResult {
        if (this.state.phase !== 'reward-choice') {
            return this.failure('invalid-phase', '当前阶段不能选择奖励');
        }
        if (!this.state.pendingRewardChoices.some((offer) => offer.rewardId === rewardId)) {
            return this.failure('reward-not-offered', `奖励不在当前 offer 中：${rewardId}`);
        }
        const reward = this.content.rewards.find((candidate) => candidate.id === rewardId);
        if (!reward) {
            return this.failure('unknown-reward', `未知奖励：${rewardId}`);
        }
        const eligibility = getRewardEligibility(reward, this.state);
        if (!eligibility.available) {
            return this.failure(
                eligibility.reason ?? 'reward-not-offered',
                eligibility.message,
            );
        }

        this.state.acquiredRewardIds.push(reward.id);
        this.state.rewardCounts[reward.id] = (this.state.rewardCounts[reward.id] ?? 0) + 1;
        this.state.routeTags = mergeRouteTags(this.state.routeTags, reward.routeTags);
        this.state.lastSelectedRewardId = reward.id;
        this.state.statistics.rewardsChosen += 1;
        this.state.pendingRewardChoices = [];
        this.state.battleOutcome = null;
        this.state.resources.rewardRefreshCount = 0;
        if (this.runMode === 'long-run') {
            this.state.map = this.state.map
                ? completeCurrentRunMapNode(this.state.map)
                : null;
            this.state.currentBattleSeed = null;
            this.state.phase = 'map-choice';
        } else {
            this.state.encounterIndex += 1;
            this.state.currentBattleSeed = deriveSeed(
                this.state.runSeed,
                'battle',
                this.state.encounterIndex,
                'first-slice',
            );
            this.state.phase = 'battle-ready';
        }
        return this.success();
    }

    selectMapNode(nodeId: string): RunActionResult<RunMapNode> {
        if (this.runMode !== 'long-run') {
            return this.failure('invalid-phase', '当前不是长 Run 模式');
        }
        if (this.state.phase !== 'map-choice' || !this.state.map) {
            return this.failure('invalid-phase', '当前阶段不能选择地图节点');
        }
        const selected = selectRunMapNode(this.state.map, nodeId);
        if (!selected.ok || !selected.map || !selected.node) {
            return this.failure(
                selected.error?.code ?? 'map-node-not-available',
                selected.error?.message ?? `节点不可进入：${nodeId}`,
            );
        }
        const node = selected.node;
        let phase: RunState['phase'];
        let shop: RunState['shop'] = null;
        let event: RunState['event'] = null;
        let restResolved = false;
        let shopDefinitionId: string | null = null;
        let restDefinitionId: string | null = null;

        if (node.kind === 'battle' || node.kind === 'elite' || node.kind === 'boss') {
            if (!node.encounterId || !this.content.longRunEncounters?.[node.encounterId]) {
                return this.failure('invalid-content', `节点缺少遭遇：${node.id}`);
            }
            phase = 'battle-ready';
        } else if (node.kind === 'shop') {
            if (!node.shopId) {
                return this.failure('invalid-content', `商店节点缺少 shopId：${node.id}`);
            }
            const definition = this.content.shops?.find(
                (candidate) => candidate.id === node.shopId,
            );
            if (!definition) {
                return this.failure('invalid-content', `商店内容不存在：${node.shopId}`);
            }
            const eligible = this.content.rewards.filter(
                (reward) => getRewardEligibility(reward, this.state).available,
            );
            const issues = validateShopDefinition(definition, eligible.length);
            if (issues.length > 0) {
                return this.failure('invalid-content', issues.join('; '));
            }
            shop = rollShopState(
                this.state.runSeed,
                node,
                definition,
                eligible,
                0,
            );
            shopDefinitionId = definition.id;
            phase = 'shop';
        } else if (node.kind === 'rest') {
            if (!node.restId) {
                return this.failure('invalid-content', `休整节点缺少 restId：${node.id}`);
            }
            const definition = this.content.rests?.find(
                (candidate) => candidate.id === node.restId,
            );
            if (!definition) {
                return this.failure('invalid-content', `休整内容不存在：${node.restId}`);
            }
            const issues = validateRestDefinition(
                definition,
                this.content.upgrades ?? [],
            );
            if (issues.length > 0) {
                return this.failure('invalid-content', issues.join('; '));
            }
            restDefinitionId = definition.id;
            phase = 'rest';
        } else {
            if (!node.eventId) {
                return this.failure('invalid-content', `事件节点缺少 eventId：${node.id}`);
            }
            const definition = this.content.events?.find(
                (candidate) => candidate.id === node.eventId,
            );
            if (!definition || definition.options.length < 2) {
                return this.failure('invalid-content', `事件内容非法：${node.eventId}`);
            }
            const issues = validateEventDefinition(
                definition,
                this.content.rewards,
                this.content.upgrades ?? [],
            );
            if (issues.length > 0) {
                return this.failure('invalid-content', issues.join('; '));
            }
            event = createRunEventState(node);
            phase = 'event';
        }

        const battleSeed = phase === 'battle-ready'
            ? deriveSeed(this.state.runSeed, 'battle', 0, node.id)
            : null;
        this.state = {
            ...cloneState(this.state),
            map: selected.map,
            phase,
            encounterIndex: node.layer,
            currentBattleSeed: battleSeed,
            battleOutcome: null,
            pendingRewardChoices: [],
            resources: {
                ...this.state.resources,
                rewardRefreshCount: 0,
            },
            shop,
            event,
            restResolved,
            lastError: null,
        };
        // 读取一次定义 ID，确保节点内容快照在进入时已经确定。
        void shopDefinitionId;
        void restDefinitionId;
        return this.success(cloneJson(node));
    }

    refreshRewardOffer(): RunActionResult {
        if (this.state.phase !== 'reward-choice') {
            return this.failure('invalid-phase', '当前阶段不能刷新奖励');
        }
        if (this.state.resources.rewardRefreshCount >= 1) {
            return this.failure('shop-refresh-limit', '当前奖励页已经刷新过');
        }
        const economy = this.content.economy;
        if (!economy) {
            return this.failure('invalid-content', '缺少经济配置');
        }
        const nextGold = applyGoldDelta(
            this.state.resources.gold,
            -economy.rewardRefreshCost,
            economy,
        );
        if (nextGold === null) {
            return this.failure('not-enough-gold', '金币不足，无法刷新奖励');
        }
        const offers = createRewardOffers(
            this.state,
            this.content,
            this.state.resources.rewardRefreshCount + 1,
        );
        if (offers.length === 0) {
            return this.failure('reward-pool-empty', '刷新后没有合法奖励');
        }
        this.state.resources.gold = nextGold;
        this.state.resources.totalGoldSpent += economy.rewardRefreshCost;
        this.state.resources.rewardRefreshCount += 1;
        this.state.pendingRewardChoices = offers;
        return this.success();
    }

    skipReward(): RunActionResult {
        if (this.state.phase !== 'reward-choice' || this.runMode !== 'long-run') {
            return this.failure('invalid-phase', '当前阶段不能跳过奖励');
        }
        const economy = this.content.economy;
        if (!economy) {
            return this.failure('invalid-content', '缺少经济配置');
        }
        const nextGold = applyGoldDelta(
            this.state.resources.gold,
            economy.rewardSkipGold,
            economy,
        );
        if (nextGold === null) {
            return this.failure('invalid-content', '跳过奖励金币结算非法');
        }
        const gained = nextGold - this.state.resources.gold;
        this.state.resources.gold = nextGold;
        this.state.resources.totalGoldEarned += gained;
        this.state.pendingRewardChoices = [];
        this.state.battleOutcome = null;
        this.state.resources.rewardRefreshCount = 0;
        this.completeCurrentMapNode();
        return this.success();
    }

    buyShopItem(offerId: string): RunActionResult<RewardDefinition> {
        if (this.state.phase !== 'shop' || !this.state.shop) {
            return this.failure('invalid-phase', '当前阶段不能购买商店物品');
        }
        const offer = this.state.shop.offers.find((entry) => entry.offerId === offerId);
        if (!offer || this.state.shop.purchasedOfferIds.indexOf(offerId) >= 0) {
            return this.failure('shop-item-unavailable', `商店物品不可购买：${offerId}`);
        }
        if (!Number.isSafeInteger(offer.price) || offer.price < 0) {
            return this.failure('invalid-content', '商店 offer price 非法');
        }
        const definition = this.content.shops?.find(
            (candidate) => candidate.id === this.state.shop?.shopId,
        );
        const definitionIssues = definition
            ? validateShopDefinition(definition)
            : ['shop definition missing'];
        if (definitionIssues.length > 0) {
            return this.failure('invalid-content', definitionIssues.join('; '));
        }
        const reward = this.content.rewards.find(
            (candidate) => candidate.id === offer.rewardId,
        );
        if (!reward) {
            return this.failure('shop-item-unavailable', `商店奖励不存在：${offer.rewardId}`);
        }
        const eligibility = getRewardEligibility(reward, this.state);
        if (!eligibility.available) {
            return this.failure(
                eligibility.reason ?? 'shop-item-unavailable',
                eligibility.message,
            );
        }
        const economy = this.content.economy;
        if (!economy) {
            return this.failure('invalid-content', '缺少经济配置');
        }
        const nextGold = applyGoldDelta(
            this.state.resources.gold,
            -offer.price,
            economy,
        );
        if (nextGold === null) {
            return this.failure('not-enough-gold', '金币不足，无法购买');
        }

        const candidate = cloneState(this.state);
        candidate.resources.gold = nextGold;
        candidate.resources.totalGoldSpent += offer.price;
        this.applyRewardToState(candidate, reward);
        candidate.shop!.purchasedOfferIds.push(offer.offerId);
        if (candidate.shop!.purchasedRewardIds.indexOf(reward.id) === -1) {
            candidate.shop!.purchasedRewardIds.push(reward.id);
        }
        this.state = candidate;
        return this.success(cloneJson(reward));
    }

    refreshShop(): RunActionResult {
        if (this.state.phase !== 'shop' || !this.state.shop || !this.state.map?.currentNodeId) {
            return this.failure('invalid-phase', '当前阶段不能刷新商店');
        }
        const node = getRunMapNode(this.state.map, this.state.map.currentNodeId);
        const definition = this.content.shops?.find(
            (candidate) => candidate.id === this.state.shop?.shopId,
        );
        const economy = this.content.economy;
        if (!node || !definition || !economy) {
            return this.failure('invalid-content', '商店配置缺失');
        }
        const shopIssues = validateShopDefinition(definition);
        if (shopIssues.length > 0) {
            return this.failure('invalid-content', shopIssues.join('; '));
        }
        if (this.state.shop.refreshCount >= definition.maxRefreshes) {
            return this.failure('shop-refresh-limit', '当前商店已经刷新过');
        }
        const nextGold = applyGoldDelta(
            this.state.resources.gold,
            -economy.shopRefreshCost,
            economy,
        );
        if (nextGold === null) {
            return this.failure('not-enough-gold', '金币不足，无法刷新商店');
        }
        const eligible = this.content.rewards.filter((reward) => (
            this.state.shop!.purchasedRewardIds.indexOf(reward.id) === -1
            && getRewardEligibility(reward, this.state).available
        ));
        if (eligible.length < definition.minOffers) {
            return this.failure('invalid-content', '刷新后商店合法奖励不足');
        }
        const refreshOrdinal = this.state.shop.refreshCount + 1;
        const nextShop = rollShopState(
            this.state.runSeed,
            node,
            definition,
            eligible,
            refreshOrdinal,
        );
        nextShop.purchasedOfferIds = [...this.state.shop.purchasedOfferIds];
        nextShop.purchasedRewardIds = [...this.state.shop.purchasedRewardIds];
        this.state.resources.gold = nextGold;
        this.state.resources.totalGoldSpent += economy.shopRefreshCost;
        this.state.shop = nextShop;
        return this.success();
    }

    leaveShop(): RunActionResult {
        if (this.state.phase !== 'shop') {
            return this.failure('invalid-phase', '当前阶段不能离开商店');
        }
        this.state.shop = null;
        this.completeCurrentMapNode();
        return this.success();
    }

    resolveRestOption(option: 'heal' | 'train'): RunActionResult<RewardDefinition> {
        if (this.state.phase !== 'rest' || this.state.restResolved) {
            return this.failure('rest-option-unavailable', '休整选项不可重复选择');
        }
        if (!this.state.map?.currentNodeId) {
            return this.failure('invalid-phase', '缺少当前休整节点');
        }
        const node = getRunMapNode(this.state.map, this.state.map.currentNodeId);
        const definition = this.content.rests?.find(
            (candidate) => candidate.id === node?.restId,
        );
        const economy = this.content.economy;
        if (!node || !definition || !economy) {
            return this.failure('invalid-content', '休整配置缺失');
        }
        const restIssues = validateRestDefinition(
            definition,
            this.content.upgrades ?? [],
        );
        if (restIssues.length > 0) {
            return this.failure('invalid-content', restIssues.join('; '));
        }
        if (option === 'heal') {
            const candidate = cloneState(this.state);
            candidate.allyHealth = applyHealthRatio(
                candidate.allyHealth,
                definition.healMaxHpRatio,
                economy,
            );
            candidate.restResolved = true;
            this.state = candidate;
            this.completeCurrentMapNode();
            return this.success();
        }

        const nextGold = applyGoldDelta(
            this.state.resources.gold,
            -definition.upgradePrice,
            economy,
        );
        if (nextGold === null) {
            return this.failure('not-enough-gold', '金币不足，无法训练');
        }
        const eligible = this.content.rewards.filter(
            (reward) => getRewardEligibility(reward, this.state).available,
        );
        if (eligible.length === 0) {
            return this.failure('rest-option-unavailable', '当前没有可训练的合法强化');
        }
        const rng = new SeededRandom(
            deriveSeed(this.state.runSeed, 'reward', node.layer, `${node.id}|train`),
        );
        const reward = rng.pick(eligible);
        if (!reward) {
            return this.failure('rest-option-unavailable', '训练强化生成失败');
        }
        const candidate = cloneState(this.state);
        candidate.resources.gold = nextGold;
        candidate.resources.totalGoldSpent += definition.upgradePrice;
        this.applyRewardToState(candidate, reward);
        candidate.restResolved = true;
        this.state = candidate;
        this.completeCurrentMapNode();
        return this.success(cloneJson(reward));
    }

    resolveEventOption(optionId: string): RunActionResult {
        if (this.state.phase !== 'event' || !this.state.event) {
            return this.failure('invalid-phase', '当前阶段不能处理事件');
        }
        if (this.state.event.resolvedOptionId) {
            return this.failure('event-already-resolved', '事件已经处理');
        }
        const definition = this.content.events?.find(
            (candidate) => candidate.id === this.state.event?.eventId,
        );
        const option = definition?.options.find(
            (candidate) => candidate.id === optionId,
        );
        const economy = this.content.economy;
        if (!definition || !option || !economy) {
            return this.failure('event-option-unavailable', `事件选项不存在：${optionId}`);
        }
        const eventIssues = validateEventDefinition(
            definition,
            this.content.rewards,
            this.content.upgrades ?? [],
        );
        if (eventIssues.length > 0) {
            return this.failure('invalid-content', eventIssues.join('; '));
        }
        const nextGold = applyGoldDelta(
            this.state.resources.gold,
            option.goldDelta,
            economy,
        );
        if (nextGold === null) {
            return this.failure('not-enough-gold', '事件所需金币不足');
        }
        const reward = option.rewardId
            ? this.content.rewards.find((candidate) => candidate.id === option.rewardId)
            : undefined;
        if (option.rewardId && (!reward || !getRewardEligibility(reward, this.state).available)) {
            return this.failure('event-option-unavailable', '事件奖励当前不可获得');
        }
        const upgrade = option.upgradeId
            ? this.content.upgrades?.find((candidate) => candidate.id === option.upgradeId)
            : undefined;
        if (
            option.upgradeId
            && (
                !upgrade
                || this.state.acquiredUpgradeIds.indexOf(option.upgradeId) >= 0
            )
        ) {
            return this.failure('event-option-unavailable', '事件强化当前不可获得');
        }

        const candidate = cloneState(this.state);
        const goldChange = nextGold - candidate.resources.gold;
        candidate.resources.gold = nextGold;
        if (goldChange > 0) {
            candidate.resources.totalGoldEarned += goldChange;
        } else {
            candidate.resources.totalGoldSpent += -goldChange;
        }
        candidate.allyHealth = applyHealthRatio(
            candidate.allyHealth,
            option.healthRatioDelta,
            economy,
        );
        if (reward) {
            this.applyRewardToState(candidate, reward);
        }
        if (upgrade && candidate.acquiredUpgradeIds.indexOf(upgrade.id) === -1) {
            candidate.acquiredUpgradeIds.push(upgrade.id);
        }
        candidate.event!.resolvedOptionId = option.id;
        this.state = candidate;

        if (totalAllyHealth(this.state.allyHealth) <= 0) {
            this.state.status = 'defeat';
            this.state.phase = 'run-defeat';
            this.state.currentBattleSeed = null;
            this.state.pendingRewardChoices = [];
            return this.success();
        }
        this.completeCurrentMapNode();
        return this.success();
    }

    getCurrentMapNode(): RunMapNode | null {
        if (!this.state.map?.currentNodeId) {
            return null;
        }
        const node = getRunMapNode(this.state.map, this.state.map.currentNodeId);
        return node ? cloneJson(node) : null;
    }

    getCurrentShopDefinition() {
        const shopId = this.state.shop?.shopId;
        const definition = this.content.shops?.find((entry) => entry.id === shopId);
        return definition ? cloneJson(definition) : null;
    }

    getCurrentRestDefinition() {
        const node = this.getCurrentMapNode();
        const definition = this.content.rests?.find((entry) => entry.id === node?.restId);
        return definition ? cloneJson(definition) : null;
    }

    getCurrentEventDefinition() {
        const eventId = this.state.event?.eventId;
        const definition = this.content.events?.find((entry) => entry.id === eventId);
        return definition ? cloneJson(definition) : null;
    }

    noteBattleAllyReplacement(
        removedActorId: string,
        reserveActorId: string,
        removedCurrentHp: number,
        removedMaxHp: number,
    ): boolean {
        if (this.state.phase !== 'battle-running') {
            return false;
        }
        const index = this.state.currentBattleActorIds.indexOf(removedActorId);
        const removedHealth = this.state.allyHealth.find(
            (entry) => entry.actorId === removedActorId,
        );
        if (
            index === -1
            || this.state.currentBattleActorIds.indexOf(reserveActorId) >= 0
            || !this.state.allyHealth.some((entry) => entry.actorId === reserveActorId)
            || !removedHealth
            || !Number.isSafeInteger(removedCurrentHp)
            || removedCurrentHp < 0
            || removedCurrentHp > removedHealth.maxHp
            || !Number.isSafeInteger(removedMaxHp)
            || removedMaxHp !== removedHealth.maxHp
        ) {
            return false;
        }
        removedHealth.hp = removedCurrentHp;
        this.state.currentBattleActorIds[index] = reserveActorId;
        return true;
    }

    restart(newRunSeed: number): RunActionResult {
        this.state = createInitialState(
            newRunSeed,
            this.runMode,
            this.content,
            this.baseAllies,
        );
        return this.success();
    }

    private resolveLongRunBattle(
        record: RunBattleRecord,
        nextStatistics: RunState['statistics'],
        allyBattleState: RunAllyBattleState[] | undefined,
        currentNode: RunMapNode | null,
    ): RunActionResult<RunBattleRecord> {
        const economy = this.content.economy;
        if (!economy) {
            return this.failure('invalid-content', '长 Run 缺少经济配置');
        }
        const economyIssues = validateEconomyDefinition(economy);
        if (economyIssues.length > 0) {
            return this.failure('invalid-content', economyIssues.join('; '));
        }
        if (!currentNode) {
            return this.failure('invalid-content', '长 Run 缺少当前战斗节点');
        }

        const candidate = cloneState(this.state);
        candidate.battleOutcome = record.outcome;
        candidate.battleHistory.push(record);
        candidate.statistics = nextStatistics;
        candidate.currentBattleActorIds = [];
        candidate.resources.rewardRefreshCount = 0;

        if (record.outcome !== 'victory') {
            candidate.allyHealth = candidate.allyHealth.map((entry) => ({
                ...entry,
                hp: 0,
            }));
            candidate.status = 'defeat';
            candidate.phase = 'run-defeat';
            candidate.pendingRewardChoices = [];
            candidate.currentBattleSeed = null;
            this.state = candidate;
            return this.success(record);
        }

        try {
            candidate.allyHealth = allyBattleState
                ? applyBattleVictoryHealth(
                    candidate.allyHealth,
                    allyBattleState,
                    economy,
                )
                : candidate.allyHealth;
        } catch (error) {
            return this.failure(
                'invalid-content',
                error instanceof Error ? error.message : String(error),
            );
        }
        if (totalAllyHealth(candidate.allyHealth) <= 0) {
            candidate.allyHealth = candidate.allyHealth.map((entry) => ({
                ...entry,
                hp: 0,
            }));
            candidate.status = 'defeat';
            candidate.phase = 'run-defeat';
            candidate.pendingRewardChoices = [];
            candidate.currentBattleSeed = null;
            this.state = candidate;
            return this.success(record);
        }

        const goldGain = battleGoldReward(currentNode.kind, economy);
        const nextGold = applyGoldDelta(candidate.resources.gold, goldGain, economy);
        if (nextGold === null) {
            return this.failure('invalid-content', '战斗金币结算非法');
        }
        const actualGoldGain = nextGold - candidate.resources.gold;
        candidate.resources.gold = nextGold;
        candidate.resources.totalGoldEarned += actualGoldGain;

        if (currentNode.kind === 'boss') {
            candidate.map = candidate.map
                ? completeCurrentRunMapNode(candidate.map)
                : null;
            candidate.status = 'victory';
            candidate.phase = 'run-victory';
            candidate.pendingRewardChoices = [];
            candidate.currentBattleSeed = null;
            this.state = candidate;
            return this.success(record);
        }

        const offers = createRewardOffers(candidate, this.content);
        if (offers.length === 0) {
            candidate.status = 'error';
            candidate.phase = 'run-error';
            candidate.pendingRewardChoices = [];
            candidate.currentBattleSeed = null;
            candidate.lastError = {
                code: 'reward-pool-empty',
                message: '合法奖励池为空，Run 无法继续',
            };
            this.state = candidate;
            return this.failure('reward-pool-empty', candidate.lastError.message);
        }
        candidate.pendingRewardChoices = offers;
        candidate.phase = 'reward-choice';
        candidate.rewardOfferOrdinal += 1;
        this.state = candidate;
        return this.success(record);
    }

    private applyRewardToState(state: RunState, reward: RewardDefinition): void {
        if (state.acquiredRewardIds.length >= Number.MAX_SAFE_INTEGER) {
            throw new Error('奖励数量超过安全上限');
        }
        state.acquiredRewardIds.push(reward.id);
        state.rewardCounts[reward.id] = (state.rewardCounts[reward.id] ?? 0) + 1;
        state.routeTags = mergeRouteTags(state.routeTags, reward.routeTags);
        state.lastSelectedRewardId = reward.id;
        state.statistics.rewardsChosen += 1;
    }

    private completeCurrentMapNode(): void {
        this.state.map = this.state.map
            ? completeCurrentRunMapNode(this.state.map)
            : null;
        this.state.currentBattleSeed = null;
        this.state.battleOutcome = null;
        this.state.pendingRewardChoices = [];
        this.state.resources.rewardRefreshCount = 0;
        this.state.shop = null;
        this.state.event = null;
        this.state.restResolved = false;
        this.state.phase = 'map-choice';
    }

    private success<T = undefined>(value?: T): RunActionResult<T> {
        return {
            ok: true,
            state: this.getState(),
            value,
        };
    }

    private failure<T = undefined>(
        code: RunErrorCode,
        message: string,
    ): RunActionResult<T> {
        return {
            ok: false,
            state: this.getState(),
            error: {
                code,
                message,
            },
        };
    }
}
