# 文档索引

本目录是 `clsddy/lx-music-mobile` 这个 iOS 发行 fork 的开发、发布与迁移计划文档。上游/早期功能记录仍保留在仓库根目录的 `doc/`，不要在同步时混淆两者。

## 开发、发布与同步

- [development.md](development.md)：工作区、验证命令、生成物边界、变更边界与发布输入。
- [release-channels.md](release-channels.md)：iOS 无签名侧载发布政策、更新 feed 与发布 checklist。
- [upstream-sync.md](upstream-sync.md)：上游稳定 tag 同步、集成分支、版本/tag 规则与更新兼容性。

## 迁移与重构计划（待执行，按 Gate 实测）

- [rn-upgrade-audit.md](rn-upgrade-audit.md)：React Native 0.73 → 新架构升级审计；其中 RNN 路线仅作为“保留旧外壳”的 fallback，主线见 UI 2.0 计划。
- [ui-2.0-plan.md](ui-2.0-plan.md)：UI 2.0 重设计路线、P0 真实预览、U0-Core / U0-UI Gate、主题适配与导航迁移。
- [uninstall-recovery-plan.md](uninstall-recovery-plan.md)：Track B Lite 完整备份与恢复（`backup-lite-v1` 单文件、手动导出导入 + 每日一次简单自动快照、版本校验与回滚；加密/增量后置）。

## 平台调研

- [macos-spike.md](macos-spike.md)：macOS 可行性 Gate；当前尚未实现，不创建 `macos` 发布线。

## 其他

- `../doc/`：早期/上游功能记录（`download-options.md`、`update-media-controls.md`、`images/`）；其中部分内容偏 Android，作为历史/共享参考保留，不随本 fork 的流程文档合并。
