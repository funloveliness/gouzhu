# V03-T09 返工后二次独立只读审查

> 审查人：Codex_小肥鱼
>
> 审查日期：2026-12-04（Asia/Shanghai）
>
> 规格基线：Git `71715b9`
>
> 冻结工作树父提交：`015be9bb8b8fdf9ef5a4d8400bdbeadedb8f9897`
>
> 结论：**仍需返工。** 未发现 P0；发现 3 个 P1 和 1 个 P2。

原审查的 4 个 P1 中，3 个已关闭，`ruleEvents` 只关闭逐字段校验；原 3 个 P2
均已关闭。二次审查发现护盾 telemetry、链深预算遥测与 Run 接入、ruleEvents
交叉字段自洽存在新的阻断问题。

## 1. 冻结快照

交接给出的 11 个 SHA-256 在审查开始和结束均完全一致：

| 文件 | SHA-256 | 结果 |
|---|---|---|
| `assets/scripts/core/BattleTypes.ts` | `9B4497E713E1FA1E4D99A3B4083E03DE2C9ADC4FE609E575130C7FB8B0688E82` | 一致 |
| `assets/scripts/core/BattleSimulation.ts` | `CFF88949C5413851318C606D020F4C6E1AEBEFD5938DEF2F42B3FC3E84F0C9C7` | 一致 |
| `assets/scripts/core/BattleRuleRuntime.ts` | `205BD7E55D4DBDEA75960AF9AD849529CE1646D1BA62B69C87171FBF5A202AB5` | 一致 |
| `assets/scripts/core/BattleRuleRuntime.ts.meta` | `8D0F1CD7DBACD411B726B408EA43387D8B1B1E0941F6DC689B441D70AD2C67BA` | 一致 |
| `assets/scripts/core/run/RunTypes.ts` | `7C7C383B8E90A96074020BF783D1E4FDB095F439860AEA5A7E007FB0F39EEE22` | 一致 |
| `assets/scripts/core/run/RunSimulation.ts` | `7464DF2324CCDEA95C874DB389697A7DC8E7199234E26E76246F053E774311EB` | 一致 |
| `tests/v03-battle-rules.test.ts` | `4456D552553C0677B0B2BBB8E3AB6436AAE06A3AA57ABC56DD7EF96C00348875` | 一致 |
| `tests/v03-run.test.ts` | `53FEE57CDB10650D6368CE61B027AC8B3B524671750EB3EDAD19AFBB355B1165` | 一致 |
| `tests/fixtures/extract-v02-golden.mjs` | `2AE949DD86C2ACCCB688873DD171937A977D918EF6E1161E8A7A3C0DF39A94B9` | 一致 |
| `tests/fixtures/V02BattleEventsGolden.ts` | `5469A9D01E59042220A608F0E9A0DE9BA6BECEA647858A14998453AE9D872361` | 一致 |
| `package.json` | `47E903B2199DE7736C1A8C5C0F4763AC65062C30FFF17EF7EB24DA2314B812F3` | 一致 |

## 2. 原问题关闭矩阵

| 原问题 | 结论 | 复审证据 |
|---|---|---|
| P1-01 死亡扩散圆心 | **关闭** | 击杀者 x=0、死亡敌人 x=100、候选敌人 x=180；候选 HP 20→17，规则触发 1；实现已改为 `triggerTarget ?? source` |
| P1-02 致命伤害复活 | **关闭** | `damage-applied` 与 `shield-broken` 两个 heal 反例均保持 holder `alive=false`、HP=0、death=1，heal trace=no-effective-target |
| P1-03 V0.2 独立 golden | **关闭** | 重新执行 generator，`firstDifference=null`；team-shield、auto-shield、3v3 均对齐冻结值 |
| P1-04 ruleEvents 全字段拒绝 | **部分关闭** | 非数组、NaN/Infinity、负贡献、depth5、未知 event/outcome/skip reason 均拒绝；交叉字段矛盾仍被接受，且合法 depth5 skipped 被拒绝 |
| P2-01 duration=0 护盾 | **关闭** | 规则护盾不再产生，triggerCounts 为空，只记录 no-effective-target |
| P2-02 depth 0..4 / depth5 | **BattleSimulation 内关闭** | 真实派生链覆盖 0..4 且记录 depth5 skip；RunSimulation 回交另见 P1-02 |
| P2-03 code-unit sorting | **关闭** | `byId` 已改为显式 `<`/`>`；非 ASCII、大小写混合测试通过 |

## 3. P1 问题

### P1-01：基础 team/auto shield 的实际护盾 telemetry 被低估

**位置：**

- `assets/scripts/core/BattleSimulation.ts:949-1004`
- `assets/scripts/core/BattleSimulation.ts:1073-1080`
- `assets/scripts/core/BattleTypes.ts:33`

为恢复 V0.2 群体事件，`executeAutoSkill()` 和 team-shield 基础事件重新使用
`autoSkill.amount` / `skill.amount` 原始值，而 `accumulateTelemetry()` 对 shield
事件也直接累加 `event.amount`。实际入盾量已经经过 `shieldReceivedMultiplier`，
但 telemetry 没有拿到该实际值。

**独立复现 A：**

```text
auto shield amount=7
target shieldReceivedMultiplier=2
```

实际：

```text
actor.shield = 14
telemetry.shieldGainedByTeam.ally = 7
```

**独立复现 B（正式共生 Loadout）：**

共生初始 telemetry 为 29.6。将苔灯兽自动技能冷却置 0 后：

- 苔灯兽实际护盾增加 `28.8 × 1.4 = 40.32`；
- `shieldGainedByTeam.ally` 只增加 `28.8`；
- 事件仍为 V0.2 的单条 `amount=28.8`、`targetIds=[ally-moss]`。

**预期：** 基础事件继续保留 V0.2 `amount` 契约，但 `shieldGainedByTeam` 必须记录
实际新增护盾 40.32。

**影响：**

- `RunBattleMetrics.shieldGained`
- `RunStatistics.totalShieldGained`
- T04-409 的 shield contribution
- 共生/余烬护壳路线的战斗摘要

都会被系统性低估，且低估程度随单位 multiplier 变化。当前 30 Run 回交测试未断言
护盾状态差值与 telemetry 相等，所以仍为 115/115。

**修复标准：**

- 为 base shield 事件增加“V0.2 显示 amount”和“telemetry 实际总量”分离通道；
- team-shield 必须支持不同目标有不同 multiplier 的实际总量；
- 保留既有 `targetIds`、`amount`、`label` 和事件数量；
- 增加 auto shield multiplier=2、team-shield 多目标不同 multiplier 两条断言；
- 断言 Actor shield 增量总和等于 `shieldGainedByTeam`。

### P1-02：BattleSimulation 的合法 depth5 预算 trace 会被 RunSimulation 拒绝

**位置：**

- `assets/scripts/core/BattleRuleRuntime.ts:1004-1021`
- `assets/scripts/core/run/RunSimulation.ts:373-381`
- 单独链深测试：`tests/v03-battle-rules.test.ts:790-829`

`recordSkip()` 按尝试执行的真实 depth 记录 skipped trace。达到上限时会产生
`chainDepth=5, skippedReason='chain-depth-exceeded'`。`validateRuleEvents()` 却要求
所有 entry（包括 skipped）的 `chainDepth` 都必须在 0..4。

**独立复现：**

使用 T04-408 的两条交替 `damage-applied` 规则，BattleSimulation：

- `outcome=victory`
- `maxObservedChainDepth=4`
- `lastChainDepth=4`
- 包含 depth5 的 `chain-depth-exceeded` skipped trace

将该真实 Telemetry 交给正式 `RunSimulation.resolveBattle()`：

```text
ok=false
code=invalid-telemetry
message=ruleEvents[18].chainDepth 必须是 0..4 的安全整数
```

**影响：** 一旦真实战斗触发链深预算，BattleSimulation 能正常结束，但结果无法回交
Run，整局会卡在 battle-running。这是 battle/runtime schema 的直接接口断裂。

**修复标准：**

- 区分“实际执行 depth”和“尝试派生 depth”；
- skipped `chain-depth-exceeded` 允许记录 depth5；triggered 仍严格 0..4；
- `maxObservedChainDepth` 继续保持最高 allowed depth=4；
- 新增 T04-408→RunSimulation 端到端测试，断言 Run 成功保存 depth5 skip。

### P1-03：ruleEvents 交叉字段矛盾仍被接受或被静默改写

**位置：**

- `assets/scripts/core/run/RunSimulation.ts:318-458`
- 最大深度静默改写：`RunSimulation.ts:440`
- `ruleDamageByRule` 只做数值记录校验：`RunSimulation.ts:496`
- last rule/depth 只做局部检查：`RunSimulation.ts:526-555`
- 当前非法用例：`tests/v03-battle-rules.test.ts:1503-1594`

当前校验能拒绝单个 trace 的 NaN、负数和未知枚举，但没有校验 trace 派生结果与顶层
摘要一致，而且会修改输入 telemetry。

**独立复现：**

1. 顶层 `maxObservedChainDepth=0`，唯一 triggered trace `chainDepth=4`：
   - 预期 `invalid-telemetry`；
   - 实际接受，并把存储值静默改为 4。
2. `ruleDamageByRule['trace-rule']=999`，唯一 trace `damage=1`：
   - 预期拒绝；
   - 实际接受并保存 999。
3. `lastTriggeredRuleId='trace-rule'`、`lastChainDepth=0`，唯一 triggered trace
   depth=4：
   - 预期拒绝；
   - 实际接受并保存 lastDepth=0。

**影响：** Telemetry 名义上是权威来源，但错误摘要可以进入 RunState，导致规则解释、
统计和 UI 归因互相矛盾；验证过程还修改调用方输入，不符合原子拒绝语义。

**修复标准：**

- 校验函数不得修改输入 telemetry；
- 从 traces 计算 max/last/rule damage/rule shield，并与顶层字段严格对比；
- `lastTriggeredRuleId` 与 `lastChainDepth` 必须对应最后一个 allowed trigger；
- 增加上述三类矛盾以及 skipped/triggered 混合顺序测试。

## 4. P2 问题

### P2-01：V0.2 active area-stun 的事件 label 被改变，golden 未覆盖

**位置：**

- 基线 `71715b9:assets/scripts/core/BattleSimulation.ts:565`：label=`定身`
- 当前 `assets/scripts/core/BattleSimulation.ts:797`：label=`眩晕`
- Golden 生成器仅覆盖 team-shield、auto-shield、3v3：
  `tests/fixtures/extract-v02-golden.mjs`

**独立复现：** 同一定义执行 `castActive(area-stun)`：

```text
V0.2 status event label = '定身'
当前 status event label = '眩晕'
```

状态数值仍正确，但基础事件行为已变化。现有 golden 没有 area-stun，因此未发现。

**修复标准：**

- 基础 area-stun 继续使用 V0.2 的 `定身` label；
- 规则产生的眩晕可使用规则事件 label/元数据；
- 将 active area-stun 加入独立 V0.2 golden；
- 建议 golden signature 同时保留 position/color/radius 中与行为有关的字段，
  避免只比较 type/amount 掩盖基础事件变化。

## 5. 实际执行命令与结果

| 命令/验证 | 结果 |
|---|---|
| `npm test` | 退出码 0；**115/115 通过** |
| `node ... --test tests/v03-battle-rules.test.ts` | 退出码 0；**31/31 通过** |
| Creator 3.8.8 TypeScript 5.8.2：`tsc --noEmit -p tsconfig.json` | 退出码 0，无诊断 |
| `git diff --check` | 退出码 0；仅 LF→CRLF 提示 |
| `node tests/fixtures/extract-v02-golden.mjs` | `commit=71715b9`、`firstDifference=null`、3v3 325 events |
| core 静态扫描 `Math.random/Date.now/timer/console/localeCompare` | 0 命中 |
| 冻结 SHA-256 | 审查前后 11/11 一致 |

Golden generator 输出：

```text
teamShield:
  shield targetIds=[caster, ally-b], amount=10, label=shield
autoShield:
  shield targetIds=[caster-auto], amount=7, label=auto
noRule3v3:
  eventCount=325, outcome=victory
currentNoRule3v3:
  firstDifference=null
```

## 6. 独立场景与回归矩阵

### 6.1 固定 seed 与规模扫描

使用正式 `resolveRunLoadout()` + `BattleSimulation`：

- 固定 seed：`42`、`20261204`、`3735928559`、`987654321`，另加 `0xA5A5A5A5`。
- 每个 seed × 三路线均运行两次。
- 共 15 组双回放；事件、Telemetry、状态快照逐字段一致。
- 另一批 seed `101..200` × 三路线：300/300 正常结束，0 卡局。
- 30 个 Run，seed `0xA1000000..0xA100001D`，改为选择最后一个 offer：
  - 30 Run 全部 victory；
  - 90 场真实 BattleSimulation Telemetry 回交 Run；
  - 0 失败。

### 6.2 规则与交叉

- 七类规则聚焦测试 31/31 通过。
- 三组正式 cross 独立触发：

```text
cross-thermal-shock: thermal-shock triggered=1, extra damage=1.5
cross-ember-shell: ember-shell triggered=1, rule shield=4
cross-crystal-break: crystal-break triggered=1, enemy stun=0.4
```

- 反弹击杀攻击者后：
  - attacker `alive=false`；
  - reflector `stunRemaining=0`。

### 6.3 新发现失败

| 场景 | 预期 | 实际 |
|---|---|---|
| auto shield amount7 × multiplier2 | actor shield +14，telemetry +14 | actor shield +14，telemetry +7 |
| 共生苔灯兽自动护盾 | actor shield +40.32，telemetry +40.32 | actor shield +40.32，telemetry +28.8 |
| depth5 budget trace 回交 Run | Run 接受并保存 skipped depth5 | `invalid-telemetry` |
| maxDepth=0 + trace depth4 | 拒绝 | 接受并静默改为4 |
| ruleDamageByRule=999 + trace damage1 | 拒绝 | 接受并保存999 |
| lastDepth=0 + 唯一 trace depth4 | 拒绝 | 接受并保存0 |
| V0.2 area-stun | label=`定身` | label=`眩晕` |

## 7. T04-401..413 当前覆盖

| 用例 | 结论 | 说明 |
|---|---|---|
| T04-401 | 通过 | 圆心、80 边界、双目标、自递归限制 |
| T04-402 | 通过 | 实际灼烧伤害、倍率/cap 顺序、每秒限制 |
| T04-403 | 通过 | 双状态热震、三伤害类型、规则伤害不二次放大 |
| T04-404 | 通过 | 最低其他友军、8 点、每盾周期一次 |
| T04-405 | 通过 | 70 边界、0.4 秒、最多目标、周期限制 |
| T04-406 | 通过 | 首次进入眩晕、6 点、刷新/新周期 |
| T04-407 | 通过 | 每步 32、稳定顺序、base combat 继续 |
| T04-408 | **部分失败** | BattleSimulation 通过；depth5 trace 被 Run 拒绝 |
| T04-409 | **部分失败** | damage/rule trace 一致；base shield telemetry 低估 |
| T04-410 | 通过 | 灼烧 source/DPS/duration 刷新 |
| T04-411 | 通过 | 眩晕 max 剩余和周期 |
| T04-412 | 通过 | 护盾叠加/周期；乘以 multiplier 后的 telemetry 另见 P1 |
| T04-413 | **部分通过** | team/auto/3v3 golden 通过；area-stun 事件 label 变化 |

## 8. 工作树边界与未验证项

审查期间冻结文件哈希未变化。未知未跟踪项仍为：

- `$null`
- `.creator/asset-template/`
- `settings/v2/packages/cocos-service.json`

本轮只新增本报告，未修改代码、测试、`.meta`、治理文件或未知项，未暂存、提交、
推送、重置或清理。

仍未取得本轮最终快照的 Creator 外层构建退出码、浏览器三场交互、视觉、FPS 和内存
回归；这些不能冒充 T09 纯逻辑证据，也不是本轮返工结论的主要依据。

## 9. 通过条件

返工后至少满足：

1. base team/auto shield 的 Actor 实际增量与 `shieldGainedByTeam` 一致，同时保留
   V0.2 事件，group split 仍为零；
2. depth5 `chain-depth-exceeded` skipped trace 可由 Run 正常接收；
3. `ruleEvents` max/last/ruleDamage/ruleShield 与顶层摘要一致，校验不修改输入；
4. area-stun 基础事件 label 恢复，并加入独立 golden；
5. 重新执行 31 项聚焦测试、115 项全量测试、tsc、diff-check、golden generator、
   固定 seed、100×3、30 Run/90 battle、三 cross 和反弹击杀回归；
6. 审查冻结哈希在复跑前后保持一致。
