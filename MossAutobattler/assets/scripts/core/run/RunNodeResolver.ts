import {
    SeededRandom,
    deriveSeed,
} from './SeededRandom.ts';
import type {
    RewardDefinition,
    RunError,
    RunEventState,
    RunMapNode,
    RunMapState,
    RunShopDefinition,
    RunShopState,
} from './RunTypes';

export interface RunMapSelectionResult {
    ok: boolean;
    map?: RunMapState;
    node?: RunMapNode;
    error?: RunError;
}

export function getRunMapNode(
    map: RunMapState,
    nodeId: string,
): RunMapNode | null {
    return map.nodes.find((node) => node.id === nodeId) ?? null;
}

export function selectRunMapNode(
    map: RunMapState,
    nodeId: string,
): RunMapSelectionResult {
    const node = getRunMapNode(map, nodeId);
    if (!node) {
        return {
            ok: false,
            error: { code: 'unknown-map-node', message: `未知地图节点：${nodeId}` },
        };
    }
    if (
        (
            map.currentNodeId !== null
            && map.completedNodeIds.indexOf(map.currentNodeId) === -1
        )
        || map.availableNodeIds.indexOf(nodeId) === -1
        || map.visitedNodeIds.indexOf(nodeId) >= 0
    ) {
        return {
            ok: false,
            error: {
                code: 'map-node-not-available',
                message: `节点当前不可进入：${nodeId}`,
            },
        };
    }
    return {
        ok: true,
        node,
        map: {
            ...map,
            nodes: map.nodes.map((entry) => ({
                ...entry,
                nextNodeIds: [...entry.nextNodeIds],
            })),
            visitedNodeIds: [...map.visitedNodeIds, nodeId],
            completedNodeIds: [...map.completedNodeIds],
            currentNodeId: nodeId,
            availableNodeIds: [],
        },
    };
}

export function completeCurrentRunMapNode(map: RunMapState): RunMapState {
    if (!map.currentNodeId) {
        return map;
    }
    const node = getRunMapNode(map, map.currentNodeId);
    if (!node || map.completedNodeIds.indexOf(node.id) >= 0) {
        return map;
    }
    return {
        ...map,
        nodes: map.nodes.map((entry) => ({
            ...entry,
            nextNodeIds: [...entry.nextNodeIds],
        })),
        visitedNodeIds: [...map.visitedNodeIds],
        completedNodeIds: [...map.completedNodeIds, node.id],
        availableNodeIds: node.kind === 'boss' ? [] : [...node.nextNodeIds],
    };
}

export function rollShopState(
    runSeed: number,
    node: RunMapNode,
    definition: RunShopDefinition,
    eligibleRewards: readonly RewardDefinition[],
    refreshOrdinal: number,
): RunShopState {
    const rng = new SeededRandom(
        deriveSeed(
            runSeed,
            refreshOrdinal === 0 ? 'shop' : 'shop-refresh',
            node.layer,
            `${node.id}|${refreshOrdinal}`,
        ),
    );
    const offerCount = Math.min(
        definition.maxOffers,
        eligibleRewards.length,
    );
    const selected = rng.sample(eligibleRewards, offerCount);
    return {
        shopId: definition.id,
        offers: selected.map((reward, index) => ({
            offerId: `${node.id}-shop-${refreshOrdinal}-${index}-${reward.id}`,
            rewardId: reward.id,
            price: definition.priceByRarity[reward.rarity],
        })),
        purchasedOfferIds: [],
        purchasedRewardIds: [],
        refreshCount: refreshOrdinal,
    };
}

export function createRunEventState(node: RunMapNode): RunEventState {
    if (!node.eventId) {
        throw new Error(`事件节点缺少 eventId：${node.id}`);
    }
    return {
        eventId: node.eventId,
        resolvedOptionId: null,
    };
}
