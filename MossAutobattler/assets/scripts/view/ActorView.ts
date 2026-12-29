import {
    Color,
    Graphics,
    Label,
    Node,
    UITransform,
} from 'cc';

import type { RuntimeActor } from '../core/BattleTypes';
import {
    colorFromHex,
    createLabel,
    ensureGraphics,
    inheritLayerRecursively,
    setNodeSize,
} from './ShapePainter';

const BAR_WIDTH = 58;
const BAR_HEIGHT = 7;

export class ActorView {
    readonly node: Node;

    private readonly body: Graphics;
    private readonly bars: Graphics;
    private readonly statusLabel: Label;
    private readonly archetype: string;
    private readonly team: RuntimeActor['team'];

    constructor(parent: Node, actor: RuntimeActor) {
        this.node = new Node(`Actor-${actor.id}`);
        this.node.setParent(parent);
        setNodeSize(this.node, 86, 108);
        this.archetype = actor.archetype;
        this.team = actor.team;

        const bodyNode = new Node('Body');
        bodyNode.setParent(this.node);
        setNodeSize(bodyNode, 80, 80);
        this.body = ensureGraphics(bodyNode);

        this.bars = ensureGraphics(this.node);
        this.statusLabel = createLabel(this.node, 'Name', actor.name, 13, '#f5fff5', 100, 20);
        this.statusLabel.node.setPosition(0, 41, 0);
        inheritLayerRecursively(this.node, parent.layer);
    }

    update(actor: RuntimeActor, focused: boolean, elapsedTime: number): void {
        this.node.active = actor.alive;
        if (!actor.alive) {
            return;
        }

        const bob = Math.sin(elapsedTime * 4 + actor.position.x * 0.02) * 2;
        this.node.setPosition(actor.position.x, actor.position.y + bob, 0);
        this.drawBody(actor.color);
        this.drawBars(actor, focused);

        const states: string[] = [actor.name];
        if (actor.stunRemaining > 0) {
            states.push('定身');
        } else if (actor.burnRemaining > 0) {
            states.push('灼烧');
        } else if (focused) {
            states.push('集火');
        }
        this.statusLabel.string = states.join(' · ');
        this.statusLabel.color = colorFromHex(focused ? '#ffdd74' : '#f5fff5');
    }

    private drawBody(tint: string): void {
        const graphics = this.body;
        graphics.clear();

        graphics.fillColor = colorFromHex('#10241d', 175);
        graphics.ellipse(0, -23, 31, 10);
        graphics.fill();

        const base = colorFromHex(tint);
        graphics.fillColor = base;

        if (this.archetype === 'flame') {
            graphics.moveTo(0, 20);
            graphics.lineTo(23, 0);
            graphics.lineTo(9, -20);
            graphics.lineTo(-13, -16);
            graphics.lineTo(-24, 4);
            graphics.close();
            graphics.fill();
            graphics.fillColor = colorFromHex('#ffe28a');
            graphics.circle(0, 1, 8);
            graphics.fill();
        } else if (this.archetype === 'crystal') {
            graphics.moveTo(0, 25);
            graphics.lineTo(24, 10);
            graphics.lineTo(25, -10);
            graphics.lineTo(0, -24);
            graphics.lineTo(-24, -8);
            graphics.lineTo(-20, 14);
            graphics.close();
            graphics.fill();
            graphics.strokeColor = colorFromHex('#d7fbff');
            graphics.lineWidth = 3;
            graphics.moveTo(-10, 15);
            graphics.lineTo(4, -13);
            graphics.stroke();
        } else if (this.archetype === 'archer') {
            graphics.circle(0, 5, 17);
            graphics.fill();
            graphics.moveTo(-19, 17);
            graphics.lineTo(0, 31);
            graphics.lineTo(19, 17);
            graphics.close();
            graphics.fill();
            graphics.strokeColor = colorFromHex('#ead4ee');
            graphics.lineWidth = 3;
            graphics.arc(0, 5, 25, -1.15, 1.15, false);
            graphics.stroke();
        } else if (this.archetype === 'warden') {
            graphics.roundRect(-26, -20, 52, 44, 12);
            graphics.fill();
            graphics.strokeColor = colorFromHex('#ffd0c4');
            graphics.lineWidth = 3;
            graphics.moveTo(-18, 5);
            graphics.lineTo(18, 5);
            graphics.stroke();
            graphics.moveTo(-18, -8);
            graphics.lineTo(18, -8);
            graphics.stroke();
        } else {
            graphics.ellipse(0, 1, this.archetype === 'moss' ? 25 : 22, 22);
            graphics.fill();
            graphics.fillColor = colorFromHex(this.team === 'ally' ? '#c7f8ad' : '#ffd2c8');
            graphics.circle(0, 7, 7);
            graphics.fill();
            graphics.strokeColor = colorFromHex('#e6fff0');
            graphics.lineWidth = 3;
            graphics.moveTo(-12, 22);
            graphics.lineTo(-19, 31);
            graphics.moveTo(12, 22);
            graphics.lineTo(19, 31);
            graphics.stroke();
        }

        if (this.team === 'ally') {
            graphics.strokeColor = new Color(190, 255, 212, 180);
        } else {
            graphics.strokeColor = new Color(255, 190, 170, 170);
        }
        graphics.lineWidth = 2;
        graphics.ellipse(0, 0, 30, 27);
        graphics.stroke();
    }

    private drawBars(actor: RuntimeActor, focused: boolean): void {
        const graphics = this.bars;
        graphics.clear();

        graphics.fillColor = colorFromHex('#18211e', 235);
        graphics.roundRect(-BAR_WIDTH / 2 - 2, 26, BAR_WIDTH + 4, BAR_HEIGHT + 4, 4);
        graphics.fill();

        graphics.fillColor = colorFromHex('#d35151');
        graphics.rect(-BAR_WIDTH / 2, 28, BAR_WIDTH * Math.max(0, actor.hp / actor.maxHp), BAR_HEIGHT);
        graphics.fill();

        if (actor.shield > 0) {
            graphics.fillColor = colorFromHex('#5cd6ef', 235);
            graphics.rect(
                -BAR_WIDTH / 2,
                33,
                BAR_WIDTH * Math.min(1, actor.shield / Math.max(1, actor.maxHp * 0.5)),
                3,
            );
            graphics.fill();
        }

        if (actor.team === 'ally') {
            graphics.strokeColor = colorFromHex('#d7ffe4');
        } else {
            graphics.strokeColor = colorFromHex('#ffd0c7');
        }
        graphics.lineWidth = 1;
        graphics.rect(-BAR_WIDTH / 2, 28, BAR_WIDTH, BAR_HEIGHT);
        graphics.stroke();

        if (focused) {
            graphics.fillColor = colorFromHex('#ff5d50');
            graphics.moveTo(-9, 51);
            graphics.lineTo(9, 51);
            graphics.lineTo(0, 39);
            graphics.close();
            graphics.fill();
        }
    }
}
