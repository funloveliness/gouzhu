# V0.3 技术基线与首个增量交接

> 交接日期：2026-12-04（Asia/Shanghai）
> 负责人：Codex_大肥鱼
> 状态：技术基线完成；后续按 V03-T03 进入纯逻辑实现
> 详细评估：`docs/V0.3/architecture-assessment.md`

## 1. 任务边界

本阶段只读取现有项目并写入技术评估与交接记录。

- 未修改 `AGENTS.md`、`PROJECT_CONTEXT.md`、`tasks/current.md`。
- 未修改任何 V0.2 业务代码、测试或 Creator 资源。
- 未暂存、提交、推送、重置或清理既有改动。
- 当前工作树仍有 V0.2 的未提交改动，必须原样保留。

## 2. Git 基线

- 分支：`codex/moss-autobattler-v0.1`
- HEAD：`a154208c886d5844b8d0cc5dd8c227ae54ee6e81`
- 最近提交：
  - `a154208 docs: establish MossAutobattler collaboration context`
  - `4e42a64 feat: deliver moss autobattler v0.1`
  - `bf325b4 docs: plan moss autobattler v0.1`
- 当前仓库无 Git remote。
- `git diff --check` 退出码 0；现有差异仅报告 LF→CRLF 提示。

## 3. 已读取资料

完整读取：

- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `docs/architecture.md`
- `docs/development-standards.md`
- `tasks/current.md`
- `docs/V0.2-阶段报告.md`
- `tasks/completed/2026-12-03-moss-autobattler-v02-acceptance.md`
- `tasks/completed/2026-12-03-v0.3-planning-research.md`
- `docs/V0.3/00-product-brief.md`
- `docs/V0.3/01-first-vertical-slice.md`
- `README.md`

代码与配置核对：

- `assets/scripts/BattleGame.ts`
- `assets/scripts/config/BattleConfig.ts`
- `assets/scripts/core/BattleTypes.ts`
- `assets/scripts/core/BattleSimulation.ts`
- `assets/scripts/core/BattleMovement.ts`
- `assets/scripts/core/BattleTargeting.ts`
- `assets/scripts/core/SoftAvoidance.ts`
- `assets/scripts/view/ActorView.ts`
- `assets/scripts/view/BattleHud.ts`
- `assets/scripts/view/ShapePainter.ts`
- `tests/` 下四份现有测试
- `package.json`、`project.json`、`tsconfig.json`
- `BattleScene.scene` 的 Canvas、Camera 和 `BattleGame` 引用

`docs/V0.3/` 和 `tasks/handoff/` 在本轮开始前不存在；两者已由 V0.3 工作创建。

## 4. 技术基线摘要

现有系统是固定单场 3v3：

```text
BattleScene → BattleGame → BattleSimulation(6 actors)
             → ActorView / BattleHud / 战斗事件
```

可复用能力：

- `core/` 与 `config/` 不依赖 Cocos `cc`，可由 Node 测试。
- 战斗 seed 可复现，固定时间步稳定性已有测试。
- AI 行为已数据化，战斗事件可驱动表现层。
- `BattleGame` 已承担引擎适配，HUD 与领域逻辑有初步分离。

V0.3 缺口：

- 没有 RunState、场次、初始构筑、奖励、资源或局内结算。
- 没有独立奖励随机流，现有战斗 LCG 不适用于完整 Run。
- 没有构筑修饰协议、触发来源、链预算或交叉效果。
- 没有单位标签、特性、进化、融合和实例边界。
- 没有战斗前选择、战后奖励、Run 总结和重新开局流程。
- 没有 Run 存档和版本迁移。
- 当前 6 单位 O(n²) 软避让可接受，但尚无规模证据。
- Creator Web Desktop 历史构建受外层退出码 36 和 OTA/SIGTERM 提示影响。
- `tsconfig.json` 为 `strict: false`，测试目录不在工程类型检查内。

## 5. 首个纵向切片

按 `docs/V0.3/01-first-vertical-slice.md`，首个切片必须是完整的三场 Run：

1. 新 seed 下从烬火、苔甲、晶脉中选择构筑种子。
2. 选择修正实际改变 `ActorDefinition`。
3. 进入第一场现有自动战斗。
4. 胜利后生成稳定三选一奖励。
5. 奖励应用到下一场单位数据，失败则结束 Run。
6. 三次胜利后进入 Run victory；重开清空全部临时状态。
7. 单局选择两条路线后，满足数据条件时激活交叉效果。
8. 同 seed 与同选择序列稳定复现，奖励选择不改变已结束战斗结果。

首个纯逻辑实现只允许新增：

- `assets/scripts/core/run/RunTypes.ts`
- `assets/scripts/core/run/SeededRandom.ts`
- `assets/scripts/core/run/V03Content.ts`
- `assets/scripts/core/run/RunModifiers.ts`
- `assets/scripts/core/run/RunSimulation.ts`
- 对应 Creator `.meta`
- `tests/v03-run.test.ts`
- `tests/v03-build-diversity.test.ts`
- `package.json` 测试入口

不得修改 `BattleSimulation.ts`、`BattleTypes.ts`、`BattleConfig.ts`。首片通过复制和解析 `ActorDefinition` 复用现有战斗，不用构筑逻辑污染 V0.2 核心。

## 6. 建议内部数据边界

- `RunTypes`：状态、构筑种子、奖励、修正、offer、结构化错误和战斗输入。
- `SeededRandom`：显式 seed、无 `Math.random()`、稳定整数和洗牌/抽样。
- `V03Content`：三条路线、奖励、互斥/前置条件和交叉效果。
- `RunModifiers`：固定顺序复制并修正单位定义，不修改基础配置对象。
- `RunSimulation`：纯状态机；只接收外部战斗结果，不自行推进逐帧战斗。

修正顺序固定：

```text
基础 ActorDefinition
→ 构筑种子
→ 按获取顺序的奖励
→ 条件交叉效果
→ 钳制和最终校验
```

Run、奖励和战斗 seed 必须分离。每个 `battle-ready` 状态生成独立 battle seed；奖励选择只影响后续构筑，不改写上一场结果。

## 7. 本轮命令与结果

- `npm test`
  - 43/43 通过，0 失败；用时约 0.30 秒。
- Creator TypeScript：

```powershell
node "D:\AI\CocosEditors\Creator\3.8.8\resources\app.asar.unpacked\node_modules\typescript\bin\tsc" --noEmit -p tsconfig.json
```

  - 退出码 0，无诊断。
- `git diff --check`
  - 退出码 0，仅 LF→CRLF 提示。

## 8. 后续依赖顺序

1. **V03-T03 纯逻辑**：Run/Reward/Modifier 状态机、确定性、三场流程和路线差异。
2. **V03-T04 UI 接入**：构筑选择、奖励选择、场次/构筑 HUD、Run 总结、重开。
3. **V03-T05 实战加固**：Creator 导入 `.meta`、构建、浏览器完整三场交互、独立审查和返工。
4. 后续增量再加入路线、资源、商店、存档、单位标签与特性、进化内容。

## 9. 审查关注点

- 奖励选择是否只修改后续战斗，且不改变已结束战斗或敌人生成流。
- 三种路线的 `ActorDefinition` 是否有非文案、可量化的差异。
- 最大层数、互斥、前置条件、钳制和交叉条件是否真实生效。
- 连续多 seed 是否可能耗尽奖励池、产生非法数值或循环。
- 重开是否清除选择、奖励、战斗结果和随机进度。
- `core/run/` 是否完全不依赖 Cocos，且没有修改共享基础配置对象。
