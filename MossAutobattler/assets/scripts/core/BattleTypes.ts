export type Team = 'ally' | 'enemy';
export type AttackKind = 'melee' | 'ranged';
export type MovementKind = 'melee' | 'ranged' | 'support';
export type BattleOutcome = 'ongoing' | 'victory' | 'defeat' | 'draw';

export interface BattlePoint {
    x: number;
    y: number;
}

export interface ArenaBounds {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
}

export interface AutoSkillDefinition {
    id: string;
    name: string;
    kind: 'lowest-shield';
    cooldown: number;
    amount: number;
    duration?: number;
}

export interface ActiveSkillDefinition {
    id: string;
    name: string;
    kind: 'team-shield' | 'area-damage' | 'area-stun';
    cooldown: number;
    amount?: number;
    radius?: number;
    duration?: number;
    burnDps?: number;
    burnDuration?: number;
}

export interface PassiveDefinition {
    damageReduction?: number;
    burnOnHit?: boolean;
    burnDps?: number;
    burnDuration?: number;
    counterBurnOnMelee?: boolean;
    shieldReceivedMultiplier?: number;
    reflectMeleeChance?: number;
    reflectMeleeDamage?: number;
    stunOnHitChance?: number;
    stunDuration?: number;
}

export interface MovementBehaviorDefinition {
    kind: MovementKind;
    chaseRange: number;
    preferredRange: number;
    rangeTolerance: number;
}

export interface TargetingBehaviorDefinition {
    retargetInterval: number;
    switchMargin: number;
    focusBonus: number;
}

export interface AvoidanceBehaviorDefinition {
    friendlyWeight: number;
    hostileWeight: number;
    maxSpeed: number;
    padding: number;
    holdAttackScale: number;
}

export interface CombatBehaviorDefinition {
    movement: MovementBehaviorDefinition;
    targeting: TargetingBehaviorDefinition;
    avoidance: AvoidanceBehaviorDefinition;
}

export interface ActorDefinition {
    id: string;
    team: Team;
    name: string;
    archetype: string;
    role: string;
    maxHp: number;
    attack: number;
    attackRange: number;
    attackInterval: number;
    moveSpeed: number;
    attackKind: AttackKind;
    radius: number;
    start: BattlePoint;
    color: string;
    autoSkill?: AutoSkillDefinition;
    activeSkill?: ActiveSkillDefinition;
    passive?: PassiveDefinition;
    behavior?: CombatBehaviorDefinition;
}

export interface RuntimeActor {
    id: string;
    team: Team;
    name: string;
    archetype: string;
    role: string;
    maxHp: number;
    hp: number;
    attack: number;
    attackRange: number;
    attackInterval: number;
    moveSpeed: number;
    attackKind: AttackKind;
    radius: number;
    position: BattlePoint;
    color: string;
    autoSkill?: AutoSkillDefinition;
    activeSkill?: ActiveSkillDefinition;
    passive?: PassiveDefinition;
    behavior: CombatBehaviorDefinition;
    shield: number;
    shieldDuration: number;
    targetId: string | null;
    attackCooldownRemaining: number;
    autoCooldownRemaining: number;
    activeCooldownRemaining: number;
    retargetRemaining: number;
    stunRemaining: number;
    stunCycleId: number;
    burnRemaining: number;
    burnDps: number;
    burnSourceId: string | null;
    shieldCycleId: number;
    alive: boolean;
}

export interface BattleEvent {
    type:
        | 'attack'
        | 'damage'
        | 'shield'
        | 'shield-break'
        | 'heal'
        | 'skill'
        | 'status'
        | 'death'
        | 'outcome';
    sourceId?: string;
    telemetrySourceId?: string;
    targetId?: string;
    targetIds?: string[];
    amount?: number;
    /** 群体护盾事件中各目标经倍率结算后的有限非负实际增量。 */
    actualAmounts?: Record<string, number>;
    /** 减伤与护盾结算后的有限非负实际伤害量。 */
    actualAmount?: number;
    attackKind?: AttackKind;
    label?: string;
    color?: string;
    position?: BattlePoint;
    radius?: number;
    outcome?: BattleOutcome;
    status?: 'burn' | 'stun' | 'shield';
    duration?: number;
    ruleId?: string;
    ruleDefinitionId?: string;
    originId?: string;
    ruleSourceIds?: string[];
    chainDepth?: number;
    triggerCount?: number;
    budgetExhausted?: boolean;
    skippedReason?: string;
}

export interface BattleRuleTraceEvent {
    event: string;
    ruleId: string;
    ruleDefinitionId: string;
    originId: string;
    ruleSourceIds: string[];
    sourceActorId?: string;
    targetActorId?: string;
    chainDepth: number;
    outcome: 'triggered' | 'skipped';
    skippedReason?: string;
    damage?: number;
    healing?: number;
    shield?: number;
    status?: 'burn' | 'stun' | 'shield';
    statusDuration?: number;
}

export interface BattleTelemetry {
    outcome: BattleOutcome;
    elapsedTime: number;
    damageDealtByTeam: Record<string, number>;
    damageTakenByTeam: Record<string, number>;
    healingByTeam: Record<string, number>;
    shieldGainedByTeam: Record<string, number>;
    statusAppliedCounts: Record<string, number>;
    ruleTriggerCounts: Record<string, number>;
    ruleDamageByRule: Record<string, number>;
    ruleShieldByRule: Record<string, number>;
    maxObservedChainDepth: number;
    budgetExhaustedCount: number;
    lastTriggeredRuleId: string | null;
    lastChainDepth: number;
    ruleEvents: BattleRuleTraceEvent[];
}

export interface SkillCastResult {
    ok: boolean;
    reason?: 'missing-actor' | 'not-ally' | 'no-skill' | 'cooling-down' | 'invalid-target' | 'battle-ended';
    events: BattleEvent[];
}
