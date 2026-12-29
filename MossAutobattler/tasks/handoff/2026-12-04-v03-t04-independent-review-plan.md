# V03-T09 BattleRuleSet 接入独立对抗性审查计划

> **For agentic reviewers:** 本文件是冻结后执行的独立审查计划，不是开发实现说明。
> 执行时逐项勾选，并在最终审查报告中保存命令、快照、事件日志和失败证据。

**Goal:** 在 T09 冻结后独立证明 `BattleRuleSet` 已正确接入 `BattleSimulation`，
规则效果与来源可观察、状态刷新和死亡边界安全、空规则保持 V0.2 行为，并且不存在无限链、
随机泄漏或不可复核的测试自证。

**Architecture:** 审查使用三层证据：纯内容/规则集单元检查、固定夹具的
BattleSimulation 事件级集成探针、完整 Run 的多 seed 稳定性扫描。所有预期值来自
`docs/V0.3/05`、`06`、`07` 和已冻结稳定 ID，不从开发实现的常量或测试镜像反推。

**Tech Stack:** Node.js 22 `node:test`、TypeScript strip-types、Cocos Creator 3.8.8
内置 TypeScript 5.8.2、现有 `RunSimulation` / `BattleSimulation` 纯逻辑接口。

---

## 1. 审查基线与独立性

计划基于 Git `71715b94ecc075a66fe509d7bc65479453ee20b0`。本次预研只读取该提交中的：

- `docs/V0.3/05-first-slice-content.md`
- `docs/V0.3/06-battle-rule-interface.md`
- `docs/V0.3/07-first-slice-open-decisions.md`
- `tasks/handoff/2026-12-04-v03-first-slice-test-design.md`
- `assets/scripts/core/run/RunTypes.ts`
- `assets/scripts/core/run/SeededRandom.ts`
- `assets/scripts/core/run/V03Content.ts`
- `assets/scripts/core/run/RunModifiers.ts`
- `assets/scripts/core/run/RunSimulation.ts`
- 已提交的 V0.2 `BattleTypes.ts`、`BattleSimulation.ts` 和相关回归测试

当前正在修改的 `BattleTypes.ts`、`BattleSimulation.ts` 和新增规则测试不参与预研结论。
T09 冻结后必须重新从实际 diff、完整源码和冻结哈希开始，不能把本计划中的预期值当作开发结论。

### 1.1 不变量与稳定 ID

- Run 规则预算：`maxChainDepth=4`、`maxTriggersPerStep=32`。
- 规则实例使用稳定实例 ID；同一定义可有多个实例，每个实例独立预算。
- 规则触发必须可追溯到 origin、reward 或 cross 的稳定来源。
- 事件顺序、目标排序、状态周期和遥测不得依赖对象枚举顺序、本地化文本或 UI 状态。
- 战斗内不得出现 `Math.random`、`Date.now`、timer、`console.log` 驱动领域规则。
- 正式 Run 仍禁止 `allowSyntheticTelemetry`；真实战斗遥测通过 Run 结算。

固定 ID：

| 类型 | 稳定 ID |
|---|---|
| 初始规则 | `initial-shield` |
| 余烬扩散 | `ember-death-spread` |
| 热震 | `thermal-shock` / `cross-thermal-shock` |
| 余烬护壳 | `ember-shell` / `cross-ember-shell` |
| 破壳回响 | `shield-break-heal` / `reward-symbiosis-echo` |
| 晶壳爆裂 | `crystal-break` / `cross-crystal-break` |
| 霜裂 | `stun-break-damage` / `reward-crystal-fracture` |

## 2. 实现冻结包必须提供的语义

以下项目若在冻结包中没有明确规定或可观察字段，审查不能自行猜测，应作为规格/可审查性
缺口反馈 Luna：

1. **起始护盾倍率顺序：** `initial-shield` 的 8 点是最终护盾，还是继续经过
   `shieldReceivedMultiplier`。共生路线当前同时有 `+0.15` 和起始 8 点，必须明确
   预期实际值为 8 或 9.2。
2. **规则护盾倍率与 cap 顺序：** 规则生成护盾是否经过 shield multiplier；
   `ember-shell` 的 4 点 cap 是乘倍率前还是乘倍率后的上限。
3. **多来源灼烧归属：** 不同来源刷新为“高 DPS + 最长持续时间”时，DPS 和持续时间可能来自
   不同 actor。`ember-shell` 必须明确使用高 DPS 来源、最后施加来源，还是维护逐来源贡献。
4. **规则眩晕与晶脉修正：** 晶脉描述为“全部友军施加的眩晕 +0.25 秒”，但 T03 Modifier
   当前只修改 `area-stun` 主动技能时长。`crystal-break` 等规则产生的眩晕是否继承该修正必须冻结。
5. **护盾破碎原因：** 护盾被伤害耗尽和自然持续时间到期，是否都发出 `shield-broken`；
   回响与晶壳是否都按同一“>0→0”周期规则触发。
6. **无有效目标：** shield heal 没有“其他友军”、范围眩晕没有敌人时，规则是否仍计一次
   allowed trigger；必须固定 `ruleTriggerCounts` 和预算行为。
7. **距离边界：** 半径 80/70 是否包含目标 radius，边界点采用 `<=` 还是 `<`。
8. **链深起点：** 根事件规则使用 depth 0 还是 1；冻结实现必须与 guard 的 0..4
   可接受范围形成唯一解释。
9. **伤害管线：** 规则伤害、热震增伤、damage reduction、shield 吸收和 rule damage 遥测的先后顺序。
10. **同事件多规则顺序：** 稳定优先级、acquisition order、rule ID order 或事件队列 order
    只能选一个并记录；不得依赖对象键枚举。

冻结包还必须给出：

- 修改文件完整 SHA-256，包括 `BattleTypes.ts`、`BattleSimulation.ts`、规则测试、`package.json`、相关 `.meta`。
- 新规则入口的实际构造参数、事件读取方式、RuntimeActor 可观察状态和 telemetry 读取方式。
- `git diff` 基线及未跟踪/未授权文件清单。
- `npm test`、Creator tsc 和计划中的定向测试路径。

## 3. 独立观测模型

每条规则至少同时检查以下四类证据。只检查战斗胜负、截图或开发自报均不通过。

### 3.1 事件

事件日志需能以输入顺序保存：

```ts
type ReviewEvent = {
  type: string;
  ruleId?: string;
  definitionId?: string;
  sourceId?: string;
  targetId?: string;
  targetIds?: string[];
  amount?: number;
  status?: string;
  duration?: number;
  chainDepth?: number;
  budgetExhausted?: boolean;
};
```

实际字段名可在冻结后适配，但信息缺失视为 P1 可审查性缺陷。

### 3.2 RuntimeActor 状态

每个夹具保存操作前后快照：

```ts
type ActorObservation = {
  id: string;
  alive: boolean;
  hp: number;
  maxHp: number;
  shield: number;
  shieldDuration: number;
  shieldCycleId?: string | number;
  burnDps: number;
  burnRemaining: number;
  burnSourceId?: string;
  stunRemaining: number;
  stunCycleId?: string | number;
  targetId: string | null;
};
```

若实现改用等价结构，审查适配器只可改变读取方式，不可改变规格断言。

### 3.3 遥测

至少保存：

- `damageDealtByTeam` / `damageTakenByTeam`
- `healingByTeam`
- `shieldGainedByTeam`
- `statusAppliedCounts`
- `ruleTriggerCounts`
- `ruleDamageByRule`
- `ruleShieldByRule`
- `maxObservedChainDepth`
- `budgetExhaustedCount`
- `lastTriggeredRuleId`
- `lastChainDepth`

遥测必须由事件单次累计；原始事件求和、Actor 状态差值和 telemetry 三者要能相互解释。

### 3.4 Run 边界

实际 Telemetry 必须能通过正式 `RunSimulation.resolveBattle()`：

- `allowSyntheticTelemetry` 保持 false。
- 顶层 outcome 与 telemetry outcome 一致。
- metrics 若另行提供，必须与 telemetry 派生值一致。
- 重复提交不推进 Run。

## 4. T04-401..413 一一对应矩阵

| 审查 ID | 规格条目 | 夹具与刺激 | 事件断言 | 状态断言 | 遥测断言 |
|---|---|---|---|---|---|
| IR-401 | 余烬扩散 | 被灼烧敌人 A 死亡；A 周围放 3 个敌人，含 80 边界和目标 radius 边界；另放范围外敌人 | 仅 `actor-died` 资格满足时触发；最多两个目标；传播事件来源为 `ember-death-spread`；不因传播灼烧再次触发自身 | 两个目标基础伤害各 3；获得 1 秒/DPS 3 灼烧；范围外目标不变；死亡 A 只处理一次 | `ruleTriggerCounts['ember-death-spread']==1`；`ruleDamageByRule` 总伤害为 6；无额外自身的二阶触发 |
| IR-402 | 灼烧转护盾 | 灼烧来源友军对敌人造成多次小数灼烧伤害；0、0.999、1.000+ 秒窗口 | `damage-applied` 触发且 ruleId 为 `ember-shell`；source 是冻结的灼烧归属者；转化护盾不反造灼烧 | 每 actor 每 1 秒最多一次；20% 正确取整/浮点容差；单次最终值遵守冻结 cap=4；持续时间按规格 | `ruleShieldByRule['ember-shell']` 与 shield 增量一致；转化事件不增加灼烧应用次数 |
| IR-403 | 热震 | 同目标三组：仅灼烧、仅眩晕、同时灼烧+眩晕；相同基础伤害 | 仅双状态目标出现一次 `thermal-shock` amplify 事件；每 damage event 最多一次 | 双状态实际伤害为对照的 1.15 倍，浮点容差 `1e-9`；单状态无增伤 | 额外伤害计入正确 rule 来源，且不重复累计同一 damage event |
| IR-404 | 破壳回响 | 友军 A 护盾从 5 降到 0；B/C 血量比例不同，B 更低；另有 A 自身最低的分支 | A 的 shield cycle 结束产生一次 `shield-break-heal`；同周期重复破盾不触发 | 治疗最低生命比例的“其他”友军 8 点，不超过 maxHp；不治疗 A；无其他友军时不凭空增加目标 | `healingByTeam.ally==8`（有效目标时）；rule trigger 计数、来源和周期跳过原因正确 |
| IR-405 | 晶壳爆裂 | 友军护盾 >0→0；70 半径内外、边界与 5 个敌人 | `cross-crystal-break` 每周期最多一次；不为同一破盾链再次触发 | 半径内最多 4 个敌人眩晕 0.4 秒；不眩晕友军或范围外敌人；重复施加取 max remaining | `statusAppliedCounts.stun` 与目标数一致；rule id/source/chain depth 可追踪 |
| IR-406 | 霜裂 | 目标从无眩晕进入眩晕，期间多次刷新，归零后再次进入 | 每个 0→正数周期首次触发一次 `stun-break-damage`；刷新不触发新周期 | 每周期造成 6 点晶体伤害；新周期再 6 点；伤害不施加给友军或死亡目标 | `ruleDamageByRule['stun-break-damage']` 等于 6×周期数；不得超过预算 |
| IR-407 | 每步预算 | 同一步构造 >32 个合格触发，包含多个规则和多个实例 | allowed 触发最多 32；后续只记录拒绝/预算原因 | 已发生基础攻击、伤害、状态和死亡保留；不得因预算耗尽卡住 | `budgetExhaustedCount>0`、last rule/depth 与最后 allowed 触发一致；无 `Infinity` 上限 |
| IR-408 | 链深上限 | 构造能够由前序规则持续派生的事件链 | 根事件之后最多达到冻结的 depth 4；depth 超出后停止新增派生动作 | 基础战斗继续到正常结算；无溢出、栈溢出或永不结束 | `maxObservedChainDepth<=4`；last depth/rule 一致；预算耗尽原因可解释 |
| IR-409 | 来源统计 | 三路线分别完成一场，触发多个规则实例 | 每个规则事件含稳定 instance/definition/source；不得只记录泛化 `total` | 事件产生的伤害、治疗、护盾和状态应用到正确 actor | 事件逐项求和等于 telemetry；ruleTrigger/ruleDamage/ruleShield 的 key 集合与 allowed 事件一致 |
| IR-410 | 灼烧刷新 | 已有不同来源 A/B，分别施加较高 DPS/较短时长与较低 DPS/较长时长；同来源重复；永久 modifier 已先应用 | `status-applied` 明确 started-new/refreshed/ignored；不得把刷新误报为新 onset | 不同来源 DPS 取高、duration 取最大；同来源 DPS 不变、duration 取较长；来源归属符合冻结决策 | 状态应用计数和转换护盾来源可解释；无无限叠加层数 |
| IR-411 | 眩晕刷新 | 2 秒眩晕剩余中施加 0.5 秒和 3 秒；等待归零后再施加 | 只有 0→正数开启新周期；刷新不触发周期规则 | remaining 取 max，不简单相加；归零后再次施加产生新 cycle ID | 霜裂规则次数与周期数一致；刷新没有额外 6 点伤害 |
| IR-412 | 护盾刷新 | shield=5,duration=2 时再加 3,duration=5；降到 0 后再加 10 | 获得护盾事件记录“累加/新周期/刷新”；>0→0 结束周期，仅下一次从 0 获得开启新周期 | shield 变为 8，duration 取 5；破盾规则每周期至多一次；新周期可再次触发 | shield 总量、周期跳过和 ruleShieldByRule 相加一致 |
| IR-413 | 空规则 V0.2 等价 | 同一基础 3v3、同 seed、同固定 dt 序列；一个无规则入口，一个 V0.2 基线路径 | 事件类型、actor/target 顺序、伤害/状态/death/outcome 序列一致；无规则字段污染 | 每个采样步位置、hp、shield、burn、stun、cooldown、alive、targetId 一致 | rule counts/damage/shield/depth/budget 全为 0/空；outcome 一致 |

## 5. 专项对抗矩阵

### 5.1 初始护盾与规则装配

| ID | 探针 | 预期 |
|---|---|---|
| IR-S01 | 共生起点，构造三名 ally 和三名 enemy | 所有存活 ally 在 battle-start 获得 `initial-shield`，enemy 为 0 |
| IR-S02 | 同时有 origin 与 reward 各一个 `initial-shield` 实例 | 两实例独立触发；amount/duration/source 各自正确；预算按 instance ID 独立 |
| IR-S03 | 起始护盾后把 duration 推进到 8 秒边界 | 护盾在且仅在周期结束时归零；破盾事件/周期计数符合冻结语义 |
| IR-S04 | 把 `shieldReceivedMultiplier` 设为 1.15 | 按冻结决策断言实际 8 或 9.2；不得出现实现与文档各说一套 |

### 5.2 死亡后动作阻断

| ID | 夹具 | 必须证明 |
|---|---|---|
| IR-D01 | 近战 attacker 的 maxHp=1，带 `stunOnHitChance=1`；target 带 `reflectMeleeChance=1` 且反弹伤害击杀 attacker | attacker 死亡后 target `stunRemaining===0`；无“攻击者死后仍施加眩晕” |
| IR-D02 | 一击击杀带 counter burn 的目标 | target 死亡后不再反施灼烧 |
| IR-D03 | 单位被灼烧致死且同一步 auto skill 冷却为 0 | 死亡后不释放 auto skill |
| IR-D04 | 同一 actor 在同一步多次受到致命效果 | `actor-died` 只发一次，`actor-died` 规则只进入一次 |
| IR-D05 | `actor-died` 规则动作造成新死亡 | 新死亡可以进入下一链层，但受 depth/budget/self-trigger 限制 |

### 5.3 稳定顺序与目标选择

| ID | 探针 | 预期 |
|---|---|---|
| IR-O01 | 同一 RuleSet 重复创建 100 次，规则/action 对象键顺序打乱但数组顺序与稳定 ID 相同 | 事件序列、目标顺序、telemetry 完全一致 |
| IR-O02 | 两个敌人与邻敌等距，另有两个最邻敌完全同距 | 按冻结的稳定 tie-breaker（优先 actor ID 或固定 actor order）选择；重复运行一致 |
| IR-O03 | 同一步同时出现 burn tick 死亡、shield break、stun expire | 采用冻结优先级；每个事件只处理一次；预算耗尽后剩余基础事件仍保留 |
| IR-O04 | 对规则输入 `Object.freeze` | BattleSimulation 不修改 RuleSet、actions、parameters 或 sourceIds |

### 5.4 原始规则集/非法数值

在隔离夹具中逐项注入以下非法输入，战斗不得进入 `ongoing` 或不得发出规则动作：

```text
NaN / Infinity / -Infinity 的 damage、heal、shield、duration、radius
负 damage、负 heal、负 shield、负 duration、负 radius
duration > 冻结状态时长上限
maxTargets 为负数、0、1.5 或超过实现声明上限
maxChainDepth 非安全整数或 >4
maxTriggersPerStep 非安全整数、<=0 或 >32
未知 event、未知 action kind、未知 target
重复的 rule instance ID
空 sourceIds
```

预期：

- 规则集在进入战斗前被拒绝并返回可定位文件/字段；或对规格明确允许的数值做记录型 clamp。
- 不允许 NaN/Infinity 写入 RuntimeActor 或 telemetry。
- 不允许负数伤害变成治疗、负持续时间变成永久、零 interval 形成死循环。
- 非法输入失败后不得留下部分状态、事件订阅或已推进时间。

### 5.5 预算耗尽后基础战斗继续

构造一个每步可产生大量合格派生事件的规则集，将全局预算固定为 32：

1. 单步产生 40 个候选事件。
2. 前 32 个按稳定顺序执行。
3. 第 33 个起停止新增“派生规则动作”。
4. 已取得的基础攻击、伤害、状态、dead flag 不回滚。
5. 后续 update 仍推进基础战斗，直到 victory/defeat/draw。
6. telemetry 记录耗尽次数、最后 allowed rule/depth，不能把拒绝事件计入 ruleTriggerCounts。

同时执行独立自触发和链深探针：

| ID | 输入 | 预期 |
|---|---|---|
| IR-B01 | 一个规则动作产生事件时把 `derivedFromRuleId` 标为自身 instance ID | `self-trigger-blocked`；不增加 ruleTriggerCounts、不消耗预算、不改变 last rule/depth |
| IR-B02 | 同一事件由 A 派生 B、B 再派生 C 的有限链 | `derivedFromRuleId` 保留真实来源；非自身规则可以进入下一层；每次允许触发记录正确 depth |
| IR-B03 | 分别传入 depth `0`、`1`、`4` | 在规则和全局上限允许时接受，记录相同整数 depth |
| IR-B04 | 传入 depth `1.5`、`NaN`、`Infinity`、`-1`、`5` | 拒绝为 `chain-depth-exceeded`；不消耗预算、不改变 last rule/depth |
| IR-B05 | 未知 instance ID 和已从 RuleSet 排除的 definition | 返回 `rule-not-active`，不能因 definition 同名而误触发 |

### 5.6 跨战斗状态清理

连续创建三场战斗，第一场强制留下：

- 灼烧来源和剩余时间
- 眩晕周期
- 护盾量、持续时间和周期 ID
- 规则预算计数、last rule/depth
- 冷却、目标引用和死亡 actor

第二场必须全部由新 Loadout/RuleSet 初始化；旧事件回调、旧 Battle 对象和旧 seed 不可写回新 Run。

## 6. Seed 与规模扫描

### 6.1 同 seed 精确回放

至少使用：

```text
42
20261204
3735928559
987654321
```

对每个 seed、每条路线各运行两次：

- 相同 Run seed、origin、奖励选择序列。
- 相同固定 dt=`1/30s`。
- 相同主动技能/集火输入。
- 完整事件数组、最终 Actor 快照、telemetry、RunState 必须逐字段一致。

不得通过 JSON 键顺序不同制造假差异；比较前使用稳定 canonicalization，同时保留原始事件顺序。

### 6.2 100 seeds × 3 origins

最小矩阵：

```text
runSeed = 0..99
origins = origin-ember, origin-symbiosis, origin-crystal
runs = 300
battles <= 900
dt = 1/30
```

每条路径：

1. 选择 origin。
2. 从实际 offer 选择固定合法策略；同时保存选择历史。
3. 使用真实 BattleSimulation 完成三场，设置硬上限例如 120 秒等价步数。
4. 每场把实际 telemetry 交回正式 RunSimulation。
5. 断言 outcome、事件、actor 状态和 telemetry 有限且一致。

失败条件：

- 无法结束或超过步数上限；
- NaN/Infinity/负数非法状态；
- depth >4、单步 allowed trigger >32；
- ruleTrigger/ruleDamage/ruleShield 与事件不一致；
- 死亡 actor 继续行动或成为新目标；
- 旧战斗状态进入下一场；
- 同 seed 结果不稳定。

若 300 条路径稳定，再执行 T04-906 的 1000 seeds × 3 路线扩展扫描；不得用 100 seeds
结果替代长期稳定性证据。

## 7. 冻结后实际执行顺序

### Task 1：冻结与源码审查

**Files:**

- Read: `assets/scripts/core/BattleTypes.ts`
- Read: `assets/scripts/core/BattleSimulation.ts`
- Read: `assets/scripts/core/run/*.ts`
- Read: T09 新增/修改测试与 `package.json`
- Create after review: `tasks/handoff/2026-12-04-v03-t09-review.md`

- [ ] 执行 `git rev-parse HEAD` 并核对 Luna 给出的冻结提交。
- [ ] 执行 `git status --short --branch`，确认未知文件未进入差异。
- [ ] 执行 `git diff --name-status 71715b9..HEAD` 与实际未提交 diff。
- [ ] 使用 `Get-FileHash -Algorithm SHA256` 核对交接给出的所有冻结文件。
- [ ] 先读 diff 和生产源码，再读开发报告。
- [ ] 审查完成后再次计算哈希；若变化，作废当时测试结果并重跑受影响探测。

### Task 2：静态契约与旧回归

- [ ] 运行 `npm test`，记录总数、失败、耗时和完整失败栈。
- [ ] 运行 Creator 内置 TypeScript：

```powershell
node D:\AI\CocosEditors\Creator\3.8.8\resources\app.asar.unpacked\node_modules\typescript\bin\tsc --noEmit -p tsconfig.json
```

- [ ] 运行 `git diff --check`。
- [ ] 扫描领域规则不得使用隐式随机/时间/日志驱动：

```powershell
rg -n "Math\.random|Date\.now|setTimeout|setInterval|console\." assets/scripts/core
```

- [ ] 检查现有 V0.1/V0.2 43 项仍通过。
- [ ] 检查新增测试真实导入生产模块，不复制规则实现作为 expected。

### Task 3：先运行开发测试，再运行独立探针

先从 `package.json` 与冻结 diff 找到实际规则测试文件名，再执行全部 V03 测试：

```powershell
$v03Tests = @(Get-ChildItem tests -Filter 'v03-*.test.ts' | Select-Object -ExpandProperty FullName)
node --no-warnings --experimental-strip-types --test @v03Tests
```

独立探针不写入仓库生产代码或现有测试。使用当前 shell 的 Node stdin：

```powershell
@'
import { BattleSimulation } from './assets/scripts/core/BattleSimulation.ts';
// 冻结后仅在此处适配构造、update、events 和 telemetry 读取。
// 使用本文件第 3-6 节固定夹具和预期断言。
'@ | node --no-warnings --experimental-strip-types --input-type=module
```

探针按以下顺序运行：

1. Empty RuleSet 对 V0.2 逐步快照。
2. `initial-shield`。
3. 死亡后动作阻断 D01-D05。
4. 灼烧/眩晕/护盾刷新。
5. `ember-death-spread`。
6. `thermal-shock`。
7. `ember-shell`。
8. `shield-break-heal`。
9. `crystal-break`。
10. `stun-break-damage`。
11. 同事件顺序与等距目标。
12. 非法数值和非法 RuleSet。
13. depth 4 与每步 32 次预算。
14. 固定 seed 回放。
15. 100 seeds × 3 origins。

每个探针立即输出：

```json
{
  "probe": "IR-403",
  "seed": 42,
  "setup": {},
  "events": [],
  "before": [],
  "after": [],
  "telemetry": {},
  "assertions": []
}
```

若探针失败，保存首个差异，而不是只保存最终 assert 文本。

### Task 4：真实 Run 接入

使用 `RunSimulation.startBattle()` 产出的真实 `RunBattleSetup`：

- 用正式 `BattleSimulation` 运行。
- 用实际事件生成 telemetry。
- 保持 `allowSyntheticTelemetry=false`。
- 把实际 telemetry 交回 `resolveBattle()`。
- 确认不同路线/交叉规则出现对应 rule contribution。
- 确认奖励选择 A/B 不改变 enemy/BattleSeed，但改变 RuleSet 和战斗行为。

### Task 5：Creator 与浏览器门禁

- [ ] T04-903：核对新 `assets/` 文件/目录 meta 和 UUID，无手写或 Missing Script。
- [ ] T04-904：按 Creator 3.8.8 Web Desktop 构建，新产物时间更新；保存外层退出码与内部 build task 日志。
- [ ] T04-905：在最新构建执行三场流程，保存 HTTP 200、Canvas、console/network 和截图。
- [ ] T04-907：连续至少 10 次 Run 采集帧时间、内存、节点和监听器趋势；与 V0.2 基线比较。
- [ ] T04-908：最终报告先列实际 diff、命令、seed、事件和 telemetry，再写结论。

## 8. 测试有效性反审计

审查必须主动寻找“测试全绿但无法证明行为”的情况：

1. 测试是否只断言最终胜负，没有规则 ID、事件、状态或 telemetry。
2. expected 常量是否直接引用生产常量或生产 helper，导致同错同过。
3. 是否只测试数据形状，没有运行真实 BattleSimulation。
4. 是否直接调用内部 helper 绕过事件派发、budget guard、死亡顺序和 telemetry 汇总。
5. 是否只验证一种状态组合，遗漏双状态、边界时间、重复刷新或新周期。
6. 测试是否自身重置不够，把前一 case 的 RuntimeActor 或 RuleSet 污染带入下一 case。
7. 浮点断言是否使用明确容差；禁止把任意 `<=` 宽限当成数值正确。
8. 是否存在测试名声称覆盖 P0，但实际没有对该分支做可失败断言。

## 9. 结论与门禁

### 不通过

- 任一 P0。
- P1 导致规格未实现、事件/状态不可追踪、无限链、跨场泄漏、die-then-act、
  空规则不再等价 V0.2、预算可绕过或真实 telemetry 无法提交 Run。
- 冻结哈希在测试期间变化且未重跑。

### 条件性可进入下一阶段

仅允许不改变核心玩法语义、错误码、遥测或安全边界的 P2；必须有文件/行号、复现、
影响、修复标准与 Luna 明确接受记录。

### 通过

必须同时满足：

- T04-401..413 均有独立可复核证据。
- 空 RuleSet 与 V0.2 基线逐步等价。
- 三条路线至少各有一个实际战斗独有贡献。
- 三组 cross rule 全部真实触发，而不只是 RuleSet 中存在。
- 固定 seed 精确回放一致。
- 100 seeds × 3 origins 扫描无 P0/P1。
- 非法数值和预算耗尽安全。
- `npm test`、Creator 3.8.8 tsc、`git diff --check` 通过。
- 审查期间源码哈希未变，或变化后全部受影响证据已重跑。

本计划只用于后续独立审查；不修改生产代码、现有测试、`.meta`、治理文件或未知项，
也不授权暂存、提交或推送。
