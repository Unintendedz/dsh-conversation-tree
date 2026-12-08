# dsh-conversation-tree

[English](./README.md) | 中文

面向 DeepSeek Harness 的不可变对话时间线分叉、换模型重跑对比、AI 回复精修与紧凑轮次树画布插件：

- **编辑提问**：点击用户消息下方的「编辑提问」，原气泡直接展开为紧凑的内联编辑器（无弹窗），保留原有的图片与文件附件以及同轮后续追加指令，并支持直接选择新分支使用的模型与推理强度。主动停止生成的轮次（包括未产生 `turn/end` 的中断步骤）同样可直接编辑分叉。
- **重新生成与多模型对比**：AI 回复操作栏提供 `↻ | ▾` 组合按钮。点击 `↻` 立即使用当前会话模型重放该轮全部人工输入；点击右侧 `▾` 可选择其他模型重跑同一轮提问，便于多模型同题对比（自动排除隐藏的运行时注入上下文）。
- **编辑回答**：点击 AI 回复操作栏的「编辑回答」，原消息原地展开内联编辑器。保存后创建不可变子分支：原样保留该条回复之前的全部继承前缀，写入精修后的回答正文并剥离旧思考块，闭合当前轮次且不调用模型，便于直接顺着修订后的结论继续后续对话。
- **零闪烁内联秒切**：存在多个版本的提问或回答旁显示 `‹ 2 / 4 ›` 切换器，并根据上下文自动附带自定义分支名、`已编辑` 标记或不同模型简称胶囊。聊天内联切换器仅针对插件产生的编辑与重跑版本，不混入侧栏独立的原生分支。客户端家族级 SWR 缓存配合宿主修订号摘要缓存，使左右切版本与切页签无需整棵树重拉白屏。
- **紧凑轮次树画布（完整收录原生分支）**：「树」标签页在支持拖拽平移与缩放的二维画布上绘制完整的 `parentSession` 对话家族——包括通过 DSH 原生「在新对话中分支」或「分叉会话」创建的分支。刚点击原生分支、尚未发送新消息时会立即显示为可点击的「新分支」占位卡，继续对话后自动转为带「独立分支」标记的完整轮次卡，并随并行会话状态实时同步。连续 3 轮及以上未分叉且无会话终结的中间段落自动折叠为叠层卡（点击即可展开）。每张卡片右上角 `⋯` 菜单支持**命名分支**（插件创建的分支还支持**提升为独立会话**或随时**收回对话树**）；点击任意卡片即可切到对应分支并滚动定位到该轮消息，停在中间轮次的父会话会标注「会话终点」以便一键切回。
- **无侵入侧栏合并与无工作区支持**：在 `sidebar.workspaces` 视图层将插件创建的同家族分支折叠为单一行，自动汇总家族内最新活动时间、运行状态、未读完成与待审批交互，绝不篡改宿主 `archivedSessionIds`。DSH 原生的「在新对话中分支」以及手动提升为独立会话的分支继续在侧栏保持独立（便于多会话并行），同时在「树」画布中统一呈现谱系；完整支持工作区会话与无工作区散装会话（projectless sessions）。

每次编辑或重跑都会创建记录 `parentSession` 的独立物理子会话，永不覆盖源会话历史。分支模型选择通过 Node 异步局部作用域隔离 `agentDefaultModel.saveSelection`，确保为分支指定模型不会改写宿主全局默认模型，而日常手动切换模型仍保持原生行为。分支自定义名称与独立会话标记以原子写入方式保存在 `<DSH_HOME>/storages/dsh-conversation-tree/metadata.json`。

## 要求

- DeepSeek Harness `>=0.2.2-rc.1 <0.3.0-0`（已在 `0.2.2-rc.5` 及 V4 会话格式下完整验证）
- Web 或 Desktop profile（下文以 `web` 为例）

## 安装

```sh
dsh plugin --profile web add github:Unintendedz/dsh-conversation-tree#v1.1.1
```

安装后重启正在运行的 DSH Web 服务（或重新加载桌面端应用）。

## 更新

安装新版本标签后重启服务：

```sh
dsh plugin --profile web add github:Unintendedz/dsh-conversation-tree#v1.1.1
```

## 卸载

```sh
dsh plugin --profile web remove dsh-conversation-tree
```

## 开发

```sh
npm install
npm run build
npm test
```

将 `DSH_NATIVE_ROOT` 指向包含 `node_modules` 的已安装 DSH 包根目录，可一并运行原生 V4 Session、zstd JSONL 持久化、Session Controller 模型隔离与 Cordis 集成测试。所有运行期与浏览器测试均应使用全新的临时 `DSH_HOME` 与合成会话数据，切勿连接或读写现有用户 profile。

宿主端模块位于 `lib/index.js`、`lib/branch-core.js`、`lib/navigation.js`、`lib/metadata-store.js` 与 `lib/session-model-selection.js`；浏览器端源码位于 `src/client.jsx`、`src/canvas.jsx` 与 `src/tree.js`，由锁定版本的 `esbuild` 构建生成 `lib/client.js`。
