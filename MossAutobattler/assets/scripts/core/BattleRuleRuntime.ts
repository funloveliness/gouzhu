import type {
    BattleRuleTraceEvent,
    BattleTelemetry,
    RuntimeActor,
} from './BattleTypes';
import type {
    BattleRuleAction,
    BattleRuleEvent,
    BattleRuleInstance,
    BattleRuleSet,
} from './run/RunTypes';
import { createRuleTriggerGuard } from './run/RunModifiers.ts';
import {
    RUN_RULE_MAX_CHAIN_DEPTH,
    RUN_RULE_MAX_TRIGGERS_PER_STEP,
} from './run/RunTypes.ts';

export type BattleRuleDamageKind = 'attack' | 'skill' | 'burn' | 'reflect' | 'rule';

export interface BattleRuleEventInput {
    event: BattleRuleEvent;
    sourceActorId?: string;
    targetActorId?: string;
    amount?: number;
    actualDamage?: number;
    damageKind?: BattleRuleDamageKind;
    status?: 'burn' | 'stun' | 'shield';
    oldStatusRemaining?: number;
    targetHadBurn?: boolean;
    timeSeconds: number;
}

export interface BattleRuleExecutionContext {
    ruleId: string;
    ruleDefinitionId: string;
    originId: string;
    ruleSourceIds: string[];
    chainDepth: number;
}

export interface BattleRuleDamageModifier {
    multiplier: number;
    ruleIds: string[];
}

export interface BattleRuleHost {
    readonly actors: RuntimeActor[];
    applyRuleDamage(
        target: RuntimeActor,
        amount: number,
        sourceActorId: string | null,
        context: BattleRuleExecutionContext,
    ): number;
    applyRuleBurn(
        target: RuntimeActor,
        dps: number,
        duration: number,
        sourceActorId: string | null,
        context: BattleRuleExecutionContext,
    ): void;
    applyRuleStun(
        target: RuntimeActor,
        duration: number,
        sourceActorId: string | null,
        context: BattleRuleExecutionContext,
    ): number;
    applyRuleShield(
        target: RuntimeActor,
        amount: number,
        duration: number,
        sourceActorId: string | null,
        context: BattleRuleExecutionContext,
        maximumGained?: number,
    ): number;
    applyRuleHeal(
        target: RuntimeActor,
        amount: number,
        sourceActorId: string | null,
        context: BattleRuleExecutionContext,
    ): number;
}

type RuleSkipReason =
    | 'rule-not-active'
    | 'chain-depth-exceeded'
    | 'self-trigger-blocked'
    | 'step-budget-exceeded'
    | 'cycle-or-cooldown-limit'
    | 'no-effective-target';

export interface BattleRuleValidationIssue {
    field: string;
    message: string;
    ruleId?: string;
    actionIndex?: number;
}

export class BattleRuleValidationError extends Error {
    readonly issue: BattleRuleValidationIssue;

    constructor(issue: BattleRuleValidationIssue) {
        super(`${issue.field}: ${issue.message}`);
        this.name = 'BattleRuleValidationError';
        this.issue = issue;
    }
}

const RULE_KINDS = [
    'initial-shield',
    'ember-death-spread',
    'damage-vs-burning-stunned',
    'burn-damage-to-shield',
    'shield-break-heal',
    'shield-break-stun',
    'stun-break-damage',
] as const;
const RULE_EVENTS = [
    'battle-start',
    'attack-hit',
    'damage-applied',
    'status-applied',
    'status-expired',
    'shield-gained',
    'shield-broken',
    'actor-died',
] as const;
const ACTION_KINDS = [
    'damage',
    'amplify-damage',
    'add-burn',
    'add-stun',
    'add-shield',
    'heal',
] as const;
const ACTION_TARGETS = [
    'source',
    'trigger-target',
    'nearest-enemy',
    'lowest-hp-ally',
    'all-allies',
    'all-enemies',
] as const;

function includesValue<T extends string>(
    values: readonly T[],
    value: unknown,
): value is T {
    return typeof value === 'string' && values.indexOf(value as T) >= 0;
}

function validationFailure(
    field: string,
    message: string,
    ruleId?: string,
    actionIndex?: number,
): never {
    throw new BattleRuleValidationError({
        field,
        message,
        ruleId,
        actionIndex,
    });
}

function validateNonNegativeFinite(
    value: unknown,
    field: string,
    ruleId: string,
    actionIndex?: number,
): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        validationFailure(field, '必须是非负有限数', ruleId, actionIndex);
    }
    return value;
}

function validateDuration(
    value: unknown,
    field: string,
    ruleId: string,
    actionIndex?: number,
): number {
    const number = validateNonNegativeFinite(value, field, ruleId, actionIndex);
    if (number > 30) {
        validationFailure(field, '不能超过 30 秒', ruleId, actionIndex);
    }
    return number;
}

export function validateBattleRuleSet(ruleSet: BattleRuleSet): BattleRuleSet {
    if (!ruleSet || typeof ruleSet !== 'object') {
        validationFailure('ruleSet', '必须是对象');
    }
    if (ruleSet.schemaVersion !== 1) {
        validationFailure('ruleSet.schemaVersion', '必须是 1');
    }
    if (!ruleSet.budget || typeof ruleSet.budget !== 'object') {
        validationFailure('budget', '必须是对象');
    }
    if (
        !Number.isSafeInteger(ruleSet.budget.maxChainDepth)
        || ruleSet.budget.maxChainDepth < 0
        || ruleSet.budget.maxChainDepth > RUN_RULE_MAX_CHAIN_DEPTH
    ) {
        validationFailure(
            'budget.maxChainDepth',
            `必须是 0..${RUN_RULE_MAX_CHAIN_DEPTH} 的安全整数`,
        );
    }
    if (
        !Number.isSafeInteger(ruleSet.budget.maxTriggersPerStep)
        || ruleSet.budget.maxTriggersPerStep <= 0
        || ruleSet.budget.maxTriggersPerStep > RUN_RULE_MAX_TRIGGERS_PER_STEP
    ) {
        validationFailure(
            'budget.maxTriggersPerStep',
            `必须是 1..${RUN_RULE_MAX_TRIGGERS_PER_STEP} 的安全整数`,
        );
    }
    if (!Array.isArray(ruleSet.rules)) {
        validationFailure('rules', '必须是数组');
    }

    const ruleIds = new Set<string>();
    for (let ruleIndex = 0; ruleIndex < ruleSet.rules.length; ruleIndex += 1) {
        const rule = ruleSet.rules[ruleIndex];
        const basePath = `rules[${ruleIndex}]`;
        if (!rule || typeof rule !== 'object') {
            validationFailure(basePath, '必须是对象');
        }
        if (typeof rule.id !== 'string' || rule.id.trim().length === 0) {
            validationFailure(`${basePath}.id`, '必须是非空字符串');
        }
        if (ruleIds.has(rule.id)) {
            validationFailure(`${basePath}.id`, `规则 ID 重复：${rule.id}`, rule.id);
        }
        ruleIds.add(rule.id);
        if (
            typeof rule.definitionId !== 'string'
            || rule.definitionId.trim().length === 0
        ) {
            validationFailure(
                `${basePath}.definitionId`,
                '必须是非空字符串',
                rule.id,
            );
        }
        if (
            !Array.isArray(rule.sourceIds)
            || rule.sourceIds.length === 0
            || rule.sourceIds.some((sourceId) => (
                typeof sourceId !== 'string' || sourceId.trim().length === 0
            ))
        ) {
            validationFailure(
                `${basePath}.sourceIds`,
                '必须是非空稳定 ID 数组',
                rule.id,
            );
        }
        if (!includesValue(RULE_KINDS, rule.kind)) {
            validationFailure(`${basePath}.kind`, '未知规则类型', rule.id);
        }
        if (!includesValue(RULE_EVENTS, rule.event)) {
            validationFailure(`${basePath}.event`, '未知触发事件', rule.id);
        }
        if (
            !Number.isSafeInteger(rule.maxChainDepth)
            || rule.maxChainDepth < 0
            || rule.maxChainDepth > RUN_RULE_MAX_CHAIN_DEPTH
        ) {
            validationFailure(
                `${basePath}.maxChainDepth`,
                `必须是 0..${RUN_RULE_MAX_CHAIN_DEPTH} 的安全整数`,
                rule.id,
            );
        }
        if (
            !Number.isSafeInteger(rule.maxTriggersPerStep)
            || rule.maxTriggersPerStep <= 0
            || rule.maxTriggersPerStep > RUN_RULE_MAX_TRIGGERS_PER_STEP
        ) {
            validationFailure(
                `${basePath}.maxTriggersPerStep`,
                `必须是 1..${RUN_RULE_MAX_TRIGGERS_PER_STEP} 的安全整数`,
                rule.id,
            );
        }
        if (!Array.isArray(rule.actions)) {
            validationFailure(`${basePath}.actions`, '必须是数组', rule.id);
        }

        for (let actionIndex = 0; actionIndex < rule.actions.length; actionIndex += 1) {
            validateRuleAction(
                rule.actions[actionIndex],
                `${basePath}.actions[${actionIndex}]`,
                rule.id,
                actionIndex,
            );
        }
        validateRuleParameters(rule, basePath, rule.id);
    }
    return ruleSet;
}

function validateRuleAction(
    action: BattleRuleAction,
    path: string,
    ruleId: string,
    actionIndex: number,
): void {
    if (!action || typeof action !== 'object') {
        validationFailure(path, '必须是对象', ruleId, actionIndex);
    }
    if (!includesValue(ACTION_KINDS, action.kind)) {
        validationFailure(`${path}.kind`, '未知 action 类型', ruleId, actionIndex);
    }
    if (!includesValue(ACTION_TARGETS, action.target)) {
        validationFailure(`${path}.target`, '未知 action target', ruleId, actionIndex);
    }
    const maxTargets = (action as BattleRuleAction & { maxTargets?: number }).maxTargets;
    if (
        maxTargets !== undefined
        && (
            !Number.isSafeInteger(maxTargets)
            || maxTargets <= 0
            || maxTargets > RUN_RULE_MAX_TRIGGERS_PER_STEP
        )
    ) {
        validationFailure(
            `${path}.maxTargets`,
            `必须是 1..${RUN_RULE_MAX_TRIGGERS_PER_STEP} 的安全整数`,
            ruleId,
            actionIndex,
        );
    }

    if (action.kind === 'damage') {
        validateNonNegativeFinite(action.amount, `${path}.amount`, ruleId, actionIndex);
        if (action.damageType !== 'fixed' && action.damageType !== 'multiplier') {
            validationFailure(`${path}.damageType`, '未知伤害倍率类型', ruleId, actionIndex);
        }
        return;
    }
    if (action.kind === 'amplify-damage') {
        const multiplier = validateNonNegativeFinite(
            action.multiplier,
            `${path}.multiplier`,
            ruleId,
            actionIndex,
        );
        if (multiplier <= 0 || action.oncePerDamageEvent !== true) {
            validationFailure(`${path}.multiplier`, '增伤倍率必须大于 0', ruleId, actionIndex);
        }
        return;
    }
    if (action.kind === 'add-burn') {
        const dps = validateNonNegativeFinite(
            action.dps,
            `${path}.dps`,
            ruleId,
            actionIndex,
        );
        if (dps > 100) {
            validationFailure(`${path}.dps`, '不能超过 100', ruleId, actionIndex);
        }
        validateDuration(action.duration, `${path}.duration`, ruleId, actionIndex);
        if (action.selfTriggering !== false) {
            validationFailure(`${path}.selfTriggering`, '必须为 false', ruleId, actionIndex);
        }
        return;
    }
    if (action.kind === 'add-stun') {
        validateDuration(action.duration, `${path}.duration`, ruleId, actionIndex);
        return;
    }
    if (action.kind === 'add-shield') {
        const amount = validateNonNegativeFinite(
            action.amount,
            `${path}.amount`,
            ruleId,
            actionIndex,
        );
        if (amount > 1000) {
            validationFailure(`${path}.amount`, '不能超过 1000', ruleId, actionIndex);
        }
        validateDuration(action.duration, `${path}.duration`, ruleId, actionIndex);
        return;
    }
    if (action.kind === 'heal') {
        const amount = validateNonNegativeFinite(
            action.amount,
            `${path}.amount`,
            ruleId,
            actionIndex,
        );
        if (amount > 1000) {
            validationFailure(`${path}.amount`, '不能超过 1000', ruleId, actionIndex);
        }
    }
}

function validateRuleParameters(
    rule: BattleRuleInstance,
    basePath: string,
    ruleId: string,
): void {
    if (!rule.parameters || typeof rule.parameters !== 'object') {
        validationFailure(`${basePath}.parameters`, '必须是对象', ruleId);
    }
    for (const key of Object.keys(rule.parameters)) {
        const value = rule.parameters[key];
        if (typeof value === 'number') {
            const path = `${basePath}.parameters.${key}`;
            validateNonNegativeFinite(value, path, ruleId);
            if (key === 'radius' && value > 10_000) {
                validationFailure(path, '不能超过 10000', ruleId);
            }
            if (key === 'maxTargets' && (
                !Number.isSafeInteger(value)
                || value <= 0
                || value > RUN_RULE_MAX_TRIGGERS_PER_STEP
            )) {
                validationFailure(path, '必须是非负安全整数', ruleId);
            }
            if (key === 'conversion' && value > 1) {
                validationFailure(path, '不能超过 1', ruleId);
            }
            if (key === 'maxShieldPerTrigger' && value > 1000) {
                validationFailure(path, '不能超过 1000', ruleId);
            }
        }
    }
}

type RuleTelemetrySnapshot = Pick<
    BattleTelemetry,
    | 'ruleTriggerCounts'
    | 'ruleDamageByRule'
    | 'ruleShieldByRule'
    | 'maxObservedChainDepth'
    | 'budgetExhaustedCount'
    | 'lastTriggeredRuleId'
    | 'lastChainDepth'
    | 'ruleEvents'
>;

function distanceSquared(left: RuntimeActor, right: RuntimeActor): number {
    const dx = left.position.x - right.position.x;
    const dy = left.position.y - right.position.y;
    return dx * dx + dy * dy;
}

function byId(left: RuntimeActor, right: RuntimeActor): number {
    if (left.id < right.id) {
        return -1;
    }
    if (left.id > right.id) {
        return 1;
    }
    return 0;
}

function addRecord(record: Record<string, number>, key: string, value: number): void {
    record[key] = (record[key] ?? 0) + value;
}

export class BattleRuleRuntime {
    private readonly host: BattleRuleHost;
    private readonly ruleSet: BattleRuleSet;
    private readonly guard: ReturnType<typeof createRuleTriggerGuard>;
    private readonly ruleTriggerCounts: Record<string, number> = {};
    private readonly ruleDamageByRule: Record<string, number> = {};
    private readonly ruleShieldByRule: Record<string, number> = {};
    private readonly ruleEvents: BattleRuleTraceEvent[] = [];
    private readonly cycleTriggers = new Set<string>();
    private readonly actorCooldownTriggers: Record<string, number> = {};
    private readonly pendingEvents: Array<{
        input: BattleRuleEventInput;
        derivedFromRuleId?: string;
        chainDepth: number;
    }> = [];
    private processingEvents = false;
    private maxObservedChainDepth = 0;
    private budgetExhaustedCount = 0;
    private lastTriggeredRuleId: string | null = null;
    private lastChainDepth = 0;

    constructor(host: BattleRuleHost, ruleSet: BattleRuleSet) {
        const validatedRuleSet = validateBattleRuleSet(ruleSet);
        this.host = host;
        this.ruleSet = validatedRuleSet;
        this.guard = createRuleTriggerGuard(validatedRuleSet);
    }

    beginStep(): void {
        this.guard.beginStep();
    }

    getDamageMultiplier(
        target: RuntimeActor,
        amount: number,
        damageKind: BattleRuleDamageKind,
        chainDepth: number,
        derivedFromRuleId?: string,
    ): BattleRuleDamageModifier {
        if (
            !target.alive
            || !Number.isFinite(amount)
            || amount <= 0
            || (damageKind !== 'attack' && damageKind !== 'skill' && damageKind !== 'burn')
        ) {
            return { multiplier: 1, ruleIds: [] };
        }

        let multiplier = 1;
        const ruleIds: string[] = [];
        for (const rule of this.ruleSet.rules) {
            if (
                rule.kind !== 'damage-vs-burning-stunned'
                || target.burnRemaining <= 0
                || target.stunRemaining <= 0
            ) {
                continue;
            }
            if (chainDepth > RUN_RULE_MAX_CHAIN_DEPTH) {
                this.recordSkip(rule, 'chain-depth-exceeded', chainDepth, target.id);
                continue;
            }
            const decision = this.guard.tryTrigger(
                rule.id,
                chainDepth,
                derivedFromRuleId,
            );
            if (!decision.allowed) {
                this.recordSkip(rule, decision.reason, chainDepth, target.id);
                continue;
            }
            this.recordTrigger(rule, 'damage-applied', chainDepth, undefined, target.id);
            for (const action of rule.actions) {
                if (action.kind === 'amplify-damage') {
                    multiplier *= action.multiplier;
                    ruleIds.push(rule.id);
                }
            }
        }
        return { multiplier, ruleIds };
    }

    handleEvent(
        input: BattleRuleEventInput,
        derivedFromRuleId?: string,
        chainDepth = 0,
    ): void {
        this.pendingEvents.push({ input, derivedFromRuleId, chainDepth });
        if (this.processingEvents) {
            return;
        }

        this.processingEvents = true;
        try {
            while (this.pendingEvents.length > 0) {
                const next = this.pendingEvents.shift()!;
                this.processEvent(
                    next.input,
                    next.derivedFromRuleId,
                    next.chainDepth,
                );
            }
        } finally {
            this.processingEvents = false;
        }
    }

    private processEvent(
        input: BattleRuleEventInput,
        derivedFromRuleId: string | undefined,
        chainDepth: number,
    ): void {
        for (const rule of this.ruleSet.rules) {
            // 伤害前修正必须走 getDamageMultiplier()，避免与 damage-applied 重复触发。
            if (rule.kind === 'damage-vs-burning-stunned') {
                continue;
            }
            if (rule.event !== input.event || !this.matchesCondition(rule, input)) {
                continue;
            }
            if (chainDepth > RUN_RULE_MAX_CHAIN_DEPTH) {
                this.recordSkip(rule, 'chain-depth-exceeded', chainDepth, input.targetActorId);
                continue;
            }
            if (!this.hasAnyEffectiveAction(rule, input)) {
                this.recordSkip(
                    rule,
                    'no-effective-target',
                    chainDepth,
                    input.targetActorId,
                );
                continue;
            }
            if (!this.passesCycleAndCooldown(rule, input)) {
                this.recordSkip(rule, 'cycle-or-cooldown-limit', chainDepth, input.targetActorId);
                continue;
            }

            const decision = this.guard.tryTrigger(
                rule.id,
                chainDepth,
                derivedFromRuleId,
            );
            if (!decision.allowed) {
                this.recordSkip(rule, decision.reason, chainDepth, input.targetActorId);
                continue;
            }

            const trace = this.recordTrigger(
                rule,
                input.event,
                chainDepth,
                input.sourceActorId,
                input.targetActorId,
            );
            this.markCycleAndCooldown(rule, input);
            this.executeActions(rule, input, chainDepth, trace);
        }
    }

    getTelemetrySnapshot(): RuleTelemetrySnapshot {
        return JSON.parse(JSON.stringify({
            ruleTriggerCounts: this.ruleTriggerCounts,
            ruleDamageByRule: this.ruleDamageByRule,
            ruleShieldByRule: this.ruleShieldByRule,
            maxObservedChainDepth: this.maxObservedChainDepth,
            budgetExhaustedCount: this.budgetExhaustedCount,
            lastTriggeredRuleId: this.lastTriggeredRuleId,
            lastChainDepth: this.lastChainDepth,
            ruleEvents: this.ruleEvents,
        })) as RuleTelemetrySnapshot;
    }

    recordDamageContribution(ruleId: string, amount: number): void {
        if (Number.isFinite(amount) && amount > 0) {
            addRecord(this.ruleDamageByRule, ruleId, amount);
            for (let index = this.ruleEvents.length - 1; index >= 0; index -= 1) {
                const trace = this.ruleEvents[index];
                if (trace.ruleId === ruleId && trace.outcome === 'triggered') {
                    trace.damage = (trace.damage ?? 0) + amount;
                    break;
                }
            }
        }
    }

    private matchesCondition(rule: BattleRuleInstance, input: BattleRuleEventInput): boolean {
        if (rule.kind === 'ember-death-spread') {
            return input.event === 'actor-died' && input.targetHadBurn === true;
        }
        if (rule.kind === 'burn-damage-to-shield') {
            const source = input.sourceActorId
                ? this.host.actors.find((actor) => actor.id === input.sourceActorId)
                : undefined;
            return input.event === 'damage-applied'
                && input.damageKind === 'burn'
                && (input.actualDamage ?? 0) > 0
                && Boolean(source?.alive);
        }
        if (rule.kind === 'stun-break-damage') {
            return input.event === 'status-applied'
                && input.status === 'stun'
                && (input.oldStatusRemaining ?? 1) <= 0;
        }
        return true;
    }

    private passesCycleAndCooldown(
        rule: BattleRuleInstance,
        input: BattleRuleEventInput,
    ): boolean {
        const target = input.targetActorId
            ? this.host.actors.find((actor) => actor.id === input.targetActorId)
            : undefined;
        if (
            (rule.kind === 'shield-break-heal' || rule.kind === 'shield-break-stun')
            && target
        ) {
            return !this.cycleTriggers.has(
                `${rule.id}|${target.id}|shield|${target.shieldCycleId}`,
            );
        }
        if (rule.kind === 'stun-break-damage' && target) {
            return !this.cycleTriggers.has(
                `${rule.id}|${target.id}|stun|${target.stunCycleId}`,
            );
        }
        if (rule.kind === 'burn-damage-to-shield' && input.sourceActorId) {
            const key = `${rule.id}|${input.sourceActorId}`;
            const cooldown = Number(rule.parameters.cooldownPerActor ?? 1);
            const lastTime = this.actorCooldownTriggers[key];
            return lastTime === undefined || input.timeSeconds - lastTime >= cooldown;
        }
        return true;
    }

    private markCycleAndCooldown(
        rule: BattleRuleInstance,
        input: BattleRuleEventInput,
    ): void {
        const target = input.targetActorId
            ? this.host.actors.find((actor) => actor.id === input.targetActorId)
            : undefined;
        if (
            (rule.kind === 'shield-break-heal' || rule.kind === 'shield-break-stun')
            && target
        ) {
            this.cycleTriggers.add(
                `${rule.id}|${target.id}|shield|${target.shieldCycleId}`,
            );
        } else if (rule.kind === 'stun-break-damage' && target) {
            this.cycleTriggers.add(
                `${rule.id}|${target.id}|stun|${target.stunCycleId}`,
            );
        } else if (rule.kind === 'burn-damage-to-shield' && input.sourceActorId) {
            this.actorCooldownTriggers[`${rule.id}|${input.sourceActorId}`]
                = input.timeSeconds;
        }
    }

    private executeActions(
        rule: BattleRuleInstance,
        input: BattleRuleEventInput,
        chainDepth: number,
        trace: BattleRuleTraceEvent,
    ): void {
        const context: BattleRuleExecutionContext = {
            ruleId: rule.id,
            ruleDefinitionId: rule.definitionId,
            originId: rule.sourceIds[0] ?? rule.definitionId,
            ruleSourceIds: [...rule.sourceIds],
            chainDepth: chainDepth + 1,
        };

        for (const action of rule.actions) {
            if (action.kind === 'amplify-damage') {
                continue;
            }
            const targets = this.resolveTargets(rule, action, input);
            const effectiveTargets = targets.filter((target) => (
                this.isActionEffective(rule, action, input, target)
            ));
            if (effectiveTargets.length === 0) {
                this.ruleEvents.push({
                    event: input.event,
                    ruleId: rule.id,
                    ruleDefinitionId: rule.definitionId,
                    originId: rule.sourceIds[0] ?? rule.definitionId,
                    ruleSourceIds: [...rule.sourceIds],
                    sourceActorId: input.sourceActorId,
                    targetActorId: input.targetActorId,
                    chainDepth,
                    outcome: 'skipped',
                    skippedReason: 'no-effective-target',
                });
                continue;
            }
            for (const target of effectiveTargets) {
                if (!target.alive) {
                    continue;
                }
                this.executeAction(
                    rule,
                    action,
                    input,
                    target,
                    context,
                    trace,
                );
            }
        }
    }

    private executeAction(
        rule: BattleRuleInstance,
        action: BattleRuleAction,
        input: BattleRuleEventInput,
        target: RuntimeActor,
        context: BattleRuleExecutionContext,
        trace: BattleRuleTraceEvent,
    ): void {
        if (action.kind === 'damage') {
            const amount = action.damageType === 'multiplier'
                ? (input.amount ?? 0) * action.amount
                : action.amount;
            const dealt = this.host.applyRuleDamage(
                target,
                amount,
                input.sourceActorId ?? null,
                context,
            );
            addRecord(this.ruleDamageByRule, rule.id, dealt);
            trace.damage = (trace.damage ?? 0) + dealt;
            return;
        }
        if (action.kind === 'add-burn') {
            this.host.applyRuleBurn(
                target,
                action.dps,
                action.duration,
                input.sourceActorId ?? null,
                context,
            );
            trace.status = 'burn';
            trace.statusDuration = Math.max(trace.statusDuration ?? 0, action.duration);
            return;
        }
        if (action.kind === 'add-stun') {
            const duration = this.host.applyRuleStun(
                target,
                action.duration,
                input.sourceActorId ?? null,
                context,
            );
            trace.status = 'stun';
            trace.statusDuration = Math.max(trace.statusDuration ?? 0, duration);
            return;
        }
        if (action.kind === 'add-shield') {
            const conversion = Number(rule.parameters.conversion ?? 1);
            const maximum = Number(rule.parameters.maxShieldPerTrigger ?? Number.MAX_SAFE_INTEGER);
            const amount = rule.kind === 'burn-damage-to-shield'
                ? (input.actualDamage ?? 0) * conversion
                : action.amount;
            const gained = this.host.applyRuleShield(
                target,
                amount,
                action.duration,
                input.sourceActorId ?? null,
                context,
                rule.kind === 'burn-damage-to-shield' ? maximum : undefined,
            );
            addRecord(this.ruleShieldByRule, rule.id, gained);
            trace.shield = (trace.shield ?? 0) + gained;
            trace.status = 'shield';
            trace.statusDuration = Math.max(trace.statusDuration ?? 0, action.duration);
            return;
        }
        if (action.kind === 'heal') {
            const healed = this.host.applyRuleHeal(
                target,
                action.amount,
                input.sourceActorId ?? null,
                context,
            );
            trace.healing = (trace.healing ?? 0) + healed;
        }
    }

    private hasAnyEffectiveAction(
        rule: BattleRuleInstance,
        input: BattleRuleEventInput,
    ): boolean {
        return rule.actions.some((action) => {
            if (action.kind === 'amplify-damage') {
                return true;
            }
            return this.resolveTargets(rule, action, input).some((target) => (
                this.isActionEffective(rule, action, input, target)
            ));
        });
    }

    private isActionEffective(
        rule: BattleRuleInstance,
        action: BattleRuleAction,
        input: BattleRuleEventInput,
        target: RuntimeActor,
    ): boolean {
        if (!target.alive) {
            return false;
        }
        if (action.kind === 'damage') {
            return action.amount > 0;
        }
        if (action.kind === 'amplify-damage') {
            return action.multiplier > 1;
        }
        if (action.kind === 'add-burn') {
            return action.dps > 0 && action.duration > 0;
        }
        if (action.kind === 'add-stun') {
            return action.duration > 0;
        }
        if (action.kind === 'add-shield') {
            if (rule.kind === 'burn-damage-to-shield') {
                return (input.actualDamage ?? 0) > 0 && action.duration > 0;
            }
            return action.amount > 0 && action.duration > 0;
        }
        if (action.kind === 'heal') {
            return action.amount > 0 && target.hp < target.maxHp;
        }
        return false;
    }

    private resolveTargets(
        rule: BattleRuleInstance,
        action: BattleRuleAction,
        input: BattleRuleEventInput,
    ): RuntimeActor[] {
        const source = input.sourceActorId
            ? this.host.actors.find((actor) => actor.id === input.sourceActorId)
            : undefined;
        const triggerTarget = input.targetActorId
            ? this.host.actors.find((actor) => actor.id === input.targetActorId)
            : undefined;
        const reference = triggerTarget ?? source;
        const configuredMaxTargets = 'maxTargets' in action
            ? action.maxTargets
            : undefined;
        const maxTargets = Math.max(
            0,
            Math.floor(configuredMaxTargets ?? Number.MAX_SAFE_INTEGER),
        );

        if (action.target === 'source') {
            return source?.alive ? [source] : [];
        }
        if (action.target === 'trigger-target') {
            return triggerTarget?.alive ? [triggerTarget] : [];
        }
        if (action.target === 'all-allies') {
            const team = source?.team ?? triggerTarget?.team ?? 'ally';
            return this.host.actors
                .filter((actor) => actor.alive && actor.team === team)
                .sort(byId)
                .slice(0, maxTargets);
        }
        if (action.target === 'all-enemies') {
            const team = source?.team ?? triggerTarget?.team ?? 'ally';
            const enemyTeam = team === 'ally' ? 'enemy' : 'ally';
            return this.host.actors
                .filter((actor) => actor.alive && actor.team === enemyTeam)
                .sort(byId)
                .slice(0, maxTargets);
        }
        if (action.target === 'lowest-hp-ally') {
            const team = rule.kind === 'shield-break-heal'
                ? triggerTarget?.team ?? source?.team ?? 'ally'
                : source?.team ?? triggerTarget?.team ?? 'ally';
            return this.host.actors
                .filter((actor) => (
                    actor.alive
                    && actor.team === team
                    && (
                        rule.kind !== 'shield-break-heal'
                        || actor.id !== triggerTarget?.id
                    )
                ))
                .sort((left, right) => (
                    left.hp / left.maxHp - right.hp / right.maxHp
                    || byId(left, right)
                ))
                .slice(0, Math.min(1, maxTargets));
        }
        if (action.target === 'nearest-enemy' && reference) {
            const enemyTeam = rule.kind === 'ember-death-spread'
                ? reference.team
                : reference.team === 'ally' ? 'enemy' : 'ally';
            const radius = Number(rule.parameters.radius ?? Number.POSITIVE_INFINITY);
            const radiusSquared = radius * radius;
            return this.host.actors
                .filter((actor) => (
                    actor.alive
                    && actor.team === enemyTeam
                    && distanceSquared(reference, actor) <= radiusSquared
                ))
                .sort((left, right) => (
                    distanceSquared(reference, left)
                    - distanceSquared(reference, right)
                    || byId(left, right)
                ))
                .slice(0, maxTargets);
        }
        return [];
    }

    private recordTrigger(
        rule: BattleRuleInstance,
        event: string,
        chainDepth: number,
        sourceActorId?: string,
        targetActorId?: string,
    ): BattleRuleTraceEvent {
        addRecord(this.ruleTriggerCounts, rule.id, 1);
        this.maxObservedChainDepth = Math.max(this.maxObservedChainDepth, chainDepth);
        this.lastTriggeredRuleId = rule.id;
        this.lastChainDepth = chainDepth;
        const trace: BattleRuleTraceEvent = {
            event,
            ruleId: rule.id,
            ruleDefinitionId: rule.definitionId,
            originId: rule.sourceIds[0] ?? rule.definitionId,
            ruleSourceIds: [...rule.sourceIds],
            sourceActorId,
            targetActorId,
            chainDepth,
            outcome: 'triggered',
        };
        this.ruleEvents.push(trace);
        return trace;
    }

    private recordSkip(
        rule: BattleRuleInstance,
        reason: RuleSkipReason,
        chainDepth: number,
        targetActorId?: string,
    ): void {
        this.countBudget(reason);
        this.ruleEvents.push({
            event: rule.event,
            ruleId: rule.id,
            ruleDefinitionId: rule.definitionId,
            originId: rule.sourceIds[0] ?? rule.definitionId,
            ruleSourceIds: [...rule.sourceIds],
            targetActorId,
            chainDepth,
            outcome: 'skipped',
            skippedReason: reason,
        });
    }

    private countBudget(reason: RuleSkipReason): void {
        if (
            reason === 'step-budget-exceeded'
            || reason === 'chain-depth-exceeded'
        ) {
            this.budgetExhaustedCount += 1;
        }
    }
}
