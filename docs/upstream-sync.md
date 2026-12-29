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

旧安装包的更新地址把仓库所有者和分支写死在二进制里，改本地 remote 或 `release-channels.json` 不会迁移已安装的客户端：

- Q-1515 / Pride-lee 时期构建的 Android standard 客户端仍向原 fork 的 `master/publish/version.json` 检查更新，`luna`、`kuwo` 仍向原 fork 的 `xiaomi` 检查。
- 新仓库构建的客户端以 `clsddy/lx-music-mobile` 为准：standard 读取 `main/publish/version.json`，`luna`、`kuwo` 读取 `xiaomi`。
- 迁移期必须保留旧远端、旧分支和旧 Release，`q1515` 只作只读归档与回滚，直到通过旧渠道发布桥接版本或用户手动升级到新构建。
- 首次分发新仓库构建前，必须先把含对应 `publish/version.json` 的 `main` 推到 `clsddy/lx-music-mobile`。目前该远端只有从上游 fork 来的 `master`（v1.9.4），它既不是新客户端的 feed，也不能代表本 fork 的发布。
- 新仓库的 `xiaomi` 兼容分支尚未迁移。在 `clsddy/lx-music-mobile` 提供 `xiaomi` 分支和 feed 之前，不要分发基于新仓库构建的 `luna`、`kuwo` 包；继续由旧渠道提供更新。
- iOS 旧版本可能读取共享 feed，再跳转到 `ios-v*` Release。共享 `publish/version.json` 不能提前宣告尚未发布的平台版本。

退役任何兼容分支或旧远端前，必须先确认旧安装包仍有可用、可验证的升级或手动迁移路径。
