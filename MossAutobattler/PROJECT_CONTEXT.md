# MossAutobattler 项目背景

> 核验基线：2026-12-04。本文描述当前 V0.3 开发阶段；实现进度、风险与验证证据以 `tasks/current.md`、当前代码和最新命令结果为准。

## 项目定位与核心玩法

MossAutobattler 是一款基于 Cocos Creator 的 2D 斜俯视实时自动战斗沙盒。当前原型固定在古树遗迹竞技场，玩家观察战斗、暂停、指定集火目标、释放主动技能，并可在暂停期间用预备单位替换当前血量比例最低的存活友军。

当前样例战斗由 3 名我方单位（苔灯兽、焰尾兽、晶角兽）对阵 3 名敌人，另有 1 名预备位。战斗核心处理自动寻敌、移动、普通攻击、技能与状态、死亡和胜负结算；用户可暂停/继续、点选敌人集火、使用技能、替换预备位并重新开始。

## 当前开发阶段与 Git 状态

- **当前开发目标：** 正式进入 V0.3 自主持续研发。首先打通“构筑种子选择 → 三场自动战斗 → 战后三选一奖励 → 构筑修饰 → Run 结算 → 重开”的可玩闭环，再扩展路线、资源、单位、特性、进化、局外成长和发布准备。
- V0.2 已作为本地基线提交 `a935f93`（`feat: complete MossAutobattler v0.2`）。该基线包含数据化 AI、软避让、43 项默认测试、V0.2 阶段报告与验收记录；本地分支为 `codex/moss-autobattler-v0.1`，仓库没有 remote，不进行推送。
- V0.2 已验证：`npm test` 43/43、Creator 3.8.8 TypeScript 检查退出码 0、固定 `1/30s` 步长的 1000 种子扫描无核心不变量异常、最终独立复审通过。
- 历史 Web Desktop 构建曾出现外层进程退出码 36，并伴随 OTA 登录、参数提示和 build-script `SIGTERM`；即使内部 build task 产生产物，也不视为完整构建成功。V0.3 每个涉及场景/UI 的里程碑必须重新记录构建与浏览器交互证据。
- 当前 V0.3 产品纲要、首个纵向切片、架构 ADR、验证策略、内容规格和 UI 流程见 `docs/V0.3/`。实现状态与任务所有权以 `tasks/current.md` 为准。

## 技术栈与运行环境

| 项目 | 已核实信息 |
|---|---|
| 引擎 | Cocos Creator 3.8.8；根目录 `package.json` 和 `project.json` 均记录 3.8.8 |
| 语言 | TypeScript；Cocos 组件通过 `cc` 引擎模块运行 |
| 逻辑测试 | 本机 Node.js 22.23.2；`npm test` 使用 Node 内置 `node:test` 和 `--experimental-strip-types`，无项目第三方测试依赖 |
| 类型检查 | README 所指本机 TypeScript 包版本为 5.8.2；`tsconfig.json` 继承 `./temp/tsconfig.cocos.json`，当前设置 `strict: false`、`skipLibCheck: true`、`allowImportingTsExtensions: true`，并排除 `tests` |
| 构建目标 | README 提供 Cocos Creator 3.8.8 Web Desktop 命令行构建示例；实际编辑器路径因机器而异，使用前需核对 |
| 入口场景 | `assets/scenes/BattleScene.scene`；场景中有 Canvas 和 Camera，Canvas 上挂载 `BattleGame` 启动组件 |

项目内核心逻辑和配置当前不依赖 Cocos `cc` 模块，因而可由 Node 原生测试直接验证；场景、输入和显示仍须用 Creator 环境验证。

## 已确认的产品与技术决策

- 当前是单竞技场、固定 3 对 3 的可玩原型，另提供一个暂停期间使用的友军预备位。
- 战斗核心使用数据配置；移动、索敌、避让行为放在 `ActorDefinition.behavior` Profile 中，不按职业显示名称分支。
- 视图由运行时创建，当前占位画面使用 Cocos `Graphics` 与 `Label`；没有正式角色美术、Spine 动画或音频资产。
- 当前战斗核心没有行为树、A*、导航网格或物理碰撞实现；树木等场景元素不应被假定为寻路障碍。
- V0.3 首个切片先使用现有单位验证构筑规则，不批量增加单位；完整成长、进化、融合、随机地图和局外经济按阶段扩展。
- RunState 与单场 BattleSimulation 分离；奖励、敌人和战斗使用独立派生随机流；构筑效果需带稳定来源和触发预算。
- 奖励和构筑效果优先使用数据、标签和通用修正表达，禁止按单位实例 ID 堆叠职业硬编码。

## 约束与自主决策边界

- 分辨率记录不一致：`BattleScene.scene` 中 Canvas 的 `UITransform` 为 `960 × 640`；`docs/V0.2-阶段报告.md` 将游戏设计画布写为 `1280 × 960`。最终设计分辨率、宽高比和横竖屏目标均待确认，不能把任一数值写成产品定案。
- TypeScript 工具链口径需区分：本机 README 命令使用的 TypeScript 包为 5.8.2；Cocos Creator 3.8 官方[语言支持手册](https://docs.cocos.com/creator/3.8/manual/zh/scripting/language-support.html)目前记载 Creator 支持 TypeScript 4.1.0，并说明 `tsconfig` 对 Creator 编译的影响有限。编辑器内部实际使用的编译器版本尚未在本机运行时核实。该本机 `tsc` 检查不替代 Creator 导入、预览或构建验证。
- 项目所有者已授权 Codex 团队自主决定普通玩法、设计、技术、实现、测试、重构和优化问题，不需要逐阶段确认。外部权限、不可恢复数据和必须由所有者提供的资源仍属于阻塞边界。
- `lowest-shield` 的名称与按 HP 比例选择行为不一致；后续涉及治疗/护盾选择时由团队结合测试记录语义并选择更准确的稳定 ID，不沿用误导命名。
- 1000 种子扫描仅覆盖当前 3v3 配置与固定 `1/30s` 步长；不同步长、更多阵容、长时间战斗、移动端真机、不同屏幕比例及极端围堵场景仍缺少本轮证据。阶段报告中的历史结论只适用于其记录的测试条件。

## 相关文档

- 项目使用、测试和构建入口：[README.md](README.md)。
- 历史交付证据：[V0.1 阶段报告](docs/V0.1-阶段报告.md)、[V0.2 阶段报告](docs/V0.2-阶段报告.md)；它们用于了解历史验收，不替代当前源码或当前 Git 状态。
- 原型实施计划：[V0.1 实施计划](docs/superpowers/plans/2026-12-03-moss-autobattler-v0-1.md)。
- V0.3 当前规格：[产品纲要](docs/V0.3/00-product-brief.md)、[首个纵向切片](docs/V0.3/01-first-vertical-slice.md)、[架构决策](docs/V0.3/02-architecture-decisions.md)、[验证策略](docs/V0.3/03-validation-strategy.md)、[UI 流程](docs/V0.3/04-first-slice-ui-flow.md)、[首片内容](docs/V0.3/05-first-slice-content.md)。
- V0.3 初轮方向研究：[历史候选方案](tasks/completed/2026-12-03-v0.3-planning-research.md)，其未决项已被当前自主决策和规格取代。
- 技术模块与数据流：[`docs/architecture.md`](docs/architecture.md)
- 编码、测试与 Git 规范：[`docs/development-standards.md`](docs/development-standards.md)
- 当前任务与未决事项：[`tasks/current.md`](tasks/current.md)
- 团队协作入口：[`AGENTS.md`](AGENTS.md)
