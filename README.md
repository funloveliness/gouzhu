# 构筑

围绕 Roguelite 构筑与实时自走棋战斗玩法的项目工作区，包含 Cocos Creator 游戏原型、机制研究报告与设计文档。

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `MossAutobattler/` | Cocos Creator 3.8.8 工程：2D 斜俯视实时自动战斗沙盒，含数据化战斗 AI、局内长局流程原型与 Node.js 回归测试 |
| `qwen4max/` | 构筑机制系统性研究报告（Roguelite / 构筑 / 随机 / 成长 / 风险收益 / 长期可玩性），含分章 `report/` 与 `uploads/` |
| `构筑提示词.md` | 项目提示词与设计输入 |
| `gemini4 hydrogen.md` | 机制与设计研究参考 |
| `一、项目愿景与核心卖点.docx` | 项目愿景与核心卖点文档 |
| `qwen4max.zip` | 研究报告压缩包 |

## MossAutobattler 快速开始

1. 使用 Cocos Creator 3.8.8 打开 `MossAutobattler/` 工程。
2. 打开 `MossAutobattler/assets/scenes/BattleScene.scene`，在编辑器中预览。
3. 纯逻辑回归测试（Node.js 22，无需安装依赖）：

```powershell
cd MossAutobattler
npm test
```

详细操作、构建方式与各版本边界见 `MossAutobattler/README.md`。

## 说明

- 仓库遵循 `MossAutobattler/.gitignore`，未提交 Cocos 缓存与构建产物（`library/`、`temp/`、`build/`、`output/`、`profiles/` 等），这些内容可由 Cocos Creator 在本地重新生成。
- 研究报告中的机制描述与数据均来自原文标注的来源与日期，引用时请以原文证据标签为准。
