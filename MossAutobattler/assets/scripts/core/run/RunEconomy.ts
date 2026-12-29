import type { ActorDefinition } from '../BattleTypes';
import type {
    RunAllyBattleState,
    RunAllyHealth,
    RunEconomyDefinition,
    RunEventDefinition,
    RunMapNodeKind,
    RunRestDefinition,
    RunResources,
    RunShopDefinition,
    RunUpgradeDefinition,
    RewardDefinition,
} from './RunTypes';

function isSafeNonNegativeInteger(value: unknown): value is number {
    return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isFiniteNonNegative(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function validateEconomyDefinition(
    economy: RunEconomyDefinition,
): string[] {
    const issues: string[] = [];
    if (!economy || economy.schemaVersion !== 1) {
        return ['economy schemaVersion must be 1'];
    }
    const integerFields: Array<[string, number]> = [
        ['initialGold', economy.initialGold],
        ['maxGold', economy.maxGold],
        ['rewardRefreshCost', economy.rewardRefreshCost],
        ['rewardSkipGold', economy.rewardSkipGold],
        ['shopRefreshCost', economy.shopRefreshCost],
        ['battleGold.battle', economy.battleGold.battle],
        ['battleGold.elite', economy.battleGold.elite],
        ['battleGold.boss', economy.battleGold.boss],
    ];
    for (const [field, value] of integerFields) {
        if (!isSafeNonNegativeInteger(value)) {
            issues.push(`${field} must be a safe non-negative integer`);
        }
    }
    if (economy.initialGold > economy.maxGold) {
        issues.push('initialGold cannot exceed maxGold');
    }
    if (!isFiniteNonNegative(economy.postBattleVictory.reviveHpRatio)) {
        issues.push('reviveHpRatio must be finite and non-negative');
    }
    if (!isFiniteNonNegative(economy.postBattleVictory.healMaxHpRatio)) {
        issues.push('healMaxHpRatio must be finite and non-negative');
    }
    if (economy.postBattleVictory.reviveHpRatio > 1) {
        issues.push('reviveHpRatio cannot exceed 1');
    }
    if (economy.postBattleVictory.healMaxHpRatio > 1) {
        issues.push('healMaxHpRatio cannot exceed 1');
    }
    return issues;
}

export function validateShopDefinition(
    definition: RunShopDefinition,
    eligibleCount?: number,
): string[] {
    const issues: string[] = [];
    if (!definition || typeof definition !== 'object') {
        return ['shop definition must be an object'];
    }
    if (!isSafeNonNegativeInteger(definition.minOffers)) {
        issues.push('shop.minOffers must be a safe non-negative integer');
    }
    if (!isSafeNonNegativeInteger(definition.maxOffers)) {
        issues.push('shop.maxOffers must be a safe non-negative integer');
    }
    if (
        isSafeNonNegativeInteger(definition.minOffers)
        && isSafeNonNegativeInteger(definition.maxOffers)
        && definition.minOffers > definition.maxOffers
    ) {
        issues.push('shop.minOffers cannot exceed maxOffers');
    }
    if (!isSafeNonNegativeInteger(definition.maxRefreshes)) {
        issues.push('shop.maxRefreshes must be a safe non-negative integer');
    }
    for (const rarity of ['common', 'rare', 'epic'] as const) {
        if (!isSafeNonNegativeInteger(definition.priceByRarity?.[rarity])) {
            issues.push(`shop.priceByRarity.${rarity} must be a safe non-negative integer`);
        }
    }
    if (
        eligibleCount !== undefined
        && isSafeNonNegativeInteger(definition.minOffers)
        && eligibleCount < definition.minOffers
    ) {
        issues.push('shop eligible rewards are below minOffers');
    }
    return issues;
}

export function validateRestDefinition(
    definition: RunRestDefinition,
    upgrades: readonly RunUpgradeDefinition[],
): string[] {
    const issues: string[] = [];
    if (!definition || typeof definition !== 'object') {
        return ['rest definition must be an object'];
    }
    if (!isFiniteNonNegative(definition.healMaxHpRatio) || definition.healMaxHpRatio > 1) {
        issues.push('rest.healMaxHpRatio must be finite in 0..1');
    }
    if (!isSafeNonNegativeInteger(definition.upgradePrice)) {
        issues.push('rest.upgradePrice must be a safe non-negative integer');
    }
    if (!upgrades.some((upgrade) => upgrade.id === definition.upgradeId)) {
        issues.push('rest.upgradeId does not reference an upgrade');
    }
    return issues;
}

export function validateEventDefinition(
    definition: RunEventDefinition,
    rewards: readonly RewardDefinition[],
    upgrades: readonly RunUpgradeDefinition[],
): string[] {
    const issues: string[] = [];
    if (!definition || typeof definition !== 'object') {
        return ['event definition must be an object'];
    }
    if (!Array.isArray(definition.options) || definition.options.length < 2) {
        return ['event must contain at least two options'];
    }
    const ids = new Set<string>();
    for (const option of definition.options) {
        if (!option.id || ids.has(option.id)) {
            issues.push(`event option id invalid or duplicate: ${String(option.id)}`);
        }
        ids.add(option.id);
        if (!Number.isSafeInteger(option.goldDelta)) {
            issues.push(`event.${option.id}.goldDelta must be a safe integer`);
        }
        if (
            !Number.isFinite(option.healthRatioDelta)
            || option.healthRatioDelta < -1
            || option.healthRatioDelta > 1
        ) {
            issues.push(`event.${option.id}.healthRatioDelta must be finite in -1..1`);
        }
        if (
            option.rewardId
            && !rewards.some((reward) => reward.id === option.rewardId)
        ) {
            issues.push(`event.${option.id}.rewardId does not exist`);
        }
        if (
            option.upgradeId
            && !upgrades.some((upgrade) => upgrade.id === option.upgradeId)
        ) {
            issues.push(`event.${option.id}.upgradeId does not exist`);
        }
    }
    return issues;
}

export function createInitialAllyHealth(
    actors: readonly ActorDefinition[],
    _economy: RunEconomyDefinition,
): RunAllyHealth[] {
    const seen = new Set<string>();
    return actors.map((actor) => {
        if (seen.has(actor.id)) {
            throw new Error(`duplicate combat actor ${actor.id}`);
        }
        seen.add(actor.id);
        if (!isSafeNonNegativeInteger(actor.maxHp) || actor.maxHp <= 0) {
            throw new Error(`invalid maxHp for ${actor.id}`);
        }
        return {
            actorId: actor.id,
            hp: actor.maxHp,
            maxHp: actor.maxHp,
        };
    });
}

export function createInitialResources(
    economy: RunEconomyDefinition,
): RunResources {
    const issues = validateEconomyDefinition(economy);
    if (issues.length > 0) {
        throw new Error(issues.join('; '));
    }
    return {
        gold: economy.initialGold,
        maxGold: economy.maxGold,
        totalGoldEarned: 0,
        totalGoldSpent: 0,
        rewardRefreshCount: 0,
    };
}

export function applyGoldDelta(
    currentGold: number,
    delta: number,
    economy: RunEconomyDefinition,
): number | null {
    if (
        !Number.isSafeInteger(currentGold)
        || currentGold < 0
        || currentGold > economy.maxGold
        || !Number.isSafeInteger(delta)
        || !Number.isFinite(delta)
    ) {
        return null;
    }
    const next = currentGold + delta;
    if (!Number.isSafeInteger(next) || next < 0) {
        return null;
    }
    return Math.min(economy.maxGold, next);
}

export function battleGoldReward(
    kind: RunMapNodeKind,
    economy: RunEconomyDefinition,
): number {
    if (kind === 'battle' || kind === 'elite' || kind === 'boss') {
        return economy.battleGold[kind];
    }
    return 0;
}

function clampHealth(hp: number, maxHp: number): number {
    return Math.max(0, Math.min(maxHp, Math.ceil(hp)));
}

export function applyBattleVictoryHealth(
    previous: readonly RunAllyHealth[],
    battle: readonly RunAllyBattleState[],
    economy: RunEconomyDefinition,
): RunAllyHealth[] {
    const battleById = new Map(battle.map((entry) => [entry.actorId, entry]));
    const revive = economy.postBattleVictory.reviveHpRatio;
    const supply = economy.postBattleVictory.healMaxHpRatio;
    return previous.map((entry) => {
        const ended = battleById.get(entry.actorId);
        const maxHp = ended?.maxHp ?? entry.maxHp;
        let hp = ended === undefined
            ? entry.hp
            : ended.alive
                ? ended.hp
                : Math.ceil(maxHp * revive);
        hp = clampHealth(hp + Math.ceil(maxHp * supply), maxHp);
        return {
            actorId: entry.actorId,
            hp,
            maxHp,
        };
    });
}

export function applyHealthRatio(
    health: readonly RunAllyHealth[],
    ratio: number,
    _economy: RunEconomyDefinition,
): RunAllyHealth[] {
    if (!Number.isFinite(ratio)) {
        throw new Error('health ratio must be finite');
    }
    return health.map((entry) => ({
        ...entry,
        hp: clampHealth(
            entry.hp + Math.sign(ratio) * Math.ceil(Math.abs(ratio) * entry.maxHp),
            entry.maxHp,
        ),
    }));
}

export function totalAllyHealth(health: readonly RunAllyHealth[]): number {
    return health.reduce((sum, entry) => sum + Math.max(0, entry.hp), 0);
}
