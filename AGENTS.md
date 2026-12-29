# AGENTS.md

## 项目定位

- 本仓库是 `lyswhut/lx-music-mobile` 的独立下游发行 fork，由 `clsddy` 维护。
- 上游只读参考：不向上游 push、不创建 PR，也不要把上游 tag 直接抓到本仓库 `refs/tags/v*`。
- 重点维护 Android、iOS 和未来 macOS；发布节奏由本 fork 自行决定。
- 保留 `LICENSE`、第三方许可证、既有署名和仓库历史。README 中的项目补充协议不能擅自删除。

## 分支与工作区

- `main`：通用基线，包含上游稳定版和已审核的通用改动。
- `ios`：当前 Apple 平台集成线；修改共享逻辑时先落到 `main`，再合入平台线。
- macOS 尚未实现。先完成 `docs/macos-spike.md` 的验证，再决定进入 `apple` 单线还是建立独立 `macos` 线。
- 本地 `master` 是旧 Q-1515 快照，`origin/master` 是刚 fork 的上游 v1.9.4；两者都不是开发入口。
- `xiaomi` 以及版本化旧分支只作兼容或历史用途。`q1515` 远端只读保留，用于旧安装包的更新与回滚，不在新仓库重建同名兼容分支。
- 日常开发使用稳定 clone；不要在交接资料目录执行 Git、安装或构建命令。

## 发布约束

- 不自动 push 分支，不自动创建或覆盖 tag。验证通过后由维护者手动推送。
- 平台标签隔离：Android 为 `v*`，iOS 为 `ios-v*`，未来 macOS 为 `macos-v*`。
- iOS 当前正式分发方式为无签名侧载：Release 只发布 `ios-vX.Y.Z` 下的 `lx-music-mobile-vX.Y.Z-ios-unsigned.ipa`，由用户自行签名安装；签名构建仅作可选内部产物，不进入正式 Release。签名与无签名构建统一使用 bundle ID `cn.toside.music.mobile`。
- 新版本号必须单调递增，禁止复用已有 tag，也不要覆盖已发布的 Release 资产。
- 发布前必须确认对应平台的 Release 和更新清单都已就绪。旧安装包仍会读取兼容期 feed，退役前必须保留可升级路径。
- 普通 CI 默认只读；只有发布任务可按需获得 `contents: write`。

## 验证

```bash
npm ci
npm run verify
npm run verify:android
npm run verify:ios
```

- `npm run verify`：lint、TypeScript 和全部 `node:test`。
- `verify:android`：先跑快速验证，再执行 `android/gradlew assembleDebug`。
- `verify:ios`：先跑快速验证，再执行 CocoaPods 安装和无签名 Release 构建。
- `postinstall` 会运行 `dependencies-patch.js` 并改写 `node_modules`，因此不能在陈旧依赖上把结果当成干净安装结论。
- 生成物（`node_modules`、`Pods`、`build`、DerivedData、APK、IPA、bundle）不提交。

## 代码边界

- 共享业务和播放器逻辑优先放跨平台模块；`.ios.ts` / `.macos.ts` 只保留薄适配。
- Apple 原生代码按模块拆分为 SoundEffect、StreamingFlac、NowPlaying、UserApi、Utils 等边界；纯 C++/DSP 才跨 Apple 平台复用，不要把 UIKit 和 AVAudioSession 混进共享层。
- `dependencies-patch.js` 修改固定 commit 的依赖源码。上游依赖升级后必须让补丁失败可见，并运行对应原生测试，不能默默跳过。
- 修改设置项时同步更新类型、默认值、设置 UI 和三种语言；存储只能走 `src/plugins/storage.ts`。
- `src/theme/themes/themes.ts` 由 `npm run build:theme` 生成，不手改。

## 代理协作

- 主代理独占 `git add/commit/merge/tag`、共享文件和最终集成。
- 子代理只做明确范围的任务；写入型子代理使用独立 worktree，且每个 worktree 同时只有一个写入者。
- 审核代理只读，并限定本次 diff 和高风险调用链；汇报必须包含文件、问题级别和验证证据。
