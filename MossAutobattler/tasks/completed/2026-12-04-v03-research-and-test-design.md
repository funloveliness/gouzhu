# V0.3 既有研究、跨游戏机制与首片测试设计

> 完成日期：2026-12-04（Asia/Shanghai）
> 负责人：Codex_小肥鱼
> 复核：Codex_Luna

## 交付

- [既有研究盘点](../handoff/2026-12-04-v03-research-inventory.md)
- [首片独立测试设计](../handoff/2026-12-04-v03-first-slice-test-design.md)
- [既有研究清单](../../docs/V0.3/research/2026-12-04-existing-research-inventory.md)
- [跨游戏机制对照](../../docs/V0.3/research/2026-12-04-cross-game-mechanisms.md)

## 结论

- 仓库此前没有正式跨游戏构筑研究；V0.1/V0.2 战斗与 AI 资料仍可复用。
- 研究覆盖 Balatro、Hades、The Binding of Isaac、Inscryption、TFT 海克斯强化、大橘大利、Slotbound、出发吧冒险家、BALL x PIT、ForgeTax、Backpack Battles、Luck be a Landlord、Wildfrost 等样本。
- 首片维持余烬、共生、晶脉三条路线，重点验证资源转换、条件倍率、护盾破反馈和有限触发链。
- 测试设计包含 84 条编号用例，覆盖纯逻辑、确定性、构筑差异、重开、UI、浏览器、性能与独立审查。

## 复核结果

- Luna 统一路线命名为“余烬 / 共生 / 晶脉”。
- Luna 冻结交叉奖励入口、首片不跳过奖励、无正式互斥、预算 `4/32`、状态刷新语义和失败 fixture。
- Luna 验证核心官方来源及“大橘大利”二手来源当前可访问。
- 研究结论已转成可执行测试要求；实际代码审查仍需在 T03 完成后由小肥鱼独立执行。
