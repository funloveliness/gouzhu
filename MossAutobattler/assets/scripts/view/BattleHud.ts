import {
    Graphics,
    Label,
    Node,
} from 'cc';

import { BattleSimulation } from '../core/BattleSimulation';
import {
    colorFromHex,
    createLabel,
    paintButton,
    setNodeSize,
} from './ShapePainter';

interface HudCallbacks {
    onPause: () => void;
    onSkill: (allySlot: number) => void;
    onReserve: () => void;
}

interface ActionButton {
    node: Node;
    label: Label;
    graphics: Graphics;
}

export interface BattleHudDebugTarget {
    id: string;
    node: Node;
}

export class BattleHud {
    readonly node: Node;

    private readonly callbacks: HudCallbacks;
    private readonly titleLabel: Label;
    private readonly runLabel: Label;
    private readonly statusLabel: Label;
    private readonly pauseButton: ActionButton;
    private readonly reserveButton: ActionButton;
    private readonly skillButtons: ActionButton[] = [];

    constructor(parent: Node, callbacks: HudCallbacks) {
        this.callbacks = callbacks;
        this.node = new Node('HudRoot');
        this.node.setParent(parent);

        this.titleLabel = createLabel(
            this.node,
            'Title',
            '古树遗迹 · 构筑远征',
            26,
            '#f0ffe8',
            420,
            40,
        );
        this.titleLabel.node.setPosition(0, 286, 0);

        this.runLabel = createLabel(
            this.node,
            'RunHeader',
            '构筑远征',
            15,
            '#d8efd4',
            760,
            30,
        );
        this.runLabel.node.setPosition(0, 256, 0);

        this.statusLabel = createLabel(
            this.node,
            'Status',
            '自动交战 · 点击敌人集火 · 点击停止后仍可释放技能',
            14,
            '#bcd6c0',
            700,
            34,
        );
        this.statusLabel.node.setPosition(0, 230, 0);

        this.pauseButton = this.createActionButton('PauseButton', '暂停', 112, 38, () => this.callbacks.onPause());

        const slotHints = ['防御位', '输出位', '控制位'];
        for (let slot = 0; slot < slotHints.length; slot += 1) {
            const button = this.createActionButton(`SkillSlot-${slot}`, slotHints[slot], 192, 58, () => {
                this.callbacks.onSkill(slot);
            });
            this.skillButtons.push(button);
        }

        this.reserveButton = this.createActionButton(
            'ReserveButton',
            '预备位\n苔灯兽',
            154,
            62,
            () => this.callbacks.onReserve(),
        );
    }

    layout(width: number, height: number, responsiveWidth = width): void {
        const compact = responsiveWidth < 700;
        setNodeSize(this.titleLabel.node, Math.max(1, width - 30), compact ? 34 : 40);
        this.titleLabel.fontSize = compact ? 21 : 26;
        this.titleLabel.node.setPosition(0, height / 2 - 30, 0);
        setNodeSize(this.runLabel.node, Math.max(1, width - 30), compact ? 42 : 30);
        this.runLabel.fontSize = compact ? 12 : 15;
        this.runLabel.node.setPosition(0, height / 2 - (compact ? 62 : 60), 0);
        setNodeSize(this.statusLabel.node, Math.max(1, width - 30), compact ? 42 : 34);
        this.statusLabel.fontSize = compact ? 12 : 14;
        this.statusLabel.node.setPosition(0, height / 2 - (compact ? 92 : 88), 0);

        this.pauseButton.node.setPosition(width / 2 - (compact ? 56 : 78), height / 2 - 40, 0);
        const skillWidth = compact
            ? Math.max(82, Math.min(150, (width - 28) / 3))
            : 192;
        const skillGap = compact ? 5 : 28;
        for (let index = 0; index < this.skillButtons.length; index += 1) {
            const button = this.skillButtons[index];
            this.resizeActionButton(button, skillWidth, compact ? 54 : 58, compact ? 12 : 16);
            button.node.setPosition(
                (index - 1) * (skillWidth + skillGap),
                -height / 2 + 54,
                0,
            );
        }
        this.resizeActionButton(
            this.reserveButton,
            Math.min(compact ? 132 : 154, width - 24),
            compact ? 54 : 62,
            compact ? 12 : 16,
        );
        this.reserveButton.node.setPosition(
            width / 2 - (compact ? 74 : 96),
            -height / 2 + (compact ? 118 : 132),
            0,
        );
    }

    setRunHeader(text: string, accent = '#d8efd4'): void {
        this.runLabel.string = text;
        this.runLabel.color = colorFromHex(accent);
    }

    getDebugNodes(): BattleHudDebugTarget[] {
        if (!this.node.activeInHierarchy) {
            return [];
        }
        const targets: BattleHudDebugTarget[] = [];
        const append = (id: string, node: Node): void => {
            if (!node.activeInHierarchy) {
                return;
            }
            targets.push({
                id,
                node,
            });
        };
        append('hud:pause', this.pauseButton.node);
        this.skillButtons.forEach((button, index) => {
            append(`hud:skill-${index}`, button.node);
        });
        append('hud:reserve', this.reserveButton.node);
        return targets;
    }

    refresh(sim: BattleSimulation, pendingSkillName: string | null): void {
        const focus = sim.getFocusTargetId() ? sim.getActor(sim.getFocusTargetId()!) : undefined;
        const prefix = sim.isPaused() ? '已暂停 · 技能与区域指向可用' : '自动交战中';
        const focusText = focus ? `集火：${focus.name}` : '集火：自动最近目标';
        this.statusLabel.string = pendingSkillName
            ? `${prefix} · 点击战场释放「${pendingSkillName}」`
            : `${prefix} · ${focusText} · 点击敌人集火`;

        const pauseLabel = this.pauseButton.label;
        pauseLabel.string = sim.isPaused() ? '继续' : '暂停';

        const allySlots = sim.actors.filter((actor) => actor.team === 'ally');
        for (let slot = 0; slot < this.skillButtons.length; slot += 1) {
            const button = this.skillButtons[slot];
            const actor = allySlots[slot];
            if (!actor || !actor.activeSkill) {
                button.node.active = false;
                continue;
            }

            button.node.active = true;
            const skill = actor.activeSkill;
            const pending = pendingSkillName === skill.name;
            const cooling = actor.activeCooldownRemaining > 0;
            if (!actor.alive) {
                button.label.string = `${actor.name}\n已退场`;
                button.label.color = colorFromHex('#6f7a72');
            } else if (pending) {
                button.label.string = `${actor.name}\n选择区域`;
                button.label.color = colorFromHex('#ffeaa0');
            } else if (cooling) {
                button.label.string = `${actor.name} · ${skill.name}\n冷却 ${actor.activeCooldownRemaining.toFixed(1)}s`;
                button.label.color = colorFromHex('#81918a');
            } else {
                button.label.string = `${actor.name} · ${skill.name}\n就绪`;
                button.label.color = colorFromHex('#f4ffe9');
            }
        }

        const livingAllies = sim.getLivingAllies();
        this.reserveButton.node.active = livingAllies.length > 0;
        this.reserveButton.label.string = sim.isPaused()
            ? '预备位 · 苔灯兽\n点击替换最低血量'
            : '预备位 · 苔灯兽\n暂停后可替换';
        this.reserveButton.label.color = colorFromHex(sim.isPaused() ? '#f4ffe9' : '#a0b4a4');
    }

    private createActionButton(
        name: string,
        text: string,
        width: number,
        height: number,
        callback: () => void,
    ): ActionButton {
        const node = new Node(name);
        node.setParent(this.node);
        const graphics = paintButton(node, width, height, '#19372c', '#6f9d7e');
        const label = createLabel(node, `${name}Text`, text, 16, '#f4ffe9', width - 18, height - 8);
        node.on(Node.EventType.TOUCH_END, callback, this);
        return { node, label, graphics };
    }

    private resizeActionButton(
        button: ActionButton,
        width: number,
        height: number,
        fontSize: number,
    ): void {
        paintButton(button.node, width, height, '#19372c', '#6f9d7e');
        setNodeSize(button.label.node, Math.max(1, width - 16), Math.max(1, height - 8));
        button.label.fontSize = fontSize;
        button.label.lineHeight = Math.round(fontSize * 1.2);
    }
}
