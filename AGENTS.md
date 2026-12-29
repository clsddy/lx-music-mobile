# AGENTS.md

## 项目定位

- 本仓库是 `lyswhut/lx-music-mobile` 的独立下游发行 fork，由 `clsddy` 维护。
- 上游只读参考：不向上游 push、不创建 PR，也不要把上游 tag 直接抓到本仓库 `refs/tags/*`。
- 当前唯一发布平台是 **iOS（无签名 IPA 侧载）**。Android 代码只随上游与共享基线保留，本 fork 不发布 Android APK；macOS 尚未实现，先完成 `docs/macos-spike.md` 的验证。
- 保留 `LICENSE`、第三方许可证、既有署名和仓库历史。README 中的项目补充协议不能擅自删除。

## 分支与工作区

- `main`：上游同步与共享代码基线，包含上游稳定版和已审核的通用改动；**不是发布分支**。
- `ios`：唯一集成分支与发布线。共享逻辑改动先进入 `main`，再合入 `ios`；版本准备和发布 tag 都放在 `ios`。
- macOS 尚未实现。先完成 `docs/macos-spike.md`，当前不创建 `macos` 分支，也不建立 `macos-v*` 发布线。
- 本地 `master` 是旧 Q-1515 快照，`origin/master` 是刚 fork 的上游 v1.9.4；两者都不是开发或发布入口。
- `xiaomi` 以及版本化旧分支只作历史归档。`q1515` 远端只读保留，用于旧安装包的更新与回滚，不在新仓库重建同名兼容分支。
- 日常开发只使用正式稳定 clone；不要在交接资料目录执行 Git、安装或构建命令。

## 发布约束

- 当前只使用 `ios-vX.Y.Z` tag，且必须指向 `ios` 分支上已验证的提交；不推送 `v*`、`v*-xiaomi-*` 或 `macos-v*` tag。
- 不自动 push 分支，不自动创建或覆盖 tag。验证通过后由维护者手动推送 `ios` 和 `ios-vX.Y.Z`。
- 唯一保留的活跃发布工作流是 `.github/workflows/ios-ipa.yml`；Android、Xiaomi 等旧发布工作流已移除，不要为新需求随意恢复多平台发布配置。
- 正式分发方式为无签名侧载：Release 只发布 `lx-music-mobile-vX.Y.Z-ios-unsigned.ipa`，不执行 Apple 签名，也不需要 Apple 签名 Secrets；统一使用 bundle ID `cn.toside.music.mobile`。
- 新版本号必须单调递增，禁止复用已有 tag，也不要覆盖已发布的 Release 资产。
- 新构建的更新检查读取 `ios` 分支的 `publish/version.json`（`release-channels.json` 的 `standard.updateBranch=ios`）。先让 tag 和 Release 成功，再把 feed 更新到该版本，禁止把 feed 指向不存在的 Release。
- 普通 CI 默认只读；只有发布 job 按需获得 `contents: write`，第三方 Actions 固定完整提交 SHA。

## 验证

```bash
npm ci
npm run verify
npm run verify:ios
```

- `npm run verify`：ESLint、`tsc --noEmit` 和全部 `node:test`；每次提交前运行。
- `npm run verify:ios`：发布门槛；先跑快速验证，再执行 `pod install` 和 Xcode 无签名 Release clean build，需要 macOS、Xcode 和 CocoaPods。
- `npm run verify:android`：只作为共享逻辑或 Android 原生改动的可选诊断，不是本 fork 的发布门槛；日常 iOS 开发不要求 Android SDK。
- `postinstall` 会运行 `dependencies-patch.js` 并改写 `node_modules`，因此不能在陈旧依赖上把结果当成干净安装结论。
- 生成物（`node_modules`、`Pods`、`build`、DerivedData、APK、IPA、bundle）不提交。

## 代码边界

- 共享业务和播放器逻辑优先放跨平台模块；`.ios.ts` / `.macos.ts` 只保留薄适配，不要复制整套业务逻辑。
- Apple 原生代码按模块拆分为 SoundEffect、StreamingFlac、NowPlaying、UserApi、Utils 等边界；纯 C++/DSP 才跨 Apple 平台复用，不要把 UIKit 和 AVAudioSession 混进共享层。
- `dependencies-patch.js` 修改固定 commit 的依赖源码。上游依赖升级后必须让补丁失败可见，并运行对应原生测试，不能默默跳过。
- 修改设置项时同步更新类型、默认值、设置 UI 和三种语言；存储只能走 `src/plugins/storage.ts`。
- `src/theme/themes/themes.ts` 由 `npm run build:theme` 生成，不手改。

## 代理协作

- 主代理独占 `git add/commit/merge/tag`、共享文件和最终集成。
- 子代理只做明确范围的任务；写入型子代理使用独立 worktree，且每个 worktree 同时只有一个写入者。
- 审核代理只读，并限定本次 diff 和高风险调用链；汇报必须包含文件、问题级别和验证证据。
