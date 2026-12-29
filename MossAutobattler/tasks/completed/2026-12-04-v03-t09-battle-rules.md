# V03-T09 BattleRuleSet 接入里程碑

> 完成日期：2026-12-04（Asia/Shanghai）
>
> 分支：`codex/moss-autobattler-v0.1`
>
> 基线提交：`015be9bb8f8fdf9ef5a4d8400bdbeadedb8f9897`
>
> 里程碑提交：`245221e`

## 交付内容

- 新增 `assets/scripts/core/BattleRuleRuntime.ts`，以通用事件、条件、动作和预算调度器执行首片规则。
- 将 `BattleRuleSet` 接入 `BattleSimulation`，实现 `initial-shield`、余烬死亡扩散、热震、余烬护壳、破壳回响、晶壳爆裂和霜裂。
- 战斗事件携带规则/来源/链深元数据；BattleTelemetry 记录规则触发、规则伤害、规则护盾、预算耗尽、最后触发和 trace。
- 完成 V0.2 独立 golden：team-shield、auto-shield、area-stun 与 3v3 基础事件均对齐 `71715b9`。
- 规则护盾、伤害和状态刷新采用冻结语义；死亡扩散以死亡单位为中心，致命死亡不可被规则治疗复活。
- RunSimulation 拒绝非法/互相矛盾的 ruleEvents 和 budget 摘要，校验原子只读。

## 验证证据

- 定向规则测试：39/39。
- V03 Run 测试：28/28。
- 完整 `npm test`：123/123，0 失败、0 跳过。
- Creator 3.8.8 TypeScript 5.8.2：`tsc --noEmit -p tsconfig.json` 退出码 0。
- `git diff --check` 与严格暂存检查退出码 0。
- V0.2 golden generator：`currentNoRule3v3.firstDifference=null`，325 events/victory。
- 四个固定 seed × 三路线双回放逐字段一致；100 seeds × 三路线 300/300 正常结束。
- 30 个 Run、90 场真实 BattleSimulation telemetry 回交 Run，全部成功。
- 三组正式交叉规则和反弹击杀后不眩晕回归通过。

## 独立审查历史

- 第一轮：3 P1 + 5 P2；第二轮：3 P1 + 2 P2；第三轮：1 P1 + 1 P2；最终聚焦复核通过。
- 审查报告位于 `tasks/handoff/2026-12-04-v03-t09-*.md`。
- 最终 11 个冻结文件哈希在审查前后一致；提交前仅清理 5 个新文件的多余 EOF 空行，复审确认每个文件恰好减少一个 0x0A。

## 已知边界

- `BattleGame`/UI 仍未接入 T09 规则运行时；尚无浏览器三场真实交互、视觉、输入阻断和 FPS/内存证据。
- Creator 内部 build task 与产物存在，但外层发布构建退出码尚未可靠取得。

本里程碑只关闭战斗规则运行时纯逻辑与遥测层；T05 仍必须完成 UI、真实运行、构建和性能验收。
