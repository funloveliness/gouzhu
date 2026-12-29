import {
    Color,
    Graphics,
    HorizontalTextAlignment,
    Label,
    Node,
    UITransform,
    VerticalTextAlignment,
} from 'cc';

export function colorFromHex(hex: string, alpha = 255): Color {
    const color = new Color(255, 255, 255, alpha);
    color.fromHEX(hex);
    color.a = alpha;
    return color;
}

export function setNodeSize(node: Node, width: number, height: number): UITransform {
    const transform = node.getComponent(UITransform) ?? node.addComponent(UITransform);
    transform.setContentSize(width, height);
    return transform;
}

export function ensureGraphics(node: Node): Graphics {
    return node.getComponent(Graphics) ?? node.addComponent(Graphics);
}

export function inheritLayerRecursively(node: Node, parentLayer: number): void {
    node.layer = parentLayer;
    for (const child of node.children) {
        inheritLayerRecursively(child, parentLayer);
    }
}

export function drawPanel(
    node: Node,
    width: number,
    height: number,
    fill: string,
    stroke = '#d9ead7',
    radius = 14,
): Graphics {
    setNodeSize(node, width, height);
    const graphics = ensureGraphics(node);
    graphics.clear();
    graphics.fillColor = colorFromHex(fill, 235);
    graphics.strokeColor = colorFromHex(stroke, 210);
    graphics.lineWidth = 2;
    graphics.roundRect(-width / 2, -height / 2, width, height, radius);
    graphics.fill();
    graphics.stroke();
    return graphics;
}

export function createLabel(
    parent: Node,
    name: string,
    text: string,
    fontSize: number,
    color: string,
    width: number,
    height: number,
): Label {
    const node = new Node(name);
    node.setParent(parent);
    node.layer = parent.layer;
    setNodeSize(node, width, height);

    const label = node.addComponent(Label);
    label.string = text;
    label.fontSize = fontSize;
    label.lineHeight = Math.round(fontSize * 1.25);
    label.color = colorFromHex(color);
    label.horizontalAlign = HorizontalTextAlignment.CENTER;
    label.verticalAlign = VerticalTextAlignment.CENTER;
    label.overflow = Label.Overflow.SHRINK;
    label.enableWrapText = true;
    return label;
}

export function paintButton(
    node: Node,
    width: number,
    height: number,
    fill: string,
    stroke: string,
): Graphics {
    return drawPanel(node, width, height, fill, stroke, 12);
}
