# Upstream Sync

## Remotes

目标远端布局：

- `origin`：`clsddy/lx-music-mobile`，唯一可写远端。
- `upstream`：`lyswhut/lx-music-mobile`，只读；本地设置 `pushurl=no_push` 和 `tagOpt=--no-tags`。
- `pride-lee`：可选，只读参考；仅在需要重新评估增强改动时 fetch。
- `q1515`：迁移期归档远端，不用于新发布。

`pushurl=no_push` 只是本地防误操作，不能替代 GitHub 权限隔离。

## Fetch stable tags

只同步上游正式发布 tag，不合并浮动 `upstream/master` 或 beta/dev。

```bash
git fetch upstream
git fetch upstream '+refs/tags/*:refs/upstream-tags/*'
```

`refs/upstream-tags/*` 与发布使用的 `refs/tags/v*` 隔离。annotated tag 要解引用到提交后再合并。

## Integration

1. 冻结当前状态，确认工作区干净并记录 `main`、`ios` 的当前提交。
2. 从 `main` 创建临时分支，例如 `sync/vX.Y.Z-main`。
3. 在该分支合并 `upstream-tags/vX.Y.Z^{}`，解决发布元数据和自有功能冲突。
4. 运行 `npm ci && npm run verify`；涉及原生依赖或播放器时运行平台验证。
5. 验证通过后把临时分支快进到 `main`，不要在未验证分支上继续叠加工作。
6. 从 `main` 合并到 `ios`（未来可为 Apple 集成线），解决平台冲突并运行 `verify:ios`。
7. 所有构建和真机检查通过后，先由维护者手动推送分支，再推送平台标签。

紧急上游修复可使用 `git cherry-pick -x <sha>`，保留来源提交号；不要直接把 `upstream/dev` 整体合入。

## Version and tag rules

- 上游版本记录在提交说明和同步记录中，不把上游 tag 复制到 `refs/tags/v*`。
- 本 fork 的发布版本必须单调递增；已经发布过的 tag 不得复用或改写。
- Android 发布 tag 为 `vX.Y.Z`，iOS 为 `ios-vX.Y.Z`，未来 macOS 为 `macos-vX.Y.Z`。
- 生成 tag 前必须确认 `package.json`、更新清单和 platform Release 名称一致。
- 发布期间不要自动创建 tag。CI 只消费人工推送的 tag。

## Compatibility bridge

旧安装包中的更新地址不会自动跟随新分支名：

- Android standard 旧版本仍可能读取 `master/publish/version.json`。
- `luna`、`kuwo` 旧版本仍可能读取 `xiaomi`。
- iOS 旧版本可能读取共享 feed，再跳转到 `ios-v*` Release。

在新客户端覆盖旧安装包之前，必须保留这些兼容 feed，并保证其版本信息不会把旧客户端指向不存在的 Release。退役兼容分支前要确认更新路径已经完成。
