# 技术架构

> 依据 2026-12-03 工作树中的场景、TypeScript 源码、测试和阶段报告整理。未提交代码以当前文件为准；阶段报告中的历史验收结果不等于本轮重新构建。

## 项目目录与入口

```text
MossAutobattler/
├── AGENTS.md                         # Agent 协作入口
├── PROJECT_CONTEXT.md                # 项目背景与当前约束
├── assets/
│   ├── scenes/BattleScene.scene      # Canvas、Camera 与启动组件
│   └── scripts/
│       ├── BattleGame.ts             # Cocos 组件入口、场景与交互编排
│       ├── config/BattleConfig.ts    # 单位数据与行为配置
│       ├── core/                     # 无 Cocos 依赖的战斗逻辑
│       └── view/                     # Cocos 表现与 HUD
├── docs/                             # 架构、规范、阶段报告与实施计划
├── profiles/v2/                      # 编辑器本地配置
├── settings/v2/packages/             # Creator 项目设置
├── tasks/
│   ├── current.md                    # 当前工作与待确认项
│   └── completed/                    # 已完成任务归档
├── tests/                            # Node 原生逻辑测试
├── package.json                      # Creator 版本与 npm test 命令
├── project.json                      # Creator 项目标识与版本
└── tsconfig.json                     # IDE/CLI TypeScript 检查配置
```

`BattleScene.scene` 当前只有 Canvas、Camera 等基础场景节点，Canvas 挂载 `BattleGame`；战场、单位、特效和 HUD 由 `BattleGame` 在运行时创建，不应误认为场景文件内已经保存完整单位树。

## 模块职责

| 模块 | 职责 |
|---|---|
| `assets/scripts/BattleGame.ts` | Cocos 入口组件；创建 `BattleSimulation` 和运行时节点，处理战场输入，推进模拟，消费事件并刷新视图/HUD |
| `assets/scripts/config/BattleConfig.ts` | 定义竞技场边界、3 名活跃友军、1 名预备位、3 名敌人与其技能、被动和 AI Profile |
| `assets/scripts/core/BattleTypes.ts` | 领域类型：`ActorDefinition`、`RuntimeActor`、行为配置、`BattleEvent`、技能结果和战斗结果 |
| `assets/scripts/core/BattleSimulation.ts` | 维护战斗状态；处理计时器、攻击、伤害、护盾、灼烧、定身、技能、暂停、预备替换和结果判定 |
| `assets/scripts/core/BattleMovement.ts` | 按近战、远程或辅助行为生成接近、停带或后撤移动 |
| `assets/scripts/core/BattleTargeting.ts` | 在追击范围内选择目标，计算距离、当前目标迟滞和集火加成 |
| `assets/scripts/core/SoftAvoidance.ts` | 对存活单位进行成对软避让，限制修正速度并保护有效攻击距离 |
| `assets/scripts/view/ActorView.ts` | 将一个 `RuntimeActor` 绘制为占位单位，更新血条、护盾、状态与集火标记 |
| `assets/scripts/view/BattleHud.ts` | 创建和刷新暂停、技能、集火状态、预备位、结算及重开界面；将操作通过回调交给 `BattleGame` |
| `assets/scripts/view/ShapePainter.ts` | 共用 `Graphics`、`Label`、颜色、尺寸和图层辅助函数 |
| `tests/battle-simulation.test.ts` | V0.1 战斗核心回归测试 |
| `tests/battle-ai-v02.test.ts` | V0.2 移动、索敌、避让与配置完整性测试 |
| `tests/battle-stability-v02.test.ts` | 固定种子战斗的状态不变量、重复结果与终局稳定性测试 |
| `tests/battle-review-regressions.test.ts` | 死亡时序与软避让影响带回归测试 |

## 模块依赖与事件流

```text
BattleScene.scene
  └─ Canvas / BattleGame
       ├─ BattleConfig ───────────────────┐
       ├─ BattleSimulation                │
       │    ├─ BattleTypes                │
       │    ├─ BattleMovement             │
       │    ├─ BattleTargeting            │
       │    └─ SoftAvoidance               │
       ├─ ActorView ─────── BattleTypes   │
       ├─ BattleHud ─────── BattleSimulation
       └─ ShapePainter                     │
                                            │
             BattleSimulation.update() ────┘
                      │
                      └─ BattleEvent[] → BattleGame → ActorView / BattleHud
```

`BattleGame` 在 `start()` 中用 `ALL_BATTLE_DEFINITIONS`、固定种子 `20261203` 和 `ARENA_BOUNDS` 创建模拟器，随后构建战场、单位视图和 HUD。`update(dt)` 把帧时间切成最多 `1/30s` 的片段推进模拟；每片的战斗事件用于更新表现，之后刷新单位视图和 HUD。HUD 回调把暂停、技能、预备替换和重开请求交回入口组件。

`BattleSimulation.update()` 在暂停或战斗结束时不推进状态；它更新计时器、检查目标、按需重选目标、移动并攻击，随后应用软避让、判定胜负并返回 `BattleEvent[]`。主动技能也返回事件与结构化结果。普通状态改变通过事件供表现层消费，核心不直接绘制界面。

## 核心数据结构与规则

- `ActorDefinition` 是单位静态配置，包含阵营、身份、战斗数值、起始位置、技能/被动和可选行为 Profile。
- `CombatBehaviorDefinition` 由 `movement`、`targeting`、`avoidance` 三组配置组成；运行时单位持有完整行为配置。
- `RuntimeActor` 保存战斗中的生命、护盾、位置、目标、攻击/技能冷却、状态时长和存活标志。
- `BattleEvent` 使用 `type` 标识 `attack`、`damage`、`shield`、`skill`、`status`、`death`、`outcome` 等事件及其可选上下文。
- `BattleOutcome` 为 `ongoing`、`victory`、`defeat` 或 `draw`；`SkillCastResult` 用 `ok` 和可选 `reason` 表示主动技能调用结果。
- `BattleSimulation` 使用传入的随机种子初始化随机状态，方便纯逻辑场景复现；测试和配置验证覆盖目标、移动、技能、状态、胜负与 AI Profile。

## 架构约束

1. `core/` 与 `config/` 当前不导入 Cocos `cc`；新增战斗规则应继续保持可由 Node 原生测试运行。
2. 单位行为优先通过配置 Profile 表达，不按职业名称写分支。新系统要有明确输入、输出和测试边界。
3. `BattleGame` 负责引擎适配与编排；视图只读领域状态并绘制，不把 Cocos 节点写回战斗核心。
4. 当前避让是简单的成对修正，不是导航系统；装饰地形不代表存在碰撞或寻路障碍。
5. Creator 场景或资源引用依赖资源元数据；改动 `assets/` 下文件时需遵循 Creator 3.8 的 `.meta` 规则，见 [开发规范](development-standards.md#测试类型检查与构建要求)。
6. 场景实际 Canvas 尺寸与 V0.2 阶段报告的设计画布描述不一致，产品分辨率待确认；详见 [项目上下文](../PROJECT_CONTEXT.md#约束与待确认信息)。
