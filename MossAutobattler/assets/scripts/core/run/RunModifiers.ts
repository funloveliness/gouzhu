import type { ActorDefinition } from '../BattleTypes';
import {
    RUN_RULE_MAX_CHAIN_DEPTH,
    RUN_RULE_MAX_TRIGGERS_PER_STEP,
    RunContentError,
} from './RunTypes.ts';
import type {
    ActorSelector,
    BattleRuleDefinition,
    BattleRuleInstance,
    BattleRuleSet,
    ModifierDefinition,
    ModifierOperation,
    ModifierTraceEntry,
    RouteTag,
    RuleTriggerDecision,
    RunContentPack,
    RunLoadout,
} from './RunTypes';

const MIN_ATTACK_INTERVAL = 0.08;
const MAX_ATTACK_INTERVAL = 60;
const MIN_ATTACK = 1;
const MAX_ATTACK = 10_000;
const MIN_MAX_HP = 1;
const MAX_MAX_HP = 10_000_000;
const MAX_SHIELD_RECEIVED_MULTIPLIER = 3;
const MAX_BURN_DPS = 100;
const MAX_STATUS_DURATION = 30;
const MAX_REFLECT_DAMAGE = 1000;
const MAX_SKILL_AMOUNT = 1000;

function contains<T>(items: readonly T[], value: T): boolean {
    return items.indexOf(value) >= 0;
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

function matchesSelector(actor: ActorDefinition, selector: ActorSelector): boolean {
    if (selector.team && actor.team !== selector.team) {
        return false;
    }
    if (selector.archetype && actor.archetype !== selector.archetype) {
        return false;
    }
    return true;
}

function requireFinite(
    value: number,
    sourceId: string,
    modifierId: string,
    field: string,
): number {
    if (!Number.isFinite(value)) {
        throw new RunContentError(
            'invalid-modifier',
            `${sourceId}/${modifierId}: ${field} 必须是非有限数之外的有限数，实际为 ${String(value)}`,
        );
    }
    return value;
}

function validateOperationNumbers(
    operation: ModifierOperation,
    sourceId: string,
    modifierId: string,
): void {
    const checkRange = (
        value: number,
        minimum: number,
        maximum: number,
        field: string,
        integer = false,
    ): void => {
        const finite = requireFinite(value, sourceId, modifierId, field);
        if (
            finite < minimum
            || finite > maximum
            || (integer && !Number.isInteger(finite))
        ) {
            throw new RunContentError(
                'invalid-modifier',
                `${sourceId}/${modifierId}: ${field}=${finite} 超出合法范围 `
                + `[${minimum}, ${maximum}]${integer ? ' 且必须为整数' : ''}`,
            );
        }
    };

    if (operation.kind === 'add-attack') {
        requireFinite(operation.amount, sourceId, modifierId, 'amount');
        checkRange(
            operation.minimum ?? MIN_ATTACK,
            MIN_ATTACK,
            MAX_ATTACK,
            'minimum',
        );
        return;
    }
    if (operation.kind === 'scale-max-hp') {
        requireFinite(operation.multiplier, sourceId, modifierId, 'multiplier');
        checkRange(
            operation.minimum,
            MIN_MAX_HP,
            MAX_MAX_HP,
            'minimum',
            true,
        );
        if (operation.multiplier < 0) {
            throw new RunContentError(
                'invalid-modifier',
                `${sourceId}/${modifierId}: multiplier 不能为负数`,
            );
        }
        return;
    }
    if (operation.kind === 'scale-attack-interval') {
        requireFinite(operation.multiplier, sourceId, modifierId, 'multiplier');
        checkRange(
            operation.minimum,
            MIN_ATTACK_INTERVAL,
            MAX_ATTACK_INTERVAL,
            'minimum',
        );
        if (operation.multiplier < 0) {
            throw new RunContentError(
                'invalid-modifier',
                `${sourceId}/${modifierId}: multiplier 不能为负数`,
            );
        }
        return;
    }
    if (operation.kind === 'add-shield-received') {
        requireFinite(operation.amount, sourceId, modifierId, 'amount');
        return;
    }
    if (operation.kind === 'scale-skill-amount') {
        requireFinite(operation.multiplier, sourceId, modifierId, 'multiplier');
        checkRange(operation.minimum, 0, MAX_SKILL_AMOUNT, 'minimum');
        if (operation.multiplier < 0) {
            throw new RunContentError(
                'invalid-modifier',
                `${sourceId}/${modifierId}: multiplier 不能为负数`,
            );
        }
        return;
    }
    if (operation.kind === 'add-burn') {
        requireFinite(operation.dpsDelta, sourceId, modifierId, 'dpsDelta');
        requireFinite(operation.durationDelta, sourceId, modifierId, 'durationDelta');
        return;
    }
    if (operation.kind === 'add-reflect') {
        requireFinite(operation.chance, sourceId, modifierId, 'chance');
        requireFinite(operation.damage, sourceId, modifierId, 'damage');
        return;
    }
    if (operation.kind === 'add-active-stun-duration') {
        requireFinite(operation.amount, sourceId, modifierId, 'amount');
        return;
    }
    if (operation.kind === 'add-passive-stun-duration') {
        requireFinite(operation.amount, sourceId, modifierId, 'amount');
        return;
    }
    if (operation.kind === 'add-starting-shield') {
        // 首片规则 action 固定为 all-allies，因此内容必须使用全队友军 selector。
        checkRange(operation.amount, 0, 1000, 'amount');
        checkRange(operation.duration, 0, MAX_STATUS_DURATION, 'duration');
        const selectorKeys = Object.keys(operation.selector);
        if (
            operation.selector.team !== 'ally'
            || operation.selector.archetype !== undefined
            || selectorKeys.some((key) => key !== 'team' && key !== 'archetype')
        ) {
            throw new RunContentError(
                'invalid-modifier',
                `${sourceId}/${modifierId}: 首片起始护盾 selector 必须等价于 `
                + `{ team: 'ally' }，不支持 archetype 或混合 selector`,
            );
        }
    }
}

function recordNumberChange(
    trace: ModifierTraceEntry[],
    sourceId: string,
    modifierId: string,
    operation: ModifierOperation,
    actor: ActorDefinition,
    field: string,
    before: number,
    after: number,
    minimum: number,
    maximum: number,
    integer = false,
): number {
    requireFinite(before, sourceId, modifierId, `${field}.before`);
    requireFinite(after, sourceId, modifierId, `${field}.after`);
    requireFinite(minimum, sourceId, modifierId, `${field}.minimum`);
    requireFinite(maximum, sourceId, modifierId, `${field}.maximum`);
    if (minimum > maximum) {
        throw new RunContentError(
            'invalid-modifier',
            `${sourceId}/${modifierId}: ${field} minimum 不能大于 maximum`,
        );
    }
    if (
        integer
        && (
            !Number.isInteger(before)
            || !Number.isInteger(after)
            || !Number.isInteger(minimum)
            || !Number.isInteger(maximum)
        )
    ) {
        throw new RunContentError(
            'invalid-modifier',
            `${sourceId}/${modifierId}: ${field} 必须使用整数`,
        );
    }
    const clamped = Math.max(minimum, Math.min(maximum, after));
    requireFinite(clamped, sourceId, modifierId, `${field}.clamped`);
    if (integer && !Number.isInteger(clamped)) {
        throw new RunContentError(
            'invalid-modifier',
            `${sourceId}/${modifierId}: ${field}.clamped 必须是整数`,
        );
    }
    trace.push({
        sourceId,
        modifierId,
        operationKind: operation.kind,
        actorId: actor.id,
        field,
        before,
        after: clamped,
        clamped: clamped !== after,
    });
    return clamped;
}

function applyOperation(
    actor: ActorDefinition,
    sourceId: string,
    modifier: ModifierDefinition,
    operation: ModifierOperation,
    trace: ModifierTraceEntry[],
): void {
    if (!matchesSelector(actor, operation.selector)) {
        return;
    }

    if (operation.kind === 'add-attack') {
        const before = actor.attack;
        actor.attack = recordNumberChange(
            trace,
            sourceId,
            modifier.id,
            operation,
            actor,
            'attack',
            before,
            before + operation.amount,
            operation.minimum ?? 1,
            MAX_ATTACK,
        );
        return;
    }

    if (operation.kind === 'scale-max-hp') {
        const before = actor.maxHp;
        const raw = Math.floor(before * operation.multiplier);
        actor.maxHp = recordNumberChange(
            trace,
            sourceId,
            modifier.id,
            operation,
            actor,
            'maxHp',
            before,
            raw,
            Math.max(1, operation.minimum),
            MAX_MAX_HP,
            true,
        );
        return;
    }

    if (operation.kind === 'scale-attack-interval') {
        const before = actor.attackInterval;
        actor.attackInterval = recordNumberChange(
            trace,
            sourceId,
            modifier.id,
            operation,
            actor,
            'attackInterval',
            before,
            before * operation.multiplier,
            Math.max(MIN_ATTACK_INTERVAL, operation.minimum),
            MAX_ATTACK_INTERVAL,
        );
        return;
    }

    actor.passive = actor.passive ? { ...actor.passive } : {};

    if (operation.kind === 'add-shield-received') {
        const before = actor.passive.shieldReceivedMultiplier ?? 1;
        actor.passive.shieldReceivedMultiplier = recordNumberChange(
            trace,
            sourceId,
            modifier.id,
            operation,
            actor,
            'passive.shieldReceivedMultiplier',
            before,
            before + operation.amount,
            0,
            MAX_SHIELD_RECEIVED_MULTIPLIER,
        );
        return;
    }

    if (operation.kind === 'scale-skill-amount') {
        if (operation.skill === 'auto' || operation.skill === 'both') {
            if (actor.autoSkill) {
                const before = actor.autoSkill.amount;
                actor.autoSkill = {
                    ...actor.autoSkill,
                    amount: recordNumberChange(
                        trace,
                        sourceId,
                        modifier.id,
                        operation,
                        actor,
                        'autoSkill.amount',
                        before,
                        before * operation.multiplier,
                        operation.minimum,
                        MAX_SKILL_AMOUNT,
                    ),
                };
            }
        }
        if (operation.skill === 'active' || operation.skill === 'both') {
            if (actor.activeSkill && actor.activeSkill.amount !== undefined) {
                const before = actor.activeSkill.amount;
                actor.activeSkill = {
                    ...actor.activeSkill,
                    amount: recordNumberChange(
                        trace,
                        sourceId,
                        modifier.id,
                        operation,
                        actor,
                        'activeSkill.amount',
                        before,
                        before * operation.multiplier,
                        operation.minimum,
                        MAX_SKILL_AMOUNT,
                    ),
                };
            }
        }
        return;
    }

    if (operation.kind === 'add-burn') {
        const beforeDps = actor.passive.burnDps ?? 0;
        const beforeDuration = actor.passive.burnDuration ?? 0;
        actor.passive.burnDps = recordNumberChange(
            trace,
            sourceId,
            modifier.id,
            operation,
            actor,
            'passive.burnDps',
            beforeDps,
            beforeDps + operation.dpsDelta,
            0,
            MAX_BURN_DPS,
        );
        actor.passive.burnDuration = recordNumberChange(
            trace,
            sourceId,
            modifier.id,
            operation,
            actor,
            'passive.burnDuration',
            beforeDuration,
            beforeDuration + operation.durationDelta,
            0,
            MAX_STATUS_DURATION,
        );
        if (operation.enableOnHit && !actor.passive.burnOnHit) {
            actor.passive.burnOnHit = true;
            trace.push({
                sourceId,
                modifierId: modifier.id,
                operationKind: operation.kind,
                actorId: actor.id,
                field: 'passive.burnOnHit',
                before: false,
                after: true,
                clamped: false,
            });
        }
        return;
    }

    if (operation.kind === 'add-reflect') {
        const beforeChance = actor.passive.reflectMeleeChance ?? 0;
        const beforeDamage = actor.passive.reflectMeleeDamage ?? 0;
        actor.passive.reflectMeleeChance = recordNumberChange(
            trace,
            sourceId,
            modifier.id,
            operation,
            actor,
            'passive.reflectMeleeChance',
            beforeChance,
            beforeChance + operation.chance,
            0,
            1,
        );
        actor.passive.reflectMeleeDamage = recordNumberChange(
            trace,
            sourceId,
            modifier.id,
            operation,
            actor,
            'passive.reflectMeleeDamage',
            beforeDamage,
            beforeDamage + operation.damage,
            0,
            MAX_REFLECT_DAMAGE,
        );
        return;
    }

    if (operation.kind === 'add-active-stun-duration') {
        if (actor.activeSkill?.kind === 'area-stun') {
            const before = actor.activeSkill.duration ?? 0;
            actor.activeSkill = {
                ...actor.activeSkill,
                duration: recordNumberChange(
                    trace,
                    sourceId,
                    modifier.id,
                    operation,
                    actor,
                    'activeSkill.duration',
                    before,
                    before + operation.amount,
                    0,
                    MAX_STATUS_DURATION,
                ),
            };
        }
        return;
    }

    if (operation.kind === 'add-passive-stun-duration') {
        if (
            actor.passive.stunOnHitChance !== undefined
            && actor.passive.stunDuration !== undefined
        ) {
            const before = actor.passive.stunDuration;
            actor.passive.stunDuration = recordNumberChange(
                trace,
                sourceId,
                modifier.id,
                operation,
                actor,
                'passive.stunDuration',
                before,
                before + operation.amount,
                0,
                MAX_STATUS_DURATION,
            );
        }
    }
}

function applyModifier(
    allies: ActorDefinition[],
    sourceId: string,
    modifier: ModifierDefinition,
    trace: ModifierTraceEntry[],
    rules: Map<string, BattleRuleInstance>,
    content: RunContentPack,
): void {
    for (const operation of modifier.operations) {
        validateOperationNumbers(operation, sourceId, modifier.id);
        if (operation.kind === 'add-starting-shield') {
            const matchingActors = allies.filter((actor) => (
                matchesSelector(actor, operation.selector)
            ));
            if (matchingActors.length === 0) {
                continue;
            }
            const definition = content.rules['initial-shield'];
            if (!definition) {
                throw new RunContentError(
                    'invalid-content',
                    `${sourceId}/${modifier.id}: 缺少 initial-shield 规则定义`,
                );
            }
            const ruleId = `${definition.id}:${sourceId}:${modifier.id}`;
            if (!rules.has(ruleId)) {
                rules.set(ruleId, {
                    ...definition,
                    id: ruleId,
                    definitionId: definition.id,
                    parameters: {
                        ...definition.parameters,
                        amount: operation.amount,
                        duration: operation.duration,
                    },
                    actions: definition.actions.map((action) => (
                        action.kind === 'add-shield'
                            ? {
                                ...action,
                                amount: operation.amount,
                                duration: operation.duration,
                            }
                            : { ...action }
                    )),
                    sourceIds: [sourceId],
                });
            }
            for (const actor of matchingActors) {
                trace.push({
                    sourceId,
                    modifierId: modifier.id,
                    operationKind: operation.kind,
                    actorId: actor.id,
                    field: 'battleRule.initial-shield.amount',
                    before: 0,
                    after: operation.amount,
                    clamped: false,
                });
                trace.push({
                    sourceId,
                    modifierId: modifier.id,
                    operationKind: operation.kind,
                    actorId: actor.id,
                    field: 'battleRule.initial-shield.duration',
                    before: 0,
                    after: operation.duration,
                    clamped: false,
                });
            }
            continue;
        }
        for (const actor of allies) {
            applyOperation(actor, sourceId, modifier, operation, trace);
        }
    }
}

function addRule(
    rules: Map<string, BattleRuleInstance>,
    definition: BattleRuleDefinition | undefined,
    sourceId: string,
): void {
    if (!definition) {
        throw new RunContentError(
            'invalid-content',
            `战斗规则定义不存在：${sourceId}`,
        );
    }
    const existing = rules.get(definition.id);
    if (existing) {
        if (!contains(existing.sourceIds, sourceId)) {
            existing.sourceIds.push(sourceId);
        }
        return;
    }
    rules.set(definition.id, {
        ...definition,
        definitionId: definition.id,
        parameters: { ...definition.parameters },
        actions: definition.actions.map((action) => ({ ...action })),
        sourceIds: [sourceId],
    });
}

export function resolveRunLoadout(input: {
    baseAllies: readonly ActorDefinition[];
    reserveAlly?: ActorDefinition;
    selectedBuildSeedId: string;
    acquiredRewardIds: readonly string[];
    acquiredUpgradeIds?: readonly string[];
    content: RunContentPack;
}): RunLoadout {
    const origin = input.content.origins.find(
        (candidate) => candidate.id === input.selectedBuildSeedId,
    );
    if (!origin) {
        throw new Error(`构筑种子不存在：${input.selectedBuildSeedId}`);
    }

    const rewards = input.acquiredRewardIds.map((rewardId) => {
        const reward = input.content.rewards.find((candidate) => candidate.id === rewardId);
        if (!reward) {
            throw new Error(`奖励不存在：${rewardId}`);
        }
        return reward;
    });

    const allies = input.baseAllies.map(cloneActor);
    const reserveAlly = input.reserveAlly ? cloneActor(input.reserveAlly) : null;
    const modifiedActors = reserveAlly ? [...allies, reserveAlly] : allies;
    const trace: ModifierTraceEntry[] = [];
    const sourceIds: string[] = [];
    const routeTags: RouteTag[] = [];
    const ruleMap = new Map<string, BattleRuleInstance>();

    const addSource = (sourceId: string): void => {
        if (!contains(sourceIds, sourceId)) {
            sourceIds.push(sourceId);
        }
    };
    const addRouteTag = (tag: RouteTag): void => {
        if (!contains(routeTags, tag)) {
            routeTags.push(tag);
        }
    };

    addSource(origin.id);
    addRouteTag(origin.routeTag);
    for (const modifier of origin.modifiers) {
        applyModifier(
            modifiedActors,
            origin.id,
            modifier,
            trace,
            ruleMap,
            input.content,
        );
    }
    for (const ruleId of origin.startingRuleIds) {
        addRule(ruleMap, input.content.rules[ruleId], origin.id);
    }

    for (const reward of rewards) {
        addSource(reward.id);
        for (const tag of reward.routeTags) {
            addRouteTag(tag);
        }
        for (const modifier of reward.modifiers) {
            applyModifier(
                modifiedActors,
                reward.id,
                modifier,
                trace,
                ruleMap,
                input.content,
            );
        }
        for (const ruleId of reward.ruleIds) {
            addRule(ruleMap, input.content.rules[ruleId], reward.id);
        }
    }

    for (const upgradeId of input.acquiredUpgradeIds ?? []) {
        const upgrade = input.content.upgrades?.find(
            (candidate) => candidate.id === upgradeId,
        );
        if (!upgrade) {
            throw new Error(`强化不存在：${upgradeId}`);
        }
        addSource(upgrade.id);
        applyModifier(
            modifiedActors,
            upgrade.id,
            upgrade.modifier,
            trace,
            ruleMap,
            input.content,
        );
    }

    for (const crossRule of input.content.crossRules) {
        if (!crossRule.requiredRouteTags.every((tag) => contains(routeTags, tag))) {
            continue;
        }
        addRule(ruleMap, input.content.rules[crossRule.ruleId], crossRule.id);
    }

    const rules: BattleRuleSet = {
        schemaVersion: 1,
        rules: Array.from(ruleMap.values()),
        budget: {
            maxChainDepth: RUN_RULE_MAX_CHAIN_DEPTH,
            maxTriggersPerStep: RUN_RULE_MAX_TRIGGERS_PER_STEP,
        },
    };

    return {
        allies,
        reserveAlly,
        routeTags,
        rules,
        sourceIds,
        trace,
    };
}

export function createRuleTriggerGuard(ruleSet: BattleRuleSet): {
    beginStep: () => void;
    tryTrigger: (
        ruleId: string,
        chainDepth: number,
        derivedFromRuleId?: string,
    ) => RuleTriggerDecision;
} {
    const activeRules = new Map(ruleSet.rules.map((rule) => [
        rule.id,
        rule,
    ]));
    let stepTriggerCount = 0;
    const countsByRule = new Map<string, number>();
    let lastTriggeredRuleId: string | null = null;
    let lastChainDepth = 0;

    const reject = (
        ruleId: string,
        chainDepth: number,
        reason: Exclude<RuleTriggerDecision['reason'], undefined>,
    ): RuleTriggerDecision => ({
        allowed: false,
        reason,
        ruleId,
        chainDepth,
        lastTriggeredRuleId,
        lastChainDepth,
    });

    return {
        beginStep(): void {
            stepTriggerCount = 0;
            countsByRule.clear();
        },
        tryTrigger(
            ruleId: string,
            chainDepth: number,
            derivedFromRuleId?: string,
        ): RuleTriggerDecision {
            const rule = activeRules.get(ruleId);
            if (!rule) {
                return reject(ruleId, chainDepth, 'rule-not-active');
            }
            if (derivedFromRuleId === ruleId) {
                return reject(ruleId, chainDepth, 'self-trigger-blocked');
            }
            if (
                !Number.isSafeInteger(chainDepth)
                || chainDepth < 0
                || chainDepth > Math.min(rule.maxChainDepth, ruleSet.budget.maxChainDepth)
            ) {
                return reject(ruleId, chainDepth, 'chain-depth-exceeded');
            }
            const currentRuleCount = countsByRule.get(ruleId) ?? 0;
            if (
                currentRuleCount >= rule.maxTriggersPerStep
                || stepTriggerCount >= ruleSet.budget.maxTriggersPerStep
            ) {
                return reject(ruleId, chainDepth, 'step-budget-exceeded');
            }
            countsByRule.set(ruleId, currentRuleCount + 1);
            stepTriggerCount += 1;
            lastTriggeredRuleId = ruleId;
            lastChainDepth = chainDepth;
            return {
                allowed: true,
                ruleId,
                chainDepth,
                lastTriggeredRuleId,
                lastChainDepth,
            };
        },
    };
}
