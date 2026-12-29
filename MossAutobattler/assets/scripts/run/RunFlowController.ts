import {
    ACTIVE_ALLIES,
    ARENA_BOUNDS,
    ENEMIES,
} from '../config/BattleConfig.ts';
import { BattleSimulation } from '../core/BattleSimulation.ts';
import type {
    ActorDefinition,
    BattleEvent,
    BattleOutcome,
} from '../core/BattleTypes.ts';
import { SeededRandom } from '../core/run/SeededRandom.ts';
import {
    RunSimulation,
    getRewardEligibility,
} from '../core/run/RunSimulation.ts';
import { V03_CONTENT } from '../core/run/V03Content.ts';
import type {
    BattleTelemetry,
    RewardDefinition,
    RewardEligibility,
    RunBattleResult,
    RunBattleSetup,
    RunContentPack,
    RunError,
    RunErrorCode,
    RunMapNode,
    RunMode,
    RunShopOffer,
    RunState,
} from '../core/run/RunTypes.ts';

const FIXED_STEP = 1 / 30;
const MAX_UPDATE_SECONDS = 0.25;

export type RunFlowScreen =
    | 'build'
    | 'map'
    | 'battle'
    | 'reward'
    | 'shop'
    | 'rest'
    | 'event'
    | 'victory'
    | 'defeat'
    | 'error';

export interface RunFlowError {
    code: RunErrorCode
        | 'selection-required'
        | 'reward-selection-required'
        | 'battle-construction-failed'
        | 'battle-resolution-failed';
    message: string;
}

export interface RunFlowActionResult<T = undefined> {
    ok: boolean;
    value?: T;
    error?: RunFlowError;
}

export interface RunFlowSnapshot {
    screen: RunFlowScreen;
    run: RunState;
    selectedBuildSeedId: string | null;
    selectedRewardId: string | null;
    battleActive: boolean;
    currentBattleSeed: number | null;
}

export interface RunFlowMechanismSummary {
    id:
        | 'rule-triggers'
        | 'rule-damage'
        | 'rule-shield'
        | 'status-applied'
        | 'rule-status'
        | 'shield-gained';
    label: string;
    value: number;
    ruleIds: string[];
    sourceIds: string[];
    sourceLabels: string[];
}

export interface RunFlowRewardSummary {
    id: string;
    title: string;
}

export interface RewardChoiceViewModel {
    reward: RewardDefinition;
    offered: boolean;
    eligibility: RewardEligibility;
    selectable: boolean;
    disabledReason: RunErrorCode | null;
    message: string;
}

export interface RunShopOfferView {
    offer: RunShopOffer;
    reward: RewardDefinition;
}

export interface RunMapNodePreview {
    nodeId: string;
    title: string;
    description: string;
}

export interface RewardOfferAvailability {
    count: number;
    total: 3;
    insufficient: boolean;
    message: string;
}

export interface RunVictorySummary {
    runMode: RunState['runMode'];
    battleOutcomes: RunBattleResult[];
    routeTags: RunState['routeTags'];
    acquiredRewardIds: string[];
    acquiredRewards: RunFlowRewardSummary[];
    acquiredUpgradeIds: string[];
    visitedNodeKinds: string[];
    resources: RunState['resources'];
    allyHealth: RunState['allyHealth'];
    mechanisms: RunFlowMechanismSummary[];
}

export interface RunFlowControllerOptions {
    runSeed: number;
    runMode?: RunMode;
    baseAllies?: readonly ActorDefinition[];
    baseEnemies?: readonly ActorDefinition[];
    content?: RunContentPack;
    battleFactory?: (setup: RunBattleSetup) => BattleSimulation;
    // 仅供 Web Desktop 自动化失败验收；正式入口默认 false。
    forceFirstBattleDefeat?: boolean;
    forcedBattleDefeatEncounterIndexes?: readonly number[];
}

interface PreparedBattleTransition {
    run: RunSimulation;
    setup: RunBattleSetup;
    battle: BattleSimulation;
}

function flowFailure<T = undefined>(
    code: RunFlowError['code'],
    message: string,
): RunFlowActionResult<T> {
    return {
        ok: false,
        error: { code, message },
    };
}

function runFlowFailure<T = undefined>(error?: RunError): RunFlowActionResult<T> {
    return error
        ? flowFailure(error.code, error.message)
        : flowFailure('invalid-phase', 'Run 操作失败');
}

function sumTelemetryRecord(record: Readonly<Record<string, number>>): number {
    return Object.keys(record).reduce((sum, key) => sum + record[key], 0);
}

function addUnique(values: string[], value: string): void {
    if (values.indexOf(value) === -1) {
        values.push(value);
    }
}

export function buildRewardChoiceViewModel(
    reward: RewardDefinition,
    state: RunState,
    offered: boolean,
): RewardChoiceViewModel {
    const eligibility = getRewardEligibility(reward, state);
    const disabledReason = !offered
        ? eligibility.reason ?? 'reward-not-offered'
        : eligibility.reason;
    const message = !offered && eligibility.available
        ? '该奖励不在当前 offer 中'
        : eligibility.message;
    return {
        reward: JSON.parse(JSON.stringify(reward)) as RewardDefinition,
        offered,
        eligibility,
        selectable: offered && eligibility.available,
        disabledReason,
        message,
    };
}

export function describeRewardOfferAvailability(count: number): RewardOfferAvailability {
    const normalized = Math.max(0, Math.min(3, Math.trunc(count)));
    const insufficient = normalized < 3;
    return {
        count: normalized,
        total: 3,
        insufficient,
        message: insufficient ? `可用 ${normalized} 项 · 可选奖励不足` : `可用 ${normalized} 项`,
    };
}

export function normalizeRunBattleAllyHp(
    currentHp: number,
    maxHp: number,
): number | null {
    if (
        !Number.isFinite(currentHp)
        || !Number.isSafeInteger(maxHp)
        || maxHp < 0
    ) {
        return null;
    }
    return Math.max(0, Math.min(maxHp, Math.ceil(currentHp)));
}

export function applyRunBattleAllyState(
    battle: BattleSimulation,
    setup: RunBattleSetup,
): BattleSimulation {
    for (const actor of battle.actors) {
        if (actor.team !== 'ally') {
            continue;
        }
        const currentHp = setup.allyCurrentHp?.[actor.id];
        const normalizedHp = normalizeRunBattleAllyHp(
            currentHp ?? Number.NaN,
            actor.maxHp,
        );
        if (normalizedHp === null) {
            continue;
        }
        actor.hp = normalizedHp;
        actor.alive = actor.hp > 0;
        if (!actor.alive) {
            actor.targetId = null;
            actor.shield = 0;
            actor.shieldDuration = 0;
            actor.stunRemaining = 0;
            actor.burnRemaining = 0;
        }
    }
    return battle;
}

export class RunFlowController {
    private readonly baseAllies: readonly ActorDefinition[];
    private readonly baseEnemies: readonly ActorDefinition[];
    private readonly content: RunContentPack;
    private readonly runMode: RunMode;
    private readonly forceFirstBattleDefeat: boolean;
    private readonly forcedBattleDefeatEncounterIndexes: ReadonlySet<number>;
    private readonly battleFactory: (setup: RunBattleSetup) => BattleSimulation;
    private run: RunSimulation;
    private battle: BattleSimulation | null = null;
    private setup: RunBattleSetup | null = null;
    private selectedRewardId: string | null = null;
    private stepRemainder = 0;
    private restartCount = 0;
    private interactionGeneration = 1;
    private terminalError: RunFlowError | null = null;

    constructor(options: RunFlowControllerOptions) {
        this.baseAllies = options.baseAllies ?? ACTIVE_ALLIES;
        this.baseEnemies = options.baseEnemies ?? ENEMIES;
        this.content = options.content ?? V03_CONTENT;
        this.runMode = options.runMode ?? 'first-slice';
        this.forceFirstBattleDefeat = options.forceFirstBattleDefeat === true;
        this.forcedBattleDefeatEncounterIndexes = new Set(
            (options.forcedBattleDefeatEncounterIndexes ?? []).filter(
                (value) => Number.isSafeInteger(value) && value >= 0,
            ),
        );
        this.battleFactory = options.battleFactory ?? ((setup) => {
            return applyRunBattleAllyState(new BattleSimulation(
                [...setup.actorDefinitions, ...setup.enemyDefinitions],
                setup.battleSeed,
                ARENA_BOUNDS,
                setup.rules,
            ), setup);
        });
        this.run = this.createRun(options.runSeed);
    }

    getSnapshot(): RunFlowSnapshot {
        const state = this.run.getState();
        return {
            screen: this.getScreen(),
            run: state,
            selectedBuildSeedId: state.selectedBuildSeedId,
            selectedRewardId: this.selectedRewardId,
            battleActive: state.phase === 'battle-running' && this.battle !== null,
            currentBattleSeed: state.currentBattleSeed,
        };
    }

    getInteractionGeneration(): number {
        return this.interactionGeneration;
    }

    getScreen(): RunFlowScreen {
        if (this.terminalError) {
            return 'error';
        }
        switch (this.run.getState().phase) {
            case 'choose-build-seed':
            case 'battle-ready':
                return 'build';
            case 'map-choice':
                return 'map';
            case 'battle-running':
                return 'battle';
            case 'reward-choice':
                return 'reward';
            case 'shop':
                return 'shop';
            case 'rest':
                return 'rest';
            case 'event':
                return 'event';
            case 'run-victory':
                return 'victory';
            case 'run-defeat':
                return 'defeat';
            case 'run-error':
                return 'error';
        }
    }

    getBuildSeeds() {
        return this.run.getBuildSeedChoices();
    }

    getRewardChoices(): RewardDefinition[] {
        return this.run.getState().phase === 'reward-choice'
            ? this.run.getPendingRewardChoices()
            : [];
    }

    getRewardChoiceViews(rewardIds?: readonly string[]): RewardChoiceViewModel[] {
        if (this.run.getState().phase !== 'reward-choice') {
            return [];
        }
        const state = this.run.getState();
        const offeredIds = state.pendingRewardChoices.map((offer) => offer.rewardId);
        const ids = rewardIds ? [...rewardIds] : offeredIds;
        return ids.map((rewardId) => {
            const reward = this.content.rewards.find((candidate) => candidate.id === rewardId);
            if (!reward) {
                throw new Error(`奖励不存在：${rewardId}`);
            }
            return buildRewardChoiceViewModel(
                reward,
                state,
                offeredIds.indexOf(rewardId) !== -1,
            );
        });
    }

    getAcquiredRewards(): RunFlowRewardSummary[] {
        const state = this.run.getState();
        return state.acquiredRewardIds.map((rewardId) => ({
            id: rewardId,
            title: this.content.rewards.find((reward) => reward.id === rewardId)?.title
                ?? rewardId,
        }));
    }

    getBattle(): BattleSimulation | null {
        return this.battle;
    }

    getBattleSetup(): RunBattleSetup | null {
        return this.setup ? JSON.parse(JSON.stringify(this.setup)) as RunBattleSetup : null;
    }

    getCurrentMapNode(): RunMapNode | null {
        return this.run.getCurrentMapNode();
    }

    getMapNodePreviews(): RunMapNodePreview[] {
        const map = this.run.getState().map;
        if (!map) {
            return [];
        }
        return map.nodes.map((node) => {
            if (node.kind === 'shop') {
                const shop = (this.content.shops ?? []).find(
                    (candidate) => candidate.id === node.shopId,
                );
                return {
                    nodeId: node.id,
                    title: shop?.title ?? node.title,
                    description: shop
                        ? `库存 ${shop.minOffers}-${shop.maxOffers} 项 · 刷新 ${shop.maxRefreshes} 次`
                        : '商店内容缺失',
                };
            }
            if (node.kind === 'rest') {
                const rest = (this.content.rests ?? []).find(
                    (candidate) => candidate.id === node.restId,
                );
                return {
                    nodeId: node.id,
                    title: rest?.title ?? node.title,
                    description: rest
                        ? `恢复 ${Math.round(rest.healMaxHpRatio * 100)}% 或花 ${rest.upgradePrice} 金币训练`
                        : '休整内容缺失',
                };
            }
            if (node.kind === 'event') {
                const event = (this.content.events ?? []).find(
                    (candidate) => candidate.id === node.eventId,
                );
                return {
                    nodeId: node.id,
                    title: event?.title ?? node.title,
                    description: event?.description ?? '事件内容缺失',
                };
            }
            const encounter = this.content.longRunEncounters?.[node.encounterId ?? ''];
            return {
                nodeId: node.id,
                title: node.title,
                description: encounter?.title ?? node.description,
            };
        });
    }

    getCurrentShopDefinition() {
        return this.run.getCurrentShopDefinition();
    }

    getShopOffers(): RunShopOfferView[] {
        return (this.run.getState().shop?.offers ?? []).map((offer) => {
            const reward = this.content.rewards.find(
                (candidate) => candidate.id === offer.rewardId,
            );
            if (!reward) {
                throw new Error(`商店奖励不存在：${offer.rewardId}`);
            }
            return {
                offer: JSON.parse(JSON.stringify(offer)) as RunShopOffer,
                reward: JSON.parse(JSON.stringify(reward)) as RewardDefinition,
            };
        });
    }

    getCurrentRestDefinition() {
        return this.run.getCurrentRestDefinition();
    }

    getCurrentEventDefinition() {
        return this.run.getCurrentEventDefinition();
    }

    getEventOptionReasons(): Record<string, string> {
        const state = this.run.getState();
        const definition = this.run.getCurrentEventDefinition();
        const reasons: Record<string, string> = {};
        for (const option of definition?.options ?? []) {
            if (option.goldDelta < 0 && state.resources.gold + option.goldDelta < 0) {
                reasons[option.id] = `金币不足：需要 ${-option.goldDelta}`;
                continue;
            }
            if (option.rewardId) {
                const reward = this.content.rewards.find(
                    (candidate) => candidate.id === option.rewardId,
                );
                if (!reward) {
                    reasons[option.id] = `奖励不存在：${option.rewardId}`;
                    continue;
                }
                const eligibility = getRewardEligibility(reward, state);
                if (!eligibility.available) {
                    reasons[option.id] = eligibility.message;
                    continue;
                }
            }
            if (
                option.upgradeId
                && state.acquiredUpgradeIds.indexOf(option.upgradeId) >= 0
            ) {
                reasons[option.id] = '该强化已经获得';
            }
        }
        return reasons;
    }

    getRestOptionReasons(): { heal: string | null; train: string | null } {
        const state = this.run.getState();
        const definition = this.run.getCurrentRestDefinition();
        const eligibleCount = this.content.rewards.filter(
            (reward) => getRewardEligibility(reward, state).available,
        ).length;
        return {
            heal: null,
            train: definition && state.resources.gold < definition.upgradePrice
                ? `金币不足：需要 ${definition.upgradePrice}`
                : eligibleCount === 0
                    ? '当前没有可训练强化'
                    : null,
        };
    }

    getRewardControlCosts(): { refresh: number; skip: number } {
        const economy = this.content.economy;
        return {
            refresh: economy?.rewardRefreshCost ?? 0,
            skip: economy?.rewardSkipGold ?? 0,
        };
    }

    getShopRefreshCost(): number {
        return this.content.economy?.shopRefreshCost ?? 0;
    }

    noteBattleAllyReplacement(
        removedActorId: string,
        reserveActorId: string,
        removedCurrentHp: number,
        removedMaxHp: number,
    ): boolean {
        return this.run.noteBattleAllyReplacement(
            removedActorId,
            reserveActorId,
            removedCurrentHp,
            removedMaxHp,
        );
    }

    selectBuildSeed(buildSeedId: string): RunFlowActionResult {
        if (this.getScreen() !== 'build') {
            return flowFailure('invalid-phase', '当前阶段不能选择构筑种子');
        }
        const state = this.run.getState();
        const initialSelection = state.phase === 'choose-build-seed';
        const canReselectFirstBattle = state.phase === 'battle-ready'
            && state.encounterIndex === 0
            && state.battleHistory.length === 0
            && state.acquiredRewardIds.length === 0
            && this.battle === null
            && this.setup === null;
        if (!initialSelection && !canReselectFirstBattle) {
            return flowFailure('invalid-phase', '首战开始后不能切换构筑种子');
        }
        const candidate = canReselectFirstBattle
            ? this.createRun(state.runSeed)
            : this.run;
        const result = candidate.chooseBuildSeed(buildSeedId);
        if (!result.ok) {
            return runFlowFailure(result.error);
        }
        this.run = candidate;
        return { ok: true };
    }

    startBattle(): RunFlowActionResult<RunBattleSetup> {
        if (this.run.getState().phase === 'battle-running') {
            return flowFailure('invalid-phase', '当前战斗已经在进行');
        }
        if (this.run.getState().phase === 'choose-build-seed') {
            return flowFailure('selection-required', '尚未选择构筑种子');
        }
        let candidateRun: RunSimulation;
        try {
            candidateRun = this.runMode === 'long-run'
                ? this.run.clone()
                : this.materializeRunAtCurrentState();
        } catch (error) {
            return flowFailure(
                'battle-construction-failed',
                error instanceof Error ? error.message : String(error),
            );
        }
        const prepared = this.prepareBattle(candidateRun);
        if (!prepared.ok || !prepared.value) {
            return {
                ok: false,
                error: prepared.error ?? {
                    code: 'battle-construction-failed',
                    message: '无法构造战斗',
                },
            };
        }
        return { ok: true, value: this.commitPreparedBattle(prepared.value) };
    }

    selectReward(rewardId: string): RunFlowActionResult<RewardDefinition> {
        if (this.run.getState().phase !== 'reward-choice') {
            return flowFailure('invalid-phase', '当前阶段不能选择奖励');
        }
        const choice = this.getRewardChoiceViews().find(
            (candidate) => candidate.reward.id === rewardId,
        );
        if (!choice) {
            return flowFailure('reward-not-offered', `奖励不在当前 offer 中：${rewardId}`);
        }
        if (!choice.selectable) {
            return flowFailure(
                choice.disabledReason ?? 'reward-not-offered',
                choice.message,
            );
        }
        this.selectedRewardId = choice.reward.id;
        return { ok: true, value: choice.reward };
    }

    commitReward(): RunFlowActionResult<RunBattleSetup> {
        if (this.run.getState().phase !== 'reward-choice') {
            return flowFailure('invalid-phase', '奖励已经应用或当前阶段不能提交');
        }
        if (!this.selectedRewardId) {
            return flowFailure('reward-selection-required', '尚未选择奖励');
        }
        const selectedRewardId = this.selectedRewardId;
        if (this.runMode === 'long-run') {
            const candidate = this.run.clone();
            const chosen = candidate.chooseReward(selectedRewardId);
            if (!chosen.ok) {
                return runFlowFailure(chosen.error);
            }
            this.run = candidate;
            this.clearBattleState();
            return { ok: true };
        }
        let candidateRun: RunSimulation;
        try {
            candidateRun = this.materializeRunAtCurrentState();
        } catch (error) {
            return flowFailure(
                'battle-construction-failed',
                error instanceof Error ? error.message : String(error),
            );
        }
        const chosen = candidateRun.chooseReward(selectedRewardId);
        if (!chosen.ok) {
            return runFlowFailure(chosen.error);
        }
        const prepared = this.prepareBattle(candidateRun);
        if (!prepared.ok || !prepared.value) {
            return {
                ok: false,
                error: prepared.error ?? {
                    code: 'battle-construction-failed',
                    message: '无法构造战斗',
                },
            };
        }
        return { ok: true, value: this.commitPreparedBattle(prepared.value) };
    }

    enterMapNode(nodeId: string): RunFlowActionResult<RunMapNode | RunBattleSetup> {
        if (this.runMode !== 'long-run' || this.run.getState().phase !== 'map-choice') {
            return flowFailure('invalid-phase', '当前阶段不能进入地图节点');
        }
        const candidate = this.run.clone();
        const selected = candidate.selectMapNode(nodeId);
        if (!selected.ok || !selected.value) {
            return runFlowFailure(selected.error);
        }
        if (candidate.getState().phase === 'battle-ready') {
            const prepared = this.prepareBattle(candidate);
            if (!prepared.ok || !prepared.value) {
                return {
                    ok: false,
                    error: prepared.error ?? {
                        code: 'battle-construction-failed',
                        message: '无法构造战斗',
                    },
                };
            }
            return { ok: true, value: this.commitPreparedBattle(prepared.value) };
        }
        this.run = candidate;
        this.clearBattleState();
        return { ok: true, value: selected.value };
    }

    refreshReward(): RunFlowActionResult {
        const result = this.run.refreshRewardOffer();
        if (!result.ok) {
            return runFlowFailure(result.error);
        }
        this.selectedRewardId = null;
        return { ok: true };
    }

    skipReward(): RunFlowActionResult {
        if (this.runMode !== 'long-run') {
            return flowFailure('invalid-phase', '首片流程不支持跳过奖励');
        }
        const result = this.run.skipReward();
        if (!result.ok) {
            return runFlowFailure(result.error);
        }
        this.clearBattleState();
        return { ok: true };
    }

    buyShopItem(offerId: string): RunFlowActionResult<RewardDefinition> {
        const result = this.run.buyShopItem(offerId);
        return result.ok && result.value
            ? { ok: true, value: result.value }
            : runFlowFailure(result.error);
    }

    refreshShop(): RunFlowActionResult {
        const result = this.run.refreshShop();
        return result.ok ? { ok: true } : runFlowFailure(result.error);
    }

    leaveShop(): RunFlowActionResult {
        const result = this.run.leaveShop();
        if (!result.ok) {
            return runFlowFailure(result.error);
        }
        this.clearBattleState();
        return { ok: true };
    }

    resolveRestOption(option: 'heal' | 'train'): RunFlowActionResult<RewardDefinition> {
        const result = this.run.resolveRestOption(option);
        if (!result.ok) {
            return runFlowFailure(result.error);
        }
        this.clearBattleState();
        return { ok: true, value: result.value };
    }

    resolveEventOption(optionId: string): RunFlowActionResult {
        const result = this.run.resolveEventOption(optionId);
        if (!result.ok) {
            return runFlowFailure(result.error);
        }
        this.clearBattleState();
        return { ok: true };
    }

    update(dt: number): BattleEvent[] {
        if (this.getScreen() !== 'battle' || !this.battle) {
            return [];
        }
        const seconds = Number.isFinite(dt) && dt > 0
            ? Math.min(dt, MAX_UPDATE_SECONDS)
            : 0;
        if (seconds <= 0) {
            return [];
        }
        this.stepRemainder += seconds;
        const events: BattleEvent[] = [];
        while (this.stepRemainder + Number.EPSILON >= FIXED_STEP) {
            events.push(...this.battle.update(FIXED_STEP));
            this.stepRemainder -= FIXED_STEP;
            if (this.battle.getOutcome() !== 'ongoing') {
                this.stepRemainder = 0;
                this.resolveBattle();
                break;
            }
        }
        return events;
    }

    getVictorySummary(): RunVictorySummary {
        const state = this.run.getState();
        let ruleDamage = 0;
        let ruleShield = 0;
        let statusApplied = 0;
        let shieldGained = 0;
        const triggerRuleIds: string[] = [];
        const triggerSourceIds: string[] = [];
        const damageRuleIds: string[] = [];
        const damageSourceIds: string[] = [];
        const shieldRuleIds: string[] = [];
        const shieldSourceIds: string[] = [];
        const statusRuleIds: string[] = [];
        const statusSourceIds: string[] = [];
        let ruleStatusCount = 0;
        for (const record of state.battleHistory) {
            ruleDamage += sumTelemetryRecord(record.telemetry.ruleDamageByRule);
            ruleShield += sumTelemetryRecord(record.telemetry.ruleShieldByRule);
            statusApplied += sumTelemetryRecord(record.telemetry.statusAppliedCounts);
            shieldGained += record.metrics.shieldGained ?? 0;
            for (const trace of record.telemetry.ruleEvents) {
                if (trace.outcome !== 'triggered') {
                    continue;
                }
                addUnique(triggerRuleIds, trace.ruleId);
                for (const sourceId of trace.ruleSourceIds) {
                    addUnique(triggerSourceIds, sourceId);
                }
                if ((trace.damage ?? 0) > 0) {
                    addUnique(damageRuleIds, trace.ruleId);
                    for (const sourceId of trace.ruleSourceIds) {
                        addUnique(damageSourceIds, sourceId);
                    }
                }
                if ((trace.shield ?? 0) > 0) {
                    addUnique(shieldRuleIds, trace.ruleId);
                    for (const sourceId of trace.ruleSourceIds) {
                        addUnique(shieldSourceIds, sourceId);
                    }
                }
                if (trace.status === 'burn' || trace.status === 'stun') {
                    ruleStatusCount += 1;
                    addUnique(statusRuleIds, trace.ruleId);
                    for (const sourceId of trace.ruleSourceIds) {
                        addUnique(statusSourceIds, sourceId);
                    }
                }
            }
        }
        const makeMechanism = (
            id: RunFlowMechanismSummary['id'],
            label: string,
            value: number,
            ruleIds: string[],
            sourceIds: string[],
        ): RunFlowMechanismSummary => ({
            id,
            label,
            value,
            ruleIds: [...ruleIds],
            sourceIds: [...sourceIds],
            sourceLabels: sourceIds.map((sourceId) => this.describeSource(sourceId)),
        });
        return {
            runMode: state.runMode,
            battleOutcomes: state.battleHistory.map((record) => record.outcome),
            routeTags: [...state.routeTags],
            acquiredRewardIds: [...state.acquiredRewardIds],
            acquiredRewards: state.acquiredRewardIds.map((rewardId) => ({
                id: rewardId,
                title: this.content.rewards.find((reward) => reward.id === rewardId)?.title
                    ?? rewardId,
            })),
            acquiredUpgradeIds: [...state.acquiredUpgradeIds],
            visitedNodeKinds: (state.map?.visitedNodeIds ?? []).map((nodeId) => (
                state.map?.nodes.find((node) => node.id === nodeId)?.kind ?? nodeId
            )),
            resources: JSON.parse(JSON.stringify(state.resources)) as RunState['resources'],
            allyHealth: JSON.parse(JSON.stringify(state.allyHealth)) as RunState['allyHealth'],
            mechanisms: [
                makeMechanism(
                    'rule-triggers',
                    '规则触发',
                    state.statistics.totalRuleTriggers,
                    triggerRuleIds,
                    triggerSourceIds,
                ),
                makeMechanism(
                    'rule-damage',
                    '规则伤害',
                    ruleDamage,
                    damageRuleIds,
                    damageSourceIds,
                ),
                makeMechanism(
                    'rule-shield',
                    '规则护盾',
                    ruleShield,
                    shieldRuleIds,
                    shieldSourceIds,
                ),
                makeMechanism(
                    'status-applied',
                    '全部状态施加',
                    statusApplied,
                    [],
                    [],
                ),
                makeMechanism(
                    'rule-status',
                    '规则状态贡献（灼烧/眩晕）',
                    ruleStatusCount,
                    statusRuleIds,
                    statusSourceIds,
                ),
                makeMechanism(
                    'shield-gained',
                    '总护盾获得',
                    shieldGained,
                    [],
                    [],
                ),
            ],
        };
    }

    restart(): RunFlowActionResult<number> {
        const nextRestartCount = this.restartCount + 1;
        const nextSeed = new SeededRandom(
            this.run.getState().runSeed ^ Math.imul(nextRestartCount, 0x9e3779b1),
        ).nextUint32();
        const nextRun = this.createRun(nextSeed);
        this.restartCount = nextRestartCount;
        this.run = nextRun;
        this.interactionGeneration += 1;
        this.clearBattleState();
        return { ok: true, value: nextSeed };
    }

    dispose(): void {
        this.clearBattleState();
    }

    private createRun(runSeed: number): RunSimulation {
        return new RunSimulation({
            runSeed,
            runMode: this.runMode,
            baseAllies: this.baseAllies,
            baseEnemies: this.baseEnemies,
            content: this.content,
        });
    }

    private describeSource(sourceId: string): string {
        const origin = this.content.origins.find((candidate) => candidate.id === sourceId);
        if (origin) {
            return `${origin.title} (${origin.id})`;
        }
        const reward = this.content.rewards.find((candidate) => candidate.id === sourceId);
        if (reward) {
            return `${reward.title} (${reward.id})`;
        }
        const cross = this.content.crossRules.find((candidate) => candidate.id === sourceId);
        if (cross) {
            return `${cross.id} → ${cross.ruleId}`;
        }
        return sourceId;
    }

    private materializeRunAtCurrentState(): RunSimulation {
        const target = this.run.getState();
        if (
            (target.phase !== 'battle-ready' && target.phase !== 'reward-choice')
            || target.selectedBuildSeedId === null
        ) {
            throw new Error('当前 Run 不处于可重建的 battle-ready 或 reward-choice 状态');
        }
        const next = this.createRun(target.runSeed);
        const selected = next.chooseBuildSeed(target.selectedBuildSeedId);
        if (!selected.ok) {
            throw new Error(selected.error?.message ?? '无法恢复构筑种子');
        }
        for (let index = 0; index < target.battleHistory.length; index += 1) {
            const started = next.startBattle();
            if (!started.ok) {
                throw new Error(started.error?.message ?? `无法恢复第 ${index + 1} 战`);
            }
            const record = target.battleHistory[index];
            const resolved = next.resolveBattle({
                outcome: record.outcome,
                telemetry: record.telemetry,
            });
            if (!resolved.ok) {
                throw new Error(resolved.error?.message ?? `无法恢复第 ${index + 1} 战结果`);
            }
            if (next.getState().phase === 'reward-choice') {
                const rewardId = target.acquiredRewardIds[index];
                if (!rewardId) {
                    if (
                        index === target.battleHistory.length - 1
                        && target.phase === 'reward-choice'
                    ) {
                        break;
                    }
                    throw new Error(`无法恢复第 ${index + 1} 战奖励选择`);
                }
                const reward = next.chooseReward(rewardId);
                if (!reward.ok) {
                    throw new Error(reward.error?.message ?? `无法恢复奖励 ${rewardId}`);
                }
            }
        }
        const restored = next.getState();
        if (
            restored.phase !== target.phase
            || restored.encounterIndex !== target.encounterIndex
            || restored.acquiredRewardIds.length !== target.acquiredRewardIds.length
        ) {
            throw new Error('克隆的 RunState 与当前状态不一致');
        }
        return next;
    }

    private prepareBattle(run: RunSimulation): RunFlowActionResult<PreparedBattleTransition> {
        const started = run.startBattle();
        if (!started.ok || !started.value) {
            return runFlowFailure(started.error);
        }
        const setup = this.applyBattleMode(started.value);
        try {
            const battle = this.battleFactory(setup);
            return {
                ok: true,
                value: { run, setup, battle },
            };
        } catch (error) {
            return flowFailure(
                'battle-construction-failed',
                error instanceof Error ? error.message : String(error),
            );
        }
    }

    private commitPreparedBattle(prepared: PreparedBattleTransition): RunBattleSetup {
        this.run = prepared.run;
        this.setup = prepared.setup;
        this.selectedRewardId = null;
        this.stepRemainder = 0;
        this.battle = prepared.battle;
        return JSON.parse(JSON.stringify(prepared.setup)) as RunBattleSetup;
    }

    private clearBattleState(): void {
        this.battle = null;
        this.setup = null;
        this.selectedRewardId = null;
        this.stepRemainder = 0;
        this.terminalError = null;
    }

    private applyBattleMode(setup: RunBattleSetup): RunBattleSetup {
        const forceFirst = this.forceFirstBattleDefeat && setup.encounterIndex === 0;
        const forceOrdinal = this.forcedBattleDefeatEncounterIndexes.has(
            setup.encounterIndex,
        );
        if (!forceFirst && !forceOrdinal) {
            return setup;
        }
        const allyCurrentHp = {
            ...(setup.allyCurrentHp ?? {}),
        };
        for (const actor of setup.actorDefinitions) {
            if (actor.team === 'ally') {
                allyCurrentHp[actor.id] = 1;
            }
        }
        return {
            ...setup,
            allyCurrentHp,
            actorDefinitions: setup.actorDefinitions.map((actor) => ({
                ...actor,
                attack: 0,
                autoSkill: undefined,
                activeSkill: undefined,
                passive: undefined,
            })),
        };
    }

    private resolveBattle(): void {
        if (!this.battle) {
            return;
        }
        const outcome = this.battle.getOutcome();
        if (outcome === 'ongoing') {
            return;
        }
        const telemetry: BattleTelemetry = this.battle.getTelemetry();
        const allyBattleState = this.battle.actors
            .filter((actor) => actor.team === 'ally')
            .map((actor) => ({
                actorId: actor.id,
                hp: actor.hp,
                maxHp: actor.maxHp,
                alive: actor.alive,
            }));
        const resolved = this.run.resolveBattle({
            outcome: outcome as BattleOutcome as RunBattleResult,
            telemetry,
            allyBattleState,
        });
        if (!resolved.ok) {
            this.terminalError = {
                code: 'battle-resolution-failed',
                message: resolved.error?.message ?? '战斗结果回交失败',
            };
        }
    }
}
