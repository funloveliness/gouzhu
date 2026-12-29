import type {
    ActiveSkillDefinition,
    ActorDefinition,
    ArenaBounds,
    BattleEvent,
    BattleOutcome,
    BattlePoint,
    BattleTelemetry,
    CombatBehaviorDefinition,
    RuntimeActor,
    SkillCastResult,
} from './BattleTypes';
import { moveActorTowardTarget } from './BattleMovement.ts';
import { selectTarget } from './BattleTargeting.ts';
import { applySoftAvoidance } from './SoftAvoidance.ts';
import {
    BattleRuleRuntime,
    validateBattleRuleSet,
    type BattleRuleDamageKind,
    type BattleRuleEventInput,
    type BattleRuleExecutionContext,
    type BattleRuleHost,
} from './BattleRuleRuntime.ts';
import {
    RUN_RULE_MAX_CHAIN_DEPTH,
    RUN_RULE_MAX_TRIGGERS_PER_STEP,
} from './run/RunTypes.ts';
import type { BattleRuleSet } from './run/RunTypes';

const DEFAULT_ARENA: ArenaBounds = {
    minX: -380,
    maxX: 380,
    minY: -150,
    maxY: 150,
};

const DEFAULT_BEHAVIOR: CombatBehaviorDefinition = {
    movement: {
        kind: 'melee',
        chaseRange: 600,
        preferredRange: 36,
        rangeTolerance: 5,
    },
    targeting: {
        retargetInterval: 0.3,
        switchMargin: 20,
        focusBonus: 200,
    },
    avoidance: {
        friendlyWeight: 0,
        hostileWeight: 0,
        maxSpeed: 16,
        padding: 5,
        holdAttackScale: 0.3,
    },
};

const EMPTY_RULE_SET: BattleRuleSet = {
    schemaVersion: 1,
    rules: [],
    budget: {
        maxChainDepth: RUN_RULE_MAX_CHAIN_DEPTH,
        maxTriggersPerStep: RUN_RULE_MAX_TRIGGERS_PER_STEP,
    },
};

function emptyTelemetry(): BattleTelemetry {
    return {
        outcome: 'ongoing',
        elapsedTime: 0,
        damageDealtByTeam: {},
        damageTakenByTeam: {},
        healingByTeam: {},
        shieldGainedByTeam: {},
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

export function evaluateOutcome(alliesAlive: number, enemiesAlive: number): BattleOutcome {
    if (alliesAlive <= 0 && enemiesAlive <= 0) {
        return 'draw';
    }
    if (enemiesAlive <= 0) {
        return 'victory';
    }
    if (alliesAlive <= 0) {
        return 'defeat';
    }
    return 'ongoing';
}

export function distanceBetween(a: BattlePoint, b: BattlePoint): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

function clonePoint(point: BattlePoint): BattlePoint {
    return { x: point.x, y: point.y };
}

export class BattleSimulation {
    readonly actors: RuntimeActor[] = [];

    private readonly arena: ArenaBounds;
    private readonly ruleRuntime: BattleRuleRuntime;
    private readonly telemetry: BattleTelemetry = emptyTelemetry();
    private pendingEvents: BattleEvent[] = [];
    private activeEvents: BattleEvent[] = [];
    private paused = false;
    private outcome: BattleOutcome = 'ongoing';
    private focusTargetId: string | null = null;
    private randomState: number;
    private elapsedTime = 0;

    constructor(
        definitions: ActorDefinition[],
        seed = 20261203,
        arena: ArenaBounds = DEFAULT_ARENA,
        ruleSet: BattleRuleSet = EMPTY_RULE_SET,
    ) {
        const validatedRuleSet = validateBattleRuleSet(ruleSet);
        this.arena = { ...arena };
        this.randomState = seed >>> 0;
        for (const definition of definitions) {
            this.actors.push(this.createRuntimeActor(definition));
        }
        const host: BattleRuleHost = {
            actors: this.actors,
            applyRuleDamage: (target, amount, sourceActorId, context) => (
                this.applyDamage(
                    target,
                    amount,
                    sourceActorId,
                    'rule',
                    this.activeEvents,
                    context,
                )
            ),
            applyRuleBurn: (target, dps, duration, sourceActorId, context) => {
                this.applyBurn(
                    target,
                    dps,
                    duration,
                    sourceActorId,
                    this.activeEvents,
                    context,
                );
            },
            applyRuleStun: (target, duration, sourceActorId, context) => (
                this.applyStun(
                    target,
                    duration,
                    sourceActorId,
                    this.activeEvents,
                    context,
                )
            ),
            applyRuleShield: (
                target,
                amount,
                duration,
                sourceActorId,
                context,
                maximumGained,
            ) => (
                this.applyShield(
                    target,
                    amount,
                    duration,
                    sourceActorId,
                    this.activeEvents,
                    context,
                    maximumGained,
                )
            ),
            applyRuleHeal: (target, amount, sourceActorId, context) => (
                this.applyHeal(
                    target,
                    amount,
                    sourceActorId,
                    this.activeEvents,
                    context,
                )
            ),
        };
        this.ruleRuntime = new BattleRuleRuntime(host, validatedRuleSet);

        this.activeEvents = [];
        this.ruleRuntime.beginStep();
        this.ruleRuntime.handleEvent({
            event: 'battle-start',
            timeSeconds: 0,
        });
        this.pendingEvents = this.activeEvents;
    }

    update(dt: number): BattleEvent[] {
        const events = this.pendingEvents.splice(0);
        this.activeEvents = events;
        if (this.paused || this.outcome !== 'ongoing' || dt < 0) {
            return events;
        }

        const elapsed = Math.min(dt, 0.25);
        this.ruleRuntime.beginStep();
        this.elapsedTime += elapsed;
        this.tickTimers(elapsed, events);
        this.clearDeadFocus();

        if (this.outcome !== 'ongoing') {
            this.finishBattle(events);
            return events;
        }

        const attackTargets = new Map<string, RuntimeActor>();
        for (const actor of this.actors) {
            if (!actor.alive || actor.stunRemaining > 0) {
                continue;
            }

            actor.retargetRemaining = Math.max(0, actor.retargetRemaining - elapsed);
            const currentTarget = actor.targetId ? this.getActor(actor.targetId) : undefined;
            const currentDistance = currentTarget
                ? distanceBetween(actor.position, currentTarget.position)
                : Number.POSITIVE_INFINITY;
            const currentInvalid = !currentTarget
                || !currentTarget.alive
                || currentTarget.team === actor.team
                || currentDistance > actor.behavior.movement.chaseRange;
            const target = currentInvalid || actor.retargetRemaining <= 0
                ? this.chooseTarget(actor)
                : currentTarget;
            actor.targetId = target?.id ?? null;
            if (!target) {
                continue;
            }

            moveActorTowardTarget(actor, target, elapsed, this.arena);
            const distance = distanceBetween(actor.position, target.position);
            if (distance <= actor.attackRange) {
                attackTargets.set(actor.id, target);
                if (actor.attackCooldownRemaining <= 0) {
                    this.performAttack(actor, target, events);
                }
            }
        }

        applySoftAvoidance(this.actors, elapsed, this.arena, attackTargets);
        this.finishBattle(events);
        return events;
    }

    setPaused(paused: boolean): void {
        this.paused = paused;
    }

    isPaused(): boolean {
        return this.paused;
    }

    togglePaused(): boolean {
        this.paused = !this.paused;
        return this.paused;
    }

    setFocus(targetId: string | null): boolean {
        if (targetId === null) {
            this.focusTargetId = null;
            return true;
        }

        const target = this.getActor(targetId);
        if (!target || !target.alive || target.team !== 'enemy') {
            return false;
        }

        this.focusTargetId = targetId;
        for (const actor of this.getLivingAllies()) {
            actor.retargetRemaining = 0;
        }
        return true;
    }

    getFocusTargetId(): string | null {
        return this.focusTargetId;
    }

    getActor(id: string): RuntimeActor | undefined {
        return this.actors.find((actor) => actor.id === id);
    }

    getLivingAllies(): RuntimeActor[] {
        return this.actors.filter((actor) => actor.team === 'ally' && actor.alive);
    }

    getLivingEnemies(): RuntimeActor[] {
        return this.actors.filter((actor) => actor.team === 'enemy' && actor.alive);
    }

    getOutcome(): BattleOutcome {
        return this.outcome;
    }

    getElapsedTime(): number {
        return this.elapsedTime;
    }

    getTelemetry(): BattleTelemetry {
        const ruleTelemetry = this.ruleRuntime.getTelemetrySnapshot();
        const snapshot: BattleTelemetry = {
            ...this.telemetry,
            outcome: this.outcome,
            elapsedTime: this.elapsedTime,
            damageDealtByTeam: { ...this.telemetry.damageDealtByTeam },
            damageTakenByTeam: { ...this.telemetry.damageTakenByTeam },
            healingByTeam: { ...this.telemetry.healingByTeam },
            shieldGainedByTeam: { ...this.telemetry.shieldGainedByTeam },
            statusAppliedCounts: { ...this.telemetry.statusAppliedCounts },
            ruleTriggerCounts: { ...ruleTelemetry.ruleTriggerCounts },
            ruleDamageByRule: { ...ruleTelemetry.ruleDamageByRule },
            ruleShieldByRule: { ...ruleTelemetry.ruleShieldByRule },
            maxObservedChainDepth: ruleTelemetry.maxObservedChainDepth,
            budgetExhaustedCount: ruleTelemetry.budgetExhaustedCount,
            lastTriggeredRuleId: ruleTelemetry.lastTriggeredRuleId,
            lastChainDepth: ruleTelemetry.lastChainDepth,
            ruleEvents: ruleTelemetry.ruleEvents,
        };
        return JSON.parse(JSON.stringify(snapshot)) as BattleTelemetry;
    }

    castActive(actorId: string, target?: BattlePoint): SkillCastResult {
        if (this.outcome !== 'ongoing') {
            return { ok: false, reason: 'battle-ended', events: [] };
        }

        const actor = this.getActor(actorId);
        if (!actor) {
            return { ok: false, reason: 'missing-actor', events: [] };
        }
        if (actor.team !== 'ally' || !actor.alive) {
            return { ok: false, reason: 'not-ally', events: [] };
        }
        if (!actor.activeSkill) {
            return { ok: false, reason: 'no-skill', events: [] };
        }
        if (actor.activeCooldownRemaining > 0) {
            return { ok: false, reason: 'cooling-down', events: [] };
        }
        if (actor.activeSkill.kind !== 'team-shield' && !target) {
            return { ok: false, reason: 'invalid-target', events: [] };
        }

        const events: BattleEvent[] = [{
            type: 'skill',
            sourceId: actor.id,
            label: actor.activeSkill.name,
            color: actor.color,
            position: target ? clonePoint(target) : clonePoint(actor.position),
            radius: actor.activeSkill.radius,
        }];
        this.activeEvents = events;
        this.ruleRuntime.beginStep();

        this.executeActiveSkill(actor, actor.activeSkill, target, events);
        actor.activeCooldownRemaining = actor.activeSkill.cooldown;
        this.finishBattle(events);
        return { ok: true, events };
    }

    replaceLowestAlly(definition: ActorDefinition): boolean {
        if (!this.paused || this.outcome !== 'ongoing' || definition.team !== 'ally') {
            return false;
        }

        const livingAllies = this.getLivingAllies();
        if (livingAllies.length === 0 || this.getActor(definition.id)) {
            return false;
        }

        const lowest = livingAllies.reduce((selected, actor) => (
            actor.hp / actor.maxHp < selected.hp / selected.maxHp ? actor : selected
        ), livingAllies[0]);
        const index = this.actors.indexOf(lowest);
        const replacement = this.createRuntimeActor({
            ...definition,
            start: clonePoint(lowest.position),
        });
        this.actors[index] = replacement;
        return true;
    }

    private createRuntimeActor(definition: ActorDefinition): RuntimeActor {
        const configuredBehavior = definition.behavior;
        const behavior: CombatBehaviorDefinition = {
            movement: {
                ...DEFAULT_BEHAVIOR.movement,
                ...configuredBehavior?.movement,
            },
            targeting: {
                ...DEFAULT_BEHAVIOR.targeting,
                ...configuredBehavior?.targeting,
            },
            avoidance: {
                ...DEFAULT_BEHAVIOR.avoidance,
                ...configuredBehavior?.avoidance,
            },
        };
        return {
            ...definition,
            behavior,
            position: clonePoint(definition.start),
            start: undefined,
            hp: definition.maxHp,
            shield: 0,
            shieldDuration: 0,
            targetId: null,
            attackCooldownRemaining: definition.attackInterval,
            autoCooldownRemaining: definition.autoSkill?.cooldown ?? 0,
            activeCooldownRemaining: 0,
            retargetRemaining: 0,
            stunRemaining: 0,
            stunCycleId: 0,
            burnRemaining: 0,
            burnDps: 0,
            burnSourceId: null,
            shieldCycleId: 0,
            alive: true,
        } as RuntimeActor;
    }

    private tickTimers(dt: number, events: BattleEvent[]): void {
        for (const actor of this.actors) {
            if (!actor.alive) {
                continue;
            }

            actor.attackCooldownRemaining = Math.max(0, actor.attackCooldownRemaining - dt);
            actor.activeCooldownRemaining = Math.max(0, actor.activeCooldownRemaining - dt);
            const previousStun = actor.stunRemaining;
            actor.stunRemaining = Math.max(0, actor.stunRemaining - dt);
            if (previousStun > 0 && actor.stunRemaining === 0) {
                this.ruleRuntime.handleEvent({
                    event: 'status-expired',
                    targetActorId: actor.id,
                    status: 'stun',
                    oldStatusRemaining: previousStun,
                    timeSeconds: this.elapsedTime,
                });
                if (!actor.alive) {
                    continue;
                }
            }

            if (actor.shieldDuration > 0) {
                actor.shieldDuration = Math.max(0, actor.shieldDuration - dt);
                if (actor.shieldDuration === 0) {
                    this.expireShield(actor);
                }
            }

            if (actor.burnRemaining > 0) {
                const burnTime = Math.min(dt, actor.burnRemaining);
                this.applyDamage(
                    actor,
                    actor.burnDps * burnTime,
                    actor.burnSourceId,
                    'burn',
                    events,
                );
                if (!actor.alive) {
                    actor.burnDps = 0;
                    actor.burnSourceId = null;
                    continue;
                }
                actor.burnRemaining = Math.max(0, actor.burnRemaining - dt);
                if (actor.burnRemaining === 0) {
                    this.ruleRuntime.handleEvent({
                        event: 'status-expired',
                        sourceActorId: actor.burnSourceId ?? undefined,
                        targetActorId: actor.id,
                        status: 'burn',
                        oldStatusRemaining: burnTime,
                        timeSeconds: this.elapsedTime,
                    });
                    actor.burnDps = 0;
                    actor.burnSourceId = null;
                }
            }

            if (!actor.alive) {
                continue;
            }

            if (actor.autoSkill) {
                actor.autoCooldownRemaining = Math.max(0, actor.autoCooldownRemaining - dt);
                if (actor.autoCooldownRemaining === 0) {
                    this.executeAutoSkill(actor, events);
                    actor.autoCooldownRemaining = actor.autoSkill.cooldown;
                }
            }
        }
    }

    private chooseTarget(actor: RuntimeActor): RuntimeActor | undefined {
        const enemies = actor.team === 'ally' ? this.getLivingEnemies() : this.getLivingAllies();
        const focus = actor.team === 'ally' ? this.focusTargetId : null;
        const selected = selectTarget(actor, enemies, focus) ?? undefined;
        actor.retargetRemaining = actor.behavior.targeting.retargetInterval;
        return selected;
    }

    private clearDeadFocus(): void {
        const focused = this.focusTargetId ? this.getActor(this.focusTargetId) : null;
        if (!focused || !focused.alive) {
            this.focusTargetId = null;
        }
    }

    private performAttack(source: RuntimeActor, target: RuntimeActor, events: BattleEvent[]): void {
        source.attackCooldownRemaining = source.attackInterval;
        this.pushEvent(events, {
            type: 'attack',
            sourceId: source.id,
            targetId: target.id,
            amount: source.attack,
            attackKind: source.attackKind,
            position: clonePoint(target.position),
            color: source.color,
        });

        this.applyDamage(target, source.attack, source.id, 'attack', events);

        if (source.passive?.burnOnHit && target.alive && source.alive) {
            this.applyBurn(
                target,
                source.passive.burnDps ?? 5,
                source.passive.burnDuration ?? 2,
                source.id,
                events,
            );
        }

        if (
            target.alive
            && target.passive?.counterBurnOnMelee
            && source.attackKind === 'melee'
            && source.alive
        ) {
            this.applyBurn(source, 6, 2, target.id, events);
        }

        if (
            target.alive
            && target.passive?.reflectMeleeChance
            && source.attackKind === 'melee'
            && source.alive
            && this.random() < target.passive.reflectMeleeChance
        ) {
            this.applyDamage(
                source,
                target.passive.reflectMeleeDamage ?? Math.max(1, Math.round(target.attack * 0.25)),
                target.id,
                'reflect',
                events,
            );
        }

        if (
            source.alive
            && source.passive?.stunOnHitChance
            && target.alive
            && this.random() < source.passive.stunOnHitChance
        ) {
            this.applyStun(
                target,
                source.passive.stunDuration ?? 1,
                source.id,
                events,
                undefined,
                false,
            );
        }

        if (source.alive) {
            this.ruleRuntime.handleEvent({
                event: 'attack-hit',
                sourceActorId: source.id,
                targetActorId: target.id,
                amount: source.attack,
                damageKind: 'attack',
                targetHadBurn: target.burnRemaining > 0,
                timeSeconds: this.elapsedTime,
            });
        }
    }

    private applyDamage(
        target: RuntimeActor,
        rawAmount: number,
        sourceId: string | null,
        damageKind: BattleRuleDamageKind,
        events: BattleEvent[],
        ruleContext?: BattleRuleExecutionContext,
    ): number {
        if (!target.alive || !Number.isFinite(rawAmount) || rawAmount <= 0) {
            return 0;
        }

        const damageModifier = this.ruleRuntime.getDamageMultiplier(
            target,
            rawAmount,
            damageKind,
            ruleContext?.chainDepth ?? 0,
            ruleContext?.ruleId,
        );
        const amplifiedAmount = rawAmount * damageModifier.multiplier;
        const reduction = clamp(target.passive?.damageReduction ?? 0, 0, 0.9);
        const reduced = amplifiedAmount * (1 - reduction);
        const previousShield = target.shield;
        const previousHp = target.hp;
        const hadBurn = target.burnRemaining > 0;
        const absorbed = Math.min(target.shield, reduced);
        target.shield -= absorbed;
        if (target.shield <= 0) {
            target.shield = 0;
            target.shieldDuration = 0;
        }

        const healthDamage = Math.min(target.hp, reduced - absorbed);
        target.hp -= healthDamage;
        const actualDamage = absorbed + healthDamage;
        const baseActualDamage = Math.min(
            previousShield + previousHp,
            rawAmount * (1 - reduction),
        );
        const modifierDamage = Math.max(0, actualDamage - baseActualDamage);
        if (modifierDamage > 0 && damageModifier.ruleIds.length > 0) {
            const contribution = modifierDamage / damageModifier.ruleIds.length;
            for (const ruleId of damageModifier.ruleIds) {
                this.ruleRuntime.recordDamageContribution(ruleId, contribution);
            }
        }
        const thermalRuleId = damageModifier.ruleIds[0];
        const lethal = target.hp <= 0;
        if (lethal) {
            target.hp = 0;
            target.alive = false;
            target.targetId = null;
            target.stunRemaining = 0;
            target.burnRemaining = 0;
            target.burnDps = 0;
            target.burnSourceId = null;
        }

        this.pushEvent(events, {
            type: 'damage',
            sourceId: damageKind === 'burn' && !ruleContext
                ? undefined
                : sourceId ?? undefined,
            telemetrySourceId: damageKind === 'burn'
                ? sourceId ?? undefined
                : undefined,
            targetId: target.id,
            amount: reduced,
            actualAmount: actualDamage,
            position: clonePoint(target.position),
            ruleId: thermalRuleId ?? ruleContext?.ruleId,
            ruleDefinitionId: ruleContext?.ruleDefinitionId,
            originId: ruleContext?.originId,
            ruleSourceIds: ruleContext?.ruleSourceIds,
            chainDepth: ruleContext?.chainDepth,
        });

        if (previousShield > 0 && target.shield === 0) {
            this.breakShield(target, sourceId, events, ruleContext);
        }

        if (lethal) {
            this.pushEvent(events, {
                type: 'death',
                targetId: target.id,
                position: clonePoint(target.position),
                label: target.team === 'ally' ? '退场' : '击破',
                ruleId: ruleContext?.ruleId,
                ruleDefinitionId: ruleContext?.ruleDefinitionId,
                originId: ruleContext?.originId,
                ruleSourceIds: ruleContext?.ruleSourceIds,
                chainDepth: ruleContext?.chainDepth,
            });
        }

        this.ruleRuntime.handleEvent({
            event: 'damage-applied',
            sourceActorId: sourceId ?? undefined,
            targetActorId: target.id,
            amount: actualDamage,
            actualDamage,
            damageKind,
            targetHadBurn: hadBurn,
            timeSeconds: this.elapsedTime,
        }, ruleContext?.ruleId, ruleContext?.chainDepth ?? 0);

        if (lethal) {
            this.ruleRuntime.handleEvent({
                event: 'actor-died',
                sourceActorId: sourceId ?? undefined,
                targetActorId: target.id,
                amount: actualDamage,
                damageKind,
                targetHadBurn: hadBurn,
                timeSeconds: this.elapsedTime,
            }, ruleContext?.ruleId, ruleContext?.chainDepth ?? 0);
        }

        return actualDamage;
    }

    private applyBurn(
        target: RuntimeActor,
        dps: number,
        duration: number,
        sourceId: string | null,
        events: BattleEvent[],
        ruleContext?: BattleRuleExecutionContext,
    ): void {
        if (
            !target.alive
            || !Number.isFinite(dps)
            || !Number.isFinite(duration)
            || dps <= 0
            || duration <= 0
        ) {
            return;
        }
        const normalizedDps = clamp(dps, 0, 100);
        const normalizedDuration = clamp(duration, 0, 30);
        if (normalizedDps >= target.burnDps) {
            target.burnSourceId = sourceId;
        }
        target.burnDps = Math.max(target.burnDps, normalizedDps);
        target.burnRemaining = Math.max(target.burnRemaining, normalizedDuration);
        this.pushEvent(events, {
            type: 'status',
            sourceId: sourceId ?? undefined,
            targetId: target.id,
            label: '灼烧',
            status: 'burn',
            position: clonePoint(target.position),
            ...this.ruleEventMetadata(ruleContext),
        });
        this.ruleRuntime.handleEvent({
            event: 'status-applied',
            sourceActorId: sourceId ?? undefined,
            targetActorId: target.id,
            amount: target.burnDps,
            status: 'burn',
            oldStatusRemaining: 0,
            timeSeconds: this.elapsedTime,
        }, ruleContext?.ruleId, ruleContext?.chainDepth ?? 0);
    }

    private applyStun(
        target: RuntimeActor,
        duration: number,
        sourceId: string | null,
        events: BattleEvent[],
        ruleContext?: BattleRuleExecutionContext,
        includeSourceInEvent = true,
        eventLabel = '眩晕',
    ): number {
        if (!target.alive || !Number.isFinite(duration) || duration <= 0) {
            return 0;
        }
        const crystalBonus = (ruleContext?.ruleSourceIds.indexOf('origin-crystal') ?? -1) !== -1
            ? 0.25
            : 0;
        const normalizedDuration = clamp(duration + crystalBonus, 0, 30);
        const previous = target.stunRemaining;
        if (previous === 0 && normalizedDuration > 0) {
            target.stunCycleId += 1;
        }
        target.stunRemaining = Math.max(previous, normalizedDuration);
        this.pushEvent(events, {
            type: 'status',
            sourceId: includeSourceInEvent ? sourceId ?? undefined : undefined,
            targetId: target.id,
            label: eventLabel,
            status: 'stun',
            position: clonePoint(target.position),
            ...this.ruleEventMetadata(ruleContext),
        });
        this.ruleRuntime.handleEvent({
            event: 'status-applied',
            sourceActorId: sourceId ?? undefined,
            targetActorId: target.id,
            amount: normalizedDuration,
            status: 'stun',
            oldStatusRemaining: previous,
            timeSeconds: this.elapsedTime,
        }, ruleContext?.ruleId, ruleContext?.chainDepth ?? 0);
        return normalizedDuration;
    }

    private applyShield(
        target: RuntimeActor,
        amount: number,
        duration: number,
        sourceId: string | null,
        events: BattleEvent[],
        ruleContext?: BattleRuleExecutionContext,
        maximumGained?: number,
        emitBaseEvent = true,
    ): number {
        if (
            !target.alive
            || !Number.isFinite(amount)
            || !Number.isFinite(duration)
            || amount <= 0
            || duration <= 0
        ) {
            return 0;
        }
        const multiplier = clamp(target.passive?.shieldReceivedMultiplier ?? 1, 0, 3);
        const rawGained = amount * multiplier;
        const gained = Math.max(
            0,
            Math.min(
                1000,
                Number.isFinite(maximumGained ?? Number.POSITIVE_INFINITY)
                    ? maximumGained ?? Number.POSITIVE_INFINITY
                    : Number.POSITIVE_INFINITY,
                rawGained,
            ),
        );
        if (gained <= 0) {
            return 0;
        }
        if (target.shield === 0) {
            target.shieldCycleId += 1;
        }
        target.shield += gained;
        target.shieldDuration = Math.max(target.shieldDuration, clamp(duration, 0, 30));
        if (emitBaseEvent) {
            this.pushEvent(events, {
                type: 'shield',
                sourceId: sourceId ?? undefined,
                targetIds: [target.id],
                amount: gained,
                duration: target.shieldDuration,
                position: clonePoint(target.position),
                ...this.ruleEventMetadata(ruleContext),
            });
        }
        this.ruleRuntime.handleEvent({
            event: 'shield-gained',
            sourceActorId: sourceId ?? undefined,
            targetActorId: target.id,
            amount: gained,
            status: 'shield',
            timeSeconds: this.elapsedTime,
        }, ruleContext?.ruleId, ruleContext?.chainDepth ?? 0);
        return gained;
    }

    private applyHeal(
        target: RuntimeActor,
        amount: number,
        sourceId: string | null,
        events: BattleEvent[],
        ruleContext?: BattleRuleExecutionContext,
    ): number {
        if (
            !target.alive
            || !Number.isFinite(amount)
            || amount <= 0
            || target.hp >= target.maxHp
        ) {
            return 0;
        }
        const healed = Math.min(amount, target.maxHp - target.hp);
        target.hp += healed;
        this.pushEvent(events, {
            type: 'heal',
            sourceId: sourceId ?? undefined,
            targetId: target.id,
            amount: healed,
            position: clonePoint(target.position),
            ...this.ruleEventMetadata(ruleContext),
        });
        return healed;
    }

    private breakShield(
        target: RuntimeActor,
        sourceId: string | null,
        events: BattleEvent[],
        ruleContext?: BattleRuleExecutionContext,
    ): void {
        target.shield = 0;
        target.shieldDuration = 0;
        this.pushEvent(events, {
            type: 'shield-break',
            sourceId: sourceId ?? undefined,
            targetId: target.id,
            status: 'shield',
            position: clonePoint(target.position),
            ...this.ruleEventMetadata(ruleContext),
        });
        this.ruleRuntime.handleEvent({
            event: 'shield-broken',
            sourceActorId: sourceId ?? undefined,
            targetActorId: target.id,
            status: 'shield',
            timeSeconds: this.elapsedTime,
        }, ruleContext?.ruleId, ruleContext?.chainDepth ?? 0);
    }

    private expireShield(target: RuntimeActor): void {
        if (target.shield <= 0) {
            return;
        }
        target.shield = 0;
        target.shieldDuration = 0;
    }

    private executeAutoSkill(actor: RuntimeActor, events: BattleEvent[]): void {
        if (actor.team !== 'ally' || !actor.autoSkill) {
            return;
        }

        const allies = this.getLivingAllies();
        if (allies.length === 0) {
            return;
        }

        const lowest = allies.reduce((selected, candidate) => (
            candidate.hp / candidate.maxHp < selected.hp / selected.maxHp ? candidate : selected
        ), allies[0]);
        const gained = this.applyShield(
            lowest,
            actor.autoSkill.amount,
            actor.autoSkill.duration ?? 0,
            actor.id,
            events,
            undefined,
            undefined,
            false,
        );
        if (gained > 0) {
            this.pushEvent(events, {
                type: 'shield',
                sourceId: actor.id,
                targetIds: [lowest.id],
                amount: actor.autoSkill.amount,
                actualAmounts: {
                    [lowest.id]: gained,
                },
                label: actor.autoSkill.name,
                position: clonePoint(lowest.position),
            });
        }
    }

    private executeActiveSkill(
        actor: RuntimeActor,
        skill: ActiveSkillDefinition,
        target: BattlePoint | undefined,
        events: BattleEvent[],
    ): void {
        if (skill.kind === 'team-shield') {
            const targets: string[] = [];
            const actualAmounts: Record<string, number> = {};
            for (const ally of this.getLivingAllies()) {
                const gained = this.applyShield(
                    ally,
                    skill.amount ?? 0,
                    skill.duration ?? 0,
                    actor.id,
                    events,
                    undefined,
                    undefined,
                    false,
                );
                if (gained > 0) {
                    targets.push(ally.id);
                    actualAmounts[ally.id] = gained;
                }
            }
            if (targets.length > 0) {
                this.pushEvent(events, {
                    type: 'shield',
                    sourceId: actor.id,
                    targetIds: targets,
                    amount: skill.amount,
                    actualAmounts,
                    label: skill.name,
                    position: clonePoint(actor.position),
                });
            }
            return;
        }

        if (!target) {
            return;
        }
        const radius = skill.radius ?? 0;
        const enemies = this.getLivingEnemies().filter((enemy) => (
            distanceBetween(enemy.position, target) <= radius + enemy.radius
        ));
        for (const enemy of enemies) {
            if (skill.kind === 'area-damage') {
                this.applyDamage(enemy, skill.amount ?? 0, actor.id, 'skill', events);
                if (enemy.alive && skill.burnDps) {
                    this.applyBurn(
                        enemy,
                        skill.burnDps,
                        skill.burnDuration ?? 2,
                        actor.id,
                        events,
                    );
                }
            } else {
                this.applyStun(
                    enemy,
                    skill.duration ?? 0,
                    actor.id,
                    events,
                    undefined,
                    true,
                    '定身',
                );
            }
        }
    }

    private ruleEventMetadata(
        context?: BattleRuleExecutionContext,
    ): Partial<BattleEvent> {
        if (!context) {
            return {};
        }
        return {
            ruleId: context.ruleId,
            ruleDefinitionId: context.ruleDefinitionId,
            originId: context.originId,
            ruleSourceIds: [...context.ruleSourceIds],
            chainDepth: context.chainDepth,
        };
    }

    private pushEvent(events: BattleEvent[], event: BattleEvent): void {
        this.accumulateTelemetry(event);
        events.push(event);
    }

    private accumulateTelemetry(event: BattleEvent): void {
        if (event.type === 'damage') {
            const amount = Math.max(0, event.actualAmount ?? event.amount ?? 0);
            const telemetrySourceId = event.telemetrySourceId ?? event.sourceId;
            const source = telemetrySourceId ? this.getActor(telemetrySourceId) : undefined;
            const target = event.targetId ? this.getActor(event.targetId) : undefined;
            if (source) {
                this.telemetry.damageDealtByTeam[source.team]
                    = (this.telemetry.damageDealtByTeam[source.team] ?? 0) + amount;
            }
            if (target) {
                this.telemetry.damageTakenByTeam[target.team]
                    = (this.telemetry.damageTakenByTeam[target.team] ?? 0) + amount;
            }
            return;
        }
        if (event.type === 'shield') {
            for (const targetId of event.targetIds ?? []) {
                const target = this.getActor(targetId);
                if (target) {
                    const amount = Math.max(
                        0,
                        event.actualAmounts?.[targetId] ?? event.amount ?? 0,
                    );
                    this.telemetry.shieldGainedByTeam[target.team]
                        = (this.telemetry.shieldGainedByTeam[target.team] ?? 0) + amount;
                }
            }
            return;
        }
        if (event.type === 'heal' && event.targetId) {
            const target = this.getActor(event.targetId);
            if (target) {
                this.telemetry.healingByTeam[target.team]
                    = (this.telemetry.healingByTeam[target.team] ?? 0)
                    + Math.max(0, event.amount ?? 0);
            }
            return;
        }
        if (event.type === 'status' && (event.status === 'burn' || event.status === 'stun')) {
            this.telemetry.statusAppliedCounts[event.status]
                = (this.telemetry.statusAppliedCounts[event.status] ?? 0) + 1;
            return;
        }
        if (event.type === 'outcome' && event.outcome) {
            this.telemetry.outcome = event.outcome;
        }
    }

    private finishBattle(events: BattleEvent[]): void {
        if (this.outcome !== 'ongoing') {
            return;
        }
        const nextOutcome = evaluateOutcome(
            this.getLivingAllies().length,
            this.getLivingEnemies().length,
        );
        if (nextOutcome === 'ongoing') {
            return;
        }
        this.outcome = nextOutcome;
        this.focusTargetId = null;
        for (const actor of this.actors) {
            if (!actor.targetId) {
                continue;
            }
            const target = this.getActor(actor.targetId);
            if (!target?.alive || target.team === actor.team) {
                actor.targetId = null;
            }
        }
        this.pushEvent(events, {
            type: 'outcome',
            outcome: nextOutcome,
            label: nextOutcome === 'victory' ? '战斗胜利' : nextOutcome === 'defeat' ? '战斗失败' : '同归于尽',
        });
    }

    private random(): number {
        this.randomState = (Math.imul(this.randomState, 1664525) + 1013904223) >>> 0;
        return this.randomState / 0x100000000;
    }
}
