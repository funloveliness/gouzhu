# V03-T09 BattleRuleSet 接入交接

> 日期：2026-12-04（Asia/Shanghai）
> 分支：`codex/moss-autobattler-v0.1`
> 当前 HEAD：`015be9bb8b8fdf9ef5a4d8400bdbeadedb8f9897`
> 负责人：Codex_大肥鱼
> 状态：T09 最终收口完成、最终门禁通过、冻结待小肥鱼聚焦复核

任务开始时 Luna 给出的基线为 `e4938be`；实际开始实现时工作树 HEAD 已前进到
`015be9b`（T03 guard 聚焦复审相关提交）。本轮没有重置或改写这些提交，改动均
位于该 HEAD 之上且未提交。

## 1. 实现范围

新增战斗规则运行时：

- `assets/scripts/core/BattleRuleRuntime.ts`
- `assets/scripts/core/BattleRuleRuntime.ts.meta`（Creator 生成）

修改：

- `assets/scripts/core/BattleTypes.ts`
- `assets/scripts/core/BattleSimulation.ts`
- `assets/scripts/core/run/RunTypes.ts`（BattleTelemetry 类型迁移/重导出）
- `assets/scripts/core/run/RunSimulation.ts`（仅为 BattleTelemetry 新字段做空遥测兼容）
- `tests/v03-battle-rules.test.ts`
- `package.json`（测试入口）
- `tasks/handoff/2026-12-04-v03-t04-battle-rules.md`

未修改 `BattleGame.ts`、UI、治理文档、V0.2 配置或三个未知未跟踪项。

## 2. 战斗架构

```text
BattleSimulation
  ├─ V0.2 基础攻击/移动/技能/状态/死亡
  ├─ BattleRuleRuntime
  │    ├─ RuleSet 入口校验
  │    ├─ 稳定规则/动作顺序
  │    ├─ 派生事件 FIFO
  │    ├─ chainDepth / 每步预算 / self-trigger 阻断
  │    ├─ 周期/冷却限制
  │    └─ rule trace / contribution
  └─ BattleTelemetry (BattleTypes)
```

`BattleRuleSet` 缺省或空数组时不注册额外行为；基础事件保持 V0.2 顺序。

`BattleTelemetry` 已迁移为战斗拥有类型，`RunTypes` 纯类型重导出，外部导入路径
保持兼容。

## 3. RuleSet 入口校验

`validateBattleRuleSet()` 在 BattleSimulation 创建任何 Actor 前执行；
`BattleRuleRuntime` 构造器也再次校验。失败抛
`BattleRuleValidationError`，包含：

- `field`
- `message`
- `ruleId`
- `actionIndex`

已校验：

- RuleSet/schema/budget 结构。
- 重复 rule ID、空 rule ID/definitionId/sourceIds。
- 未知 rule kind/event、action kind/target。
- 非有限或负数 damage/heal/shield/duration/radius 等参数。
- 非法 maxTargets。
- maxChainDepth 为 0..4 安全整数。
- maxTriggersPerStep 为 1..32 安全整数。
- 每规则预算不超过全局预算。
- 正式 V03 RuleSet 与空 RuleSet 均通过。

## 4. 七类规则与冻结语义

### 4.1 initial-shield

- battle-start 进入统一护盾获得管线。
- 先计算基础量，再应用 `shieldReceivedMultiplier`。
- 共生起源普通友军实际护盾 `8 × 1.15 = 9.2`。
- 来源、规则、trigger/shield telemetry 均记录。

### 4.2 ember-death-spread

- 仅灼烧目标死亡时触发。
- 以有效击杀来源为参照选择敌方目标，不选友军。
- 半径使用中心距 `<= radius`，最多两个目标。
- 派生事件 FIFO；同规则 self-trigger 只记 skip，不消耗预算。
- 死亡目标状态已清空前捕获 `hadBurn`。

### 4.3 thermal-shock

- 唯一入口为伤害前 `getDamageMultiplier()`。
- `damage-applied` 调度显式跳过热震，避免双入口重复触发。
- 只放大基础攻击、主动技能和灼烧 tick。
- 反射伤害、规则动作伤害不再次热震放大。
- 每次 damage event 每规则最多一次；Telemetry 记录一次来源和真实额外伤害。

### 4.4 ember-shell

- 仅使用当前有效且存活来源的灼烧 tick。
- 使用实际非溢出灼烧伤害（护盾吸收 + 生命扣除）。
- 顺序为：实际伤害 × 20% → shieldReceivedMultiplier → 最终新增护盾 cap 4。
- `ruleShieldByRule` 记录最终真实增量。
- 每个来源每秒最多触发一次。

### 4.5 shield-break-heal

- 只在受伤害使护盾从 `>0` 变为 `0` 时触发。
- 自然持续时间到期只结束护盾周期，不触发任何破盾规则。
- 治疗目标为其他友军中当前生命比例最低者。
- 每护盾周期最多一次，治疗不超过最大生命。

### 4.6 crystal-break

- 受伤害破盾后，以护盾拥有者为中心、半径 `<=70` 选择敌人。
- 同距按 actor ID 升序。
- 0.4 秒眩晕；每护盾周期最多一次。
- 自然到期不触发，不递归破盾。

### 4.7 stun-break-damage

- 每个眩晕周期只在 `0 → 正数` 时触发一次 6 点规则伤害。
- 重复施加眩晕取较长剩余时间，不相加。
- 眩晕归零后开启新周期。
- 规则保持减伤/护盾结算，但不触发 thermal-shock。

## 5. 状态与执行顺序

- 灼烧来源：更高 DPS 新来源胜出；同 DPS 最后来源胜出；duration 取 max。
- 灼烧/眩晕/护盾持续时间为 0..30 秒。
- 护盾量相加、持续时间取 max；0→正数开启新周期。
- origin-crystal 来源规则施加眩晕时运行时额外 +0.25 秒。
- 主动/被动眩晕继续使用 T03 Modifier 结果。
- 根事件 depth=0；动作派生事件 depth=parent+1；允许 0..4。
- 派生事件 FIFO；规则数组、动作数组、距离+actor ID 顺序稳定。
- 每模拟步全局最多 32 次触发；rule limit 同时生效。
- self-trigger 是独立 skip，不计入 `budgetExhaustedCount`。
- 无有效目标只记 skipped trace，不申请 trigger/step 预算。
- 死亡后不再继续灼烧 tick、自动技能、反击、命中眩晕或规则目标动作。

## 6. Telemetry

真实战斗事件累计：

- damage dealt/taken by team
- healing by team
- shield gained by team
- burn/stun applied counts
- rule trigger counts
- rule damage/shield by rule
- max/last chain depth
- budget exhausted count
- last triggered rule
- triggered/skipped rule trace

规则 trace 包含稳定 rule/definition/origin/source IDs、source/target actor、
chain depth、damage/heal/shield/status contribution 和 skip reason。

## 7. TDD 证据

第一轮真实行为 RED：

```text
node --no-warnings --experimental-strip-types --test tests/v03-battle-rules.test.ts
tests 16
pass 10
fail 6
```

修复后该批 GREEN：16/16。

RuleSet 入口校验 RED：

```text
tests 23
pass 21
fail 2
```

失败为非法 RuleSet 未抛结构化错误；实现后 23/23。

最终完整测试：

```text
npm test
tests 108
pass 108
fail 0
```

其中 T09 聚焦测试 23/23，包含：

- T04-401 至 T04-413。
- 空 RuleSet 与 V0.2 状态/事件逐项一致。
- 100 seeds × 3 路线扫描，共 300 场，无卡局/非有限/越界/超链深。
- 三路线真实 Telemetry 不同。
- RuleSet 表驱动非法输入。

## 8. 命令结果

| 验证 | 结果 |
|---|---|
| `npm test` | 退出码 0；108/108 |
| Creator 3.8.8 `tsc --noEmit -p tsconfig.json` | 退出码 0，无诊断 |
| `git diff --check` | 退出码 0，仅 LF→CRLF 提示 |
| `core/run` / battle runtime 静态扫描 | 无 `cc`、`Math.random`、`Date.now`、timer、`console.log` |
| Creator 导入 | 生成 `BattleRuleRuntime.ts.meta`，UUID `47c4d54c-3488-477e-b031-0b8097c0aea7` |

Creator 隐藏窗口构建：

- 输出目录：`build/moss-web-t04-rules/`
- 内部 build task：`moss-web-t04-rules`，4956ms 完成。
- 产物：`build/moss-web-t04-rules/index.html`，写入时间 2026-12-04 02:17:11。
- 外层 `Start-Process.ExitCode` 未返回值；stderr 仍有既有 EPERM/cache 与构建参数默认值提示。
- 因此只确认 Creator 导入、内部 build task 和产物，不声明完整构建门禁通过。

## 9. 最终 SHA-256

```text
BattleTypes.ts               85CC1F401EB968B451C5E99E49E5635417FF4B9F023B496541A0D4661B93662A
BattleSimulation.ts          E1896FE95E5A23ECA5954E0392C11E0A7C09D0745D4DFE03BC29C91A38A66400
BattleRuleRuntime.ts         9DFA57A7361473FAC538D331F22846E846021B44D4F27F887DF1889A0B7282AC
BattleRuleRuntime.ts.meta    8D0F1CD7DBACD411B726B408EA43387D8B1B1E0941F6DC689B441D70AD2C67BA
RunTypes.ts                  7C7C383B8E90A96074020BF783D1E4FDB095F439860AEA5A7E007FB0F39EEE22
RunSimulation.ts             C3E7C8D520A2F11DCB7EE16AE7EE6DD4C34082FA2E1F37F85BF97F448E6286E3
v03-battle-rules.test.ts     B9053170A2F34F28481D86DCF2F69028A5D5E6C831CA172D5A3C60A922EC7505
package.json                47E903B2199DE7736C1A8C5C0F4763AC65062C30FFF17EF7EB24DA2314B812F3
```

## 10. 未覆盖与风险

- 未修改 BattleGame/UI，RunBattleSetup 尚未由 UI 生命周期传入 BattleSimulation；
  这是 T10/T04 UI 接入工作。
- 未完成浏览器三场真实交互、视觉、输入阻断和重开节点/监听清理验收。
- Creator 外层进程退出码未取得，完整发布构建仍需在干净/明确会话中复验。
- 帧时间/FPS/内存在浏览器中的回归尚未采集。
- RunSimulation 仅做 BattleTelemetry 新字段兼容，未在本轮扩展 T10 战斗提交流程。

本快照冻结，等待 Codex_小肥鱼独立审查。未暂存、提交、推送、重置或清理。

## 11. T09 独立审查返工闭环

以下结果覆盖前文 T04 初轮数字和第 9 节初轮哈希。

### 11.1 RED 证据

返工测试首次运行：

```text
tests 29
pass 22
fail 7
```

七项 RED 分别覆盖：

- `ember-death-spread` 以击杀者为几何中心的 P1-01。
- `damage-applied` 治疗与 `shield-broken` 治疗试图复活死亡目标的 P1-02。
- 缺少 `71715b9` 独立 V0.2 golden 的 P1-03。
- 非数组 `ruleEvents` 未被拒绝的 P1-04。
- `duration=0` 规则护盾的 P2-01。
- 规则目标排序仍使用 `localeCompare` 的 P2-03。

真实派生链 P2-02 在补测时已通过。随后补齐独立 golden 后，七类问题均形成可复现
RED；P1-02 的两个复活反例分别形成失败断言，合计七项失败全部关闭。没有把夹具
语法、导入错误或当前实现对当前实现的比较当作 RED。

### 11.2 最终阻断修复

旧 `tests/v03-run.test.ts` 的正式 telemetry helper 新增三条与既有
`ruleTriggerCounts['ember-death-spread'] = 3` 一致的合法 triggered trace，
覆盖 `chainDepth=0..2`；没有放宽 `RunSimulation` 的强一致性校验。

`BattleEvent` 增加可选 `actualAmount: number`，注释固定其语义为减伤与护盾结算后的
有限非负实际伤害量。该字段用于真实伤害遥测；基础事件的 V0.2 `amount` 契约不变。

### 11.3 GREEN 与最终门禁

```text
node --no-warnings --experimental-strip-types --test tests/v03-run.test.ts
tests 28
pass 28
fail 0

node --no-warnings --experimental-strip-types --test tests/v03-battle-rules.test.ts
tests 31
pass 31
fail 0

npm test
tests 115
pass 115
fail 0

Creator 3.8.8 tsc --noEmit -p tsconfig.json
exit code 0

git diff --check
exit code 0
```

独立 V0.2 golden 生成器复跑结果：

```text
commit: 71715b9
team-shield targetIds: ["caster", "ally-b"], amount: 10, label: "shield"
auto-shield targetIds: ["caster-auto"], amount: 7, label: "auto"
no-rule 3v3: 325 events, outcome victory
baseline SHA-256: 64b5c4c2e89efd6fc77467830910fdb814241a4c2ff78b545ddc5370f19c7e94
current firstDifference: null
```

批量真实接入证据：

- 四 seed × 三路线：seed `42`、`20261204`、`3735928559`、`987654321`，
  三条路线分别为余烬、共生、晶脉。每个组合运行两次，战斗事件、Telemetry 和
  模拟快照逐字段相等。
- 100 seed × 三路线：seed `1..100`，三条正式路线，共 300 场；每场最多推进
  1800 个固定步，全部结束，无卡局、非有限状态、越界位置或链深超过 4。
- 30 Run × 3 场：Run seed `0x90000000..0x9000001D`，三条路线轮换；每场使用
  真实 `BattleSimulation` Telemetry 回交 `RunSimulation`，选择合法奖励并继续。
  30 个 Run 全部 victory，共完成 90 场，`battleCount === 90`。
- 相同战斗 seed `20261204` 下，三条正式路线产生三份不同的真实伤害、护盾、
  状态和规则触发 Telemetry 签名。

`assets/scripts/core` 静态扫描无 `localeCompare`、`Math.random`、`Date.now`、
`setTimeout`、`setInterval`、`console.log` 或 `cc` 运行时导入。

### 11.4 最终改动范围

- `assets/scripts/core/BattleTypes.ts`
- `assets/scripts/core/BattleSimulation.ts`
- `assets/scripts/core/BattleRuleRuntime.ts`
- `assets/scripts/core/BattleRuleRuntime.ts.meta`
- `assets/scripts/core/run/RunTypes.ts`
- `assets/scripts/core/run/RunSimulation.ts`
- `tests/v03-battle-rules.test.ts`
- `tests/v03-run.test.ts`
- `tests/fixtures/extract-v02-golden.mjs`
- `tests/fixtures/V02BattleEventsGolden.ts`
- `package.json`
- `tasks/handoff/2026-12-04-v03-t04-battle-rules.md`

### 11.5 最终 SHA-256

```text
BattleTypes.ts                 9B4497E713E1FA1E4D99A3B4083E03DE2C9ADC4FE609E575130C7FB8B0688E82
BattleSimulation.ts            CFF88949C5413851318C606D020F4C6E1AEBEFD5938DEF2F42B3FC3E84F0C9C7
BattleRuleRuntime.ts           205BD7E55D4DBDEA75960AF9AD849529CE1646D1BA62B69C87171FBF5A202AB5
BattleRuleRuntime.ts.meta      8D0F1CD7DBACD411B726B408EA43387D8B1B1E0941F6DC689B441D70AD2C67BA
RunTypes.ts                    7C7C383B8E90A96074020BF783D1E4FDB095F439860AEA5A7E007FB0F39EEE22
RunSimulation.ts               7464DF2324CCDEA95C874DB389697A7DC8E7199234E26E76246F053E774311EB
v03-battle-rules.test.ts       4456D552553C0677B0B2BBB8E3AB6436AAE06A3AA57ABC56DD7EF96C00348875
v03-run.test.ts                53FEE57CDB10650D6368CE61B027AC8B3B524671750EB3EDAD19AFBB355B1165
extract-v02-golden.mjs         2AE949DD86C2ACCCB688873DD171937A977D918EF6E1161E8A7A3C0DF39A94B9
V02BattleEventsGolden.ts       5469A9D01E59042220A608F0E9A0DE9BA6BECEA647858A14998453AE9D872361
package.json                   47E903B2199DE7736C1A8C5C0F4763AC65062C30FFF17EF7EB24DA2314B812F3
```

本轮仍未覆盖 UI/`BattleGame` 接入、浏览器三局真实交互、完整 Creator 外层发布构建
退出码和帧时 FPS/内存回归；这些不冒充 T09 纯逻辑验收证据。未暂存、提交、推送、
重置或清理，三个归属不明项未触碰。

## 12. T09 第三轮独立审查返工闭环

以下结果覆盖第 11 节，作为第三次审查新的冻结快照。

### 12.1 RED 证据

新增回归首次运行：

```text
node --no-warnings --experimental-strip-types --test tests/v03-battle-rules.test.ts
tests 35
pass 28
fail 7
```

七项失败对应：

- auto shield `amount=7 × multiplier=2`：Actor 护盾为 14，telemetry 只有 7。
- team shield 三目标 multiplier `1/2/0.5`：Actor 总增量为 35，telemetry 只有 30。
- 正式共生苔灯兽：Actor 实际增加 40.32，telemetry 只增加 28.8。
- T04-408 真实 depth5 skipped trace 回交 Run 时被 `0..4` 校验拒绝。
- 基础 area-stun 事件 label 为“眩晕”，独立 V0.2 golden 要求“定身”。
- `maxObservedChainDepth=0` 与 triggered depth4、`lastChainDepth=0` 的矛盾摘要被接受，
  且校验器会原地改写输入。
- 非法交叉摘要输入不可变测试失败，证明校验不是纯只读。

规则摘要表还加入 damage/shield 999 对 trace 1、额外键、skipped 后 last trigger
错位等用例；修复后这些均在同一个原子拒绝测试内通过。

### 12.2 返工实现

P1-01 基础护盾实量：

- `BattleEvent.actualAmounts` 增加逐目标实际护盾通道。
- auto shield 和 team shield 保留 V0.2 的单条群组事件、`targetIds`、显示 `amount`
  和 `label`。
- `shieldGainedByTeam` 按 `actualAmounts[targetId]` 累计；无该字段的规则护盾继续
  使用实际事件 `amount`。

P1-02 合法 depth5 尝试：

- Run 只接受 `outcome=skipped`、`skippedReason=chain-depth-exceeded`、
  `chainDepth=5` 的尝试态。
- 规则 runtime 在匹配规则后优先记录链深拒绝，避免 depth5 被
  `self-trigger-blocked` 或 `no-effective-target` 提前覆盖。
- `maxObservedChainDepth` 仍只统计 triggered 的 0..4。
- T04-408 将真实 BattleSimulation telemetry 回交 Run，Run 成功保存 depth5 skip。

P1-03 权威摘要一致性：

- `validateRuleEvents()` 从 trace 本地派生 `ruleTriggerCounts`、最大链深、
  最后 triggered rule/depth、`ruleDamageByRule` 和 `ruleShieldByRule`。
- 顶层摘要和派生记录逐键严格比较；额外键、冲突键、错误 last trigger 均拒绝。
- 函数不再修改输入 telemetry。

P2-01 V0.2 area-stun：

- 基础 area-stun 恢复 label `定身`；规则眩晕继续使用 `眩晕`。
- 独立 golden 新增 area-stun，并将 `position/color/radius` 纳入基础事件签名。

### 12.3 GREEN 与最终门禁

```text
tests/v03-battle-rules.test.ts
tests 35
pass 35
fail 0

tests/v03-run.test.ts
tests 28
pass 28
fail 0

npm test
tests 119
pass 119
fail 0

Creator 3.8.8 tsc --noEmit -p tsconfig.json
exit code 0

git diff --check
exit code 0
```

增强后的独立 `71715b9` golden：

```text
team shield: targetIds=["caster","ally-b"], amount=10, label="shield"
auto shield: targetIds=["caster-auto"], amount=7, label="auto"
area stun: label="定身", position={x:40,y:0}, color="#ffffff", radius=80
no-rule 3v3: 325 events, outcome=victory
signature SHA-256: d0fbdbc2c160e03f9f256a90850baf29739637eef2c16f6a987c870f43d36bf9
currentNoRule3v3.firstDifference: null
```

批量与交叉回归：

- 四 seed × 三路线双回放逐字段一致。
- 100 seed × 三路线共 300 场无卡局、非有限值、越界或超 allowed chain depth。
- 30 Run × 3 场共 90 场真实 telemetry 回交 Run，全部 victory。
- 三组 formal bridge/cross 激活测试与反弹击杀眩晕阻断定向 3/3 通过。
- `assets/scripts/core` 静态扫描无 `localeCompare`、`Math.random`、`Date.now`、
  timer、`console.log` 或 `cc` 运行时导入。

### 12.4 第三轮最终 SHA-256

```text
BattleTypes.ts                 7066505E49D71AC37CD491119F0EED3D2E4A636FAEB5645A44A896CE0B3853FF
BattleSimulation.ts            9633A486B4218118C93456DC211EF54771CE45D97460E0AC192F93BF80EDED63
BattleRuleRuntime.ts           DC10E9C5F9B899306E68E79715BA76117028202CD6638BDBE0D594E53A8B838A
BattleRuleRuntime.ts.meta      8D0F1CD7DBACD411B726B408EA43387D8B1B1E0941F6DC689B441D70AD2C67BA
RunTypes.ts                    7C7C383B8E90A96074020BF783D1E4FDB095F439860AEA5A7E007FB0F39EEE22
RunSimulation.ts               179C1EB5BA477C35267801A74829C56A6028F0555092B9D1EA1EE923C193ADE8
v03-battle-rules.test.ts       91BAC7A45F88C575288B4A9EF3D5525E74E57CAA2CAD81F455CC194897CB276B
v03-run.test.ts                39EA7CBE5383B54E125F354949DA39A84E77A159748588F27FD7CCB5D08E5220
extract-v02-golden.mjs         E6B66D916642AA85429BD896DAD2AC9F862375A5B56286D6B52B5AFC906B66BA
V02BattleEventsGolden.ts       71AE991090B2873B89070A6D3987C83A7CD6985D719BB0B70D93600ACE2E93C1
package.json                   47E903B2199DE7736C1A8C5C0F4763AC65062C30FFF17EF7EB24DA2314B812F3
```

仍未覆盖 UI/`BattleGame` 接入、浏览器三局真实交互、完整 Creator 外层发布构建退出码
及帧时 FPS/内存回归。未暂存、提交、推送、重置或清理，三个归属不明项未触碰。

## 13. T09 第三次审查最终收口

以下结果覆盖第 12 节，作为 T09 最终冻结快照。

### 13.1 RED 证据

新增预算定向用例首次运行：

```text
node --no-warnings --experimental-strip-types --test \
  --test-name-pattern="预算摘要与 skip trace" tests/v03-battle-rules.test.ts

tests 4
pass 1
fail 3
```

三个真实 RED：

- 唯一 chain-depth depth5 skip，但 `budgetExhaustedCount=0`：被错误接受。
- 唯一 chain-depth depth5 skip，但 `budgetExhaustedCount=999`：被错误接受。
- `chain-depth-exceeded` 配 depth2、`budgetExhaustedCount=1`：被错误接受。

`step-budget-exceeded` depth5 已由现有 0..4 depth 规则拒绝，因此保持为阴性保护
用例。三个 RED 均断言 `invalid-telemetry`、RunState 不变、输入 telemetry 不变。

### 13.2 最终修复

P1 预算摘要：

- `validateRuleEvents()` 从 `ruleEvents` 派生
  `expectedBudgetCount=count(skippedReason ∈ chain-depth-exceeded / step-budget-exceeded)`。
- `telemetry.budgetExhaustedCount` 必须严格等于该值。
- `chain-depth-exceeded` 只允许 `chainDepth=5`。
- `step-budget-exceeded` 仍由通用 depth 规则限制为 0..4。
- 校验过程只读，不修改输入 telemetry。

真实 T04-408 case 增加断言：保存后的
`budgetExhaustedCount === 预算类 skipped trace 数量`。

P2 死字段：

- 全仓扫描确认 `ActiveSkillDefinition.actualAmount` 只有类型声明，没有读取或写入。
- 已删除该字段。
- 活跃的 `BattleEvent.actualAmount` 与逐目标 `actualAmounts` 均保留。

### 13.3 GREEN 与最终门禁

```text
tests/v03-battle-rules.test.ts
tests 39
pass 39
fail 0

tests/v03-run.test.ts
tests 28
pass 28
fail 0

npm test
tests 123
pass 123
fail 0

Creator 3.8.8 tsc --noEmit -p tsconfig.json
exit code 0

git diff --check
exit code 0
```

`71715b9` golden generator 仍为：

```text
team shield: targetIds=["caster","ally-b"], amount=10, label="shield"
auto shield: targetIds=["caster-auto"], amount=7, label="auto"
area stun: label="定身", position/color/radius preserved
no-rule 3v3: 325 events, victory
signature SHA-256: d0fbdbc2c160e03f9f256a90850baf29739637eef2c16f6a987c870f43d36bf9
currentNoRule3v3.firstDifference: null
```

### 13.4 T09 最终 SHA-256

```text
BattleTypes.ts                 CC1452BC459CE66E956CA270606101573F3054C8A10DAA59AF47AD3B961A151B
BattleSimulation.ts            9633A486B4218118C93456DC211EF54771CE45D97460E0AC192F93BF80EDED63
BattleRuleRuntime.ts           DC10E9C5F9B899306E68E79715BA76117028202CD6638BDBE0D594E53A8B838A
BattleRuleRuntime.ts.meta      8D0F1CD7DBACD411B726B408EA43387D8B1B1E0941F6DC689B441D70AD2C67BA
RunTypes.ts                    7C7C383B8E90A96074020BF783D1E4FDB095F439860AEA5A7E007FB0F39EEE22
RunSimulation.ts               FEF11AFEC1FC6EA33A6F5586955A06918DCDD2D449E1BF38C6122A6CD25168D3
v03-battle-rules.test.ts       A094DC337C4D0B68AEB7BEB8CAE325E101DC9BE22466F42C91DCDBC9247086F1
v03-run.test.ts                39EA7CBE5383B54E125F354949DA39A84E77A159748588F27FD7CCB5D08E5220
extract-v02-golden.mjs         E6B66D916642AA85429BD896DAD2AC9F862375A5B56286D6B52B5AFC906B66BA
V02BattleEventsGolden.ts       71AE991090B2873B89070A6D3987C83A7CD6985D719BB0B70D93600ACE2E93C1
package.json                   47E903B2199DE7736C1A8C5C0F4763AC65062C30FFF17EF7EB24DA2314B812F3
```

仍未覆盖 UI/`BattleGame` 接入、浏览器三局真实交互、完整 Creator 外层发布构建退出码
及帧时 FPS/内存回归。未暂存、提交、推送、重置或清理，三个归属不明项未触碰。
