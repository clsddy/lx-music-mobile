# Development

## Workspace

日常开发只使用正式仓库根目录。交接资料、旧 fork 副本和构建日志不是开发工作区。

```bash
npm ci
npm run verify
```

`npm ci` 会触发 `postinstall`，执行 `dependencies-patch.js`。依赖补丁依赖当前 pin 的源码文本；上游升级导致锚点失配时必须停止并修正补丁。

## Verification

| 命令 | 内容 | 使用时机 |
| --- | --- | --- |
| `npm run verify` | ESLint、`tsc --noEmit`、全部 `node:test` | 每次提交前 |
| `npm run verify:android` | 快速验证 + Android debug 构建 | 修改 Android 或共享逻辑后 |
| `npm run verify:ios` | 快速验证 + `pod install` + Xcode Release 无签名构建 | 修改 iOS、补丁链或共享播放器后 |

`verify:ios` 需要 macOS、Xcode 和 CocoaPods。当前没有 macOS 工程，因此不提供会假装成功的 `verify:macos` 占位脚本。

## Generated files

不要提交以下内容：

- `node_modules/`
- `ios/Pods/`、`ios/build/`、`build/`
- DerivedData、xcarchive、IPA、APK、JS bundle
- `ios/.xcode.env.local`、本机 Gradle 缓存和 `local.properties`

`ios` 分支上的 `ios/Podfile.lock`、`ios/LxMusicMobile.xcworkspace/contents.xcworkspacedata`、`ios/LxMusicMobile/PrivacyInfo.xcprivacy` 以及 `project.pbxproj` 的 CocoaPods 集成改动受版本控制。它们由 `pod install` 首次生成或更新后应当保持提交状态，不要清理或忽略，否则每次 `verify:ios` 都会弄脏工作区。

`dependencies-patch.js` 对 `node_modules` 的修改属于安装步骤，不是 Git 改动。`src/theme/themes/themes.ts` 是例外：它由 `npm run build:theme` 生成但受版本控制，不手改。

## Change boundaries

- 共享逻辑改动先进入 `main`，再由 `main` 合入 `ios` 或未来的 Apple 集成线。
- iOS/Android 平台适配不复制整套业务逻辑；先找跨平台接口，再补平台文件。
- 主代理负责所有 Git 写操作和最终验证。审核代理只读并绑定本次 diff。
- 写入型子代理必须在独立 worktree 内工作，且不得执行 `git add/commit/merge/push/tag`。

## Release inputs

发布前必须保证以下信息一致：

- `package.json` 的 `version`、`versionCode`
- `publish/version.json` 和 `publish/changeLog.md`
- 平台 tag（`v*`、`ios-v*`、未来 `macos-v*`）
- `release-channels.json` 中的包名、更新分支和资源后缀
- Android keystore；iOS 统一使用 bundle ID `cn.toside.music.mobile`，当前正式分发方式为无签名侧载（见 `docs/release-channels.md`）

现有 Android/iOS 包身份被已安装客户端和签名链依赖，不能在仓库迁移时顺手更改。迁移规则见 `docs/release-channels.md`。
