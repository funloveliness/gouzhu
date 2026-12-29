import {
    SeededRandom,
    deriveSeed,
} from './SeededRandom.ts';
import type {
    RunMapConfig,
    RunMapNode,
    RunMapNodeKind,
    RunMapState,
    RunMapTemplate,
} from './RunTypes';

const REQUIRED_PATH_KINDS: readonly RunMapNodeKind[] = [
    'battle',
    'elite',
    'shop',
    'rest',
    'event',
    'boss',
];

export class InvalidRunSeedError extends Error {
    readonly code = 'invalid-run-seed';

    constructor(value: unknown) {
        super(`Run seed 必须是 0..4294967295 的安全整数，实际为 ${String(value)}`);
        this.name = 'InvalidRunSeedError';
    }
}

export function normalizeRunSeed(value: unknown): number {
    if (
        typeof value !== 'number'
        || !Number.isSafeInteger(value)
        || value < 0
        || value > 0xFFFFFFFF
    ) {
        throw new InvalidRunSeedError(value);
    }
    return value >>> 0;
}

function chooseTemplate(
    runSeed: number,
    config: RunMapConfig,
): RunMapTemplate {
    const valid = config.templates.filter((template) => (
        template.pathLength >= config.minPathLength
        && template.pathLength <= config.maxPathLength
        && template.baseKinds.length === template.pathLength
        && template.baseKinds[template.baseKinds.length - 1] === 'boss'
        && template.decisionLayers.length >= config.minBranchLayers
    ));
    if (valid.length === 0) {
        throw new Error('RunMap 配置没有合法模板');
    }
    const rng = new SeededRandom(deriveSeed(runSeed, 'map', 0, 'template'));
    return valid[rng.nextInt(0, valid.length)];
}

function decisionKinds(
    baseKind: RunMapNodeKind,
    rng: SeededRandom,
): RunMapNodeKind[] {
    if (baseKind === 'battle') {
        return rng.shuffle(['battle', 'elite'] as RunMapNodeKind[]);
    }
    if (baseKind === 'shop' || baseKind === 'rest' || baseKind === 'event') {
        return [baseKind, baseKind];
    }
    return [baseKind, 'battle'];
}

function contentIdForNode(
    runSeed: number,
    node: RunMapNode,
    config: RunMapConfig,
    usedContentIds: ReadonlySet<string>,
): Pick<RunMapNode, 'encounterId' | 'shopId' | 'restId' | 'eventId'> {
    const rng = new SeededRandom(
        deriveSeed(runSeed, 'node-content', node.layer, node.id),
    );
    if (node.kind === 'battle') {
        return {
            encounterId: rng.pick(config.encounterIds.battle),
        };
    }
    if (node.kind === 'elite') {
        return {
            encounterId: rng.pick(config.encounterIds.elite),
        };
    }
    if (node.kind === 'boss') {
        return {
            encounterId: config.encounterIds.boss,
        };
    }
    if (node.kind === 'shop') {
        const candidates = config.shopIds.filter((id) => !usedContentIds.has(id));
        return {
            shopId: rng.pick(candidates.length > 0 ? candidates : config.shopIds),
        };
    }
    if (node.kind === 'rest') {
        const candidates = config.restIds.filter((id) => !usedContentIds.has(id));
        return {
            restId: rng.pick(candidates.length > 0 ? candidates : config.restIds),
        };
    }
    const candidates = config.eventIds.filter((id) => !usedContentIds.has(id));
    return {
        eventId: rng.pick(candidates.length > 0 ? candidates : config.eventIds),
    };
}

function listPaths(nodesById: ReadonlyMap<string, RunMapNode>): string[][] {
    const starts = Array.from(nodesById.values())
        .filter((node) => node.layer === 0)
        .map((node) => node.id)
        .sort();
    const paths: string[][] = [];
    const walk = (nodeId: string, path: string[]): void => {
        const node = nodesById.get(nodeId);
        if (!node) {
            return;
        }
        const nextPath = [...path, nodeId];
        if (node.kind === 'boss') {
            paths.push(nextPath);
            return;
        }
        for (const nextId of [...node.nextNodeIds].sort()) {
            walk(nextId, nextPath);
        }
    };
    for (const start of starts) {
        walk(start, []);
    }
    return paths;
}

export function listRunMapPaths(map: RunMapState): string[][] {
    return listPaths(new Map(map.nodes.map((node) => [node.id, node])));
}

export function generateRunMap(
    runSeed: number,
    config: RunMapConfig,
): RunMapState {
    const normalizedSeed = normalizeRunSeed(runSeed);
    const template = chooseTemplate(normalizedSeed, config);
    const selectionRng = new SeededRandom(
        deriveSeed(normalizedSeed, 'map', 1, 'decisions'),
    );
    const decisionLayers = new Set(template.decisionLayers);
    const layers: RunMapNode[][] = [];

    for (let layer = 0; layer < template.pathLength; layer += 1) {
        const baseKind = template.baseKinds[layer];
        const kinds = decisionLayers.has(layer)
            ? decisionKinds(baseKind, selectionRng)
            : [baseKind];
        const usedContentIds = new Set<string>();
        const layerNodes = kinds.map((kind, slot) => {
            const id = `node-${layer + 1}-${slot + 1}`;
            const presentation = config.nodePresentation[kind];
            const node: RunMapNode = {
                id,
                layer,
                index: slot,
                kind,
                title: presentation.title,
                description: presentation.description,
                nextNodeIds: [],
            };
            const withContent = {
                ...node,
                ...contentIdForNode(
                    normalizedSeed,
                    node,
                    config,
                    usedContentIds,
                ),
            };
            const contentId = withContent.encounterId
                ?? withContent.shopId
                ?? withContent.restId
                ?? withContent.eventId;
            if (contentId) {
                usedContentIds.add(contentId);
            }
            return withContent;
        });
        layers.push(layerNodes);
    }

    for (let layer = 0; layer + 1 < layers.length; layer += 1) {
        const nextIds = layers[layer + 1].map((node) => node.id);
        for (const node of layers[layer]) {
            node.nextNodeIds = [...nextIds];
        }
    }

    const nodes: RunMapNode[] = [];
    for (const layer of layers) {
        nodes.push(...layer);
    }
    const boss = nodes.find((node) => node.kind === 'boss');
    if (!boss) {
        throw new Error('RunMap 模板缺少 Boss');
    }
    return {
        schemaVersion: 1,
        nodes,
        layerCount: template.pathLength,
        pathLength: template.pathLength,
        branchLayerCount: layers.filter((layer) => layer.length >= 2).length,
        bossNodeId: boss.id,
        visitedNodeIds: [],
        completedNodeIds: [],
        currentNodeId: null,
        availableNodeIds: layers[0].map((node) => node.id),
    };
}

export function validateRunMap(map: RunMapState): string[] {
    const issues: string[] = [];
    if (map.schemaVersion !== 1) {
        issues.push('schemaVersion must be 1');
    }
    if (!Array.isArray(map.nodes) || map.nodes.length === 0) {
        issues.push('nodes must be non-empty');
        return issues;
    }
    const ids = new Set<string>();
    const nodesById = new Map<string, RunMapNode>();
    for (const node of map.nodes) {
        if (ids.has(node.id)) {
            issues.push(`duplicate node id ${node.id}`);
        }
        ids.add(node.id);
        nodesById.set(node.id, node);
        if (!/^node-\d+-\d+$/.test(node.id)) {
            issues.push(`invalid node id ${node.id}`);
        }
        if (!Number.isSafeInteger(node.layer) || node.layer < 0) {
            issues.push(`invalid layer ${node.id}`);
        }
    }

    const layers = new Map<number, RunMapNode[]>();
    for (const node of map.nodes) {
        const layer = layers.get(node.layer) ?? [];
        layer.push(node);
        layers.set(node.layer, layer);
    }
    const sortedLayers = Array.from(layers.keys()).sort((left, right) => left - right);
    if (sortedLayers.length !== map.layerCount || map.layerCount !== map.pathLength) {
        issues.push('layer count does not match path length');
    }
    const decisionLayers = sortedLayers.filter(
        (layer) => (layers.get(layer)?.length ?? 0) >= 2,
    );
    if (decisionLayers.length < 3 || decisionLayers.length !== map.branchLayerCount) {
        issues.push('three decision layers required');
    }
    for (const layer of sortedLayers) {
        const count = layers.get(layer)?.length ?? 0;
        if (count < 1 || count > 3) {
            issues.push(`layer ${layer} size ${count} invalid`);
        }
    }

    const bossNodes = map.nodes.filter((node) => node.kind === 'boss');
    if (bossNodes.length !== 1) {
        issues.push('exactly one boss required');
    }
    if (bossNodes[0]?.id !== map.bossNodeId) {
        issues.push('bossNodeId does not identify the boss');
    }
    if (bossNodes[0]?.layer !== map.layerCount - 1) {
        issues.push('boss must be in final layer');
    }

    for (const node of map.nodes) {
        if (node.nextNodeIds.length === 0 && node.kind !== 'boss') {
            issues.push(`dead end ${node.id}`);
        }
        if (node.kind === 'boss' && node.nextNodeIds.length > 0) {
            issues.push(`boss has outgoing edge ${node.id}`);
        }
        const uniqueNext = new Set(node.nextNodeIds);
        if (uniqueNext.size !== node.nextNodeIds.length) {
            issues.push(`duplicate edge ${node.id}`);
        }
        for (const nextId of node.nextNodeIds) {
            const next = nodesById.get(nextId);
            if (!next) {
                issues.push(`missing edge ${node.id}->${nextId}`);
                continue;
            }
            if (next.layer !== node.layer + 1) {
                issues.push(`layer edge ${node.id}->${nextId}`);
            }
        }
    }

    const paths = listPaths(nodesById);
    const reachable = new Set<string>();
    const queue = map.nodes
        .filter((node) => node.layer === 0)
        .map((node) => node.id);
    while (queue.length > 0) {
        const nodeId = queue.shift()!;
        if (reachable.has(nodeId)) {
            continue;
        }
        reachable.add(nodeId);
        const node = nodesById.get(nodeId);
        for (const nextId of node?.nextNodeIds ?? []) {
            queue.push(nextId);
        }
    }
    for (const node of map.nodes) {
        if (!reachable.has(node.id)) {
            issues.push(`unreachable node ${node.id}`);
        }
    }
    if (paths.length === 0) {
        issues.push('no path to boss');
    }
    for (const path of paths) {
        if (path.length < 8 || path.length > 10 || path.length !== map.pathLength) {
            issues.push(`path length ${path.length} invalid`);
        }
        if (nodesById.get(path[path.length - 1])?.kind !== 'boss') {
            issues.push(`path does not end at boss: ${path.join('->')}`);
        }
        const kinds = new Set(path.map((nodeId) => nodesById.get(nodeId)?.kind));
        for (const required of REQUIRED_PATH_KINDS) {
            if (!kinds.has(required)) {
                issues.push(`path missing ${required}: ${path.join('->')}`);
            }
        }
        for (let index = 0; index + 2 < path.length; index += 1) {
            const window = path.slice(index, index + 3)
                .map((nodeId) => nodesById.get(nodeId)?.kind);
            if (window[0] === window[1] && window[1] === window[2]) {
                issues.push(`three consecutive ${window[0]}`);
            }
        }
    }
    return Array.from(new Set(issues));
}
