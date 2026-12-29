# V0.3 战斗规则接入接口

> 生效日期：2026-12-04。本文约束首个纵向切片后续的战斗接入。V0.2 的 `BattleSimulation` 继续负责基础战斗；Run 构筑通过显式规则快照、事件和统计扩展，不允许在 `performAttack()` 或技能函数内按奖励 ID 逐项堆分支。

## 分层

```text
RunState / Rewards
  → resolveBattleRuleSet()
  → RunBattleSetup
       actorDefinitions
       battleSeed
       rules
  → BattleSimulation
       base combat
       rule triggers
  → BattleEvent[] + BattleTelemetry
  → RunBattleResult
  → RunSimulation
```

职责：

- `RunSimulation` 决定场次、可选奖励和 Run 阶段，不推进逐帧战斗。
- `resolveBattleRuleSet()` 将构筑种子和奖励转为纯数据规则快照。
- `BattleSimulation` 只理解通用触发点、条件、动作和预算，不理解奖励展示文案。
- `BattleGame` 负责把一次战斗结果回交 Run 控制器，且只能提交一次。

## 最小规则模型

```text
BattleRuleSet
  id
  sourceIds[]
  actorPolicies[]
  statusAmplifiers[]
  damagePolicies[]
  triggers[]
  maxChainDepth
  maxTriggersPerStep

RuleTrigger
  id
  event
  condition
  actions[]
  oncePerActorPerState?
  cooldown?

RuleAction
  kind
  targetSelector
  amount?
  duration?
  status?
  sourceRuleId
```

首片支持的最小 `event`：

- `attack-hit`
- `damage-applied`
- `status-applied`
- `status-expired`
- `shield-gained`
- `shield-broken`
- `actor-died`

首片支持的最小 `action`：

- 造成固定或基于倍率的伤害；
- 添加灼烧、眩晕或护盾；
- 治疗；
- 向有限目标传播状态；
- 修改一次伤害结果。

范围过大的通用脚本、任意表达式求值和嵌套回调不进入首片。

## 触发预算

- 默认最大链深度 4。
- 默认每个模拟步最多执行 32 次规则触发。
- 传播效果不再次触发自身来源规则。
- 护盾破碎、死亡和状态传播必须记录是否达到预算。
- 预算耗尽时停止新增派生触发，但基础战斗继续。
- 所有预算和来源必须出现在测试与遥测中。

这些默认值可在有性能/平衡证据后调整，但每一个新触发点都应测试有限终止。

## 与现有 BattleEvent 的兼容

扩展字段均为可选，不要求改动 V0.1/V0.2 的事件构造：

- `ruleId?: string`
- `originId?: string`
- `chainDepth?: number`
- `triggerCount?: number`
- `budgetExhausted?: boolean`

基础事件保持现有 `type` 和行为。规则产生的伤害、状态、护盾和死亡仍应发对应标准事件，使 `ActorView`、HUD、测试和日志无需另写一套表现通道。

## 战斗遥测

每次战斗至少收集：

```text
BattleTelemetry
  outcome
  elapsedTime
  damageDealtByTeam
  damageTakenByTeam
  healingByTeam
  shieldGainedByTeam
  statusAppliedCounts
  ruleTriggerCounts
  ruleDamageByRule
  ruleShieldByRule
  maxObservedChainDepth
  budgetExhaustedCount
```

- 数值只由战斗事件累计，不在多处重复统计。
- `BattleTelemetry` 是战斗结果的权威来源；若调用同时提供 metrics 与 telemetry，metrics 必须能从 telemetry 一致派生，冲突时拒绝提交。
- `telemetry.outcome` 必须与 Run 接收的顶层 outcome 一致；所有计数必须是非负有限数。
- `ruleTriggerCounts` 以稳定 rule/reward/origin ID 为键。
- Run 结算使用遥测解释构筑效果，不从 UI 文本反推。
- 同 seed、同规则、同输入的遥测必须一致。

## Run 战斗结果

`RunBattleResult` 至少包含：

- `battleIndex`
- `battleSeed`
- `outcome`
- `telemetry`
- `completedAtStep` 或等效确定性游标

`RunSimulation.completeBattle(result)` 必须：

1. 拒绝非进行中状态；
2. 拒绝场次索引不匹配；
3. 拒绝重复提交；
4. 仅在成功提交后推进奖励或失败状态；
5. 保存不可变的战斗摘要，不在后续场次复用可变战斗对象。

## 规则接入点

首个切片尽量只在已有结算点加入薄钩子：

1. 普通攻击命中后，在基础反击/眩晕等既有效果序列之外执行 `attack-hit` 规则。
2. `applyDamage()` 完成基础伤害后发出 `damage-applied`，规则可做有限追加。
3. 状态施加、过期和护盾变化在状态函数成功改变状态后发事件。
4. `applyDamage()` 首次令单位死亡时执行 `actor-died` 规则。
5. 所有派生动作递归进入同一规则调度器，但受链深度与每步预算限制。

不得：

- 在每个单位循环内散落奖励 ID 判断；
- 在视图层实现战斗数值效果；
- 用 `console.log` 代替遥测；
- 通过额外 `setTimeout`/Tween 驱动领域规则。

## 首个接入验收

- V0.1/V0.2 的 43 项测试继续通过。
- 基础行为在空 `BattleRuleSet` 下与 V0.2 结果一致。
- 任一规则触发均带稳定来源。
- 灼烧扩散、破盾治疗/眩晕等组合不产生无限链。
- 三条初始路线在固定 seed 下产生不同遥测，而不只是不同单位数值。
- 达到预算时战斗继续结束并记录 `budgetExhaustedCount`。
- 同一战斗结果重复提交不推进 Run。
