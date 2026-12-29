# V03-T09 第三轮返工后最终独立只读审查

> 审查人：Codex_小肥鱼
>
> 审查日期：2026-12-04（Asia/Shanghai）
>
> 规格基线：Git `71715b9`
>
> 冻结工作树父提交：`015be9bb8b8fdf9ef5a4d8400bdbeadedb8f9897`
>
> 结论：**仍需返工。** 未发现 P0；发现 1 个 P1、1 个 P2。

二次审查的 3 个 P1 中，base team/auto 护盾实量、depth5 skipped 回交均关闭；
`ruleEvents` 的 max/last/damage/shield 摘要已关闭，但 `budgetExhaustedCount`
仍未与 skipped traces 交叉绑定。area-stun P2 已关闭。

## 1. 冻结快照

交接给出的 11 个 SHA-256 在审查开始和结束完全一致：

| 文件 | SHA-256 | 结果 |
|---|---|---|
| `assets/scripts/core/BattleTypes.ts` | `7066505E49D71AC37CD491119F0EED3D2E4A636FAEB5645A44A896CE0B3853FF` | 一致 |
| `assets/scripts/core/BattleSimulation.ts` | `9633A486B4218118C93456DC211EF54771CE45D97460E0AC192F93BF80EDED63` | 一致 |
| `assets/scripts/core/BattleRuleRuntime.ts` | `DC10E9C5F9B899306E68E79715BA76117028202CD6638BDBE0D594E53A8B838A` | 一致 |
| `assets/scripts/core/BattleRuleRuntime.ts.meta` | `8D0F1CD7DBACD411B726B408EA43387D8B1B1E0941F6DC689B441D70AD2C67BA` | 一致 |
| `assets/scripts/core/run/RunTypes.ts` | `7C7C383B8E90A96074020BF783D1E4FDB095F439860AEA5A7E007FB0F39EEE22` | 一致 |
| `assets/scripts/core/run/RunSimulation.ts` | `179C1EB5BA477C35267801A74829C56A6028F0555092B9D1EA1EE923C193ADE8` | 一致 |
| `tests/v03-battle-rules.test.ts` | `91BAC7A45F88C575288B4A9EF3D5525E74E57CAA2CAD81F455CC194897CB276B` | 一致 |
| `tests/v03-run.test.ts` | `39EA7CBE5383B54E125F354949DA39A84E77A159748588F27FD7CCB5D08E5220` | 一致 |
| `tests/fixtures/extract-v02-golden.mjs` | `E6B66D916642AA85429BD896DAD2AC9F862375A5B56286D6B52B5AFC906B66BA` | 一致 |
| `tests/fixtures/V02BattleEventsGolden.ts` | `71AE991090B2873B89070A6D3987C83A7CD6985D719BB0B70D93600ACE2E93C1` | 一致 |
| `package.json` | `47E903B2199DE7736C1A8C5C0F4763AC65062C30FFF17EF7EB24DA2314B812F3` | 一致 |

## 2. 二次审查问题关闭矩阵

| 二次问题 | 结论 | 证据 |
|---|---|---|
| P1-01 base team/auto 实际护盾 telemetry | **关闭** | `actualAmounts` 逐目标累计；auto 9×0.5=4.5、team 11×(1/1.2/0.7)=31.9 均与 Actor 增量和 telemetry 一致；V0.2 单条群体事件不变 |
| P1-02 depth5 skipped 回交 | **关闭** | 真实派生链 victory 后，Run 接受并保存 depth5 `chain-depth-exceeded`；max/last 仍为4 |
| P1-03 max/last/damage/shield 摘要一致性 | **大部分关闭** | max、last、ruleDamage、ruleShield 冲突均原子拒绝且不修改输入；`budgetExhaustedCount` 仍见 P1-01 |
| P2-01 V0.2 area-stun label/golden | **关闭** | area-stun 基础事件恢复 `定身`；golden 增加 position/color/radius；generator `firstDifference=null` |

旧问题继续通过：死亡扩散圆心、damage-applied/shield-broken 不可复活、
duration=0、真实 depth0..4、code-unit 排序、空规则 V0.2 等价和反弹击杀后不再眩晕。

## 3. P1 问题

### P1-01：budgetExhaustedCount 未与预算 skipped traces 交叉校验

**位置：**

- `assets/scripts/core/BattleRuleRuntime.ts:1032-1038`：
  `chain-depth-exceeded` 与 `step-budget-exceeded` 每次都会使
  `budgetExhaustedCount += 1`。
- `assets/scripts/core/run/RunSimulation.ts:318-529`：
  `validateRuleEvents()` 派生 counts/max/last/damage/shield，但没有派生或比较 budget count。
- `assets/scripts/core/run/RunSimulation.ts:575-580`：
  `budgetExhaustedCount` 只做了非负安全整数校验。
- 测试辅助已经会从 ruleEvents 派生该值：
  `tests/v03-battle-rules.test.ts:249`，但非法摘要矩阵没有篡改该字段。

**复现 A：错误 budget=0**

```text
ruleTriggerCounts={}
maxObservedChainDepth=0
lastTriggeredRuleId=null
budgetExhaustedCount=0
ruleEvents=[
  { chainDepth:5, outcome:'skipped',
    skippedReason:'chain-depth-exceeded' }
]
```

**预期：** `invalid-telemetry`，Run 仍在 `battle-running`，不写历史。

**实际：** `ok=true`，进入 `reward-choice`，历史保存 budget=0。

**复现 B：错误 budget=999**

同样的唯一 depth5 skip，只把 `budgetExhaustedCount` 改为 999。

**预期：** 拒绝。

**实际：** 接受并保存 999。

**复现 C：不可能的 reason/depth 组合**

```text
skippedReason='chain-depth-exceeded'
chainDepth=2
budgetExhaustedCount=1
```

**预期：** 拒绝；chain-depth 超限只可能发生在 depth5。

**实际：** 接受并保存。

输入 telemetry 本身没有被改写，但错误摘要成功进入 RunState。

**影响：**

- 错误的预算耗尽统计可进入战斗历史、路线摘要和 UI。
- 不存在的预算耗尽或漏记耗尽都可能让 T04-407/T04-408 的验收数据失真。
- 这仍是原 P1“ruleEvents 顶层摘要严格自洽”的未闭合部分。

**修复标准：**

- 从 traces 计算：
  - `expectedBudgetCount = count(skippedReason ∈ {chain-depth-exceeded, step-budget-exceeded})`；
  - `chain-depth-exceeded` 必须恰好 `chainDepth=5`；
  - `step-budget-exceeded` 的 triggered/allowed depth 仍必须 0..4。
- `telemetry.budgetExhaustedCount` 必须严格等于 expectedBudgetCount。
- 校验函数继续只读，不修改输入。
- 增加 budget=0、budget=999、chain-depth depth2 和真实 T04-408 有效 case。

## 4. P2 问题

### P2-01：ActiveSkillDefinition.actualAmount 成为未使用字段

**位置：** `assets/scripts/core/BattleTypes.ts:33`

返工最终采用 `BattleEvent.actualAmounts` 保存逐目标实际护盾增量；
`ActiveSkillDefinition.actualAmount` 没有任何读取或写入路径。

**影响：** 这是公开类型中的误导性死字段。内容作者若设置它，不会改变事件或
telemetry；后续维护者也难以判断哪个 actual-amount 通道才是权威。

**修复标准：** 删除该字段，或明确记录并由真实代码路径使用；当前方案建议删除。

## 5. 实际执行命令与结果

| 命令/验证 | 结果 |
|---|---|
| `npm test` | 退出码 0；**119/119 通过** |
| `tests/v03-battle-rules.test.ts` | 退出码 0；**35/35 通过** |
| `tests/v03-run.test.ts` | 退出码 0；**28/28 通过** |
| Creator 3.8.8 TypeScript 5.8.2：`tsc --noEmit -p tsconfig.json` | 退出码 0 |
| `git diff --check` | 退出码 0；仅 LF→CRLF 提示 |
| golden generator | `commit=71715b9`；`firstDifference=null`；3v3 325 events |
| core 静态扫描 `Math.random/Date.now/timer/console/localeCompare` | 0 命中 |
| 冻结 SHA-256 | 审查前后 11/11 一致 |

## 6. 独立场景与规模回归

### 6.1 护盾实量

- 自定义 auto shield：`amount=9`, multiplier=0.5：
  - Actor shield=4.5；
  - telemetry=4.5；
  - 基础 event amount=9，`actualAmounts.auto=4.5`。
- 自定义 team shield：`amount=11`，三目标 multiplier=`1/1.2/0.7`：
  - Actor shields=`11/13.2/7.7`；
  - telemetry=31.9；
  - 仍为一条群体事件，targetIds 完整。
- 正式共生苔灯兽：实际与 telemetry 均增加 40.32。

### 6.2 链深与遥测

- 自定义两条交替 damage-applied 规则产生真实 depth 0..4。
- BattleSimulation victory，max/last=4，产生 depth5 skipped trace。
- Run 接受该真实 telemetry，并保存 depth5 skip。
- max、damage、last 三项矛盾摘要均被拒绝，RunState 不变，输入不变。
- budget 摘要矛盾仍被接受，见 P1-01。

### 6.3 固定 seed、100×3、完整 Run

- seed `42`、`20261204`、`3735928559`、`987654321` × 三路线，每项两次：
  - 12 对完整回放；
  - events、telemetry、Actor 快照逐字段一致。
- 另一批 seed `301..400` × 三路线：
  - 300/300 正常结束；
  - 最大步数 403；
  - 无卡局或非有限值。
- 30 Run / 90 battle：
  - seed `0xA3000000..0xA300001D`；
  - 奖励策略改选中间 offer；
  - 30 Run 全部 victory，90 场真实 telemetry 均回交成功。

### 6.4 七类规则、三 cross 与死亡阻断

聚焦测试 35/35 覆盖七类规则、duration0、golden、depth、摘要校验和规模矩阵。

独立 cross 探针：

```text
cross-thermal-shock: triggered=1, extra damage=1.5
cross-ember-shell: triggered=1, rule shield=4
cross-crystal-break: triggered=1, stun=0.4
```

反弹击杀探针：

```text
attacker.alive=false
reflector.stunRemaining=0
```

## 7. V0.2 Golden

Generator 输出与静态 golden 一致：

- team-shield：单条群体 event，targetIds=`caster, ally-b`，amount=10，label=`shield`；
- auto-shield：单条 event，targetIds=`caster-auto`，amount=7，label=`auto`；
- area-stun：label=`定身`，position、color、radius 均保留；
- 3v3：325 events、victory，`firstDifference=null`。

基础 area-stun 当前 label 为 `定身`；规则产生的眩晕仍为 `眩晕`。

## 8. 工作树边界与未验证项

审查期间冻结源码哈希未变化。未跟踪未知项仍为：

- `$null`
- `.creator/asset-template/`
- `settings/v2/packages/cocos-service.json`

本轮只新增本报告，未修改代码、测试、`.meta`、治理文件或未知项，未暂存、提交、
推送、重置或清理。

UI/`BattleGame` 接入、浏览器三场交互、视觉、Creator 外层发布构建退出码、FPS
和内存仍未获得最终 T09 快照证据；这些不属于本轮 P1 判断，也不能在后续阶段省略。

## 9. 最终判断

T09 的业务规则、状态周期、depth5 回交、护盾实量和 V0.2 golden 已达到可提交质量，
但以下两个文件级问题仍需收口后才能声明 T09 完全通过：

1. **P1：** RunSimulation 未把 `budgetExhaustedCount` 与预算 skipped traces 对齐。
2. **P2：** 删除未使用的 `ActiveSkillDefinition.actualAmount`。

完成这两项并复跑：

- `tests/v03-battle-rules.test.ts`
- `tests/v03-run.test.ts`
- `npm test`
- Creator tsc
- `git diff --check`
- golden generator

即可在哈希稳定前提下进入“可提交”结论。
