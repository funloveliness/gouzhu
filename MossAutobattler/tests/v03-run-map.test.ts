import test from 'node:test';
import assert from 'node:assert/strict';

import {
    generateRunMap,
    InvalidRunSeedError,
    validateRunMap,
} from '../assets/scripts/core/run/RunMap.ts';
import { rollShopState } from '../assets/scripts/core/run/RunNodeResolver.ts';
import type {
    RewardDefinition,
    RunMapNode,
    RunMapNodeKind,
    RunMapState,
    RunShopDefinition,
} from '../assets/scripts/core/run/RunTypes.ts';
import {
    V03_CONTENT,
    V03_SHOPS,
} from '../assets/scripts/core/run/V03Content.ts';

const REQUIRED_KINDS: readonly RunMapNodeKind[] = [
    'battle',
    'elite',
    'shop',
    'rest',
    'event',
    'boss',
];

function pathsToBoss(map: RunMapState): string[][] {
    const nodes = new Map(map.nodes.map((node) => [node.id, node]));
    const starts = map.nodes
        .filter((node) => node.layer === 0)
        .map((node) => node.id);
    const paths: string[][] = [];
    const walk = (nodeId: string, path: string[]): void => {
        const node = nodes.get(nodeId);
        assert.ok(node, `missing map node ${nodeId}`);
        const nextPath = [...path, nodeId];
        if (node.kind === 'boss') {
            paths.push(nextPath);
            return;
        }
        assert.ok(node.nextNodeIds.length > 0, `dead end ${nodeId}`);
        for (const nextId of node.nextNodeIds) {
            walk(nextId, nextPath);
        }
    };
    for (const start of starts) {
        walk(start, []);
    }
    return paths;
}

function nodeContentSignature(node: RunMapState['nodes'][number]): string {
    return [
        node.kind,
        node.encounterId ?? node.shopId ?? node.restId ?? node.eventId ?? '',
    ].join(':');
}

function canonicalSuffixSignature(
    map: RunMapState,
    nodeId: string,
    memo: Map<string, string>,
): string {
    const cached = memo.get(nodeId);
    if (cached) {
        return cached;
    }
    const byId = new Map(map.nodes.map((node) => [node.id, node]));
    const node = byId.get(nodeId)!;
    const children = node.nextNodeIds
        .map((childId) => canonicalSuffixSignature(map, childId, memo))
        .sort()
        .join('|');
    const signature = `${nodeContentSignature(node)}[${children}]`;
    memo.set(nodeId, signature);
    return signature;
}

test('M1 固定 seed 地图满足节点、分支、Boss 与类型约束且可复现', () => {
    const first = generateRunMap(20261212, V03_CONTENT.map);
    const second = generateRunMap(20261212, V03_CONTENT.map);

    assert.deepEqual(first, second);
    assert.deepEqual(validateRunMap(first), []);
    assert.ok(first.pathLength >= 8 && first.pathLength <= 10);
    assert.equal(
        first.nodes.filter((node) => node.kind === 'boss').length,
        1,
    );
    assert.equal(first.bossNodeId, first.nodes.find((node) => node.kind === 'boss')?.id);

    assert.ok(first.branchLayerCount >= 3);

    const nodes = new Map(first.nodes.map((node) => [node.id, node]));
    const boss = nodes.get(first.bossNodeId);
    assert.ok(boss);
    assert.equal(boss!.layer, first.layerCount - 1);
    assert.deepEqual(boss!.nextNodeIds, []);

    const paths = pathsToBoss(first);
    assert.ok(paths.length >= 3);
    for (const path of paths) {
        assert.ok(path.length >= 8 && path.length <= 10);
        assert.equal(path.length, first.pathLength);
        assert.equal(nodes.get(path[path.length - 1])?.kind, 'boss');
        const pathKinds = new Set(path.map((nodeId) => nodes.get(nodeId)?.kind));
        for (const kind of REQUIRED_KINDS) {
            assert.ok(pathKinds.has(kind), `path missing ${kind}: ${path.join(' -> ')}`);
        }
        for (let index = 0; index + 2 < path.length; index += 1) {
            const kindsAtWindow = path.slice(index, index + 3)
                .map((nodeId) => nodes.get(nodeId)?.kind);
            assert.notDeepEqual(
                kindsAtWindow,
                [kindsAtWindow[0], kindsAtWindow[0], kindsAtWindow[0]],
                `three identical nodes on path ${path.join(' -> ')}`,
            );
        }
    }
});

test('M1 1000 seeds 地图扫描无死路、可达 Boss 且类型分布稳定', () => {
    const pathLengths = new Set<number>();
    const branchLayerCounts = new Set<number>();

    for (let seed = 0; seed < 1000; seed += 1) {
        const map = generateRunMap(seed, V03_CONTENT.map);
        assert.deepEqual(validateRunMap(map), [], `seed ${seed}`);
        pathLengths.add(map.pathLength);
        branchLayerCounts.add(map.branchLayerCount);

        const nodes = new Map(map.nodes.map((node) => [node.id, node]));
        const paths = pathsToBoss(map);
        assert.ok(paths.length > 0, `seed ${seed} no path to boss`);
        for (const path of paths) {
            assert.ok(path.length >= 8 && path.length <= 10, `seed ${seed} path ${path.length}`);
            assert.equal(path.length, map.pathLength);
            const kinds = new Set(path.map((nodeId) => nodes.get(nodeId)?.kind));
            for (const kind of REQUIRED_KINDS) {
                assert.ok(kinds.has(kind), `seed ${seed} path missing ${kind}`);
            }
            for (let index = 0; index + 2 < path.length; index += 1) {
                const window = path.slice(index, index + 3)
                    .map((nodeId) => nodes.get(nodeId)?.kind);
                assert.notDeepEqual(window, [window[0], window[0], window[0]]);
            }
        }
        const layerSizes = Array.from({ length: map.layerCount }, (_, layer) => (
            map.nodes.filter((node) => node.layer === layer).length
        ));
        assert.ok(layerSizes.filter((size) => size >= 2 && size <= 3).length >= 3);
        assert.ok(layerSizes.every((size) => size <= 3));
        for (let layer = 0; layer < map.layerCount; layer += 1) {
            const decisionNodes = map.nodes.filter((node) => node.layer === layer);
            if (decisionNodes.length < 2) {
                continue;
            }
            const contentSignatures = decisionNodes.map(nodeContentSignature);
            assert.equal(
                new Set(contentSignatures).size,
                contentSignatures.length,
                `seed ${seed} layer ${layer} duplicate content branches`,
            );
            const suffixSignatures = decisionNodes.map((node) => (
                canonicalSuffixSignature(map, node.id, new Map())
            ));
            assert.equal(
                new Set(suffixSignatures).size,
                suffixSignatures.length,
                `seed ${seed} layer ${layer} equivalent suffix branches`,
            );
        }
        for (const node of map.nodes) {
            if (node.kind === 'boss') {
                continue;
            }
            assert.ok(node.nextNodeIds.length > 0, `seed ${seed} ${node.id} dead end`);
            for (const nextId of node.nextNodeIds) {
                assert.ok(nodes.has(nextId), `seed ${seed} missing edge ${nextId}`);
                assert.equal(nodes.get(nextId)!.layer, node.layer + 1);
            }
        }
    }

    assert.deepEqual([...pathLengths].sort((left, right) => left - right), [8, 9, 10]);
    assert.ok([...branchLayerCounts].every((count) => count >= 3));
});

test('M1 地图校验拒绝重复 ID、跳层边、不可达非 Boss 和连续三同类', () => {
    const map = generateRunMap(7, V03_CONTENT.map);
    const duplicate = JSON.parse(JSON.stringify(map)) as RunMapState;
    duplicate.nodes.push({ ...duplicate.nodes[0] });
    assert.ok(validateRunMap(duplicate).some((issue) => issue.includes('duplicate')));

    const skippedLayer = JSON.parse(JSON.stringify(map)) as RunMapState;
    const branch = skippedLayer.nodes.find((node) => (
        node.kind !== 'boss' && node.nextNodeIds.length > 0
    ));
    assert.ok(branch);
    const boss = skippedLayer.nodes.find((node) => node.kind === 'boss');
    assert.ok(boss);
    branch!.nextNodeIds = [boss!.id];
    assert.ok(validateRunMap(skippedLayer).some((issue) => issue.includes('layer')));

    const orphan = JSON.parse(JSON.stringify(map)) as RunMapState;
    const nextLayer = orphan.nodes.filter((node) => node.layer === 2);
    assert.ok(nextLayer.length > 0);
    orphan.nodes.push({
        ...orphan.nodes.find((node) => node.layer === 1)!,
        id: 'node-2-99',
        index: 98,
        nextNodeIds: nextLayer.map((node) => node.id),
    });
    assert.ok(validateRunMap(orphan).some((issue) => issue.includes('unreachable')));

    const triple = JSON.parse(JSON.stringify(map)) as RunMapState;
    for (let layer = 0; layer + 2 < triple.layerCount; layer += 1) {
        for (const node of triple.nodes.filter((candidate) => candidate.layer === layer)) {
            node.kind = 'battle';
        }
    }
    assert.ok(validateRunMap(triple).some((issue) => issue.includes('three')));
});

test('M1 RunSeed 只接受 uint32 安全整数，非法值在地图生成前拒绝', () => {
    for (const seed of [0, 1, 0xFFFFFFFF]) {
        assert.doesNotThrow(() => generateRunMap(seed, V03_CONTENT.map));
    }
    for (const seed of [-1, 1.5, 0x100000000, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.throws(
            () => generateRunMap(seed, V03_CONTENT.map),
            (error) => (
                error instanceof InvalidRunSeedError
                && error.code === 'invalid-run-seed'
            ),
            String(seed),
        );
    }
});

test('M1 shop roll count uses eligible pool, min and max without overfill', () => {
    const node: RunMapNode = {
        id: 'node-test-shop',
        layer: 1,
        index: 0,
        kind: 'shop',
        title: 'shop',
        description: 'shop',
        nextNodeIds: [],
        shopId: V03_SHOPS[0].id,
    };
    const ranged: RunShopDefinition = {
        ...V03_SHOPS[0],
        minOffers: 3,
        maxOffers: 4,
    };
    const four: RewardDefinition[] = V03_CONTENT.rewards.slice(0, 4);
    assert.equal(rollShopState(42, node, ranged, four, 0).offers.length, 4);
    assert.equal(rollShopState(42, node, ranged, four.slice(0, 2), 0).offers.length, 2);

    const fixed: RunShopDefinition = {
        ...V03_SHOPS[0],
        minOffers: 4,
        maxOffers: 4,
    };
    assert.equal(rollShopState(42, node, fixed, four, 0).offers.length, 4);
    assert.equal(rollShopState(42, node, fixed, four, 1).offers.length, 4);
});
