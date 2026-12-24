# Moodist 氛围声景

Moodist 是一款面向 Nimi Desktop 与 Hosted Web 的专注与冥想白噪音混音器。你可以自由叠加 80+ 内置环境音效并单独调节音量与柔和律动，配合番茄钟、心流计时器、倒计时、呼吸练习、待办清单与记事本，使用 **Nimi AI 声景导演** 将自然语言场景一键转化为多轨环境混音，按需生成定制循环环境音效层，并将常用声景保存到你的 Nimi PC。

## 快速上手

1. 打开 Moodist 即可直接开始混音播放——访客预览模式无需登录。点击任意声音卡片（或点击底部工具栏的 **Play a mix**）即可立即体验，并在 **Your mixes** 中命名保存本地预设。
2. 打开底部工具栏菜单并选择 **AI Soundscape Director**（或按快捷键 `Shift + A`），输入你想要的氛围、场景或任务，例如：`“深夜东京旧书店写代码，外面下着细雨”`。仅在未连接状态下触发 AI 或 Nimi PC 保存动作时才会按需打开 Nimi Center；取消连接不会影响当前播放与本地预设。
3. 实时预览生成的声景组合与专注建议，点击 **Apply Mix** 即可一键设置对应轨道音量并立即播放。
4. 可选功能：切换到 **Custom Layer** 标签页，通过可选的 `sfx` 槽位调用 Nimi Runtime 生成定制可循环的环境音效层，并与内置轨道同步叠放。未配置 `sfx` 不会阻塞正常混音或 AI 声景导演。
5. 在 **Your mixes** 或 **AI Director** 中打开 **Nimi PC Soundscapes**，显式保存当前混音或重新加载存储在 Nimi PC 上的声景预设。

## 模型与配置

所有 AI 路由与凭据均由 Nimi PC 上的 Nimi Center 统一管理，Moodist 不会要求输入第三方 API 密钥。

- **AI 声景导演（`director`，使用 AI 混音时必需）：** 根据自然语言氛围、场景或任务生成包含 Moodist 内置音效 ID、音量配比与专注节奏建议的结构化混音方案。
- **定制环境音效层（`sfx`，可选）：** 通过 Nimi Runtime（`audio.sound_effect.generate`）生成可循环的定制氛围音效，并以独立音轨条与内置声音协同播放。

## 数据与存储说明

- **访客预览（浏览器本地存储）：** 当前声音选择、本地命名预设（**Your mixes**）、笔记、待办与偏好均保存在浏览器 `localStorage` 中，无需登录或连接 Nimi PC 即可完整使用。
- **Nimi PC 声景保存（显式保存）：** 仅当你主动点击 **Save to Nimi PC** 时，才会将声景写入已连接 Nimi 账号下的 Runtime 托管存储（`scope.client.storage`）。
- **严格的访客隔离：** 访客本地预设在登录或连接 Nimi PC 时绝不会自动上传或静默合并到个人库。
- **短断与退出/撤权边界：** 短暂断开连接时仅中止进行中的 AI 任务，当前播放、本地预设与已加载声景保持不变；退出登录或撤销授权时，进行中的 AI 任务会立即取消，已缓存的 Nimi PC 声景与会话定制音轨会立即清理，浏览器本地预设仍完整保留。

## 已知限制

- **浏览器自动播放策略：** 浏览器要求首次播放音频前由用户主动点击；点击 **Apply Mix** 或任意播放按钮即可自动解锁播放。
- **Desktop 与 Web 存储分区独立：** Nimi Desktop（`managed-web`）与 Hosted Web（`web`）使用独立的 Runtime 存储分区；如需跨端复制单个混音，可使用内置分享链接。
- **可选定制音效层：** 生成定制音效层需要在 Nimi Center 中为可选的 `sfx` 槽位配置支持 `audio.sound_effect.generate` 的模型。

## 帮助与源码

- Nimi 适配仓库：https://github.com/nimiplatform/moodist
- 上游 Moodist 项目（MIT）：https://github.com/remvze/moodist
- 问题反馈与支持：[Nimi Issues](https://github.com/nimiplatform/nimi/issues)
