# MossAutobattler

基于 Cocos Creator 3.8.8 的 2D 斜俯视实时自动战斗沙盒。V0.2 在固定古树遗迹场景中实现数据化战斗 AI：近战接近、远程保持射程、辅助后排站位、目标评分与迟滞、追击范围限制和轻量软避让。

## 打开与预览

1. 在 Cocos Dashboard 中导入或打开本目录。
2. 使用 Cocos Creator 3.8.8 打开工程。
3. 打开 `assets/scenes/BattleScene.scene`。
4. 点击编辑器顶部预览按钮。

已构建的 Web Desktop 版本位于 `build/moss-web/`。由于浏览器不允许从 `file://` 直接加载资源，请从该目录启动本地 HTTP 服务，例如：

```powershell
python -m http.server 4173 --bind 127.0.0.1
```

然后打开 `http://127.0.0.1:4173/`。

## 操作

- 右上角“暂停/继续”冻结或恢复战斗时间、移动、攻击和冷却。
- 点击任意敌人设置集火；点击战场空白区域取消集火。
- 点击苔灯兽的“生命壁垒”立即为全队提供护盾。
- 点击焰尾兽或晶角兽技能后，再点击战场位置确定技能中心。
- 暂停时点击右侧预备位，替换当前血量比例最低的存活我方单位。
- 战斗结束后点击“重新开始”重载场景。

## V0.2 战斗 AI

- 每个单位通过 `behavior` 配置移动、索敌和避让参数，职业名称不参与行为判断。
- 近战进入攻击停带后停止追击；远程尝试保持理想射程；辅助先到达后排距离，被接近后不再无限倒退。
- 索敌按配置间隔重算，并带当前目标迟滞。集火提高评分，但不能绕过攻击状态和追击范围。
- 软避让采用有限速度的位置修正，允许轻微重叠；相同阵营和敌对阵营权重可分别配置。
- 单位处于有效攻击状态时会限制避让造成的向外位移，避免因分离反复退出攻击距离。

## 测试

纯逻辑回归测试使用 Node.js 22 内置测试运行器，不需要安装依赖：

```powershell
npm test
```

默认 `npm test` 当前包含 43 项测试：保留 V0.1 的 16 项回归测试、18 项 V0.2 AI 测试、2 项稳定性测试，以及 7 项死亡时序/软避让回归测试。

Creator 工程类型检查使用 Creator 3.8.8 自带的 TypeScript：

```powershell
node "D:\AI\CocosEditors\Creator\3.8.8\resources\app.asar.unpacked\node_modules\typescript\bin\tsc" --noEmit -p tsconfig.json
```

## 构建

```powershell
& "D:\AI\CocosEditors\Creator\3.8.8\CocosCreator.exe" `
  --project "C:\Users\刘增凡\Desktop\构筑\MossAutobattler" `
  --build "platform=web-desktop;debug=true;startScene=6e12fbc8-461f-4b02-babd-d2db45ce6d62;outputName=moss-web;buildPath=project://build"
```

构建成功时 Creator 进程退出并可生成 `build/moss-web/index.html`。

## 目录

```text
assets/
  scenes/                    启动场景
  scripts/
    BattleGame.ts            Cocos 场景、输入和事件编排
    config/                  单位与敌人数据
    core/                    不依赖 Cocos 的战斗规则
    view/                    Graphics/Label 占位视觉与 HUD
tests/                       纯逻辑回归测试
docs/                        阶段报告与实施计划
output/playwright/           本次验收截图
```

## V0.1 边界

- 美术与动画均为运行时绘制的占位视觉，不包含正式角色资源、Spine 动画或音效。
- 保留 Creator 模板默认分辨率与适配设置，没有替产品决定最终横竖屏方案。
- 移动端帧率和触控手感尚未完成真机验证。
- 不包含成长、进化、融合、随机地图、撤离和局外经济。

## V0.2 边界

- AI 参数是首轮原型值，仍需要更多单位组合和长期战斗数据继续调整。
- 仍是单竞技场、少单位场景，没有复杂寻路或导航网格。
- 尚未验证多单位、多帧率、移动端触控和长时间连续游玩的稳定性。
