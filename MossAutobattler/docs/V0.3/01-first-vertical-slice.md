# V0.3 首个纵向切片设计

> 状态：已批准执行，2026-12-04。目标是以最小范围打通完整的局内 Roguelike 数据流；不是 V0.3 最终玩法范围。

## 玩家流程

1. 新开局生成固定可复现的 Run seed。
2. 玩家从三个“构筑种子”中选择一个：
   - **余烬**：强化攻击与灼烧。
   - **共生**：强化护盾、治疗与持续作战。
   - **晶脉**：强化控制、反击与护甲。
3. 使用选中种子修正现有 3v3 友军，进入战斗。
4. 战斗沿用现有自动战斗、暂停、集火、主动技能和预备替换。
5. 胜利后获得三选一构筑奖励；失败则本局结束。
6. 奖励应用到队伍后进入下一场，连续三场战斗后完成本局。
7. 显示本局构筑摘要和重开入口；重开清空全部局内临时状态。

首个切片只有一条固定三场路线，但必须拥有真实的状态推进、奖励选择和跨战斗效果，而不是只更换展示文案。

## 构筑路线

### 余烬

- `burn` 触发获得额外伤害或扩散。
- 强化高频攻击、灼烧持续时间和多目标覆盖。
- 风险：低生存，强依赖单位存活和触发频率。

### 共生

- 护盾量、护盾持续时间或破盾反馈获得增强。
- 强化辅助单位与全队持续作战。
- 风险：爆发不足，需要管理护盾覆盖时机。

### 晶脉

- 眩晕、反弹或减伤形成控制反制。
- 强化近战承伤后的反击效果。
- 风险：面对远程和免疫控制敌人时效率降低。

### 交叉构筑

在单局中选择两条路线的奖励后解锁交叉效果，例如“灼烧伤害可延长护盾持续时间”或“护盾破裂触发范围眩晕”。交叉效果必须由数据条件触发，并由事件和测试验证。

## 核心状态

```text
RunState
  runSeed
  status: active | victory | defeat | error
  encounterIndex
  maxEncounters
  selectedBuildSeedId
  acquiredRewardIds[]
  pendingRewardChoices[]
  battleOutcome
  rewardOfferOrdinal
```

### 状态转换

```text
boot
  → choose-build-seed
  → battle-ready
  → battle-running
  → battle-resolved
       victory + reward available → reward-choice
       victory + final battle    → run-victory
       defeat                    → run-defeat
  → reward-choice
       choose reward → apply modifier → next battle-ready
  → run-victory | run-defeat
       restart → new seeded boot
  → run-error（内容配置或遥测不可恢复）
       restart → new seeded boot
```

非法转换返回结构化原因，不使用异常控制正常游戏流程。

`run-error` 只用于不可由玩家操作恢复的内容/数据错误，例如合法奖励候选为零或已接受战斗遥测自相矛盾。进入该状态必须保留可审计错误和已经发生的战斗记录，允许重新开局，但禁止继续选择奖励或开始下一战。不得存在 `phase=reward-choice` 且候选为空的合法状态。

## 内容模型

### BuildSeedDefinition

- 稳定 `id`、名称、说明、主题和颜色。
- 一组静态 `ModifierDefinition`。
- 可与奖励形成交叉效果时使用的 tags。

### RewardDefinition

- 稳定 `id`、标题、说明、稀有度和 tags。
- 奖品由一组 `ModifierDefinition` 组成。
- 可选前置条件、互斥条件和最大层数。

### ModifierDefinition

首个切片先支持有限、可测试的修正：

- 按队友或 archetype 修改攻击、最大生命、攻击间隔。
- 修改灼烧伤害/持续时间。
- 修改护盾量/持续时间。
- 修改眩晕持续时间或控制抗性。
- 修改反弹概率/伤害。
- 增加战斗开始时的一次性状态。

不得为每个奖励新增独立分支；无法映射到通用修正的奖励暂不进入首个切片。

### RewardOffer

- 由 run seed、encounter index 和 offer ordinal 派生。
- 三项目标奖励，选项稳定可复现。
- 已选奖励遵循最大层数、互斥和前置条件。
- 至少一个选项属于当前已选路线，至少一个可引导转型；池不足时允许更少但必须明确记录。

## 模块边界

建议文件结构如下，具体命名可在实现前由技术基线校准：

```text
assets/scripts/core/run/
  RunTypes.ts          # Run、奖励、修正和状态转换类型
  SeededRandom.ts      # 可复现随机流
  V03Content.ts        # 构筑种子、奖励和交叉效果数据
  RunModifiers.ts      # 将修正应用到 ActorDefinition
  RunSimulation.ts     # 纯逻辑局内状态机
assets/scripts/view/
  RunHud.ts            # 构筑选择、奖励选择、局内进度和结算界面
assets/scripts/
  BattleGame.ts        # 将 RunSimulation 接入现有战斗生命周期
tests/
  v03-run.test.ts      # 状态机、随机、修正与重开测试
  v03-build-diversity.test.ts # 路线差异和交叉效果测试
```

`core/run/` 不依赖 Cocos `cc`。`BattleGame` 负责把 Run 状态映射到 `BattleSimulation` 和 UI，不把节点状态写入 RunState。

## 随机与确定性

- Run 和每场战斗使用不同派生 seed，避免奖励选择改变上一场战斗结果。
- 同一 run seed、构筑种子选择和奖励选择序列必须产生相同后续奖励与战斗 seed。
- 战斗内随机继续由 `BattleSimulation` 的 seed 驱动。
- offer 选择算法不得依赖对象遍历顺序、时间戳或全局 `Math.random()`。

## 战斗修饰的应用方式

1. RunSimulation 根据当前奖励生成 `BattleActorDefinition[]`。
2. 修正应用顺序固定：基础数据 → 构筑种子 → 奖励（按获取顺序）→ 条件交叉效果。
3. 所有倍率使用明确的加算/乘算规则并钳制合法范围。
4. 最小生命、攻击间隔和持续时间不得降到零或负数。
5. 每场战斗创建新的 `BattleSimulation`；上一场死亡、冷却、状态和随机进度不得泄漏。

## UI 最小要求

- 开局三选一构筑种子卡片。
- 战斗 HUD 显示当前第几场、路线 tag 和已选构筑组件。
- 胜利后显示三项奖励及不可选原因。
- 奖励选择后显示简短反馈，并进入下一场。
- 本局胜利/失败显示构筑摘要和重开按钮。
- UI 必须支持当前桌面分辨率，并为窄屏布局保留可扩展结构。

## 自动化验收

必须至少覆盖：

1. 同一 seed 与相同选择序列生成相同 offer 和战斗结果。
2. 不同构筑种子会修改实际 `ActorDefinition`，不仅是文案。
3. 选择奖励后，下一次战斗的单位数据确实包含修正。
4. 最大层数、互斥和前置条件生效。
5. 三场胜利进入 run-victory；任一场失败进入 run-defeat。
6. 非法选择不推进状态，并返回明确原因。
7. 重开清空已选奖励、战斗状态和随机进度。
8. 三种路线的关键战斗指标存在可测差异。
9. 共生交叉效果只在条件满足时触发。
10. 连续运行多个 seed 时无奖励池耗尽、无死循环、无非法数值。

## 独立审查与完成标准

- 小肥鱼独立检查实际 diff、状态转换、确定性、修正边界和测试是否真正覆盖路线差异。
- 大肥鱼执行 `npm test`、Creator 3.8.8 TypeScript 检查和实际 Web 运行验证。
- 小肥鱼单独运行关键测试并检查浏览器交互证据。
- 构建、交互或视觉未验证项必须保留，不能以逻辑测试代替实际运行。
- 首片完成后立即回收问题并进入下一系统，不宣布 V0.3 完成。
