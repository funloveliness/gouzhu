// Generated from Git commit 71715b9 via tests/fixtures/extract-v02-golden.mjs.
// These values are intentionally independent from the current BattleSimulation.

export interface V02BaseEventSignature {
    type: string;
    sourceId?: string;
    targetId?: string;
    targetIds?: string[];
    amount?: number;
    attackKind?: string;
    label?: string;
    outcome?: string;
    position?: { x: number; y: number };
    color?: string;
    radius?: number;
}

export const V02_TEAM_SHIELD_GOLDEN: V02BaseEventSignature[] = [
    {
        type: 'skill',
        sourceId: 'caster',
        label: 'shield',
        position: { x: 0, y: 0 },
        color: '#ffffff',
    },
    {
        type: 'shield',
        sourceId: 'caster',
        targetIds: ['caster', 'ally-b'],
        amount: 10,
        label: 'shield',
        position: { x: 0, y: 0 },
    },
];

export const V02_AUTO_SHIELD_GOLDEN: V02BaseEventSignature[] = [
    {
        type: 'shield',
        sourceId: 'caster-auto',
        targetIds: ['caster-auto'],
        amount: 7,
        label: 'auto',
        position: { x: 0, y: 0 },
    },
];

export const V02_AREA_STUN_GOLDEN: V02BaseEventSignature[] = [
    {
        type: 'skill',
        sourceId: 'caster-stun',
        label: '定身',
        position: { x: 40, y: 0 },
        color: '#ffffff',
        radius: 80,
    },
    {
        type: 'status',
        sourceId: 'caster-stun',
        targetId: 'enemy-stun',
        label: '定身',
        position: { x: 40, y: 0 },
    },
];

export const V02_NO_RULE_3V3_GOLDEN = {
    eventCount: 325,
    outcome: 'victory',
    signatureSha256: 'd0fbdbc2c160e03f9f256a90850baf29739637eef2c16f6a987c870f43d36bf9',
} as const;
