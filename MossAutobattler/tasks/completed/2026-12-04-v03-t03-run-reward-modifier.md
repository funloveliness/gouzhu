# V03-T03 Run、奖励与 Modifier 纯逻辑里程碑

> 完成日期：2026-12-04（Asia/Shanghai）
>
> 分支：`codex/moss-autobattler-v0.1`
>
> 基线提交：`71a36f834a84e02b7619ea2be5f0441f4d8687d6`
>
> 里程碑提交：`37741a5`

## 交付内容

- 新增 `assets/scripts/core/run/` 纯逻辑模块：Run 状态机、独立随机流、正式内容、通用 Modifier、规则触发守卫和战斗遥测校验。
- 实现三场 Run、两次奖励选择、三套稳定遭遇、三种构筑种子、九项正式奖励、七类战斗规则和三组交叉规则。
- 奖励选择不改变遭遇、敌人或 BattleSeed，只改变后续 ActorDefinition、路线标签和 BattleRuleSet。
- 空奖励池进入 `status=error / phase=run-error`；正式战斗结果必须提供 metrics 或 telemetry。
- Modifier、遥测计数、链深和触发预算均有有限性、业务范围、安全整数和内容来源校验。
- 新增三份 V03 测试，并纳入 `npm test`。

## 验证证据

- 最终 `npm test`：84/84 通过，0 失败、0 跳过。
- Creator 3.8.8 内置 TypeScript 5.8.2：`tsc --noEmit -p tsconfig.json` 退出码 0。
- 严格暂存检查：`git diff --cached --check` 退出码 0。
- 固定 seed 双回放逐字段一致；奖励 A/B 保持遭遇、敌人和 BattleSeed 相同，仅 RuleSet 改变。
- 1000 个 seed × 3 个起源共 3000 条完整路径、9000 场状态转换和 6000 次奖励选择，0 失败。
- 五个脚本及 `run/` 目录均使用 Creator 生成的真实 `.meta`，UUID 唯一。
- V0.2 原有 43 项回归继续通过。

## 独立审查

- 第一轮：无 P0；3 个 P1、5 个 P2，已全部返工关闭。
- 第二轮：发现数值范围、遥测聚合/链深和起始护盾 selector 三个 P1，以及两个 P2；已全部返工关闭。
- 第三轮：通过；仅剩 `RuleTriggerGuard` 接受小数 chainDepth 的不阻断 P2。
- 最终聚焦复审：通过；链深检查使用 `Number.isSafeInteger`，非法值不消耗预算且不改变最后触发状态。
- 提交前严格暂存检查发现 11 个新文件末尾多余空行；仅删除 EOF 空白后重新通过 84/84、tsc 和 `git diff --cached --check`，未改变代码语义。
- 报告位于 `tasks/handoff/2026-12-04-v03-t03-*.md`。

## 已知边界

- `BattleRuleSet` 尚未接入 `BattleSimulation`；灼烧扩散、破盾治疗/眩晕、热震增伤等仍只有装配与守卫证据，没有实际战斗触发证据。
- UI、浏览器三场流程、完整 Web 构建、视觉、性能和长时间稳定性属于后续 T04/T05。
- 内部 Creator build task 曾生成产物，但外层进程记录 `SIGTERM` 且未返回可靠退出码；该次结果不作为完整构建通过。

本里程碑只关闭纯逻辑层，不代表 V0.3 完成。
