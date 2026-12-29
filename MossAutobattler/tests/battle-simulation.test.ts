import test from 'node:test';
import assert from 'node:assert/strict';

import {
    BattleSimulation,
    evaluateOutcome,
} from '../assets/scripts/core/BattleSimulation.ts';
import type {
    ActorDefinition,
    ActiveSkillDefinition,
    AutoSkillDefinition,
} from '../assets/scripts/core/BattleTypes.ts';

const TEAM_SHIELD: ActiveSkillDefinition = {
    id: 'team-shield',
    name: '生命壁垒',
    kind: 'team-shield',
    cooldown: 20,
    amount: 30,
    duration: 8,
};

const AREA_FIRE: ActiveSkillDefinition = {
    id: 'area-fire',
    name: '火山爆发',
    kind: 'area-damage',
    cooldown: 15,
    amount: 32,
    radius: 90,
    burnDps: 7,
    burnDuration: 2.5,
};

const AREA_STUN: ActiveSkillDefinition = {
    id: 'area-stun',
    name: '结晶牢笼',
    kind: 'area-stun',
    cooldown: 12,
    radius: 88,
    duration: 3,
};

const LOWEST_SHIELD: AutoSkillDefinition = {
    id: 'auto-shield',
    name: '自然庇护',
    kind: 'lowest-shield',
    cooldown: 0.1,
    amount: 20,
    duration: 4,
};

function actor(
    id: string,
    team: 'ally' | 'enemy',
    overrides: Partial<ActorDefinition> = {},
): ActorDefinition {
    return {
        id,
        team,
        name: id,
        archetype: team === 'ally' ? '苔灯兽' : '近战兵',
        role: '测试单位',
        maxHp: 100,
        attack: 10,
        attackRange: 40,
        attackInterval: 1,
        moveSpeed: 50,
        attackKind: 'melee',
        radius: 12,
        start: { x: 0, y: 0 },
        color: team === 'ally' ? '#72d49a' : '#e87565',
        ...overrides,
    };
}

test('初始化后保留场上双方全部单位', () => {
    const sim = new BattleSimulation([
        actor('ally-a', 'ally', { start: { x: -100, y: -80 } }),
        actor('ally-b', 'ally', { start: { x: 0, y: -80 } }),
        actor('ally-c', 'ally', { start: { x: 100, y: -80 } }),
        actor('enemy-a', 'enemy', { start: { x: -100, y: 80 } }),
        actor('enemy-b', 'enemy', { start: { x: 0, y: 80 } }),
        actor('enemy-c', 'enemy', { start: { x: 100, y: 80 } }),
    ]);

    assert.equal(sim.getLivingAllies().length, 3);
    assert.equal(sim.getLivingEnemies().length, 3);
});

test('没有集火时选择最近敌人', () => {
    const sim = new BattleSimulation([
        actor('ally', 'ally', { start: { x: 0, y: 0 } }),
        actor('near', 'enemy', { start: { x: 20, y: 0 } }),
        actor('far', 'enemy', { start: { x: 200, y: 0 } }),
    ]);

    sim.update(0);

    assert.equal(sim.getActor('ally')?.targetId, 'near');
});

test('集火目标优先于最近敌人', () => {
    const sim = new BattleSimulation([
        actor('ally', 'ally', { start: { x: 0, y: 0 } }),
        actor('near', 'enemy', { start: { x: 20, y: 0 } }),
        actor('focused', 'enemy', { start: { x: 200, y: 0 } }),
    ]);

    assert.equal(sim.setFocus('focused'), true);
    sim.update(0.01);

    assert.equal(sim.getActor('ally')?.targetId, 'focused');
});

test('无效阵营或不存在单位不能设为集火', () => {
    const sim = new BattleSimulation([
        actor('ally', 'ally'),
        actor('enemy', 'enemy', { start: { x: 100, y: 0 } }),
    ]);

    assert.equal(sim.setFocus('ally'), false);
    assert.equal(sim.setFocus('missing'), false);
    assert.equal(sim.getActor('ally')?.targetId === null || sim.getActor('ally')?.targetId === 'enemy', true);
});

test('目标在射程外时单位向目标移动', () => {
    const sim = new BattleSimulation([
        actor('ally', 'ally', { start: { x: 0, y: 0 }, moveSpeed: 100 }),
        actor('enemy', 'enemy', { start: { x: 300, y: 0 }, moveSpeed: 0 }),
    ]);

    const before = sim.getActor('ally')!.position.x;
    sim.update(0.5);
    const after = sim.getActor('ally')!.position.x;

    assert.ok(after > before);
});

test('护盾先吸收伤害再扣生命值', () => {
    const sim = new BattleSimulation([
        actor('ally', 'ally', {
            start: { x: 0, y: 0 },
            attack: 0,
            moveSpeed: 0,
            activeSkill: TEAM_SHIELD,
        }),
        actor('enemy', 'enemy', {
            start: { x: 30, y: 0 },
            attack: 12,
            attackInterval: 0.1,
            moveSpeed: 0,
        }),
    ]);

    sim.castActive('ally');
    sim.setPaused(false);
    sim.update(0.11);

    const ally = sim.getActor('ally')!;
    assert.equal(ally.shield, 18);
    assert.equal(ally.hp, 100);
});

test('主动技能进入冷却后不能重复释放', () => {
    const sim = new BattleSimulation([
        actor('ally', 'ally', { activeSkill: TEAM_SHIELD }),
        actor('enemy', 'enemy', { start: { x: 300, y: 0 } }),
    ]);

    const first = sim.castActive('ally');
    const second = sim.castActive('ally');

    assert.equal(first.ok, true);
    assert.equal(second.ok, false);
    assert.equal(sim.getActor('ally')?.activeCooldownRemaining, 20);
});

test('全队护盾为所有存活友军增加护盾', () => {
    const sim = new BattleSimulation([
        actor('ally-a', 'ally', { activeSkill: TEAM_SHIELD }),
        actor('ally-b', 'ally', { start: { x: 20, y: 0 } }),
        actor('enemy', 'enemy', { start: { x: 300, y: 0 } }),
    ]);

    sim.castActive('ally-a');

    assert.ok(sim.getActor('ally-a')!.shield >= 30);
    assert.ok(sim.getActor('ally-b')!.shield >= 30);
});

test('自动技能冷却结束后为血量比例最低的友军提供护盾', () => {
    const sim = new BattleSimulation([
        actor('ally-a', 'ally', { autoSkill: LOWEST_SHIELD }),
        actor('ally-b', 'ally', { start: { x: 20, y: 0 } }),
        actor('enemy', 'enemy', { start: { x: 300, y: 0 }, attack: 0 }),
    ]);
    sim.getActor('ally-b')!.hp = 20;

    sim.update(0.11);

    assert.ok(sim.getActor('ally-b')!.shield >= 20);
    assert.equal(sim.getActor('ally-a')!.shield, 0);
});

test('近战攻击焰尾兽会触发反击灼烧', () => {
    const sim = new BattleSimulation([
        actor('flame', 'ally', {
            passive: { counterBurnOnMelee: true },
            start: { x: 0, y: 0 },
        }),
        actor('melee', 'enemy', {
            start: { x: 30, y: 0 },
            attack: 5,
            attackInterval: 0.1,
        }),
    ]);

    sim.update(0.11);

    assert.ok(sim.getActor('melee')!.burnRemaining > 0);
});

test('宝石皮肤按百分比减少普通攻击伤害', () => {
    const sim = new BattleSimulation([
        actor('crystal', 'ally', {
            passive: { damageReduction: 0.5 },
            start: { x: 0, y: 0 },
            attack: 0,
        }),
        actor('melee', 'enemy', {
            start: { x: 30, y: 0 },
            attack: 10,
            attackInterval: 0.1,
        }),
    ]);

    sim.update(0.11);

    assert.equal(sim.getActor('crystal')!.hp, 95);
});

test('区域伤害命中范围内敌人并附加灼烧', () => {
    const sim = new BattleSimulation([
        actor('ally', 'ally', { activeSkill: AREA_FIRE }),
        actor('enemy-a', 'enemy', { maxHp: 100, start: { x: 50, y: 0 } }),
        actor('enemy-b', 'enemy', { maxHp: 100, start: { x: 190, y: 0 } }),
    ]);

    const before = sim.getActor('enemy-a')!.hp;
    const result = sim.castActive('ally', { x: 50, y: 0 });

    assert.equal(result.ok, true);
    assert.ok(sim.getActor('enemy-a')!.hp < before);
    assert.ok(sim.getActor('enemy-a')!.burnRemaining > 0);
    assert.equal(sim.getActor('enemy-b')!.hp, 100);
});

test('区域定身使范围内敌人停止移动', () => {
    const sim = new BattleSimulation([
        actor('ally', 'ally', { activeSkill: AREA_STUN, start: { x: 0, y: 0 } }),
        actor('enemy', 'enemy', {
            start: { x: 50, y: 0 },
            attack: 0,
            moveSpeed: 40,
        }),
    ]);

    sim.castActive('ally', { x: 50, y: 0 });
    const before = sim.getActor('enemy')!.position.x;
    sim.update(0.5);

    assert.equal(sim.getActor('enemy')!.position.x, before);
    assert.ok(sim.getActor('enemy')!.stunRemaining > 0);
});

test('暂停冻结移动、攻击与冷却，但主动技能仍可释放', () => {
    const sim = new BattleSimulation([
        actor('ally', 'ally', {
            start: { x: 0, y: 0 },
            activeSkill: TEAM_SHIELD,
        }),
        actor('enemy', 'enemy', { start: { x: 300, y: 0 }, moveSpeed: 0 }),
    ]);

    sim.setPaused(true);
    const before = sim.getActor('ally')!.position.x;
    sim.update(1);
    assert.equal(sim.getActor('ally')!.position.x, before);

    const cast = sim.castActive('ally');
    assert.equal(cast.ok, true);
    assert.equal(sim.getActor('ally')!.activeCooldownRemaining, 20);
});

test('暂停时可用预备单位替换当前血量最低的存活友军', () => {
    const reserve = actor('reserve', 'ally', {
        name: '预备苔灯兽',
        maxHp: 90,
        attack: 6,
    });
    const sim = new BattleSimulation([
        actor('ally-a', 'ally', { maxHp: 120, start: { x: -20, y: 0 } }),
        actor('ally-b', 'ally', { maxHp: 100, start: { x: 0, y: 0 } }),
        actor('enemy', 'enemy', { start: { x: 300, y: 0 } }),
    ]);
    sim.getActor('ally-b')!.hp = 10;

    assert.equal(sim.replaceLowestAlly(reserve), false);
    sim.setPaused(true);
    assert.equal(sim.replaceLowestAlly(reserve), true);
    assert.equal(sim.getActor('ally-b'), undefined);
    assert.equal(sim.getActor('reserve')?.team, 'ally');
});

test('战斗结果覆盖胜、负、平与空阵营', () => {
    assert.equal(evaluateOutcome(3, 0), 'victory');
    assert.equal(evaluateOutcome(0, 2), 'defeat');
    assert.equal(evaluateOutcome(0, 0), 'draw');

    const victory = new BattleSimulation([
        actor('ally', 'ally'),
    ]);
    victory.update(0);
    assert.equal(victory.getOutcome(), 'victory');

    const defeat = new BattleSimulation([
        actor('enemy', 'enemy'),
    ]);
    defeat.update(0);
    assert.equal(defeat.getOutcome(), 'defeat');
});
