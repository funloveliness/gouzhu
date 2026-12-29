# 培养进化型 Roguelike 战斗沙盒 V0.1 实施计划

> **给执行代理：** 使用 `superpowers:executing-plans` 按任务顺序执行。当前用户已明确要求“按这个方案执行”，本计划以用户提供的 V0.1 技术设计文档为已批准规格。

**目标：** 在 Cocos Creator 3.8.8 中交付一个可运行的单场景战斗沙盒，3 名我方单位与 3 名敌人自动战斗，并支持暂停、集火、主动技能、预备位替换和胜负结算。

**架构：** 纯 TypeScript `BattleSimulation` 负责确定性战斗规则；Cocos 组件只负责输入、渲染和场景编排。单位、敌人、技能和数值集中放在数据配置中，运行时用 Graphics 与 Label 绘制占位美术，不引入第三方资源或插件。

**技术栈：** Cocos Creator 3.8.8、TypeScript、Cocos `Graphics` / `Label` / `Canvas`、Node.js 22 内置测试运行器。

---

## 范围与验收

- 采用固定 2D Canvas 正交显示，保留 Creator 模板默认分辨率与适配设置，不决定产品横竖屏。
- 上阵苔灯兽、焰尾兽、晶角兽各 1 名，预备位显示 1 名苔灯兽替补。
- 敌人为近战兵、远程射手、精英重装兵各 1 名。
- 我方与敌人均能自动寻敌、移动、普攻、受击、死亡。
- 苔灯兽提供周期护盾和全队主动护盾。
- 焰尾兽普攻附带灼烧，被近战攻击时施加反击灼烧，主动技能为指向区域爆发。
- 晶角兽具有减伤和近战反弹，主动技能为指向区域定身。
- 点击敌人设置集火；点击空白取消集火；集火目标死亡后自动清除。
- 暂停时战斗时间、移动、攻击和冷却全部冻结，但按钮和区域指向仍可响应。
- 主动技能冷却期间不可重复释放，按钮显示剩余秒数。
- 暂停时可以点击预备位，将我方当前血量最低的存活单位替换为预备单位。
- 任一阵营全灭后停止模拟并显示胜利、失败或平局；支持重试。
- 不实现成长、进化、融合、随机地图、撤离和局外系统。

## 任务 1：搭建 Cocos 工程与运行入口

**文件：**
- 从 Creator 3.8.8 `empty-2d` 模板复制：`package.json`、`tsconfig.json`、`.gitignore`、`.creator/default-meta.json`、`settings/v2/packages/engine.json`、`profiles/v2/packages/scene.json`
- 新建：`project.json`
- 新建：`assets/scenes/BattleScene.scene` 及其 `.meta`
- 新建：`assets/scripts/BattleGame.ts` 及其 `.meta`

1. 复制模板脚手架，将工程名改为 `MossAutobattler`，Creator 版本标记为 `3.8.8`。
2. 给启动脚本创建稳定 UUID，并按 Cocos 22 字符压缩 UUID 规则写入场景组件 `__type__`，使 Canvas 上的 `BattleGame` 成为唯一启动组件。
3. 场景只保存 Canvas、正交 Camera、UITransform、Canvas、Widget 与 `BattleGame`；地形、单位、HUD 和结算面板由运行时创建。
4. 所有新增目录和资源同时提供 `.meta`。
5. 用 Creator 3.8.8 导入工程，确认 `BattleGame` 被正确识别。

**验证：**

```powershell
$creator = 'D:\AI\CocosEditors\Creator\3.8.8\CocosCreator.exe'
Start-Process -FilePath $creator -ArgumentList '--project','C:\Users\刘增凡\Desktop\构筑\MossAutobattler' -WindowStyle Hidden
```

预期：Creator 完成导入，无“Missing Script”或场景解析错误。

## 任务 2：先写核心规则失败测试

**文件：**
- 新建：`tests/battle-simulation.test.ts`

1. 使用 `node:test` 和 `node:assert/strict`，只导入将要实现的纯逻辑模块。
2. 先覆盖以下行为：
   - 初始化为 3 名我方与 3 名敌人。
   - 最近目标选择正确。
   - 集火有效目标优先于最近目标。
   - 非我方单位或无效 ID 不能被设为集火。
   - 移动减少与目标距离。
   - 护盾先于生命值吸收伤害。
   - 主动技能成功释放后进入冷却，冷却期间不能重复释放。
   - 全队护盾、范围伤害灼烧、范围定身产生对应状态。
   - 暂停时状态、位置和冷却完全不变，指向技能仍可释放。
   - 双方全灭返回 `draw`，仅有敌人全灭返回 `victory`，仅有我方全灭返回 `defeat`。
3. 运行测试并确认因 `BattleSimulation` 尚不存在而失败。

**验证：**

```powershell
node --experimental-strip-types --test tests/battle-simulation.test.ts
```

预期 RED：模块加载失败，证明测试运行链路有效。

## 任务 3：实现纯 TypeScript 战斗核心

**文件：**
- 新建：`assets/scripts/core/BattleTypes.ts`
- 新建：`assets/scripts/core/BattleSimulation.ts`
- 新建对应 `.meta`

1. 定义阵营、位置、被动效果、自动效果、主动效果、角色定义、运行时角色、战斗事件和结果类型。
2. 实现目标选择、移动、边界约束、简单分离避让、普攻、伤害减免、护盾吸收、灼烧、定身、死亡和胜负判定。
3. 我方集火目标存活时优先攻击该目标；目标无效时回退到最近敌人。
4. 实现苔灯兽周期护盾、焰尾兽反击灼烧、晶角兽概率反弹与减伤。
5. 实现 3 个主动技能及冷却；暂停只阻止时间推进，不阻止主动释放。
6. 实现暂停时替换我方最低血量存活单位为给定替补定义。
7. 运行测试直到全绿，并保持逻辑不使用 `cc` 导入。

**验证：**

```powershell
node --experimental-strip-types --test tests/battle-simulation.test.ts
```

预期 GREEN：全部测试通过。

## 任务 4：加入数据驱动配置和占位视觉

**文件：**
- 新建：`assets/scripts/config/BattleConfig.ts`
- 新建：`assets/scripts/view/ShapePainter.ts`
- 新建：`assets/scripts/view/ActorView.ts`
- 新建对应 `.meta`

1. 配置 3 名我方、1 名预备位、3 种敌人的全部数值、颜色、定位、攻速、射程、移动速度、技能与被动。
2. 使用 Graphics 绘制古树遗迹地面、路径、石圈、树木剪影、角色轮廓、血条、护盾条和状态标记。
3. 用 Label 显示单位名、生命值和状态；用 Graphics 绘制焦点箭头、范围预警、弹道与技能爆发。
4. 视觉使用战斗核心的纯坐标数据，不把表现层引用写回核心状态。

**验证：**

```powershell
node --experimental-strip-types --test tests/battle-simulation.test.ts
```

预期：加入配置后核心测试仍全绿，配置数据不依赖 Cocos。

## 任务 5：实现场景编排、输入和 HUD

**文件：**
- 修改：`assets/scripts/BattleGame.ts`
- 新建：`assets/scripts/view/BattleHud.ts`
- 新建对应 `.meta`

1. `BattleGame` 创建 `BattlefieldRoot`、`ActorsRoot`、`EffectsRoot`、`HudRoot`，并根据 Canvas 尺寸布局。
2. 每帧以最大 `1/30` 秒切片推进模拟，读取战斗事件并生成短暂视觉反馈。
3. 创建暂停按钮、3 个技能按钮、集火状态文字、预备位卡片和结算遮罩。
4. 苔灯兽主动技能立即释放；焰尾兽和晶角兽点击按钮后进入区域指向状态，下一次战场点击确定中心点。
5. 点击敌人设置集火；点击空白取消集火；区域指向状态优先级高于普通集火点击。
6. 暂停按钮切换核心暂停状态；暂停时仍允许技能和区域指向。
7. 结算面板显示结果与“重新开始”，重新开始通过重新加载当前场景实现。
8. 在 `onDestroy` 中反注册 `view`、节点触摸和按钮事件。

**验证：**

```powershell
node --experimental-strip-types --test tests/battle-simulation.test.ts
```

预期：核心回归测试通过；Creator 控制台无脚本编译错误。

## 任务 6：完整验证与文档

**文件：**
- 修改：`README.md`
- 新建：`docs/V0.1-阶段报告.md`

1. 运行 Cocos 3.8.8 导入并做 Web Desktop 构建或预览。
2. 打开 `BattleScene`，检查 Canvas、Camera、场景层级、单位血条、中文 UI 和技能按钮。
3. 手动执行 3 次完整战斗：观察自动寻敌、移动、普攻、技能、暂停、集火、定身、死亡与结算。
4. 检查技能冷却不可重复释放，暂停时冷却和位置静止，恢复后继续。
5. 检查预览控制台和 Creator 日志无脚本异常；记录无法自动化验证的移动端性能边界。
6. 在 README 写明打开、预览、测试命令和操作方式。
7. 阶段报告列出新增文件、验证证据、已知限制和未验证项。

**验证：**

```powershell
node --experimental-strip-types --test tests/battle-simulation.test.ts
```

预期：测试全部通过；Cocos 导入/编译成功；至少 3 次完整战斗可结束并重开。

## 最终自检

- 每个规格功能都能对应到配置、核心逻辑或 HUD 调用点。
- 不包含 `TODO`、未实现占位或第三方依赖。
- 核心类型和字段名在测试、模拟、配置、表现层保持一致。
- 新增资源均有 `.meta`，场景引用的脚本 UUID 与压缩类型一致。
- 暂停、冷却、集火失效、双方全灭和空阵营均有明确行为。
