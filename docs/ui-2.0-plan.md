# 落雪音乐 iOS UI 2.0 重设计计划

> 状态：待执行。本文是 UI 2.0 的方向、路线与 Gate 计划，不是已完成的迁移结论。  
> 编写基线（文档提交前 HEAD）：2026-12-31，`main = 1f2de8b9`，`ios = 20e14f6d`。  
> 本文经 OpenCode 子代理 / Codex / Claude 联合只读评审并修订；技术结论一律以 U0-Core / U0-UI 实测证据为准。  
> 关联文档：`docs/rn-upgrade-audit.md`（RN 升级审计与回退路线）、`docs/uninstall-recovery-plan.md`（卸载恢复与完整备份）。

## 1. 目标与非目标

### 目标

- 推翻现有 UI 呈现层：视觉语言、组件体系、屏幕布局、导航外壳与交互流程整体重做，而不是继续在旧样式上做小修小补。
- 用 **HeroUI Native** 作为新组件体系候选，并先做真实、可运行的预览，确认视觉与交互方向后再全量实施。
- 新设计系统兼容现有 **16 个内置主题 + 用户自定义主题**、动态字号、背景图/`theme_images`、状态栏、对比度与无障碍。
- 把 RN 升级、移除 RNN、React Navigation 新外壳和 UI 2.0 作为一次发布交付（路线见 §2），旧版在完成前继续作为生产版本。

### 非目标

- **不重写业务核心**：原生音频、播放器、下载/缓存、外置文件夹、媒体库、lease、设置快照/同步、源归档、备份格式与既有存储 key 都保留；UI 只通过既有 core/API 调用它们。
- 不用 Rust/Swift 整体重写；不把 three.js 放进核心 UI（最多作为未来可选装饰彩蛋，不属于本计划）。
- 不引入 Expo Router / Expo Go / Expo CNG（不使用 `prebuild` 改写现有 iOS 工程）；Expo 模块只作为可选原生依赖按需引入（见 U0-UI）。
- 不单独做“旧外壳升 RN + 迁 RNN 8”的发布；RNN 8 只作为 UI 路线失败后的回退路线（见 §2.3）。
- 不把 UI 2.0 和备份恢复绑成一个上线单元；卸载恢复由 `docs/uninstall-recovery-plan.md` 独立推进，并先于 UI 2.0 发布。

## 2. 已定路线

### 2.1 UI 路线优先

**选择：UI 路线优先。** RN 升级、移除 RNN、React Navigation 新外壳、UI 2.0 在同一次发布交付：

- 当前旧版（RN 0.73 / RNN 7）/ 旧外壳继续留在生产，直到新外壳完整验收并单次切换。
- 功能开关只用于内部灰度/验证，不宣称“RN 升级”和“UI 重写”分开发布。
- 回滚依靠保留上一版 IPA + 外部备份恢复；**不承诺降级安装一定保留沙盒数据**，按换包风险处理。
- 备份恢复作为独立 Track B Lite，先于 UI 2.0 在当前旧外壳发布（不依赖 RN 升级），让用户在大切换前已有数据安全网。
- 本路线不执行 `docs/rn-upgrade-audit.md` 中“保留旧外壳升级 RNN 8”的发布路径；该审计文档只保留其工具链/Gate 0 命令/证据规范与 fallback 价值。

### 2.2 目标技术栈（候选，版本由 U0 锁定）

| 层 | 目标 | 备注 |
| --- | --- | --- |
| RN / React | `react-native 0.89.x`、`react ^19.3`、React 19 类型 | 精确 patch 在 U0 前用 `npm view` 锁定；不预设兼容 |
| 导航 | React Navigation：`native-stack` + `bottom-tabs` | 不使用 Expo Router；新外壳不使用 RNN |
| 组件 | `heroui-native@1.1.2`（或执行时核实后的精确版本） | 以实际 lockfile 为准 |
| 样式 | Uniwind + Tailwind CSS v4 + `tailwind-variants` + `tailwind-merge` | Uniwind 需要 `@expo/metro-config` |
| 动画/手势 | `react-native-reanimated ^4.1.1`、`react-native-worklets >=0.5.1`、`react-native-gesture-handler ^2.28.0 \|\| ^3.0.0` | 由 HeroUI Native peer 决定实际版本 |
| 原生基础 | `react-native-screens >=4`、`react-native-safe-area-context ^5.6`、`react-native-svg ^15.12.1` | 与 React Navigation / HeroUI 共用 |
| 可选原生 | `expo-blur`（HeroUI 声明的 peer `>=14`）、`@lodev09/react-native-true-sheet` | 按实际使用的组件引入；是否需要/引入哪些在 U0-UI 记录原生依赖增量 |

> 以上是候选清单，不是已验证事实。`heroui-native` 的 peerDependencies、`uniwind` 的 Metro/Tailwind 接入、Expo Modules 自动链接和 CocoaPods 增量，必须由 U0-UI 的精确 lockfile 与构建日志证明。

### 2.3 回退阶梯

1. **U0-Core 失败**：降低 RN 目标版本或整体 NO-GO；RNN 回退不能解决共同底座问题（旧外壳同样依赖 RN、track-player 和自研原生模块）。
2. **U0-UI 失败**：才考虑回退到“保留旧外壳 + RNN 升级”（按 `docs/rn-upgrade-audit.md`），或改用其他 UI 方案；此时重新评估是否继续 UI 2.0。
3. **U0 通过但全量实施风险暴露**：保留旧版 IPA 与 Track B Lite 外部备份；不切换发布线，回到分支继续修复或决策。

## 3. Gate 体系与执行顺序

### 3.1 P0：真实视觉预览（可先做，不阻塞 Track B Lite）

- 位置：独立 `/private/tmp` 最小 bare RN 0.89 工程，不碰主仓库，不提交生成物。
- 范围：接 HeroUI Native + Uniwind + React Navigation；映射现有 `green` 亮色与 `ming` 暗色；做两屏（首页/音乐库 + 播放详情，或经确认的其他第二屏）；模拟器运行并截图。
- 使用 bare RN 新架构工程，不用 Expo Go / 托管模板；预览要求接近生产依赖形态。
- 通过标准：能真实运行并产出截图，主题色来自现有主题语义而不是硬编码截图；用户确认视觉方向。
- **不通过标准冒充的内容**：截图只确认视觉方向，不证明导航、动态主题、无障碍、原生模块或升级兼容性；这些由 U0-UI 与后续验收证明。

### 3.2 U0-Core：共同底座 Gate（正式，先于 U0-UI）

在独立目录（如 `/private/tmp/rn-u0-core/`）创建最小工程：

```bash
npx @react-native-community/cli@latest init U0Core --version <react-native-exact> --skip-spm
```

- **必须加 `--skip-spm`**：目标 RN 0.89 的 CLI 默认 SwiftPM；本仓库路线是 CocoaPods。如另评估 SwiftPM，必须单开工程，不能与 CocoaPods 验证混用。
- 预检记录：`node -v`、`npm -v`、`xcodebuild -version`、`swift --version`、`ruby -v`、`pod --version`、`bundle --version`、磁盘余量；Node 必须满足所选 RN 的 `engines`（当前本机 Node 26.15.1 可作为候选，CI `.nvmrc` 后续再改）。
- 从安装包 `node_modules/react-native/scripts/react_native_pods.rb` 读取并记录 `min_ios_version_supported`，不凭公开候选值改工程。
- 验证内容：
  - `pod install` 成功；新架构 Release 模拟器构建成功；应用启动、进程存活、日志无 JS exception。
  - `react-native-track-player` fork：先 raw fork，再 patch 后版本；TrackPlayer setup + 播放/暂停事件正常。
  - 自研原生模块的最小集合至少覆盖：`SoundEffectModule`、`StreamingFlacPlayerModule`、`NowPlayingModule`、`UserApiModule`、`LocalMediaMetadata`、`CacheModule`、`CryptoModule`、`FilePickerModule`、`DocumentFolderModule`、`UtilsModule`；可分批做编译冒烟，但结论必须列出每个模块的状态（通过/阻塞/未验原因），不能笼统写“编译通过”。
  - 重点风险项必须实测：`CryptoModule` 的 4 个阻塞同步方法、`UserApi`/音效等 `RCTEventEmitter` 事件、TrackPlayer 事件与后台音频。
- **通过标准**：上述共同底座有可复现的构建、启动、基本播放和模块证据；通过后才允许做正式 U0-UI。
- **失败处理**：记录阻塞与日志，降低 RN 目标重试（时间盒内）或写 NO-GO；不得用 RNN 8 回退掩盖共同底座失败。
- 可复用 `docs/rn-upgrade-audit.md` §5.1 的命令、证据目录和 `min_ios_version_supported` 检查方法，但 **RNN 8.9 Gate 不在此 Gate 的通过条件内**。

### 3.3 U0-UI：UI 依赖与预览 Gate（在 U0-Core 可用基础上）

- 在 U0-Core 可用组合上加入：React Navigation（native-stack/bottom-tabs）、HeroUI Native、Uniwind、Tailwind v4、Reanimated 4、Worklets、Gesture Handler、Screens、SafeArea、SVG，以及实际需要的 `expo-blur` / `@lodev09/react-native-true-sheet` / `@expo/metro-config`。
- 必须锁定精确版本并记录新增原生依赖：npm 包、CocoaPods、autolinking、Expo Modules 增量、Metro/Babel 配置、是否改变 AppDelegate/Podfile；**不允许 Expo CNG/prebuild 改写现有工程**。
- 通过标准：
  - 与 U0-Core 相同的构建/启动标准；React Navigation 页面切换、safe-area、gesture 可用。
  - HeroUI Native 关键组件（Surface/Card/List/按钮/弹层等预览中实际使用的）真实渲染；Uniwind 主题变量生效。
  - 预览两屏和两套主题在目标 bare RN 工程中可重复运行并截图。
  - 记录视觉结论可迁移项与原生集成未验证项，不把预览截图当最终无障碍/主题验收。
- **失败处理**：仅此 Gate 失败才考虑回退旧外壳 + RNN 8 或替换 UI 库。

### 3.4 实施顺序

1. 落盘本计划、`docs/uninstall-recovery-plan.md` 并更新 `docs/rn-upgrade-audit.md` 路线说明。
2. Track B Lite（备份恢复）与 P0 视觉预览并行；P0 不等待 U0-Core。
3. U0-Core → U0-UI（均在 `/private/tmp`，不污染正式分支）。
4. U0 通过且预览方向确认后，在长期分支/worktree 做最小纵向切片：真实媒体库/播放/设置/主题 + 新外壳，再接全量屏幕；旧版继续保持生产，直到完整验收和切换。
5. 切换前用 Track B Lite 的真实旧备份样本做恢复回归；切换后按 §6 验收。

### 3.5 估算（非承诺）

- P0 视觉预览：顺利约 1–3 小时；首次 CocoaPods/原生依赖踩坑可能半天。
- U0-Core + U0-UI：顺利约 1–2 天，原生兼容问题可能 2–4 天；不把估算当 Gate 结论。
- 全量 UI 2.0 实施：在 U0 通过后单独排期，本文不承诺工期。

## 4. 主题与设计系统适配

现状事实（执行前复核）：

- `src/theme/themes/themes.ts` 是 `npm run build:theme` 生成物，当前包含 **16 个内置主题**：绿意盎然、蓝田生玉、蛋雅深蓝、橙黄橘绿、泥牛入海、热情似火、粉装玉琢、重斤球紫、灰常美丽、青出于黑、清热板蓝、黑灯瞎火、月里嫦娥、木叶之村、近墨者黑、新年快乐；另有 `userThemes` 用户自定义主题。**禁止手改 `themes.ts`。**
- 现有主题不仅有基础色，还有 `c-font`、`c-primary-*` 系列、按钮/输入框/列表/边框等语义别名、`bg-image`、背景位置/尺寸、`isDark` 等；`ActiveTheme` 由 `buildActiveThemeColors` 生成。
- 自定义主题背景图存于 `privateStorageDirectoryPath/theme_images`；主题配置中非 URL 的 `bg-image` 会解析到该目录。内置主题的背景图在 `BG_IMAGES` 资源中。
- 现有 token：`Space`、`Radius`、`FontSize`、`IconSize`、`Touch.minTarget=44`、`Shadow`；动态字号走现有 `setSpText`/`global.lx.fontSize` 机制，不应被 Tailwind 字号类静默替代。

适配要求：

- 新增独立 theme adapter（放共享层，具体模块名在实现前设计）：把 `ActiveTheme` 的完整语义键映射到 Uniwind/HeroUI CSS 变量或等价运行时主题机制；不要求一一复制所有历史色阶，但必须覆盖实际组件使用的全部语义并保证回退。
- 主题切换必须支持运行期更新，不重启 App：切换内置/自定义主题、亮暗模式、修改动态字号、切换语言和背景图/模糊效果生效。
- 自定义主题：
  - 必须能读取 `userThemes` 与 `theme_images` 本地背景文件；预览先只做 `green` 亮色 + `ming` 暗色，但最终验收覆盖全部 16 个内置主题 + 至少一套含背景图的自定义主题。
  - 不得破坏现有 `saveTheme`/`removeTheme`、主题导入导出/备份格式与用户主题 ID。
- 无障碍与可读性：亮/暗主题文字对比度、HIG 触控尺寸、动态字体（不截断核心操作）、状态栏样式、VoiceOver 标签/焦点顺序。对比度不足时允许在 adapter 层做派生 alpha/前景色，但不得改变原主题数据文件。
- 验证：主题静态/单元测试 + 模拟器逐主题/逐屏检查 + 真机/无障碍抽检；详细门禁见 §6。

## 5. 导航与外壳迁移

- 新外壳导航：`React Navigation` 的 `native-stack` + `bottom-tabs`（以及按设计需要的 modal/presentation）。不再保留 RNN 作为新 UI 的页面导航。
- 需要迁移/清点的 RNN 耦合面：
  - `Navigation.setRoot` / 注册页面 / 根组件初始化（`src` 共享层与 `ios` 入口）；
  - `AppDelegate.mm` 的 RNN 初始化与 UIKit 集成、原生弹层、deep link/URL scheme（`lxmusic`）、文档打开/导入、通知点击、外部文件选择；
  - 页面参数传递、返回/手势、状态恢复、覆盖层/Toast/Modal/Menu 焦点管理。
- 迁移规则：
  - 共享路由声明/类型/导航服务放共享层，遵循 `main → ios` 合并；iOS 原生桥接、AppDelegate 和 Xcode/Podfile 改动留 `ios`。
  - RNN 的旧原生 header/tab 不再作为新设计的一部分；新壳的 header/top bar 由 HeroUI/自定义组件承载，同时保持安全区、VoiceOver 和返回手势。
  - 不在新外壳里同时挂两套导航；迁移期间通过分支/开关隔离，避免 RNN 与 React Navigation 的弹层/焦点/返回键冲突。
- 深链与生命周期必须列入 U0-UI/纵向切片验收：冷启动深链、后台恢复、锁屏/NowPlaying 控制与通知、文件导入、权限弹窗返回。

## 6. 验收与测试矩阵

| 范围 | 模拟器/自动化 | 真机（验证前不算通过） |
| --- | --- | --- |
| 视觉/主题 | P0 两屏两主题截图；16 内置主题 + 自定义主题 + 背景图；亮/暗、状态栏、动态字号、三语言、VoiceOver 抽检 | 真机字体渲染、对比度、手势/触觉 |
| 导航外壳 | 主路径切换、返回手势、modal/弹层、深链、状态恢复、无 RNN 残留 | 真机转场手感、后台恢复 |
| 业务核心 | 播放/暂停/队列/恢复播放、媒体库/列表/下载/缓存/设置快照/源归档回归 | 真机后台/锁屏音频、音频路由、通知/NowPlaying |
| 性能 | Release 模拟器冷启动与 60 次导航内存趋势（沿用 `rn-upgrade-audit` 性能方法；注意 `build` 为生成物）；UI 帧率/长列表抽样 | 真机滚动/发热/耗电 |
| 兼容/恢复 | 同 Bundle ID 安装与本地数据；Track B Lite 旧备份 → UI 2.0 恢复；旧 data key/格式迁移 | 同签名覆盖升级、换签名卸载重装后通过系统文件选择器从外部备份恢复、Keychain/真实 iCloud 行为（后二者按恢复文档的真机边界） |

- 不可回归：Bundle ID `cn.toside.music.mobile`、既有存储 key 与数据格式、外置下载文件夹路径/书签语义、设置快照白名单、媒体库 lease/原子写、歌单和备份导出兼容。
- UI 2.0 的共享测试需覆盖：主题 adapter、路由/返回、备份恢复入口、错误状态与无障碍标签；`npm run verify` 必过；涉及 iOS 原生改动时 `npm run verify:ios` 必过且日志不得有静默 Skip。
- Track B Lite 的 `backup-lite-v1` 是旧外壳先发布的格式：UI 2.0 必须保留真实旧备份样本并将“Track B Lite 备份 → UI 2.0 恢复”作为回归门禁；如发现格式缺陷，按恢复文档的版本迁移策略升级，不能在两处各自改格式。

## 7. 分支、交付与证据

- 共享 UI/主题/导航/备份逻辑先到 `main`，再合入 `ios`；iOS 原生适配、Podfile/AppDelegate/Xcode 只在 `ios`；不在 `ios` 重写共享 `src`。
- 主代理独占 `git add/commit/merge/tag`；子代理在独立 worktree/临时目录写入，审核只读；不自动 push，不自动创建 tag/Release，不改 `publish/version.json`。
- `/private/tmp` 只放临时预览和 U0 工程；Gate 证据/截图/日志要复制到仓库外交接目录（建议 `.../work/ui-2.0-<date>/`）并在报告记录路径、版本、命令和 SHA-256；主分支只提交不包含生成物/证据大文件的计划与结论。
- 交付物：
  - P0：预览截图、主题映射说明、构建/运行日志、局限说明。
  - U0-Core：兼容性矩阵（RN/New Arch/track-player/10 模块）、精确版本、失败/修复日志、GO/NO-GO 建议。
  - U0-UI：渲染/导航/主题预览证据、Expo/原生依赖增量、版本锁定与风险清单。
  - 实施阶段：纵向切片验收记录、全量测试与真机矩阵、切换/回滚步骤、Track B Lite 兼容回归证据。

## 8. 风险清单

- HeroUI Native + Uniwind + Reanimated 4 在 bare RN 0.89 新架构下的 Metro/CocoaPods 集成未经本仓库验证。
- Expo 模块依赖（`expo-blur`、`@expo/metro-config`）可能带入 `expo-modules-core`/autolinking 或 config-plugin 变化；边界固定在“库方式引入、不 CNG/prebuild”。
- RNN 移除牵涉 AppDelegate 生命周期、原生弹层、深链、NowPlaying/文件导入等，需在 U0-UI 后单独列文件级清单。
- 动态主题/自定义背景图、动态字号、状态栏与对比度是 HeroUI 设计 token 之外的现有契约，adapter 不能只映射几个基础色。
- 大切换风险通过旧版保留、Track B Lite 先发、外部备份恢复和 U0 Gate 控制；不以“功能开关”冒充可分开发布。
