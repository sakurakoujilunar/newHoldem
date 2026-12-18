# newHoldem 双模式开发与验证报告

2026 年 12 月 19 日，Windows 本地源码副本。依据用户确认的根目录 newHoldem-dual-mode.md 实施。原请求提及的 newHoldem-short-deck.md 在该目录树中不存在。README 指向目标仓库，当前副本无 .git，无法核对远端或提交号。未推送、部署到公网或修改原许可证。

## 运行与联机

使用 Node 24.14.0 验证。交付目录已安装依赖，开发时运行 `npm run dev`。重新安装可使用 `npm install --no-package-lock --no-audit --no-fund`。生产环境运行以下 PowerShell 命令。

```powershell
npm run build
$env:HOST = '127.0.0.1'
$env:NODE_ENV = 'production'
npm start
```

打开 [本地大厅](http://127.0.0.1:3000)，[健康检查](http://127.0.0.1:3000/api/health) 可确认服务器状态。仅本机使用时先设置 HOST 再启动。局域网联机可在受信网络把 HOST 设置为本机内网地址，使用该地址访问大厅并复制邀请链接。反向代理须转发 /ws 的升级请求。沿用 .env.example、Dockerfile 和 docker-compose.yml，安装 Docker 后可运行 `docker compose up -d --build`。容器数据目录为 /app/data。本次浏览器测试使用独立回环地址、端口与数据目录。

大厅可以快速创建长牌或短牌，也可以打开创建牌桌自定义筹码和强制投入。好友通过房号或邀请链接确认入座，满两名有筹码的玩家即可开局，也可添加陪练。整页刷新会回到大厅，可用原浏览器和邀请链接重新确认入座。临时掉线仍走原 WebSocket 重连。

首手前由房主切换。结算后如显示倒计时，先关自动开局，再切换并确认。切换完成后房主手动开启下一手。牌桌持有自己的修订号、两套注额、分开的统计和对手画像。切换不会重置房号、筹码或座位，按钮只在开局时轮转。复盘顶部可按玩法选择历史手牌。

## 开发记录

1. 基线。React 19、Three.js 和 Vite 负责客户端。Express、ws 和 Node SQLite 负责服务端。前后端共享 TypeScript 牌桌状态机。旧锁文件仍依赖已移除的 Firebase 组件，Bun 1.4.5 冻结安装被拒绝。保留原锁文件，改用 README 的 npm 路径安装 357 个包。原始源码副本 158 项测试全部通过，测试框架计时 3.293 秒，类型检查和客户端、服务端构建成功。安装期间已开始新规则的测试与实现，基线在保留的独立原始副本运行。
2. 牌组与判牌。长牌 52 张、22 人上限，保留 A2345 和原始牌序。短牌每花色 6 到 A，最多 14 人，唯一低 A 顺为 A6789。同花高于葫芦，顺子高于三条。显示类别编号保持稳定，比较分值按玩法转换。快速判牌采用位掩码，参照路径逐个枚举五张子集。编码仍以每花色 13 个槽位表示，短牌跳过每组低四位。K 的点数 13、长牌 169 格及 52 位死牌表是有意保留。
3. 下注。短牌前注默认为 10，按钮另下活盲 10。前注只进入底池和累计投入。按钮左侧先行动，全下时按实际筹码出资。保留发牌烧牌、逐街行动、退回未跟部分、边池和按钮左侧优先分零头。短牌仅余一名能行动时限制其跟注或弃牌。长牌保留原引擎允许超额投入再退还的兼容路径。未足额加注累计达到玩家自己的门槛才恢复加注权。
4. 版本与协议。HTTP 和 WS 建桌接收 ruleSetId。standard-v1 为默认值，shortdeck-v1 沿用传输字段 smallBlind 表示前注、bigBlind 表示按钮盲。switch_rules 携带目标玩法与预期 rulesRevision。开局冻结 handRules，期间改注额仅修改下手配置。行动快照记录强制投入类别、本轮总额、累计投入及行动前选项。重连快照按观看者过滤底牌。切换与开局在同一 Node 进程的同步消息处理段内执行。
5. AI 与数学。短牌 81 类用点数、同花、对子和共同顺子窗口评分，结合位置、人数、前注、跟注成本和有效筹码。翻后用本玩法抽样或单挑河牌枚举，保留五种性格、阻断与对手适应。短牌先验为经验参数，未用真实玩家数据拟合。传给决策模块的状态去除真实牌堆、历史和其他玩家暗牌。DeepSeek 仅在显式配置后参与，超时采用本地动作。短牌不调用标准牌 TexasSolver，提供本地矩阵及教练估算。
6. 复盘。按街截取公共牌，利用行动前可争夺底池和补入金额计算门槛。新记录区分跟注全下与加注全下。短牌参考复盘对随机对手抽样 1,200 次，机器人翻后通常 240 次，单挑河牌枚举 406 组，教练一般抽样 1,600 次。独赢、平局、按并列人数折算的权益与固定补牌命中率分列。范围权重按有效样本总权重归一化。界面将偏差定性展示，Node-Lock 是有假设的频率推演。仅有权益且面临跟注或弃牌时，内部可比较无需未来下注的跟注价值和弃牌价值，不能解释为完整博弈树 EV。

## 迁移和回滚

- 停服，备份整个 DATA_DIR（默认 data），包含 SQLite、WAL、SHM 和原有 JSON。另保留旧程序、配置及锁文件。不要把不同时间的数据库和 WAL 混合还原。
- 账号与长牌沿用 velvet_holdem.sqlite。没有版本的旧记录按长牌读取。短牌使用同目录 shortdeck-v1.sqlite，排行榜接口可传 ruleSetId=shortdeck-v1。短牌的 7-6 杂色赢池成就独立计算。公开持久化牌谱抹去未公开底牌。相同房号和手号重复保存更新已有记录。
- 新库首次启动自动建立，无需覆盖旧表或批量导入。浏览器身份、座位密钥及登录令牌共用。房间状态和切换配置仍驻留内存，重启前应先结束牌局。
- 回滚时停服并另存新数据，使用原版程序和备份目录启动，短牌库另行保留。恢复历史备份会丢失该时间点之后的长牌变更，切换前先核对。测试验证了内存 SQLite 重复写入、事务回滚与旧记录读取，未对真实账号库执行灾备切换。

## 测试记录

| 检查 | 实测结果 |
|---|---|
| npm run lint | tsc --noEmit 成功，2.154 秒 |
| npm test | 173 项通过，失败、跳过、取消均为 0，命令 16.827 秒，Node 测试计时 15.438 秒 |
| npm run build | 成功，4.817 秒，保留 Vite 大包提示 |
| 生产进程 | 直接运行 dist/server.mjs，健康检查、WS 和浏览器流程通过 |
| Docker | docker compose version 找不到命令，未运行容器 |

原 158 项用例保留，新增 15 项在 package.json 显式注册。首轮短牌测试发现 52 张及错误赢家，长牌旧用例暴露过单人加注退还兼容问题。Bun 初次长牌穷举触发默认 5 秒超时，最终采用项目 Node 命令完整执行。

五张组合按高牌、一对、两对、三条、顺子、同花、葫芦、四条、同花顺顺序统计，皇家计入同花顺。每组都比较两条路径的类别与踢脚编码。

| 玩法 | 总数 | 互斥计数 |
|---|---:|---|
| 长牌 | 2,598,960 | 1,302,540 / 1,098,240 / 123,552 / 54,912 / 10,200 / 5,108 / 3,744 / 624 / 40 |
| 短牌 | 376,992 | 122,400 / 193,536 / 36,288 / 16,128 / 6,120 / 480 / 1,728 / 288 / 24 |

两种玩法各追加 2,000 组随机六、七张差分。指定牌面在两种玩法赢家相反。矩阵分别为 169 类 1,326 组合和 81 类 630 组合。短牌单挑翻牌、转牌、河牌枚举 188,790、12,180、406 组。抽样 10,000 次与穷举的误差低于 2.5 个百分点。三人公共皇家同花顺独赢率为零，权益各三分之一。翻牌四张同花时五张固定补牌两街命中率约 30.11%，八张固定补牌约 45.59%。

两种模式各 32 局固定种子机器人对局。覆盖不同人数、短筹码、隐藏信息替换、行动上限、非负筹码、筹码守恒、满桌发牌、前注和按钮、累计短加注、公共牌平分及奇数筹码。30、70、100 的投入在两种玩法均得到主池 90、边池 80、退还 30。另测无密钥、模拟请求超时、求解器模式拒绝、旧记录读取与事务回滚。

### 生产浏览器联机

运行 `npm install --prefix .checks --no-save playwright-core`、`npm run build` 和 `node scripts/dual-browser.cjs`。脚本默认使用已安装的 Edge，自行启动本地生产服务，结束后停止。原始记录见 [联机日志](verification/browser.log) 和 [完整测试输出](verification/test.log)。

- 两个独立 Edge 会话分别为 1440×900、390×900。实际建桌，使用邀请 URL 入座，三手均操作加注、跟注、让牌至摊牌。结果长牌、短牌、长牌，按钮座号 0、1、0，起始底池各 30，结算时每手合计 4,000。两端赢家相同，已公开的九张牌无重复。第二手后手机通过原邀请链接重新确认入座，手号仍为 2。第三手后切回第二手复盘，矩阵显示 81 格。
- 桌面检测到 3 个 canvas，移动端检测到 2D 桌面。此项验证了渲染入口和操作流程，未进行像素级画质、帧率或真机触摸验收。
- 同时另建 7 前注、11 按钮盲的短牌桌，使用两个 WS 客户端检查另一桌状态独立、非房主、过期版本、中途切换、自动开局倒计时、重复切换、旧版本开局。短牌桌开局底池 25，原桌仍在等待。

## 仍有边界

- 本机无 Docker。没有使用真实邮件、外部模型密钥或 TexasSolver 二进制。原有账号单元测试已跑，未用用户真实账号登录。未逐项实测房主离线交接、延迟模型返回与切换同时发生或丢包下的全部竞争。
- 短牌策略、位置和画像先验为经验模型，未提供均衡证明。短牌复盘对可争夺底池计算赔率，权益仍按随机对手估算，未对每层边池分别建模后续行动。固定补牌命中率不包含全部后门听牌。部分老接口保留 evBB 等兼容字段和经验推演分值，不能视为精确收益。
- 运行时采用限量同步抽样，单挑翻牌完整枚举仅用于离线验证。未实现独立计算线程或高并发压力验证。主包约 1.8 MB，Vite 有分包警告。
- 原项目界面以简体中文为主，四份 README 已补充双模式说明，未新增全站多语言框架。个人中心旧账号聚合视图、浏览器偏好、其他低牌成就的逐一对应替代和旧宣传媒体未全面迁移。短牌成绩保存在独立榜库，未合入旧账号的长牌累计成绩。
- bun.lock 与清单不一致，npm 安装未生成新锁，后续依赖版本可能漂移。没有 Git 元数据，无法提供提交号或正常工作区 diff。对照保留的原始文件做了差异检查。未执行远程发布。

## 文件清单

- package.json
- server.ts
- src/App.tsx
- src/components/BlindSettingsModal.tsx
- src/components/GtoSpotInspector.tsx
- src/components/HandRankingsModal.tsx
- src/components/HandReviewModal.tsx
- src/components/PokerScene3D.tsx
- src/components/PokerTable.tsx
- src/components/RangeStrategyMatrix.tsx
- src/components/SessionPnlChart.tsx
- src/components/TableAnalyticsDrawer.tsx
- src/components/TitleScreen.tsx
- src/shared/achievements.ts
- src/shared/dual.test.ts
- src/shared/gtoWorkbench.ts
- src/shared/handEvaluator.ts
- src/shared/handHistorySync.ts
- src/shared/playerInsights.ts
- src/shared/pokerEngine.ts
- src/shared/rules.ts
- src/shared/sessionReview.ts
- src/shared/shortStrategy.ts
- src/shared/types.ts
- server/botAi.ts
- server/botAiAdvisor.ts
- server/botChat.ts
- server/gtoCoach.ts
- server/gtoRanges.ts
- server/gtoSolver.ts
- server/handReview.ts
- server/leaderboard.ts
- server/opponentProfiler.ts
- server/http/gtoRoutes.ts
- scripts/dual-browser.cjs
- .gitignore
- .dockerignore
- README.md
- README.en.md
- README.ja.md
- README.zh-TW.md
- 开发清单.md
- docs/verification/
