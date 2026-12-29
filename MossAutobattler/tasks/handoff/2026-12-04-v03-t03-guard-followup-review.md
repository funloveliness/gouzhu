# V03-T03 链深整数校验聚焦复审

> 审查人：Codex_小肥鱼
>
> 审查日期：2026-12-04（Asia/Shanghai）
>
> Git 基线：HEAD `71a36f834a84e02b7619ea2be5f0441f4d8687d6`
>
> 结论：**通过。可提交 T03 并进入 T04。** 未发现 P0/P1/P2。第三次审查提出的
> `RuleTriggerGuard` 小数链深 P2 已正确关闭，原有规则存在性、自触发、单规则预算、
> 全局预算、最后触发来源与链深语义没有放宽。

## 1. 冻结快照核对

交接给出的九个 SHA-256 与当前文件全部一致：

| 文件 | SHA-256 | 结果 |
|---|---|---|
| `assets/scripts/core/run/RunTypes.ts` | `1549B6D899013A66E027B74B46E4A53DC030FFA35E70ADE3D293474D30CAAF21` | 一致 |
| `assets/scripts/core/run/SeededRandom.ts` | `5FA11CCAAEC5616022CE6F98ECCDF7F07D962FD9251EB3DD8ACAE75DC10A5C8B` | 一致 |
| `assets/scripts/core/run/V03Content.ts` | `0DE3E844DB817E504B24F377329CE92CBD58823D860F5EEB220FE1CD95BE22B2` | 一致 |
| `assets/scripts/core/run/RunSimulation.ts` | `150EC7B68FA503BA5A05E10665477D806BBA87F0116BEE8440D92BC6F65F7E4C` | 一致 |
| `tests/v03-run.test.ts` | `8809827FBCB62894B987315E768B9ADB75652A8713FD47B6B35236D6CDB65CBF` | 一致 |
| `tests/v03-build-diversity.test.ts` | `1D136F6938F70D28ECF5859E668F8ED03A8F69BE233D862D353F1B2DE4C4D2E7` | 一致 |
| `assets/scripts/core/run/RunModifiers.ts` | `CC3916A735AD17898B25BB0C5D64E731346CDF371945FBAE2C7D5A05244F1FB8` | 一致 |
| `tests/v03-rule-guard.test.ts` | `22259DC5681D0E5C06E354D47EF21C17630D54B2334DBDBE6532F97458BFBB0B` | 一致 |
| `package.json` | `3E038A8C16375767413356AF2A8AA183E90E8E9B769BB285A62A0B606BAC17C6` | 一致 |

与第三次最终审查快照相比，本次实现变化只涉及：

- `RunModifiers.ts`：链深条件由仅检查有限性收紧为
  `Number.isSafeInteger(chainDepth)`；文件长度只增加 5 字节。
- 新增 `tests/v03-rule-guard.test.ts`。
- `package.json` 的 test 入口加入该测试。
- `tasks/handoff/2026-12-04-v03-t03-rework.md` 追加聚焦收口记录。

其余四个生产模块、两份既有 V03 测试和 `RunTypes.ts` 均保持第三次审查冻结哈希。
`RunModifiers.ts.meta` 未被重写，仍保留原 Creator UUID
`bbc4c558-23b7-47f9-83ac-038025154de3`。

## 2. guard 实现审查

完整实现位于 `assets/scripts/core/run/RunModifiers.ts:705-779`。

执行顺序为：

1. 按 rule instance `id` 查找 `activeRules`；不存在时返回 `rule-not-active`。
2. `derivedFromRuleId === ruleId` 时返回 `self-trigger-blocked`。
3. 检查 `Number.isSafeInteger(chainDepth)`、非负、且不超过
   `min(rule.maxChainDepth, ruleSet.budget.maxChainDepth)`；不满足时返回
   `chain-depth-exceeded`。
4. 检查单规则 `maxTriggersPerStep`。
5. 检查全局 `stepTriggerCount` 对 `ruleSet.budget.maxTriggersPerStep`。
6. 只有全部通过后，才增加单规则和全局计数，并更新
   `lastTriggeredRuleId` / `lastChainDepth`。

因此：

- `0`、`1`、`4` 在规则和全局上限均为 4 时可接受。
- `1.5`、`Infinity`、`-Infinity`、`NaN`、负数和超过安全整数范围的值均不可接受。
- 非法链深的拒绝发生在预算计数和 last 状态写入之前，不会消耗预算，也不会改变
  最后一次有效触发信息。
- 未知规则和自触发检查仍先于链深检查，原有拒绝优先级没有改变。
- 允许触发后仍分别受单规则预算和全局每步预算限制。
- `beginStep()` 只重置每步计数，不伪造新的 last rule/depth；last 仅在有效触发后更新。

## 3. 聚焦测试质量

`tests/v03-rule-guard.test.ts` 是一个真实、可失败的聚焦测试：

- 使用真实 `createRuleTriggerGuard()`，没有 mock guard。
- 使用真实 `RUN_RULE_MAX_CHAIN_DEPTH=4` 和
  `RUN_RULE_MAX_TRIGGERS_PER_STEP=32` 构造合法 `BattleRuleSet`。
- 明确断言 `0`、`1`、`4` 被接受，并断言返回值中的 chain depth。
- 明确断言 `1.5`、`Infinity`、`NaN`、`-1` 被拒绝，原因为
  `chain-depth-exceeded`，且拒绝结果保留传入的非法 chain depth 供诊断。
- 返工记录包含旧实现下 `1.5` 被接受的 RED，以及修复后的 GREEN，不是从空断言直接开始。
- `package.json` 第 4 行已纳入 `tests/v03-rule-guard.test.ts`；本次 `npm test`
  实际执行到该测试并通过。

原有关键语义仍由既有测试覆盖：

- 使用 `definitionId` 而不是实例 `id` 调用时返回 `rule-not-active`。
- 自派生触发返回 `self-trigger-blocked`。
- 超预算返回 `step-budget-exceeded`。
- 超预算拒绝结果保留最后一次有效触发的 `lastTriggeredRuleId/lastChainDepth`。

## 4. 独立状态探针

除聚焦测试外，额外以两个规则实例构造缩小预算：

```text
rule-a: maxChainDepth=2, maxTriggersPerStep=2
rule-b: maxChainDepth=4, maxTriggersPerStep=3
budget: maxChainDepth=4, maxTriggersPerStep=3
```

独立断言全部通过：

- 先有效触发 `rule-a` at depth 1，建立 last=`rule-a/1`。
- `rule-a` 依次传入 `1.5`、`Infinity`、`NaN`、`-1`、`Number.MAX_SAFE_INTEGER`
  全部拒绝为 `chain-depth-exceeded`。
- 上述拒绝均保持 last=`rule-a/1`，且没有消耗 `rule-a` 或全局预算。
- 未知规则 `rule-not-active` 和自触发 `self-trigger-blocked` 的优先级保持不变。
- `rule-a` 单规则上限 2 用尽后返回 `step-budget-exceeded`。
- `rule-b` 仍可使用全局第三次预算；随后第四条触发返回 `step-budget-exceeded`。
- `beginStep()` 后计数恢复，last 保留上一有效触发，下一规则可正常触发。

这证明聚焦测试不是空转，也补足测试文件未逐行重复的预算计数和 last 状态不变性。

## 5. 独立执行结果

| 命令 | 结果 |
|---|---|
| `node --no-warnings --experimental-strip-types --test tests/v03-rule-guard.test.ts` | 退出码 0；1/1 通过 |
| `npm test` | 退出码 0；84/84 通过，0 失败、0 跳过 |
| Creator 3.8.8 内置 TypeScript 5.8.2：`tsc --noEmit -p tsconfig.json` | 退出码 0，无诊断 |
| `git diff --check` | 退出码 0；仅既有 LF→CRLF 提示 |
| 独立 guard 状态探针 | 全部断言通过 |

## 6. 问题结论

### P0

未发现 P0。

### P1

未发现 P1。

### P2

未发现 P2。

## 7. 工作树与提交边界

本轮只读复审未修改生产代码、测试、`.meta`、资源、治理文件、任务总表或未知未跟踪项；
未暂存、提交、推送、重置或清理。

Git HEAD 仍为 `71a36f834a84e02b7619ea2be5f0441f4d8687d6`。当前可预期差异：

- T03 新实现目录和五个 `.meta`。
- 两份既有 V03 测试和新增 `v03-rule-guard.test.ts`。
- `package.json` 仅增加 V03 测试入口。
- Luna 或其他 Agent 正在维护的 `docs/V0.3/01`、`06`、`07` 和
  `tasks/current.md`。
- 既有 T03 审查/返工记录及本报告。

提交前仍不得包含或顺手清理归属不明的：

- `$null`
- `.creator/asset-template/`
- `settings/v2/packages/cocos-service.json`

**提交判断：** T03 当前快照可作为本地里程碑提交，并由 Luna 确认治理文档、任务记录和
提交范围的归属后执行；不得推送。提交完成后可进入 T04。

T04 仍需按既定门禁完成真实 `BattleSimulation` 规则接入、正式遥测路径、浏览器三场流程、
构建、视觉、性能和稳定性验收；本次通过只关闭链深整数校验 P2，不替代后续集成验收。

## 8. EOF 空行清理聚焦复核（追加）

**结论：仍可提交。** EOF 清理是精确的单字节尾部删除，没有任何代码或正文变化。

对交接给出的 8 个新 SHA-256 逐文件执行字节重建：

```text
当前文件字节 + 1 个 LF = 清理前文件字节
重建结果 SHA-256 = 交接前冻结 SHA-256
```

8/8 全部精确匹配，且每个文件都只减少 1 字节：

| 文件 | 清理前 SHA-256 | 清理后 SHA-256 | 字节变化 |
|---|---|---|---|
| `RunTypes.ts` | `1549B6D899013A66E027B74B46E4A53DC030FFA35E70ADE3D293474D30CAAF21` | `F524AF1C13AE7F04FAF4FC826881B6B53907CC3632B7AB480E0543745564CC51` | `-1` |
| `SeededRandom.ts` | `5FA11CCAAEC5616022CE6F98ECCDF7F07D962FD9251EB3DD8ACAE75DC10A5C8B` | `7A57078EAA617CFCD8949B027FBFCEE9AD0F5097819EB8A15540F685779EA2EE` | `-1` |
| `V03Content.ts` | `0DE3E844DB817E504B24F377329CE92CBD58823D860F5EEB220FE1CD95BE22B2` | `B3EA0645B94742746F1B344F1A1A86E80D3C3AD6D33EDB12C6B5B8CC28E688CD` | `-1` |
| `RunModifiers.ts` | `CC3916A735AD17898B25BB0C5D64E731346CDF371945FBAE2C7D5A05244F1FB8` | `8A3E3BCBAFEE9E11EEA708C156D8FE393A217F8A454D604D35F53E4AE5593EF5` | `-1` |
| `RunSimulation.ts` | `150EC7B68FA503BA5A05E10665477D806BBA87F0116BEE8440D92BC6F65F7E4C` | `E7C2188A24BD1E38A193C5B20856F1653970C043E612FC3B5519048EB81D24EB` | `-1` |
| `v03-run.test.ts` | `8809827FBCB62894B987315E768B9ADB75652A8713FD47B6B35236D6CDB65CBF` | `D9D0D39EAD524B73E406D793F20C0A3D2A4D575552952C8F18C8F9CA0E7F3C4D` | `-1` |
| `v03-build-diversity.test.ts` | `1D136F6938F70D28ECF5859E668F8ED03A8F69BE233D862D353F1B2DE4C4D2E7` | `F80B4F9F6300BEA8EF9E2124E40A1F679425763BD7E75A2A1EC58119F5596499` | `-1` |
| `v03-rule-guard.test.ts` | `22259DC5681D0E5C06E354D47EF21C17630D54B2334DBDBE6532F97458BFBB0B` | `EF848BDF7409435BE445DBCCF67E6B960E87E6D6841E48D398151D6AD465263D` | `-1` |

`package.json` 未变化，仍为
`3E038A8C16375767413356AF2A8AA183E90E8E9B769BB285A62A0B606BAC17C6`。

对本次同批修改时间一致的 11 个文件进一步核对：

- 11/11 当前都以且仅以一个 LF 结束，不残留第二行 LF。
- 11/11 在内存中补回一个 LF 后，其完整 Git blob 均存在于对象库中，证明清理前字节确实存在。
- 11/11 当前长度都比该历史 blob 恰好少 1 字节。
- 这 11 个文件为 5 个生产 TS、3 个 V03 测试、3 份 T03 审查/返工记录。
- 6 个 Creator `.meta` 不在该变更组中，内容和 UUID 未变。

因此，Luna 描述的“仅删除末尾一个多余空行”与字节证据完全一致；没有混入空白位置变化、
换行风格重写、代码改动或文档正文改动。

独立复跑结果：

| 验证 | 结果 |
|---|---|
| `git diff --cached --check`（提交发生前） | 退出码 0，无空行警告 |
| `git show --check --format= HEAD` | 退出码 0 |
| `git diff --check` | 退出码 0 |
| `npm test` | 84/84 通过，0 失败 |
| Creator 3.8.8 TypeScript 5.8.2 | 退出码 0，无诊断 |

审查过程中，共享工作树由其他 Agent 并发完成了本地提交 `37741a5`
（T03 实现）和 `9f81df5`（T03 验收记录）；不是本审查执行的提交，也没有推送。
`37741a5` 包含的正是上述 EOF 清理后的字节快照，因此该提交仍符合复审通过条件。
本追加段发生在提交之后，只修改本复审报告，不改变代码、测试、`.meta` 或 T03 已提交内容。
