# V03-T09 最终聚焦独立只读复核

> 审查人：Codex_小肥鱼
>
> 审查日期：2026-12-04（Asia/Shanghai）
>
> 规格基线：Git `71715b9`
>
> 冻结工作树父提交：`015be9bb8b8fdf9ef5a4d8400bdbeadedb8f9897`
>
> 结论：**通过，可提交 T09。** 未发现 P0/P1/P2；最后两项已正确关闭，没有发现旧行为回归。

## 1. 冻结快照

交接给出的 11 个 SHA-256 在审查开始和结束完全一致：

| 文件 | SHA-256 | 结果 |
|---|---|---|
| `assets/scripts/core/BattleTypes.ts` | `CC1452BC459CE66E956CA270606101573F3054C8A10DAA59AF47AD3B961A151B` | 一致 |
| `assets/scripts/core/BattleSimulation.ts` | `9633A486B4218118C93456DC211EF54771CE45D97460E0AC192F93BF80EDED63` | 一致 |
| `assets/scripts/core/BattleRuleRuntime.ts` | `DC10E9C5F9B899306E68E79715BA76117028202CD6638BDBE0D594E53A8B838A` | 一致 |
| `assets/scripts/core/BattleRuleRuntime.ts.meta` | `8D0F1CD7DBACD411B726B408EA43387D8B1B1E0941F6DC689B441D70AD2C67BA` | 一致 |
| `assets/scripts/core/run/RunTypes.ts` | `7C7C383B8E90A96074020BF783D1E4FDB095F439860AEA5A7E007FB0F39EEE22` | 一致 |
| `assets/scripts/core/run/RunSimulation.ts` | `FEF11AFEC1FC6EA33A6F5586955A06918DCDD2D449E1BF38C6122A6CD25168D3` | 一致 |
| `tests/v03-battle-rules.test.ts` | `A094DC337C4D0B68AEB7BEB8CAE325E101DC9BE22466F42C91DCDBC9247086F1` | 一致 |
| `tests/v03-run.test.ts` | `39EA7CBE5383B54E125F354949DA39A84E77A159748588F27FD7CCB5D08E5220` | 一致 |
| `tests/fixtures/extract-v02-golden.mjs` | `E6B66D916642AA85429BD896DAD2AC9F862375A5B56286D6B52B5AFC906B66BA` | 一致 |
| `tests/fixtures/V02BattleEventsGolden.ts` | `71AE991090B2873B89070A6D3987C83A7CD6985D719BB0B70D93600ACE2E93C1` | 一致 |
| `package.json` | `47E903B2199DE7736C1A8C5C0F4763AC65062C30FFF17EF7EB24DA2314B812F3` | 一致 |

## 2. budgetExhaustedCount 严格派生

### 实现

- `assets/scripts/core/run/RunSimulation.ts:424-438`：
  `chain-depth-exceeded` 必须对应 depth5；
- `RunSimulation.ts:434-440`：
  `chain-depth-exceeded` 与 `step-budget-exceeded` 逐条形成 expected budget count；
- `RunSimulation.ts:504-508`：
  `telemetry.budgetExhaustedCount` 与 expected count 严格比较；
- 校验过程只读，不修改输入。

### 独立反例

四个伪造摘要均返回 `invalid-telemetry`：

| 输入 | 输入对象不变 | Run 状态不变 | 阶段 |
|---|---|---|---|
| depth5 skip + budget=0 | 是 | 是 | `battle-running` |
| depth5 skip + budget=999 | 是 | 是 | `battle-running` |
| `chain-depth-exceeded` + depth2 + budget=1 | 是 | 是 | `battle-running` |
| `step-budget-exceeded` + depth5 + budget=1 | 是 | 是 | `battle-running` |

正确 case：

```text
depth5 skippedReason=chain-depth-exceeded
budgetExhaustedCount=1
```

Run 接受并进入 `reward-choice`。真实 T04-408 链深 telemetry 也通过同一完整路径，
保存 depth5 skip，同时 `maxObservedChainDepth=4`、`lastChainDepth=4`。

## 3. ActiveSkillDefinition 清理与 actual 通道

- `ActiveSkillDefinition` 中旧的 `actualAmount?: number` 已删除。
- `BattleEvent.actualAmount?: number` 保留，用于减伤/护盾结算后的实际伤害。
- `BattleEvent.actualAmounts?: Record<string, number>` 保留，用于群体护盾逐目标实际增量。

独立探针：

```text
攻击 event.amount=20，目标仅1 HP
event.actualAmount=1
damageDealtByTeam.ally=1
```

```text
team shield 显示 amount=11
target multiplier=1 和 2
actualAmounts={caster:11, x:22}
shieldGainedByTeam.ally=33
```

因此删除旧字段没有破坏伤害实际量或护盾逐目标实量通道。

## 4. 命令门禁

| 命令 | 结果 |
|---|---|
| `tests/v03-battle-rules.test.ts` | **39/39 通过** |
| `tests/v03-run.test.ts` | **28/28 通过** |
| `npm test` | **123/123 通过**，0 失败、0 跳过 |
| Creator 3.8.8 TypeScript 5.8.2：`tsc --noEmit -p tsconfig.json` | 退出码 0 |
| `git diff --check` | 退出码 0；仅 LF→CRLF 提示 |
| V0.2 golden generator | `firstDifference=null`；3v3 325 events、victory |

Golden 保留：

- team-shield 单条群体事件和原 targetIds/amount/label；
- auto-shield 单条事件；
- area-stun `定身` label；
- position/color/radius 签名；
- 空规则 3v3 基础事件一致。

## 5. 旧问题与无回归

全量 123 项与聚焦 39 项继续覆盖并通过：

- 七类规则与三组 cross rule；
- death-spread 死亡圆心和 80 边界；
- damage-applied / shield-broken 不可复活；
- duration=0 不生成永久护盾；
- depth0..4、depth5 拒绝及真实 Run 回交；
- 灼烧/眩晕/护盾刷新周期；
- code-unit 目标排序；
- 四 seed × 三路线双回放；
- 100 seed × 三路线扫描；
- 30 Run × 3 battle 真实 telemetry 回交；
- 反弹击杀后不得再施加眩晕；
- V0.1/V0.2 原有回归测试。

`assets/scripts/core` 静态扫描未发现 `Math.random`、`Date.now`、timer、
`console.*`、`localeCompare` 或 Cocos 运行时依赖。

## 6. 工作树边界

审查期间冻结源码哈希未变化。本轮只新增本报告，未修改代码、测试、`.meta`、
治理文件或未知未跟踪项，未暂存、提交、推送、重置或清理。

未知项仍为：

- `$null`
- `.creator/asset-template/`
- `settings/v2/packages/cocos-service.json`

UI/`BattleGame` 接入、浏览器三场真实交互、视觉、Creator 外层发布构建退出码和
FPS/内存仍是后续 T04 门禁；不属于 T09 纯逻辑提交阻塞。

## 7. 最终结论

**T09 通过，可提交。**

最后两项已关闭，所有冻结哈希稳定，指定命令和独立反例均通过。可以进入本地提交，
随后按既定 T04 流程继续 UI/实际运行验收；不得把本次 T09 通过解释为完整 V0.3
或发布准备完成。

## 8. EOF 空行清理复核（追加）

**结论：仍为通过，可提交。** 本轮是精确的单字节 EOF 清理，未发现正文或代码变化。

独立字节核验结果：

| 文件 | 清理后 SHA-256 | 清理前 SHA-256 | 复核 |
|---|---|---|---|
| `assets/scripts/core/BattleRuleRuntime.ts` | `741BFEC2BDCE530A8AAEC512752B311E55E006EDC89F058AF307C1D08005A8FA` | `DC10E9C5F9B899306E68E79715BA76117028202CD6638BDBE0D594E53A8B838A` | 当前字节追加一个 `0x0A` 后精确恢复旧哈希 |
| `tests/v03-battle-rules.test.ts` | `3FD4DA04B7B9181CD1113CC7BCF7E6BF33FAF98F16B390BB6B89F84A2BAD5CD7` | `A094DC337C4D0B68AEB7BEB8CAE325E101DC9BE22466F42C91DCDBC9247086F1` | 当前字节追加一个 `0x0A` 后精确恢复旧哈希 |
| `tests/fixtures/extract-v02-golden.mjs` | `B769F4BA3CE8294711F1DA331424B6EC0238FAA065C21EBF8EAB72DA78BC34DD` | `E6B66D916642AA85429BD896DAD2AC9F862375A5B56286D6B52B5AFC906B66BA` | 当前字节追加一个 `0x0A` 后精确恢复旧哈希 |
| `tests/fixtures/V02BattleEventsGolden.ts` | `F3DA527765C967BD3904A3990782D97B1EF96AB4729910E481B94AC52A613CCF` | `71AE991090B2873B89070A6D3987C83A7CD6985D719BB0B70D93600ACE2E93C1` | 当前字节追加一个 `0x0A` 后精确恢复旧哈希 |
| `tasks/handoff/2026-12-04-v03-t04-battle-rules.md` | `098D837DFB1417D6D77AB0C79E9026F733D66165B200E3982D1C0503C0BCD107` | `D850BE444289CF2BE3B202619A063F2C2AA0764AD6EE6D493197E71617B43225` | 旧内容仍以不可达 blob `1b413d187f768f8ecde18c8276b09c3ed65d6b16` 存在，大小 22449 字节；当前为 22448 字节且追加一个 `0x0A` 后完全重建旧内容 |

上述五个文件当前末尾均只有一个 `0x0A`；把该字节追加到当前内容后得到的 SHA-256
分别与已冻结的清理前版本一致。这排除了正文、标点、编码或换行类型发生变化。

其余冻结文件哈希均与最终审查快照一致：`BattleTypes.ts`
`CC1452BC459CE66E956CA270606101573F3054C8A10DAA59AF47AD3B961A151B`、
`BattleSimulation.ts`
`9633A486B4218118C93456DC211EF54771CE45D97460E0AC192F93BF80EDED63`、
`BattleRuleRuntime.ts.meta`
`8D0F1CD7DBACD411B726B408EA43387D8B1B1E0941F6DC689B441D70AD2C67BA`、
`RunTypes.ts` `7C7C383B8E90A96074020BF783D1E4FDB095F439860AEA5A7E007FB0F39EEE22`、
`RunSimulation.ts`
`FEF11AFEC1FC6EA33A6F5586955A06918DCDD2D449E1BF38C6122A6CD25168D3`、
`v03-run.test.ts`
`39EA7CBE5383B54E125F354949DA39A84E77A159748588F27FD7CCB5D08E5220`、
`package.json`
`47E903B2199DE7736C1A8C5C0F4763AC65062C30FFF17EF7EB24DA2314B812F3`。

独立执行 `git diff --cached --check` 与 `git diff --check` 均为退出码 0。Luna 在清理后
复跑的 `npm test` 123/123、Creator 3.8.8 `tsc` 退出码 0、golden
`firstDifference=null` 无需因这次单字节尾部删除重跑；上述哈希等价证明程序语义、
测试输入和 golden 数据均未变化。

本次追加仅修改本审查报告，未修改代码、测试、`.meta`、治理文件或未知未跟踪项，
未暂存、提交、推送、重置或清理。最终结论维持：**T09 可提交。**
