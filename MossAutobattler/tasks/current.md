# 当前任务

> 最近核验：2026-12-04（Asia/Shanghai）。当前分支 `codex/moss-autobattler-v0.1`；T03 源码提交为 `37741a5`，T09 源码提交为 `245221e`，T10 源码提交为 `aa902a6`，当前 HEAD 以 `git log -1` 为准。三个归属不明的未跟踪项保持原样，禁止重置、清理或覆盖。

## 已完成并归档

- V0.2 正式验收与稳定性测试：[验收和集成准备记录](completed/2026-12-03-moss-autobattler-v02-acceptance.md)。逻辑/自动化验收通过；Creator build 外层退出码与完整游戏交互验收限制见风险记录。
- 双 Codex 团队规则更新：[任务归档](completed/2026-12-03-dual-codex-team-config.md)；项目规范位于 `AGENTS.md`。
- V0.3 初轮方向研究：[候选方案研究记录](completed/2026-12-03-v0.3-planning-research.md)。项目所有者现已授权团队自主决策并持续开发，不再等待阶段批准。
- V0.3 技术基线与首片设计：[技术基线归档](completed/2026-12-04-v03-technical-baseline.md)；产品纲要、纵向切片和架构 ADR 已落盘。
- V0.3 研究盘点与首片测试设计：[研究与测试设计归档](completed/2026-12-04-v03-research-and-test-design.md)。
- V03-T03 Run + Reward + Modifier 纯逻辑基础：[T03 里程碑归档](completed/2026-12-04-v03-t03-run-reward-modifier.md)；提交 `37741a5`，84/84、tsc、diff-check 与三轮独立审查均已完成。
- V03-T09 BattleRuleSet 接入战斗：[T09 里程碑归档](completed/2026-12-04-v03-t09-battle-rules.md)；提交 `245221e`，123/123、tsc、diff-check、V0.2 golden 和最终独立审查均已完成。
- V03-T10 BattleGame 与首片 UI 闭环：[T10 里程碑归档](completed/2026-12-04-v03-t10-ui.md)；提交 `aa902a6`，139/139、Creator tsc、产物门禁、四 viewport、真实三战、失败/重开、30 秒与 10 Run 及第二次独立审查均已完成。

## V0.3 持续研发（进行中）

### V03-M1 长 Run 主干、路线节点与局内经济

- **负责人：** Codex_大肥鱼（Run 数据/状态机与 UI 生命周期实现）；Codex_小肥鱼负责独立审查，OpenCode_Free 在可用时承担内容与测试设计。
- **状态：** 进行中。
- **前置基线：** T10 提交 `aa902a6`；T10 失败返工、UI 代际锁和真实浏览器闭环不得回退。
- **目标：** 将固定三战升级为单局 8-10 节点、至少 3 层路线选择、终点 Boss 的完整 Run，并打通生命、金币、商店、休整、事件、精英、Boss。
- **交付边界：** 确定性 RunMap；跨节点生命与金币；六类节点的真实选择和资源结算；地图、商店、休整、事件和长 Run 结算 UI；重开清理；T10 全量回归。
- **硬约束：** 节点/资源操作原子且幂等；路线选择不能污染既定 battle seed 流；禁止商店、刷新或事件重复领取套利；路径不存在死路或跳过 Boss；新增战斗效果继续走通用 Modifier/RuleSet，不写单位或奖励 ID 特判。
- **验证：** 1000 seeds 地图结构；固定 seed 双回放；经济不变量；完整长 Run 至少含商店购买、休整、事件、精英和 Boss；浏览器真实点击/截图/console/network；Creator 3.8.8 tsc、导入、Web 构建、性能与 10 次重开趋势；T10 139 项回归。
- **设计依据：** `docs/V0.3/08-m1-long-run-decisions.md`（当前冻结契约）、`tasks/handoff/2026-12-04-v03-next-roadmap.md` 第 M1 节、`docs/V0.3/00-product-brief.md`、`docs/V0.3/03-validation-strategy.md`、`docs/V0.3/04-first-slice-ui-flow.md` 和 T10 里程碑。

## 状态维护规则

- 任务负责人负责及时向 Codex_Luna 提交进度、阻塞、依赖、审查和返工变化；Codex_Luna 是本文件唯一写入/整合者。
- 完成后将完整任务记录移至 `tasks/completed/`，并从本文件删除对应活动项。
- 若负责人或任务状态未确认，不要擅自改成「进行中」「已完成」或指定负责人。
