import {
    BlockInputEvents,
    Graphics,
    isValid,
    Label,
    Node,
    UITransform,
    Vec3,
} from 'cc';

import type {
    RunEventDefinition,
    RunMapNode,
    RunRestDefinition,
    RunShopDefinition,
} from '../core/run/RunTypes.ts';
import type {
    RunFlowSnapshot,
    RunMapNodePreview,
    RunShopOfferView,
} from '../run/RunFlowController.ts';
import type {
    RunFlowInteractionToken,
    RunFlowLayoutDebugInfo,
} from './RunFlowView';
import {
    colorFromHex,
    createLabel,
    drawPanel,
    paintButton,
    setNodeSize,
} from './ShapePainter';

interface RunMapViewCallbacks {
    onEnterNode: (nodeId: string, token: RunFlowInteractionToken) => void;
    onBuyShopItem: (offerId: string, token: RunFlowInteractionToken) => void;
    onRefreshShop: (token: RunFlowInteractionToken) => void;
    onLeaveShop: (token: RunFlowInteractionToken) => void;
    onRestOption: (
        option: 'heal' | 'train',
        token: RunFlowInteractionToken,
    ) => void;
    onEventOption: (optionId: string, token: RunFlowInteractionToken) => void;
}

interface RunMapDebugAction {
    id: string;
    node: Node;
    disabled: boolean;
    handler: () => void;
}

interface DebugRect {
    id: string;
    node: Node;
}

type ActiveScreen = 'map' | 'shop' | 'rest' | 'event' | null;

export interface RunMapViewDebugState {
    screen: ActiveScreen;
    title: string;
    resources: string;
    status: string;
    detail: string;
    nodes: Array<{ nodeId: string; text: string }>;
}

const KIND_COLORS: Readonly<Record<RunMapNode['kind'], string>> = {
    battle: '#ff9b72',
    elite: '#ffd166',
    shop: '#70d9ef',
    rest: '#69d18f',
    event: '#c7a0ff',
    boss: '#ff6874',
};

export class RunMapView {
    readonly node: Node;

    private readonly callbacks: RunMapViewCallbacks;
    private readonly veil: Graphics;
    private readonly panel: Node;
    private readonly title: Label;
    private readonly resources: Label;
    private readonly status: Label;
    private readonly content: Node;
    private readonly contentGraphics: Graphics;
    private readonly detail: Label;
    private readonly actions: RunMapDebugAction[] = [];
    private readonly debugLabels: DebugRect[] = [];
    private readonly debugMapNodes: Array<{ nodeId: string; text: string }> = [];
    private mapNodePreviews = new Map<string, RunMapNodePreview>();
    private lastWidth = 960;
    private lastHeight = 640;
    private lastResponsiveWidth = 960;
    private layoutInfo: RunFlowLayoutDebugInfo | null = null;
    private activeScreen: ActiveScreen = null;
    private snapshot: RunFlowSnapshot | null = null;
    private mapNodes: RunMapNode[] = [];
    private shopDefinition: RunShopDefinition | null = null;
    private shopOffers: RunShopOfferView[] = [];
    private shopRefreshCost = 0;
    private restDefinition: RunRestDefinition | null = null;
    private eventDefinition: RunEventDefinition | null = null;
    private restReasons: { heal: string | null; train: string | null } = {
        heal: null,
        train: null,
    };
    private eventReasons: Record<string, string> = {};
    private runGeneration = 1;
    private interactionGeneration = 1;
    private actionRenderingEpoch = 0;
    private layerKey: string | null = null;

    constructor(parent: Node, callbacks: RunMapViewCallbacks) {
        this.callbacks = callbacks;
        this.node = new Node('RunMapView');
        this.node.setParent(parent);
        this.node.addComponent(BlockInputEvents);
        this.veil = this.node.addComponent(Graphics);
        this.panel = new Node('RunMapPanel');
        this.panel.setParent(this.node);
        drawPanel(this.panel, 900, 600, '#173328', '#d7f4c4', 20);

        this.title = createLabel(
            this.panel,
            'Title',
            '远征地图',
            34,
            '#f2ffe8',
            820,
            50,
        );
        this.resources = createLabel(
            this.panel,
            'Resources',
            '',
            17,
            '#d8efd4',
            820,
            32,
        );
        this.status = createLabel(
            this.panel,
            'Status',
            '',
            15,
            '#bcd6c0',
            820,
            32,
        );
        this.content = new Node('Content');
        this.content.setParent(this.panel);
        this.contentGraphics = this.content.addComponent(Graphics);
        this.detail = createLabel(
            this.panel,
            'Detail',
            '',
            15,
            '#ffe29b',
            820,
            54,
        );
        this.node.active = false;
    }

    setRunGeneration(generation: number): void {
        if (
            Number.isSafeInteger(generation)
            && generation > 0
            && generation !== this.runGeneration
        ) {
            this.runGeneration = generation;
            this.layerKey = null;
        }
    }

    getRunGeneration(): number {
        return this.runGeneration;
    }

    getInteractionGeneration(): number {
        return this.interactionGeneration;
    }

    getActionRenderingEpoch(): number {
        return this.actionRenderingEpoch;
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

    showMap(
        snapshot: RunFlowSnapshot,
        previews: readonly RunMapNodePreview[] = [],
    ): void {
        this.snapshot = snapshot;
        this.mapNodes = snapshot.run.map?.nodes ?? [];
        this.mapNodePreviews = new Map(
            previews.map((preview) => [preview.nodeId, preview]),
        );
        this.activeScreen = 'map';
        this.enterLayer(`map:${snapshot.run.map?.currentNodeId ?? 'start'}:${snapshot.run.map?.availableNodeIds.join(',') ?? ''}`);
        this.renderActive();
    }

    showShop(
        snapshot: RunFlowSnapshot,
        definition: RunShopDefinition,
        offers: readonly RunShopOfferView[],
        refreshCost: number,
    ): void {
        this.snapshot = snapshot;
        this.shopDefinition = definition;
        this.shopOffers = [...offers];
        this.shopRefreshCost = refreshCost;
        this.activeScreen = 'shop';
        this.enterLayer(`shop:${snapshot.run.map?.currentNodeId}:${snapshot.run.shop?.refreshCount ?? 0}`);
        this.renderActive();
    }

    showRest(
        snapshot: RunFlowSnapshot,
        definition: RunRestDefinition,
        reasons: { heal: string | null; train: string | null },
    ): void {
        this.snapshot = snapshot;
        this.restDefinition = definition;
        this.restReasons = reasons;
        this.activeScreen = 'rest';
        this.enterLayer(`rest:${snapshot.run.map?.currentNodeId}`);
        this.renderActive();
    }

    showEvent(
        snapshot: RunFlowSnapshot,
        definition: RunEventDefinition,
        reasons: Record<string, string>,
    ): void {
        this.snapshot = snapshot;
        this.eventDefinition = definition;
        this.eventReasons = reasons;
        this.activeScreen = 'event';
        this.enterLayer(`event:${snapshot.run.map?.currentNodeId}`);
        this.renderActive();
    }

    hide(): void {
        this.enterLayer('battle');
        this.activeScreen = null;
        this.node.active = false;
    }

    showActionFailure(message: string): void {
        this.detail.string = `操作被拒绝：${message}`;
        this.detail.color = colorFromHex('#ff9f91');
    }

    layout(width: number, height: number, responsiveWidth = width): void {
        this.lastWidth = width;
        this.lastHeight = height;
        this.lastResponsiveWidth = responsiveWidth;
        const compact = responsiveWidth < 800;
        const panelWidth = Math.max(1, Math.min(980, width - 20));
        const panelHeight = Math.max(1, Math.min(820, height - 20));
        const contentHeight = Math.max(260, panelHeight - 232);
        setNodeSize(this.node, width, height);
        this.veil.clear();
        this.veil.fillColor = colorFromHex('#07110d', 242);
        this.veil.rect(-width / 2, -height / 2, width, height);
        this.veil.fill();
        drawPanel(this.panel, panelWidth, panelHeight, '#173328', '#d7f4c4', 20);
        this.panel.setPosition(0, 0, 0);
        this.title.node.setPosition(0, panelHeight / 2 - 38, 0);
        this.resources.node.setPosition(0, panelHeight / 2 - 83, 0);
        this.status.node.setPosition(0, panelHeight / 2 - 136, 0);
        this.content.setPosition(0, -38, 0);
        setNodeSize(this.content, panelWidth - 26, contentHeight);
        this.detail.node.setPosition(0, -panelHeight / 2 + 42, 0);
        this.title.fontSize = compact ? 28 : 34;
        this.title.lineHeight = Math.round(this.title.fontSize * 1.25);
        setNodeSize(this.title.node, panelWidth - 40, compact ? 44 : 50);
        this.resources.fontSize = compact ? 14 : 17;
        this.resources.lineHeight = Math.round(this.resources.fontSize * 1.25);
        setNodeSize(this.resources.node, panelWidth - 40, compact ? 42 : 32);
        this.status.fontSize = compact ? 13 : 15;
        this.status.lineHeight = Math.round(this.status.fontSize * 1.25);
        setNodeSize(this.status.node, panelWidth - 40, compact ? 58 : 48);
        this.detail.fontSize = compact ? 13 : 15;
        this.detail.lineHeight = Math.round(this.detail.fontSize * 1.25);
        setNodeSize(this.detail.node, panelWidth - 40, compact ? 78 : 64);
        if (this.activeScreen) {
            this.renderActive();
        }
    }

    getDebugNodes(): Array<{ id: string; node: Node; disabled: boolean }> {
        if (!this.node.activeInHierarchy) {
            return [];
        }
        return this.actions
            .filter((action) => action.node.activeInHierarchy)
            .map((action) => ({
                id: action.id,
                node: action.node,
                disabled: action.disabled,
            }));
    }

    captureDebugAction(id: string): (() => void) | null {
        return this.actions.find((action) => action.id === id)?.handler ?? null;
    }

    getLayoutDebugInfo(): RunFlowLayoutDebugInfo | null {
        return this.layoutInfo
            ? JSON.parse(JSON.stringify(this.layoutInfo)) as RunFlowLayoutDebugInfo
            : null;
    }

    getDebugState(): RunMapViewDebugState | null {
        if (!this.node.active || !this.activeScreen) {
            return null;
        }
        return {
            screen: this.activeScreen,
            title: this.title.string,
            resources: this.resources.string,
            status: this.status.string,
            detail: this.detail.string,
            nodes: this.debugMapNodes.map((entry) => ({ ...entry })),
        };
    }

    private enterLayer(key: string): void {
        const stableKey = `${this.runGeneration}:${key}`;
        if (stableKey === this.layerKey) {
            return;
        }
        this.layerKey = stableKey;
        this.interactionGeneration += 1;
    }

    private renderActive(): void {
        if (!this.snapshot || !this.activeScreen) {
            return;
        }
        this.actionRenderingEpoch += 1;
        this.node.active = true;
        this.clearContent();
        this.detail.color = colorFromHex('#ffe29b');
        const state = this.snapshot.run;
        const totalHp = state.allyHealth.reduce((sum, entry) => sum + entry.hp, 0);
        const maxHp = state.allyHealth.reduce((sum, entry) => sum + entry.maxHp, 0);
        const routeStep = state.phase === 'map-choice' && state.map
            ? state.map.completedNodeIds.length + 1
            : state.encounterIndex + 1;
        this.resources.string = [
            `生命 ${totalHp}/${maxHp}`,
            `金币 ${state.resources.gold}/${state.resources.maxGold}`,
            `路线 ${Math.min(routeStep, state.maxEncounters)}/${state.maxEncounters}`,
        ].join(' · ');
        const healthText = state.allyHealth
            .map((entry) => `${entry.actorId} ${entry.hp}/${entry.maxHp}`)
            .join(' · ');
        this.status.string = [
            state.routeTags.length > 0
                ? `当前构筑：${state.routeTags.join(' + ')}`
                : '尚未选择构筑',
            healthText,
        ].join('\n');
        this.title.string = this.activeScreen === 'map'
            ? '选择下一节点'
            : this.activeScreen === 'shop'
                ? this.shopDefinition?.title ?? '商店'
                : this.activeScreen === 'rest'
                    ? this.restDefinition?.title ?? '休整'
                    : this.eventDefinition?.title ?? '事件';
        if (this.activeScreen === 'map') {
            this.renderMap();
        } else if (this.activeScreen === 'shop') {
            this.renderShop();
        } else if (this.activeScreen === 'rest') {
            this.renderRest();
        } else {
            this.renderEvent();
        }
        this.updateLayoutInfo();
    }

    private renderMap(): void {
        const compact = this.lastResponsiveWidth < 800;
        const map = this.snapshot!.run.map!;
        const byId = new Map(map.nodes.map((entry) => [entry.id, entry]));
        const available = new Set(map.availableNodeIds);
        const visited = new Set(map.visitedNodeIds);
        const completed = new Set(map.completedNodeIds);
        const positions = new Map<string, { x: number; y: number }>();
        const contentTransform = this.content.getComponent(UITransform)!;
        const contentWidth = contentTransform.contentSize.width;
        const contentHeight = contentTransform.contentSize.height;
        const maxLayerSize = Math.max(
            1,
            ...map.nodes.map((entry) => (
                map.nodes.filter((node) => node.layer === entry.layer).length
            )),
        );
        const wideLayerStep = Math.min(
            112,
            (contentWidth - 20) / map.layerCount,
        );
        const nodeWidth = compact
            ? Math.min(
                142,
                (contentWidth - 24 - 8 * (maxLayerSize - 1)) / maxLayerSize,
            )
            : Math.max(1, wideLayerStep - 8);
        const nodeHeight = compact ? 38 : 48;
        const nodeFontSize = compact || nodeWidth < 96 ? 12 : 13;
        for (let layer = 0; layer < map.layerCount; layer += 1) {
            const layerNodes = map.nodes.filter((entry) => entry.layer === layer);
            for (let index = 0; index < layerNodes.length; index += 1) {
                const offset = index - (layerNodes.length - 1) / 2;
                const x = compact
                    ? offset * (nodeWidth + 8)
                    : (layer - (map.layerCount - 1) / 2)
                        * wideLayerStep;
                const y = compact
                    ? ((map.layerCount - 1) / 2 - layer)
                        * Math.min(66, (contentHeight - 20) / map.layerCount)
                    : offset * 86;
                positions.set(layerNodes[index].id, { x, y });
            }
        }
        this.contentGraphics.clear();
        this.contentGraphics.lineWidth = 2;
        this.contentGraphics.strokeColor = colorFromHex('#52735f', 180);
        for (const node of map.nodes) {
            const from = positions.get(node.id);
            if (!from) {
                continue;
            }
            for (const nextId of node.nextNodeIds) {
                const to = positions.get(nextId);
                if (!to) {
                    continue;
                }
                this.contentGraphics.moveTo(from.x, from.y);
                this.contentGraphics.lineTo(to.x, to.y);
            }
        }
        this.contentGraphics.stroke();
        for (const mapNode of map.nodes) {
            const position = positions.get(mapNode.id)!;
            const preview = this.mapNodePreviews.get(mapNode.id);
            const displayTitle = preview?.title ?? mapNode.title;
            const node = new Node(`MapNode-${mapNode.id}`);
            node.setParent(this.content);
            setNodeSize(node, nodeWidth, nodeHeight);
            node.setPosition(position.x, position.y, 0);
            const selectable = available.has(mapNode.id);
            const finished = completed.has(mapNode.id);
            const active = map.currentNodeId === mapNode.id && !finished;
            const reason = selectable
                ? '可进入'
                : finished
                    ? '已访问'
                    : mapNode.kind === 'boss'
                        ? '需完成前置节点'
                        : map.currentNodeId && !completed.has(map.currentNodeId)
                            ? '当前节点未完成'
                            : visited.has(mapNode.id)
                                ? '已访问'
                                : '未到达';
            const color = KIND_COLORS[mapNode.kind];
            paintButton(
                node,
                nodeWidth,
                nodeHeight,
                active ? '#2e6b4c' : finished ? '#14251d' : '#1b382d',
                selectable ? color : finished ? '#355144' : '#476254',
            );
            const label = createLabel(
                node,
                'Text',
                mapNode.kind === 'boss'
                    ? `${displayTitle}\n${reason}`
                    : `${displayTitle} L${mapNode.layer + 1}\n${reason}`,
                nodeFontSize,
                selectable || active ? '#ffffff' : '#91a79a',
                nodeWidth - 10,
                nodeHeight - 6,
            );
            label.lineHeight = compact ? 14 : 15;
            this.debugMapNodes.push({
                nodeId: mapNode.id,
                text: label.string,
            });
            this.debugLabels.push({ id: `map-${mapNode.id}`, node: label.node });
            if (selectable) {
                this.bindAction(
                    node,
                    `map:${mapNode.id}`,
                    false,
                    this.callbacks.onEnterNode,
                    mapNode.id,
                );
            }
            void visited;
        }
        const preview = map.availableNodeIds
            .map((nodeId) => byId.get(nodeId))
            .filter((entry): entry is RunMapNode => Boolean(entry))
            .map((entry) => {
                const contentPreview = this.mapNodePreviews.get(entry.id);
                return contentPreview
                    ? `${contentPreview.title}：${contentPreview.description}`
                    : `${entry.title}：${entry.description}`;
            })
            .join('\n');
        this.detail.string = map.availableNodeIds.some((nodeId) => (
            byId.get(nodeId)?.kind === 'boss'
        ))
            ? `Boss 即将到来。\n${preview}`
            : preview
                ? `可进入：${preview}\n不可进入原因已标在对应节点上。`
                : '当前没有可用节点。';
    }

    private renderShop(): void {
        const state = this.snapshot!.run;
        const definition = this.shopDefinition!;
        const compact = this.lastResponsiveWidth < 800;
        const contentTransform = this.content.getComponent(UITransform)!;
        const width = contentTransform.contentSize.width;
        const positions = compact
            ? [0, 1, 2, 3].map((index) => ({
                x: 0,
                y: 165 - index * 92,
            }))
            : [
                { x: -205, y: 88 },
                { x: 205, y: 88 },
                { x: -205, y: -78 },
                { x: 205, y: -78 },
            ];
        const cardWidth = compact ? Math.min(420, width - 40) : 360;
        const cardHeight = compact ? 82 : 136;
        this.shopOffers.forEach((view, index) => {
            const purchased = state.shop?.purchasedOfferIds.indexOf(view.offer.offerId) >= 0;
            const disabled = purchased || state.resources.gold < view.offer.price;
            const card = this.createActionCard(
                `shop:${view.offer.offerId}`,
                positions[index].x,
                positions[index].y,
                cardWidth,
                cardHeight,
                `${view.reward.title} · ${view.offer.price} 金币`,
                `${view.reward.description}\n${purchased ? '已购买' : disabled ? '金币不足' : '可购买'}`,
                disabled,
                this.callbacks.onBuyShopItem,
                view.offer.offerId,
            );
            void card;
        });
        const refreshDisabled = state.shop!.refreshCount >= definition.maxRefreshes
            || state.resources.gold < this.shopRefreshCost;
        const refresh = this.createButton(
            'shop:refresh',
            -110,
            -contentTransform.contentSize.height / 2 + 30,
            210,
            46,
            `刷新商店 (${this.shopRefreshCost} 金币)`,
            refreshDisabled,
            this.callbacks.onRefreshShop,
        );
        void refresh;
        this.createButton(
            'shop:leave',
            110,
            -contentTransform.contentSize.height / 2 + 30,
            210,
            46,
            '离开商店',
            false,
            this.callbacks.onLeaveShop,
        );
        const refreshReason = state.shop!.refreshCount >= definition.maxRefreshes
            ? '本店已刷新'
            : state.resources.gold < this.shopRefreshCost
                ? `金币不足，刷新需要 ${this.shopRefreshCost}`
                : `可刷新，费用 ${this.shopRefreshCost}`;
        this.detail.string = `当前金币 ${state.resources.gold} · 可购买项立即失效 · `
            + `本店已刷新 ${state.shop!.refreshCount}/${definition.maxRefreshes} 次 · ${refreshReason}`;
    }

    private renderRest(): void {
        const state = this.snapshot!.run;
        const definition = this.restDefinition!;
        const compact = this.lastResponsiveWidth < 800;
        const y = compact ? 80 : 70;
        const healReason = this.restReasons.heal;
        this.createActionCard(
            'rest:heal',
            compact ? 0 : -190,
            compact ? 110 : y,
            compact ? 400 : 350,
            compact ? 118 : 190,
            '恢复',
            `每个队员恢复 ${Math.round(definition.healMaxHpRatio * 100)}% 最大生命。\n费用 0${healReason ? `\n${healReason}` : ''}`,
            Boolean(healReason),
            this.callbacks.onRestOption,
            'heal',
        );
        const trainReason = this.restReasons.train;
        const trainDisabled = Boolean(trainReason);
        this.createActionCard(
            'rest:train',
            compact ? 0 : 190,
            compact ? -42 : y,
            compact ? 400 : 350,
            compact ? 118 : 190,
            '训练',
            `花费 ${definition.upgradePrice} 金币，从当前合法奖励池获得一个确定性强化。\n${trainReason ?? '可选择'}`,
            trainDisabled,
            this.callbacks.onRestOption,
            'train',
        );
        this.detail.string = '休整只能选择恢复或训练其中一个。';
    }

    private renderEvent(): void {
        const state = this.snapshot!.run;
        const definition = this.eventDefinition!;
        const compact = this.lastResponsiveWidth < 800;
        definition.options.forEach((option, index) => {
            const unavailableReason = this.eventReasons[option.id];
            const disabled = Boolean(unavailableReason);
            const economy = [
                option.goldDelta === 0
                    ? '金币不变'
                    : `金币 ${option.goldDelta > 0 ? '+' : ''}${option.goldDelta}`,
                option.healthRatioDelta === 0
                    ? '生命不变'
                    : `生命 ${option.healthRatioDelta > 0 ? '+' : ''}${Math.round(option.healthRatioDelta * 100)}%`,
            ].join(' · ');
            this.createActionCard(
                `event:${option.id}`,
                compact ? 0 : index === 0 ? -190 : 190,
                compact ? 96 - index * 150 : 70,
                compact ? 400 : 350,
                compact ? 128 : 200,
                option.title,
                `${option.description}\n${economy}${disabled ? `\n${unavailableReason}` : ''}`,
                disabled,
                this.callbacks.onEventOption,
                option.id,
            );
        });
        this.detail.string = definition.description;
    }

    private createActionCard(
        id: string,
        x: number,
        y: number,
        width: number,
        height: number,
        title: string,
        description: string,
        disabled: boolean,
        callback: (value: string, token: RunFlowInteractionToken) => void,
        value: string,
    ): Node {
        const node = new Node(`Action-${id}`);
        node.setParent(this.content);
        setNodeSize(node, width, height);
        node.setPosition(x, y, 0);
        paintButton(
            node,
            width,
            height,
            disabled ? '#1b2c24' : '#1b382d',
            disabled ? '#476254' : '#b7f5a8',
        );
        const titleLabel = createLabel(
            node,
            'Title',
            title,
            this.lastResponsiveWidth < 800 ? 17 : 20,
            '#ffffff',
            width - 20,
            34,
        );
        titleLabel.node.setPosition(0, height / 2 - 25, 0);
        const descriptionLabel = createLabel(
            node,
            'Description',
            description,
            this.lastResponsiveWidth < 800 ? 12 : 14,
            disabled ? '#8fa698' : '#cfe5d2',
            width - 24,
            height - 50,
        );
        descriptionLabel.node.setPosition(0, -19, 0);
        this.debugLabels.push(
            { id: `${id}-title`, node: titleLabel.node },
            { id: `${id}-description`, node: descriptionLabel.node },
        );
        this.bindAction(node, id, disabled, callback, value);
        return node;
    }

    private createButton(
        id: string,
        x: number,
        y: number,
        width: number,
        height: number,
        text: string,
        disabled: boolean,
        callback: (token: RunFlowInteractionToken) => void,
    ): Node {
        const node = new Node(`Button-${id}`);
        node.setParent(this.content);
        setNodeSize(node, width, height);
        node.setPosition(x, y, 0);
        paintButton(
            node,
            width,
            height,
            disabled ? '#24362d' : '#2e6b4c',
            disabled ? '#476254' : '#b7f5a8',
        );
        const label = createLabel(
            node,
            'Text',
            text,
            this.lastResponsiveWidth < 800 ? 13 : 15,
            disabled ? '#8fa698' : '#ffffff',
            width - 16,
            height - 6,
        );
        this.debugLabels.push({ id, node: label.node });
        this.bindAction(node, id, disabled, callback);
        return node;
    }

    private bindAction(
        node: Node,
        id: string,
        disabled: boolean,
        callback: (value: string, token: RunFlowInteractionToken) => void,
        value: string,
    ): void;

    private bindAction(
        node: Node,
        id: string,
        disabled: boolean,
        callback: (token: RunFlowInteractionToken) => void,
    ): void;

    private bindAction(
        node: Node,
        id: string,
        disabled: boolean,
        callback:
            | ((value: string, token: RunFlowInteractionToken) => void)
            | ((token: RunFlowInteractionToken) => void),
        value?: string,
    ): void {
        const token = this.getCurrentInteractionToken();
        const renderingEpoch = this.actionRenderingEpoch;
        const handler = (): void => {
            if (
                disabled
                || !isValid(node)
                || renderingEpoch !== this.actionRenderingEpoch
                || !this.node.activeInHierarchy
                || !this.isCurrentInteraction(token)
            ) {
                return;
            }
            if (value !== undefined) {
                (callback as (value: string, token: RunFlowInteractionToken) => void)(
                    value,
                    token,
                );
            } else {
                (callback as (token: RunFlowInteractionToken) => void)(token);
            }
        };
        node.on(Node.EventType.TOUCH_END, handler, this);
        this.actions.push({ id, node, disabled, handler });
    }

    private clearContent(): void {
        this.contentGraphics.clear();
        for (const child of [...this.content.children]) {
            child.removeFromParent();
            child.destroy();
        }
        this.actions.length = 0;
        this.debugLabels.length = 0;
        this.debugMapNodes.length = 0;
    }

    private updateLayoutInfo(): void {
        const compact = this.lastResponsiveWidth < 800;
        const contentTransform = this.content.getComponent(UITransform)!;
        const labelEntries = [
            { id: 'title', node: this.title.node },
            { id: 'resources', node: this.resources.node },
            { id: 'status', node: this.status.node },
            { id: 'detail', node: this.detail.node },
            ...this.debugLabels,
        ].filter((entry) => entry.node.activeInHierarchy);
        const labels = labelEntries.map(({ id, node }) => {
            const transform = node.getComponent(UITransform)!;
            return {
                id,
                width: transform.contentSize.width,
                height: transform.contentSize.height,
                fontSize: node.getComponent(Label)?.fontSize ?? 0,
            };
        });
        const contentRect = this.worldRect(this.content);
        const panelRect = this.worldRect(this.panel);
        const cardRects = this.actions.map((action) => ({
            id: action.id,
            ...this.worldRect(action.node),
        }));
        const labelRects = labelEntries.map(({ id, node }) => ({
            id,
            ...this.worldRect(node),
        }));
        const textOverlaps: string[] = [];
        for (let left = 0; left < labelRects.length; left += 1) {
            for (let right = left + 1; right < labelRects.length; right += 1) {
                const first = labelRects[left];
                const second = labelRects[right];
                if (
                    Math.min(first.right, second.right) - Math.max(first.left, second.left) > 0.5
                    && Math.min(first.top, second.top) - Math.max(first.bottom, second.bottom) > 0.5
                ) {
                    textOverlaps.push(`${first.id}<->${second.id}`);
                }
            }
        }
        const within = (
            rect: { left: number; right: number; bottom: number; top: number },
        ): boolean => (
            rect.left >= contentRect.left - 0.5
            && rect.right <= contentRect.right + 0.5
            && rect.bottom >= contentRect.bottom - 0.5
            && rect.top <= contentRect.top + 0.5
        );
        this.layoutInfo = {
            mode: compact ? 'compact' : 'wide',
            viewport: { width: this.lastWidth, height: this.lastHeight },
            responsiveViewport: {
                width: this.lastResponsiveWidth,
                height: this.lastHeight,
            },
            panel: {
                width: this.panel.getComponent(UITransform)!.contentSize.width,
                height: this.panel.getComponent(UITransform)!.contentSize.height,
            },
            screen: {
                width: contentTransform.contentSize.width,
                height: contentTransform.contentSize.height,
            },
            cards: this.actions.map((action) => {
                const transform = action.node.getComponent(UITransform)!;
                return {
                    id: action.id,
                    x: action.node.position.x,
                    y: action.node.position.y,
                    width: transform.contentSize.width,
                    height: transform.contentSize.height,
                };
            }),
            cardsWithinScreen: cardRects.every(within),
            labelsWithinScreen: labelRects.every((rect) => (
                rect.left >= panelRect.left - 0.5
                && rect.right <= panelRect.right + 0.5
                && rect.bottom >= panelRect.bottom - 0.5
                && rect.top <= panelRect.top + 0.5
            )),
            textOverlaps,
            labels,
        };
    }

    private worldRect(node: Node): {
        left: number;
        right: number;
        bottom: number;
        top: number;
    } {
        const transform = node.getComponent(UITransform)!;
        const halfWidth = transform.contentSize.width / 2;
        const halfHeight = transform.contentSize.height / 2;
        const leftBottom = transform.convertToWorldSpaceAR(
            new Vec3(-halfWidth, -halfHeight, 0),
        );
        const rightTop = transform.convertToWorldSpaceAR(
            new Vec3(halfWidth, halfHeight, 0),
        );
        return {
            left: Math.min(leftBottom.x, rightTop.x),
            right: Math.max(leftBottom.x, rightTop.x),
            bottom: Math.min(leftBottom.y, rightTop.y),
            top: Math.max(leftBottom.y, rightTop.y),
        };
    }
}
