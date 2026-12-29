# V03-T03 返工后第二次独立只读审查

> 审查人：Codex_小肥鱼
>
> 审查日期：2026-12-04（Asia/Shanghai）
>
> Git 基线：HEAD `71a36f834a84e02b7619ea2be5f0441f4d8687d6`
>
> 结论：**仍需返工**。未发现 P0；首轮原始 3 个 P1 与 5 个 P2 的具体复现均已关闭，但最终快照仍有 3 个 P1 和 2 个 P2。

## 1. 快照变化说明

初次哈希核对时，7 个文件均与交接快照一致。审查过程中，`RunModifiers.ts` 和 `v03-build-diversity.test.ts` 因修复多实例 guard 冲突而变化；其余 5 个文件保持不变。发现变化后已重新读取受影响文件，并重新执行下列全部命令和探针。

| 文件 | 初始快照 | 最终快照 | 状态 |
|---|---|---|---|
| `RunTypes.ts` | `CB30ABDFCAAA71309B08F7C00215F460866A22652247D2996B095D2A3F8C5C77` | 同左 | 未变 |
| `SeededRandom.ts` | `5FA11CCAAEC5616022CE6F98ECCDF7F07D962FD9251EB3DD8ACAE75DC10A5C8B` | 同左 | 未变 |
| `V03Content.ts` | `0DE3E844DB817E504B24F377329CE92CBD58823D860F5EEB220FE1CD95BE22B2` | 同左 | 未变 |
| `RunModifiers.ts` | `6401EA6CCFD8E22FA66CB23B27026EFB778EFE54C3BB45CF5603EAB8DF9B4B8C` | `0C4EDD1912195735B8EA2885B26D01BE86E0FD1E2D274C095194FA004F2414C5` | 已更新并重读 |
| `RunSimulation.ts` | `C192F0BD1EE79C72BA10C0324D8DDD8D0FC063432B6F33A6D722DA12ACD314D1` | 同左 | 未变 |
| `v03-run.test.ts` | `E1AC5D24100CFD874E7580A9DB1D59828650FF1F453F14BFFDD93EF1E17D66AA` | 同左 | 未变 |
| `v03-build-diversity.test.ts` | `CC59748B2B8C7F408ED0CB704F08CE7D8E6CFC993D84383BD9D0D55F50023355` | `C72E68FE8B11C1BFDEDDE69AC7BC807650751CCEFAF9BE103C8FED081D7453C8` | 已更新并重读 |

变更范围经代码核对仅为：

- `RunModifiers.ts` 的 guard 索引从 `definitionId` 改为实例 `id`。
- `v03-build-diversity.test.ts` 增加多实例 `initial-shield` 的入口拒绝与独立预算断言。

## 2. 首轮问题关闭核对

| 首轮问题 | 状态 | 独立证据 |
|---|---|---|
| P1-01 非有限修正污染 ActorDefinition | **关闭** | `NaN` 构筑经 `startBattle()` 返回 `invalid-modifier`，`phase=battle-ready`，操作前后状态完全一致 |
| P1-02 outcome/telemetry/metrics 冲突与 telemetry-only 统计 | **原始反例关闭** | `victory` + `telemetry.outcome=defeat` 返回 `invalid-telemetry` 且状态不变；仅 telemetry 时统计正确得到伤害 500、护盾 30、规则触发 3 |
| P1-03 起始护盾参数与 origin/reward 共同路径 | **原始反例关闭** | origin 12/3 与 reward 20/5 生成两个独立实例，action、parameters、sourceIds 和 trace 均正确 |
| P2-01 空奖励池半终态 | **关闭** | 返回 `reward-pool-empty` 后为 `status=error / phase=run-error`，保留 1 条战斗历史，选择奖励和开始战斗均返回 `invalid-phase` |
| P2-02 内容对象污染 | **关闭** | 修改 getter 返回的构筑/奖励对象后，共享内容和新 Run 保持原值 |
| P2-03 构筑测试命名与证明范围 | **关闭** | 测试名已明确“实际触发留待战斗接入”，并补充精确 route tag、参数与 RuleSet 断言 |
| P2-04 RandomStream 退化为任意字符串 | **关闭** | 类型现仅为 `reward | encounter | battle | cosmetic`，并注明 encounter/cosmetic 当前未消费 |
| P2-05 guard 断点字段 | **关闭** | `BattleTelemetry` 与 `RuleTriggerDecision` 均含 last rule/depth；多实例 guard 冲突也在最终快照中修复 |

## 3. 最终快照仍存在的问题

### P0

未发现 P0。

### P1-01：有限但非法的修正下界仍可生成负数攻击/技能量

**位置：**

- `assets/scripts/core/run/RunModifiers.ts:75-136`：仅验证数值有限，起始护盾只额外拒绝负数；没有验证各 operation 的语义范围。
- `assets/scripts/core/run/RunModifiers.ts:180-193`：`add-attack` 直接使用调用方提供的 `minimum`。
- `assets/scripts/core/run/RunModifiers.ts:251-291`：`scale-skill-amount` 直接使用调用方提供的 `minimum`。
- `assets/scripts/core/run/RunModifiers.ts:422-457`：起始护盾 duration 不经过常规上限钳制。

**复现：** 构造合法 TypeScript 内容：

```text
add-attack: amount=-100, minimum=-10
scale-skill-amount: multiplier=-2, minimum=-10
```

`startBattle()` 返回 `ok=true`，实际 ActorDefinition：

```text
ally-flame.attack = -10
ally-moss.autoSkill.amount = -10
ally-moss.activeSkill.amount = -10
```

另用起始护盾 `duration=1000000000`，该值被原样写入 rule action，没有按现有 `MAX_STATUS_DURATION=30` 拒绝或钳制。

**预期：** 生命、攻击、攻击间隔、技能量、概率和持续时间必须在语义合法范围内；非法内容应在 ActorDefinition 生成前返回结构化错误。

**实际：** `Number.isFinite` 只排除了 NaN/Infinity，负的 minimum 和超大 duration 仍会污染 Loadout。

**影响：** 内容数据一旦填错，负数攻击、负技能量或近乎永久的起始护盾会进入战斗核心，造成反向伤害、异常治疗、状态永不结束等难以追踪的问题。该问题不依赖外部输入，属于 T03 的通用 Modifier 数据边界。

**修复标准：**

- 为每种 operation 定义并验证参数范围：
  - attack、skill amount、命中间隔和概率使用明确下限；
  - duration 使用 0 到当前状态时长上限；
  - `minimum <= maximum`。
- 对 operation 值和中间结果统一执行有限性、范围与钳制检查。
- 增加负有限 minimum、零值、超大 duration、超大但有限 accumulation 的测试，并断言 `RunSimulation.startBattle()` 保持 `battle-ready`。

**置信度：** 10/10。

### P1-02：遥测汇总和链深仍可越过规格上限，并让 JSON 状态产生 `null`

**位置：**

- `assets/scripts/core/run/RunSimulation.ts:176-199`：逐项检查数字，但累加结果没有再次验证。
- `assets/scripts/core/run/RunSimulation.ts:228-247`：只检查 `lastChainDepth <= maxObservedChainDepth`，未检查是否不超过 T03 的 4 层上限。
- `assets/scripts/core/run/RunSimulation.ts:619-621`：RunStatistics 直接累加有限 metrics，未验证累加后的有限性。

**复现 A：**

```text
statusAppliedCounts = { a: Number.MAX_VALUE, b: Number.MAX_VALUE }
```

两项各自都是有限数，但派生 `metrics.statusesApplied` 为 `Infinity`，状态 JSON 中变成 `null`。

**复现 B：** 连续两场均提供 `ruleTriggerCounts.r = Number.MAX_VALUE`。第二场后 `RunStatistics.totalRuleTriggers` 为 `Infinity`，状态 JSON 中变成 `null`。

**复现 C：** `maxObservedChainDepth=5, lastChainDepth=5` 被接受，尽管当前最大链深是 4；小数计数也未被拒绝。

**预期：** 遥测的每个输入、累加中间值和 RunStatistics 最终值都必须有限；计数和链深必须为整数；链深不得超过 4。

**实际：** 单值验证无法阻止聚合溢出，且缺少整数/最大链深校验。

**影响：** 一个有限但过大的计数即可让 RunState 在 JSON 克隆时由数值变成 `null`，破坏状态 schema；超限链深则掩盖规则预算失守。

**修复标准：**

- 对计数使用 `Number.isSafeInteger` 和明确上限。
- 每次累加后检查 `Number.isFinite` 和 `Number.isSafeInteger`，或把 totals 基于已校验的单场上限计算。
- 拒绝 `maxObservedChainDepth > RUN_RULE_MAX_CHAIN_DEPTH` 和 `lastChainDepth > 4`。
- 拒绝 `lastTriggeredRuleId === null && lastChainDepth > 0`，以及未知/空 rule ID。
- 增加最大有限值、两项求和高、RunStatistics 多场累加、深度 5 和小数计数测试。

**置信度：** 10/10。

### P1-03：`add-starting-shield` 忽略 actor selector，可能把单体/原型效果施加给全队

**位置：** `assets/scripts/core/run/RunModifiers.ts:422-457`

**复现：** 使用合法操作：

```text
kind: add-starting-shield
selector: { archetype: 'moss' }
amount: 12
duration: 3
```

实际返回：

- trace 只为 `ally-moss` 记录；
- RuleAction 仍为 `target: all-allies`；
- 规则中没有保留 `archetype=moss` 或目标 actor ID。

**预期：** selector 选择哪些单位，起始护盾就只作用于这些单位；或者明确拒绝该 operation 使用非全队 selector。

**实际：** `matchingActors` 只用于判断是否创建规则和记录 trace，实际 RuleAction 仍指向全体友军，trace 与战斗行为将不一致。

**影响：** 一旦内容使用 archetype 或更窄 selector，所有友军都会得到起始护盾，直接改变构筑平衡；这也让未来 BattleSimulation 无法仅依赖 RuleSet 正确执行。

**修复标准：**

- 在 `BattleRuleAction`/rule instance 中保留目标 actor ID 集合或结构化 selector。
- 若首片只允许全队起始护盾，则验证 selector 必须等价于 `{ team: 'ally' }`，拒绝 archetype/混合 selector，并写清原因。
- 增加 archetype-only selector 的执行目标断言，不能只比较 trace。

**置信度：** 10/10。

### P2-01：完全缺少 metrics/telemetry 的胜利仍被当成成功并伪造零遥测

**位置：** `assets/scripts/core/run/RunSimulation.ts:566-598`

**复现：** `resolveBattle({ outcome: 'victory' })` 成功，生成所有主统计为 0 的空遥测；大量状态机测试也使用这一路径。

**影响：** 正式接入时若忘记传入战斗遥测，Run 仍会显示成功并记录“零伤害、零触发”，导致错误验收。当前可作为测试便利，但没有显式“测试模式”。

**修复标准：** 明确二选一：

- 正式 `resolveBattle()` 要求至少 metrics 或 telemetry；
- 保留无遥测路径时，使用显式测试工厂/`allowSyntheticTelemetry`，并在记录中标明证据等级，正式 UI 路径禁止使用。

**置信度：** 9/10。

### P2-02：自动测试尚未覆盖最终发现的边界，且九项正式奖励没有逐项效果测试

**位置：**

- `tests/v03-build-diversity.test.ts:207-329` 覆盖非有限值，但没有负有限 minimum、selector 和不合理 duration。
- `tests/v03-run.test.ts:593-639` 覆盖 NaN/正 Infinity/负值，但没有聚合溢出、链深 5、小数计数、last rule ID 一致性。
- 奖励测试只覆盖 kindling 与规则激活，没有逐项验证九项 RewardDefinition 的 modifiers/ruleIds/required tags/maxStacks。

**影响：** 76/76 全绿仍无法阻止本报告的 P1；内容表发生静默错配时也缺少完整门禁。

**修复标准：**

- 增加 P1/P2 对应的最小反例测试。
- 以表驱动方式验证九项正式奖励的稳定 ID、路线 tags、maxStacks、modifier 或 ruleIds。
- 增加桥梁奖励通过 `RunSimulation.chooseReward()` 实际进入双路线并装配预算规则的测试。

**置信度：** 10/10。

## 4. 已独立执行的命令与结果

| 命令/探针 | 结果 |
|---|---|
| `npm test` | 退出码 0；**76/76 通过** |
| Creator 3.8.8 TypeScript `tsc --noEmit -p tsconfig.json` | 退出码 0，无诊断 |
| `git diff --check` | 退出码 0；仅既有 LF→CRLF 提示 |
| `cc` / `Math.random` / `Date.now` / timer / console 静态扫描 | `core/run/` 0 命中 |
| 非有限修正 | `invalid-modifier`；保持 `battle-ready`；不产生 ActorDefinition |
| telemetry outcome 冲突 | `invalid-telemetry`；状态不变；不写历史 |
| telemetry-only | 正确派生 metrics 与统计：伤害 500、护盾 30、规则触发 3 |
| 空奖励池 | `status=error / phase=run-error`；保留战斗历史；选择/开战被阻断 |
| 内容 getter 深拷贝 | 修改返回值后共享内容和下一 Run 不变 |
| 多实例 `initial-shield` guard | 实例 ID 可分别触发；definitionId 查询被拒绝；独立预算生效 |
| `.meta` | 5 个脚本与 `run/` 目录一一对应；6 个 UUID 全唯一 |

## 5. Seed 与 A/B 证据

### 固定 seed 三场回放

| seed | 三条 BattleSeed | 三场结束 |
|---|---|---|
| `42` | `2946378002 / 3629275388 / 2825717248` | `run-victory` |
| `20261204` | `2392602631 / 1447457470 / 61697286` | `run-victory` |
| `3735928559` | `1252169971 / 1361385946 / 3834499422` | `run-victory` |
| `987654321`（额外） | `1355412126 / 1690663866 / 1519615640` | `run-victory` |

每个 seed 的两次完整 Run 回放逐字段一致。

### 奖励 A/B

seed `987654321`、`origin-ember`：

```text
首战 offer:
reward-symbiosis-transmute
reward-ember-spread
reward-crystal-fracture
```

A/B 分别选择前两项后：

- 第二场 encounter 相同；
- BattleSeed 相同；
- enemyDefinitions 相同；
- 友军 ActorDefinition 相同；
- BattleRuleSet 不同。

这符合 `07` 的 A/B 对照定义：奖励选择改变后续构筑规则，不污染敌人和战斗 seed。

### 1000 × 3 抽样

在最终源码上执行 1000 个连续 seed × 3 个初始路线，共 3000 条首战到第二战奖励路径：

- 失败：0；
- 空 offer：0；
- 重复 offer：0；
- 首战不足两个当前路线选项：0；
- 第二战缺少交叉候选：0。

## 6. 规格覆盖矩阵

| 审查项 | 结论 | 证据/缺口 |
|---|---|---|
| RunState JSON、状态转换、终态 | 部分通过 | 正常路径、error/run-error、终态阻断通过；聚合溢出仍会产生 `null`，见 P1-02 |
| reward/battle seed 分离 | 通过 | 4 个 seed 可复现，A/B BattleSeed/敌人一致而 RuleSet 改变 |
| encounter/cosmetic 预留 | 通过 | 类型已收紧，固定遭遇和预留语义有注释 |
| 三路线 ActorDefinition | 通过 | 精确生命、攻击、技能量、间隔、概率和规则装配已测 |
| 奖励层数、前置、互斥、桥梁 | 部分通过 | 通用算法正确；正式九奖励和桥梁流程缺少逐项测试 |
| 修正顺序、复制与钳制 | 部分通过 | 顺序/复制/非有限值通过；负有限 minimum、duration 上限和 selector 未闭合 |
| 三套遭遇 | 通过 | 按 encounterIndex 选择；敌人数值/seed 稳定 |
| 规则预算与来源 | 部分通过 | 实例 guard、链深 4、每步 32、自触发和 last 信息通过；遥测允许深度 5 |
| 空池、失败、重复操作、重开 | 通过 | 状态和测试均覆盖 |
| `.meta` 与 Creator 兼容 | 通过当前静态门禁 | 5 个脚本与目录 meta 完整且唯一；tsc 0 |
| V0.2 回归 | 通过 | 原有 43 项仍全部通过 |
| 实际规则/UI | 未验证 | BattleSimulation 接入、浏览器三战流程和视觉验收不在 T03 |

## 7. 工作树边界

- 未修改 V0.1/V0.2 核心：`BattleSimulation.ts`、`BattleTypes.ts`、`BattleConfig.ts`、`BattleGame.ts` 均不在当前 diff。
- `AGENTS.md`、`PROJECT_CONTEXT.md` 未修改。
- `$null`、`.creator/asset-template/`、`settings/v2/packages/cocos-service.json` 仍是原有未跟踪项，未触碰。
- 工作树存在由其他 Agent 进行的 `docs/V0.3/01`、`06`、`07` 和 `tasks/current.md` 规格同步；内容与本次 error/telemetry 决策一致。按审查任务，我未修改这些文件；提交前应由 Luna 确认这些变更属于已授权团队改动。
- 5 个脚本 `.meta` 与 `run/` 目录 `.meta` 都在，UUID 唯一；返工没有新增脚本或伪造 meta。
- 本审查只新增本报告，未暂存、提交、推送、重置或清理。

## 8. 下一阶段判断

**暂不通过。**

返工只需收口以下三点：

1. 修正参数边界：拒绝/钳制负的 attack/skill minimum、负或超大 duration，并保证所有 operation 的语义范围。
2. 完善遥测聚合安全与结构一致性：safe integer/上限、累加后有限性、最大链深 4、last rule/depth 一致。
3. 保留并执行 `add-starting-shield` selector，或明确限制并拒绝非全队 selector。

同时补齐对应自动测试，再执行 `npm test`、tsc 和固定 seed/A-B 复核。这些修复闭合后，T03 可进入 T04；实际规则接入、UI、构建和视觉仍属于后续 T04/T05，不能被本轮纯逻辑通过代替。
