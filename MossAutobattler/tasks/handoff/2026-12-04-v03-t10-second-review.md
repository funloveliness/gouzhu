# V03-T10 返工后第二次独立审查

> 审查人：Codex_Luna
>
> 审查日期：2026-12-04（Asia/Shanghai）
>
> 代码基线 HEAD：`3ca1342ee7ab3f00e883e4de5433755ab61077dd`
>
> 结论：**通过。未发现剩余 P0/P1/P2；可提交 T10 本地里程碑。**

T10 第一轮审查的 3 个可修复 P1、2 个 P2 均已关闭。返工过程中主控另行发现的
reward commit 半提交、可见诊断缺失、旧监听器代际失效、actionError 残留和 disabled 数量
错配也均已修复。Creator 外层退出码 36 仍按既定决定接受为 T10 环境限制，M6 release
必须取得外层退出码 0 后才能关闭。

## 1. 审查边界与冻结快照

本次审查只以实际 Git diff、工作树源码、构建产物、测试和独立 Playwright 探针为依据。
大肥鱼先冻结源码/测试/meta/package/docs，随后只更新开发报告；审查开始和结束的冻结哈希
完全一致。

| 文件 | SHA-256 | 字节 |
|---|---|---:|
| `assets/scripts/BattleGame.ts` | `2B881557E1C38D58B384510A00D3A003412370A0F379D8E1E8CE8EA4DC30417E` | 42018 |
| `assets/scripts/view/BattleHud.ts` | `7D13C379D9693A7D5D9CF01B5731CBD230924A94347945F81EB36BC688C93A41` | 8532 |
| `assets/scripts/view/RunFlowView.ts` | `53816A8EA6405DB245B83EA2A9596E917D12C3327DD30AB011931E64FBBDD7F2` | 47812 |
| `assets/scripts/view/RunFlowView.ts.meta` | `CA33F68C1ECA8E100CF352B717746B31811A6A587A5019EA11EBC6071311AE1C` | 171 |
| `assets/scripts/run/RunFlowController.ts` | `E5839456917290F41FD7D584C115A3D223FF805131C2791FD6A21E150E7AA675` | 24567 |
| `assets/scripts/run/RunFlowController.ts.meta` | `A3664B2823DC39EB94B548BC2D71912E8C6F6D455B8F4F74FC4E011797942D60` | 171 |
| `assets/scripts/run.meta` | `D1378B02848A17F308453F0DBA528DFA91DE691351ED2A8AA918BD4DE19FF4F6` | 169 |
| `assets/scripts/core/run/RunModifiers.ts` | `C94073BA55E5E122933DE56CAC84566F4D633D84FE5708FDA30685FD2ECCFC47` | 24284 |
| `package.json` | `D30DEF91306AF3CC779D4725EAD7A114AB22EA1B898632F7B21A5D5BD684826F` | 547 |
| `docs/V0.3/07-first-slice-open-decisions.md` | `8FBD1A4693D499BC72BA5B817CEC80AE52C214B5C04B701DD8EA242E2BEEE2ED` | 10902 |
| `build-config/t10-web.json` | `B9D97064466C534FC59A145093362E83ADB0B1CD99E6FC4136ED3BCB6940AC73` | 331 |
| `build-templates/web-desktop/style.css` | `37927495AF943FCC960328DDCED56FF7713139423BDC9D1042F2A24E82C3F9B8` | 1107 |
| `tests/v03-run-flow.test.ts` | `53770282CDC03E122F65C7EEFD3AAF3D7507CC6D85CBC1CD414F3603BC4D107C` | 21469 |
| `tests/verify-t10-build.mjs` | `9476C98FBFB6439DEC9C1F62319A8D897D8EE1385E8EDD2D3B46807931B5F8E0` | 1361 |
| `tests/verify-t10-ui-flow.js` | `5F60A385919353F5BBE5F75277C9EF812F54E5ABD4E54E0C30EAA70C9FBCF03A` | 8990 |

最终 Web Desktop 产物：

```text
build/moss-web-t10/assets/main/index.js
318856 bytes
BFFE473DC39C03E3D5EED2ABCBD2A9CC1747170A3E4650BD4C97D963B979F1D7

build/moss-web-t10/index.html
1731 bytes
A36A676D115E8D15224A28DBE84AEF21DFFC520F7080F18DEB2F1B8F2763A517
```

三个既有未知未跟踪项仍保持原样，未暂存、修改或清理：

- `$null`
- `.creator/asset-template/`
- `settings/v2/packages/cocos-service.json`

## 2. 第一轮问题关闭情况

| 原问题 | 结论 | 独立证据 |
|---|---|---|
| P1-1 不可选原因不进入 UI | 关闭 | view model 提供 reason/message；三种原因均为真实 Canvas 卡，点击后 `selectedRewardId=null`，主按钮保持不足态 |
| P1-2 1/2 项 offer 不显示实际数量 | 关闭 | 浏览器显示 1/2/3；1 disabled + 2 selectable 显示“可用 2 项 · 可选奖励不足” |
| P1-3 全状态数量错误归因到规则 | 关闭 | 固定 oracle 拆分 `status-applied=56` 与 `rule-status=0`；真实 crystal-break 回归为 2 条 triggered stun，rule/source 完全同源 |
| P1-4 Creator 外层 exit 36 | 接受限制 | 内部 build task 5360ms 完成、最新产物和真实浏览器流程通过；M6 release 仍必须外层 0 |
| P2-1 unknown build ID 泛化 | 关闭 | 首次选择与首战前重选均原码返回 `unknown-build-seed`，状态不变 |
| P2-2 HUD 无奖励短标签 | 关闭 | 720×960 第 3 战 HUD 实际显示“奖励 2: 火种回响/余烬护壳” |
| P2-3 同步提交缺少 transition 语义 | 关闭 | `docs/V0.3/07` 冻结同步原子提交；busy、Run token、UI token 和真实旧监听器探针均通过 |

## 3. 返工新增问题与关闭

### 3.1 reward commit 半提交：已关闭

原实现先修改当前 Run，再构造下一战。主控用第二次构造抛错的真实探针复现：失败后
`reward-choice` 被推进到 `battle-ready`，奖励和场次已写入，并残留上一场 Battle/Setup。

修复后先在候选 Run 上重放历史、应用奖励并构造 Battle，全部成功才提交：

```text
首战失败：phase=battle-ready，BattleSeed=857508552，
          hasBattle=false，hasSetup=false

二场失败：phase=reward-choice，encounterIndex=0，history=1，
          currentBattleSeed=857508552，selectedRewardId 保留，
          上一场 hasBattle/hasSetup 均保留

重试成功：encounterIndex=1，BattleSeed=1722695532
```

失败后再次 retry 成功，不重复奖励、不增加场次。

### 3.2 构造失败不可见：已关闭

玩家可见 action error 在首战和下一战失败路径均显示：

- 标题“战斗构造失败”；
- 结构化失败原因；
- `terminal:retry` 返回原阶段重试；
- `terminal:restart` 重开；
- 720×960 与 480×800 resize 后错误仍保留；
- 重试成功进入 battle 后 `actionError=null`。

### 3.3 旧监听器代际：已关闭

Run restart 递增 Run token；每次进入 build/reward/battle/terminal/action-error 层递增
UI token。监听器在绑定时捕获只读 token，BattleGame 调用 controller 前二次校验。

真实绑定的旧闭包探针：

```text
旧 build:start：新 Run 选择 origin 后触发，phase / BattleSeed / token 全不变
旧第一奖励 commit：第二奖励已选 B 后触发，reward-choice / encounterIndex /
                    history / BattleSeed / B 选择 / token 全不变
旧 terminal:restart：点击有效 restart 后触发，不再次重开
旧 action-error retry：重试成功进入 battle 后触发，不推进 Battle
```

同步双击只创建一个 Battle；两次奖励 double-click 各只推进一场。

### 3.4 可见数量与 actionError 残留：已关闭

- 三卡中一张 disabled 时，availability 按 `selectable` 数量显示 2 项；
- disabled 卡仍可点击查看原因，但不选中；
- actionError 在成功 retry/hide 后立即清除，window resize 不会覆盖未完成错误。

## 4. 独立自动化门禁

```text
npm test
exit 0
tests 139
pass 139
fail 0
skipped 0

node Creator-3.8.8/.../typescript/lib/tsc.js \
  --noEmit -p tsconfig.json --pretty false
exit 0

git diff --check
git diff --cached --check
exit 0（仅既有 LF→CRLF 提示）

npm run test:t10-build
exit 0
5 checks passed

Cocos Creator Project Doctor
Cocos Creator 3.8.8
未发现问题
```

`tests/v03-run-flow.test.ts` 最终为 16/16。完整测试含 V0.2 回归、T03、T09 规则、
100 seeds×3 routes、4 seeds×3 routes 双回放和 30 Run×3 battle 真实遥测回交。

静态扫描 `Math.random`、`Date.now`、裸 timer、硬编码 `20261203`、
`ALL_BATTLE_DEFINITIONS`、scene reload、`localeCompare`：0 命中。

## 5. 固定 seed 浏览器主流程

新建 Playwright context，实际 Canvas、真实 pointer click，seed `20261212`：

| 场次 | BattleSeed | offer / 选择 | 结果 |
|---:|---:|---|---|
| 1 | `857508552` | kindling / spread / symbiosis-echo；选 kindling | victory |
| 2 | `1722695532` | transmute / spread / symbiosis-echo；选 transmute | victory |
| 3 | `708022689` | `ember-shell[source=cross-ember-shell]` | victory |

最终：

```text
screen / phase = victory / run-victory
battleHistory = 3
routes = ember + symbiosis
ruleTriggers = 18
ruleShield = 0.4760000000000002
status-applied = 56
rule-status = 0
runGeneration = 1
restart 后 runGeneration = 2
```

未选择连续点击 start 不改变 phase/BattleSeed；三连击 start 只创建一个 Battle；两次奖励
double-click 各只推进一场。restart 后 build 为未选择、空奖励、空历史、新 seed。

## 6. 视口、输入与视觉边界

| viewport | mode | Canvas | cards/labels | overlaps | 结果 |
|---|---|---|---|---|---|
| 1280×800 | wide | 1280×800 | 全部在屏内 | 0 | origin/start/reward 真实点击通过 |
| 960×640 | wide | 960×640 | 全部在屏内 | 0 | 固定三场主流程与重开通过 |
| 720×960 | compact | 720×960 | 全部在屏内 | 0 | 构筑/双重失败/两次奖励/HUD/胜利/重开通过 |
| 480×800 | compact | 480×800 | 全部在屏内 | 0 | 构筑、奖励、HUD、错误页、遮罩阻断通过 |

720×960 使用 UITransform world rect + UI Camera 投影得到正尺寸 target；真实 pointer：

- build origin 三卡可点击；
- terminal retry/restart 分列且可点击；
- actor target 中心/尺寸有效；
- action error 从 720 resize 到 480 再回 720 后仍可 retry。

480×800 奖励遮罩下点击战场和 HUD 区域：

```text
phase / offers 不变
battlefieldTouches = []
```

截图全部为目标 viewport 的真实尺寸，保存在 `output/playwright/`。本次边界结论同时依据
Canvas/Node bounds、card/label containment 与 `textOverlaps=[]`，不以 OCR 代替状态断言。

## 7. Console、网络与生命周期

独立干净 browser context 的固定 oracle：

```text
pageErrors = []
consoleErrors = []
consoleWarnings = []
requestFailed = []
HTTP >= 400 = []
requestedHosts = [127.0.0.1:4174]
```

调查说明：中途一个辅助 label 探针错误调用 `node.getComponent(window.cc.UITransform)`，
产生 136 条 `getComponent: Type must be non-nil`。换成实际 UITransform component 后，在
全新 session 复跑，页面和 console error 均为 0；该错误来自审查探针，不来自产品代码。

## 8. 性能与 10 Run

### 8.1 30 秒活跃战斗

最终构建、960×640、5 秒预热后采样 30 秒，期间完成第一、第二战并进入第三战：

```text
frames = 1801
sample = 30009.1ms
FPS = 60.0151
mean = 16.6625ms
P95 = 16.8ms
P99 = 16.9ms
worst = 17.0ms
long tasks = 1（95ms）
CDP JS heap used = 16,478,912 -> 19,015,492 bytes
JSEventListeners = 48 -> 48
page/console/network errors = 0
```

### 8.2 连续 10 Run

同一最终构建连续 10 个完整三战 Run，轮换三种 origin，每战只选首个合法奖励：

```text
完成 = 10/10 victory
FPS = 60.0123 .. 60.0179
mean frame = 16.6617 .. 16.6633ms
GC 后 heap used = 19,467,868 .. 21,322,632 bytes
JSEventListeners = 48（10/10 一致）
Canvas nodes = 101 .. 107（随当前 effect 数量变化）
actorNodes = 6（10/10 一致）
pageerror / console error / warning = 0
```

heap 序列无单调增长；结束态回到未选择 build，历史清零。

## 9. T04 验收矩阵

| ID | 结果 | 证据 |
|---|---|---|
| T04-801 | 通过 | 未选禁用；不可选卡片原因可见 |
| T04-802 | 通过 | origin 后三连 start 只创建一场 Battle |
| T04-803 | 通过 | 两次奖励 double-click 各推进一场 |
| T04-804 | 通过 | max-stacks / prerequisite / exclusion 三类 disabled 展示且不选中 |
| T04-805 | 通过 | 0 项 run-error；1/2/3 项实际数量；1 disabled 显示 2 selectable |
| T04-806 | 通过 | 480×800 遮罩下 battlefieldTouches=[]，phase/offers 不变 |
| T04-807 | 通过 | 固定 oracle 三战、18 triggers、0.476 shield、56 status |
| T04-808 | 通过 | `t10Fail=1` 真实 defeat telemetry；无奖励；restart 可用 |
| T04-809 | 通过 | restart 新 seed、runGeneration+1、空节点/选择/历史 |
| T04-810 | 通过 | 1280/960/720/480 四档；cards/labels 在屏内，overlaps=0 |
| T04-811 | 通过 | busy 同步锁 + Run/UI token；旧 start/commit/retry/restart 均 no-op |
| T04-812 | 通过 | 无 skip 控件；零候选只能诊断/重开 |
| T04-901 | 通过 | 139/139 |
| T04-902 | 通过 | Creator 3.8.8 TypeScript 0 |
| T04-903 | 通过 | 新脚本/目录 meta 完整；Cocos doctor 无问题；内部 build 无 Missing Script |
| T04-904 | 接受限制 | 内部 build 5360ms 与最新产物通过；外层 exit 36 不得称为发布构建成功 |
| T04-905 | 通过 | 固定 seed、真实 Canvas、console/network、四 viewport 与截图 |
| T04-906 | 通过 | 100 seeds×3 routes、4 seeds×3 routes、30 Run×3 battle、10 个浏览器 Run |
| T04-907 | 通过 | 30 秒活跃 FPS/帧时/long task 与 10 Run heap/listener 趋势 |
| T04-908 | 通过 | 本报告基于独立 diff、源码、命令和 Playwright 探针，不复用开发自述结论 |

## 10. 残留风险与后续入口

1. Creator 外层进程仍 exit 36，原因仍是 temp/GPU cache 权限类环境错误。T10 以内部 build
   task、产物级门禁和真实浏览器流程作为替代证据；release 前必须在 M6 取得外层 0。
2. 当前只验证 debug Web Desktop；release、生产 CDN/缓存、多浏览器和移动端真机仍待 M6。
3. `tests/verify-t10-ui-flow.js` 是 Playwright CLI run-code 验收脚本，依赖本地 HTTP
   4174 与已存在的 output 目录；其当前证据已落盘，不作为默认 npm 单测入口。
4. 本次未做人工逐像素审美签收；视觉门禁依据原尺寸截图、Node/Label bounds、实际
   font size/line height、`textOverlaps=[]`、真实 pointer 命中和 console/network 证据。

## 11. 最终判断

**T10 返工后独立复审通过，可提交本地里程碑。**

不得推送。提交时应只暂存 T10 明确文件，排除 `$null`、
`.creator/asset-template/`、`settings/v2/packages/cocos-service.json`。Creator 外层构建
环境限制继续保留到 M6 release 门禁关闭。
