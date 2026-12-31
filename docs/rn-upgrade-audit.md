# React Native 升级可行性审计（0.73 → 新架构路线）

> 状态：待执行。本文是 React Native 大版本升级的可行性审计清单与试升级方案，不是已完成的升级结论。
> 原审计代码基线：2026-12-31，`main = 0f3cd622`，`ios = 802e3565`（原始审计编写时提交）；追加路线说明时 HEAD：`main = 1f2de8b9`，`ios = 20e14f6d`。
> 本文已经过独立只读评审修订（OpenCode 子代理 / Codex / Claude）；目标版本、可行性和实测数据一律以执行后的审计报告为准。

## 适用路线说明（2026-12-31 追加）

- 产品已选择 **UI 2.0 路线优先**：RN 升级、移除 RNN、React Navigation 新外壳与 UI 2.0 作为同一次发布交付；旧外壳继续生产直到切换，详见 [`docs/ui-2.0-plan.md`](ui-2.0-plan.md)。
- 因此 **本文中“保留旧外壳 + 升级 RNN”的 Gate 与阶段只适用于 fallback 路线**，不再是主线的通过条件；主线不执行“先单独发布旧外壳升 RN”。
- 主线采用 `docs/ui-2.0-plan.md` 的 **U0-Core → U0-UI** Gate：
  - U0-Core 验证共同底座（RN/新架构、track-player fork、自研原生模块），失败则降低 RN 目标或 NO-GO，不能靠 RNN 回退解决。
  - U0-UI 验证 React Navigation + HeroUI Native/Uniwind 等 UI 依赖与预览；仅此 Gate 失败才考虑回退旧外壳 + RNN 8 或其他 UI 库。
- 本文的工具链/版本矩阵、Node 要求、`--skip-spm` CocoaPods 路线、`min_ios_version_supported` 实测、证据归档、性能基线和文件拆分原则仍可复用；具体执行以 UI 计划中的 Gate 为准。
- 卸载恢复/完整备份独立为 Track B Lite，先于 UI 2.0 在当前旧外壳发布，详见 [`docs/uninstall-recovery-plan.md`](uninstall-recovery-plan.md)；UI 2.0 必须兼容其 `backup-lite-v1` 备份。

## 1. 目标与非目标

### 目标

- 评估把 React Native 从 **0.73.11** 升级到 **0.82+ 新架构版本**（首选 0.89 线，但不预设兼容）的可行性、工作量与阻塞点。
- 在独立 worktree/分支完成一次**可回退的试升级**，打通干净 `npm ci`、`npm run verify`、`npm run verify:ios`（无签名 Release clean build）与模拟器 Release 主路径。
- 产出带证据的兼容性矩阵、改动清单、失败日志与 GO/NO-GO 建议。

### 非目标

- 不迁移到 Swift/SwiftUI 重写，不引入 Rust。
- 不改业务行为，不破坏媒体仓库/lease、下载删除语义、设置快照事务、源归档协议等既有契约。
- 试升级期间不修改正式 `main`/`ios` 提交；不推送任何分支（除非维护者另行明确授权），不创建 tag/Release，不改发布 feed。
- 不顺手做 P3 Liquid Glass 或新的 UI 需求。

## 2. 当前基线（按分支核对）

> **关键事实**：发布版 iOS 代码几乎全在 `ios` 分支，`main` 只有共享/上游代码。`main` 的 `AppDelegate.mm` 只有 36 行，`ios` 约 5897 行并含全部 10 个自研模块；`main` 的 `dependencies-patch.js` 仅 15 行（Android 补丁），`ios` 约 1200 行并含全部 iOS 补丁与校验；Podfile 的 SwiftAudioEx patch、`LXLibFLAC`、`patches/ios/*`、`config/soundEffectDspProfile.json`、`scripts/check-sound-effect-dsp.js`、`.github/workflows/ios-ipa.yml` 都只在 `ios`。**从 `main` 做起升验证无效。**

| 项 | 当前值（注明分支） |
| --- | --- |
| 提交 | `main 0f3cd622`（共享基线），`ios 802e3565`（包含 main，发布线，含 iOS 原生实现） |
| React Native | `0.73.11` |
| React | `18.2.0`（peer/类型现状：`@types/react ^18.3.31`、`@types/react-native ^0.72.8`） |
| TypeScript | `^5.9.3` |
| RN 构建配套 | `@react-native/babel-preset / metro-config / typescript-config ^0.74.89`；`react-native.config.js` 直接加载 `@react-native-community/cli-platform-ios/android` 与 `@react-native/community-cli-plugin` |
| 新架构状态 | **iOS**：`ios/Podfile` 未显式开启 `RCT_NEW_ARCH_ENABLED`（RN 0.73 默认旧架构；RNN 7.39.2 源码内有 `RCT_NEW_ARCH_ENABLED`/TurboModule/Fabric 条件分支，但不代表兼容 RN 0.82+）。**Android**：`android/gradle.properties` 中 `newArchEnabled=false`（只影响 Android，且不是发布门槛） |
| 导航 | `react-native-navigation 7.39.2`（Pod 内含新架构条件编译；与目标 RN 的兼容性未证实） |
| iOS 工程目标 | `project.pbxproj` 多处 `IPHONEOS_DEPLOYMENT_TARGET = 13.4`；`ios/Vendor/LXLibFLAC/LXLibFLAC.podspec` 为 `s.platform = :ios, '13.4'`；`build_xcframework.sh` 的 `IOS_MIN_VERSION="13.4"`；`Podfile` 的 `min_ios_version_supported` 只覆盖部分构建配置 |
| 原生包管理 | CocoaPods；`Gemfile` 为 `ruby ">= 2.6.10"` + `gem 'cocoapods', '~> 1.12'`，无 `Gemfile.lock`；`ios/Podfile` `post_install` 内含 SwiftAudioEx 源码 patch 与本地 pod |
| CI / 工具链（`ios` 分支） | `.github/workflows/ios-ipa.yml`：`macos-14` + Node `.nvmrc`（`v18`）+ Ruby 3.2 + `bundle exec pod install --repo-update`；本地 `scripts/verify-ios.sh` 用 `find_pod` 查找系统/`~/.gem` 下的 `pod`（非 Bundler），两者入口不一致 |
| 代码规模（JS/TS） | `ios`：683 个 JS/TS 文件、76,268 行；`main`：647 个文件、70,205 行 |
| 测试与基线日志 | 最近验收：main 214 / ios 235 项 `node:test`；`verify:ios` 在 `ios 802e3565` 构建成功（BUILD SUCCEEDED），但日志含 `Skip SwiftAudio seek patch: pattern not found`，**属于带 Skip 的“假绿”**（见 5.4）。日志位于仓库外交接目录 `/Users/clsddy/repo/lx-music-mobile-handover-2026-12-28/work/perf-2026-12-31/`（下文记作 `$HANDOVER/work/perf-2026-12-31/`） |
| 其他 | `AppDelegate.mm` 约 5897 行、约 55 处方法导出宏（`RCT_EXPORT_METHOD` 等）+ 10 个 `RCT_EXPORT_MODULE`；`CryptoModule` 含 4 个 `RCT_EXPORT_BLOCKING_SYNCHRONOUS_METHOD`；`StreamingFlacPlayerModule`/`UserApiModule`/`UtilsModule` 为 `RCTEventEmitter`；`Info.plist` 有 `UIBackgroundModes=audio`、URL scheme `lxmusic`、文档类型，**没有 `UIApplicationSceneManifest`**，无 SceneDelegate 文件 |

### 为什么不能直接改版本号

- React Native **0.82 起只支持新架构**（Fabric + TurboModules + Bridgeless）；0.89 还移除了 `RCTBridge` 初始化器、`sourceURLForBridge:` 等 Legacy API。当前 `AppDelegate.mm` 仍手工创建 `RCTBridge` 并 `bootstrapWithBridge`，必然要改。
- `react-native-navigation 7.39.2` 虽有新架构条件代码，但与 RN 0.82+/0.89 的兼容无官方保证；RNN 8.9.0 发布于 2026-09-14，早于 RN 0.89（2026-12-09），也不能假设 8.9.0 支持 0.89。必须 Gate 0 实测确认。
- iOS 原生层很重：`AppDelegate.mm` 单体集中 10 个旧式模块 + C++ DSP 引擎；`Podfile` 运行期改 Pod 源码；`dependencies-patch.js` 对依赖源码做文本 patch，且现状多处失配会**静默跳过**（见 5.4）。
- 只在 `main` 上试升级会绕开真实 iOS 工程，GO 结论无效。

## 3. 版本决策（不预设结论）

> **仅 fallback 路线**：以下 RNN 8.9 目标、兼容性决策与验证仅适用于“保留旧外壳升级”的回退路线。UI 2.0 主线不预选 RNN，目标栈与 Gate 见 [`docs/ui-2.0-plan.md`](ui-2.0-plan.md)。

- **首选候选（fallback）**：`react-native 0.89.x` + `react-native-navigation 8.9.x` + `react ^19.3.0`（以 0.89.1 为例，`engines.node` 为 `^22.13.0 || ^24.3.0 || >=26.0.0`，peer 要求 `react ^19.3.0`、`@types/react ^19.1.1`）。这是候选，不是已验证事实。
- **必须由 Gate 0 决定**：RNN 8.9.0 实际支持到哪个 RN？RNN 7.39.2 能否配某个 0.82+ RN？`react-native-track-player` fork（2.1.2）在新架构/目标 RN 下能否编译和播放？Gate 0 还要从安装包 `react_native_pods.rb` 读取实际 `min_ios_version_supported` 并记录（0.89 公开资料/实测候选为 15.1，未核实前不当作既定事实）。
- 回退顺序不写死 0.83/0.84：用 `npm view`、官方 Release/安装文档、最小工程实际编译结果确认后锁定精确版本。**如果没有任何可行组合（含替换导航库或维护 RNN fork 的评估），直接 NO-GO，不进入全仓升级。**
- 当前 `Node 18`（`.nvmrc`/`engines`）与 RN 0.89 的 Node 要求不符，必须升级；RN 0.89 的 `min_ios_version_supported` 需从安装包 `react_native_pods.rb` 实测确认（公开候选为 15.1），当前工程/podspec/构建脚本仍 13.4，Gate 0 确认后统一升级。

## 4. 工作区、分支与安全边界

- **试升级 worktree 必须从 `ios` 创建**（`ios` 已包含 `main` 且带着真实 iOS 工程）。建议使用可写的临时目录，避免代理越权写入受限目录：

  ```bash
  HANDOVER=/Users/clsddy/repo/lx-music-mobile-handover-2026-12-28
  SPIKE=/private/tmp/lx-music-mobile-rn-spike
  EVIDENCE=$HANDOVER/work/rn-upgrade-2026-12-31
  mkdir -p "$EVIDENCE"
  git worktree add "$SPIKE" -b spike/rn-upgrade ios
  ```

- 本文档若尚未提交到 `ios`（例如仍在 `main` 工作区），创建工作树后需手动带入并记录 SHA-256，作为 spike 分支首个提交；不要在 worktree 中假设它自动存在。
- **正式 `main`/`ios` 在试升级期间保持基线不动**；不在原仓库改文件。
- **默认不 push 任何分支（包括 `spike/rn-upgrade`）**，不创建 tag/Release，不改 `publish/version.json`。远端备份须维护者明确授权。
- **Git 操作归主代理**：主代理独占 `git add/commit/merge/tag`；写入型子代理不得执行 commit/push/tag；审核子代理只读。试升级分支只允许主代理在阶段边界做本地 checkpoint 提交，不自动合并回 `main`/`ios`。
- **证据持久化**：新证据统一写 `$EVIDENCE=$HANDOVER/work/rn-upgrade-2026-12-31/`（仓库外、可长期保留）。若执行环境只能写 `/private/tmp`，先写临时目录，**P7 结束前必须完整复制/归档到 `$EVIDENCE` 并把压缩包 SHA-256 与文件清单写入报告**。
- **无人值守约定**：执行前主代理确认写权限目录、外部工具（Xcode 模拟器、axe 等）及权限；中途遇到任何不确定/阻塞不等待人工，写明阻塞点和日志，标记 `NO-GO/BLOCKED` 并完成报告后退出。
- 不删除/弱化现有测试；不手改 `src/theme/themes/themes.ts`（生成物只由 `npm run build:theme` 生成）；不提交 `node_modules`/`Pods`/`build` 等生成物；不改发布工作流发布语义（需升级 runner/Xcode 时在报告中给建议 diff，正式修改由维护者审核）。

### 最终落地时的文件级拆分原则（只给建议，不自动合并）

- **先回 `main`**：共享 JS/TS、共享依赖与通用配置（`package.json`/lock 中共享部分、Babel/Metro/TS/CLI 配置）、通用补丁逻辑（`dependencies-patch.js` 通用引擎、`scripts/patch-*.cjs`）、Android Java 补丁、共享测试。
- **留在 `ios`**：`ios/**`（AppDelegate/Swift、Podfile/Podfile.lock、Xcode 工程、`LXLibFLAC`、`patches/ios/*`、iOS 专用资源）、iOS 专用依赖/patch 目标、`.github/workflows/ios-ipa.yml`、iOS 平台测试。
- **混合文件**（`package.json`/lock、`dependencies-patch.js`、`verify-ios.sh` 等）必须在报告中列出逐 hunk 拆分建议，不能直接 cherry-pick 整个 `ios` 版本回 `main`。
- 本轮试升级只交付拆分清单和证据，不自动执行合并回 `main`/`ios`。

## 5. 兼容性审计清单（交付物：`docs/rn-upgrade-audit-report.md`，在 spike 分支）

统一矩阵列：

| 组件 | 当前版本/位置 | 目标版本/方案 | 新架构支持证据 | 风险 | 验证方式 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |

### 5.1 Gate 0：先验证高风险组合（必须在全仓升级前，独立于 spike 工作区）

> **主线适用性提示**：本节验证 RNN 的 Gate 仅用于“保留旧外壳”的 fallback 路线。UI 2.0 主线请按 `docs/ui-2.0-plan.md` 拆分为 U0-Core（RN/新架构/track-player/自研原生模块）与 U0-UI（React Navigation/HeroUI/Uniwind 等）；U0-Core 可复用本节命令与证据规范，但 RNN 8.9 兼容不是 U0-Core 的通过条件。

- [ ] 记录环境到 `$EVIDENCE/preflight.txt`：`node -v`、`npm -v`、`xcodebuild -version`、`swift --version`、`ruby -v`、`pod --version`、`bundle --version`。
- [ ] **先切换 Node**：当前 `.nvmrc=v18` 不满足 RN 0.89，Gate 0 前按目标版本用 nvm/volta 切换到 Node 22/24（记录 `which node && node -v`），避免旧 Node 被误判为版本不兼容。
- [ ] 用 `npm view react-native versions --json`、`npm view react-native-navigation@8 versions peerDependencies --json`、RN/RNN 官方 Release/安装文档，确认候选精确版本与兼容声明；记录页面标题、版本、访问日期、关键摘录。
- [ ] **最小工程 Gate 0**：在独立目录（如 `/private/tmp/rn-gate0-<target>/`，不污染 spike 仓库）用目标精确版本创建最小工程。**RN 0.89 的 CLI 默认 SwiftPM（不走 Podfile/pod install）；本仓库路线是 CocoaPods，验证主路径时必须加 `--skip-spm`**：`npx @react-native-community/cli@latest init Gate0 --version <react-native-exact> --skip-spm`（如另评估 SwiftPM，必须单开第二个最小工程，不能与 CocoaPods/RNN 验证混用）。集成目标 RNN 与 track-player fork（保守起见先验证 raw fork 再验证 patch 后版本）；从生成的 `node_modules/react-native/scripts/react_native_pods.rb` 读取并记录 `min_ios_version_supported`。最小通过标准：`pod install` 成功、Release/模拟器构建成功、启动日志正常、TrackPlayer setup + 播放/暂停事件正常。
- [ ] 若 RNN 7.39.2 可配某个 0.82+ 版本且满足要求，记录证据；若不可行，测试 RNN 8.9.x；若 track-player fork 不可行，记录替换/重 fork 方案与工作量，不能跳过。
- [ ] **时间盒**：Gate 0 ≤90 分钟或 ≤2 次修复循环；无构建/启动/播放证据 → 写 `NO-GO/BLOCKED` 报告并退出，不消耗整夜。
- [ ] Gate 0 结论写入报告并给出候选组合（可多个备选）；**Gate 0 无解不进入 P1。**

### 5.2 框架、构建与工具链

- [ ] `react 18.2.0 → 19.x`：React 19 变化（`defaultProps`、legacy context、字符串 ref、`unstable_batchedUpdates`、`useRef` 必填参数等）在 `src` 的命中清单。
- [ ] `react-native 0.73.11 → 目标版本`：`package.json`、`package-lock.json`、`@react-native/*`、`@types/react`、`@types/react-native`（RN 0.71+ 自带类型，评估移除）；`babel.config.js`、`metro.config.js`、`tsconfig.json`、`app.json`、`index.js`、`react-native.config.js`（当前手动加载 CLI 平台包/`community-cli-plugin`，需按新模板重写）。
- [ ] `.nvmrc`（现 `v18`）、`package.json engines`（现 node >=18）、CI runner/Node/Ruby；`Gemfile`/`Gemfile.lock` 与本地 `scripts/verify-ios.sh` 的 `pod` 入口统一；锁定可复现的 CocoaPods/Ruby/Bundler 版本。
- [ ] iOS 新架构开关：明确 `RCT_NEW_ARCH_ENABLED`/Podfile 配置与 `pod install` 后的实际值；不要用 Android `newArchEnabled=false` 代表 iOS 架构。
- [ ] Podfile：`FlipperConfiguration`/`use_react_native!`/`prepare_react_native_project!` 在新版本的变化；0.89 仅新项目默认 SwiftPM，评估老工程继续 CocoaPods 或迁移成本。
- [ ] 最低部署目标：从目标版本安装包 `react_native_pods.rb` 读取实际 `min_ios_version_supported` 并在 Gate 0 报告记录（公开候选 15.1）；当前 `project.pbxproj`、`LXLibFLAC.podspec`、`build_xcframework.sh` 均为 13.4，确认目标后统一升级并验证。
- [ ] UIScene：RN 0.88+ 支持/要求 `UIApplicationSceneManifest`/SceneDelegate；当前 `Info.plist` 无该键，无 SceneDelegate 文件。核对目标 RN 与 RNN 所需最小骨架、窗口所有权，以及打开 URL/文档导入、通知、远程控制/NowPlaying、文件选择器、后台音频恢复和深链的职责归属。
- [ ] Android 只做静态/配置评估并注明未运行：移除或调整 `newArchEnabled=false`、Gradle Plugin/NDK/Kotlin/targetSdk 模板差异；`verify:android` 只列为可选诊断，不阻塞 iOS 升级 GO。
- [ ] **发布工作流**：`ios-ipa.yml` 当前 `macos-14` + Node18 + Ruby3.2 + `bundle exec pod install`；升级后需对应新 runner/Xcode/Node/Ruby。试升级分支不改发布语义，只输出已验证/建议的 workflow diff；**GO 要求该 workflow 差异已验证或明确列为合并/发版前必须应用的阻塞项；workflow 实际跑通前不得打发布 tag。**
- [ ] 检查 RN 新版本 DevTools/Metro/自定义 Jest preset 变化；当前测试是 `node --test test/*.test.cjs`（无 Jest），不要假装需要迁移 Jest。

### 5.3 第三方原生依赖（按锁文件实际解析版本记录）

| 依赖 | 当前声明/锁定（ios 分支 Podfile.lock 为准） | 重点风险 |
| --- | --- | --- |
| `react-native-navigation` | `7.39.2`（Pod 内含新架构条件分支） | 与 RN 0.82+/0.89 兼容无官方保证；Gate 0 验证 7.39.2/升级 8.9.x/替换；`Navigation.events()` API、iOS 26/27、UIScene、overlay |
| `react-native-track-player` | fork `#755501d`（包版本 2.1.2） | **核心音频**；fork 强依赖旧 Swift 文本；新架构/目标 RN 兼容、升级社区版本或重 fork；JS 直接 `NativeModules.TrackPlayerModule`（`src/plugins/player/{seek,trackPlayerCore,utils}.ts`） |
| `react-native-pager-view` | `6.7.1` | 与目标 RN 兼容、Fabric 实现 |
| `@react-native-community/slider` | `^4.5.7`（锁 4.5.7） | 新架构支持 |
| `react-native-vector-icons` | `10.2.0` | 字体链接、新架构、维护状态 |
| `react-native-fs` | `^2.20.0`（锁 2.20.0，Pod `RNFS`） | 维护停滞/替代库；`patch-download-timeouts.cjs` 改其 Android Java |
| `react-native-file-system` | fork `fcb0e6f` | fork 新架构兼容 |
| `react-native-local-media-metadata` | fork `1b5be31` | fork 新架构兼容 |
| `react-native-background-timer` | fork `55ecaa8` | fork 兼容性 |
| `react-native-quick-base64` / `react-native-quick-md5` | `^2.2.2` / `^3.0.9` | JSI/C++；`@craftzdog/react-native-buffer@6.1.2` 依赖 quick-base64 `^3.0.0`，实际嵌套 3.0.1，而根依赖 2.2.2 → 需统一版本/纳入矩阵 |
| `@craftzdog/react-native-buffer` | `^6.1.2` | 并非纯 JS：带嵌套原生 quick-base64 3.0.1，需处理版本并存 |
| `@react-native-async-storage/async-storage` | `~2.1.2`（锁 2.1.2） | 需升到兼容版本 |
| `@react-native-clipboard/clipboard` | `^1.14.3`（锁 **1.16.3**） | 声明与锁定不一致；升到兼容版本 |
| `react-native-exception-handler` | `^2.10.10` | 是否维护/兼容 |
| Pod 直接/传递原生 | `SwiftAudioEx 0.14.7`、`SocketRocket 0.6.1`、`HMSegmentedControl 1.5.6`、`RNTrackPlayer 2.1.2`、`LXLibFLAC` | `Podfile` 直接补丁 SwiftAudioEx；RNN 依赖的 HMSegmentedControl/SocketRocket 随目标版本重新核对；Podfile.lock 受版本控制需同步更新提交 |

补充检查：`react-native.config.js`、`pod install` 输出的 pod 树、autolinking；不要把 `react-native-fast-image`、`react-native-inset-shadow` 当依赖（仅注释/历史引用）。

### 5.4 依赖补丁与脚本锚点（**现状是静默跳过/已有失配，必须加工**）

现状（`ios` 分支，升级前即存在）：
- `ios/Podfile` 的 `lx_patch_swift_audio_seek` 要求 `func seek(to...)` 后紧邻 `func seek(by...)`，但 `SwiftAudioEx 0.14.7` 的实际源码结构不符，当前 `verify-ios-802e3565.log` 已有 `Skip SwiftAudio seek patch: pattern not found`，构建却成功（**假绿**）。`lx_patch_swift_audio_player_access` 找不到文件/模式时也只打印 yellow Skip 并 `return`。
- `dependencies-patch.js` 的 `patchFile()` 在 `from` 锚点未命中时 `continue`，`patchSwiftAudioSeek` 找不到文件也只 print Skip；`validatePatchedDependencies` 只覆盖部分标识，不能保证全部锚点命中。
- `scripts/patch-car-lyrics.cjs`、`patch-media-controls.cjs`、`patch-download-timeouts.cjs` 会改 track-player/RNFS 的 **Android Java** 源码；即使只做 iOS，`npm ci` 的 `postinstall` 也会执行，锚点失配同样必须失败。
- **本地 `ios/Pods` 可能已被历史 `pod install` 改写**（例如 `QueuedAudioPlayer.swift` 曾注入旧代码），`pod install` 不会自动还原 Pod 源码；验证补丁必须基于全新 Pods。

P0/P1 强制改造任务（独立提交，先于全仓升级）：
- [ ] **先修基线 SwiftAudioEx seek patch 失配**：按 `SwiftAudioEx 0.14.7` 实际源码修正/重写 seek 逻辑；若证明上游已等价覆盖，写明依据并记录受控例外（不能静默跳过）。其他 `Skip ... patch` 同样处理。
- [ ] 清理 `ios/Pods`（全新 worktree 或删除后重新 `pod install`）并重新运行 0.73 基线的 `npm run verify:ios`；只有日志无 `Skip .*patch`、补丁确实应用到源码、`BUILD SUCCEEDED` 才能作为加固后的新基线。旧 `verify-ios-802e3565.log` 保留作为问题证据。
- [ ] `Podfile` 两个 patch 找不到文件/未命中模式 → `raise`（非零失败）；已应用判定要明确。
- [ ] `dependencies-patch.js` 的 `patchFile`：仅当文件已包含目标结果时跳过；否则缺 `from` 锚点直接抛错；文件/目录缺失抛错。
- [ ] `validatePatchedDependencies` 覆盖：全部 track-player Swift 补丁、`react-native-track-player.podspec`、Bridging-Header、注入的 `patches/ios/LXEqualizerAudioMix.swift`、`patches/ios/LXSharedIRConvolutionBridge.h/.mm`、`ios/LxMusicMobile/LXSharedIRConvolutionKernel.hpp`、car-lyrics/media-controls/download-timeouts 补丁（含 Android Java 目标）。
- [ ] `scripts/verify-ios.sh` 或新增自检脚本检查日志/输出中无 `Skip .*patch`；`npm run lint:sound-effect-dsp` 检查 `scripts/check-sound-effect-dsp.js` 所依赖的 `ios/LxMusicMobile/AppDelegate.mm`、`patches/ios/LXEqualizerAudioMix.swift`、`config/soundEffectDspProfile.json` 一致性。
- [ ] 增加/保留 patch 失配回归测试（锚点不存在时必抛错），避免未来假绿。

### 5.5 自研 iOS 原生模块（`ios/LxMusicMobile/AppDelegate.mm`）

- [ ] 基线事实：约 5897 行、约 55 处方法导出宏 + 10 个 `RCT_EXPORT_MODULE`；`CryptoModule` 含 4 个 `RCT_EXPORT_BLOCKING_SYNCHRONOUS_METHOD`；`StreamingFlacPlayerModule`/`UserApiModule`/`UtilsModule` 为 `RCTEventEmitter`；`AppDelegate.h` 继承 `RCTAppDelegate`，但 `.mm` 手工创建 `RCTBridge` 并 `[ReactNativeNavigation bootstrapWithBridge:]`；含 Convolution/PhaseVocoder/SpatialPanner C++ DSP 引擎、`MPRemoteCommandCenter`、`AVAudioSession`、通知 observer。
- [ ] 模块矩阵（每项：JS 调用点、导出方法/同步属性、线程要求、事件名、必须验证的运行时路径、结论）：`SoundEffectModule`、`StreamingFlacPlayerModule`、`FilePickerModule`、`UserApiModule`、`DocumentFolderModule`、`LocalMediaMetadata`、`CacheModule`、`NowPlayingModule`、`UtilsModule`、`CryptoModule`、`NativeModules.TrackPlayerModule`。
- [ ] 阻塞同步方法（4 个）与跨线程 `sendEvent`（Bridgeless 下高风险）：逐项给出 TurboModule/JSI 或异步 API 方案及实测证据；不要只写“interop 或 TurboModule”。
- [ ] 查目标 RN 中 legacy module interop 的实际支持范围（`RCTEventEmitter`、`RCT_EXPORT_MODULE`、同步方法、view manager 宏），引用官方文档/实测；若无证据，按更高迁移成本估风险。
- [ ] `AppDelegate`/SceneDelegate/RNN 新架构接入给出目标版本官方样例的最小文件骨架与 `Info.plist` 配置；逐项映射现有 URL scheme `lxmusic`、文档导入、通知、远程控制、文件选择器、后台音频恢复。
- [ ] 评估迁移时按模块拆分 `AppDelegate.mm`（AGENTS 代码边界），并提供最小模拟器 XCTest 或明确 smoke 步骤（启动注册、同步调用、事件发送、文件选择、音频入口）；`ios/LxMusicMobileTests` 当前基本空壳，需要补最小原生契约测试。
- [ ] `ios/Vendor/LXLibFLAC`（`LXLibFLAC.podspec`、`build_xcframework.sh`）与 `patches/ios` 注入文件在目标版本下重建验证。

### 5.6 JS 侧兼容与升级差异

- [ ] 为 0.73 → 目标版本的**每个中间版本**生成 Upgrade Helper diff / Release Notes 迁移表，结合 codemod 形成文件级待办；不要用示例式 grep 代替完整清单。
- [ ] grep `NativeModules.`、`requireNativeComponent(`、`UIManager.`、`findNodeHandle(`、以及目标版本移除/废弃 API/prop（`unstable_batchedUpdates`、`blurOnSubmit`、旧 props 等），每个命中给处理方案。
- [ ] 检查 `src/theme`、`react-native-navigation` 主题、`Navigation.setRoot`、pager/gesture 与 `global.app_event` 相关调用是否受 RNN 8/新架构影响；`themes.ts` 只由 `npm run build:theme` 生成。
- [ ] 检查 `react-native.config.js` 重写与 CLI 依赖直接声明；CLI/community-cli-plugin 与目标模板一致。

### 5.7 验证脚本与原生测试

- [ ] `scripts/verify-ios.sh` 当前行为：检查 `pod`/`xcodebuild`、`pod install`、检查 workspace 存在、`xcodebuild` 无签名 Release clean build；`ios` 分支额外跑 `lint:sound-effect-dsp`；**没有工作区脏检查**。需要新增的补丁/日志检查另列，不要误写为已有。
- [ ] 必跑：`npm run lint:sound-effect-dsp`、`test/car-lyrics.test.cjs`、`test/car-lyrics-patch.test.cjs`、`test/media-controls.test.cjs`、`test/platform-ios.test.cjs`、`test/merge-regressions.test.cjs`、`test/ios-cache-native.test.cjs`；`verify:ios` 日志不得出现 `Skip .*patch`。
- [ ] 现有 main 214 / ios 235 项 `node:test` 全部保留；适配真实 API 变化给依据，不删除/弱化断言。

## 6. 试升级阶段（允许 P2–P4 迭代，最终门禁在 P5/P6）

| 阶段 | 内容 | 退出条件 | 建议时间盒/停止条件 |
| --- | --- | --- | --- |
| P0 只读审计 + Gate 0 | 只读检查、写报告矩阵（spike/evidence）；按 5.1 在独立临时目录做 Gate 0 最小工程验证 | 5.1–5.7 有结论；Gate 0 给出可行目标组合或 NO-GO；此阶段不改全仓业务代码 | 审计 ≤45 分钟；Gate 0 ≤90 分钟；无构建/启动/播放证据 → NO-GO/BLOCKED 退出 |
| P1 补丁加固（先回基线绿） | 按 5.4 修复 SwiftAudioEx seek patch 等现有失配；把静默跳过改硬失败；扩展 validator；干净 Pods 重跑 0.73 基线 verify:ios；提交 checkpoint | 新基线日志无 `Skip .*patch`、补丁实际应用、`verify:ios` BUILD SUCCEEDED；`lint:sound-effect-dsp` 通过；失配测试通过 | 若无法修复现有锚点或补丁语义 → 停 NO-GO/BLOCKED 报告 |
| P2 依赖选型与工程配置 | 升级 RN/React/RNN/第三方依赖与 package/lock、Babel/Metro/TS/CLI 配置；允许先 `npm ci --ignore-scripts` 诊断，退出前必须完整 `npm ci` 通过并修完适配新版本的 patch 锚点；工具链（`.nvmrc`/engines/Gemfile）同步 | 完整 `npm ci`（含 postinstall）通过；JS 侧 `npm run verify` 通过；依赖矩阵每个有结论 | P2 结束不允许 `--ignore-scripts`；无法适配的依赖必须替换或隔离记录 |
| P3 iOS 构建打通 | RNN/RN 启动、AppDelegate/SceneDelegate/UIScene、部署目标 15+、Podfile/autolinking、`LXLibFLAC`、Podfile 两个 patch；按编译错误逐步修 | `pod install` + `xcodebuild` 能编译主壳；遇到原生模块编译错误细分到 P4；此阶段目标是打通工程/导航/基础构建 | 与 P4 迭代；同一阻塞 >2 小时/3 次 → 记录日志并决策降级或 NO-GO |
| P4 原生模块迁移与全量构建 | 按 `NowPlaying → Utils/Crypto/Cache → UserApi → FilePicker/DocumentFolder/LocalMediaMetadata → SoundEffect/StreamingFlac/TrackPlayer` 验证/迁移；同步修所有补丁与依赖 | 每个模块有验证证据；`npm run verify:ios` 达成 `** BUILD SUCCEEDED **`；`lint:sound-effect-dsp` 通过；核心音频/播放 smoke 通过；最小 XCTest | 任一核心音频模块无可行迁移 → NO-GO；不能跳过 |
| P5 JS 兼容与测试 | React 19/RN API 适配、类型、lint、全部测试 + 原生专项测试 | `npm run verify` 全绿；主 214/ios 235 量级测试不缩水；原生专项通过 | 不通过不得进 GO |
| P6 模拟器 Release 冒烟与性能 | 按下述命令构建/启动模拟器 Release，检查 error.log；主路径自动化/人工分工；对照升级前基线做性能 | 自动项通过；人工/CUA 未验项明示；性能数据记录或标“未测量” | 启动崩溃/error.log 非空/核心流程不可用 → NO-GO 或降级重试 |
| P7 报告与拆分 | 报告（spike 分支）+ `$EVIDENCE`（`$HANDOVER/work/rn-upgrade-2026-12-31/`，若临时目录写入须在结束前完整归档并给出 SHA-256/文件清单）；给 main/ios 文件级拆分建议 | 报告与证据已持久化归档；正式分支未动；维护者审阅 | 无人值守不停下等待确认：写清 BLOCKED/NO-GO 后退出 |

### 模拟器 Release 冒烟（可执行参考）

```bash
HANDOVER=/Users/clsddy/repo/lx-music-mobile-handover-2026-12-28
SPIKE=/private/tmp/lx-music-mobile-rn-spike
EVIDENCE=$HANDOVER/work/rn-upgrade-2026-12-31
DEVICE="iPhone 17 Pro"   # 以 `xcrun simctl list devices available` 为准
mkdir -p "$EVIDENCE"
cd "$SPIKE"
xcrun simctl boot "$DEVICE" 2>/dev/null || true
xcrun simctl bootstatus "$DEVICE" -b
xcodebuild -workspace ios/LxMusicMobile.xcworkspace -scheme LxMusicMobile \
  -configuration Release -sdk iphonesimulator \
  -destination "platform=iOS Simulator,name=$DEVICE" \
  -derivedDataPath build/ios-sim-derived-data clean build \
  > "$EVIDENCE/sim-build.log" 2>&1
APP_PATH="build/ios-sim-derived-data/Build/Products/Release-iphonesimulator/LxMusicMobile.app"
xcrun simctl install "$DEVICE" "$APP_PATH"
xcrun simctl launch "$DEVICE" cn.toside.music.mobile > "$EVIDENCE/launch.txt" 2>&1
sleep 8
xcrun simctl spawn "$DEVICE" launchctl list | grep -i "cn.toside.music.mobile\|LxMusicMobile" > "$EVIDENCE/process-alive.txt" 2>&1 || true
xcrun simctl io "$DEVICE" screenshot "$EVIDENCE/launch.png"
DATA=$(xcrun simctl get_app_container "$DEVICE" cn.toside.music.mobile data)
ls -l "$DATA/Library/Caches/error.log" > "$EVIDENCE/error-log.txt" 2>&1 || echo "error.log absent" > "$EVIDENCE/error-log.txt"
xcrun simctl spawn "$DEVICE" log show --last 30s --style compact \
  --predicate 'process == "LxMusicMobile"' > "$EVIDENCE/device-log.txt" 2>&1
```

- 自动检查：sim-build.log `BUILD SUCCEEDED`、launch 返回 PID 且 `process-alive.txt` 进程存活、`error.log` 为空或不存在、日志无 JS exception；如 `axe` 可用则加一条固定导航路径的自动点击/截图，否则把主路径界面交互视为未自动验证。
- 必须人工/CUA 确认（不得写成自动 PASS）：主路径界面交互（若无自动脚本）、触控手感、VoiceOver 实机焦点、后台/锁屏音频、音频路由、动态字体、真实网络下载/删除、三语言逐屏视觉。

### 性能基线（P6，需可复现）

- **基线采集时点**：在 P1 补丁加固完成、得到“无 Skip 的新基线”构建后采集最终升级前性能基线（记录对应 commit/build），而不是用过时的 802e3565 假绿构建；如有需要也可先测 802e3565 作为参考但不得替代最终基线。
- 完整冷启动到首页可交互：12 次，方法参考 `$HANDOVER/work/perf-2026-12-31/` 的 `measure_interactive.py`/`home-interactive-marker.patch`；临时应用 marker patch 构建/测量后必须还原并 `git diff` 确认无 instrumentation 残留，把 patch 与 JSON 拷入 `$EVIDENCE/`。
- 60 次导航 RSS/JS heap：现有 `measure_nav_memory.py` 读取 `Library/Caches/perf_nav.log`，该日志依赖未随包保存的临时内存探针（`Home/index.tsx` 写入 `[perf-mem]` 与 `HermesInternal.getInstrumentedStats()`）。必须**重新创建/保存可重复应用的 navigation instrumentation patch**（或将原探针固化到 `$EVIDENCE/navigation-probe.patch`），单独构建/安装带探针的 Release 包再运行脚本；校验 `switches_ok=60`、`samples_matched=60` 且原始内存日志非空；测量后还原 patch 并 `git diff` 确认无残留。不要用干净 App 直接跑脚本然后误报“未测量”。
- 若原脚本硬编码 UDID/PATH/axe 不可用，复制并参数化到 `$EVIDENCE/`，把改动记入报告。
- 升级后同条件重复。判定：完整冷启动中位数相对基线劣化 >10% 需复测；仍劣化则记为回归并分析；RSS/JS heap 不得出现单调增长。无法同条件测量就写“未测量”，不得判通过。
- 性能对比不阻塞“能否构建/启动”的 Gate 0，但阻塞最终 GO。

## 7. GO / NO-GO 与回退

> **仅 fallback 路线**：本节 GO/NO-GO 与“回退阶梯”针对保留旧外壳升级（RNN 路线）。UI 2.0 主线的 GO 以 [`docs/ui-2.0-plan.md`](ui-2.0-plan.md) 的 U0-Core → U0-UI 与验收矩阵为准；本文规则只在 U0-UI 失败后决定走 RNN fallback 时使用。

### 建议合并（GO）必须同时满足（fallback）

1. Gate 0 已给出**有官方或实测依据**的目标 RN + RNN + track-player 组合；非“可能支持”。优先 `0.89 + RNN 8.9` 实测通过，否则退到已验证可用的 0.82+ 组合。
2. 完整 `npm ci`（无 `--ignore-scripts`）成功；全部 patch 锚点命中；新的 `verify:ios` 日志无 `Skip .*patch`；补丁失配回归测试通过。
3. `npm run verify` 全绿；既有测试未删减弱化；`npm run lint:sound-effect-dsp` 与原生专项测试通过。
4. `npm run verify:ios` 通过（无签名 Release clean build），部署目标/新架构配置一致。
5. 模拟器 Release 自动冒烟通过；人工/CUA 未验项明确记录。
6. 关键原生模块（SoundEffect/StreamingFlac/TrackPlayer/NowPlaying/UserApi/同步方法/事件）有明确验证证据。
7. P1 补丁加固后的升级前性能基线已采集并保存（含对应 commit/build 与 instrumentation patch/原始日志），升级后同条件结果记录；冷启动中位数无未解释的 >10% 劣化，60 次导航 RSS/JS heap 无单调增长；无法测量写未测量。
8. 发布工作流（`.github/workflows/ios-ipa.yml`）所需 runner/Xcode/Node/Ruby/Bundler 升级 diff 已验证，或明确在报告中列为合并/发版前必须由维护者应用的阻塞项；**workflow 实际跑通前不得打发布 tag**。
9. 报告包含共享改动（回 main）与 iOS 原生改动（留 ios）的逐文件/逐 hunk 拆分清单；正式 `main`/`ios` 未在试升级中被改动。

### 回退阶梯

1. `0.89 + RNN 8.9` 不通 → 按 Gate 0/官方证据退到 **已证实可用** 的 0.82+ RN 组合重试（不预设 0.83/0.84）。
2. 仍不通/无任何可行导航+音频组合 → 写 `NO-GO/BLOCKED` 报告并退出；保留 spike 分支、报告/日志（或主代理生成 bundle），正式分支保持基线。
3. 任何时候需修改正式 `main`/`ios`、推送、打 tag/Release、改 feed → 默认不做；无人值守场景记录阻塞退出，由维护者事后决定。

## 8. 报告模板（`docs/rn-upgrade-audit-report.md`，spike 分支；证据在 `$EVIDENCE`）

```markdown
# RN Upgrade Audit Report

- 日期 / 主代理 / 基线（main=..., ios=...）/ spike 分支与 commits
- 目标精确版本：RN ___ / React ___ / RNN ___ / track-player ___
- Gate 0 结论：GO / NO-GO（最小工程路径与证据）
- 总评：GO / NO-GO / 降级到 ___ 后 GO / BLOCKED

## 兼容性矩阵
（组件 | 当前 | 目标 | 新架构证据 | 风险 | 验证 | 结论）

## 补丁加固结果
- 基线 SwiftAudioEx 等 Skip 修复与干净 Pods 复验结果
- 静默跳过→强制失败：文件/测试结果；`Skip .*patch` 日志检索结果
- DSP lint / 原生专项测试结果

## 验证结果
- preflight；npm ci（含 postinstall）
- npm run verify：测试数、失败项
- npm run verify:ios：BUILD SUCCEEDED / 失败日志路径
- 模拟器 Release：自动冒烟、launch.txt、process-alive.txt、error.log 检查
- 证据归档：$EVIDENCE 路径、文件清单、若从临时目录归档则附 SHA-256
- 性能对比：同条件基线/升级后数据或“未测量”
- 人工/CUA 未验项

## 风险、失败尝试与日志
- 每个候选版本组合的失败命令/错误/日志路径

## 落地拆分建议（只建议不执行）
- 回 main：共享 JS/TS、package 共享部分、通用 patch、Android Java patch、共享测试
- 留 ios：ios/**、appdelegate、Podfile/Podfile.lock、LXLibFLAC、patches/ios、iOS 资源与测试
- 混合文件（package.json/dependencies-patch.js/verify-ios.sh）逐 hunk 说明
```

## 9. Agent 执行提示词（仅 fallback 路线）

> 仅当 UI 2.0 的 U0-UI 失败并决定走“保留旧外壳 + RNN 升级”时使用。UI 2.0 主线请使用 [`docs/ui-2.0-plan.md`](ui-2.0-plan.md) 的 U0-Core → U0-UI 流程，不要直接投喂本提示词。

```text
[fallback 专用] 任务：对落雪音乐移动端做 React Native 升级可行性审计 + 试升级，目标是保留旧外壳的 RNN 路线（0.82+ 新架构版本，首选 0.89 + RNN 8.9，但必须 Gate 0 实测确认）。此任务不适用于 UI 2.0 主线（主线见 docs/ui-2.0-plan.md）。

基线：发布 iOS 代码在 ios 分支（802e3565）；main=0f3cd622。禁止直接修改正式 main/ios，禁止 push 任何分支，禁止 tag/Release/feed 改动；主代理独占 git add/commit/merge，写入型子代理不得改 git 元数据、不得 commit/push/tag；不要手改 src/theme/themes/themes.ts，不删除/弱化测试，不改发布工作流发布语义（只输出已验证/建议 diff）。

工作区：主代理创建 `HANDOVER=/Users/clsddy/repo/lx-music-mobile-handover-2026-12-28; SPIKE=/private/tmp/lx-music-mobile-rn-spike; EVIDENCE=$HANDOVER/work/rn-upgrade-2026-12-31; mkdir -p "$EVIDENCE"; git worktree add "$SPIKE" -b spike/rn-upgrade ios`。若 docs/rn-upgrade-audit.md 尚未在 ios，先从主工作区复制并记录 SHA-256，作为 spike 首个本地提交。先读 AGENTS.md、docs/development.md、docs/rn-upgrade-audit.md。

顺序与停止条件：先只读审计 + Gate 0（先切换到目标 Node 22/24；在独立 /private/tmp 最小工程验证候选 RN+RNN+track-player fork，CocoaPods 路线用 `npx @react-native-community/cli@latest init Gate0 --version <exact> --skip-spm`，测 pod install/构建/启动/基本播放，并从 react_native_pods.rb 记录 min_ios_version_supported，≤90 分钟/2 次修复循环）；Gate 0 无解就写 NO-GO/BLOCKED 报告并退出，不改全仓。Gate 0 有可行组合后，主代理在 spike 分支做 P1 补丁加固（先修 SwiftAudioEx seek patch 失配，清理 ios/Pods 后重跑 0.73 基线 verify:ios 到无 Skip；把 Podfile/dependencies-patch.js 的静默跳过全部改抛错；扩展 validator 覆盖全部 track-player Swift/podspec/bridging-header/patches/ios 注入文件/LXSharedIRConvolutionKernel 与 car-lyrics/media-controls/download-timeouts 含 Android Java；verify-ios 日志检查无 `Skip .*patch`；跑 npm run lint:sound-effect-dsp；失配回归测试通过）。再做 P2 依赖与工程配置（升级 RN/React/RNN/第三方包；允许 npm ci --ignore-scripts 诊断，但退出前必须完整 npm ci 通过并修完新锚点；更新 .nvmrc/engines/Gemfile 工具链；按 Gate 0 实测的 min_ios_version_supported 统一当前工程/podspec/build 脚本的 13.4 部署目标）→ P3 iOS 构建（RNN/AppDelegate/SceneDelegate/UIScene/Podfile/LXLibFLAC，resolve 到能编译）→ P4 原生模块迁移（NowPlaying/Utils/Crypto/Cache→UserApi→FilePicker/DocumentFolder/LocalMediaMetadata→SoundEffect/StreamingFlac/TrackPlayer；Crypto 4 个阻塞同步方法、RCTEventEmitter 事件、NativeModules.TrackPlayerModule 要实际验证；按模块拆分 AppDelegate 并补最小 XCTest/smoke；最终 npm run verify:ios BUILD SUCCEEDED）→ P5 JS兼容+verify全绿+原生专项测试 → P6 模拟器 Release 自动冒烟（按文档命令：mkdir evidence、simctl boot/bootstatus、xcodebuild、install 明确 app 路径、simctl launch 不带 --console、检查进程存活、截图/error.log/日志写到 $EVIDENCE）+同条件性能基线（在 P1 无 Skip 新基线构建上测：12 次完整冷启动、60 次导航内存需先保存并应用 navigation instrumentation patch，校验 60/60 样本并还原；不可复现写未测量）→ P7 报告与 main/ios 文件级拆分建议。

无人值守：中途不等待人工确认；遇权限/策略/版本不确定或超时，写清阻塞、命令、日志到 $EVIDENCE，标记 NO-GO/BLOCKED 并完成报告后退出。回退：0.89+RNN8.9 不通按 Gate 0 证据试 RNN 支持的已证实 0.82+ 组合；再无解就 NO-GO，保留 spike 证据，不合并、不推送正式分支。

最终报告写 docs/rn-upgrade-audit-report.md（spike 分支），并保证证据在 $EVIDENCE：矩阵结论、Gate 0 证据、补丁加固结果、commits/分支、verify/verify:ios、模拟器自动冒烟与 error.log、性能数据、失败日志摘要、workflow 建议 diff、是否建议合并升级、真机未验项。
```

## 10. 参考

- React Native 0.89 Release Blog: <https://reactnative.dev/blog/2026/12/09/react-native-0.89>
- React Native Releases: <https://github.com/facebook/react-native>；Upgrade Helper: <https://react-native-community.github.io/upgrade-helper/>
- React Native Navigation 安装/兼容文档: <https://wix.github.io/react-native-navigation/docs/installing>（执行前复核页面日期与版本）
- 仓库内入口：`AGENTS.md`、`docs/development.md`、`ios/Podfile`、`ios/LxMusicMobile/AppDelegate.mm`、`ios/LxMusicMobile/Info.plist`、`ios/Vendor/LXLibFLAC/*`、`patches/ios/*`、`config/soundEffectDspProfile.json`、`scripts/check-sound-effect-dsp.js`、`dependencies-patch.js`、`scripts/verify-ios.sh`、`ios` 分支的 `.github/workflows/ios-ipa.yml`
- 仓库外验收资料（绝对路径）：`/Users/clsddy/repo/lx-music-mobile-handover-2026-12-28/HANDOVER.md`、`/Users/clsddy/repo/lx-music-mobile-handover-2026-12-28/work/perf-2026-12-31/`（只读参考）；新证据写 `$EVIDENCE=$HANDOVER/work/rn-upgrade-2026-12-31/`
