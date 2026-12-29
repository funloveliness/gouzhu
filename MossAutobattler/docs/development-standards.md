# 开发规范

> 本文把可观察到的工程事实与本团队后续约定分开说明。项目配置、代码与 Cocos Creator 3.8 官方手册冲突时，应先核实目标环境，不得把本机示例写成跨机器保证。

## TypeScript 与 Cocos Creator

- 项目当前目标引擎为 Cocos Creator 3.8.8。使用 Creator 3.x 的 `cc` 模块和组件模式，不混用 Cocos Creator 2.x 的 `cc.Class` 等旧写法。
- 组件只负责引擎生命周期、节点、输入和显示编排。战斗规则与单位配置放在 `assets/scripts/core/`、`assets/scripts/config/`，保持这些目录不依赖 `cc`；通过领域数据和 `BattleEvent[]` 与表现层交互。
- 需要新增 Cocos 组件时沿用 `@ccclass` 与 Creator 生命周期；生命周期内创建的全局输入/事件监听应在 `onDisable()` 或 `onDestroy()` 对应注销，并保持 `on`/`off` 的事件、回调和 target 一致。
- Creator 的 TypeScript 编译与 IDE/CLI 类型检查不是同一验证层。官方 3.8 手册说明 `tsconfig.json` 的多数选项不影响 Creator 编译，并建议不要显式改动继承得到的 `target`、`module`；本项目根 `tsconfig.json` 当前继承 `./temp/tsconfig.cocos.json`。更改这些选项前先核对 [Creator 3.8 tsconfig 说明](https://docs.cocos.com/creator/3.8/manual/zh/scripting/tsconfig.html)。
- 版本口径也需分开：官方 3.8 [语言支持手册](https://docs.cocos.com/creator/3.8/manual/zh/scripting/language-support.html)目前记载 Creator 支持 TypeScript 4.1.0；本机 README 所用 TypeScript 包为 5.8.2。未在目标编辑器运行时确认内部编译器版本前，不得把本机 `tsc` 包版本表述为 Creator 编辑器的实际编译器版本。
- 根 `tsconfig.json` 当前设置 `strict: false`、`skipLibCheck: true`、`allowImportingTsExtensions: true`，并排除 `tests/`。这些是现状，不代表 TypeScript 语法或运行时行为已被严格模式验证；测试必须单独运行。
- Creator 3.8 官方[语言支持说明](https://docs.cocos.com/creator/3.8/manual/zh/scripting/language-support.html)要求在类型/接口重导出等场景使用 `export type`，并列出 `const enum`、`export =` / `import =` 等限制。按目标 Creator 版本核对语言特性。
- 当前各模块的相对导入扩展名存在混用；`tests/` 使用 Node 原生 TypeScript strip 时的扩展名也不完全等同于 Cocos 组件代码。新增导入沿用同目录相邻模块的实际方式，不做顺手式全局统一；统一策略待另行确认。
- 配置优先扩展 `ActorDefinition.behavior` Profile，不以职业名字硬编码 AI 行为；新增规则须说明默认值和边界，并加入纯逻辑测试。

## 代码组织、命名与注释

- 遵循现有工程命名：文件和导出类型/类使用 PascalCase（如 `BattleSimulation.ts`、`RuntimeActor`）；变量与函数使用 camelCase；模块级常量使用全大写下划线（如 `ARENA_BOUNDS`）。
- 保持当前 TypeScript 风格：4 空格缩进、分号、单引号；不为单次用例增加抽象或重排无关代码。
- 注释和项目说明使用中文；注释解释意图、边界或非显然原因，不复述代码。技术标识符保持与源码一致。
- 新模块应能清楚说明职责和数据流。不要让核心逻辑直接操作节点、视图或 Creator 全局状态。

## 错误处理与日志

- 预期内的游戏状态拒绝（例如技能冷却、目标无效或战斗已结束）优先使用结构化结果/原因，例如 `SkillCastResult.reason`；正常战斗变化通过 `BattleEvent` 表达，不以异常控制流程。
- 引擎或环境异常须保留足够上下文，不能静默吞掉；遇到无法安全继续的错误应显式报告并让调用方决定如何处理。
- `console.log` 只用于初始化或明确的诊断信息；不要在逐帧路径、单位循环或高频事件中输出日志。临时调试输出在交付前移除或改为受控诊断。
- 新增边界行为时在测试中断言结果或失败原因，而不只检查日志文字。

## 资源与 `.meta`

- Cocos Creator 3.8 的[项目结构手册](https://docs.cocos.com/creator/3.8/manual/zh/getting-started/project-structure/)要求将 `assets/` 资源的 `.meta` 纳入版本控制；同版本的[meta 文件说明](https://docs.cocos.com/creator/3.8/manual/zh/asset/meta.html)明确包含 `assets/` 下的文件和目录。该 meta 说明页标注为转载内容，因此将其作为补充说明，并以目标 Creator 编辑器的实际导入结果核验。
- 团队约定：新增、移动或删除 `assets/` 下文件或目录时，通过目标 Creator 编辑器刷新/导入并检查对应 `.meta`；保留编辑器生成的资源标识，不手工伪造或随意重排 UUID，也不擅自重命名场景引用的脚本。
- 文档文件位于 `docs/` 和 `tasks/`，不是 Cocos 资源，不为它们生成 `.meta`。

## 测试、类型检查与构建要求

当前项目测试命令：

```powershell
npm test
```

该命令使用 Node 内置测试运行器，运行 `tests/battle-simulation.test.ts`、`tests/battle-ai-v02.test.ts`、`tests/battle-stability-v02.test.ts` 与 `tests/battle-review-regressions.test.ts`；当前共 43 项测试。修改战斗逻辑、单位配置或目标/移动规则后，必须运行并检查完整结果。

当前机器 README 中记录的 Creator TypeScript 检查命令：

```powershell
node "D:\AI\CocosEditors\Creator\3.8.8\resources\app.asar.unpacked\node_modules\typescript\bin\tsc" --noEmit -p tsconfig.json
```

本机该 TypeScript 包为 5.8.2；此命令是本机静态类型检查，不替代 Creator 编辑器导入、预览或实际构建。换机器或编辑器版本后，先核对路径与实际版本。改动组件、场景、`.meta`、Creator 配置或表现层时，除相关测试和类型检查外，还要使用 Cocos Creator 3.8.8 导入/预览；涉及构建流程时运行目标平台构建并保存本轮结果。纯逻辑测试不能证明场景可运行。

仓库当前未配置 lint、格式化或覆盖率 npm 脚本；不得把未配置的工具写成强制 CI 检查。新增依赖或自动化流程需单独审查。

## Git 分支、提交与代码审查

### 当前可核实状态

- 当前分支为 `codex/moss-autobattler-v0.1`，HEAD 为 V0.1 基线提交。
- 本地未配置 Git remote；当前工作树有未提交的 V0.2 代码、配置与报告改动。负责人和审查状态见 [`tasks/current.md`](../tasks/current.md)。
- 以上是检查时状态，不代表正式分支策略、远端流程或 CI 配置。

### 团队约定

- 每个任务由一个负责人在独立分支或工作区完成；分支名建议使用 `feature/<短任务名>`、`fix/<短任务名>` 或 `docs/<短任务名>`。不要多人同时写同一文件。
- 提交前检查 `git status --short --branch` 与 `git diff`；只暂存本任务明确负责的路径，不覆盖或暂存他人改动。
- 提交说明采用 `<类型>: <简短说明>`，例如 `feat: ...`、`fix: ...`、`docs: ...`、`test: ...`。这是团队约定，不是已有 Git hook 强制规则。
- 代码合并前由非作者检查需求、改动范围、测试和类型检查结果；涉及 Creator 场景/资源时还要核验编辑器导入或构建证据。审查问题必须由负责人修复并重新验证。
- 当前没有配置 Git remote，因此本地无法核实远端 PR、分支保护或 CI 状态。不得声称自动检查已替代人工审查；推送、合并或重写共享分支历史必须遵守任务授权。

## 官方参考

- [Cocos Creator 3.8 语言支持](https://docs.cocos.com/creator/3.8/manual/zh/scripting/language-support.html)
- [Cocos Creator 3.8 tsconfig](https://docs.cocos.com/creator/3.8/manual/zh/scripting/tsconfig.html)
- [Cocos Creator 3.8 生命周期回调](https://docs.cocos.com/creator/3.8/manual/zh/scripting/life-cycle-callbacks.html)
- [Cocos Creator 3.8 输入事件系统](https://docs.cocos.com/creator/3.8/manual/zh/engine/event/event-input.html)
- [Cocos Creator 3.8 项目结构](https://docs.cocos.com/creator/3.8/manual/zh/getting-started/project-structure/)
- [Cocos Creator 3.8 meta 文件说明（页面注明为转载）](https://docs.cocos.com/creator/3.8/manual/zh/asset/meta.html)
