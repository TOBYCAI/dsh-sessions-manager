# dsh-sessions-manager

> 中文 | [English](./README.en.md)

![GitHub stars](https://img.shields.io/github/stars/TOBYCAI/dsh-sessions-manager?style=flat-square&color=facc15)
![Downloads](https://img.shields.io/github/downloads/TOBYCAI/dsh-sessions-manager/total?style=flat-square&color=14b8a6)
![License](https://img.shields.io/badge/license-MIT-3b82f6?style=flat-square)
![daily compat](https://img.shields.io/github/actions/workflow/status/TOBYCAI/dsh-sessions-manager/compat.yml?branch=main&label=daily-compat&style=flat-square)
![DSH plugin](https://img.shields.io/badge/DSH-plugin-4d6bfe?style=flat-square)

为 **DeepSeek Harness (DSH)** 补全完整的会话生命周期管理能力。

DSH 原生只提供「归档」一种收尾方式——无法删除会话、无法跨工作区迁移、难以看清子代理与分支血缘，也无法排查陈旧会话对磁盘空间的占用。**dsh-sessions-manager** 在不修改或分叉 DSH 官方源码的前提下，通过设置面板与侧边栏两个入口，提供回收站、跨工作区移动、子代理与分支视图、空白会话清理、星标标签体系及磁盘占用分析等功能。

---

## 快速开始

```sh
dsh plugin --profile desktop add dsh-sessions-manager
```

安装完成后重启 DSH，即可在 **设置 → 会话管理** 以及侧边栏会话行的 `⋯` 菜单中使用。

### 其他安装方式

```sh
# 跟踪 main 分支最新提交
dsh plugin --profile desktop add "github:TOBYCAI/dsh-sessions-manager"

# 本地开发调试（克隆仓库后以软链方式挂载）
git clone https://github.com/TOBYCAI/dsh-sessions-manager.git
dsh plugin --profile desktop add link:/path/to/dsh-sessions-manager
```

> 如同时使用 `dsh web`，将上述命令中的 `--profile desktop` 替换为 `--profile web` 再执行一次即可。

### 卸载

```sh
dsh plugin --profile desktop remove dsh-sessions-manager
```

卸载插件不会修改或删除任何会话日志。此前通过本插件移入回收站的会话，仍会保留在 DSH 原生的「已归档」列表中，可随时在 DSH 内恢复。

---

## 功能概览

| 入口位置 | 新增能力 |
|---|---|
| **侧边栏会话 `⋯` 菜单** | 标记未读、收藏 / 取消收藏、移动会话、删除会话（移入回收站） |
| **侧边栏会话列表** | 拖拽跨工作区移动、子代理折叠徽标 (`▸ N`)、分支标记 (`⑂ 分支`)、手动未读蓝点 |
| **设置 → 会话管理** | 全局会话检索、多维筛选、血缘分组视图、星标与标签、筛选预设、详情与导出、批量操作 |
| **设置 → 维护工具与回收站** | 磁盘占用分析、自动归档策略、回收站恢复与彻底清理 |

---

## 侧边栏增强

### 会话 `⋯` 菜单

在保留官方原有菜单项（置顶、重命名、分叉、复制 Session ID、归档）的基础上，按操作风险插入四项扩展操作。每项都带前置图标，线宽与尺寸跟官方项一致，不额外占行高：

- **标记未读**（顶部）：将状态点置为蓝色；重新进入该会话时自动清除，也可直接点击蓝点手动取消。
- **收藏 / 取消收藏**：与设置面板行首的星标按钮共享同一份本地索引，状态实时互通（菜单侧缓存会话状态最多 30 秒）。
- **移动会话**（归档下方）：在右侧展开目标工作区列表，点击即可迁移；当前所在工作区会标注「当前」并禁用点击。
- **删除会话**（底部红字）：将会话移入插件回收站，而非立即物理删除。

> **实现说明**：自 DSH `0.2.2` 起，菜单由宿主通过 Portal 渲染，无法再通过 DOM 向上定位会话行。本插件优先通过官方 `ctx.contextMenus.register({ target: 'session' })` 注册菜单，由宿主直接传入会话 ID；在 `0.2.0`–`0.2.1` 版本上则自动回退至 DOM 注入方案。

### 拖拽跨工作区移动

除菜单外，支持直接将侧边栏中的会话行拖拽至目标工作区标题上松手迁移：

- 拖入有效目标工作区时高亮提示，拖回原工作区会自动拦截，操作失败时给出明确反馈。
- 拖拽靠近侧边栏列表上下边缘时自动触发滚动（越靠近边缘速度越快，到达首尾自动停止），方便将当前视口外的工作区作为目标。

> **DSH `0.4` 起**：工作区归属与 cwd 已经解耦，移动只改变会话归属（侧边栏分组），不再搬动日志目录，也不改写会话的 cwd —— 这是官方 `attachSession` 的语义。`0.3` 及更早版本仍会物理迁移日志并改写 frame0 的 cwd。

### 子代理/旁支折叠与分支标记

DSH 原生侧边栏默认不展示子代理与旁支行。插件基于官方头部字段（`origin: 'subagent' | 'side'`、`parentSession`、`delegationDepth`）识别血缘关系：

- **绑定子会话折叠**：父会话行在选中或悬停时显示 `▸ N` 徽标（`N` 为子代理与旁支数量），点击即可就地展开缩进的子行，点击子行通过官方 API 直接打开对应会话；子会话被删除后计数同步收敛。行内标签仅在鼠标悬停或键盘聚焦时显现，平时保持与原生会话一致的简洁外观。
- **旁支会话（0.3.0+）**：从来源会话分叉的旁支对话同样折叠在来源会话下，子行带 `⑂ 旁支` 徽标，删除/恢复随父会话级联；回退会话（`origin: 'rewind'`）按官方语义作为普通会话对待，不参与折叠。
- **分支标记**：由其他会话 Fork 产生的会话会带有绿色 `⑂ 分支` 徽标，悬停可查看来源父会话信息。
- **冷启动标题加载**：在 `0.2.2+` 上优先读取官方持久投影缓存（仅读头部，不触发日志全量读取），未命中的冷会话在后台队列分批预热，预热期间以骨架条占位并在完成后自动刷新。确实无标题的历史会话显示为 `未命名 · 短 ID`，悬停可查看完整 ID。

> 为避免与宿主 React 树状态冲突，侧边栏仅对现有行做就地标记与绑定子会话（子代理/旁支）注入，不做跨行重排。如需查看完整的树状血缘分组，请使用设置面板。

### 状态点

插件不改动或遮挡 DSH 原生的四类状态点（运行中、等待接管、完成未读、出错），仅补充一项原生缺失的语义：

| 状态点 | 含义 | 交互方式 |
|---|---|---|
| 🔵 蓝色 | 手动标记未读 | 通过 `⋯` 菜单开启；打开会话后自动清除，或点击蓝点直接取消 |

---

## 设置面板（会话管理）

### 视图、搜索与筛选

- **视图切换**：顶部常驻 **全部**、**活动**、**已归档** 三个高频视图；**已收藏**、**空白**、**回收站** 收纳于行尾折叠箭头中（选中低频视图时保持展开）。
- **多维检索**：搜索框独占首行（支持按标题、会话 ID 或工作区检索，按 `Esc` 一键清空），下方均分「工作区」「标签」「排序」「分组」4 个下拉筛选。工作区下拉菜单除真实工作区外，额外提供「未分组」（无关联工作区）与「工作区已删」（原目录已不存在）两个虚拟分组。
- **状态摘要**：列表顶部实时汇总当前视图的可见会话数与折叠子代理数，并在筛选生效时提供一键「重置筛选」入口；未选中会话时提供轻量的「全选」入口。

### 血缘分组与平铺视图

筛选行右侧「分组」下拉框支持两种展示模式：

- **血缘模式**（默认）：将子代理与旁支折叠至父会话下，并将同一来源 Fork 出的分支聚合为 `▸ N 分支` 组。
  - 分支组内按创建时间升序排列，来源父会话保留在原位。
  - 当父会话被筛选隐藏、归档或删除时，组头自动降级为 `来源：<短 ID>`，确保分支会话不丢失。
  - 子代理不占用顶层计数，也不参与顶层全选。父会话不在当前列表中的孤立子代理，统一归入列表末尾默认收起的「未归属的子代理会话」卡片（搜索命中时自动展开）。
- **平铺模式**：与 DSH 原生列表一致，所有会话与子代理逐行平铺，可逐条独立勾选。

### 会话详情与导出

展开任意会话可查看完整的上下文审计信息：

- 磁盘占用大小
- 轮次（Turns）、步骤（Steps）、用户 / 助手消息数、工具调用次数与图片附件数
- 工具使用分布统计
- 网页搜索与抓取记录
- 通过 `write` / `edit` 修改过的文件列表（已从磁盘移除的路径会自动过滤）
- 上下游血缘关系（父会话、分支会话、子代理、旁支）；回退会话（`origin: 'rewind'`）在父会话旁标注「按独立会话展示」

底部提供两种导出方式：
- **下载原始日志 (ZIP)**：调用官方 `session.export` 接口导出完整原始归档（含子会话与附件；后端不支持时自动隐藏）。
- **导出 Markdown**：由插件渲染为结构清晰的可读对话记录，包含 YAML Front Matter、按轮次划分的章节及工具调用摘要，并自动去重流式增量。

### 批量操作

勾选会话后（支持按住 `Shift` 点击进行区间连选），面板顶部会展开吸顶的批量操作栏，支持一键 **归档**、**恢复**、**删除（移入回收站）** 与 **移动**。

- 全选仅作用于当前界面可见且可独立勾选的顶层行，不会误选折叠中的子代理或虚拟组头。
- 批量删除默认按父会话级联其子代理，并在确认弹窗中明确列出连带数量。
- 批量移动复用单条移动面板，支持选择已有工作区、新建目录或调用系统目录选择器；单条失败不中断其余任务，并在结束后逐条汇报结果。

### 星标、标签与筛选预设

- **星标**：点击会话行左侧星标即可收藏或取消，支持乐观更新与失败回滚。「已收藏」视图与活动 / 归档状态正交，已归档的会话同样支持收藏。
- **自定义标签**：全局最多支持 200 个标签，单会话最多挂载 10 个；支持创建、重命名与合并标签。删除标签仅移除标签定义与绑定关系，不影响会话本身。
- **筛选预设**：可将当前的「视图 + 工作区 + 排序 + 标签」组合保存为预设（最多 20 条），方便一键切换常用工作流。

> 星标、标签与筛选预设均保存在本机 DSH 数据目录下的插件索引中，不随账号跨设备同步；彻底清理会话时，其关联的星标与标签映射会自动清除。

### 维护工具：存储占用、标签管理与自动归档

标题栏右上角提供连续分段控件（每次互斥展开一项，默认收起，不影响列表加载速度）：

- **存储占用**：按工作区汇总会话日志磁盘占用并展示占比条与会话数，同时列出体积最大的前 10 个会话。
- **标签管理**：集中新建、重命名、合并与删除自定义标签。
- **自动归档**：支持自动将超过 30 / 60 / 90 天未活动的会话移入「已归档」（默认关闭）。当前正在使用的会话与已收藏会话默认受保护（收藏保护可手动关闭）。开启后每日在打开面板时惰性检查一次，也可点击「立即检查」手动触发。

---

## 回收站

通过本插件删除的会话采用**软删除**机制：原始日志文件暂保留在原工作区目录中，仅在插件回收站索引中登记待清理状态。

同时，插件会将被删会话同步写入 **DSH 原生归档**。这样即使停用或卸载本插件，已删除的会话也不会重新回到活动列表，而是安安静静地留在 DSH「已归档」中；从回收站恢复时，则会按删除前的原始状态对称还原。

### 回收站操作

- **恢复**：将选中的会话还原回原工作区与删除前状态。
- **彻底删除**：从磁盘永久移除日志文件与多代共存的旧日志副本，并落盘墓碑防止宿主旧索引回魂。
- **仅移除记录**（幽灵条目）：当日志已被插件之外删除或移走、恢复与彻底删除都无法成功时，可以只清理回收站里的这条记录并落盘墓碑。它**不删除任何文件**——只要磁盘上还能找到日志、或后端仍能读到该会话，就会被直接拒绝，避免这个入口变成绕过彻底删除的捷径。
- **子代理级联**：删除父会话时默认连带整棵子代理子树（可在确认弹窗中取消勾选以保留）；恢复与彻底删除同样自动级联。用户单独删除的子代理不会被父会话重新认领。
- **清空与保留策略**：支持一键清空回收站、设置自动清理期限（默认永久，可选 7 / 30 / 90 天）以及一键校验底层日志文件完整性。

> **安全校验**：恢复与彻底删除均会先核验磁盘上的真实文件与代际路径。若目标已不存在或删除复核未通过，将返回明确错误并保留索引条目，绝不出现「提示成功但文件仍残留」的假成功状态。

---

## 截图预览

<details>
<summary>展开查看 8 张截图（侧边栏菜单 / 设置面板 / 已收藏 / 会话详情 / 批量移动 / 自动归档 / 存储占用 / 回收站）</summary>

![主页侧边栏 ⋯ 菜单（标记未读、移动会话、删除会话）](assets/screenshot-session-submenu.png)

![设置面板「会话管理」（搜索筛选、血缘分组与分段管理工具栏）](assets/screenshot-session-settings.png)

![已收藏（星标）视图](assets/screenshot-session-starred.png)

![会话详情（磁盘占用 / 统计 / 工具使用与导出）](assets/screenshot-session-details.png)

![批量移动面板与吸顶批量操作栏](assets/screenshot-session-multimove.png)

![自动归档面板（右上角分段控件展开）](assets/screenshot-session-autoarch.png)

![存储占用分析（右上角分段控件展开）](assets/screenshot-session-storage.png)

![回收站（恢复与彻底清理）](assets/screenshot-session-trash.png)

</details>

---

## 机制说明与常见问题

### 1. 为什么移动「正在使用」的会话会进入排队？

DSH 为每个会话日志加了单写者锁：只要会话在界面中被打开或选中，写所有权就会被 agent-loop 持有，且官方目前没有提供「关闭会话」的接口，只有当 **DSH 进程退出**时才会释放（单纯切换走或等待都不会释放）。此时强行迁移会导致写入端继续向旧路径追加，甚至重建空壳目录。

因此，插件对被占用的会话采用**异步排队迁移**策略：
1. 发起移动时，会话写入持久化队列（`~/.dsh/sessions-manager/pending-moves.json`），界面如实提示「已排队」。
2. 在 DSH 下次启动后的前 30 秒内，插件会按 `0 / 1 / 3 / 6 / 12 / 30` 秒密集重试，抢在浏览器打开会话前完成迁移；此后每 2 分钟兜底一次，并在宿主释放会话时触发。
3. 队列上限为 50 条；同一任务因**非占用原因**连续失败 5 次将放弃并记录原因（启动前 30 秒内的竞态失败不计入）。
4. 队列非空时，面板会显示「待移动队列」供随时取消；后台完成或放弃后会生成持久化通知（最多保留 20 条、最长 7 天），下次打开 DSH 时弹窗提醒。

> **操作建议**：若需迁移当前正打开的会话，先发起移动使其进入队列，随后重启 DSH 并**暂勿点开该会话**，启动后数秒内即可自动完成迁移。

### 2. 如何判定「空白会话」？

由于新建会话默认包含日志头部与生命周期元数据帧，仅靠文件体积无法判断是否为空会话。插件采用**基于事件类型的官方解码判定**：

- 仅当日志在头部之外没有任何实质内容事件时，才判定为空白。
- **插件注入的上下文不计入内容**：若 `agent/inbox/spliced` 事件仅插入了 `source.kind` 以 `plugin:` 开头或 `form: 'instructions'` 的消息且未删除任何消息，该会话仍视为空白；真实用户消息及无法识别的载荷则计为非空。
- **宁漏勿误**：解码失败的会话一律按非空处理；空白精判、详情、导出和物理迁移会校验 JSONL/zstd 完整性，即使官方只静默返回部分事件也会明确报错，不会把损坏日志误判为空白或导出残缺内容。
- 判定在后台异步队列执行，结论按文件指纹缓存并跨重启复用，不阻塞侧边栏首帧渲染。在侧边栏中，空白会话会被自动隐藏，但**当前正在查看的会话永远保留可见**。

---

## 已知限制

- **活跃会话需重启才能完成迁移**：受限于上游写锁机制，无法在不重启 DSH 的情况下迁移当前持有写锁的会话。
- **降级 Runtime 可能导致新会话不可读**：DSH 日志迁移为单向过程，且会保留旧代文件（同一目录可能同时存在 `session.jsonl.zstd` 与 `session.vN.jsonl.zstd`，插件默认读取最高代）。如需回滚 DSH 版本，请提前备份 `~/.dsh/sessions`。
- **无法修复已损坏的历史日志**：遇到未知事件或损坏数据时，插件会明确报错并保护会话不被误判为空白，但不提供修复能力。
- **星标、标签与预设为本地数据**：存储在当前设备的 DSH 数据目录中，不会随账号同步。

---

## 兼容性

支持 **DSH `0.2.0` 及以上版本**（已核验覆盖至 `0.4.0-rc.1`），客户端同时兼容 React 18 与 React 19 运行时，兼容 DSH Desktop 与 `dsh web`，支持 macOS、Windows 与 Linux。

| Runtime 版本 | 适配状态 | 说明 |
|---|---|---|
| `0.4.x` | 完整支持 | 工作区归属改按 `sessionIds` 记账，目录取自 `environments.mainDirectory`；跨工作区移动只转移分组，不再搬日志目录、不再改写 frame0；彻底删除走官方 `reserveDeletion` 预留，被占用时返回 409 而不是先 detach |
| `0.3.x` | 完整支持 | React 19 客户端运行时；投影缓存读取走 `sessionProjections.getProjectionsFromCache`；旁支会话（`origin: 'side'`）按绑定子会话折叠与级联管理，回退会话（`origin: 'rewind'`）按普通会话对待 |
| `0.2.2 – 0.2.x` | 完整支持 | 接入官方 `contextMenus` 菜单注册、`settings.section.icon` 槽位与 `sessionProjectionCache` 持久投影缓存（零 I/O 冷标题读取） |
| `0.2.0 – 0.2.1` | 基础支持 | 菜单自动回退至 DOM 注入、冷标题回退至日志修正；其余能力按宿主接口探测动态开放 |

> 对于尚未验证的未来 Runtime 版本，插件将按 `/archived-sessions/capabilities` 的探测结果自动降级，仅开放经过安全校验的操作，绝不盲目猜测内部路径。
>
> `0.1.x` 已停止支持。旁支会话是 DSH 0.3.0 新增的会话形态：从来源会话分叉、生命周期跟随来源会话，插件为其提供独立徽标、折叠、级联删除/恢复与详情血缘展示；回退会话按官方语义作为普通会话列出，不会被误判为分支或子代理。面板标题栏的版本号徽标悬停时会显示当前激活的投影读面（`0.2` / `0.3`），便于快速核验运行世代。

---

## 开发与架构

仓库已预构建 `lib/` 目录，直接克隆即可作为本地插件加载，无需额外构建步骤。如需修改源码：

```sh
npm i -D esbuild
npm run build       # 使用 esbuild 重新生成 lib/
npm run check:dist  # 校验源码与预构建产物一致性（CI 同款检查）
npm test            # 运行全部单元测试
```

> 修改 `package.json` 版本号后必须执行 `npm run build`，以确保构建指纹（`vX.Y.Z+源码哈希`）与产物保持同步。

<details>
<summary>展开查看目录结构与 Host API 路由表</summary>

### 源码结构

```
package.json               npm 元数据 + dsh.bundle.patch + dsh.client 注册配置
cordis.patch.yml           向 profile bundle 注入插件声明
build.mjs                  esbuild 构建脚本（生成 lib/ 与可复现构建指纹）
lib/index.js               预构建 Host 端（ESM）
lib/client.js              预构建 Client 端（ModuleLoader CJS handshake）

src/index.js               Host 入口：路由注册、归档 / 回收站 / 移动编排
src/compat/capabilities.js 能力探测矩阵（按持久化代际决定可用操作）
src/compat/persistence.js  持久化适配层（优先校验 locate 结果，回退受控推导）
src/handle-era-ops.js      SessionHandle 世代操作实现（归档 / 移动 / 彻底删除）
src/handle-era-paths.js    三层守卫式路径推导（根目录 → 目录结构 → ID 归属 → 最高代际）
src/path-guard.js          日志路径归属纯函数校验
src/active-session.js      活跃会话心跳上报（按 clientId 分桶，45s TTL）
src/pending-moves.js       跨重启排队移动队列与重试调度
src/move-notices.js        排队移动终局通知的持久化与确认
src/auto-archive.js        自动归档策略配置（schema v4）与候选判定
src/storage-stats.js       磁盘占用聚合统计
src/lineage.js             血缘关系分类与事件类型法空白判定
src/projection-hints.js    官方持久投影缓存冷读助手（零 I/O）
src/empty-scan-index.js    空白判定结论磁盘缓存（指纹 + TTL 双闸门）
src/star-index.js          星标索引（schema v3）
src/tag-index.js           标签索引（schema v4）
src/saved-filters.js       筛选预设索引（schema v1）
src/title-persist-index.js 标题与元数据持久化索引
src/session-meta-cache.js  会话元数据内存缓存
src/markdown.js            会话日志转 Markdown 渲染器
src/zstd-frame.js          zstd 多帧扫描与 frame0 cwd 重写
src/state-temp-sweep.js    原子写入残留临时文件清理

src/client/index.jsx       Client 入口：设置面板 UI、侧边栏增强与官方槽位注册
src/client/logic.js        可单测的纯前端逻辑（折叠、计数、筛选、拖拽步长等）
```

### Host 路由参考

| 方法 | 路径 | 说明 |
|---|---|---|
| `POST` | `/archived-sessions/capabilities` | 返回持久化代际、各项操作能力开关及客户端自证信息（`clientMenu` / `clientUi`） |
| `POST` | `/archived-sessions/active-session` | 上报当前客户端正在查看的活跃会话 ID |
| `POST` | `/archived-sessions/sessions` | 列出全部会话及状态，供设置面板使用 |
| `POST` | `/archived-sessions/archive` / `archive-many` | 归档单个或批量会话 |
| `POST` | `/archived-sessions/restore` / `restore-many` | 取消归档单个或批量会话 |
| `POST` | `/archived-sessions/delete` / `delete-many` | 移入回收站并同步写入原生归档，默认级联子代理（`cascadeSubagents: false` 可保留） |
| `POST` | `/archived-sessions/trash/list` | 列出回收站中的会话 |
| `POST` | `/archived-sessions/trash/restore` | 从回收站恢复会话（连带恢复当时级联的子代理） |
| `POST` | `/archived-sessions/trash/purge` / `purge-many` | 彻底删除回收站中的会话或清空回收站（支持级联） |
| `POST` | `/archived-sessions/trash/settings` | 读取或更新回收站自动清理策略 `{ retentionDays }`（`0 / 7 / 30 / 90`） |
| `POST` | `/archived-sessions/trash/verify` | 校验回收站条目对应的底层日志文件完整性 |
| `POST` | `/archived-sessions/workspaces` | 列出可选目标工作区 |
| `POST` | `/archived-sessions/move` / `move-many` | 跨工作区移动会话；被占用会话返回 `{ queued: true }` 并入队 |
| `POST` | `/archived-sessions/pending-moves` | 查询待移动队列 |
| `POST` | `/archived-sessions/pending-moves/cancel` | 取消排队中的移动任务 `{ sessionIds }` |
| `POST` | `/archived-sessions/pending-moves/notices/ack` | 确认并清理排队移动终局通知 |
| `POST` | `/archived-sessions/details` | 获取单会话详情（磁盘、轮次、工具、抓取、修改文件、血缘） |
| `POST` | `/archived-sessions/sidebar-state` | 获取侧边栏权威标题、回收站 ID、墓碑、血缘分层、后台队列状态与移动通知 |
| `POST` | `/archived-sessions/lineage-tree` | 获取递归子代理血缘树 |
| `POST` | `/archived-sessions/star/set` | 设置或取消星标 `{ sessionId / sessionIds, starred }` |
| `POST` | `/archived-sessions/tags/list` / `create` / `rename` / `merge` / `delete` / `set` | 标签管理及会话标签绑定 |
| `POST` | `/archived-sessions/filters/list` / `save` / `delete` | 筛选预设管理（上限 20 条） |
| `GET` | `/archived-sessions/export-md?sessionId=` | 导出单会话为人类可读的 Markdown 文件 |
| `POST` | `/archived-sessions/storage` | 按工作区聚合存储占用并返回体积 Top N 会话 |
| `POST` | `/archived-sessions/auto-archive/settings` / `run` | 读取/更新自动归档策略或立即执行一次归档检查 |

</details>

---

## License

[MIT](./LICENSE) © TOBYCAI
