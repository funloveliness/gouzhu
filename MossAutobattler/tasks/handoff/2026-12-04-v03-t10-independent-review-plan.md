# V03-T10 BattleGame 与首片 UI 闭环独立对抗审查计划

> 审查人：Codex_小肥鱼
>
> 预研日期：2026-12-04（Asia/Shanghai）
>
> 规格基线：Git `3ca1342ee7ab3f00e883e4de5433755ab61077dd`
>
> 文档状态：冻结后执行的独立审查计划，不是 T10 实现说明或通过结论。

## 1. 目标与独立边界

本计划用于在 T10 冻结后证明：`BattleGame` 与首片 UI 已形成真实、可操作、可复现、
无跨局残留的三场 Run 闭环；每场战斗使用 `RunBattleSetup` 的真实 ActorDefinition、
RuleSet、敌人和 BattleSeed，最终使用真实 `BattleTelemetry` 回交 RunSimulation。

本次预研只读取上述 Git HEAD 中的已提交内容：

- `docs/V0.3/03-validation-strategy.md`
- `docs/V0.3/04-first-slice-ui-flow.md`
- `tasks/handoff/2026-12-04-v03-first-slice-test-design.md` 的 T04-801 至 T04-908
- `tasks/completed/2026-12-04-v03-t09-battle-rules.md`
- `tasks/handoff/2026-12-04-v03-t09-final-review.md`
- V0.2 `assets/scripts/BattleGame.ts`
- V0.2 `assets/scripts/view/BattleHud.ts`
- V0.2 `assets/scripts/view/ActorView.ts`
- 已提交的 `RunTypes.ts`、`RunSimulation.ts`、`BattleTypes.ts` 和
  `BattleSimulation.ts` 公共接口，仅用于确定可观察字段

未读取大肥鱼正在修改的 T10 半成品、测试或开发结论。T10 冻结后必须先从实际 Git diff、
完整源码和测试开始；开发报告只能在完成独立静态审查和探针设计后读取。

## 2. 冻结包与审查纪律

### 2.1 冻结前必须提供

- 父提交必须为 `3ca1342ee7ab3f00e883e4de5433755ab61077dd`，或 Luna 明确给出并说明
  差异原因的替代父提交。
- `git diff --stat`、`git diff --check`、完整 `git diff` 和 `git status --short`。
- 所有改动、新增脚本、场景、Prefab 和 `.meta` 的 SHA-256。
- Creator 3.8.8 的精确可执行文件、版本、构建命令、构建配置和输出目录。
- 浏览器启动方式、固定 seed 注入方式、固定时间步控制方式。
- 只读审计快照入口或等价的可观察字段。若没有快照入口，计划中的运行时断言仍必须能
  通过公开状态、截图、日志或独立纯逻辑回放完成；无法区分新旧实例时列为 P1 证据缺口。

审查开始和结束分别计算冻结哈希。任一源码、测试、场景、Prefab、`.meta` 或构建输入在
审查期间变化，立即停止并按新快照重审，不能把前后两个版本的测试结果拼成一次通过。

### 2.2 严重级别

| 级别 | T10 判据 |
|---|---|
| P0 | 核心 Run 不能完成；未选择即可开战；每场未使用真实 setup/telemetry；重复创建或重复应用奖励；胜利/失败/重开状态错误；旧战斗或节点在重开后继续运行；输入穿透导致战场误操作；浏览器核心流程不可用；构建实际失败；破坏 V0.1/V0.2 关键回归 |
| P1 | 合法奖励/层数/桥梁提示错误；重复点击存在竞态风险；结算不足两项可量化效果；关键文本不可读；缺少可复核 screenshot/console/network/性能证据；明显内存或帧率回归；生命周期只能靠开发自述证明 |
| P2 | 非关键文案、间距、颜色或诊断信息问题，不影响核心循环、状态正确性和证据可复核性 |

任一 P0 阻止提交。P1 必须修复，或由 Luna 明确记录影响、替代证据和后续处理时间。
P2 可以进入后续清理，但不得掩盖 P0/P1。

## 3. 独立观测模型

每个 UI 探针至少保存以下四类证据。截图不能单独证明状态，日志也不能单独证明玩家可操作。

### 3.1 Run 快照

```ts
type RunAuditSnapshot = {
  runInstanceId?: string;
  runSeed: number;
  runCode: string;
  status: string;
  phase: string;
  encounterIndex: number;
  selectedBuildSeedId: string | null;
  routeTags: string[];
  acquiredRewardIds: string[];
  rewardCounts: Record<string, number>;
  pendingRewardChoices: Array<{ rewardId: string; disabledReason: string | null }>;
  currentBattleSeed: number | null;
  battleHistoryCount: number;
  statistics: Record<string, number>;
  transitionState?: string;
};
```

### 3.2 Battle setup 与运行快照

```ts
type BattleAuditSnapshot = {
  battleInstanceId?: string;
  encounterIndex: number;
  encounterId: string;
  battleSeed: number;
  actorDefinitions: unknown[];
  enemyDefinitions: unknown[];
  ruleInstances: Array<{ id: string; definitionId: string; sourceIds: string[] }>;
  routeTags: string[];
  acquiredRewardIds: string[];
  outcome: string;
  elapsedTime: number;
  telemetry: unknown;
};
```

字段名可以在冻结后适配，但不得缺少耐心证明“真实 setup、真实 RuleSet、真实 telemetry”
所需的信息。对 ActorDefinition 应深比较全部字段，不得只核对名称、血量或截图数字。

### 3.3 UI 与输入证据

- 当前页面、Canvas 边界、viewport、devicePixelRatio 和逻辑分辨率。
- 关键状态截图：初始、卡片选中、三场战斗、两次奖励、胜利、失败、重开。
- 每次点击的 Canvas 内坐标、命中控件、操作前后相位和控件启用态。
- 覆盖层是否位于最上层、`BlockInputEvents` 是否生效、遮罩下操作是否被拒绝。
- 文本、按钮和卡片的节点边界；至少抽取长文本和不可选原因做边界检查。

### 3.4 浏览器与运行证据

- `pageerror`、console error/warning、未处理 Promise rejection。
- HTTP 4xx/5xx、request failed、外部域名请求和非本地资源请求。
- 构建目录、入口 URL、HTTP 200、Canvas 是否成功创建。
- 固定时间步回放快照、普通帧率下的稳定性结果。
- 至少 10 次 Run 的 FPS、帧时间、JS heap、Cocos 节点数和监听器趋势。

## 4. 已提交纯逻辑基线

为固定浏览器脚本，预研使用已提交的 `RunSimulation` 与 `BattleSimulation`，以
Run seed `20261212`、`origin-ember`、不暂停、不使用主动技能、固定 `1/30s` 步长完成
三场真实战斗遥测回交。该结果只是 T10 UI 的对照 oracle，不是 UI 已通过的证据。

| 场次 | RunBattleSetup | 胜利后 offer | 固定选择 | 纯逻辑战斗摘要 |
|---|---|---|---|---|
| 1 | `encounter-grove-1`，BattleSeed `857508552`，routes `[ember]`，rules `[]` | `reward-ember-kindling`、`reward-ember-spread`、`reward-symbiosis-echo` | `reward-ember-kindling` | victory；10.9667s；ally damage 240.0000；ally damage taken 104.2000；burn applied 17 |
| 2 | `encounter-grove-2`，BattleSeed `1722695532`，routes `[ember]`，rewards `[reward-ember-kindling]` | `reward-symbiosis-transmute`、`reward-ember-spread`、`reward-symbiosis-echo` | `reward-symbiosis-transmute` | victory；10.9333s；ally damage 259.0000；ally damage taken 114.6200 |
| 3 | `encounter-grove-3`，BattleSeed `708022689`，routes `[ember, symbiosis]`，rules `[ember-shell]` | 无，Run victory | 无 | victory；13.0667s；`ember-shell` 触发 18 次；rule shield 0.4760；ally damage 283.0000 |

Battle 3 的 `ember-shell` 实例必须能追踪到 `cross-ember-shell`。冻结后若父提交、
内容表或 RNG 语义发生变化，应先重算本基线并在执行报告记录差异原因；不能偷偷改成
开发实现当前碰巧产生的数字。

## 5. 逻辑与 UI 状态探针

### 5.1 启动、构筑选择与首战创建

| ID | Setup / 输入 | 动作 | 预期 | 可观察证据 |
|---|---|---|---|---|
| T10-001 | 全新 Run，固定 RunSeed | 刚进入构筑页 | phase=`choose-build-seed`；encounterIndex=0；无选中路线；无奖励；无 active Battle；主按钮禁用且显示未选择原因 | Run 快照、按钮状态、截图 |
| T10-002 | T10-001 | 不选卡连续点击“进入第一战” | 为 0 次 `chooseBuildSeed/startBattle`；BattleSeed 仍为 null；不播放伪战斗；不推进随机流 | 操作日志、Run 前后快照、截图 |
| T10-003 | T10-001 | 分别点击余烬、共生、晶脉卡片 | 高亮、路线色、名称、效果、代价与 core origin 内容一致；主按钮变为对应文案；选中不只靠颜色表达 | 三张卡片截图、source ID、node bounds |
| T10-004 | 已选任一 origin | 切换至另一 origin后再点开始 | 只使用最终选中的稳定 ID；不残留上一张卡片的 ActorDefinition、规则或视觉状态；同 tick 连续切换不产生两个 Run | 点击序列、setup 快照、instance ID |
| T10-005 | `origin-ember` 已选中 | 100ms 内连续点击开始 5 次 | `chooseBuildSeed` 和 `startBattle` 合计只完成一次；只创建一个 Battle；锁定卡片和按钮；无重复回调 | 调用/phase 日志、BattleSeed、截图 |

### 5.2 真实 RunBattleSetup 接线

| ID | Setup / 输入 | 动作 | 预期 | 可观察证据 |
|---|---|---|---|---|
| T10-006 | 三个独立 Run，分别选择余烬/共生/晶脉；固定同 RunSeed | 各进入第一战并记录 BattleSimulation 构造输入 | 三套 ActorDefinition 的字段差异来自 RunModifiers，至少覆盖余烬生命/攻击与灼烧、共生攻击/护盾倍率、晶脉反伤/攻击间隔；不得直接使用 V0.2 `ALL_BATTLE_DEFINITIONS` | setup 深快照、RuntimeActor 首帧快照、constructor spy/audit hook |
| T10-007 | T10-006 任一路线 | 核对 Battle 创建参数 | seed 等于 `RunBattleSetup.battleSeed`；Actor 和 enemy 数组分别来自 setup；rules 深等于 setup.rules；arena 使用正式值；encounter ID/index 一致 | 深比较结果、战斗实例 ID、前 5 个 actor 摘要 |
| T10-008 | 固定 seed `20261212`，余烬起手 | 完成三场并记录每场 setup | encounter index 为 0/1/2，ID 为 encounter-grove-1/2/3；BattleSeed 为 857508552/1722695532/708022689；敌方定义随场次变化；第三战 RuleSet 含 `ember-shell` | 三场 setup 表、规则 source、截图 |
| T10-009 | 第一战结束并进入第二战 | 比较旧、新 Battle 实例和 actor 节点 | 旧 Battle 不再 update；旧 actor view/tween/listener 不参与新战；新战从 setup 的初始状态开始，不继承旧战 HP、护盾、状态、冷却、焦点或目标 | instance ID、前后 actor 快照、节点路径 |

### 5.3 战斗结束与相位转换

| ID | Setup / 输入 | 动作 | 预期 | 可观察证据 |
|---|---|---|---|---|
| T10-010 | 可稳定胜利的第一战 | 等待真实 telemetry outcome=victory | 只调用一次 `resolveBattle`，传入最终 `getTelemetry()`；phase=`reward-choice`；battleHistory+1；战斗节点冻结；显示奖励层 | 结果事件计数、telemetry、Run 快照、截图 |
| T10-011 | 可稳定胜利的第二战 | 同上 | 进入第二次 `reward-choice`，不是直接创建第三战；offer ordinal 和 reward pool 来自 core | history、offer 列表、截图 |
| T10-012 | 可稳定胜利的第三战 | 等待结束 | 不再生成奖励；phase=`run-victory`；status=`victory`；显示三场摘要和至少两项量化效果 | 三场 telemetry、结算文本、截图 |
| T10-013 | 测试专用弱阵容 fixture | 第一、第二、第三场分别稳定失败 | 每场都进入 `run-defeat`；无奖励、无下一战；显示对应失败场次；重开可用 | 真实 BattleTelemetry、Run 快照、三张截图 |
| T10-014 | 测试专用同归于尽 fixture | 稳定 draw | 按 RunBattleResult 进入失败终态；不得生成奖励或下一战；重开可用 | telemetry.outcome、Run phase、截图 |
| T10-015 | 战斗结束回调迟到或重复触发 | 同帧发送两个 outcome/结束事件 | `resolveBattle` 只成功一次；第二次返回 invalid-phase 且不改变 history/stats/UI；不出现双重遮罩 | 回调计数、Run 前后深快照 |
| T10-016 | 结束动画仍在 await | 尝试点击暂停、技能、预备位、战场 | UI 进入输入锁；Battle 不再推进；旧回调不能开启下一战；await 完成后只转换一次 | transition 状态、点击日志、elapsedTime、截图 |

### 5.4 奖励合法性、层数与桥梁

| ID | Setup / 输入 | 动作 | 预期 | 可观察证据 |
|---|---|---|---|---|
| T10-017 | 固定 seed `20261212` 第一战后 | 打开奖励页 | 显示三项且 ID 顺序与 core offer 一致；不可用原因来自 eligibility，不由 UI 自行猜测；无占位卡 | offer 快照、卡片文字、截图 |
| T10-018 | 隔离内容含已达 maxStacks、前置失败和互斥奖励 | 点击各不可选卡 | 可查看精确原因；不能选中；主按钮不提交；`chooseReward` 不调用或返回结构化失败，状态不变 | 隔离内容、Run 前后快照、截图 |
| T10-019 | 已有任一侧路线 | 提供 `reward-ember-overheat`、`reward-symbiosis-transmute`、`reward-crystal-shell` | 桥梁奖励因“任一侧 tag”可选；选择后同时增加两侧 routeTags；无任一侧时不可选 | eligibility、routeTags 前后、规则装配 |
| T10-020 | 两层 `reward-ember-kindling` fixture | 依次取得第一层、第二层、尝试第三层 | 前两层按顺序累计 modifiers；第三次因 maxStacks=2 被拒绝；不得重复显示可用或写 rewardCounts | modifier trace、rewardCounts、拒绝原因 |
| T10-021 | 已选中一项合法奖励 | 双击提交并在 await 期间重复回调 | `chooseReward` 只成功一次；只推进一场；只清除一次 offer；只生成一个下一战 | 调用次数、encounterIndex、BattleSeed、截图 |
| T10-022 | core 返回结构化失败 | 信任矩阵为 0、1、2 项，或提交失败 | UI 显示实际数量与原因；不伪造第三项；0 项进入可诊断的 run-error，不卡死、不绕过奖励 | offer 输入、Run 状态、console、截图 |
| T10-023 | 奖励页存在可选卡 | 枚举按钮、点击遮罩和尝试键盘快捷路径 | 首片不存在 skip/换资源旁路；零候选不能无奖励开下一战 | UI 控件清单、Run 快照、截图 |

### 5.5 定量反馈与结算

| ID | Setup / 输入 | 动作 | 预期 | 可观察证据 |
|---|---|---|---|---|
| T10-024 | seed `20261212` 固定主流程 | 比较三场 ActorDefinition 与 telemetry | 第一奖励后至少一个 ActorDefinition 字段或规则来源改变；第二奖励后 routes 增加 `symbiosis`；第三战出现 `ember-shell` | setup 深 diff、rewardCounts、rule source |
| T10-025 | 同 seed、同第一战 | A 选择 `reward-ember-kindling`，B 选择同 offer 中另一合法路线奖励 | 两个 Run 的下一场 enemy 序列和 BattleSeed 不变；Loadout/RuleSet 或后续战斗遥测不同；不能只换 UI 文案 | A/B 快照表、telemetry 摘要 |
| T10-026 | 固定主流程三场结束 | 检查 battleHistory、HUD 摘要和胜利页 | 至少两项非零且可解释的量化效果：例如 burn 应用/伤害变化，以及 `ember-shell` 18 次触发和 rule shield 0.4760；每项标出来源、数值和所属场次 | telemetry、结算文本、截图 |
| T10-027 | 失败流程 | 查看失败页 | 显示失败场次、当前路线/奖励和真实短板；不显示伪造胜利数值，不继承前次终态 | telemetry、页面文本、截图 |

### 5.6 输入层级、重开与泄漏

| ID | Setup / 输入 | 动作 | 预期 | 可观察证据 |
|---|---|---|---|---|
| T10-028 | 构筑、奖励或结算遮罩打开 | 在遮罩区域及遮罩外点击战场、暂停、技能、预备位 | 下层控件零响应；elapsedTime、焦点、暂停态、技能冷却、target 均不变；当前层合法控件仍可用 | 点击坐标、前后战斗快照、遮罩截图 |
| T10-029 | 战斗中已选择区域技能待释放 | 战斗结束并转换到奖励层 | 清空 pending skill、暂停提示和区域选择态；奖励层点击不施放旧技能 | pending 状态、事件日志、截图 |
| T10-030 | 任意胜利/失败终态 | 点击“再来一局” | 明确 reset 旧 RunFlowController 和 Battle；停止 update/timer/tween；移除全部节点和事件监听；清空 UI 选择、奖励、统计、offer、焦点和 BattleSeed | 旧/新 instance ID、节点数/监听器数、Run 快照 |
| T10-031 | T10-030 | 重开后立即尝试旧按钮、旧回调、旧技能和旧 outcome | 全部无效；不得推进新 Run；不得把旧 battleHistory/statistics 带入新局 | 延迟回调探针、新 Run 前后快照 |
| T10-032 | T10-030 | 记录旧 seed、生成新 seed、再连续重开 10 次 | 新 phase=`choose-build-seed`且未选中；统计/奖励/历史为初值；每次生成合法新 seed；不得只靠 `director.loadScene` 掩盖控制器状态 | seed 序列、节点/监听器趋势、截图 |

### 5.7 静态与异常边界

| ID | Setup / 输入 | 动作 | 预期 | 可观察证据 |
|---|---|---|---|---|
| T10-033 | 全部新增/修改源码 | 静态搜索 `Math.random`、`Date.now`、裸 timer、硬编码 20261203、ALL_BATTLE_DEFINITIONS、旧 scene reload | 正式战斗与 run 状态不依赖这些旁路；邻近逻辑随机源固定；seed 注入和 UI restart 来源明确 | 搜索结果、文件行 |
| T10-034 | 输入 NaN、Infinity、负 dt、未知 origin/reward、非法 outcome | 通过公开入口或隔离夹具调用 | 结构化拒绝；Run/Battle/UI 原子不变；不产生 NaN 文本、负数血量、永久停滞或未处理异常 | 前后快照、错误对象、console |
| T10-035 | 视图快速切换和连续动画 | 触发多次 TOUCH_END、tween callback、组件 onDisable/onDestroy | 每个监听有对应 off；已销毁 Node 上的回调 no-op；没有对 stale component/actor 的访问异常 | 监听器计数、console/pageerror、节点路径 |

## 6. 固定 seed 完整浏览器脚本

### 6.1 启动条件

- 使用最新 Web Desktop 构建产物，通过本机 HTTP 服务提供；不得直接 `file://` 打开。
- 使用全新 Chromium context，禁用缓存，固定 viewport `1280×800`、DPR 1。
- 在页面加载前安装浏览器错误、console、requestfailed 和 ≥400 响应监听。
- RunSeed `20261212` 必须通过冻结版本支持的显式测试注入方式提供。若正式 UI 不提供
  可复现 seed 注入，T04-807/T04-905 不能判通过；不能以“每次系统时间恰好相同”替代。
- 场景加载完成后暂停浏览器时钟，再以固定 `1/30s` tick 推进。优先使用 Playwright
  clock/CDP 虚拟时间；若引擎使用其他定时器，冻结包必须给出等价的固定步控制方式和证据。
- Canvas 点击使用相对 Canvas 边界的归一化坐标。点击点、卡片中心、按钮中心和
  Canvas 边界全部记录；不得只按屏幕绝对像素盲点。

### 6.2 主流程步骤

1. 打开构建入口，等待 HTTP 200 和 Canvas 出现；截取 `t10-00-initial.png`。
2. 断言当前 RunSeed 为 `20261212`，phase=`choose-build-seed`，无路线、无奖励、
   encounterIndex=0，主按钮禁用；点击主按钮和战场，Run/Battle 快照不变。
3. 点击“余烬”卡片，截取 `t10-01-ember-selected.png`；断言稳定 ID 为
   `origin-ember`，按钮启用且文案更新，非颜色状态可读。
4. 100ms 内点击“进入第一战”三次，截取 `t10-02-battle-1.png`；断言只创建一实例，
   HUD 为第 1/3 战、seed 短码、余烬和奖励 0，BattleSetup 与 4 节表一致。
5. 以 `1/30s` 固定 tick 推进真实 BattleSimulation，直到 `reward-choice`；期间不点击
   暂停、技能或集火。保存战斗日志和 `t10-03-reward-1.png`。
6. 断言第一场 victory、BattleSeed `857508552`、真实 telemetry 与 oracle 一致
   （time/damage 容差 `1e-6`），offers 顺序为 kindling/spread/symbiosis-echo。
7. 选择 `reward-ember-kindling`，双击“应用并进入下一战”；断言只应用一次并进入第 2 战；
   rewardCounts、ActorDefinition 和 HUD 同步，截取 `t10-04-battle-2.png`。
8. 固定 tick 完成第二战；断言 BattleSeed `1722695532`，offers 为
   transmute/spread/symbiosis-echo，截取 `t10-05-reward-2.png`。
9. 选择 `reward-symbiosis-transmute`，双击应用；断言 routeTags 变为
   `[ember, symbiosis]`，只进入第 3 战，截取 `t10-06-battle-3.png`。
10. 断言第三战 BattleSeed `708022689`，RuleSet 含 `ember-shell` 且来源为
    `cross-ember-shell`，ActorDefinitions 同时反映两项奖励。
11. 固定 tick 完成第三战；断言 victory，`ember-shell` 触发次数为 18，
    rule shield 约 0.4760，battleHistory 恰好 3 条，截取 `t10-07-victory.png`。
12. 检查胜利页：三场结果、origin、两项奖励、至少两项可量化效果及来源均存在；
    文字不截断或重叠。
13. 点击“再来一局”，截取 `t10-08-restart.png`；断言新 seed、未选择、空奖励、
    空历史、零统计，旧 Run/Battle instance 不再更新，旧节点和监听不可见。
14. 在新页面用同一 seed 和同一点击序列完整回放一次；Run/Battle 摘要必须逐字段一致。
    UI 动画截图使用相同虚拟时间点比较；允许的时间型视觉差异必须记录原因。
15. 输出 JSON 证据包：seed、各 BattleSeed、setup 摘要、telemetry、phase 序列、
    点击序列、console/network 错误、截图路径和截图尺寸。

### 6.3 失败脚本

对第一、第二、第三场分别使用冻结的开发验收专用弱阵容 fixture，仍通过
BattleSimulation 产生真实 `defeat` telemetry，再交给 RunFlowController。每轮保存：

- fixture ID 和不可在正式 UI 进入的证明；
- setup、BattleSeed、telemetry.outcome；
- phase 序列、无 reward offer、无下一场 Battle；
- 失败页截图和重开后初态截图。

不得通过直接调用 `showResult('defeat')`、手工伪造零 metrics 或只修改 UI 文案来替代
RunSimulation 的真实失败路径。若正式构建暴露隐藏失败按钮或可任意指定 outcome，
列为 P0。

## 7. 窄屏、视觉与输入检查

至少检查 `1280×800`、`960×640`、`720×960`、`480×800` 四种 viewport，以及 Canvas
发生 letterbox 的场景。每个尺寸保存构筑、奖励、HUD、胜利、失败和重开截图。

必须断言：

- 构筑卡可从横排切换为可读的纵向堆叠；不能只缩小字体。
- 标题、副标题、路线效果、代价、不可选原因和奖励联动提示在卡片内换行。
- 按钮、卡片和关键文字不超出 Canvas；不覆盖相邻控件；不截断关键原因。
- 不可选态同时有文字、灰态/描边或其他非颜色信号。
- HUD 的场次、seed、路线、奖励和触发来源互不重叠。
- 胜利页至少两项数值完整可读；失败页短板说明完整。
- pointer 映射在缩放和 letterbox 后仍命中正确控件。
- 遮罩覆盖完整可视区域，且位于交互层最上方。

自动截图只能证明画面，不能单凭 OCR 判通过。若审计快照可返回 Node 边界，应逐个比较
Label/Card/Button 边界与父容器；无法获取边界时，记录人工检查人和原尺寸截图路径。

## 8. 构建、运行、性能与内存

### 8.1 命令门禁

冻结后独立执行并保存原始输出：

1. `npm test`：记录总数、失败、跳过、耗时；至少有一次使用与开发自测不同的 seed/
   构筑/点击序列。
2. Creator 3.8.8 内置 TypeScript：`tsc --noEmit -p tsconfig.json`，退出码必须为 0。
3. `git diff --check` 与 `git diff --cached --check`。
4. Creator 导入：新增目录/脚本有对应 `.meta`，无 Missing Script、UUID 冲突或断引用。
5. Web Desktop 构建到隔离目录：记录 Creator 外层进程开始/结束时间、完整命令行、
   外层退出码、内部 build task 状态、输出目录 mtime 和入口文件 stat。
6. 本机 HTTP 服务加载最新产物，记录入口 URL 与 HTTP 状态。

外层 Creator 退出码 36 或 OTA/SIGTERM 日志不能直接改写成成功。必须把外层退出、内部
task 和实际产物三者分别记录，并判断是否仍有完整、可运行的新构建。如果无法证明产物
来自本次构建或外层异常影响可信度，T04-904 不能通过。

### 8.2 浏览器错误与网络

- 页面加载和三场流程期间 `pageerror` 为 0。
- red console error 为 0；warning 若存在，逐条记录来源并判断是否本轮引入。
- 现有 V0.2 信息日志可以逐条 allowlist，但日志内容异常、刷屏或逐帧输出不得忽略。
- `requestfailed`、HTTP ≥400、CORS、WebGL/资源解码错误必须为 0。
- 除本地构建资源外不得出现外部域名请求或遥测请求。

## 9. 性能与生命周期扫描

### 9.1 帧与内存

先用已提交 V0.2 `BattleGame` 建同机基线，再用 T10 最新构建对比。至少连续完成 10 次
Run，其中包含三次重开和三场胜利流程：

- 预热 5 秒后采样至少 30 秒。
- 记录平均 FPS、P95/最差帧时间、长任务。
- 每次 Run 前后通过 CDP 触发 GC，记录 JS heap、DOM/GPU 相关计数。
- 若引擎暴露场景 Node/Listener 统计，记录节点数、事件监听数、tween 数和资源引用。
- 记录旧 Run/Battle 是否仍被全局对象、组件、timer、tween 或 promise 持有。

验收不能只看“最终仍能玩”。10 次 Run 后若 heap、Node、Listener 或 tween 数量持续单调
增长，应列为 P1；出现崩溃、浏览器卡死、战斗无法推进或旧实例持续 update 为 P0。
FPS 暂以目标桌面环境约 60 FPS 为产品目标，同时必须用同机 V0.2 基线解释波动。

### 9.2 长流程对抗

- 连续点击开始/提交/重开，并在事件队列最拥挤的帧插入输入。
- 在战斗结束、奖励动画、下一战创建和 reset 之间插入重复回调。
- 交替暂停/继续与结束帧竞争，确认终态后战争不再推进。
- 在奖励页和结算页点击所有旧战场控件，确认输入阻断。
- 在真实运行中同时触发规则、tween、节点销毁和重开，检查 pageerror 与 stale reference。

## 10. 防止测试自证

- 预期 ActorDefinition、offer 顺序、BattleSeed、RuleSet source 和 telemetry 必须来自规格、
  已提交内容表与独立 oracle，不能从 T10 测试中复制 expected。
- 测试不得只断言按钮文字存在；必须同时核对 disabled/enabled、点击是否触发转换和 Run 快照。
- 测试不得直接调用私有 UI 方法伪造胜利，也不能只断言截图“看起来正确”。
- 连续三场测试必须使用三份实际 setup 和三次真实 BattleTelemetry；`allowSyntheticTelemetry`
  不能进入正式 UI 路径。
- 浏览器脚本必须从真实 pointer 输入进入 Canvas，不能绕过遮罩直接调用 controller。
- 同 seed 回放与 A/B 选择必须保留完整输入顺序和固定 tick；不能只比较最终胜负。
- 开发自测、纯逻辑测试和静态截图均不能单独替代 T04-908 的独立 diff 审查与浏览器实测。

## 11. 冻结后执行顺序与报告格式

1. 记录 start hash、HEAD、status 和完整 diff stat；停读开发结论。
2. 静态审查生命周期、真实 setup 接线、奖励合法性、输入层级与清理边界。
3. 独立运行定向逻辑测试和 `npm test`。
4. 运行 Creator tsc、Creator 导入检查和外层/内部构建。
5. 用固定 seed `20261212` 执行完整主流程和同 seed 回放。
6. 另选至少一个不同 seed 和一个不同构筑路线执行交叉流程。
7. 执行三场失败 fixture、A/B 奖励选择、窄屏矩阵和输入穿透。
8. 执行至少 10 Run 的 FPS/内存/Node/Listener 趋势。
9. 最后读取 T10 开发报告，逐项对照但不复用其结论。
10. 记录 end hash；任何冻结文件变化则重审受影响范围。

最终报告必须包含：

- 明确结论：通过 / 仍需返工。
- P0/P1/P2 的文件与行、复现、预期/实际、影响和修复标准。
- 冻结文件哈希、start/end 一致性、完整命令和退出码。
- T04-801 至 T04-812、T04-901 至 T04-908 覆盖矩阵和未覆盖项。
- 固定 seed 三场 setup、offer、telemetry、phase、截图和 console/network 证据。
- 三次失败、重开清理、A/B 奖励、窄屏、输入阻断、FPS、内存和节点/监听趋势。
- 可以提交 T10 并进入下一阶段的判断；若不能，明确阻止项和最小重测范围。
