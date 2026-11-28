# 本地数据与统计规则

适用于 Windows 0.5.0 起及 macOS 版。个人资料、收藏、复习计划和学习记录保存在本机。Windows 应用数据目录为 `%APPDATA%\lingualoop`，macOS 为 `~/Library/Application Support/lingualoop`。

## 文件

| 文件 | 内容 |
| --- | --- |
| `library/<课程>/` | 视频、字幕、`segments.json`，以及记录进度、错题和收藏句子的 `progress.json` |
| `wordbook.json` | 单词本，短语收藏也保存在这里 |
| `sentences.json` | 收藏的句子，「复习」页的数据来源 |
| `learning-events.json` | 学习记录，统计页的数据来源 |
| `ai-config.json` | 在设置中填写的 DeepSeek API Key（系统加密） |
| `profile.json` | 用户名与头像 |
| `settings.json` | 播放与界面设置 |

读写这些文件的代码在 `electron/collection.cjs`（收藏、复习调度、学习记录）和 `electron/main.cjs`（应用设置）。

## 从旧版升级

- 单词本沿用原来的 `wordbook.json`，不需要迁移。
- 旧版收藏的句子保存在服务器，各课程的 `progress.json` 里另有一份副本。升级后首次启动时，应用用这些副本补建 `sentences.json`；只补建一次，之后以 `sentences.json` 为准。
- 服务器上的历史学习统计不会带入本地，统计从升级后重新累计。如需保留历史数据，可在原服务器停用前导出存档。
- 旧版的 `auth.json` 和 `learning-*.json` 待同步文件不再使用，可以手动删除。

## 复习调度

每个收藏的单词和句子都带有 `repetitions`、`intervalDays`、`ease`、`lapses`、`dueAt`、`lastResult`。

- 记起：间隔按 1、2、4、7、15、30、60、90 天逐级推进，`ease` 加 0.05（上限 3）。
- 忘记：间隔归零，`ease` 减 0.2（下限 1.3），`lapses` 加一，10 分钟后再次到期。
- 新收藏的条目立即到期。重复收藏同一条目保留原有的收藏时间和复习计划。

调度通过 `reviewItem({ kind, id, remembered })` 调用，同时写入一条学习记录。它目前还没有接入电脑界面，预留给重新设计后的复习流程。

## 统计口径

- 按北京时间自然日汇总，同一天同一项只计一次，重复练习不重复计数。
- 句子：电脑完成一次听写并答对即计一次，看过答案后拼写正确同样计入；仅跳过不计数。
- 单词与新认识单词：来自单词复习记录。电脑端目前没有单词复习入口，接入复习流程之前这两项保持为 0。
- 新认识单词按首次记起的日期计算，每个单词只计一次。
- 删除收藏不删除学习记录。
