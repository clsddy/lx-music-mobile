# Release Channels

## 当前发布策略

本 fork 当前只发布 **iOS**，唯一发布线是 `ios` 分支：

- 分发方式：**无签名侧载**（用户自行签名安装）。
- 发布 tag：`ios-vX.Y.Z`，必须打在 `ios` 分支已通过验证的提交上。
- 发布工作流：仅 `.github/workflows/ios-ipa.yml`，由人工推送 `ios-v*` tag 触发；普通 CI 只读，发布 job 仅获得最小 `contents: write`。
- Release 资产：只上传 `lx-music-mobile-vX.Y.Z-ios-unsigned.ipa`。
- Bundle ID：固定为 `cn.toside.music.mobile`。
- 更新 feed：`ios` 分支上的 `publish/version.json`；`release-channels.json` 中 standard 的 `updateBranch` 为 `ios`。

## 不发布或仅历史保留的平台

- Android standard (`v*`)：本 fork 不再提供 Android APK 发布，旧 `release.yml` 已移除。`main` 中保留的 Android 代码仅来自上游/共享基线，不代表发布承诺。
- 旧小米通道（`luna` / `kuwo`，`xiaomi` 分支）：仅保留在旧仓库作历史兼容与回滚。新仓库没有 `xiaomi` 分支，不创建 `v*-xiaomi-*` Release。`release-channels.json` 中 luna/kuwo 两项只为共享代码和测试兼容保留，不表示本 fork 发布它们。
- macOS：尚未实现，先完成 `docs/macos-spike.md`，当前不创建 `macos` 分支或 `macos-v*` 发布线。
- 旧 Q-1515 / Pride-lee 安装包仍读取各自旧 fork 的 `master` / `xiaomi` feed；改本仓库 remote 或配置不会自动迁移旧客户端。旧远端和旧 Release 只读保留，直到确定手动升级或桥接方案。

## Update feed

- 新 iOS 客户端读取 `https://raw.githubusercontent.com/clsddy/lx-music-mobile/ios/publish/version.json` 及 jsDelivr 镜像，更新弹窗的“打开 Release”跳转到 `ios-vX.Y.Z`。
- 推荐顺序：1）在 `ios` 上提升 `package.json` 版本、更新 `publish/changeLog.md`；2）推送 `ios` 分支；3）推送 `ios-vX.Y.Z` tag，等待 `ios-ipa.yml` 成功并核对 Release 资产；4）再把 `publish/version.json` 更新到该版本并推送 `ios`。
- 在 Release 尚不存在时不要把 `publish/version.json` 指向该版本；feed 必须始终指向已经可下载的 `ios-v*` Release。
- 当前只有 iOS 一个发布平台，不再维护 Android/Xiaomi/macOS 的多平台 feed 矩阵。

## iOS distribution (decided)

当前正式分发方式：**无签名侧载**。

- `ios-vX.Y.Z` 的 GitHub Release 只发布无签名 IPA：`lx-music-mobile-vX.Y.Z-ios-unsigned.ipa`，由用户自行签名并安装；不把 App Store、TestFlight 或 ad-hoc 作为官方渠道。
- `PRODUCT_BUNDLE_IDENTIFIER=cn.toside.music.mobile`，构建不执行 Apple 代码签名，也不需要 Apple 签名 Secrets。
- `ios-ipa.yml` 只保留无签名构建和 unsigned IPA 的发布步骤。
- 若未来改为 ad-hoc、TestFlight 或 App Store，先更新本节、`AGENTS.md`、更新 feed 策略与工作流的签名/权限配置，再启用对应路径。

macOS 仍需在工程落地前决定 Developer ID 签名、公证和分发方式。

## Release checklist

- [ ] 共享改动已进入 `main` 并合入 `ios`，`main` 与 `ios` 工作区均干净
- [ ] `npm ci` 与 `npm run verify` 通过
- [ ] `npm run verify:ios` 通过
- [ ] `package.json` 的 `version` / `versionCode` 与 `publish/changeLog.md` 已准备
- [ ] `ios` 分支已推送，目标 tag `ios-vX.Y.Z` 在远端尚不存在
- [ ] 推送 `ios-vX.Y.Z` 后 `ios-ipa.yml` 成功，确认 Release 只有 `lx-music-mobile-vX.Y.Z-ios-unsigned.ipa`
- [ ] Release 成功后再更新并推送 `ios` 上的 `publish/version.json`
- [ ] 不推送 `v*`、`v*-xiaomi-*` 或 `macos-v*` tag
