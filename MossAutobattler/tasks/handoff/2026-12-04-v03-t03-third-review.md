# V03-T03 第三轮返工后最终独立只读审查

> 审查人：Codex_小肥鱼
>
> 审查日期：2026-12-04（Asia/Shanghai）
>
> Git 基线：HEAD `71a36f834a84e02b7619ea2be5f0441f4d8687d6`
>
> 结论：**通过，可进入 T04**。未发现 P0/P1；第二轮 3 个 P1 与 2 个 P2 的复现路径均已关闭。剩余问题是不阻断当前纯逻辑验收的 P2 硬化项和明确的 T04/T05 专项，不得用本轮通过代替实际规则接入、浏览器流程和视觉验收。

## 1. 最终快照与变化范围

第三次交接最初给出的冻结快照中，`RunTypes.ts` 为
`15A687EB590C48532564D12A7FB85E12932E737ACA55D54741FC594319EA24B1`，
`RunModifiers.ts` 为
`98E50161D63C0F170A6A40C11AEA1823FF248483450E67722F82DA0B40C76138`。
Luna 随后发来最终冻结消息，当前实际文件已切换为下表版本。

| 文件 | 最终 SHA-256 | 与最初第三次交接相比 |
|---|---|---|
| `assets/scripts/core/run/RunTypes.ts` | `1549B6D899013A66E027B74B46E4A53DC030FFA35E70ADE3D293474D30CAAF21` | 已更新并全文重读 |
| `assets/scripts/core/run/SeededRandom.ts` | `5FA11CCAAEC5616022CE6F98ECCDF7F07D962FD9251EB3DD8ACAE75DC10A5C8B` | 未变 |
| `assets/scripts/core/run/V03Content.ts` | `0DE3E844DB817E504B24F377329CE92CBD58823D860F5EEB220FE1CD95BE22B2` | 未变 |
| `assets/scripts/core/run/RunModifiers.ts` | `C3D813D0E56C67368BF0B06B3F7FB7B37048248DAE8C7AD192623D25BDF99B24` | 已更新并全文重读 |
| `assets/scripts/core/run/RunSimulation.ts` | `150EC7B68FA503BA5A05E10665477D806BBA87F0116BEE8440D92BC6F65F7E4C` | 未变 |
| `tests/v03-run.test.ts` | `8809827FBCB62894B987315E768B9ADB75652A8713FD47B6B35236D6CDB65CBF` | 未变 |
| `tests/v03-build-diversity.test.ts` | `1D136F6938F70D28ECF5859E668F8ED03A8F69BE233D862D353F1B2DE4C4D2E7` | 未变 |

变化范围可以可靠收敛到两个文件：`RunTypes.ts` 与 `RunModifiers.ts`；其余五个文件在第三次交接与最终冻结之间哈希一致。旧候选的完整内容没有作为独立基线留下，因此本文不虚构逐行 diff；两个受影响文件已从最终版本全文重读，第二轮全部失败探针和新增边界均在最终哈希上重新执行。

审查开始与结束均重新计算七个文件哈希，审查期间没有再次发生源代码变化。

## 2. 第二轮问题关闭证据

### P1-01：Modifier 参数、中间值和最终值边界

**状态：关闭。**

最终实现位于：

- `assets/scripts/core/run/RunModifiers.ts:73-198`
- `assets/scripts/core/run/RunModifiers.ts:200-256`
- `assets/scripts/core/run/RunModifiers.ts:258-500`

核验结果：

- `add-attack`、`scale-max-hp`、`scale-attack-interval` 和
  `scale-skill-amount` 的 minimum 有冻结业务上下界；负攻击 minimum、
  负技能 minimum 和高于技能量上限的 minimum 均被拒绝。
- `add-starting-shield` 的 amount、duration 和 selector 均在规则写入前校验。
- 所有操作先检查直接参数有限性；写入 ActorDefinition 前检查 before、after、
  minimum、maximum、计算中间值和钳制值。
- 生命使用整数检查并钳制到 `1..10,000,000`；攻击最终钳制到
  `1..10,000`；攻击间隔钳制到 `0.08..60`；技能量、灼烧、反伤、
  shield multiplier 和状态时长均使用明确上限。
- 负数或极大 `minimum`、duration 31、非全队起始护盾 selector 均经
  `RunSimulation.startBattle()` 返回 `invalid-modifier`；操作前后 state 完全一致，
  仍为 `battle-ready`，没有返回 ActorDefinition。
- 极大但有限的累计值被钳制到对应业务上限，没有 Infinity/NaN 写入 Loadout。

独立探针在最终快照上重新覆盖 4 个代表性非法输入，全部得到
`invalid-modifier`，状态不变。

### P1-02：遥测、链深和 RunStatistics 安全整数

**状态：关闭。**

最终实现位于：

- `assets/scripts/core/run/RunSimulation.ts:166-295`
- `assets/scripts/core/run/RunSimulation.ts:297-434`
- `assets/scripts/core/run/RunSimulation.ts:776-835`

核验结果：

- 计数、map 求和、链深和累计统计使用 `Number.isSafeInteger`。
- 每次 map 求和和 RunStatistics 累加后重复检查有限性、安全整数和累计上限。
- `maxObservedChainDepth` 与 `lastChainDepth` 均不得超过 4。
- `lastChainDepth` 不得大于 `maxObservedChainDepth`。
- `lastTriggeredRuleId=null` 时链深必须为 0；空字符串以及没有正触发计数的 rule ID
  均被拒绝。
- 两个 `Number.MAX_VALUE` 求和、小数计数、深度 5、last rule/depth 不一致和未知
  last rule 全部返回 `invalid-telemetry`，状态和历史均不变。
- 第一场把 `totalDamageDealt` 推到 `Number.MAX_SAFE_INTEGER` 后，第二场再加 1
  被拒绝；第二份历史不会写入，JSON state 不出现 `null` 冒充数字。

### P1-03：起始护盾 selector

**状态：关闭。**

最终实现明确采用首片最小方案：

- `assets/scripts/core/run/RunTypes.ts:79-86` 明确首片只支持全队友军 selector。
- `assets/scripts/core/run/RunModifiers.ts:181-197` 要求 selector 严格等价于
  `{ team: 'ally' }`，拒绝 archetype、混合 selector 和未知 selector 字段。
- `assets/scripts/core/run/RunModifiers.ts:512-571` 用 operation 的 amount/duration
  生成真实 rule action 和 parameters。
- rule 实例 ID 由 `definitionId + sourceId + modifierId` 构成，origin 与 reward
  得到两个独立实例。

独立探针生成：

```text
initial-shield:origin-shield-probe:mod-origin-shield
initial-shield:reward-shield-probe:mod-reward-shield
```

两实例参数分别为 `12/3` 与 `20/3`，来源分别正确。guard 按实例 `id` 可独立触发；
按 `definitionId` 调用被拒绝为 `rule-not-active`。

### 第二轮 P2-01：正式结算缺少 metrics/telemetry

**状态：关闭。**

`RunSimulationOptions.allowSyntheticTelemetry` 默认 false，正式实例未提供 metrics 或
telemetry 时，`resolveBattle()` 返回 `invalid-telemetry` 且 state 不变。只有显式传
`allowSyntheticTelemetry: true` 的测试实例才允许空遥测。

最终快照的独立探针结果：

```text
默认正式 Run 无证据: invalid-telemetry
显式测试 Run 无证据: reward-choice
```

### 第二轮 P2-02：正式奖励与桥梁的真实流程覆盖

**状态：关闭。**

- `tests/v03-run.test.ts:788-881` 对九项正式奖励的稳定 ID、路线 tag、最大层数、
  modifier ID、rule ID 和 required-route-any 做表驱动断言。
- `tests/v03-run.test.ts:884-965` 不是数据镜像：三个桥梁分别经过真实
  `chooseReward()`，路线 tag 合并后启动第二战，并在实际 `RunBattleSetup.rules`
  中验证 cross rule、来源、预算 4/32 和可执行参数。
- 通用前置、互斥、最大层数、空池、未知奖励和未提供奖励路径仍有独立测试。

## 3. P0/P1/P2

### P0

未发现 P0。

### P1

未发现 P1。

### P2-01：rule guard 接受小数链深

**位置：** `assets/scripts/core/run/RunModifiers.ts:752-756`

**复现：**

```text
createRuleTriggerGuard(loadout.rules)
guard.tryTrigger(rule.id, 1.5)
```

**预期：** chain depth 是离散层数，和 `BattleTelemetry.lastChainDepth` 一样应为非负安全整数。

**实际：** 当前 guard 返回 `allowed=true` 且记录 `lastChainDepth=1.5`；同样的值进入遥测会被
`RunSimulation.validateTelemetry()` 拒绝，形成 T03 guard 与 Run 输入契约不一致。

**影响：** 当前所有 T03 测试路径都只传整数，故不影响本轮纯逻辑结论；但 T04 战斗调度器
若把插值、计数器错误或浮点运算结果直接传入，规则动作可能先执行，最终结算才被拒绝。

**修复标准：** 在 guard 入口增加 `Number.isSafeInteger(chainDepth)`，并增加 1.5、NaN、
Infinity 和负值测试。该修复应在 T04 接入规则调度器之前完成。

### P2-02：通用异常 catch 可能遮蔽意外编程错误

**位置：**

- `assets/scripts/core/run/RunSimulation.ts:646-664`
- `assets/scripts/core/run/RunSimulation.ts:759-768`
- `assets/scripts/core/run/RunSimulation.ts:817-826`

**复现：** 当前有效 TypeScript 内容路径未复现错误结果；该问题只在传入绕过类型检查的损坏
content/input，或未来实现产生意外 TypeError 时可观察到。

**预期：** 已知内容错误和遥测输入错误保持结构化；未知编程错误不能被长期伪装成正常产品错误。

**实际：** 对外 API 会把非预期异常统一折叠成 `invalid-content` 或
`invalid-telemetry`。这有利于保持状态原子性，但可能降低开发和现场诊断精度。

**影响：** 非阻断。T03 当前没有外部输入入口，已知错误类型仍能稳定定位；T04 接入后应保证
日志/遥测保留原始异常类型和堆栈，不能只留下泛化错误码。

**修复标准：** 在 T04 集成层记录原始异常类型、消息和堆栈；对外返回值仍可保持稳定错误码。

## 4. 独立执行命令与结果

| 命令/探针 | 独立结果 |
|---|---|
| `npm test` | 退出码 0；**83/83 通过**，0 失败、0 跳过 |
| Creator 3.8.8 内置 TypeScript 5.8.2：`tsc --noEmit -p tsconfig.json` | 退出码 0，无诊断 |
| `git diff --check` | 退出码 0；仅既有 LF→CRLF 提示 |
| `core/run` 扫描 `cc`、`Math.random`、`Date.now`、timer、`console.*` | 0 命中 |
| `.meta` 一一对应 | 5 个 TS 脚本均有 TypeScript meta；连同目录共 6 个 UUID，全部唯一 |
| 非法 Modifier 探针 | 4/4 返回 `invalid-modifier`；state 不变 |
| 非法遥测探针 | 5/5 返回 `invalid-telemetry`；state 和历史不变 |
| 默认正式结算无证据 | 返回 `invalid-telemetry` |
| 显式测试模式无证据 | 允许进入下一状态，仅限测试实例 |
| 双实例 `initial-shield` guard | 按实例 ID 独立预算；definitionId 调用被拒绝 |
| 固定 seed 三场回放 | 4 个 seed × 2 次，结果逐字段一致 |
| 1000 seeds × 3 origins 完整路径 | 3000 条，9000 场转换，6000 次奖励选择，0 失败 |

## 5. Seed、A/B 与稳定性证据

### 固定 seed 三场回放

| seed | BattleSeed 1 / 2 / 3 | 终态 |
|---|---|---|
| `42` | `2946378002 / 3629275388 / 2825717248` | `run-victory` |
| `20261204` | `2392602631 / 1447457470 / 61697286` | `run-victory` |
| `3735928559` | `1252169971 / 1361385946 / 3834499422` | `run-victory` |
| `987654321`（额外） | `1355412126 / 1690663866 / 1519615640` | `run-victory` |

每个 seed 都由两个全新 `RunSimulation` 独立回放；三次 BattleSeed、三次遭遇载荷、
三场历史和最终 state 逐字段一致。

### 奖励 A/B

seed `987654321`、`origin-ember` 的第一份 offer：

```text
reward-symbiosis-transmute
reward-ember-spread
reward-crystal-fracture
```

同一 seed 的两个 Run 分别选择第一项和第二项后：

- 第二场 encounter 均为 `encounter-grove-2`；
- BattleSeed 均为 `1690663866`；
- 敌人 ActorDefinition 完全相同；
- 友军 ActorDefinition 也相同；
- BattleRuleSet 不同。

这证明奖励选择只改变构筑规则载荷，不污染 encounter、enemy 或 battle 随机流。

### 1000 seeds × 3 origins

以连续 seed `0..999` 覆盖余烬、共生、晶脉三条起点，每条路径完整执行：

1. 选择构筑起点；
2. 第一战开始与胜利；
3. 真实 offer 选择和状态推进；
4. 第二战开始与胜利；
5. 第二次真实选择；
6. 第三战开始与胜利；
7. 断言进入 `run-victory` 且历史正好三段。

汇总：

```text
完整路径: 3000
战斗状态转换: 9000
真实奖励选择: 6000
不同 offer 组合: 156
失败/空 offer/重复 offer: 0
```

## 6. 规格覆盖矩阵

| 规格项 | 结论 | 证据 |
|---|---|---|
| RunState 全程 JSON 可序列化 | 通过 | getter、action 返回和历史均经 JSON clone；非法输入不写入 Infinity/NaN |
| 状态转换、非法操作、终态不可逆 | 通过 | 构筑前开战、重复奖励、重复结算、失败后继续、第三战后继续均被阶段检查拒绝 |
| reward/battle/encounter/cosmetic 随机流分离 | 通过 | 类型联合收紧；奖励选择 A/B 不改变遭遇、敌人和 BattleSeed；预留流有明确注释 |
| derive/build seed 与选择历史 | 通过 | 相同选择序列完全复现；不同选择只改变 reward/构筑路径，BattleSeed 保持 A/B 可比 |
| 三路线真实 ActorDefinition 差异 | 通过 | 三条起点有精确生命、攻击、间隔、技能、概率、passive 和 RuleSet 断言 |
| 奖励前置、互斥、最大层数、钳制 | 通过 | 通用 eligibility、非法选择不推进和正式九奖励表测试 |
| 三座桥梁与跨路线规则 | 通过 | 三次真实 `chooseReward()` 后，在下场 setup 中验证双 tag、cross rule 和 4/32 预算 |
| 三套遭遇按 index 应用 | 通过 | 三个稳定 ID/敌人配置/BattleSeed 不同；奖励选择不污染敌人 |
| 修正是副本且顺序稳定 | 通过 | 基础 ACTIVE_ALLIES JSON 不变；origin 先于 reward，trace 顺序和 rule ready 有断言 |
| 触发预算 4/32 与来源可追踪 | 通过 | RuleSet 常量、rule 上限、实例 guard、last rule/depth 和预算耗尽原因均覆盖 |
| 空池、未知/未提供奖励、非法 outcome | 通过 | 结构化错误、error/run-error、历史保留和状态不变均有断言 |
| 第一/第二/第三场失败、重开 | 通过 | 三种失败位置均结束 Run；restart 清空构筑、历史、奖励和临时 seed |
| 跨战斗状态与 RNG 泄漏 | 通过 | 完整路径和 A/B 均验证命运、历史与下一战 seed/载荷边界 |
| `.meta` 与 Creator TypeScript | 通过当前静态门禁 | 6 个 UUID 唯一；Creator 3.8.8 内置 TS 5.8.2 退出码 0 |
| V0.2 回归 | 通过 | 原有 43 项测试全部通过，V0.2 核心文件不在 diff |
| BattleSimulation 实际规则触发 | 未覆盖 | 明确属于 T04；当前只证明 RuleSet 装配、预算和数据接口 |
| 浏览器三战、输入阻断和视觉 | 未覆盖 | 明确属于 T04/T05；本轮没有 UI 或构建验收证据 |

## 7. 工作树边界

本轮只读审查没有修改生产代码、测试、`.meta`、`AGENTS.md`、
`PROJECT_CONTEXT.md`、`tasks/current.md` 或资源，也没有暂存、提交、推送、重置或清理。

当前 Git 基线为 `71a36f834a84e02b7619ea2be5f0441f4d8687d6`。观察到的边界：

- V0.2 核心 `BattleSimulation.ts`、`BattleTypes.ts`、`BattleConfig.ts`、
  `BattleGame.ts` 不在 Git diff。
- tracked diff 为 `docs/V0.3/01`、`docs/V0.3/06`、`docs/V0.3/07`、
  `package.json`、`tasks/current.md`；其中 `package.json` 的 T03 测试入口属于本轮实现，
  其余文档/总表由其他 Agent 并行更新，提交时应由 Luna 确认授权归属。
- `assets/scripts/core/run/`、五个 `.meta`、`run.meta`、两份 V03 测试和三份既有
  T03 审查/返工记录仍为未跟踪文件。
- `$null`、`.creator/asset-template/`、
  `settings/v2/packages/cocos-service.json` 仍是归属不明的既有未跟踪项，本轮未触碰。

## 8. 进入 T04 的门禁

T03 可以进入 T04，但后续不能把本轮结果当作完整玩法验收。T04 至少还要完成：

1. 修复 guard 对非整数 chainDepth 的接受问题，并覆盖实际调度器调用。
2. 将 `RunBattleSetup.rules` 真正接入 `BattleSimulation`；本轮尚未证明灼烧扩散、破盾回响、
   起始护盾、过热增伤和眩晕破碎在实际战斗中触发。
3. 正式 UI/战斗流程必须保持 `allowSyntheticTelemetry=false`，以真实 metrics/telemetry
   驱动 Run 结算。
4. 验证规则触发预算耗尽后基础战斗继续、最终 Run 能正常结算且来源统计可解释。
5. 完成浏览器三场流程、选择幂等、空 offer、返回重开、窄屏可读性、Web Desktop 构建、
   控制台/网络检查和视觉验收。
6. 完成不同路线、不同 cross rule、不同 seed 的实际战斗差异、长时间扫描、帧和内存证据。

综上，T03 “Run + Reward + Modifier”纯逻辑层在本冻结快照上通过独立审查；未发现需要继续返工的
P0/P1。剩余 P2 和未覆盖项均不得在 T04/T05 中遗漏。
