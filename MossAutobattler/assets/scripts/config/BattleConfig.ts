import type {
    ActorDefinition,
    ArenaBounds,
    AutoSkillDefinition,
    ActiveSkillDefinition,
    CombatBehaviorDefinition,
    MovementBehaviorDefinition,
} from '../core/BattleTypes';

const MOSS_AUTO_SKILL: AutoSkillDefinition = {
    id: 'natural-sanctuary',
    name: '自然庇护',
    kind: 'lowest-shield',
    cooldown: 15,
    amount: 24,
    duration: 6,
};

const MOSS_ACTIVE_SKILL: ActiveSkillDefinition = {
    id: 'life-bastion',
    name: '生命壁垒',
    kind: 'team-shield',
    cooldown: 20,
    amount: 35,
    duration: 8,
};

const FLAME_ACTIVE_SKILL: ActiveSkillDefinition = {
    id: 'volcanic-eruption',
    name: '火山爆发',
    kind: 'area-damage',
    cooldown: 15,
    amount: 30,
    radius: 92,
    burnDps: 7,
    burnDuration: 3,
};

const CRYSTAL_ACTIVE_SKILL: ActiveSkillDefinition = {
    id: 'crystal-cage',
    name: '结晶牢笼',
    kind: 'area-stun',
    cooldown: 12,
    radius: 88,
    duration: 2.5,
};

export const ARENA_BOUNDS: ArenaBounds = {
    minX: -390,
    maxX: 390,
    minY: -150,
    maxY: 150,
};

function combatBehavior(
    movement: MovementBehaviorDefinition,
): CombatBehaviorDefinition {
    return {
        movement,
        targeting: {
            retargetInterval: 0.3,
            switchMargin: 24,
            focusBonus: 180,
        },
        avoidance: {
            friendlyWeight: 0.65,
            hostileWeight: 0.9,
            maxSpeed: 18,
            padding: 6,
            holdAttackScale: 0.3,
        },
    };
}

export const ACTIVE_ALLIES: ActorDefinition[] = [
    {
        id: 'ally-moss',
        team: 'ally',
        name: '苔灯兽',
        archetype: 'moss',
        role: '防御 · 辅助',
        maxHp: 120,
        attack: 8,
        attackRange: 45,
        attackInterval: 1,
        moveSpeed: 64,
        attackKind: 'melee',
        radius: 16,
        start: { x: -175, y: -105 },
        color: '#69d18f',
        behavior: combatBehavior({
            kind: 'support',
            chaseRange: 260,
            preferredRange: 130,
            rangeTolerance: 10,
        }),
        autoSkill: MOSS_AUTO_SKILL,
        activeSkill: MOSS_ACTIVE_SKILL,
        passive: {
            shieldReceivedMultiplier: 1.25,
        },
    },
    {
        id: 'ally-flame',
        team: 'ally',
        name: '焰尾兽',
        archetype: 'flame',
        role: '远程 · 输出',
        maxHp: 80,
        attack: 15,
        attackRange: 120,
        attackInterval: 1.2,
        moveSpeed: 82,
        attackKind: 'ranged',
        radius: 14,
        start: { x: 0, y: -95 },
        color: '#ff8b5c',
        behavior: combatBehavior({
            kind: 'ranged',
            chaseRange: 320,
            preferredRange: 96,
            rangeTolerance: 9,
        }),
        activeSkill: FLAME_ACTIVE_SKILL,
        passive: {
            burnOnHit: true,
            burnDps: 4,
            burnDuration: 2,
            counterBurnOnMelee: true,
        },
    },
    {
        id: 'ally-crystal',
        team: 'ally',
        name: '晶角兽',
        archetype: 'crystal',
        role: '近战 · 控制',
        maxHp: 100,
        attack: 10,
        attackRange: 48,
        attackInterval: 1.5,
        moveSpeed: 72,
        attackKind: 'melee',
        radius: 15,
        start: { x: 175, y: -105 },
        color: '#70d9ef',
        behavior: combatBehavior({
            kind: 'melee',
            chaseRange: 280,
            preferredRange: 40,
            rangeTolerance: 5,
        }),
        activeSkill: CRYSTAL_ACTIVE_SKILL,
        passive: {
            damageReduction: 0.2,
            reflectMeleeChance: 0.35,
            reflectMeleeDamage: 4,
        },
    },
];

export const RESERVE_ALLY: ActorDefinition = {
    id: 'reserve-moss',
    team: 'ally',
    name: '苔灯兽 · 预备',
    archetype: 'moss',
    role: '防御 · 替补',
    maxHp: 105,
    attack: 7,
    attackRange: 45,
    attackInterval: 1.05,
    moveSpeed: 64,
    attackKind: 'melee',
    radius: 16,
    start: { x: 0, y: -120 },
    color: '#9bdfa8',
    behavior: combatBehavior({
        kind: 'support',
        chaseRange: 260,
        preferredRange: 130,
        rangeTolerance: 10,
    }),
    autoSkill: {
        ...MOSS_AUTO_SKILL,
        amount: 20,
    },
    activeSkill: {
        ...MOSS_ACTIVE_SKILL,
        amount: 28,
    },
    passive: {
        shieldReceivedMultiplier: 1.2,
    },
};

export const ENEMIES: ActorDefinition[] = [
    {
        id: 'enemy-brute',
        team: 'enemy',
        name: '近战兵',
        archetype: 'brute',
        role: '杂兵 · 近战',
        maxHp: 50,
        attack: 8,
        attackRange: 44,
        attackInterval: 1,
        moveSpeed: 90,
        attackKind: 'melee',
        radius: 14,
        start: { x: -165, y: 105 },
        color: '#d96957',
        behavior: combatBehavior({
            kind: 'melee',
            chaseRange: 280,
            preferredRange: 40,
            rangeTolerance: 5,
        }),
    },
    {
        id: 'enemy-archer',
        team: 'enemy',
        name: '远程射手',
        archetype: 'archer',
        role: '杂兵 · 远程',
        maxHp: 40,
        attack: 5,
        attackRange: 135,
        attackInterval: 1.6,
        moveSpeed: 75,
        attackKind: 'ranged',
        radius: 13,
        start: { x: 0, y: 130 },
        color: '#d8a0e8',
        behavior: combatBehavior({
            kind: 'ranged',
            chaseRange: 340,
            preferredRange: 112,
            rangeTolerance: 10,
        }),
    },
    {
        id: 'enemy-warden',
        team: 'enemy',
        name: '精英重装',
        archetype: 'warden',
        role: '精英 · 坦克',
        maxHp: 150,
        attack: 12,
        attackRange: 52,
        attackInterval: 1.4,
        moveSpeed: 60,
        attackKind: 'melee',
        radius: 19,
        start: { x: 165, y: 105 },
        color: '#bb5d5d',
        behavior: combatBehavior({
            kind: 'melee',
            chaseRange: 300,
            preferredRange: 46,
            rangeTolerance: 6,
        }),
        passive: {
            damageReduction: 0.15,
            stunOnHitChance: 0.25,
            stunDuration: 0.8,
        },
    },
];

export const ALL_BATTLE_DEFINITIONS: ActorDefinition[] = [
    ...ACTIVE_ALLIES,
    ...ENEMIES,
];
