# Development

## Workspace

日常开发只使用正式仓库 `/Users/clsddy/repo/lx-music-mobile`。交接资料、旧 fork 副本和构建日志不是开发工作区。

```bash
npm ci
npm run verify
```

`npm ci` 会触发 `postinstall`，执行 `dependencies-patch.js`。依赖补丁依赖当前 pin 的源码文本；上游升级导致锚点失配时必须停止并修正补丁。

## Verification

| 命令 | 内容 | 使用时机 |
| --- | --- | --- |
| `npm run verify` | ESLint、`tsc --noEmit`、全部 `node:test` | 每次提交前 |
| `npm run verify:ios` | 快速验证 + `pod install` + Xcode Release 无签名 clean build | **发布门槛**；修改 iOS、补丁链或共享播放器后 |
| `npm run verify:android` | 快速验证 + Android debug 构建 | 仅修改共享逻辑或 Android 原生时的可选诊断，不是发布门槛 |

当前只发布 iOS，日常开发和发布只需要 macOS、Xcode 和 CocoaPods。`verify:android` 不需要也不会阻塞 iOS 发版；当前没有 macOS 工程，因此不提供会假装成功的 `verify:macos` 占位脚本。

## Generated files

不要提交以下内容：

- `node_modules/`
- `ios/Pods/`、`ios/build/`、`build/`
- DerivedData、xcarchive、IPA、APK、JS bundle
- `ios/.xcode.env.local`、本机 Gradle 缓存和 `local.properties`

`ios` 分支上的 `ios/Podfile.lock`、`ios/LxMusicMobile.xcworkspace/contents.xcworkspacedata`、`ios/LxMusicMobile/PrivacyInfo.xcprivacy` 以及 `project.pbxproj` 的 CocoaPods 集成改动受版本控制。它们由 `pod install` 首次生成或更新后应当保持提交状态，不要清理或忽略，否则每次 `verify:ios` 都会弄脏工作区。

`dependencies-patch.js` 对 `node_modules` 的修改属于安装步骤，不是 Git 改动。`src/theme/themes/themes.ts` 是例外：它由 `npm run build:theme` 生成但受版本控制，不手改。

## Change boundaries

- 共享逻辑改动先进入 `main`，再由 `main` 合入 `ios`；只有 `ios` 是发布线。
- 当前只维护 `.github/workflows/ios-ipa.yml` 一个发布工作流；Android、Xiaomi 和其他平台的发布配置已移除，不为 `main` 上的上游代码重新启用。
- 平台适配不复制整套业务逻辑；先找跨平台接口，再补平台文件。日常修改以 iOS 验证为准。
- 主代理负责所有 Git 写操作和最终验证。审核代理只读并绑定本次 diff。
- 写入型子代理必须在独立 worktree 内工作，且不得执行 `git add/commit/merge/push/tag`。

## Release inputs

发布前必须保证以下信息一致：

- `package.json` 的 `version`、`versionCode`
- `publish/changeLog.md` 的对应版本说明
- 唯一发布 tag：`ios-vX.Y.Z`，且必须打在 `ios` 分支上
- `release-channels.json` 的 standard 渠道：`applicationId=cn.toside.music.mobile`、`updateBranch=ios`、`releaseSuffix` 为空
- iOS 统一使用 bundle ID `cn.toside.music.mobile`，当前正式分发方式为无签名侧载（见 `docs/release-channels.md`）
- `publish/version.json`：在该版本的 tag 与 Release 成功后再推进 feed，不能提前指向不存在的 Release

当前发布不需要 Android keystore，也不需要 Apple 签名 Secrets。发布步骤与兼容说明见 `docs/release-channels.md`。
