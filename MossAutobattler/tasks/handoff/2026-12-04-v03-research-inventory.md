# V0.3 既有研究与跨游戏机制盘点交接

> 负责人：Codex_小肥鱼
>
> 日期：2026-12-04（Asia/Shanghai）
>
> 状态：研究盘点与首个纵向切片测试设计已完成；未修改生产代码、团队规则或任务总表

## 1. 交付物

- [既有研究盘点与缺口审查](../../docs/V0.3/research/2026-12-04-existing-research-inventory.md)
- [跨游戏机制对照](../../docs/V0.3/research/2026-12-04-cross-game-mechanisms.md)
- [首个纵向切片独立测试设计](2026-12-04-v03-first-slice-test-design.md)
- 本交接记录

## 2. 实际读取

完整读取：

- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `docs/architecture.md`
- `docs/development-standards.md`
- `tasks/current.md`
- `README.md`
- `docs/V0.1-阶段报告.md`
- `docs/V0.2-阶段报告.md`
- `tasks/completed/2026-12-03-moss-autobattler-v02-acceptance.md`
- `tasks/completed/2026-12-03-v0.3-planning-research.md`
- `tasks/completed/2026-12-03-project-context-docs.md`
- `tasks/completed/2026-12-03-dual-codex-team-config.md`
- `docs/superpowers/plans/2026-12-03-moss-autobattler-v0-1.md`
- `docs/V0.3/00-product-brief.md`
- `docs/V0.3/01-first-vertical-slice.md`
- `docs/V0.3/02-architecture-decisions.md`
- `docs/V0.3/03-validation-strategy.md`
- `docs/V0.3/04-first-slice-ui-flow.md`
- `docs/V0.3/05-first-slice-content.md`
- `docs/V0.3/architecture-assessment.md`
- `docs/V0.3/06-battle-rule-interface.md`
- `docs/V0.3/07-first-slice-open-decisions.md`
- `tasks/handoff/2026-12-04-v03-technical-baseline.md`

代码边界核对：

- `assets/scripts/core/BattleTypes.ts`
- `assets/scripts/config/BattleConfig.ts`
- 当前核心、配置和界面文件规模；完整读取主战斗实现的需要由后续实际 diff 审查补齐

最初盘点时未找到：

- 已有的正式跨游戏研究。
- 单位进化、融合、特性、遗物、局外成长或长期存档规格。
- V0.3 已实现的 Run/Reward/Modifier 代码或测试；盘点进行中，大肥鱼已开始并行创建 `RunTypes.ts`、`SeededRandom.ts` 和两份 V0.3 测试，故该半成品不作为研究依据。

## 3. 实际访问来源

已访问并返回 HTTP 200 的来源：

- `https://www.playbalatro.com/`
- `https://store.steampowered.com/app/2379780/Balatro/`
- `https://www.supergiantgames.com/games/hades/`
- `https://store.steampowered.com/app/1145360/Hades/`
- `https://store.steampowered.com/app/250900/The_Binding_of_Isaac_Rebirth/`
- `https://store.steampowered.com/app/1092790/Inscryption/`
- `https://teamfighttactics.leagueoflegends.com/en-us/news/dev/dev-tft-magic-n-mayhem-learnings/`
- `https://www.sohu.com/a/1097485142_116000`
- `https://store.steampowered.com/app/4459590/Slotbound/`
- `https://store.steampowered.com/app/1973800/_/`
- `https://www.ballxpit.com/`
- `https://store.steampowered.com/app/2062430/BALL_x_PIT/`
- `https://store.steampowered.com/app/5245810/ForgeTax/`
- `https://store.steampowered.com/app/2427700/Backpack_Battles/`
- `https://store.steampowered.com/app/1404850/Luck_be_a_Landlord/`
- `https://store.steampowered.com/app/1811990/Wildfrost/`

未找到可靠公开机制说明：无；上述样本均有官方商店/官网或媒体实测依据。个别样本的更深层设计者访谈未取得，因此相关结论只使用官方高层描述并标为“个人推断”。

## 4. 关键结论

1. 现有 V0.2 可以复用战斗、AI、事件和固定 seed，但必须先完成 Run、Reward、Modifier 和三场闭环。
2. 跨游戏样本共同支持“条件组合、机会成本、玩家控制随机、可解释反馈、局外解锁而非数值碾压”。
3. 首片继续维持三条路线，并保留三个交叉规则；首批主要证据建议使用 `cross-ember-shell` 与 `cross-thermal-shock`。
4. 首个切片的价值证明必须包含触发次数、贡献值和原因来源，不能只看胜负或文案。
5. 自动化和 UI 验收需要同时覆盖幂等、空池、非法选项、跨场泄漏、重开、窄屏和真实三场流程。

## 5. 冲突与需要 Luna 决策

1. **路线命名：** `07` 已冻结“余烬/共生/晶脉”。`01`、`03`、`04` 已同步；`02` 仍残留一处“晶化”，需 Luna 更新。
2. **跳过奖励：** `07` 已决定首片不支持跳过；`01` 仍有“skip reward”文字，需 Luna 删除，否则实现者会被两份文档拉扯。
3. **正式互斥：** `07` 已决定首片九奖励无正式互斥；隔离测试继续验证通用引擎。
4. **跨路线奖励入口：** `07` 已决定任意一侧即可选，选中后同时获得两侧 tags。
5. **触发预算：** `07` 已冻结链深 4、每步 32；当前 `RunTypes.ts` 已同步为 32，最终验收仍须由测试断言。
6. **旧任务状态：** `tasks/current.md` 仍写 V0.3 未批准/等待产品决定，应由 Luna 统一更新。
7. **选择历史与 BattleSeed 的关系：** 本轮交接要求“选择历史影响派生 seed”，但 ADR-002 与并行测试要求不同奖励选择不改变下一场 BattleSeed，以便 A/B 只比较构筑。建议解释为“选择历史进入后续 reward 流，encounter/battle 流保持独立”；若要求 BattleSeed 本身随选择变化，则必须修订 ADR 和 A/B 对照方式。

## 6. 首个纵向切片建议

- 先修文档冲突，再实现纯逻辑。
- 首片仅保留三路线、九奖励、三场战斗和三项交叉规则，不新增单位、地图、商店、存档或局外成长。
- 纯逻辑测试按 [测试设计](2026-12-04-v03-first-slice-test-design.md) 执行；UI 与 Web 流程必须另交证据。
- 首轮扫描以三路线 × 多 seed 记录胜率、时长、事件触发和关键贡献；具体平衡阈值由实测基线确定。
- 任一路线只靠无条件数值、无可解释触发、出现支配或无限链时，暂停内容扩展并返工。

## 7. 验证与 Git 边界

- 本轮仅新增四份研究/交接文档。
- 未修改 `assets/`、`tests/`、`AGENTS.md`、`PROJECT_CONTEXT.md`、`tasks/current.md`。
- 未处理 `$null`、`.creator/asset-template/`、`settings/v2/packages/cocos-service.json` 三个归属不明项。
- 未暂存、提交、推送、重置或清理。
- 文档尾随空白为 0；相对 Markdown 链接可解析；`git diff --check` 退出码 0，仅出现仓库既有 LF→CRLF 提示。
- 并行开发完成接线和兼容修复后，Luna 独立执行 `npm test` 为 64/64 通过；V0.1/V0.2 的 43 项和 V0.3 的 21 项全部通过。
- Creator 3.8.8 TypeScript 检查已由退出码 1 的 11 个 `includes/padStart` 错误修复为退出码 0、无诊断。
