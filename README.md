<p align="center"><a href="https://github.com/lyswhut/lx-music-mobile"><img width="200" src="https://github.com/lyswhut/lx-music-mobile/blob/master/doc/images/icon.png" alt="lx-music logo"></a></p>

<h1 align="center">LX Music 移动版</h1>

<p align="center">
  <a href="https://github.com/clsddy/lx-music-mobile/releases"><img src="https://img.shields.io/github/v/release/clsddy/lx-music-mobile" alt="Release version"></a>
  <a href="https://github.com/clsddy/lx-music-mobile/actions/workflows/ios-ipa.yml"><img src="https://github.com/clsddy/lx-music-mobile/actions/workflows/ios-ipa.yml/badge.svg" alt="iOS build status"></a>
  <a href="https://github.com/facebook/react-native"><img src="https://img.shields.io/github/package-json/dependency-version/clsddy/lx-music-mobile/react-native/ios" alt="React native version"></a>
</p>

<p align="center">一个基于 React Native 开发的音乐软件</p>

## 关于本仓库（非官方下游 fork）

本仓库是 **[lyswhut/lx-music-mobile](https://github.com/lyswhut/lx-music-mobile)** 的独立下游发行 fork，由 `clsddy` 维护，不是上游官方项目。我们只读参考上游稳定版本，不向上游推送分支、标签或 PR；Release、Issue 和平台适配均以本 fork 为准。**当前只发布 iOS（无签名 IPA 侧载）**；Android 代码只作为上游与共享基线保留，本 fork 不发布 APK。

### 相对上游的主要改动

| 模块 | 说明 |
|------|------|
| **发布线与平台** | 只维护 iOS 发布线：`ios` 分支承载发布与原生实现，`.github/workflows/ios-ipa.yml` 构建无签名 IPA，打 `ios-vX.Y.Z` tag 发布。不发布 Android APK、Xiaomi 或 macOS 版本。 |
| **iOS 原生能力** | 在 `ios` 分支维护 iOS 原生模块与 CocoaPods 补丁，包括原生音频/音效、流式 FLAC、NowPlaying、缓存、文件选择与外置文件目录等；共享播放器/下载/列表/主题逻辑基于上游稳定版维护改动并保持跨平台复用。 |
| **下载与媒体库** | 支持在线列表/歌单下载、外置下载文件夹（Files / iCloud Drive 等文件 Provider）与本地媒体库索引；沙盒回退和可选副本按 iOS 沙盒规则清理，卸载恢复与完整备份计划见 [docs/uninstall-recovery-plan.md](docs/uninstall-recovery-plan.md)。 |
| **开发与验证** | 共享改动先进入 `main` 再合入 `ios`；提供 `npm run verify` 与 `npm run verify:ios`（快速验证 + CocoaPods + 无签名 Release 构建）门禁，详见 [docs/README.md](docs/README.md)。 |

友好链接：https://linux.do

## 开发与发布

- `main` 是上游同步与共享代码基线：上游稳定版 + 已审核的通用改动；**不用于发布**。
- `ios` 是唯一集成分支与发布线；共享改动先进入 `main`，再合入 `ios`，发布版本在 `ios` 上准备。
- 上游只读，只合并稳定 tag；验证通过后由维护者手动推送 `ios` 与 `ios-vX.Y.Z` tag。
- 唯一发布工作流是 `.github/workflows/ios-ipa.yml`；Release 只包含 `ios-vX.Y.Z` 下的无签名 IPA。
- 新构建的更新检查读取 `ios` 分支的 `publish/version.json`；先让 tag/Release 成功，再推进 feed。
- 历史 `master` / `xiaomi` 与旧小米通道仅保留在旧仓库作兼容与回滚参考；新仓库不再构建或发布 Android 包。

文档总索引见 [docs/README.md](docs/README.md)；开发、验证与同步流程见 [docs/development.md](docs/development.md)、[docs/upstream-sync.md](docs/upstream-sync.md) 和 [docs/release-channels.md](docs/release-channels.md)。

---

## 说明

所用技术栈：

- React Native
- TypeScript
- iOS 原生模块与 CocoaPods（`ios` 分支）
- 升级、UI 2.0 与备份恢复计划见 [docs/README.md](docs/README.md)（待执行，以 Gate 实测为准）

发布与平台状态：

- iOS：当前唯一发布平台（`ios` 分支，无签名 IPA 侧载）
- Android：仅保留上游/共享代码，本 fork 不发布 APK
- macOS：规划中，先完成 `docs/macos-spike.md` 的可行性验证

*桌面版项目地址：<https://github.com/lyswhut/lx-music-desktop>*<br>
*LX Music 项目发展调整与新项目计划：https://github.com/lyswhut/lx-music-desktop/issues/1912*

软件变化请查看[更新日志](CHANGELOG.md)。

软件下载请查看 [本 fork 的 GitHub Releases](https://github.com/clsddy/lx-music-mobile/releases)。

使用常见问题请参阅[移动版常见问题](https://lyswhut.github.io/lx-music-doc/mobile/faq)。

本 fork 的正式发布渠道只有 [**GitHub Releases**](https://github.com/clsddy/lx-music-mobile/releases)；其他渠道的转载或二次分发与本 fork 无关！

为了提高使用门槛，本软件内的默认设置、UI 操作不以新手友好为目标，所以使用前建议先根据你的喜好浏览调整一遍软件设置，阅读一遍[音乐播放列表机制](https://lyswhut.github.io/lx-music-doc/mobile/faq/playlist)。

### 数据同步服务

从 v1.0.0 起，我们发布了一个独立的[数据同步服务](https://github.com/lyswhut/lx-music-sync-server#readme)。如果你有服务器，可以将其部署到服务器上作为私人多端同步服务使用，详情看该项目说明。

## 贡献代码

本仓库是独立下游 fork，不向上游 `lyswhut/lx-music-mobile` 推送分支、标签或 PR。欢迎在本 fork 提交 Issue 反馈问题；如需贡献代码，请先开 Issue 说明，并按以下约定：

- 新功能或行为改动先说明使用场景，确认是否属于本 fork 的 iOS 发布线范围；
- Bug 修复请附上复现步骤、预期结果和实际结果；
- 只改 iOS 专属内容（`ios/`、Podfile、AppDelegate、iOS 工作流等）时直接基于 `ios` 分支；共享代码（`src/`、依赖、脚本等）先进入 `main`，再合入 `ios`，不要只在 `ios` 单独维护共享逻辑；
- 提交前阅读 [AGENTS.md](AGENTS.md) 与 [docs/development.md](docs/development.md)，运行 `npm run verify`；涉及 iOS 原生、Podfile 或补丁链时运行 `npm run verify:ios`；
- 主代理/维护者独占 Git 写操作（add/commit/merge/tag/push）；不自动推送分支、不创建或覆盖 tag/Release。

## 项目协议

本项目基于 [Apache License 2.0](https://github.com/lyswhut/lx-music-mobile/blob/master/LICENSE) 许可证发行，以下协议是对于 Apache License 2.0 的补充，如有冲突，以以下协议为准。

---

*词语约定：本协议中的“本项目”指 LX Music（洛雪音乐）移动版项目；“使用者”指签署本协议的使用者；“官方音乐平台”指对本项目内置的包括酷我、酷狗、咪咕等音乐源的官方平台统称；“版权数据”指包括但不限于图像、音频、名字等在内的他人拥有所属版权的数据。*

### 一、数据来源

1.1 本项目的各官方平台在线数据来源原理是从其公开服务器中拉取数据（与未登录状态在官方平台 APP 获取的数据相同），经过对数据简单地筛选与合并后进行展示，因此本项目不对数据的合法性、准确性负责。

1.2 本项目本身没有获取某个音频数据的能力，本项目使用的在线音频数据来源来自软件设置内“自定义源”设置所选择的“源”返回的在线链接。例如播放某首歌，本项目所做的只是将希望播放的歌曲名、艺术家等信息传递给“源”，若“源”返回了一个链接，则本项目将认为这就是该歌曲的音频数据而进行使用，至于这是不是正确的音频数据本项目无法校验其准确性，所以使用本项目的过程中可能会出现希望播放的音频与实际播放的音频不对应或者无法播放的问题。

1.3 本项目的非官方平台数据（例如“我的列表”内列表）来自使用者本地系统或者使用者连接的同步服务，本项目不对这些数据的合法性、准确性负责。

### 二、版权数据

2.1 使用本项目的过程中可能会产生版权数据。对于这些版权数据，本项目不拥有它们的所有权。为了避免侵权，使用者务必在 **24 小时内** 清除使用本项目的过程中所产生的版权数据。

### 三、音乐平台别名

3.1 本项目内的官方音乐平台别名为本项目内对官方音乐平台的一个称呼，不包含恶意。如果官方音乐平台觉得不妥，可联系本项目更改或移除。

### 四、资源使用

4.1 本项目内使用的部分包括但不限于字体、图片等资源来源于互联网。如果出现侵权可联系本项目移除。

### 五、免责声明

5.1 由于使用本项目产生的包括由于本协议或由于使用或无法使用本项目而引起的任何性质的任何直接、间接、特殊、偶然或结果性损害（包括但不限于因商誉损失、停工、计算机故障或故障引起的损害赔偿，或任何及所有其他商业损害或损失）由使用者负责。

### 六、使用限制

6.1 本项目完全免费，且开源发布于 GitHub 面向全世界人用作对技术的学习交流。本项目不对项目内的技术可能存在违反当地法律法规的行为作保证。

6.2 **禁止在违反当地法律法规的情况下使用本项目。** 对于使用者在明知或不知当地法律法规不允许的情况下使用本项目所造成的任何违法违规行为由使用者承担，本项目不承担由此造成的任何直接、间接、特殊、偶然或结果性责任。

### 七、版权保护

7.1 音乐平台不易，请尊重版权，支持正版。

### 八、非商业性质

8.1 本项目仅用于对技术可行性的探索及研究，不接受任何商业（包括但不限于广告等）合作及捐赠。

### 九、接受协议

9.1 若你使用了本项目，即代表你接受本协议。

---

若对此有疑问请 mail to: lyswhut+qq.com (请将 `+` 替换成 `@`)
