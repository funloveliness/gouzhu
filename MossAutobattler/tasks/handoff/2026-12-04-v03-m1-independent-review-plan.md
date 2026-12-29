# V03-M1 长 Run、路线节点与局内经济独立对抗审查计划

> 审查人：Codex_小肥鱼
>
> 预研日期：2026-12-04（Asia/Shanghai）
>
> 规格基线：Git `f7d4129ee69f0bc165c768836aef573a9aa83bd3`
>
> T10 实现提交：`aa902a6e96b6454b300bb1dffeeb6382d1d8c744`
>
> 文档状态：冻结后执行的独立对抗审查计划，不是 M1 实现说明或通过结论。

## 1. 审查目标与边界

本计划用于在 M1 正式冻结后，独立证明固定三战已升级为可玩的 8-10 节点长 Run，
地图、生命、金币、战斗、精英、商店、休整、事件与 Boss 形成无死路的完整循环，且
所有节点动作原子、幂等、可复现、跨局清理彻底。

本预研只读取：

- 基线提交 `f7d4129` 中的 `tasks/current.md`
- `tasks/handoff/2026-12-04-v03-next-roadmap.md` 的 M1 节
- `docs/V0.3/00-product-brief.md`
- `docs/V0.3/03-validation-strategy.md`
- `docs/V0.3/04-first-slice-ui-flow.md`
- `docs/V0.3/07-first-slice-open-decisions.md`
- `docs/V0.3/08-m1-long-run-decisions.md`
- `tasks/completed/2026-12-04-v03-t10-ui.md`
- `tasks/handoff/2026-12-04-v03-t10-second-review.md`
- 已提交的 `RunTypes.ts`、`RunSimulation.ts`、`RunFlowController.ts`
- 已提交的 `BattleTypes.ts`、`BattleSimulation.ts` 公共状态/telemetry 接口
- T10 浏览器、构建和性能证据的归档结论

未读取任何 M1 半成品源码、未提交测试、开发报告或实现日志。`08` 是本轮冻结业务契约；
当前 M1 实现中出现的 seed、节点 ID、掉落、价格或概率都不得被当作审查 oracle。

## 2. 冻结包与独立性

### 2.1 冻结前必须提供

- M1 候选父提交、实际 HEAD、分支和完整 `git status --short`。
- `git diff --stat`、`git diff --name-status`、完整 diff 与 `git diff --check`。
- 所有新增/修改源码、测试、场景、Prefab、配置、package 与 `.meta` 的 SHA-256。
- M1 内容包：节点类型/权重、地图层模板、掉落、价格、生命恢复、事件和商店数据。
- 随机流派生表：每个 stream 的 salt、稳定键、消费时机和禁止读取的状态。
- RunState schema 版本和 JSON 完整性说明。
- Web Desktop 构建配置、输出目录、启动 URL、固定时间步和 seed 注入方式。
- 只读 debug snapshot schema，或等价的 Run/Map/Node/UI 可观察接口。

审查开始和结束分别计算哈希。任一冻结文件在审查期间变化，立即停止并按新快照重审，
不得拼接两个版本的测试结果。

### 2.2 独立性纪律

- 先读实际 diff、源码、测试、配置与运行证据，再读开发报告。
- 预期值来自 `08`、内容数据和冻结随机公式，不能从 M1 测试或 UI 文案反推。
- 至少使用一个开发未重点使用的 seed、一个不同路线顺序和一个不同构筑 origin。
- 纯逻辑测试、单张截图和开发自述都不能替代真实 Canvas 长 Run。
- Creator 外层退出码、内部 build task 和产物有效性分别记录。
- 不清理、不暂存、不提交三个既有未知项或与本任务无关的并发文件。

## 3. 严重级别与验收门槛

| 级别 | M1 判据 |
|---|---|
| P0 | 生成不可玩地图；任一路线长度不在 8-10、死路、缺 Boss、跳 Boss 或 Boss 不终止；六类节点在任一路线缺失；随机不可复现；商店/事件/路线选择污染战斗 seed；生命/金币可被负数、非有限数或重复回调破坏；交易可套利；真实 HP 未回交；旧 callback 改写新 Run；T10 关键回归或构建 P0 失守；核心浏览器流程不可操作 |
| P1 | 分支只有伪选择；经济形成明显死亡螺旋或无限雪球；关键 UI 不可读、不可点击或缺失不可用原因；性能/内存持续增长；缺少要求的浏览器、构建或性能证据；外层 Creator 异常未解释并影响里程碑判断 |
| P2 | 非关键文案、间距、配色、预览信息或诊断格式问题，不改变状态与核心体验 |

任一 P0 阻止提交。P1 必须修复，或由 Luna 明确记录风险、替代证据和关闭期限。P2 可进入
后续清理，但不得掩盖 P0/P1。

## 4. 冻结语义摘要

以下是审查执行时必须逐项验证的 `08` 契约。实现若发现不可安全落地，必须先更新规格；
测试不得静默降低要求。

### 4.1 地图

- 单条实际路线的节点数为 8-10，不是只看地图全局节点数。
- 至少 3 个决策层；每个决策层有 2-3 个可达下一节点。
- 每条实际路线都必须各包含 battle、elite、shop、rest、event、boss。
- 唯一起点和唯一边界终点；Boss 只位于终点，任何可玩路线都不得跳过。
- 任一实际路线不能连续出现 3 个同类节点。
- 节点稳定 ID 为 `node-<tier>-<slot>`。
- 只能进入当前可用集合；禁止回访、跳层和进入已访问节点。

### 4.2 状态

- RunSimulation 是唯一权威状态机，RunState 全量 JSON 可序列化。
- schema 可升为 2；M1 无持久化存档，不引入迁移入口。
- 必须显式保存地图、当前位置、可用下一节点、已访问节点、Boss、资源、队伍生命、
  当前节点和节点完成状态。
- 终态之后所有节点、资源、战斗、奖励和交易操作均结构化拒绝。

### 4.3 生命

- 稳定单位 ID 保存当前生命和最大生命。
- 战斗开始把真实当前 HP 传入 BattleSimulation；战斗结束读取真实 RuntimeActor 状态。
- 所有战斗队员的生命必须连续保存。预备位未出现在本场 BattleState 表示“未参战”，
  不是阵亡，也不执行 30% 复活。
- 胜利后，本场存活者保留结束 HP；本场阵亡者按 `ceil(maxHp * 0.30)` 复活；
  未参战队员保留 `previous.hp`。
- 上述三类队员随后都恢复 `ceil(maxHp * 0.10)`，最终不超过 maxHp。
- 结算后无可战斗生命进入 defeat；战斗 defeat/draw 立即 run-defeat，不执行复活恢复。
- 30%/10% 必须来自内容数据，不得在 UI 或未知硬编码分支里散落。

### 4.4 金币与固定基线

- 新 Run 初始金币 20。
- 普通战斗胜利 +8，精英 +14，Boss +20。
- 奖励刷新每次 2 金币，每奖励页最多一次。
- 跳过奖励 +4 金币，每奖励页最多一次。
- 商店 4 项；common/rare/epic 价格分别为 6/9/12。
- 商店每节点最多刷新一次，费用 2。
- 休整恢复为每个单位 `ceil(maxHp * 0.25)`，费用 0。
- 休整训练花费 8，生成并应用一个确定性的合法强化。
- 金币与生命必须为非负安全整数。

### 4.5 奖励、商店、休整与事件

- 普通战斗/精英胜利生成 3 项合法奖励；Boss 不生成普通奖励。
- 刷新使用独立 reward-refresh stream；刷新不足 3 项时显示实际数量和原因。
- 正常选择、跳过、商店购买、休整和事件都必须有唯一幂等键。
- 商店购买再次执行 eligibility、金币、最大层数和互斥校验；已购买项立即失效。
- 休整只有恢复/训练二选一；训练无合法奖励或金币不足时原子拒绝并停留休整。
- M1 至少有 3 个稳定事件；每个事件 2 个选项且完整显示代价/收益。
- 至少一个事件做生命/金币交换，至少一个涉及付费强化或资源获取。
- 完成商店/休整/事件后回地图，不进入普通战斗奖励页。

### 4.6 随机流

独立随机流至少为：

```text
map
node-content/enemy
battle
reward
reward-refresh
shop
shop-refresh
event
```

战斗 seed 只允许依赖 `runSeed + battle node stable ID`，不得依赖 origin、奖励、购买、
事件、当前金币、上一战耗时或 UI 点击顺序。相同 runSeed 下 A/B 到同一战斗节点，必须
得到相同 BattleSeed 和敌人序列。

## 5. 独立观测模型

### 5.1 Run / Map 快照

```ts
type M1RunSnapshot = {
  schemaVersion: number;
  runSeed: number;
  runCode: string;
  runGeneration: number;
  uiGeneration: number;
  status: string;
  phase: string;
  currentNodeId: string | null;
  currentNodeType: string | null;
  availableNodeIds: string[];
  visitedNodeIds: string[];
  bossNodeId: string;
  nodeCompleted: boolean;
  resources: {
    gold: number;
    party: Array<{ actorId: string; hp: number; maxHp: number; alive: boolean }>;
  };
  nodeState: unknown;
  battleHistoryCount: number;
  battleOutcome: string | null;
  currentBattleSeed: number | null;
  lastError: unknown;
};
```

字段名可在冻结后适配，但玩家实际路径、资源与终态必须可直接读取。不能只提供 UI 文本或
聚合总生命，也不能依赖 `totalDamageTaken` 推断个体存活。

### 5.2 地图快照

```ts
type M1MapSnapshot = {
  nodes: Array<{
    id: string;
    tier: number;
    slot: number;
    type: 'battle' | 'elite' | 'shop' | 'rest' | 'event' | 'boss';
    contentId: string;
    outgoingIds: string[];
  }>;
  edges: Array<{ from: string; to: string }>;
  startNodeId: string;
  bossNodeId: string;
  decisionLayers: number[];
};
```

审查器必须能够从快照独立枚举所有 start→boss 路径，不依赖实现自带路径列表。

### 5.3 交易和节点动作记录

```ts
type M1ActionEvidence = {
  actionId: string;
  actionType: 'enter-node' | 'resolve-node' | 'purchase' | 'refresh' | 'skip' |
    'rest-choice' | 'event-choice' | 'reward-choice' | 'restart';
  idempotencyKey: string;
  runGeneration: number;
  uiGenerationBefore: number;
  uiGenerationAfter: number;
  beforeHash: string;
  afterHash: string;
  ok: boolean;
  errorCode?: string;
  resourceDelta?: { gold: number; hpByActor: Record<string, number> };
};
```

### 5.4 战斗证据

每个战斗节点保存：

- 节点 ID、tier、battle ordinal、path index。
- BattleSeed、enemy 内容 ID 与深拷贝敌人定义。
- 战前每个 ally ID/currentHp/maxHp。
- ActorDefinition、RuleSet、source IDs 和 BattleSimulation 构造输入。
- 真实 `BattleTelemetry`、outcome、事件摘要和 fixed dt。
- 战后 RuntimeActor HP/alive 快照。
- 复活/补给公式的逐单位 before/intermediate/after。

### 5.5 UI 与生命周期证据

- Canvas 实际尺寸、viewport、逻辑分辨率、Canvas DOM 边界。
- map/shop/rest/event/reward/boss/terminal 每个 target 的 world rect。
- 每个节点的 enabled/disabled、不可用原因和当前层 generation。
- 点击前后的 Run/UI token、phase、resources、offer 和状态 hash。
- Node 数、Cocos listener 数、DOM/CDP listener 数、tween 和 heap。
- pageerror、console error/warning、requestfailed、HTTP ≥400。

## 6. 审查层级与工具

| 层级 | 用途 |
|---|---|
| L0 | 纯数据/纯函数：地图生成、路径枚举、seed 派生、价格/恢复公式 |
| L1 | RunSimulation/Controller 集成：阶段、资源、交易、真实 BattleTelemetry |
| L2 | 多 seed、长 Run 和属性扫描 |
| L3 | Creator 导入/tsc/Web build、真实 Canvas/Playwright |

执行环境：

- Node.js 22 `node:test` 和现有 TypeScript strip-types。
- Cocos Creator 3.8.8 应用层 TypeScript 5.8.2。
- Playwright CLI 或项目既有 wrapper；不得引入测试专用生产入口。
- CDP `HeapProfiler.collectGarbage`、PerformanceObserver 与 `requestAnimationFrame`。
- Creator 3.8.8 Web Desktop 输出目录，本地 HTTP 服务加载。

## 7. 地图生成与结构探针

| ID | Setup / 输入 | 动作 | 预期 | 证据 |
|---|---|---|---|---|
| M1-001 | 固定 runSeed，M1 内容包 | 创建新 Run | map 快照可由 JSON 往返恢复；不含 Map/Set、类实例或循环引用 | stringify/parse 深比较 |
| M1-002 | seeds `0..999` | 从每个 start 独立 DFS 到 boss | 每条路径节点数为 8-10；无截断路径 | 路径长度分布、异常 seed |
| M1-003 | M1-002 | 检查每个决策层 out-degree | 至少 3 层，每层 2-3 个可达下一节点 | 层级/出边表 |
| M1-004 | M1-002 | 对每条完整路径做类型集合 | 每路均含 battle/elite/shop/rest/event/boss | 缺失组合清单 |
| M1-005 | M1-002 | 滑动检查 path 类型 | 任意位置不得出现 AAA 三连同类（Boss 自然唯一） | 违规 seed/path |
| M1-006 | M1-002 | 检查 Boss 与终端 | 全局唯一 Boss，全部路径以它结束，Boss 无后继 | 节点/边表 |
| M1-007 | 对每张地图做反向可达性 | 从 Boss 反向 BFS | 所有非终态节点都能到 Boss，无死路 | 无法到 Boss 的节点 |
| M1-008 | 对所有节点/边 | 校验 ID/层级 | ID 匹配 `node-<tier>-<slot>`，唯一；边只指向更高 tier | 冲突列表 |
| M1-009 | 1000 seeds | 统计路径签名 | 不存在全部 seed 使用同一张固定图；不同 seed 有受控类型/路径差异 | 去重数和分布表 |
| M1-010 | 同 seed 创建两次 | 序列化地图 | 节点、类型、内容 ID、边、start、boss 完全一致 | 双快照 diff |
| M1-011 | 三个 review seeds `42`、`20261204`、`3735928559` | 枚举全部路径 | 每个 seed 的所有路径逐项满足 M1-002..M1-009 | 三份路径清单 |
| M1-012 | 每个决策层的两个/三个后继 | 比较其后续子树 canonical signature | 分支不能只是同内容重复槽；UI 预览至少能表达不同节点/内容/风险 | 分支签名表 |
| M1-013 | 1000 seeds | 计算每类节点总量、每条路径平均出现次数、shop/rest/event/elite 缺失数 | 缺失数均为 0；不存在无限集中或某种子完全退化 | CSV/JSON 汇总 |
| M1-014 | 边界 seeds `0`、`1`、`0xFFFFFFFF`、超过 u32 的非法值 | 创建地图 | 合法 u32 稳定；非法值结构化拒绝且不构造半图 | 错误码、状态快照 |

“分支价值”最低判据：每个决策层的候选至少有两个不同的 `type` 或不同 `contentId`，并且
后续完整路径签名不同。仅复制同类型同内容节点不通过。

## 8. 状态机、节点进入与完成探针

| ID | Setup / 输入 | 动作 | 预期 | 证据 |
|---|---|---|---|---|
| M1-015 | 新 Run | 未选择 origin | 只能留在构筑选择；map/资源不得提前消费 | phase/资源快照 |
| M1-016 | 已选择合法 origin | 查看 phase | 进入 `map-choice`；第一层可用节点集合明确 | Run/Map 快照 |
| M1-017 | map-choice | 选择非 available 节点 | 结构化拒绝；phase、visited、金币、生命、RNG ordinal 全不变 | 操作前后深 hash |
| M1-018 | map-choice | 选择 visited/future/不存在/boss 直跳 ID | 全部原子拒绝；不得默认 fallback | 四种错误与快照 |
| M1-019 | map-choice | 双击同一合法节点 | 只进入一次；只构造一次节点内容；只消费一次 node-content RNG | instance ID、action log |
| M1-020 | shop/rest/event 当前节点完成 | 再次发送完成回调 | 不重复结算；进入 map-choice 后旧节点 action invalid | phase/generation/资源 |
| M1-021 | shop/rest/event 当前节点 | 离开/完成 | 只回到 map-choice，不进入 reward/battle | phase 序列 |
| M1-022 | 战斗胜利并完成奖励/跳过 | 提交同一节点 finish 两次 | 只新增一次 visited、只推进一次 map 位置、只发一次金币 | history/visited/gold |
| M1-023 | Boss victory | 任意 finish/reward 回调 | 只能 run-victory；不得回 map 或生成奖励 | snapshot/pageerror |
| M1-024 | defeat/draw | 任意节点/资源/重开以外动作 | 只能 run-defeat terminal；后续操作全部拒绝 | error/phase |
| M1-025 | terminal | 发送旧 map/shop/event/battle callback | 新 Run 与终态均不变；旧 UI token no-op | generation/action log |
| M1-026 | 任何构造/应用错误 | 注入非法节点内容、非法 modifier 或重复节点 ID | 原子回到操作前 phase；不留下半节点、半库存、半扣费 | 前后深快照 |

## 9. 生命、金币与资源不变量

| ID | Setup / 输入 | 动作 | 预期 | 证据 |
|---|---|---|---|---|
| M1-027 | 新 Run | 读取初始资源 | 金币 20；每个队伍成员 HP 在 `[0,maxHp]` 且来自稳定 ID | resources 表 |
| M1-028 | 普通/精英/Boss 真实 victory | 结算节点 | 分别 +8/+14/+20，仅一次；数值来自 M1 内容数据 | telemetry、gold before/after |
| M1-029 | 战斗 defeat/draw | 结算 | 不发放节点金币、不复活、不补 10%，立即 defeat | outcome/资源 |
| M1-030 | 资源边界 fixture | 对 gold/hp 注入 `NaN`、Infinity、负数、非整数、MAX_SAFE_INTEGER | 拒绝或按规格钳制；最终必须安全整数、非负 | 错误码、资源值 |
| M1-031 | 资源接近上限 | 多节点累计 | 不让总和超过安全整数或内容上限；不出现精度漂移 | delta/aggregate |
| M1-032 | 资源归零 / 全队生命归零 | 进入下一节点或结算 | 进入明确 defeat；不得执行需要资源的节点动作 | terminal snapshot |
| M1-033 | 金币不足 | 商店购买、训练、刷新、事件付费 | 结构化拒绝；phase/库存/已用标记/金币全不变 | before/after |
| M1-034 | 重复战斗结果/重复节点回调 | 提交两次 | 不重复获得战斗金币、不重复复活补给、不重复 visited | delta 表 |

生命和金币的 UI 文本不能作为唯一断言。每次必须同时比较 RunState 数值、delta 和持久
内容。

## 10. 真实队伍生命回交与复活/补给

| ID | Setup / 输入 | 动作 | 预期 | 证据 |
|---|---|---|---|---|
| M1-035 | 三名队伍成员 HP 不同 | 进入战斗 | BattleSimulation 对应 actor 的 HP 等于 Run 快照，不是统一满血 | setup 与 RuntimeActor 深比较 |
| M1-036 | 真实战斗胜利，存活 HP 各不相同 | 读取战后 RuntimeActor | 存活者按 actor ID 保留结束 HP，不按 slot/名称猜测 | battle/run HP 对照 |
| M1-037 | 一名 maxHp=50 的成员阵亡，其他存活 | victory 结算 | 先复活为 `ceil(15)=15`，再对每名成员恢复 `ceil(5)=5`；该成员最终 20（封顶 50） | 逐单位 trace |
| M1-038 | 存活者 49/50、不同 maxHp 成员 | victory 结算 | 各恢复自身 `ceil(maxHp*0.10)` 并钳制 maxHp | 逐单位前后值 |
| M1-039 | maxHp 为奇数/不同值 | victory 结算 | 30%/10% 的 ceil 顺序与数值正确；不先补齐再复活 | 2-3 组公式夹具 |
| M1-040 | 全队阵亡且 outcome=draw | 结算 | 立即 run-defeat，不把阵亡者复活为可继续单位 | outcome/history |
| M1-041 | Boss victory | 结算 | 金币 +20；按冻结描述处理胜利生命结算；不生成普通奖励；进入 run-victory | boss battle/run |
| M1-042 | 预备位 `50/100`，本场 BattleState 不含该 actor ID，其他队员获胜 | 结算胜利 | 该预备位必须保留 `previous.hp=50`，只获得 `ceil(100*0.10)=10` 补给并封顶 100，最终 **60/100** | 战前 party、BattleState actor ID 集合、战后 party/逐单位 trace |

审查计划不自行猜测冻结文本外的 round 规则；若实现改变 30%/10% 的 ceil、调用顺序、
是否包含复活者或 Boss，属于规格偏离并进入 P0/P1 评审。M1-042 的明确反例：

- 若预备位因“不在本场 actor 列表”被当作阵亡，先得到 `ceil(100*0.30)=30`，
  再补给 10 后成为 **40/100**，返工；
- 若预备位直接被重置或补满为 **100/100**，返工；
- `60/100` 是该冻结语义的精确通过值。

## 11. 奖励、shop、rest、event 交易探针

### 11.1 奖励控制

| ID | Setup / 输入 | 动作 | 预期 | 证据 |
|---|---|---|---|---|
| M1-043 | 普通战斗 victory | 进入 reward-choice | 3 项合法奖励；Boss 不调用此页 | offers/eligibility |
| M1-044 | 金币 >=2，未刷新 | 点击刷新一次 | 只扣 2；生成 3 或实际合法数；按钮变已用 | gold/offers/action |
| M1-045 | 金币 <2 | 点击刷新 | 按钮禁用并显示原因；core 二次拒绝；不消费 RNG ordinal | UI/snapshot |
| M1-046 | 已刷新一次 | 再次刷新/重复 callback | 不扣第二次金；offer 与战斗 seed 不变 | action log |
| M1-047 | 刷新使用相同 seed | A 不刷新、B 刷新后比较 | reward-refresh 流独立；未选择/刷新不影响下一战 battle seed | seed 表 |
| M1-048 | 合法奖励页 | 跳过一次 | +4 金币且只一次；不选奖励、不加 acquiredRewardIds | gold/report |
| M1-049 | 已正常选择/已跳过 | 再做另一种操作 | 结构化拒绝；不会同时拿奖励和 4 金币 | phase/offer |
| M1-050 | 非法/未提供/重复奖励 | 提交 | 不推进、不扣费，返回明确错误 | error hash |

### 11.2 商店

| ID | Setup / 输入 | 动作 | 预期 | 证据 |
|---|---|---|---|---|
| M1-051 | 固定 shop 节点 | 打开商店 | 4 项合法强化；stable offer IDs/rarity/price 可复现 | shop snapshot |
| M1-052 | common/rare/epic 各一项，金币充足 | 分别购买 | 价格 6/9/12；应用同一 reward modifier；金币精确扣减 | before/after + trace |
| M1-053 | 已购买项 | 再次点击/旧 callback | 已售状态，不重复扣费/应用 | sold state |
| M1-054 | 未刷新商店 | 刷新一次 | 只扣 2；使用 shop-refresh stream；按钮已用 | RNG snapshot |
| M1-055 | 已刷新商店 | 再刷新/重复 callback | 原子拒绝，不再扣费 | gold/phase |
| M1-056 | 已买 maxStacks=1 奖励后刷新 | 搜索同奖励 | 不得再次可买；若展示则 disabled=max-stacks | inventory/eligibility |
| M1-057 | 金币不足/非法 rarity/负价/非有限价 | 购买 | 失败且不扣金、不消耗库存、不写 rewardCounts | error + state |
| M1-058 | 空白商店或不合法库存 | 完成 | 不允许假交易；按冻结规则可离开或进入错误，不能卡死 | phase/pageerror |

### 11.3 休整与事件

| ID | Setup / 输入 | 动作 | 预期 | 证据 |
|---|---|---|---|---|
| M1-059 | 任意负伤队伍 | 选择恢复 | 每单位恢复 `ceil(maxHp*0.25)`，费用 0，封顶 maxHp | per-actor HP |
| M1-060 | 金币 >=8、合法奖励池非空 | 选择训练 | 扣 8；确定性生成/应用一个强化；只完成一次休整 | gold/reward trace |
| M1-061 | 金币 <8 或无合法强化 | 选择训练 | 原子拒绝；休整仍未完成；可改选恢复 | phase/options |
| M1-062 | 任意事件 | 打开 | 2 个稳定选项，显示全部代价/收益；事件内容由 seed+nodeID | event snapshot/UI |
| M1-063 | 至少一个交换事件 | 选择生命/金币交换 | 两种资源同时按显示值原子变化；不隐藏扣费 | delta |
| M1-064 | 至少一个付费强化/资源事件 | 选择 | 合法时应用资源/奖励；不足时拒绝且不部分执行 | state hash |
| M1-065 | 完成任一事件 | 重复 callback/再选另一项 | 只有第一次合法提交生效；第二次不改资源/奖励 | action log |
| M1-066 | 三个稳定事件内容 | 同 seed 双回放 | 事件 ID、选项顺序、费用与收益完全一致 | content snapshot |

## 12. 随机流与路径 A/B 探针

| ID | Setup / 输入 | 动作 | 预期 | 证据 |
|---|---|---|---|---|
| M1-067 | 同 runSeed | 两次创建地图 | map stream 独立且逐字段一致 | map deep diff |
| M1-068 | 同 runSeed、不同 origin/奖励/购买/事件 | 到达同一 battle 节点 | BattleSeed、敌人 ID、敌人定义顺序和 enemy stream 一致 | NodeContent/BattleSetup |
| M1-069 | 同 runSeed | A/B 选不同分支但最终都到 Boss | Boss BattleSeed 与 Boss 敌人一致；资源和 Loadout 可不同 | A/B 表 |
| M1-070 | A 不刷新、B 刷新奖励 | 完成同节点 | 后续普通战斗 BattleSeed/enemy 不变；reward reference 改变 | RNG trace |
| M1-071 | A 买 item、B 不买 | 完成 shop 后到同一战斗 | BattleSeed/enemy 不变；ActorDefinition/RuleSet 和资源可不同 | setup deep diff |
| M1-072 | A/B 选不同事件代价 | 到达同一战斗 | 资源和 HP 可以不同；seed/enemy 不得变化 | snapshot |
| M1-073 | 同一完整选择脚本 | 两次/三次回放 | map、resources、offer、content、battle seed、telemetry、terminal 完全一致 | normalized JSON hash |
| M1-074 | 不同 seed | 比较地图/商店/事件 | 有受控变化；不能只改 UI 或退回常量 | 去重统计数据 |

## 13. 完整长 Run 与 T10 回归

### 13.1 逻辑长 Run

至少自动完成 10 个 runSeed × 3 origins；每条路线必须：

- 8-10 节点。
- 至少一次战斗、精英、商店、休整、事件、Boss。
- 商店执行一次购买和一次合法刷新（资源允许时）。
- 至少一个奖励页执行刷新或跳过。
- Boss 胜利进入 run-victory，Boss 不生成普通奖励。
- 任一战斗 defeat/draw 立即 run-defeat。
- 失败与重开可从任意终态返回新 Run 初态。

### 13.2 T10 回归

| 检查 | 预期 |
|---|---|
| T10 139 项基线测试 | 原 139 个测试名称/语义全部保留并通过；M1 新增测试为额外项 |
| T10 fixed oracle/规则 | 三战兼容路径仍保持原 BattleSeed 行为、RuleSet 与真实 telemetry（若 M1 明确改语义则必须提供 Luna 批准的新契约） |
| 三战奖励/规则 | 既有 reward eligibility、cross rules、rule budget 与 V0.2 golden 不回退 |
| 失败/重开 | 首/二/三战测试夹具仍通过，资源/地图不泄漏 |
| 生成 token | 旧 build/start/reward/retry/restart callback 在新 M1 层与重开后 no-op |
| 输入阻断 | 地图/商店/休整/事件/奖励/结算遮罩不把 pointer 传给战场 |
| 构建 P0 | `Array.from(ruleMap.values())` 存在于最新 bundle，禁止 `[].concat(ruleMap.values())` |

## 14. 真实 Canvas、四 viewport 与浏览器脚本

必须检查 `1280×800`、`960×640`、`720×960`、`480×800`。每个 viewport：

- Canvas、Camera、DOM Canvas 尺寸一致。
- cards/labels 在面板内；`textOverlaps=[]`。
- 实际字号没有缩到不可读；不可选状态有文本原因且不只靠颜色。
- map 节点、边、当前点、可进入/已访问不可用状态可见。
- 商店、休整、事件、Boss 警告、奖励、结算和重开均可操作。
- pointer target 为正尺寸且命中正确控件。
- 覆盖层下 `battlefieldTouches=[]`，Battle 不推进。

### 14.1 固定浏览器长 Run

冻结后选择正式测试 seed；具体路径节点 ID 必须在该 seed 的 map snapshot 中确定并写入
执行记录，不能从开发报告复制。

1. 新页面注入 review seed，选择开发未主测的 origin。
2. 起点显示未访问地图、金币 20 和每单位生命。
3. 点击第一层合法节点；验证节点类型、内容与 token。
4. 普通战斗使用真实 setup/telemetry；胜利后记录 HP 与 +8 金币。
5. 奖励页执行一次刷新、一次跳过或选择；验证对应扣费/加金与幂等。
6. 商店购买一项、刷新一次；验证 4 项、6/9/12 价格、2 金币刷新、已售失效。
7. 休整选择一个合法选项；验证 ceil 25% 或 8 金币训练。
8. 事件选择一个选项；验证显示代价/收益及原子结算。
9. 精英战斗使用真实 setup/telemetry；+14 金币。
10. Boss 前显示警告和资源；进入 Boss 真实战斗；+20 金币。
11. Boss 胜利直接结算，不生成普通奖励。
12. 结算显示路径、战斗/精英/Boss、金币、生命、奖励和至少两个量化机制。
13. 重开：新 seed、金币 20、初始生命、空 path/visited/offers/history。
14. 同 seed 同节点 ID 和同选择序列再次执行，逐字段一致。

### 14.2 A/B 浏览器脚本

- 同一 map seed、不同首层分支，至少执行到共同 Boss。
- 记录每条路径的节点、资源、奖励和 BattleSetup。
- 共同 Boss 的 BattleSeed/enemy 必须一致；资源与 Loadout 可不同。
- 再跑同分支但商店买/不买、事件选 A/B，验证后续 battle seed 不变。

### 14.3 失败与旧回调

- 第一战斗、精英、Boss 分别构造稳定 defeat/draw fixture。
- 每次 defeat/draw 都立即 run-defeat，无奖励、无下一步。
- 在 map→shop→map、map→event→map、reward→map、run restart 后，主动触发旧目标闭包。
- 旧 callback 不得改资源、visited、phase、seed、库存或终态。
- resize 前后当前层可继续交互；旧 view 节点和监听不可继续响应。

## 15. Creator、meta 与构建门禁

| 检查 | 预期 |
|---|---|
| `npm test` | 0 fail、0 skip；M1 新测试和 T10 139 基线均通过 |
| 定向 map/economy/long-run tests | 全部通过；不能用单一大测试掩盖关键分支 |
| Creator 3.8.8 TypeScript 5.8.2 | `tsc --noEmit -p tsconfig.json` 退出码 0 |
| `.meta` | 所有新目录/脚本/Prefab/scene 有 Creator 生成 meta；UUID 无冲突 |
| 导入 | 无 Missing Script，场景引用和脚本 UUID 完整 |
| Web Desktop build | 使用隔离输出，记录外层/内部退出码、命令、mtime、入口 hash |
| T10 build P0 | 最新 bundle 保留 `Array.from` 且不含 MapIterator concat |
| 网络 | 只访问本地构建资源；无 4xx/5xx、失败或外部请求 |
| 控制台 | pageerror/console error/warning 为 0；允许的既有 info 逐条 allowlist |

若 Creator 外层仍为已接受的环境 36，必须保存 EPERM/cache 证据和内部 success；不得写成
完整发布构建成功。M6 release 必须取得外层 0。任何新的 build task 失败都算 M1 失败。

## 16. 性能、重开与节点生命周期

### 16.1 10 次长 Run

至少执行 10 次完整长 Run，轮换 origin 和路线顺序：

- 每 Run 记录 FPS、mean/P95/P99 frame、long task。
- 每 Run terminal 后触发 GC，记录 JS heap、Cocos Node 数、JSEventListeners。
- 重开后 actor/effect/map/shop/event 临时节点数量回到初态。
- 地图 view、shop view、event view、modal、tween、promise callback 不累积。
- old selector/action token generation 不单调泄漏。

若 heap、Node、listener 或 retained UI 在 10 次 Run 中持续单调增长，列为 P1；若崩溃、
卡死或旧 Run 继续推进则 P0。

### 16.2 活跃性能

- 新鲜构建加载后预热 5 秒，再采至少 30 秒。
- 样本必须覆盖地图浏览/真实战斗，不可只在 terminal 静置采样。
- 记录最慢模拟 step、最大链深/预算耗尽、异常 seed。
- 与 T10 同机基线比较；目前只有首片 3v3 约 60 FPS 基线，不应把单次 Artifact 当产品阈值。

## 17. 防测试自证

- 1000-seed 测试必须自行枚举路径和计算 invariant，不信任生成器返回的 `isValid` 布尔值。
- 价格、掉落、恢复、ceil 要求从 `08` 与内容数据交叉验证，不复制 UI 文案。
- A/B 测试比较原始 BattleSetup 与敌人定义，不比较日志字符串。
- 不可用 UI 测试必须同时证明 target、disabled reason 与 core action 被拒绝。
- 重复点击测试使用真实 pointer 或捕获的真实 callback 闭包，不只调用同一公开方法一次。
- 旧回调测试保留旧 `RunFlowInteractionToken`/UI target，实际调用后深比较 RunState。
- 长 Run 测试必须包含 shop/rest/event/elite/boss；不能只循环 BattleSimulation。
- 浏览器脚本必须点击 Canvas 实际 target；截图不能替代状态差异。
- 若测试修改预期以适配实现，先与 `08` 对照；不得以“当前实现如此”作为理由降低冻结门禁。

## 18. 执行顺序

1. 记录 parent HEAD、start hash、status 和 diff stat。
2. 读取所有源码/测试/配置/meta，完成静态风险扫描。
3. 运行定向纯逻辑测试、`npm test`、Creator tsc 和 diff-check。
4. 独立实现 L0 探针：1000 seeds、路径枚举、经济公式、A/B seed。
5. 独立实现 L1 探针：所有节点阶段、资源、战斗生命回交、交易幂等。
6. 运行 Creator 导入、Web build、产物门禁。
7. 在四 viewport 执行真实 Canvas 长 Run、shop/rest/event/elite/Boss、失败和重开。
8. 执行旧 UI 回调、输入阻断、同 seed 双回放和 A/B。
9. 执行 30 秒活跃性能与 10 次长 Run 趋势。
10. 最后读取开发报告，逐项对照但不复制其结论。
11. 记录 end hash、截图/命令/原始 JSON 和未覆盖项，生成最终审查报告。

## 19. 最终报告模板

报告至少包含：

```text
1. 结论：通过 / 需返工 / 需 Luna 决策
2. 冻结父提交、start/end 哈希、源码/测试/meta/diff 范围
3. P0/P1/P2：文件行、复现、预期/实际、影响、修复标准
4. M1 契约符合性总表
5. 1000-seed 地图统计与异常 seed
6. 经济不变量、价格、掉落、恢复、上限、套利结果
7. 节点进入/完成 A/B/C 与重复 callback 结果
8. 奖励刷新/跳过、shop/rest/event 结果
9. 真实 RunBattleSetup/RuntimeActor HP/BattleTelemetry 回交
10. 固定 seed 双回放和多 seed 路径 A/B
11. T10 139 回归
12. 四 viewport 截图、Canvas pointer、console/network
13. Creator tsc/import/meta/web build 与 T10 build P0
14. 30 秒性能、10 次长 Run heap/node/listener/FPS 趋势
15. 可进入下一里程碑的条件和剩余风险
```

## 20. 最终通过条件

M1 审查只有在以下条件同时满足时才可写“通过”：

- 1000 seeds 地图结构和所有路线属性通过。
- 经济、商店、休整、事件、奖励刷新/跳过全部原子且无重复领取。
- 真实队伍生命进入 BattleSimulation；本场存活、阵亡和未参战预备位分别按
  保留/30% ceil 复活/保留 previous.hp，再统一执行 10% ceil 补给。
- 商店/事件/路线选择不改变同节点 BattleSeed 或敌人序列。
- 固定 seed 至少三组双回放一致；不同 seed 产生合法受控差异。
- 至少一条真实浏览器长 Run 完成全部六类节点。
- 四个 viewport、真实 pointer、不可用原因、输入阻断和旧 callback 隔离通过。
- T10 139 基线、T10 规则与构建 P0 通过。
- Creator 门禁和性能证据按要求记录，无未解释 P0/P1。

本次只新增本计划文档，不修改生产代码、测试、`.meta`、`tasks/current.md`、治理文档或
三个既有未知未跟踪项，不暂存、提交、推送、重置或清理。
