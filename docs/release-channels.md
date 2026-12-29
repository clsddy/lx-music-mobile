# Release Channels

## Existing channels

| Channel | Package ID | New update branch | Release tag | Compatibility note |
| --- | --- | --- | --- | --- |
| `standard` | `cn.toside.music.mobile` | `main` | `v*` on Android, `ios-v*` on iOS | 旧 Android 安装包仍可能读取 `master` |
| `luna` | `com.luna.music` | `xiaomi` | `v*-xiaomi-luna` | 现有小米后屏通道，未完成迁移前保留 |
| `kuwo` | `cn.kuwo.player` | `xiaomi` | `v*-xiaomi-kuwo` | 现有小米后屏通道，未完成迁移前保留 |

`src/utils/version.js` 按实际包名查找渠道。修改仓库、包名或分支前，必须先确认真实安装包会请求哪个 URL。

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
3. 在正式仓库提供兼容 feed，再让新构建切换到新分支名和平台清单。
4. 保留旧远端为只读归档；确认旧客户端有升级路径后再退役兼容 ref。

## iOS distribution gate

仓库目前能产出无签名 IPA；签名 IPA 只作为 Actions artifact。发布前还需明确选择：

- 无签名 IPA / 用户自行签名侧载
- ad-hoc 签名（设备 UDID 受控）
- App Store / TestFlight

无论选择哪一种，bundle ID 都必须在仓库配置中固定。不能让签名构建和未签名构建使用不同 bundle ID，否则更新渠道匹配和安装覆盖行为会不一致。

macOS 同样需要在工程落地前决定 Developer ID 签名、公证和分发方式。

## Release checklist

- [ ] 目标分支通过 `npm run verify`
- [ ] 对应平台构建通过
- [ ] `package.json` 版本、更新清单和变更日志一致
- [ ] 目标 tag 在远端尚不存在
- [ ] 平台 Release 资产已全部上传并通过校验
- [ ] 兼容 feed 不会指向不存在或不完整的 Release
- [ ] 维护者手动 push 分支和 tag
