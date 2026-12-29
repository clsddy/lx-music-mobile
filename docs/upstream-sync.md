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

`refs/upstream-tags/*` 与本 fork 发布使用的 `refs/tags/ios-v*` 隔离。annotated tag 要解引用到提交后再合并。

## Integration

1. 冻结当前状态，确认工作区干净并记录 `main`、`ios` 的当前提交。
2. 从 `main` 创建临时分支，例如 `sync/vX.Y.Z-main`。
3. 在该分支合并 `upstream-tags/vX.Y.Z^{}`，解决发布元数据和自有功能冲突。
4. 运行 `npm ci && npm run verify`；需要桌面构建时可在 `ios` 上运行 `npm run verify:ios`。上游 Android 专用改动不需要触发本 fork 的 Android 发布。
5. 验证通过后把临时分支快进到 `main`，不要在未验证分支上继续叠加工作。
6. 从 `main` 合并到 `ios`（当前唯一集成与发布线），解决 iOS 平台冲突并运行 `npm run verify:ios`。
7. 所有检查通过后，由维护者手动推送 `main`（基线备份）与 `ios`；只有准备发布时才在 `ios` 上推送 `ios-vX.Y.Z` tag。

紧急上游修复可使用 `git cherry-pick -x <sha>`，保留来源提交号；不要直接把 `upstream/dev` 整体合入。

## Version and tag rules

- 上游版本记录在提交说明和同步记录中，不把上游 tag 复制到本 fork 的发布 tag。
- 当前唯一发布 tag 是 `ios-vX.Y.Z`，必须指向 `ios` 分支。不要推送 `v*`、`v*-xiaomi-*` 或 `macos-v*`。
- 本 fork 的发布版本必须单调递增；已经发布过的 tag 不得复用或改写。
- 生成 tag 前必须确认 `package.json`、`publish/version.json`、`publish/changeLog.md` 和 Release 资产名一致。
- 发布期间不要自动创建 tag。CI 只消费人工推送的 `ios-v*` tag。

## Update feed and compatibility

旧安装包的更新地址把仓库所有者和分支写死在二进制里，改本地 remote 或 `release-channels.json` 不会迁移已安装的客户端：

- 新仓库构建的 iOS 客户端以 `clsddy/lx-music-mobile` 为准，读取 `ios` 分支的 `publish/version.json`，并跳转到 `ios-v*` Release。
- Q-1515 / Pride-lee 时期的旧安装包仍读取各自旧 fork 的 `master` / `xiaomi` feed；`q1515` 只作只读归档和回滚，不删除旧远端或旧 Release。
- 当前新仓库不发布 Android 或 Xiaomi 包，也不维护 `xiaomi` 兼容分支；旧小米通道继续由旧渠道自行维护，直到确定桥接或退役方案。
- 首次分发新仓库构建前，必须先把含正确 `publish/version.json` 的 `ios` 推送到 `clsddy/lx-music-mobile`。目前该远端只有从上游 fork 来的 `master`（v1.9.4），它既不是新客户端的 feed，也不能代表本 fork 的发布。
- 发布顺序：先在 `ios` 提交版本号和变更日志并推送 `ios-vX.Y.Z` tag，等 `ios-ipa.yml` 产出并验证 Release 后，再把 `publish/version.json` 更新到该版本并推送 `ios`；不能让 feed 指向不存在的 Release。

退役旧远端或兼容分支前，必须先确认旧安装包仍有可用、可验证的升级或手动迁移路径。
