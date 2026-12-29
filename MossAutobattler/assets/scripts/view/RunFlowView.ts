import {
    BlockInputEvents,
    Graphics,
    isValid,
    Label,
    Node,
    UITransform,
} from 'cc';

import type {
    OriginBuildDefinition,
    RouteTag,
} from '../core/run/RunTypes.ts';
import type {
    RewardChoiceViewModel,
    RunFlowSnapshot,
    RunVictorySummary,
} from '../run/RunFlowController.ts';
import { describeRewardOfferAvailability } from '../run/RunFlowController.ts';
import {
    colorFromHex,
    createLabel,
    drawPanel,
    paintButton,
    setNodeSize,
} from './ShapePainter';

export interface RunFlowInteractionToken {
    runGeneration: number;
    uiGeneration: number;
}

interface RunFlowViewCallbacks {
    onSelectBuild: (originId: string, token: RunFlowInteractionToken) => void;
    onStartBattle: (token: RunFlowInteractionToken) => void;
    onSelectReward: (rewardId: string, token: RunFlowInteractionToken) => void;
    onCommitReward: (token: RunFlowInteractionToken) => void;
    onRefreshReward: (token: RunFlowInteractionToken) => void;
    onSkipReward: (token: RunFlowInteractionToken) => void;
    onRetryAction: (token: RunFlowInteractionToken) => void;
    onRestart: (token: RunFlowInteractionToken) => void;
}

interface ActionCard {
    node: Node;
    graphics: Graphics;
    kicker: Label;
    title: Label;
    description: Label;
    detail: Label;
    action: (token: RunFlowInteractionToken) => void;
    boundHandler: (() => void) | null;
}

interface ActionButton {
    node: Node;
    graphics: Graphics;
    label: Label;
    action: (token: RunFlowInteractionToken) => void;
    boundHandler: (() => void) | null;
}

export interface RunFlowDebugNode {
    id: string;
    node: Node;
    disabled: boolean;
}

export interface RunFlowLayoutDebugInfo {
    mode: 'wide' | 'compact';
    viewport: { width: number; height: number };
    responsiveViewport: { width: number; height: number };
    panel: { width: number; height: number };
    screen: { width: number; height: number };
    cards: Array<{
        id: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }>;
    cardsWithinScreen: boolean;
    labelsWithinScreen: boolean;
    textOverlaps: string[];
    labels: Array<{
        id: string;
        width: number;
        height: number;
        fontSize: number;
    }>;
}

export interface RewardViewDebugState {
    count: number;
    context: string;
    commitText: string;
    refreshText: string;
    refreshDisabled: boolean;
    skipText: string;
    cards: Array<{
        id: string;
        detail: string;
        disabled: boolean;
    }>;
}

export interface TerminalViewDebugState {
    title: string;
    message: string;
    retryVisible: boolean;
}

export interface RunTerminalDebugState {
    title: string;
    detail: string;
    retryVisible: boolean;
}

export interface RewardControlView {
    refreshCost: number;
    skipGold: number;
}

const ORIGIN_DETAILS: Readonly<Record<string, {
    kicker: string;
    detail: string;
}>> = {
    'origin-ember': {
        kicker: '灼烧扩散 · 高频触发',
        detail: '优势：压低群体生存\n代价：最大生命 -10%',
    },
    'origin-symbiosis': {
        kicker: '全队护盾 · 持续作战',
        detail: '优势：起始护盾与治疗\n代价：全队攻击 -1',
    },
    'origin-crystal': {
        kicker: '反击眩晕 · 控制反制',
        detail: '优势：反击概率与眩晕\n代价：攻击间隔 +8%',
    },
};

const ROUTE_NAMES: Readonly<Record<RouteTag, string>> = {
    ember: '余烬',
    symbiosis: '共生',
    crystal: '晶脉',
};

const ROUTE_COLORS: Readonly<Record<RouteTag, string>> = {
    ember: '#ff8b5c',
    symbiosis: '#69d18f',
    crystal: '#70d9ef',
};

const REWARD_REASON_LABELS: Readonly<Record<string, string>> = {
    'max-stacks': '已达最大层数',
    'missing-prerequisite': '前置未满足',
    'excluded-reward': '与已选奖励互斥',
    'reward-not-offered': '不在当前奖励 offer',
};

export class RunFlowView {
    readonly node: Node;

    private readonly callbacks: RunFlowViewCallbacks;
    private readonly veil: Graphics;
    private readonly panel: Node;
    private readonly buildScreen: Node;
    private readonly rewardScreen: Node;
    private readonly terminalScreen: Node;
    private readonly buildTitle: Label;
    private readonly buildSubtitle: Label;
    private readonly rewardTitle: Label;
    private readonly buildCards: ActionCard[] = [];
    private readonly rewardCards: ActionCard[] = [];
    private readonly startButton: ActionButton;
    private readonly commitButton: ActionButton;
    private readonly refreshRewardButton: ActionButton;
    private readonly skipRewardButton: ActionButton;
    private readonly restartButton: ActionButton;
    private readonly buildSeedLabel: Label;
    private readonly rewardContextLabel: Label;
    private readonly terminalTitle: Label;
    private readonly terminalDetail: Label;
    private readonly retryButton: ActionButton;
    private buildSeeds: readonly OriginBuildDefinition[] = [];
    private rewardChoices: readonly RewardChoiceViewModel[] = [];
    private rewardBaseContext = '';
    private snapshot: RunFlowSnapshot | null = null;
    private terminalSummary: RunVictorySummary | null = null;
    private layoutInfo: RunFlowLayoutDebugInfo | null = null;
    private busy = false;
    private runGeneration = 1;
    private interactionGeneration = 1;
    private actionRenderingEpoch = 0;
    private interactionLayerKey: string | null = null;
    private actionError: TerminalViewDebugState | null = null;
    private refreshRewardDisabled = false;

    constructor(parent: Node, callbacks: RunFlowViewCallbacks) {
        this.callbacks = callbacks;
        this.node = new Node('RunFlowView');
        this.node.setParent(parent);
        this.node.addComponent(BlockInputEvents);
        this.veil = this.node.addComponent(Graphics);

        this.panel = new Node('RunFlowPanel');
        this.panel.setParent(this.node);

        this.buildScreen = this.createScreen('BuildScreen');
        this.buildTitle = createLabel(
            this.buildScreen,
            'Title',
            '选择起源孢子',
            34,
            '#f2ffe8',
            760,
            54,
        );
        this.buildTitle.node.setPosition(0, 224, 0);
        this.buildSubtitle = createLabel(
            this.buildScreen,
            'Subtitle',
            '本局构筑会改变战斗规则，后续奖励可继续强化或转型。',
            16,
            '#bcd6c0',
            800,
            34,
        );
        this.buildSubtitle.node.setPosition(0, 180, 0);
        this.buildSeedLabel = createLabel(
            this.buildScreen,
            'Seed',
            '',
            15,
            '#d8efd4',
            760,
            30,
        );
        this.buildSeedLabel.node.setPosition(0, 145, 0);

        for (let index = 0; index < 3; index += 1) {
            const card = this.createActionCard(
                this.buildScreen,
                `BuildCard-${index}`,
                270,
                278,
                (token) => {
                    this.requestSelectBuild(index, token);
                },
            );
            this.buildCards.push(card);
        }
        this.startButton = this.createActionButton(
            this.buildScreen,
            'StartBattleButton',
            '请选择构筑',
            292,
            54,
            (token) => {
                this.requestStartBattle(token);
            },
        );
        this.startButton.node.setPosition(0, -238, 0);

        this.rewardScreen = this.createScreen('RewardScreen');
        this.rewardTitle = createLabel(
            this.rewardScreen,
            'Title',
            '选择构筑奖励',
            34,
            '#f2ffe8',
            760,
            54,
        );
        this.rewardTitle.node.setPosition(0, 224, 0);
        this.rewardContextLabel = createLabel(
            this.rewardScreen,
            'Context',
            '',
            16,
            '#bcd6c0',
            820,
            48,
        );
        this.rewardContextLabel.node.setPosition(0, 174, 0);
        for (let index = 0; index < 3; index += 1) {
            const card = this.createActionCard(
                this.rewardScreen,
                `RewardCard-${index}`,
                270,
                286,
                (token) => {
                    this.requestSelectReward(index, token);
                },
            );
            this.rewardCards.push(card);
        }
        this.commitButton = this.createActionButton(
            this.rewardScreen,
            'CommitRewardButton',
            '请选择奖励',
            320,
            54,
            (token) => {
                this.requestCommitReward(token);
            },
        );
        this.commitButton.node.setPosition(0, -238, 0);
        this.refreshRewardButton = this.createActionButton(
            this.rewardScreen,
            'RefreshRewardButton',
            '刷新奖励',
            180,
            48,
            (token) => {
                this.requestRefreshReward(token);
            },
        );
        this.refreshRewardButton.node.active = false;
        this.skipRewardButton = this.createActionButton(
            this.rewardScreen,
            'SkipRewardButton',
            '跳过奖励',
            180,
            48,
            (token) => {
                this.requestSkipReward(token);
            },
        );
        this.skipRewardButton.node.active = false;

        this.terminalScreen = this.createScreen('TerminalScreen');
        this.terminalTitle = createLabel(
            this.terminalScreen,
            'Title',
            '远征结束',
            42,
            '#f2ffe8',
            760,
            70,
        );
        this.terminalTitle.node.setPosition(0, 200, 0);
        this.terminalDetail = createLabel(
            this.terminalScreen,
            'Detail',
            '',
            18,
            '#d4e8d2',
            760,
            300,
        );
        this.terminalDetail.node.setPosition(0, 20, 0);
        this.retryButton = this.createActionButton(
            this.terminalScreen,
            'RetryActionButton',
            '返回并重试',
            230,
            54,
            (token) => {
                this.requestRetryAction(token);
            },
        );
        this.retryButton.node.active = false;
        this.restartButton = this.createActionButton(
            this.terminalScreen,
            'RestartButton',
            '再来一局',
            230,
            54,
            (token) => {
                this.requestRestart(token);
            },
        );
        this.restartButton.node.setPosition(0, -226, 0);

        this.rebindInteractions();
        this.node.active = false;
    }

    setInteractionGeneration(generation: number): void {
        if (
            Number.isSafeInteger(generation)
            && generation > 0
            && generation !== this.runGeneration
        ) {
            this.runGeneration = generation;
            this.interactionLayerKey = null;
        }
    }

    getInteractionGeneration(): number {
        return this.interactionGeneration;
    }

    getActionRenderingEpoch(): number {
        return this.actionRenderingEpoch;
    }

    getRunGeneration(): number {
        return this.runGeneration;
    }

    getCurrentInteractionToken(): RunFlowInteractionToken {
        return {
            runGeneration: this.runGeneration,
            uiGeneration: this.interactionGeneration,
        };
    }

    isCurrentInteraction(token: RunFlowInteractionToken): boolean {
        return token.runGeneration === this.runGeneration
            && token.uiGeneration === this.interactionGeneration;
    }

    captureDebugAction(id: string): (() => void) | null {
        if (this.buildScreen.active) {
            if (id === 'build:start') {
                return this.startButton.boundHandler;
            }
            if (id.startsWith('build:')) {
                const seedId = id.slice('build:'.length);
                const index = this.buildSeeds.findIndex((seed) => seed.id === seedId);
                if (index >= 0) {
                    return this.buildCards[index].boundHandler;
                }
            }
        }
        if (this.rewardScreen.active) {
            if (id === 'reward:commit') {
                return this.commitButton.boundHandler;
            }
            if (id === 'reward:refresh') {
                return this.refreshRewardButton.boundHandler;
            }
            if (id === 'reward:skip') {
                return this.skipRewardButton.boundHandler;
            }
            if (id.startsWith('reward:')) {
                const rewardId = id.slice('reward:'.length);
                const index = this.rewardChoices.findIndex(
                    (choice) => choice.reward.id === rewardId,
                );
                if (index >= 0) {
                    return this.rewardCards[index].boundHandler;
                }
            }
        }
        if (this.terminalScreen.active) {
            if (id === 'terminal:retry' && this.retryButton.node.active) {
                return this.retryButton.boundHandler;
            }
            if (id === 'terminal:restart') {
                return this.restartButton.boundHandler;
            }
        }
        return null;
    }

    private rebindInteractions(): void {
        this.actionRenderingEpoch += 1;
        const renderingEpoch = this.actionRenderingEpoch;
        const token: RunFlowInteractionToken = Object.freeze({
            runGeneration: this.runGeneration,
            uiGeneration: this.interactionGeneration,
        });
        const bind = (entry: ActionCard | ActionButton): void => {
            if (entry.boundHandler) {
                entry.node.off(Node.EventType.TOUCH_END, entry.boundHandler, this);
            }
            const boundHandler = () => {
                if (
                    !isValid(entry.node)
                    || renderingEpoch !== this.actionRenderingEpoch
                ) {
                    return;
                }
                entry.action(token);
            };
            entry.boundHandler = boundHandler;
            entry.node.on(Node.EventType.TOUCH_END, boundHandler, this);
        };
        this.buildCards.forEach(bind);
        this.rewardCards.forEach(bind);
        bind(this.startButton);
        bind(this.commitButton);
        bind(this.refreshRewardButton);
        bind(this.skipRewardButton);
        bind(this.retryButton);
        bind(this.restartButton);
    }

    private enterInteractionLayer(key: string): void {
        const stableKey = `${this.runGeneration}:${key}`;
        if (stableKey === this.interactionLayerKey) {
            return;
        }
        this.interactionLayerKey = stableKey;
        this.interactionGeneration += 1;
        this.rebindInteractions();
    }

    private isCurrentAction(token: RunFlowInteractionToken, requireIdle = true): boolean {
        return this.isCurrentInteraction(token)
            && (!requireIdle || !this.busy);
    }

    private requestSelectBuild(index: number, token: RunFlowInteractionToken): void {
        if (!this.isCurrentAction(token)) {
            return;
        }
        const seed = this.buildSeeds[index];
        if (seed) {
            this.callbacks.onSelectBuild(seed.id, token);
        }
    }

    private requestStartBattle(token: RunFlowInteractionToken): void {
        if (this.isCurrentAction(token)) {
            this.callbacks.onStartBattle(token);
        }
    }

    private requestSelectReward(index: number, token: RunFlowInteractionToken): void {
        if (!this.isCurrentAction(token)) {
            return;
        }
        const choice = this.rewardChoices[index];
        if (!choice) {
            return;
        }
        if (!choice.selectable) {
            this.rewardContextLabel.string = [
                this.rewardBaseContext,
                `不可选：${REWARD_REASON_LABELS[choice.disabledReason ?? ''] ?? '未知原因'}`,
                choice.message,
            ].join(' · ');
            return;
        }
        this.callbacks.onSelectReward(choice.reward.id, token);
    }

    private requestCommitReward(token: RunFlowInteractionToken): void {
        if (this.isCurrentAction(token)) {
            this.callbacks.onCommitReward(token);
        }
    }

    private requestRefreshReward(token: RunFlowInteractionToken): void {
        if (this.isCurrentAction(token) && !this.refreshRewardDisabled) {
            this.callbacks.onRefreshReward(token);
        }
    }

    private requestSkipReward(token: RunFlowInteractionToken): void {
        if (this.isCurrentAction(token)) {
            this.callbacks.onSkipReward(token);
        }
    }

    private requestRetryAction(token: RunFlowInteractionToken): void {
        if (this.isCurrentAction(token)) {
            this.callbacks.onRetryAction(token);
        }
    }

    private requestRestart(token: RunFlowInteractionToken): void {
        if (this.isCurrentAction(token)) {
            this.callbacks.onRestart(token);
        }
    }

    showBuild(
        snapshot: RunFlowSnapshot,
        seeds: readonly OriginBuildDefinition[],
    ): void {
        this.snapshot = snapshot;
        this.buildSeeds = seeds;
        this.terminalSummary = null;
        this.actionError = null;
        this.retryButton.node.active = false;
        this.enterInteractionLayer(
            `build:${snapshot.run.phase}:${snapshot.run.encounterIndex}:${snapshot.run.battleHistory.length}`,
        );
        this.showOnly(this.buildScreen);
        this.buildSeedLabel.string = snapshot.run.runMode === 'long-run'
            ? `Seed ${snapshot.run.runCode} · 路线 0/${snapshot.run.maxEncounters}`
            : `Seed ${snapshot.run.runCode} · 场次 0/${snapshot.run.maxEncounters}`;
        for (let index = 0; index < this.buildCards.length; index += 1) {
            const card = this.buildCards[index];
            const seed = seeds[index];
            card.node.active = Boolean(seed);
            if (!seed) {
                continue;
            }
            const selected = snapshot.selectedBuildSeedId === seed.id;
            const details = ORIGIN_DETAILS[seed.id];
            card.kicker.string = `${ROUTE_NAMES[seed.routeTag]} · ${details?.kicker ?? seed.routeTag}`;
            card.kicker.color = colorFromHex(seed.accentColor);
            card.title.string = seed.title;
            card.description.string = seed.description;
            card.detail.string = details?.detail ?? '';
            this.paintCard(card, seed.accentColor, selected, false);
        }

        const selectedSeed = seeds.find(
            (seed) => seed.id === snapshot.selectedBuildSeedId,
        );
        this.startButton.label.string = selectedSeed
            ? `以${selectedSeed.title}开始`
            : '请选择构筑';
        this.startButton.label.color = colorFromHex(selectedSeed ? '#ffffff' : '#8a9b91');
        paintButton(
            this.startButton.node,
            292,
            54,
            selectedSeed ? '#2e6b4c' : '#253a30',
            selectedSeed ? selectedSeed.accentColor : '#567064',
        );
        this.busy = false;
    }

    showReward(
        snapshot: RunFlowSnapshot,
        rewards: readonly RewardChoiceViewModel[],
        controls?: RewardControlView,
    ): void {
        this.snapshot = snapshot;
        this.rewardChoices = rewards;
        this.terminalSummary = null;
        this.actionError = null;
        this.retryButton.node.active = false;
        this.enterInteractionLayer(
            `reward:${snapshot.run.encounterIndex}:${snapshot.run.battleHistory.length}:${snapshot.currentBattleSeed}`,
        );
        this.showOnly(this.rewardScreen);
        const selectableCount = rewards.filter((choice) => choice.selectable).length;
        const routeText = snapshot.run.routeTags
            .map((tag) => ROUTE_NAMES[tag])
            .join(' + ') || '未成形';
        const longRun = snapshot.run.runMode === 'long-run';
        const rewardStep = Math.min(
            snapshot.run.encounterIndex + 1,
            snapshot.run.maxEncounters,
        );
        const remainingSteps = Math.max(
            0,
            snapshot.run.maxEncounters - rewardStep,
        );
        this.rewardBaseContext = [
            longRun
                ? `节点 ${rewardStep}/${snapshot.run.maxEncounters} 战斗胜利`
                : `第 ${rewardStep}/${snapshot.run.maxEncounters} 战胜利`,
            `当前路线：${routeText}`,
            longRun
                ? `剩余 ${remainingSteps} 节点`
                : `剩余 ${remainingSteps} 战`,
            describeRewardOfferAvailability(selectableCount).message,
        ].join(' · ');
        this.rewardContextLabel.string = this.rewardBaseContext;

        for (let index = 0; index < this.rewardCards.length; index += 1) {
            const card = this.rewardCards[index];
            const choice = rewards[index];
            card.node.active = Boolean(choice);
            if (!choice) {
                continue;
            }
            const reward = choice.reward;
            const selected = snapshot.selectedRewardId === reward.id;
            const tags = reward.routeTags
                .map((tag) => ROUTE_NAMES[tag])
                .join(' + ');
            card.kicker.string = `${reward.rarity.toUpperCase()} · ${tags}`;
            card.kicker.color = colorFromHex(ROUTE_COLORS[reward.routeTags[0] ?? 'symbiosis']);
            card.title.string = reward.title;
            card.description.string = reward.description;
            card.detail.string = choice.selectable
                ? reward.routeTags.length > 1
                    ? '桥梁奖励：选择后同时获得两侧路线'
                    : this.describeRewardState(reward)
                : `${REWARD_REASON_LABELS[choice.disabledReason ?? ''] ?? '不可选'}\n${choice.message}`;
            this.paintCard(
                card,
                ROUTE_COLORS[reward.routeTags[0] ?? 'symbiosis'],
                selected,
                !choice.selectable,
            );
        }

        if (selectableCount === 0) {
            this.commitButton.label.string = '可选奖励不足';
        } else if (snapshot.selectedRewardId) {
            const reward = rewards.find(
                (entry) => entry.reward.id === snapshot.selectedRewardId,
            )?.reward;
            this.commitButton.label.string = longRun
                ? `应用「${reward?.title ?? '奖励'}」并返回地图`
                : `应用「${reward?.title ?? '奖励'}」并进入下一战`;
        } else {
            this.commitButton.label.string = selectableCount < 3
                ? `请选择奖励 · 可用 ${selectableCount} 项（不足）`
                : '请选择奖励';
        }
        this.paintCommitButton(Boolean(snapshot.selectedRewardId));
        const hasLongRunControls = longRun && controls !== undefined;
        this.refreshRewardButton.node.active = hasLongRunControls;
        this.skipRewardButton.node.active = hasLongRunControls;
        this.refreshRewardDisabled = false;
        if (hasLongRunControls) {
            const refreshUnavailable = snapshot.run.resources.rewardRefreshCount >= 1;
            const refreshPoor = snapshot.run.resources.gold < controls!.refreshCost;
            this.refreshRewardDisabled = refreshUnavailable || refreshPoor;
            const refreshReason = refreshUnavailable
                ? '本页已刷新，不能再次刷新'
                : refreshPoor
                    ? `金币不足，刷新需要 ${controls!.refreshCost} 金币`
                    : '';
            this.refreshRewardButton.label.string = refreshUnavailable
                ? '本页已刷新'
                : `刷新 · ${controls!.refreshCost} 金币${refreshPoor ? '（不足）' : ''}`;
            this.skipRewardButton.label.string = `跳过 · +${controls!.skipGold} 金币`;
            this.refreshRewardButton.label.color = colorFromHex(
                refreshUnavailable || refreshPoor ? '#8a9b91' : '#ffffff',
            );
            this.skipRewardButton.label.color = colorFromHex('#ffffff');
            if (refreshReason) {
                this.rewardContextLabel.string = `${this.rewardBaseContext} · ${refreshReason}`;
            }
        }
        this.busy = false;
    }

    showVictory(
        snapshot: RunFlowSnapshot,
        summary: RunVictorySummary,
    ): void {
        this.snapshot = snapshot;
        this.terminalSummary = summary;
        this.actionError = null;
        this.retryButton.node.active = false;
        this.enterInteractionLayer(
            `victory:${snapshot.run.encounterIndex}:${snapshot.run.battleHistory.length}`,
        );
        this.showOnly(this.terminalScreen);
        const routeText = summary.routeTags.map((tag) => ROUTE_NAMES[tag]).join(' + ');
        const rewards = summary.acquiredRewards
            .map((reward) => `${reward.title} (${reward.id})`)
            .join('、');
        const mechanisms = summary.mechanisms
            .slice(0, 3)
            .map((mechanism) => {
                const rules = mechanism.ruleIds.length > 0
                    ? `规则 ${mechanism.ruleIds.join(' / ')}`
                    : '';
                const sources = mechanism.sourceLabels.length > 0
                    ? `来源 ${mechanism.sourceLabels.join(' / ')}`
                    : '';
                return [
                    `${mechanism.label}：${this.formatValue(mechanism.value)}`,
                    rules,
                    sources,
                ].filter((line) => line.length > 0).join('\n');
            })
            .join('\n');
        const longRun = summary.runMode === 'long-run';
        this.terminalTitle.string = longRun ? '古树远征完成' : '古树新生';
        this.terminalTitle.color = colorFromHex('#b7f5a8');
        this.terminalDetail.string = [
            longRun
                ? `路线节点：${summary.visitedNodeKinds.join(' → ')}`
                : `三场战果：${summary.battleOutcomes.join(' / ')}`,
            `战斗结果：${summary.battleOutcomes.join(' / ')}`,
            `最终路线：${routeText}`,
            `取得奖励：${rewards || '无'}`,
            longRun
                ? `剩余金币：${summary.resources.gold} · 生命：${summary.allyHealth
                    .reduce((sum, entry) => sum + entry.hp, 0)}/${summary.allyHealth
                    .reduce((sum, entry) => sum + entry.maxHp, 0)}`
                : '',
            '',
            mechanisms,
        ].join('\n');
        this.busy = false;
    }

    showDefeat(snapshot: RunFlowSnapshot, summary?: RunVictorySummary): void {
        this.snapshot = snapshot;
        this.terminalSummary = null;
        this.actionError = null;
        this.retryButton.node.active = false;
        this.enterInteractionLayer(
            `defeat:${snapshot.run.encounterIndex}:${snapshot.run.battleHistory.length}`,
        );
        this.showOnly(this.terminalScreen);
        const routeText = snapshot.run.routeTags
            .map((tag) => ROUTE_NAMES[tag])
            .join(' + ') || '尚未成形';
        const lastRecord = snapshot.run.battleHistory[
            snapshot.run.battleHistory.length - 1
        ];
        this.terminalTitle.string = '孢子耗尽';
        this.terminalTitle.color = colorFromHex('#ff9f91');
        const longRun = snapshot.run.runMode === 'long-run';
        const mechanismText = longRun && summary
            ? summary.mechanisms
                .slice(0, 2)
                .map((entry) => (
                    `${entry.label}：${this.formatValue(entry.value)}`
                ))
                .join('\n')
            : '';
        const rewardText = longRun && summary
            ? summary.acquiredRewards
                .map((reward) => `${reward.title} (${reward.id})`)
                .join('、') || '无'
            : '';
        this.terminalDetail.string = [
            snapshot.run.runMode === 'long-run'
                ? `失败节点：${Math.min(snapshot.run.encounterIndex + 1, snapshot.run.maxEncounters)}/${snapshot.run.maxEncounters}`
                : `失败场次：第 ${Math.min(
                    snapshot.run.encounterIndex + 1,
                    snapshot.run.maxEncounters,
                )}/${snapshot.run.maxEncounters} 战`,
            longRun && summary
                ? `已走路径：${summary.visitedNodeKinds.join(' → ')}`
                : '',
            `当前构筑：${routeText}`,
            `本场结果：${lastRecord?.outcome ?? snapshot.run.battleOutcome ?? 'defeat'}`,
            snapshot.run.runMode === 'long-run'
                ? `剩余金币：${snapshot.run.resources.gold} · 生命：${snapshot.run.allyHealth
                    .reduce((sum, entry) => sum + entry.hp, 0)}/${snapshot.run.allyHealth
                    .reduce((sum, entry) => sum + entry.maxHp, 0)}`
                : '',
            longRun ? `取得奖励：${rewardText}` : '',
            '',
            '短板：自动战斗未能击破本场敌人。',
            mechanismText,
            '调整起源或奖励路线后再次挑战。',
        ].join('\n');
        this.busy = false;
    }

    showError(snapshot: RunFlowSnapshot, message: string): void {
        this.snapshot = snapshot;
        this.terminalSummary = null;
        this.actionError = null;
        this.retryButton.node.active = false;
        this.enterInteractionLayer(
            `error:${snapshot.run.encounterIndex}:${snapshot.run.battleHistory.length}`,
        );
        this.showOnly(this.terminalScreen);
        this.terminalTitle.string = '远征诊断错误';
        this.terminalTitle.color = colorFromHex('#ffe29b');
        this.terminalDetail.string = message;
        this.busy = false;
    }

    showActionError(snapshot: RunFlowSnapshot, message: string): void {
        this.snapshot = snapshot;
        this.terminalSummary = null;
        this.actionError = {
            title: '战斗构造失败',
            message,
            retryVisible: true,
        };
        this.retryButton.node.active = true;
        this.enterInteractionLayer(
            `action-error:${snapshot.run.phase}:${snapshot.run.encounterIndex}:${snapshot.run.battleHistory.length}:${snapshot.currentBattleSeed}:${message}`,
        );
        this.showOnly(this.terminalScreen);
        this.terminalTitle.string = '战斗构造失败';
        this.terminalTitle.color = colorFromHex('#ffe29b');
        this.terminalDetail.string = [
            message,
            '',
            '核心 Run 状态与战斗种子保持不变。',
            '可返回原阶段重试，或重开一局。',
        ].join('\n');
        this.busy = false;
    }

    hide(): void {
        this.clearActionError();
        this.enterInteractionLayer('battle');
        this.node.active = false;
        this.busy = true;
    }

    setBusy(busy: boolean): void {
        this.busy = busy;
    }

    layout(width: number, height: number, responsiveWidth = width): void {
        const compact = responsiveWidth < 800;
        const panelWidth = Math.max(1, Math.min(900, width - 20));
        const panelHeight = Math.max(1, Math.min(600, height - 20));
        const screenWidth = Math.max(1, panelWidth - 24);
        const screenHeight = Math.max(1, panelHeight - 24);
        setNodeSize(this.node, width, height);
        this.veil.clear();
        this.veil.fillColor = colorFromHex('#07110d', 242);
        this.veil.rect(-width / 2, -height / 2, width, height);
        this.veil.fill();

        drawPanel(this.panel, panelWidth, panelHeight, '#173328', '#d7f4c4', 20);
        this.panel.setPosition(0, 0, 0);
        for (const screen of [this.buildScreen, this.rewardScreen, this.terminalScreen]) {
            setNodeSize(screen, screenWidth, screenHeight);
            screen.setPosition(0, 0, 0);
        }

        const titleWidth = screenWidth - 36;
        this.resizeLabel(
            this.buildTitle,
            titleWidth,
            compact ? 48 : 54,
            compact ? 28 : 34,
        );
        this.buildTitle.node.setPosition(
            0,
            screenHeight / 2 - (compact ? 32 : 42),
            0,
        );
        this.resizeLabel(
            this.buildSubtitle,
            titleWidth,
            compact ? 54 : 34,
            compact ? 14 : 16,
        );
        this.buildSubtitle.node.setPosition(
            0,
            screenHeight / 2 - (compact ? 86 : 88),
            0,
        );
        this.resizeLabel(this.buildSeedLabel, titleWidth, 28, compact ? 13 : 15);
        this.buildSeedLabel.node.setPosition(
            0,
            screenHeight / 2 - (compact ? 130 : 125),
            0,
        );

        this.resizeLabel(
            this.rewardTitle,
            titleWidth,
            compact ? 48 : 54,
            compact ? 28 : 34,
        );
        this.rewardTitle.node.setPosition(
            0,
            screenHeight / 2 - (compact ? 32 : 42),
            0,
        );
        this.resizeLabel(
            this.rewardContextLabel,
            screenWidth - 30,
            compact ? 64 : 48,
            compact ? 14 : 16,
        );
        this.rewardContextLabel.node.setPosition(0, screenHeight / 2 - 96, 0);

        const buttonWidth = Math.min(compact ? screenWidth - 28 : 320, 360);
        this.resizeButton(this.startButton, buttonWidth, 50, compact ? 16 : 18);
        this.startButton.node.setPosition(0, -screenHeight / 2 + 38, 0);
        const rewardControls = this.refreshRewardButton.node.active
            && this.skipRewardButton.node.active;
        if (rewardControls) {
            const gap = 10;
            const controlWidth = Math.max(
                1,
                Math.min(
                    compact ? (screenWidth - 28 - gap * 2) / 3 : 230,
                    buttonWidth,
                ),
            );
            const offset = controlWidth + gap;
            this.resizeButton(this.refreshRewardButton, controlWidth, 48, compact ? 12 : 14);
            this.refreshRewardButton.node.setPosition(-offset, -screenHeight / 2 + 38, 0);
            this.resizeButton(this.commitButton, controlWidth, 48, compact ? 12 : 14);
            this.commitButton.node.setPosition(0, -screenHeight / 2 + 38, 0);
            this.resizeButton(this.skipRewardButton, controlWidth, 48, compact ? 12 : 14);
            this.skipRewardButton.node.setPosition(offset, -screenHeight / 2 + 38, 0);
        } else {
            this.resizeButton(this.commitButton, buttonWidth, 50, compact ? 16 : 18);
            this.commitButton.node.setPosition(0, -screenHeight / 2 + 38, 0);
        }
        const terminalGap = 12;
        const terminalButtonWidth = compact
            ? Math.max(1, (screenWidth - 44 - terminalGap) / 2)
            : Math.min(240, buttonWidth);
        const terminalButtonOffset = (terminalButtonWidth + terminalGap) / 2;
        this.resizeButton(this.retryButton, terminalButtonWidth, 50, compact ? 15 : 18);
        this.retryButton.node.setPosition(-terminalButtonOffset, -screenHeight / 2 + 38, 0);
        this.resizeButton(this.restartButton, terminalButtonWidth, 50, compact ? 15 : 18);
        this.restartButton.node.setPosition(
            this.retryButton.node.active ? terminalButtonOffset : 0,
            -screenHeight / 2 + 38,
            0,
        );

        if (compact) {
            const gap = 8;
            const threeColumnWidth = (screenWidth - 24 - gap * 2) / 3;
            let cardWidth: number;
            let cardHeight: number;
            let positions: Array<{ x: number; y: number }>;
            if (threeColumnWidth >= 170) {
                const seedY = screenHeight / 2 - 130;
                const cardsTop = seedY - 14 - 10;
                const buttonTop = -screenHeight / 2 + 38 + 25 + 10;
                cardWidth = Math.max(1, threeColumnWidth);
                cardHeight = Math.max(96, Math.min(cardsTop - buttonTop, 260));
                const rowY = buttonTop + cardHeight / 2;
                positions = [-1, 0, 1].map((index) => ({
                    x: index * (cardWidth + gap),
                    y: rowY,
                }));
            } else {
                cardWidth = Math.max(1, (screenWidth - 34 - gap) / 2);
                cardHeight = Math.min(152, (screenHeight - 190) / 2 - gap);
                const rowOneY = 42;
                const rowTwoY = rowOneY - cardHeight - gap;
                positions = [
                    { x: -(cardWidth + gap) / 2, y: rowOneY },
                    { x: (cardWidth + gap) / 2, y: rowOneY },
                    { x: 0, y: rowTwoY },
                ];
            }
            this.layoutCards(this.buildCards, positions, cardWidth, cardHeight, true);
            this.layoutCards(this.rewardCards, positions, cardWidth, cardHeight, true);
        } else {
            const gap = 20;
            const cardWidth = Math.min(270, (screenWidth - 50 - gap * 2) / 3);
            const positions = [-1, 0, 1].map((index) => ({
                x: index * (cardWidth + gap),
                y: -12,
            }));
            this.layoutCards(this.buildCards, positions, cardWidth, 278, false);
            this.layoutCards(this.rewardCards, positions, cardWidth, 286, false);
        }

        this.resizeLabel(this.terminalTitle, titleWidth, 62, compact ? 32 : 42);
        this.terminalTitle.node.setPosition(0, screenHeight / 2 - 58, 0);
        this.resizeLabel(
            this.terminalDetail,
            screenWidth - 44,
            Math.max(180, screenHeight - 190),
            compact ? 15 : 18,
        );
        this.terminalDetail.node.setPosition(0, -8, 0);

        const selectedSeed = this.buildSeeds.find(
            (seed) => seed.id === this.snapshot?.selectedBuildSeedId,
        );
        paintButton(
            this.startButton.node,
            buttonWidth,
            50,
            selectedSeed ? '#2e6b4c' : '#253a30',
            selectedSeed ? selectedSeed.accentColor : '#567064',
        );
        paintButton(
            this.commitButton.node,
            rewardControls
                ? Math.min(compact ? (screenWidth - 48) / 3 : 230, buttonWidth)
                : buttonWidth,
            rewardControls ? 48 : 50,
            this.snapshot?.selectedRewardId ? '#2e6b4c' : '#253a30',
            this.snapshot?.selectedRewardId ? '#b7f5a8' : '#567064',
        );
        if (rewardControls) {
            const controlWidth = Math.min(
                compact ? (screenWidth - 48) / 3 : 230,
                buttonWidth,
            );
            paintButton(
                this.refreshRewardButton.node,
                controlWidth,
                48,
                '#253a30',
                '#70d9ef',
            );
            paintButton(
                this.skipRewardButton.node,
                controlWidth,
                48,
                '#253a30',
                '#ffd166',
            );
        }
        paintButton(
            this.retryButton.node,
            terminalButtonWidth,
            50,
            '#2e6b4c',
            '#b7f5a8',
        );
        paintButton(
            this.restartButton.node,
            terminalButtonWidth,
            50,
            '#2e6b4c',
            '#b7f5a8',
        );
        this.buildSeeds.forEach((seed, index) => {
            this.paintCard(
                this.buildCards[index],
                seed.accentColor,
                this.snapshot?.selectedBuildSeedId === seed.id,
                false,
            );
        });
        this.rewardChoices.forEach((choice, index) => {
            const reward = choice.reward;
            this.paintCard(
                this.rewardCards[index],
                ROUTE_COLORS[reward.routeTags[0] ?? 'symbiosis'],
                this.snapshot?.selectedRewardId === reward.id,
                !choice.selectable,
            );
        });

        const cardDebug = (cards: ActionCard[], prefix: string): RunFlowLayoutDebugInfo['cards'] => (
            cards.map((card, index) => {
                const transform = card.node.getComponent(UITransform)!;
                return {
                    id: `${prefix}-${index}`,
                    x: card.node.position.x,
                    y: card.node.position.y,
                    width: transform.contentSize.width,
                    height: transform.contentSize.height,
                };
            })
        );
        const labels: RunFlowLayoutDebugInfo['labels'] = [
            this.labelDebug('build-title', this.buildTitle),
            this.labelDebug('build-subtitle', this.buildSubtitle),
            this.labelDebug('build-seed', this.buildSeedLabel),
            this.labelDebug('reward-title', this.rewardTitle),
            this.labelDebug('reward-context', this.rewardContextLabel),
            this.labelDebug('terminal-title', this.terminalTitle),
            this.labelDebug('terminal-detail', this.terminalDetail),
        ];
        this.buildCards.forEach((card, index) => {
            labels.push(
                this.labelDebug(`build-${index}-title`, card.title),
                this.labelDebug(`build-${index}-description`, card.description),
                this.labelDebug(`build-${index}-detail`, card.detail),
            );
        });
        this.rewardCards.forEach((card, index) => {
            labels.push(
                this.labelDebug(`reward-${index}-title`, card.title),
                this.labelDebug(`reward-${index}-description`, card.description),
                this.labelDebug(`reward-${index}-detail`, card.detail),
            );
        });
        const cardRects = [
            ...this.buildCards.map((card, index) => ({
                id: `build-${index}`,
                ...this.nodeRect(card.node, 0, 0),
            })),
            ...this.rewardCards.map((card, index) => ({
                id: `reward-${index}`,
                ...this.nodeRect(card.node, 0, 0),
            })),
        ];
        const activeLabelRects = this.getActiveLabelRects();
        const cardsWithinScreen = cardRects.every((rect) => (
            rect.left >= -screenWidth / 2 - 0.5
            && rect.right <= screenWidth / 2 + 0.5
            && rect.bottom >= -screenHeight / 2 - 0.5
            && rect.top <= screenHeight / 2 + 0.5
        ));
        const labelsWithinScreen = activeLabelRects.every((rect) => (
            rect.left >= -screenWidth / 2 - 0.5
            && rect.right <= screenWidth / 2 + 0.5
            && rect.bottom >= -screenHeight / 2 - 0.5
            && rect.top <= screenHeight / 2 + 0.5
        ));
        const textOverlaps: string[] = [];
        for (let left = 0; left < activeLabelRects.length; left += 1) {
            for (let right = left + 1; right < activeLabelRects.length; right += 1) {
                const first = activeLabelRects[left];
                const second = activeLabelRects[right];
                const overlapWidth = Math.min(first.right, second.right)
                    - Math.max(first.left, second.left);
                const overlapHeight = Math.min(first.top, second.top)
                    - Math.max(first.bottom, second.bottom);
                if (overlapWidth > 0.5 && overlapHeight > 0.5) {
                    textOverlaps.push(`${first.id}<->${second.id}`);
                }
            }
        }
        this.layoutInfo = {
            mode: compact ? 'compact' : 'wide',
            viewport: { width, height },
            responsiveViewport: {
                width: responsiveWidth,
                height: typeof window === 'undefined'
                    ? height
                    : Math.max(1, window.innerHeight),
            },
            panel: { width: panelWidth, height: panelHeight },
            screen: { width: screenWidth, height: screenHeight },
            cards: [
                ...cardDebug(this.buildCards, 'build'),
                ...cardDebug(this.rewardCards, 'reward'),
            ],
            cardsWithinScreen,
            labelsWithinScreen,
            textOverlaps,
            labels,
        };
        this.rebindInteractions();
    }

    getLayoutDebugInfo(): RunFlowLayoutDebugInfo | null {
        return this.layoutInfo
            ? JSON.parse(JSON.stringify(this.layoutInfo)) as RunFlowLayoutDebugInfo
            : null;
    }

    getRewardDebugState(): RewardViewDebugState | null {
        if (!this.node.activeInHierarchy || !this.rewardScreen.active) {
            return null;
        }
        return {
            count: this.rewardChoices.length,
            context: this.rewardContextLabel.string,
            commitText: this.commitButton.label.string,
            refreshText: this.refreshRewardButton.label.string,
            refreshDisabled: this.refreshRewardDisabled,
            skipText: this.skipRewardButton.label.string,
            cards: this.rewardChoices.map((choice, index) => ({
                id: choice.reward.id,
                detail: this.rewardCards[index].detail.string,
                disabled: !choice.selectable,
            })),
        };
    }

    getActionErrorDebugState(): TerminalViewDebugState | null {
        return this.actionError
            ? JSON.parse(JSON.stringify(this.actionError)) as TerminalViewDebugState
            : null;
    }

    getTerminalDebugState(): RunTerminalDebugState | null {
        if (!this.node.activeInHierarchy || !this.terminalScreen.active) {
            return null;
        }
        return {
            title: this.terminalTitle.string,
            detail: this.terminalDetail.string,
            retryVisible: this.retryButton.node.active,
        };
    }

    clearActionError(): void {
        this.actionError = null;
        this.retryButton.node.active = false;
    }

    getDebugNodes(): RunFlowDebugNode[] {
        if (!this.node.active) {
            return [];
        }
        const targets: RunFlowDebugNode[] = [];
        const append = (id: string, node: Node, disabled = false): void => {
            if (!node.activeInHierarchy) {
                return;
            }
            targets.push({
                id,
                node,
                disabled,
            });
        };
        if (this.buildScreen.active) {
            this.buildSeeds.forEach((seed, index) => {
                append(`build:${seed.id}`, this.buildCards[index].node);
            });
            append(
                'build:start',
                this.startButton.node,
                !this.snapshot?.selectedBuildSeedId,
            );
        } else if (this.rewardScreen.active) {
            this.rewardChoices.forEach((choice, index) => {
                append(
                    `reward:${choice.reward.id}`,
                    this.rewardCards[index].node,
                    !choice.selectable,
                );
            });
            append(
                'reward:commit',
                this.commitButton.node,
                !this.snapshot?.selectedRewardId,
            );
            if (this.refreshRewardButton.node.active) {
                append(
                    'reward:refresh',
                    this.refreshRewardButton.node,
                    this.refreshRewardDisabled,
                );
            }
            if (this.skipRewardButton.node.active) {
                append('reward:skip', this.skipRewardButton.node);
            }
        } else if (this.terminalScreen.active) {
            if (this.retryButton.node.active) {
                append('terminal:retry', this.retryButton.node);
            }
            append('terminal:restart', this.restartButton.node);
        }
        return targets;
    }

    private layoutCards(
        cards: ActionCard[],
        positions: Array<{ x: number; y: number }>,
        width: number,
        height: number,
        compact: boolean,
    ): void {
        const scale = compact ? Math.max(0.62, Math.min(1, height / 168)) : 1;
        for (let index = 0; index < cards.length; index += 1) {
            const card = cards[index];
            const position = positions[index];
            setNodeSize(card.node, width, height);
            card.node.setPosition(position.x, position.y, 0);
            if (!compact) {
                this.resizeLabel(card.kicker, width - 18, 30, 14);
                card.kicker.node.setPosition(0, height / 2 - 36, 0);
                this.resizeLabel(card.title, width - 18, 42, 24);
                card.title.node.setPosition(0, height / 2 - 76, 0);
                this.resizeLabel(card.description, width - 22, 80, 15);
                card.description.node.setPosition(0, -6, 0);
                this.resizeLabel(card.detail, width - 20, 64, 14);
                card.detail.node.setPosition(0, -height / 2 + 56, 0);
                continue;
            }
            const kickerHeight = Math.round(22 * scale);
            const titleHeight = Math.round(28 * scale);
            const descriptionHeight = Math.round(44 * scale);
            const detailHeight = Math.round(40 * scale);
            const pad = Math.round(8 * scale);
            const gapMini = Math.max(1, Math.round(3 * scale));
            const cursorTop = height / 2 - pad;
            this.resizeLabel(card.kicker, width - 18, kickerHeight, Math.max(9, Math.round(11 * scale)));
            card.kicker.node.setPosition(0, cursorTop - kickerHeight / 2, 0);
            this.resizeLabel(card.title, width - 18, titleHeight, Math.max(12, Math.round(18 * scale)));
            card.title.node.setPosition(0, cursorTop - kickerHeight - gapMini - titleHeight / 2, 0);
            const cursorBottom = -height / 2 + pad;
            this.resizeLabel(card.detail, width - 20, detailHeight, Math.max(9, Math.round(11 * scale)));
            card.detail.node.setPosition(0, cursorBottom + detailHeight / 2, 0);
            this.resizeLabel(card.description, width - 22, descriptionHeight, Math.max(9, Math.round(12 * scale)));
            card.description.node.setPosition(0, cursorBottom + detailHeight + gapMini + descriptionHeight / 2, 0);
        }
    }

    private resizeLabel(
        label: Label,
        width: number,
        height: number,
        fontSize: number,
    ): void {
        label.fontSize = fontSize;
        label.lineHeight = Math.round(fontSize * 1.22);
        setNodeSize(label.node, Math.max(1, width), Math.max(1, height));
    }

    private resizeButton(
        button: ActionButton,
        width: number,
        height: number,
        fontSize: number,
    ): void {
        paintButton(button.node, width, height, '#253a30', '#567064');
        this.resizeLabel(button.label, width - 20, height - 8, fontSize);
    }

    private labelDebug(id: string, label: Label): RunFlowLayoutDebugInfo['labels'][number] {
        const transform = label.node.getComponent(UITransform)!;
        return {
            id,
            width: transform.contentSize.width,
            height: transform.contentSize.height,
            fontSize: label.fontSize,
        };
    }

    private getActiveLabelRects(): Array<{
        id: string;
        left: number;
        right: number;
        top: number;
        bottom: number;
    }> {
        const rects: Array<{
            id: string;
            left: number;
            right: number;
            top: number;
            bottom: number;
        }> = [];
        if (this.buildScreen.active) {
            rects.push(
                { id: 'build-title', ...this.nodeRect(this.buildTitle.node, 0, 0) },
                { id: 'build-subtitle', ...this.nodeRect(this.buildSubtitle.node, 0, 0) },
                { id: 'build-seed', ...this.nodeRect(this.buildSeedLabel.node, 0, 0) },
            );
            this.buildCards.forEach((card, index) => {
                this.appendCardLabelRects(rects, `build-${index}`, card);
            });
        } else if (this.rewardScreen.active) {
            rects.push(
                { id: 'reward-title', ...this.nodeRect(this.rewardTitle.node, 0, 0) },
                { id: 'reward-context', ...this.nodeRect(this.rewardContextLabel.node, 0, 0) },
            );
            this.rewardCards.forEach((card, index) => {
                this.appendCardLabelRects(rects, `reward-${index}`, card);
            });
        } else if (this.terminalScreen.active) {
            rects.push(
                { id: 'terminal-title', ...this.nodeRect(this.terminalTitle.node, 0, 0) },
                { id: 'terminal-detail', ...this.nodeRect(this.terminalDetail.node, 0, 0) },
            );
        }
        return rects;
    }

    private appendCardLabelRects(
        rects: Array<{
            id: string;
            left: number;
            right: number;
            top: number;
            bottom: number;
        }>,
        prefix: string,
        card: ActionCard,
    ): void {
        const offsetX = card.node.position.x;
        const offsetY = card.node.position.y;
        rects.push(
            {
                id: `${prefix}-kicker`,
                ...this.nodeRect(card.kicker.node, offsetX, offsetY),
            },
            {
                id: `${prefix}-title`,
                ...this.nodeRect(card.title.node, offsetX, offsetY),
            },
            {
                id: `${prefix}-description`,
                ...this.nodeRect(card.description.node, offsetX, offsetY),
            },
            {
                id: `${prefix}-detail`,
                ...this.nodeRect(card.detail.node, offsetX, offsetY),
            },
        );
    }

    private nodeRect(
        node: Node,
        offsetX: number,
        offsetY: number,
    ): { left: number; right: number; top: number; bottom: number } {
        const transform = node.getComponent(UITransform)!;
        const centerX = offsetX + node.position.x;
        const centerY = offsetY + node.position.y;
        return {
            left: centerX - transform.contentSize.width / 2,
            right: centerX + transform.contentSize.width / 2,
            bottom: centerY - transform.contentSize.height / 2,
            top: centerY + transform.contentSize.height / 2,
        };
    }

    private createScreen(name: string): Node {
        const node = new Node(name);
        node.setParent(this.panel);
        setNodeSize(node, 880, 540);
        return node;
    }

    private createActionCard(
        parent: Node,
        name: string,
        width: number,
        height: number,
        action: (token: RunFlowInteractionToken) => void,
    ): ActionCard {
        const node = new Node(name);
        node.setParent(parent);
        setNodeSize(node, width, height);
        const graphics = paintButton(node, width, height, '#1b382d', '#658c73');
        const kicker = createLabel(node, 'Kicker', '', 14, '#bcd6c0', width - 24, 30);
        kicker.node.setPosition(0, height / 2 - 36, 0);
        const title = createLabel(node, 'Title', '', 24, '#f6ffe9', width - 24, 42);
        title.node.setPosition(0, height / 2 - 76, 0);
        const description = createLabel(node, 'Description', '', 15, '#d0e1d1', width - 28, 88);
        description.node.setPosition(0, 16, 0);
        const detail = createLabel(node, 'Detail', '', 14, '#a9c7ae', width - 26, 72);
        detail.node.setPosition(0, -height / 2 + 58, 0);
        return {
            node,
            graphics,
            kicker,
            title,
            description,
            detail,
            action,
            boundHandler: null,
        };
    }

    private createActionButton(
        parent: Node,
        name: string,
        text: string,
        width: number,
        height: number,
        action: (token: RunFlowInteractionToken) => void,
    ): ActionButton {
        const node = new Node(name);
        node.setParent(parent);
        const graphics = paintButton(node, width, height, '#253a30', '#567064');
        const label = createLabel(node, 'Text', text, 18, '#ffffff', width - 24, height - 8);
        return {
            node,
            graphics,
            label,
            action,
            boundHandler: null,
        };
    }

    private paintCard(
        card: ActionCard,
        accent: string,
        selected: boolean,
        disabled: boolean,
    ): void {
        const transform = card.node.getComponent(UITransform)!;
        card.graphics.clear();
        card.graphics.fillColor = colorFromHex(disabled ? '#23342c' : '#1b382d', 245);
        card.graphics.strokeColor = colorFromHex(
            selected ? accent : disabled ? '#53665c' : '#658c73',
            selected ? 255 : 210,
        );
        card.graphics.lineWidth = selected ? 5 : 2;
        card.graphics.roundRect(
            -transform.contentSize.width / 2,
            -transform.contentSize.height / 2,
            transform.contentSize.width,
            transform.contentSize.height,
            16,
        );
        card.graphics.fill();
        card.graphics.stroke();
        if (selected) {
            card.graphics.fillColor = colorFromHex(accent, 230);
            card.graphics.circle(transform.contentSize.width / 2 - 18, transform.contentSize.height / 2 - 18, 7);
            card.graphics.fill();
        }
    }

    private describeRewardState(reward: RewardChoiceViewModel['reward']): string {
        if (reward.maxStacks > 1) {
            return `可选 · 最多 ${reward.maxStacks} 层`;
        }
        return '可选 · 唯一机制';
    }

    private paintCommitButton(enabled: boolean): void {
        this.commitButton.label.color = colorFromHex(enabled ? '#ffffff' : '#8a9b91');
        paintButton(
            this.commitButton.node,
            320,
            54,
            enabled ? '#2e6b4c' : '#253a30',
            enabled ? '#b7f5a8' : '#567064',
        );
    }

    private showOnly(screen: Node): void {
        this.node.active = true;
        this.buildScreen.active = screen === this.buildScreen;
        this.rewardScreen.active = screen === this.rewardScreen;
        this.terminalScreen.active = screen === this.terminalScreen;
    }

    private formatValue(value: number): string {
        return Number.isInteger(value) ? String(value) : value.toFixed(2);
    }
}
