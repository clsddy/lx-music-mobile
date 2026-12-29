# Release Channels

## Existing channels

| Channel | Package ID | New update branch | Release tag | Compatibility note |
| --- | --- | --- | --- | --- |
| `standard` | `cn.toside.music.mobile` | `main` | `v*` on Android, `ios-v*` on iOS | 旧 Q-1515 / Pride-lee 安装包仍读取各自 fork 的 `master` |
| `luna` | `com.luna.music` | `xiaomi` | `v*-xiaomi-luna` | 旧安装包读取旧 fork 的 `xiaomi`；新仓库尚未迁移该分支 |
| `kuwo` | `cn.kuwo.player` | `xiaomi` | `v*-xiaomi-kuwo` | 同上，新仓库准备好 `xiaomi` feed 前不要分发新构建 |

`src/utils/version.js` 按实际包名查找渠道。修改仓库、包名或分支前，必须先确认真实安装包会请求哪个 URL。

本地 `master` 是旧 Q-1515 快照，`origin/master` 是上游 v1.9.4 的起点，都不是 `clsddy/lx-music-mobile` 的发布 feed。新构建只读取上表中的新分支。

## Update feed risks

当前 `publish/version.json` 是分支级共享文件，而 Android、iOS 和未来 macOS 的发布节奏可能不同。若共享 feed 先宣告一个版本，但某个平台 tag 尚未上传，客户端可能跳到不存在的 Release。

在新增 macOS 发布或拆分独立更新清单之前：

- 不提前修改共享 feed 宣告尚未完成所有目标平台发布的版本。
- iOS/macOS 的平台 tag 必须在宣告版本前创建并验证资产。
- 平台发布清单必须显式记录 `platform`、`tag`、版本、资产名和校验值。
- 新客户端应读取平台清单；旧客户端通过兼容 feed 平滑升级。

## Repository migration

`clsddy/lx-music-mobile` 是正式发行仓库。迁移不是只改 `git remote`：

1. 核对所有现有包名、bundle ID、签名身份、更新分支、tag 和 Release 资产。
2. 把仓库历史、本地分支、平台 tag、Release 资产说明和 Actions secrets 迁移到正式仓库。
3. 先推送带正确 `publish/version.json` 的 `main` 和 `ios`；`luna`、`kuwo` 继续由旧渠道维护，直到新仓库建立 `xiaomi` 兼容分支和 feed。
4. 旧安装包不会因正式仓库改名而自动切换更新地址；如需自动迁移，必须在旧渠道发布桥接版本，否则保留手动升级路径。
5. 保留旧远端为只读归档；确认旧客户端有升级路径后再退役兼容 ref。

## iOS distribution (decided)

当前正式分发方式：**无签名侧载**。

- `ios-vX.Y.Z` 的 GitHub Release 只发布无签名 IPA：`lx-music-mobile-vX.Y.Z-ios-unsigned.ipa`，由用户自行签名并安装；当前不把 App Store、TestFlight 或 ad-hoc 作为官方分发渠道。
- 无签名构建与可选签名构建统一使用 `PRODUCT_BUNDLE_IDENTIFIER=cn.toside.music.mobile`。不能让两种构建使用不同 bundle ID，否则更新检查、发布页匹配和覆盖安装行为会不一致。
- `ios-ipa.yml` 中带 Secrets 的签名构建只作为可选 Actions artifact，不进入正式 Release；`publish-ios-ipa` 只上传无签名 IPA。
- 若未来改为 ad-hoc、TestFlight 或 App Store，先更新本节、`AGENTS.md` 与工作流的签名、权限和发布配置，再启用对应路径。

macOS 仍需在工程落地前决定 Developer ID 签名、公证和分发方式。

## Release checklist

- [ ] 目标分支通过 `npm run verify`
- [ ] 对应平台构建通过
- [ ] `package.json` 版本、更新清单和变更日志一致
- [ ] 目标 tag 在远端尚不存在
- [ ] 平台 Release 资产已全部上传并通过校验
- [ ] iOS 正式 Release 只包含无签名 IPA（当前无签名侧载策略）
- [ ] 兼容 feed 不会指向不存在或不完整的 Release
- [ ] 维护者手动 push 分支和 tag
