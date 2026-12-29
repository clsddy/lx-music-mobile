# macOS Feasibility Gate

macOS 尚未实现，不应先创建长期 `macos` 分支。先用一个短周期 spike 验证技术路线，避免把分支模型建立在不兼容的依赖上。

## Questions

1. 当前 React Native 版本能否与 `react-native-macos` 共存，还是需要不同主版本？
2. `react-native-navigation`、存储、下载、音频播放和自定义源在当前版本下是否有可用 macOS 实现？
3. SwiftAudioEx/AVPlayer、原生 FLAC、音效 DSP、Now Playing 中哪些可以复用，哪些必须新增 macOS 适配？
4. macOS 工程能否独立构建、签名和公证，而不破坏 iOS 工程？

## Success criteria

- 最小应用可在 macOS 启动并完成生产构建。
- 共享 JS 层无需复制一套，平台差异可通过模块边界隔离。
- 播放、列表、搜索、下载和导入配置至少完成可运行验证。
- 原生依赖冲突有明确解决方案，不以修改全局版本猜测通过。

## Branch decision

- 验证通过且依赖可共线：采用 `main` + 单一 `apple` 集成分支，目录按平台拆分，共享纯逻辑放公共模块，tag 按平台隔离。
- 依赖要求长期不同 RN 主版本：再建立独立 `macos` 分支，并把可共享的纯 C++/JS 模块下沉到 `main`。
- 验证失败：暂不新增长期分支，把结论记录在文档中。
