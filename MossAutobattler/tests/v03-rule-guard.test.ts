import test from 'node:test';
import assert from 'node:assert/strict';

import { createRuleTriggerGuard } from '../assets/scripts/core/run/RunModifiers.ts';
import {
    RUN_RULE_MAX_CHAIN_DEPTH,
    RUN_RULE_MAX_TRIGGERS_PER_STEP,
} from '../assets/scripts/core/run/RunTypes.ts';
import type { BattleRuleSet } from '../assets/scripts/core/run/RunTypes.ts';

const RULE_SET: BattleRuleSet = {
    schemaVersion: 1,
    rules: [{
        id: 'rule-chain-depth-test',
        definitionId: 'rule-chain-depth-test',
        kind: 'initial-shield',
        event: 'battle-start',
        actions: [],
        maxChainDepth: RUN_RULE_MAX_CHAIN_DEPTH,
        maxTriggersPerStep: RUN_RULE_MAX_TRIGGERS_PER_STEP,
        parameters: {},
        sourceIds: ['test'],
    }],
    budget: {
        maxChainDepth: RUN_RULE_MAX_CHAIN_DEPTH,
        maxTriggersPerStep: RUN_RULE_MAX_TRIGGERS_PER_STEP,
    },
};

test('RuleTriggerGuard 只接受 0..4 的非负安全整数 chainDepth', () => {
    const guard = createRuleTriggerGuard(RULE_SET);

    for (const accepted of [0, 1, 4]) {
        guard.beginStep();
        const decision = guard.tryTrigger('rule-chain-depth-test', accepted);
        assert.equal(decision.allowed, true, `chainDepth=${accepted} 应被接受`);
        assert.equal(decision.chainDepth, accepted);
    }

    for (const rejected of [1.5, Number.POSITIVE_INFINITY, Number.NaN, -1]) {
        guard.beginStep();
        const decision = guard.tryTrigger('rule-chain-depth-test', rejected);
        assert.equal(
            decision.allowed,
            false,
            `chainDepth=${String(rejected)} 必须被拒绝`,
        );
        assert.equal(decision.reason, 'chain-depth-exceeded');
        assert.equal(decision.chainDepth, rejected);
    }
});
