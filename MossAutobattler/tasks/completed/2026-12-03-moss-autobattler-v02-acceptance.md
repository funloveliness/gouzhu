# MossAutobattler V0.2 正式验收与稳定性测试

> 验收记录日期：2026-12-03（Asia/Shanghai）
> 分支：`codex/moss-autobattler-v0.1`
> HEAD：`a154208c886d5844b8d0cc5dd8c227ae54ee6e81`

## 结论

- 六项授权的战斗逻辑修复均通过回归测试；默认测试为 43/43。
- Creator TypeScript 检查、1000 个固定时间步种子扫描与最终独立代码复审通过。
- Git 集成清单已更新；没有暂存、提交或推送。
- 本任务作为 V0.2 逻辑与自动化验收、集成准备已完成。Web Desktop build task 产生了新产物，但外层进程退出码为 36；浏览器只完成页面加载级 smoke，没有战斗交互或人工视觉验收，因此不等于完整发布验收。

## 实施与复审

- Codex_小肥鱼先新增 `tests/battle-review-regressions.test.ts` 的两项 TDD 用例。RED 复跑时 6 项通过、1 项按预期失败：反弹致死后目标实际眩晕 0.8 秒，期望 0。
- Codex_大肥鱼仅在 `BattleSimulation.performAttack()` 的 `stunOnHitChance` 条件中增加 `source.alive`，不改动其他测试或文档。
- Codex_Luna 独立检查实际代码差异并复跑 GREEN；之后 Codex_小肥鱼独立审查最终生产差异及测试，确认存活攻击者仍会眩晕、反弹致死攻击者不会再眩晕，未发现阻断问题。
- `tests/battle-review-regressions.test.ts` 从 5 项增至 7 项。默认入口仍为四份测试文件，总数同步为 43。

## 验证结果

- RED：`node --no-warnings --experimental-strip-types --test tests/battle-review-regressions.test.ts`，6 pass / 1 expected fail。
- GREEN 定向回归：同一命令，7/7 通过。
- 默认完整测试：`npm test`，43/43 通过。
- Creator 3.8.8 TypeScript：README 记录的 `tsc --noEmit -p tsconfig.json` 命令退出码 0，无诊断；根 `tsconfig.json` 排除了 `tests/`。
- 稳定性扫描：正式 3v3 配置、种子 0–999、固定 `1/30s` 步长；1000 场均结束，无非有限值、越界、HP/alive 不一致或终局死亡目标引用；最慢模拟时间约 13.0667 秒。
- `git diff --check` 退出码 0；只有仓库既有 LF→CRLF 提示。

## Creator 构建与浏览器 smoke

- 首次直接启动 `CocosCreator.exe --build` 后，主进程日志出现重复 `EPIPE`，约占用 9 GB 内存且产物未更新。Luna 停止了这次启动的精确 Creator 进程树。
- 随后使用隐藏窗口并重定向 stdout/stderr 的受控执行。Creator 3.8.8 Web Desktop 内部 `moss-web` build task 日志显示 4.216 秒完成，`build/moss-web/index.html` 更新于 22:06:02；外层 Creator 进程退出码仍为 36。
- 受控构建日志记录 `OTA_LOGIN_REQUIRED`、构建参数校验提示，以及 build-script 子进程 `SIGTERM`；故只确认内部 build task 结束并产生产物，不称外层构建退出码为 0。
- 最新构建产物经绑定 `127.0.0.1` 的临时 HTTP 服务验证：HTTP 200，标题 `Cocos Creator | MossAutobattler`，存在 `GameCanvas`（CSS 1280×960，backing 2560×1920）。Orca 浏览器 console/network 查询无条目。没有测试战斗操作、控件交互或完成视觉人工验收。临时 HTTP 服务与浏览器 tab 已关闭。

## 文档与 Git 集成准备

- `AGENTS.md` 已更新团队分工：Codex_大肥鱼主力开发，Codex_小肥鱼固定辅助；OpenCode_Free 停用；补充独立审查、文件隔离、不可用时如实报告及不得擅自产生费用规则。
- `README.md` 与 `docs/development-standards.md` 已更新为 43 项；`docs/architecture.md` 已列出稳定性与回归测试；`PROJECT_CONTEXT.md` 与本记录同步当前状态。
- 候选集成分组见当时 `tasks/current.md` 中的集成准备记录。`settings/v2/packages/cocos-service.json` 身份为“未知游戏/UNKNOW”、归属不明；`$null` 与 `.creator/asset-template/` 也不应盲目纳入。
- 当前分支无 Git remote，暂存区为空。没有执行 `git add`、`git commit` 或 `git push`。V0.2 工作仍是共享工作树改动，不代表已合入基线。

## V0.3 规划研究

候选方案已另存为 [`V0.3 规划研究`](2026-12-03-v0.3-planning-research.md)，没有编写 V0.3 实现代码：

- **A：** 优先提高 AI 稳定性与调试可观察性；若 V0.3 目标是改善现有原型可靠性，建议先选此项。
- **B：** 将特性/进化修饰叠加到现有行为 Profile；实施前需先决定局内/局外成长、叠加、撤销、重开与存档规则。
- **C：** 扩展混合阵容与单位数量，先以数据验证规模和站位，不自动附加 A*、导航网格或空间哈希。

首要目标、阵容规模、最终画布/屏幕方向与 `lowest-shield` 语义仍需项目所有者决定；以上仅为候选研究，不是已批准规格。

## 遗留风险

- Web Desktop 外层 Creator 进程退出码 36 未解释，虽 build task 内部完成并产生产物；没有完整战斗交互或人工视觉验收。
- `lowest-shield` 配置名与按 HP 比例挑选目标的实现不一致，语义待确认。
- 场景 Canvas `960×640` 与 Web Desktop 构建尺寸 `1280×960` 存在差异；产品最终分辨率未定。
- 1000 种子扫描仅覆盖当前 3v3 和 `1/30s` 步长；不同帧率、多单位、移动端真机及长时间战斗尚缺证据。
