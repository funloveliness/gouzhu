import {
    _decorator,
    Camera,
    Component,
    director,
    EventTouch,
    Label,
    Node,
    ResolutionPolicy,
    screen,
    Tween,
    tween,
    UIOpacity,
    UITransform,
    Vec3,
    view,
} from 'cc';
import { DEBUG } from 'cc/env';

import {
    ACTIVE_ALLIES,
    ARENA_BOUNDS,
    ENEMIES,
} from './config/BattleConfig';
import { BattleSimulation } from './core/BattleSimulation';
import type {
    BattleEvent,
    RuntimeActor,
} from './core/BattleTypes';
import type {
    RouteTag,
    RunBattleSetup,
} from './core/run/RunTypes';
import {
    applyRunBattleAllyState,
    normalizeRunBattleAllyHp,
    RunFlowController,
    type RunFlowError,
    type RunFlowSnapshot,
    type RunVictorySummary,
} from './run/RunFlowController';
import { ActorView } from './view/ActorView';
import { BattleHud } from './view/BattleHud';
import {
    RunFlowView,
    type RunFlowInteractionToken,
    type RunFlowLayoutDebugInfo,
    type RewardViewDebugState,
    type RunTerminalDebugState,
    type TerminalViewDebugState,
} from './view/RunFlowView';
import {
    RunMapView,
    type RunMapViewDebugState,
} from './view/RunMapView';
import {
    colorFromHex,
    createLabel,
    ensureGraphics,
    inheritLayerRecursively,
    setNodeSize,
} from './view/ShapePainter';

const { ccclass } = _decorator;

const ROUTE_NAMES: Readonly<Record<RouteTag, string>> = {
    ember: '余烬',
    symbiosis: '共生',
    crystal: '晶脉',
};

interface RunDebugTarget {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    disabled?: boolean;
}

interface RunDebugSnapshot {
    version: 1;
    screen: RunFlowSnapshot['screen'];
    runSeed: number;
    runCode: string;
    phase: RunFlowSnapshot['run']['phase'];
    encounterIndex: number;
    maxEncounters: number;
    selectedBuildSeedId: string | null;
    selectedRewardId: string | null;
    routeTags: RouteTag[];
    acquiredRewardIds: string[];
    rewardOfferIds: string[];
    battleActive: boolean;
    currentBattleSeed: number | null;
    battleOutcome: string | null;
    battleHistoryCount: number;
    ruleTriggers: number;
    lastError: string | null;
    runGeneration: number;
    uiGeneration: number;
    mapUiGeneration: number;
    actionRenderingEpoch: number;
    mapActionRenderingEpoch: number;
    actionError: TerminalViewDebugState | null;
    victorySummary: RunVictorySummary | null;
    runHeader: string;
    rewardView: RewardViewDebugState | null;
    mapView: RunMapViewDebugState | null;
    terminalView: RunTerminalDebugState | null;
    canvas: { width: number; height: number };
    windowSize: { width: number; height: number };
    layout: RunFlowLayoutDebugInfo | null;
    mapLayout: RunFlowLayoutDebugInfo | null;
    targets: RunDebugTarget[];
}

@ccclass('BattleGame')
export class BattleGame extends Component {
    private controller!: RunFlowController;
    private simulation: BattleSimulation | null = null;
    private battlefield!: Node;
    private actorsRoot!: Node;
    private effectsRoot!: Node;
    private hud!: BattleHud;
    private runView!: RunFlowView;
    private runMapView!: RunMapView;
    private pauseBanner!: Label;
    private readonly actorViews = new Map<string, ActorView>();
    private pendingSkillActorId: string | null = null;
    private visualTime = 0;
    private battleIntroRemaining = 0;
    private updateSpeed = 1;
    private currentRunHeader = '';
    private debugConstructionFailuresRemaining = 0;
    private readonly onBrowserResize = (): void => {
        this.onWindowResize();
    };

    start(): void {
        view.resizeWithBrowserSize(true);
        screen.on('window-resize', this.onWindowResize, this);
        if (typeof window !== 'undefined') {
            window.addEventListener('resize', this.onBrowserResize);
        }
        this.applyViewportResolution();
        const runtime = this.readRuntimeConfig();
        this.updateSpeed = runtime.speed;
        this.controller = new RunFlowController({
            runSeed: runtime.runSeed,
            runMode: 'long-run',
            baseAllies: ACTIVE_ALLIES,
            baseEnemies: ENEMIES,
            forceFirstBattleDefeat: runtime.forceFirstBattleDefeat,
            forcedBattleDefeatEncounterIndexes:
                runtime.forcedBattleDefeatEncounterIndexes,
            battleFactory: (setup) => {
                if (this.debugConstructionFailuresRemaining > 0) {
                    this.debugConstructionFailuresRemaining -= 1;
                    throw new Error('debug injected battle construction failure');
                }
                return applyRunBattleAllyState(new BattleSimulation(
                    [...setup.actorDefinitions, ...setup.enemyDefinitions],
                    setup.battleSeed,
                    ARENA_BOUNDS,
                    setup.rules,
                ), setup);
            },
        });
        this.buildScene();
        this.layout();
        this.showCurrentScreen();
        this.installDebugBridge();
        console.log(`构筑远征已就绪 · Seed ${this.controller.getSnapshot().run.runCode}`);
    }

    update(dt: number): void {
        if (!this.controller || this.controller.getSnapshot().screen !== 'battle') {
            return;
        }
        this.visualTime += dt;
        if (this.battleIntroRemaining > 0) {
            this.battleIntroRemaining = Math.max(0, this.battleIntroRemaining - dt);
            if (this.battleIntroRemaining === 0) {
                this.hud.node.active = true;
            }
            this.refreshActorViews();
            this.refreshHud();
            return;
        }

        const events: BattleEvent[] = [];
        let remaining = dt * this.updateSpeed;
        while (remaining > 0 && this.controller.getSnapshot().screen === 'battle') {
            const step = Math.min(remaining, 0.25);
            events.push(...this.controller.update(step));
            remaining -= step;
        }
        this.handleEvents(events);
        this.refreshActorViews();
        this.refreshHud();
        if (this.controller.getSnapshot().screen !== 'battle') {
            this.showCurrentScreen();
        }
    }

    onDestroy(): void {
        screen.off('window-resize', this.onWindowResize, this);
        if (typeof window !== 'undefined') {
            window.removeEventListener('resize', this.onBrowserResize);
        }
        this.controller?.dispose();
        this.removeDebugBridge();
        this.actorViews.clear();
        this.pendingSkillActorId = null;
    }

    private onWindowResize(): void {
        if (!this.controller || !this.runView) {
            return;
        }
        this.applyViewportResolution();
        this.layout();
        this.showCurrentScreen(true);
        this.refreshActorViews();
        this.refreshHud();
    }

    private readRuntimeConfig(): {
        runSeed: number;
        speed: number;
        forceFirstBattleDefeat: boolean;
        forcedBattleDefeatEncounterIndexes: number[];
    } {
        let runSeed = 0x90000000;
        let speed = 1;
        let forceFirstBattleDefeat = false;
        let forcedBattleDefeatEncounterIndexes: number[] = [];
        if (DEBUG && typeof window !== 'undefined') {
            const params = new URLSearchParams(window.location.search);
            const seedText = params.get('t10Seed');
            if (seedText) {
                const parsed = seedText.startsWith('0x')
                    ? Number.parseInt(seedText.slice(2), 16)
                    : Number.parseInt(seedText, 10);
                if (Number.isSafeInteger(parsed)) {
                    runSeed = parsed >>> 0;
                }
            }
            const speedValue = Number(params.get('t10Speed'));
            if (Number.isFinite(speedValue)) {
                speed = Math.max(1, Math.min(8, speedValue));
            }
            forceFirstBattleDefeat = params.get('t10Fail') === '1';
            const failAt = params.get('t10FailAt');
            if (failAt) {
                const parsed = failAt
                    .split(',')
                    .map((value) => Number(value))
                    .filter((value) => Number.isSafeInteger(value) && value >= 0);
                forcedBattleDefeatEncounterIndexes = parsed.filter(
                    (value, index) => parsed.indexOf(value) === index,
                );
            }
        }
        return {
            runSeed,
            speed,
            forceFirstBattleDefeat,
            forcedBattleDefeatEncounterIndexes,
        };
    }

    private buildScene(): void {
        const size = this.node.getComponent(UITransform)?.contentSize
            ?? view.getVisibleSize();

        this.battlefield = new Node('Battlefield');
        this.battlefield.setParent(this.node);
        setNodeSize(this.battlefield, 860, 390);
        this.battlefield.setPosition(0, 38, 0);
        this.battlefield.on(Node.EventType.TOUCH_END, this.onBattlefieldTouch, this);

        const terrain = new Node('Terrain');
        terrain.setParent(this.battlefield);
        setNodeSize(terrain, 860, 390);
        this.paintTerrain(terrain);

        const edge = new Node('ObstacleEdge');
        edge.setParent(this.battlefield);
        this.paintObstacles(edge);

        this.actorsRoot = new Node('Actors');
        this.actorsRoot.setParent(this.battlefield);
        setNodeSize(this.actorsRoot, 860, 390);

        this.effectsRoot = new Node('Effects');
        this.effectsRoot.setParent(this.battlefield);
        setNodeSize(this.effectsRoot, 860, 390);

        this.pauseBanner = createLabel(
            this.battlefield,
            'PauseBanner',
            '已暂停',
            22,
            '#fff1a8',
            220,
            38,
        );
        this.pauseBanner.node.setPosition(0, 0, 0);
        this.pauseBanner.node.active = false;

        this.hud = new BattleHud(this.node, {
            onPause: () => this.togglePause(),
            onSkill: (slot) => this.activateSkill(slot),
            onReserve: () => this.replaceWithReserve(),
        });
        this.runView = new RunFlowView(this.node, {
            onSelectBuild: (originId, token) => this.selectBuildSeed(originId, token),
            onStartBattle: (token) => this.startBattle(token),
            onSelectReward: (rewardId, token) => this.selectReward(rewardId, token),
            onCommitReward: (token) => this.commitReward(token),
            onRefreshReward: (token) => this.refreshReward(token),
            onSkipReward: (token) => this.skipReward(token),
            onRetryAction: (token) => this.retryAction(token),
            onRestart: (token) => this.restartRun(token),
        });
        this.runMapView = new RunMapView(this.node, {
            onEnterNode: (nodeId, token) => this.enterMapNode(nodeId, token),
            onBuyShopItem: (offerId, token) => this.buyShopItem(offerId, token),
            onRefreshShop: (token) => this.refreshShop(token),
            onLeaveShop: (token) => this.leaveShop(token),
            onRestOption: (option, token) => this.resolveRestOption(option, token),
            onEventOption: (optionId, token) => this.resolveEventOption(optionId, token),
        });
        inheritLayerRecursively(this.node, this.node.layer);

        console.log(`Canvas size: ${size.width} x ${size.height}`);
    }

    private layout(): void {
        const { width, height } = this.getContentSize();
        const compact = width < 800;
        const battlefieldScale = compact
            ? Math.min(1, (width - 20) / 860, (height * 0.5) / 390)
            : 1;
        this.battlefield.setScale(
            battlefieldScale,
            battlefieldScale,
            1,
        );
        this.battlefield.setPosition(0, compact ? height * 0.04 : Math.max(20, height * 0.06), 0);
        this.hud.layout(width, height, this.getResponsiveWidth(width));
        this.runView.layout(width, height, this.getResponsiveWidth(width));
        this.runMapView.layout(width, height, this.getResponsiveWidth(width));
    }

    private showCurrentScreen(preserveActionError = false): void {
        const snapshot = this.controller.getSnapshot();
        const { width, height } = this.getContentSize();
        this.runView.setInteractionGeneration(this.controller.getInteractionGeneration());
        this.runMapView.setRunGeneration(this.controller.getInteractionGeneration());
        const retainedActionError = preserveActionError
            && (snapshot.screen === 'build' || snapshot.screen === 'reward')
            ? this.runView.getActionErrorDebugState()
            : null;
        if (!retainedActionError) {
            this.runView.clearActionError();
        }
        switch (snapshot.screen) {
            case 'build':
                this.runMapView.hide();
                this.battlefield.active = false;
                this.hud.node.active = false;
                if (retainedActionError) {
                    this.runView.showActionError(snapshot, retainedActionError.message);
                } else {
                    this.runView.showBuild(snapshot, this.controller.getBuildSeeds());
                }
                break;
            case 'map':
                this.runView.hide();
                this.battlefield.active = false;
                this.hud.node.active = false;
                this.pauseBanner.node.active = false;
                this.runMapView.showMap(
                    snapshot,
                    this.controller.getMapNodePreviews(),
                );
                break;
            case 'battle':
                this.runView.hide();
                this.runMapView.hide();
                this.battlefield.active = true;
                break;
            case 'reward':
                this.runMapView.hide();
                this.battlefield.active = Boolean(this.simulation);
                this.hud.node.active = false;
                this.pauseBanner.node.active = false;
                if (retainedActionError) {
                    this.runView.showActionError(snapshot, retainedActionError.message);
                } else {
                    this.runView.showReward(
                        snapshot,
                        this.controller.getRewardChoiceViews(),
                        {
                            refreshCost: this.controller.getRewardControlCosts().refresh,
                            skipGold: this.controller.getRewardControlCosts().skip,
                        },
                    );
                }
                break;
            case 'shop': {
                this.runView.hide();
                this.battlefield.active = false;
                this.hud.node.active = false;
                this.pauseBanner.node.active = false;
                const definition = this.controller.getCurrentShopDefinition();
                if (definition) {
                    this.runMapView.showShop(
                        snapshot,
                        definition,
                        this.controller.getShopOffers(),
                        this.controller.getShopRefreshCost(),
                    );
                }
                break;
            }
            case 'rest': {
                this.runView.hide();
                this.battlefield.active = false;
                this.hud.node.active = false;
                this.pauseBanner.node.active = false;
                const definition = this.controller.getCurrentRestDefinition();
                if (definition) {
                    this.runMapView.showRest(
                        snapshot,
                        definition,
                        this.controller.getRestOptionReasons(),
                    );
                }
                break;
            }
            case 'event': {
                this.runView.hide();
                this.battlefield.active = false;
                this.hud.node.active = false;
                this.pauseBanner.node.active = false;
                const definition = this.controller.getCurrentEventDefinition();
                if (definition) {
                    this.runMapView.showEvent(
                        snapshot,
                        definition,
                        this.controller.getEventOptionReasons(),
                    );
                }
                break;
            }
            case 'victory':
                this.runMapView.hide();
                this.battlefield.active = Boolean(this.simulation);
                this.hud.node.active = false;
                this.pauseBanner.node.active = false;
                this.runView.showVictory(snapshot, this.controller.getVictorySummary());
                break;
            case 'defeat':
                this.runMapView.hide();
                this.battlefield.active = Boolean(this.simulation);
                this.hud.node.active = false;
                this.pauseBanner.node.active = false;
                this.runView.showDefeat(snapshot, this.controller.getVictorySummary());
                break;
            case 'error':
                this.runMapView.hide();
                this.battlefield.active = Boolean(this.simulation);
                this.hud.node.active = false;
                this.pauseBanner.node.active = false;
                this.runView.showError(
                    snapshot,
                    snapshot.run.lastError?.message ?? 'Run 进入诊断错误，请重新开局。',
                );
                break;
        }
        this.runView.layout(width, height, this.getResponsiveWidth(width));
    }

    private isCurrentInteraction(token: RunFlowInteractionToken): boolean {
        const screen = this.controller.getSnapshot().screen;
        const viewCurrent = screen === 'map'
            || screen === 'shop'
            || screen === 'rest'
            || screen === 'event'
            ? this.runMapView.isCurrentInteraction(token)
            : this.runView.isCurrentInteraction(token);
        return token.runGeneration === this.controller.getInteractionGeneration()
            && viewCurrent;
    }

    private isCurrentMapInteraction(token: RunFlowInteractionToken): boolean {
        return token.runGeneration === this.controller.getInteractionGeneration()
            && this.runMapView.isCurrentInteraction(token);
    }

    private showActionFailure(error: RunFlowError): void {
        if (error.code === 'battle-construction-failed') {
            const snapshot = this.controller.getSnapshot();
            this.runView.showActionError(
                snapshot,
                `无法构造战斗：${error.message}`,
            );
            const { width, height } = this.getContentSize();
            this.runView.layout(width, height, this.getResponsiveWidth(width));
            return;
        }
        this.showCurrentScreen();
    }

    private selectBuildSeed(originId: string, token: RunFlowInteractionToken): void {
        if (!this.isCurrentInteraction(token)) {
            return;
        }
        const result = this.controller.selectBuildSeed(originId);
        if (!result.ok) {
            this.showCurrentScreen();
            return;
        }
        this.showCurrentScreen();
    }

    private enterMapNode(nodeId: string, token: RunFlowInteractionToken): void {
        if (!this.isCurrentMapInteraction(token)) {
            return;
        }
        const result = this.controller.enterMapNode(nodeId);
        if (!result.ok) {
            this.showActionFailure(result.error ?? {
                code: 'battle-construction-failed',
                message: result.error?.message ?? '无法进入地图节点',
            });
            return;
        }
        if (this.controller.getSnapshot().screen === 'battle') {
            const setup = this.controller.getBattleSetup();
            if (setup) {
                this.prepareBattle(setup);
                return;
            }
        }
        this.showCurrentScreen();
    }

    private buyShopItem(offerId: string, token: RunFlowInteractionToken): void {
        if (!this.isCurrentMapInteraction(token)) {
            return;
        }
        const result = this.controller.buyShopItem(offerId);
        if (!result.ok) {
            this.showMapActionFailure(result.error);
            return;
        }
        this.showCurrentScreen();
    }

    private refreshShop(token: RunFlowInteractionToken): void {
        if (!this.isCurrentMapInteraction(token)) {
            return;
        }
        const result = this.controller.refreshShop();
        if (!result.ok) {
            this.showMapActionFailure(result.error);
            return;
        }
        this.showCurrentScreen();
    }

    private leaveShop(token: RunFlowInteractionToken): void {
        if (!this.isCurrentMapInteraction(token)) {
            return;
        }
        const result = this.controller.leaveShop();
        if (!result.ok) {
            this.showMapActionFailure(result.error);
            return;
        }
        this.showCurrentScreen();
    }

    private resolveRestOption(
        option: 'heal' | 'train',
        token: RunFlowInteractionToken,
    ): void {
        if (!this.isCurrentMapInteraction(token)) {
            return;
        }
        const result = this.controller.resolveRestOption(option);
        if (!result.ok) {
            this.showMapActionFailure(result.error);
            return;
        }
        this.showCurrentScreen();
    }

    private resolveEventOption(optionId: string, token: RunFlowInteractionToken): void {
        if (!this.isCurrentMapInteraction(token)) {
            return;
        }
        const result = this.controller.resolveEventOption(optionId);
        if (!result.ok) {
            this.showMapActionFailure(result.error);
            return;
        }
        this.showCurrentScreen();
    }

    private showMapActionFailure(error?: RunFlowError): void {
        this.showCurrentScreen();
        this.runMapView.showActionFailure(
            error ? `${error.code}: ${error.message}` : '未知操作错误',
        );
    }

    private startBattle(token: RunFlowInteractionToken): void {
        if (!this.isCurrentInteraction(token)) {
            return;
        }
        this.runView.setBusy(true);
        const result = this.controller.startBattle();
        if (!result.ok || !result.value) {
            this.showActionFailure(result.error ?? {
                code: 'battle-construction-failed',
                message: '未知战斗构造错误',
            });
            return;
        }
        this.prepareBattle(result.value);
    }

    private prepareBattle(setup: RunBattleSetup): void {
        this.clearBattlePresentation();
        const battle = this.controller.getBattle();
        if (!battle) {
            this.showCurrentScreen();
            return;
        }
        this.simulation = battle;
        this.pendingSkillActorId = null;
        this.battleIntroRemaining = 0.4;
        this.runView.hide();
        this.battlefield.active = true;
        this.hud.node.active = false;
        this.pauseBanner.node.active = false;
        this.syncActorViews();
        this.refreshActorViews();
        this.refreshHud();
        this.showBattleIntro(setup);
    }

    private showBattleIntro(setup: RunBattleSetup): void {
        const origin = this.controller.getBuildSeeds().find(
            (candidate) => candidate.id === setup.selectedBuildSeedId,
        );
        const routes = setup.routeTags.map((tag) => ROUTE_NAMES[tag]).join(' + ');
        const label = createLabel(
            this.effectsRoot,
            'BattleIntro',
            `${routes} · 第 ${setup.encounterIndex + 1}/3 战`,
            30,
            origin?.accentColor ?? '#d8efd4',
            520,
            64,
        );
        label.node.setPosition(0, 0, 0);
        const opacity = label.node.addComponent(UIOpacity);
        tween(label.node)
            .by(0.38, { position: new Vec3(0, 18, 0) })
            .start();
        tween(opacity)
            .delay(0.16)
            .to(0.24, { opacity: 0 })
            .call(() => label.node.destroy())
            .start();
    }

    private selectReward(rewardId: string, token: RunFlowInteractionToken): void {
        if (!this.isCurrentInteraction(token)) {
            return;
        }
        const result = this.controller.selectReward(rewardId);
        if (result.ok) {
            this.showCurrentScreen();
        }
    }

    private commitReward(token: RunFlowInteractionToken): void {
        if (!this.isCurrentInteraction(token)) {
            return;
        }
        this.runView.setBusy(true);
        const result = this.controller.commitReward();
        if (!result.ok) {
            this.showActionFailure(result.error ?? {
                code: 'battle-construction-failed',
                message: '未知战斗构造错误',
            });
            return;
        }
        if (result.value) {
            this.prepareBattle(result.value);
        } else {
            this.showCurrentScreen();
        }
    }

    private refreshReward(token: RunFlowInteractionToken): void {
        if (!this.isCurrentInteraction(token)) {
            return;
        }
        this.runView.setBusy(true);
        const result = this.controller.refreshReward();
        if (!result.ok) {
            this.showCurrentScreen();
            return;
        }
        this.showCurrentScreen();
    }

    private skipReward(token: RunFlowInteractionToken): void {
        if (!this.isCurrentInteraction(token)) {
            return;
        }
        this.runView.setBusy(true);
        const result = this.controller.skipReward();
        if (!result.ok) {
            this.showCurrentScreen();
            return;
        }
        this.showCurrentScreen();
    }

    private retryAction(token: RunFlowInteractionToken): void {
        if (!this.isCurrentInteraction(token)) {
            return;
        }
        const screen = this.controller.getSnapshot().screen;
        if (screen === 'build') {
            this.startBattle(token);
            return;
        }
        if (screen === 'reward') {
            this.commitReward(token);
            return;
        }
        this.showCurrentScreen();
    }

    private restartRun(token: RunFlowInteractionToken): void {
        if (!this.isCurrentInteraction(token)) {
            return;
        }
        this.runView.setBusy(true);
        const result = this.controller.restart();
        this.clearBattlePresentation();
        if (!result.ok || result.value === undefined) {
            this.showCurrentScreen();
            return;
        }
        this.showCurrentScreen();
        console.log(`构筑远征重新开始 · Seed ${this.controller.getSnapshot().run.runCode}`);
    }

    private clearBattlePresentation(): void {
        this.pendingSkillActorId = null;
        this.simulation = null;
        this.battleIntroRemaining = 0;
        for (const actorView of this.actorViews.values()) {
            actorView.node.off(Node.EventType.TOUCH_END);
            this.destroyNodeTree(actorView.node);
        }
        this.actorViews.clear();
        if (this.actorsRoot) {
            for (const child of [...this.actorsRoot.children]) {
                this.destroyNodeTree(child);
            }
        }
        if (this.effectsRoot) {
            for (const child of [...this.effectsRoot.children]) {
                this.destroyNodeTree(child);
            }
        }
        if (this.pauseBanner) {
            this.pauseBanner.node.active = false;
        }
    }

    private destroyNodeTree(node: Node): void {
        Tween.stopAllByTarget(node);
        const opacity = node.getComponent(UIOpacity);
        if (opacity) {
            Tween.stopAllByTarget(opacity);
        }
        for (const child of [...node.children]) {
            this.destroyNodeTree(child);
        }
        node.destroy();
    }

    private paintTerrain(node: Node): void {
        const graphics = ensureGraphics(node);
        graphics.fillColor = colorFromHex('#0c211b');
        graphics.roundRect(-430, -195, 860, 390, 24);
        graphics.fill();

        graphics.fillColor = colorFromHex('#19372b');
        graphics.moveTo(-390, -160);
        graphics.lineTo(350, -150);
        graphics.lineTo(410, 155);
        graphics.lineTo(-370, 160);
        graphics.close();
        graphics.fill();

        graphics.fillColor = colorFromHex('#284b36');
        graphics.moveTo(-120, -145);
        graphics.lineTo(165, -142);
        graphics.lineTo(250, 158);
        graphics.lineTo(-55, 160);
        graphics.close();
        graphics.fill();

        graphics.fillColor = colorFromHex('#365d3d', 170);
        graphics.ellipse(-295, 92, 78, 43);
        graphics.fill();
        graphics.fillColor = colorFromHex('#31543c', 160);
        graphics.ellipse(292, -74, 90, 42);
        graphics.fill();

        graphics.strokeColor = colorFromHex('#5c8463', 90);
        graphics.lineWidth = 2;
        for (let index = -3; index <= 3; index += 1) {
            graphics.moveTo(-390, index * 48);
            graphics.lineTo(390, index * 48 - 24);
            graphics.stroke();
        }

        graphics.strokeColor = colorFromHex('#9bc79a', 80);
        graphics.lineWidth = 3;
        graphics.ellipse(0, 0, 148, 92);
        graphics.stroke();
        graphics.ellipse(0, 0, 90, 52);
        graphics.stroke();
    }

    private paintObstacles(node: Node): void {
        const graphics = ensureGraphics(node);
        const treeColor = colorFromHex('#0a1914', 235);
        const treeEdge = colorFromHex('#365943', 230);
        const trees: Array<[number, number, number]> = [
            [-395, 112, 34],
            [-350, -98, 30],
            [365, 88, 38],
            [325, -118, 25],
            [55, 145, 22],
        ];
        for (const [x, y, size] of trees) {
            graphics.fillColor = treeColor;
            graphics.moveTo(x, y + size);
            graphics.lineTo(x + size * 0.82, y - size * 0.3);
            graphics.lineTo(x + size * 0.2, y - size * 0.12);
            graphics.lineTo(x, y - size);
            graphics.lineTo(x - size * 0.35, y - size * 0.1);
            graphics.lineTo(x - size * 0.8, y - size * 0.35);
            graphics.close();
            graphics.fill();
            graphics.strokeColor = treeEdge;
            graphics.lineWidth = 2;
            graphics.stroke();
        }
    }

    private syncActorViews(): void {
        if (!this.simulation) {
            return;
        }
        const livingIds = new Set<string>();
        for (const actor of this.simulation.actors) {
            livingIds.add(actor.id);
            if (!this.actorViews.has(actor.id)) {
                const actorView = new ActorView(this.actorsRoot, actor);
                actorView.node.setSiblingIndex(this.actorsRoot.children.length - 1);
                actorView.node.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
                    this.onActorTouch(actor.id, event);
                }, this);
                this.actorViews.set(actor.id, actorView);
            }
        }
        for (const [id, actorView] of this.actorViews) {
            if (!livingIds.has(id)) {
                actorView.node.off(Node.EventType.TOUCH_END);
                this.destroyNodeTree(actorView.node);
                this.actorViews.delete(id);
            }
        }
    }

    private refreshActorViews(): void {
        if (!this.simulation) {
            return;
        }
        const ordered = [...this.simulation.actors].sort(
            (left, right) => right.position.y - left.position.y,
        );
        for (let index = 0; index < ordered.length; index += 1) {
            const actor = ordered[index];
            const actorView = this.actorViews.get(actor.id);
            if (!actorView) {
                continue;
            }
            actorView.node.setSiblingIndex(index);
            actorView.update(
                actor,
                this.simulation.getFocusTargetId() === actor.id,
                this.visualTime,
            );
        }
    }

    private onActorTouch(actorId: string, event: EventTouch): void {
        event.propagationStopped = true;
        if (!this.simulation || this.controller.getSnapshot().screen !== 'battle') {
            return;
        }
        const actor = this.simulation.getActor(actorId);
        if (!actor || !actor.alive) {
            return;
        }
        if (this.pendingSkillActorId) {
            this.castPendingSkill(actor.position);
            return;
        }
        if (actor.team === 'enemy') {
            this.simulation.setFocus(actorId);
            this.refreshHud();
        }
    }

    private onBattlefieldTouch(event: EventTouch): void {
        if (!this.simulation || this.controller.getSnapshot().screen !== 'battle') {
            return;
        }
        if (this.pendingSkillActorId) {
            const transform = this.battlefield.getComponent(UITransform);
            if (!transform) {
                return;
            }
            const uiLocation = event.getUILocation();
            const worldPoint = transform.convertToNodeSpaceAR(
                new Vec3(uiLocation.x, uiLocation.y, 0),
            );
            this.castPendingSkill({ x: worldPoint.x, y: worldPoint.y });
            return;
        }
        this.simulation.setFocus(null);
    }

    private togglePause(): void {
        if (!this.simulation || this.controller.getSnapshot().screen !== 'battle') {
            return;
        }
        this.simulation.togglePaused();
        this.refreshHud();
    }

    private activateSkill(allySlot: number): void {
        if (!this.simulation || this.controller.getSnapshot().screen !== 'battle') {
            return;
        }
        const ally = this.simulation.actors
            .filter((actor) => actor.team === 'ally')[allySlot];
        if (!ally || !ally.alive || !ally.activeSkill || ally.activeCooldownRemaining > 0) {
            return;
        }
        if (ally.activeSkill.kind === 'team-shield') {
            const result = this.simulation.castActive(ally.id);
            this.handleEvents(result.events);
            this.refreshHud();
            return;
        }
        this.pendingSkillActorId = ally.id;
        this.refreshHud();
    }

    private castPendingSkill(position: { x: number; y: number }): void {
        if (!this.simulation) {
            return;
        }
        const actorId = this.pendingSkillActorId;
        if (!actorId) {
            return;
        }
        const result = this.simulation.castActive(actorId, position);
        if (result.ok) {
            this.pendingSkillActorId = null;
            this.handleEvents(result.events);
        } else if (result.reason !== 'invalid-target') {
            this.pendingSkillActorId = null;
        }
        this.refreshHud();
    }

    private replaceWithReserve(): void {
        if (
            !this.simulation
            || this.controller.getSnapshot().screen !== 'battle'
            || !this.simulation.isPaused()
        ) {
            return;
        }
        const setup = this.controller.getBattleSetup();
        const reserveDefinition = setup?.reserveActorDefinition;
        if (!reserveDefinition) {
            return;
        }
        const livingAllies = this.simulation.actors
            .filter((actor) => actor.team === 'ally' && actor.alive)
            .sort((left, right) => (
                left.hp / left.maxHp - right.hp / right.maxHp
            ));
        const removedActor = livingAllies[0];
        const removedActorId = removedActor?.id;
        if (this.simulation.replaceLowestAlly(reserveDefinition)) {
            if (removedActor) {
                const removedCurrentHp = normalizeRunBattleAllyHp(
                    removedActor.hp,
                    removedActor.maxHp,
                );
                this.controller.noteBattleAllyReplacement(
                    removedActor.id,
                    reserveDefinition.id,
                    removedCurrentHp ?? Number.NaN,
                    removedActor.maxHp,
                );
            }
            const reserve = this.simulation.getActor(reserveDefinition.id);
            if (reserve && setup.reserveCurrentHp !== undefined) {
                reserve.hp = Math.max(
                    0,
                    Math.min(reserve.maxHp, setup.reserveCurrentHp),
                );
            }
            this.pendingSkillActorId = null;
            this.syncActorViews();
            this.refreshActorViews();
            this.refreshHud();
        }
    }

    private refreshHud(): void {
        if (!this.hud || !this.simulation) {
            return;
        }
        const snapshot = this.controller.getSnapshot();
        const state = snapshot.run;
        const routes = state.routeTags.map((tag) => ROUTE_NAMES[tag]).join(' + ')
            || '未成形';
        const origin = this.controller.getBuildSeeds().find(
            (candidate) => candidate.id === state.selectedBuildSeedId,
        );
        const compact = this.getResponsiveWidth(960) < 700;
        const rewardLabels = this.controller.getAcquiredRewards();
        const rewardText = rewardLabels.length === 0
            ? '奖励 0'
            : compact
                ? `奖励${rewardLabels.length}:${rewardLabels
                    .slice(0, 3)
                    .map((reward) => reward.title.slice(0, 2))
                    .join('/')}`
                : `奖励 ${rewardLabels.length}: ${rewardLabels
                    .map((reward) => reward.title)
                    .join('/')}`;
        if (state.runMode === 'long-run') {
            const totalHp = state.allyHealth.reduce((sum, entry) => sum + entry.hp, 0);
            const maxHp = state.allyHealth.reduce((sum, entry) => sum + entry.maxHp, 0);
            const node = this.controller.getCurrentMapNode();
            this.currentRunHeader = `节点 ${Math.min(state.encounterIndex + 1, state.maxEncounters)}/${state.maxEncounters}`
                + ` · ${node?.title ?? '地图'} · 生命 ${totalHp}/${maxHp}`
                + ` · 金币 ${state.resources.gold} · ${routes}`
                + (compact ? ` · ${rewardText}` : '');
        } else {
            this.currentRunHeader = `第 ${state.encounterIndex + 1}/${state.maxEncounters} 战 · `
                + `Seed ${state.runCode.slice(-4)} · ${routes} · ${rewardText}`;
        }
        this.hud.setRunHeader(
            this.currentRunHeader,
            origin?.accentColor ?? '#d8efd4',
        );
        const pendingActor = this.pendingSkillActorId
            ? this.simulation.getActor(this.pendingSkillActorId)
            : undefined;
        this.hud.refresh(this.simulation, pendingActor?.activeSkill?.name ?? null);
        this.pauseBanner.node.active = this.simulation.isPaused();
        this.pauseBanner.string = this.pendingSkillActorId
            ? '已暂停 · 点击战场指定技能区域'
            : '已暂停 · 技能仍可用';
    }

    private handleEvents(events: BattleEvent[]): void {
        for (const event of events) {
            if (event.type === 'attack' && event.position) {
                this.spawnAttackEffect(event);
            } else if (event.type === 'skill') {
                this.spawnAreaEffect(event, '#ffd06e', 0.38);
            } else if (event.type === 'shield') {
                this.spawnAreaEffect({ ...event, radius: 58 }, '#73e1f0', 0.36);
            } else if (event.type === 'status' && event.position) {
                this.spawnFloatingLabel(
                    event.label ?? '状态',
                    event.position.x,
                    event.position.y + 48,
                    event.ruleId ? '#70d9ef' : '#ffe58e',
                );
            } else if (event.type === 'death' && event.position) {
                this.spawnAreaEffect({ ...event, radius: 42 }, '#f4d0ad', 0.5);
                this.spawnFloatingLabel(
                    event.label ?? '退场',
                    event.position.x,
                    event.position.y + 55,
                    '#ffd9c7',
                );
            } else if (event.type === 'damage' && event.ruleId && event.position) {
                this.spawnFloatingLabel(
                    `规则 -${Math.max(0, event.actualAmount ?? event.amount ?? 0).toFixed(1)}`,
                    event.position.x,
                    event.position.y + 62,
                    '#ff9f91',
                );
            }
        }
    }

    private spawnAttackEffect(event: BattleEvent): void {
        if (!event.position || !event.sourceId || !this.simulation) {
            return;
        }
        const source = this.simulation.getActor(event.sourceId);
        if (!source) {
            return;
        }
        const node = new Node('AttackFx');
        node.setParent(this.effectsRoot);
        node.layer = this.effectsRoot.layer;
        setNodeSize(node, 20, 20);
        const graphics = ensureGraphics(node);
        graphics.strokeColor = colorFromHex(event.color ?? '#ffeec7', 230);
        graphics.lineWidth = event.attackKind === 'ranged' ? 4 : 6;
        if (event.attackKind === 'ranged') {
            graphics.moveTo(source.position.x, source.position.y);
            graphics.lineTo(event.position.x, event.position.y);
        } else {
            graphics.circle(event.position.x, event.position.y, 26);
        }
        graphics.stroke();
        const opacity = node.addComponent(UIOpacity);
        tween(opacity).to(0.22, { opacity: 0 }).call(() => node.destroy()).start();
    }

    private spawnAreaEffect(event: BattleEvent, fallbackColor: string, duration: number): void {
        if (!event.position) {
            return;
        }
        const node = new Node('AreaFx');
        node.setParent(this.effectsRoot);
        const radius = event.radius ?? 48;
        setNodeSize(node, radius * 2 + 10, radius * 2 + 10);
        node.setPosition(event.position.x, event.position.y, 0);
        const graphics = ensureGraphics(node);
        graphics.fillColor = colorFromHex(event.color ?? fallbackColor, 45);
        graphics.strokeColor = colorFromHex(event.color ?? fallbackColor, 220);
        graphics.lineWidth = 4;
        graphics.circle(0, 0, radius);
        graphics.fill();
        graphics.stroke();
        node.layer = this.effectsRoot.layer;
        const opacity = node.addComponent(UIOpacity);
        tween(node).to(duration, { scale: new Vec3(1.18, 1.18, 1) }).start();
        tween(opacity).to(duration, { opacity: 0 }).call(() => node.destroy()).start();
    }

    private spawnFloatingLabel(text: string, x: number, y: number, color: string): void {
        const label = createLabel(this.effectsRoot, 'StatusFx', text, 18, color, 170, 30);
        label.node.setPosition(x, y, 0);
        const opacity = label.node.addComponent(UIOpacity);
        tween(label.node).by(0.55, { position: new Vec3(0, 34, 0) }).start();
        tween(opacity).to(0.55, { opacity: 0 }).call(() => label.node.destroy()).start();
    }

    private installDebugBridge(): void {
        if (!DEBUG) {
            return;
        }
        const target = globalThis as unknown as {
            __MOSS_T10__?: {
                snapshot: () => RunDebugSnapshot;
                showRewardHarness: (kind: string) => boolean;
                captureAction: (id: string) => (() => void) | null;
                failNextBattleConstruction: () => void;
                restartRun: () => boolean;
            };
        };
        target.__MOSS_T10__ = {
            snapshot: () => this.getDebugSnapshot(),
            showRewardHarness: (kind) => this.showRewardHarness(kind),
            captureAction: (id) => (
                this.runView.captureDebugAction(id)
                ?? this.runMapView.captureDebugAction(id)
            ),
            failNextBattleConstruction: () => {
                this.debugConstructionFailuresRemaining += 1;
            },
            restartRun: () => {
                const screen = this.controller.getSnapshot().screen;
                const token = screen === 'map'
                    || screen === 'shop'
                    || screen === 'rest'
                    || screen === 'event'
                    ? this.runMapView.getCurrentInteractionToken()
                    : this.runView.getCurrentInteractionToken();
                if (!this.isCurrentInteraction(token)) {
                    return false;
                }
                this.restartRun(token);
                return true;
            },
        };
    }

    private removeDebugBridge(): void {
        if (!DEBUG) {
            return;
        }
        const target = globalThis as unknown as {
            __MOSS_T10__?: unknown;
        };
        delete target.__MOSS_T10__;
    }

    private getDebugSnapshot(): RunDebugSnapshot {
        const snapshot = this.controller.getSnapshot();
        const { width, height } = this.getContentSize();
        const targets: RunDebugTarget[] = [
            ...this.runView.getDebugNodes().map(({ id, node, disabled }) => ({
                id,
                disabled,
                ...this.getNodeScreenTarget(node, width, height),
            })),
            ...this.runMapView.getDebugNodes().map(({ id, node, disabled }) => ({
                id,
                disabled,
                ...this.getNodeScreenTarget(node, width, height),
            })),
            ...this.hud.getDebugNodes().map(({ id, node }) => ({
                id,
                ...this.getNodeScreenTarget(node, width, height),
            })),
        ];
        if (snapshot.screen === 'battle' && this.simulation) {
            for (const actor of this.simulation.actors) {
                const viewNode = this.actorViews.get(actor.id)?.node;
                if (!viewNode || !actor.alive) {
                    continue;
                }
                targets.push({
                    id: `actor:${actor.id}`,
                    ...this.getNodeScreenTarget(viewNode, width, height),
                });
            }
        }
        return {
            version: 1,
            screen: snapshot.screen,
            runSeed: snapshot.run.runSeed,
            runCode: snapshot.run.runCode,
            phase: snapshot.run.phase,
            encounterIndex: snapshot.run.encounterIndex,
            maxEncounters: snapshot.run.maxEncounters,
            selectedBuildSeedId: snapshot.selectedBuildSeedId,
            selectedRewardId: snapshot.selectedRewardId,
            routeTags: [...snapshot.run.routeTags],
            acquiredRewardIds: [...snapshot.run.acquiredRewardIds],
            rewardOfferIds: snapshot.run.pendingRewardChoices.map((offer) => offer.rewardId),
            battleActive: snapshot.battleActive,
            currentBattleSeed: snapshot.currentBattleSeed,
            battleOutcome: snapshot.run.battleOutcome,
            battleHistoryCount: snapshot.run.battleHistory.length,
            ruleTriggers: snapshot.run.statistics.totalRuleTriggers,
            lastError: snapshot.run.lastError?.message ?? null,
            runGeneration: this.controller.getInteractionGeneration(),
            uiGeneration: this.runView.getInteractionGeneration(),
            mapUiGeneration: this.runMapView.getInteractionGeneration(),
            actionRenderingEpoch: this.runView.getActionRenderingEpoch(),
            mapActionRenderingEpoch: this.runMapView.getActionRenderingEpoch(),
            actionError: this.runView.getActionErrorDebugState(),
            victorySummary: snapshot.screen === 'victory'
                || snapshot.screen === 'defeat'
                ? this.controller.getVictorySummary()
                : null,
            runHeader: this.currentRunHeader,
            rewardView: this.runView.getRewardDebugState(),
            mapView: this.runMapView.getDebugState(),
            terminalView: this.runView.getTerminalDebugState(),
            canvas: { width, height },
            windowSize: {
                width: typeof window === 'undefined' ? width : window.innerWidth,
                height: typeof window === 'undefined' ? height : window.innerHeight,
            },
            layout: this.runView.getLayoutDebugInfo(),
            mapLayout: this.runMapView.getLayoutDebugInfo(),
            targets,
        };
    }

    private showRewardHarness(kind: string): boolean {
        if (!DEBUG || this.controller.getSnapshot().screen !== 'reward') {
            return false;
        }
        const snapshot = this.controller.getSnapshot();
        const normal = this.controller.getRewardChoiceViews();
        let views = normal;
        if (kind === 'count-1') {
            views = normal.slice(0, 1);
        } else if (kind === 'count-2') {
            views = normal.slice(0, 2);
        } else if (kind.startsWith('disabled-')) {
            if (normal.length === 0) {
                return false;
            }
            const reason = kind.slice('disabled-'.length) as typeof normal[number]['eligibility']['reason'];
            const messages: Record<string, string> = {
                'max-stacks': '奖励已达最大层数',
                'missing-prerequisite': '前置奖励尚未取得',
                'excluded-reward': '与已选奖励互斥',
            };
            const first = JSON.parse(JSON.stringify(normal[0])) as typeof normal[number];
            first.selectable = false;
            first.disabledReason = reason;
            first.eligibility = {
                available: false,
                reason: first.disabledReason,
                message: messages[reason] ?? '测试不可选原因',
            };
            first.message = first.eligibility.message;
            views = [first, ...normal.slice(1)];
        } else if (kind !== 'normal') {
            return false;
        }
        this.runView.showReward(snapshot, views);
        const { width, height } = this.getContentSize();
        this.runView.layout(width, height, this.getResponsiveWidth(width));
        return true;
    }

    private getContentSize(): { width: number; height: number } {
        const transform = this.node.getComponent(UITransform);
        const visible = view.getVisibleSize();
        return {
            width: visible.width > 0 ? visible.width : transform?.contentSize.width ?? 960,
            height: visible.height > 0 ? visible.height : transform?.contentSize.height ?? 640,
        };
    }

    private getResponsiveWidth(fallback: number): number {
        return typeof window === 'undefined'
            ? fallback
            : Math.max(1, window.innerWidth);
    }

    private getNodeScreenTarget(
        node: Node,
        width: number,
        height: number,
    ): Omit<RunDebugTarget, 'id'> {
        const transform = node.getComponent(UITransform);
        if (!transform) {
            const position = node.worldPosition;
            return {
                x: position.x / width,
                y: 1 - position.y / height,
                width: (transform?.contentSize.width ?? 0) / width,
                height: (transform?.contentSize.height ?? 0) / height,
            };
        }
        const halfWidth = transform.contentSize.width / 2;
        const halfHeight = transform.contentSize.height / 2;
        const minWorld = transform.convertToWorldSpaceAR(
            new Vec3(-halfWidth, -halfHeight, 0),
        );
        const maxWorld = transform.convertToWorldSpaceAR(
            new Vec3(halfWidth, halfHeight, 0),
        );
        const left = Math.min(minWorld.x, maxWorld.x);
        const right = Math.max(minWorld.x, maxWorld.x);
        const bottom = Math.min(minWorld.y, maxWorld.y);
        const top = Math.max(minWorld.y, maxWorld.y);
        const camera = director.getScene()?.getComponentsInChildren(Camera)[0] ?? null;
        if (camera) {
            const minScreen = camera.worldToScreen(minWorld);
            const maxScreen = camera.worldToScreen(maxWorld);
            const screenLeft = Math.min(minScreen.x, maxScreen.x);
            const screenRight = Math.max(minScreen.x, maxScreen.x);
            const screenBottom = Math.min(minScreen.y, maxScreen.y);
            const screenTop = Math.max(minScreen.y, maxScreen.y);
            const projected = {
                x: (screenLeft + screenRight) / 2 / width,
                y: 1 - (screenBottom + screenTop) / 2 / height,
                width: (screenRight - screenLeft) / width,
                height: (screenTop - screenBottom) / height,
            };
            if (
                Number.isFinite(projected.x)
                && Number.isFinite(projected.y)
                && projected.width > 0
                && projected.height > 0
            ) {
                return projected;
            }
        }
        return {
            x: (left + right) / 2 / width,
            y: 1 - (bottom + top) / 2 / height,
            width: (right - left) / width,
            height: (top - bottom) / height,
        };
    }

    private applyViewportResolution(): void {
        const width = typeof window === 'undefined'
            ? this.node.getComponent(UITransform)?.contentSize.width ?? 960
            : Math.max(1, window.innerWidth);
        const height = typeof window === 'undefined'
            ? this.node.getComponent(UITransform)?.contentSize.height ?? 640
            : Math.max(1, window.innerHeight);
        view.setDesignResolutionSize(width, height, ResolutionPolicy.EXACT_FIT);
        setNodeSize(this.node, width, height);
        this.node.setPosition(width / 2, height / 2, 0);
        const scene = director.getScene();
        for (const camera of scene?.getComponentsInChildren(Camera) ?? []) {
            camera.camera.resize(width, height);
        }
    }
}
