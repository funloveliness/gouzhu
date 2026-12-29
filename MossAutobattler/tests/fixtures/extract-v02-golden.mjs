import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('D:/AI/CocosEditors/Creator/3.8.8/resources/app.asar.unpacked/node_modules/typescript');
const COMMIT = '71715b9';
const ROOT = 'assets/scripts/';
const cache = new Map();

function source(path) {
    return execFileSync(
        'git',
        ['show', `${COMMIT}:${ROOT}${path}`],
        { encoding: 'utf8' },
    );
}

function load(path) {
    if (cache.has(path)) {
        return cache.get(path).exports;
    }
    const module = { exports: {} };
    cache.set(path, module);
    const code = ts.transpileModule(source(path), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
            esModuleInterop: true,
        },
    }).outputText;
    const localRequire = (specifier) => {
        const normalized = specifier.replace(/^\.\//, 'core/').replace(/^core\/run\//, 'core/');
        return load(`${normalized.replace(/\.ts$/, '')}.ts`);
    };
    new Function('require', 'exports', 'module', code)(
        localRequire,
        module.exports,
        module,
    );
    return module.exports;
}

function signature(event) {
    return {
        type: event.type,
        sourceId: event.sourceId,
        targetId: event.targetId,
        targetIds: event.targetIds,
        amount: event.amount,
        attackKind: event.attackKind,
        label: event.label,
        outcome: event.outcome,
        position: event.position,
        color: event.color,
        radius: event.radius,
    };
}

function definition(id, overrides = {}) {
    return {
        id,
        team: 'ally',
        name: id,
        archetype: 'test',
        role: 'test',
        maxHp: 100,
        attack: 0,
        attackRange: 100,
        attackInterval: 10,
        moveSpeed: 0,
        attackKind: 'melee',
        radius: 10,
        start: { x: 0, y: 0 },
        color: '#ffffff',
        ...overrides,
    };
}

const { BattleSimulation } = load('core/BattleSimulation.ts');
const config = load('config/BattleConfig.ts');

const teamShield = new BattleSimulation([
    definition('caster', {
        activeSkill: {
            id: 'shield',
            name: 'shield',
            kind: 'team-shield',
            cooldown: 10,
            amount: 10,
            duration: 5,
        },
    }),
    definition('ally-b', { start: { x: 20, y: 0 } }),
    definition('enemy', {
        team: 'enemy',
        start: { x: 300, y: 0 },
    }),
]);
const teamEvents = teamShield.castActive('caster').events.map(signature);

const autoShield = new BattleSimulation([
    definition('caster-auto', {
        autoSkill: {
            id: 'auto',
            name: 'auto',
            kind: 'lowest-shield',
            cooldown: 0.1,
            amount: 7,
            duration: 5,
        },
    }),
    definition('ally-b', { start: { x: 20, y: 0 } }),
    definition('enemy', {
        team: 'enemy',
        start: { x: 300, y: 0 },
    }),
]);
const autoEvents = autoShield.update(0.1).map(signature);

const areaStun = new BattleSimulation([
    definition('caster-stun', {
        activeSkill: {
            id: 'area-stun',
            name: '定身',
            kind: 'area-stun',
            cooldown: 10,
            radius: 80,
            duration: 2,
        },
    }),
    definition('enemy-stun', {
        team: 'enemy',
        start: { x: 40, y: 0 },
    }),
]);
const areaStunEvents = areaStun
    .castActive('caster-stun', { x: 40, y: 0 })
    .events
    .map(signature);

const battle = new BattleSimulation(
    config.ALL_BATTLE_DEFINITIONS,
    20261203,
    config.ARENA_BOUNDS,
);
const battleEvents = [];
while (battle.getOutcome() === 'ongoing') {
    battleEvents.push(...battle.update(1 / 30).map(signature));
}

const { BattleSimulation: CurrentBattleSimulation } = await import(
    new URL('../../assets/scripts/core/BattleSimulation.ts', import.meta.url)
);
const currentConfig = await import(
    new URL('../../assets/scripts/config/BattleConfig.ts', import.meta.url)
);
const currentBattle = new CurrentBattleSimulation(
    currentConfig.ALL_BATTLE_DEFINITIONS,
    20261203,
    currentConfig.ARENA_BOUNDS,
    {
        schemaVersion: 1,
        rules: [],
        budget: {
            maxChainDepth: 4,
            maxTriggersPerStep: 32,
        },
    },
);
const currentEvents = [];
while (currentBattle.getOutcome() === 'ongoing') {
    currentEvents.push(...currentBattle.update(1 / 30).map(signature));
}
let firstDifference = null;
for (let index = 0; index < Math.max(battleEvents.length, currentEvents.length); index += 1) {
    if (JSON.stringify(battleEvents[index]) !== JSON.stringify(currentEvents[index])) {
        firstDifference = {
            index,
            baseline: battleEvents[index],
            current: currentEvents[index],
            baselineContext: battleEvents.slice(Math.max(0, index - 3), index + 4),
            currentContext: currentEvents.slice(Math.max(0, index - 3), index + 4),
        };
        break;
    }
}

console.log(JSON.stringify({
    commit: COMMIT,
    teamShield: teamEvents,
    autoShield: autoEvents,
    areaStun: areaStunEvents,
    noRule3v3: {
        eventCount: battleEvents.length,
        outcome: battle.getOutcome(),
        signatureSha256: createHash('sha256')
            .update(JSON.stringify(battleEvents))
            .digest('hex'),
    },
    currentNoRule3v3: {
        eventCount: currentEvents.length,
        firstDifference,
    },
}, null, 2));
