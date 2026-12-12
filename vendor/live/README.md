# 同步 Mermaid Live Editor

[官方项目](https://github.com/mermaid-js/mermaid-live-editor) 的 `develop` 分支由 [Git 子模块](../../.gitmodules) 跟踪。主仓库的 Git 记录锁定具体提交，[upstream.json](upstream.json) 记录对应的版本、提交和相关 npm 依赖范围。运行时和日常构建只读取本目录内的快照。

## 在 GitHub 更新

在主仓库的 **Actions → Sync Mermaid Live Editor → Run workflow** 选择 `main`。有更新时，任务会新建 `sync/mermaid-live-…` 分支，并在运行摘要中提供比较链接。没有更新时不创建分支。任务不会自动合并、发布或定期运行。

在比较页面检查依赖变化及代码差异，确认后可以从候选分支发起 PR。在 **Desktop offline checks** 里选择对应分支可运行客户端测试。若要包括更多上游功能，例如 Svelte 页面、服务器或第三方在线服务，需另行评估和移植。

## 在本地更新

已有 Node 24 或更高版本和 Git 即可同步。先在主仓库运行以下命令。第一次执行会自动初始化子模块，访问官方 GitHub 仓库。

```sh
npm run upstream:sync
git diff --submodule=short -- upstream/mermaid-live-editor vendor/live
npm run upstream:check
```

也可以用 `npm run upstream:sync -- <40位提交SHA>` 指定版本。脚本只改工作区。审核后安装依赖并运行 `npm run check`、`npm test` 和 `npm run test:ui`。修改渲染逻辑时还应在 Mac 运行 `npm run test:stability`。通过后把指针和快照一起提交。

```sh
git add upstream/mermaid-live-editor vendor/live
git commit -m "Sync Mermaid Live Editor"
```

拉取别人已提交的更新后，如需核对上游原文，执行 `git submodule update --init --checkout -- upstream/mermaid-live-editor` 和 `npm run upstream:check`。只想使用或编译客户端时可跳过这一步。

## 同步范围和冲突处理

- 执行脚本时，先从指定提交读取 `src/lib/util/` 下的 `mermaid.ts`、`diagramTypes.ts`、`monacoExtra.ts` 及根目录的 [MIT 许可](LICENSE)。脚本在临时目录应用 [补丁](../patches)，生成成功后才更新指针和文件。
- `mermaid.ts.patch` 让临时图表使用独立容器，防止 Mac 编辑时左右面板跳动。`monacoExtra.ts.patch` 导出两种编辑器共用的词表，保留分词和中文词边界修复。客户端补全逻辑在 [web/editor-language.ts](../../web/editor-language.ts)。
- 子模块或生成文件有未提交改动时，先保留并处理这些改动。若补丁不再适用，比较候选提交和当前版本的相关文件，调整 `vendor/patches/` 后再同步。避免直接修改生成文件，否则后续同步会丢失修复。
- Mermaid.js 渲染引擎、示例和 Monaco 等 npm 包另由根目录 `package.json` 和 `package-lock.json` 固定。同步不会静默升级这些依赖。检查 `upstream.json` 的版本变化，必要时单独升级并测试。
- 若候选版本已写入工作区但还没有提交，想回退时，只在确认没有其他未保留的改动后恢复 `vendor/live`，再用 `git submodule update --checkout -- upstream/mermaid-live-editor` 恢复指针。
