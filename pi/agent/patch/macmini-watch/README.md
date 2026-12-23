# macmini-watch

监测 macmini 是**开机**还是**关机 / 不可达**，状态一变立刻推飞书（手机也能收）。

## 为什么

macmini 是常驻算力机，长时间开机后会自己关机（2026-12-23 实测：`Previous shutdown cause: 3` +
`THRMTRIP#` = **过热保护触发**，不是软件重启）。关机期间它不响应任何任务，需要第一时间知道。

## 判断原理

本机 LaunchAgent 每 **60 秒**探一次，TCP 连 macmini 的 22 端口，两个目标任一可连即算在线：

- Tailscale IP `100.109.98.106`（任何网络都能连，主通道）
- 局域网 IP `192.168.1.103`（同网时备用；在别的网络会快速失败）

连续 2 次（约 1 分钟）失败 → 判定「关机或不可达」→ 通知；恢复在线 → 再发一条恢复通知。
状态文件记录「最后可达时间」，所以即便本机睡了一夜，醒来后通知里也能看出 macmini 大概什么时候掉的。

## 通知内容

- 关机 / 不可达：连续失败次数、探测明细、**最后可达时间**、排查提示（先去 Tailscale 看它是不是离线）。
- 恢复在线：离线约多久、最早失败时间、最后可达时间、**本次开机线索**（uptime / 最近开机时间 /
  有没有正常关机记录 / panic 报告文件名）。

通知链复用 `ghostty-watch` 的 `notify()`：飞书（主，bot 身份，手机+桌面）→ terminal-notifier →
桌面通知 → 声音兜底。

## 用法

```bash
python3 ~/.pi/agent/patch/macmini-watch/watch.py           # 跑一次检查（LaunchAgent 入口）
python3 ~/.pi/agent/patch/macmini-watch/watch.py status    # 当前状态（只读）
python3 ~/.pi/agent/patch/macmini-watch/watch.py test      # 发一条测试通知，验证推送链路
python3 ~/.pi/agent/patch/macmini-watch/watch.py log -n 30 # 最近日志
```

安装 / 重装 LaunchAgent：

```bash
~/.pi/agent/patch/macmini-watch/install.sh
```

卸载：

```bash
launchctl bootout gui/$(id -u)/com.xhq.macmini-watch
rm ~/Library/LaunchAgents/com.xhq.macmini-watch.plist
```

## 可调参数（`config.json`）

| 键 | 默认 | 含义 |
| --- | --- | --- |
| `targets` | Tailscale IP、局域网 IP 的 22 端口 | 探测目标，任一可连即在线 |
| `connect_timeout` | 4 秒 | 单个目标的 TCP 超时 |
| `fail_threshold` | 2 | 连续失败几次判定关机（× 60 秒 ≈ 确认延迟） |
| `gap_fast` | 300 秒 | 距上次检查超过这么久（本机睡过）时，首次失败按「差一次确认」算，避免唤醒瞬间 Wi-Fi 未就绪误报 |
| `renotify_hours` | 0 | 关机期间重复提醒间隔；0 = 只提醒一次 |

## 文件位置

- 脚本：`~/.pi/agent/patch/macmini-watch/{watch.py,config.json,install.sh,com.xhq.macmini-watch.plist}`
- 状态：`~/.pi/agent/state/macmini-watch.json`
- 日志：`~/.pi/agent/state/macmini-watch.log`（launchd 自身的 stdout/err 在同目录 `launchd-macmini-watch.{out,err}`）
- LaunchAgent：`~/Library/LaunchAgents/com.xhq.macmini-watch.plist`

## 已知边界

- **本机睡眠期间不探测**：LaunchAgent 在睡眠时不跑，唤醒后约 1 分钟内补报。想夜里也不漏，需要本机接电源并保持唤醒（或另找一台常开机器跑同一脚本）。
- **「关机」与「断网」不完全可分**：Tailscale 与局域网两条路都不通时统一报「关机或不可达」。若 macmini 开着但 Tailscale 掉线，通知会在 Tailscale 恢复前发出——按通知里的提示先去 Tailscale 后台看节点状态即可区分。
- 只判定「机器 / SSH 服务是否可达」，不判定负载或温度；温度 / 过热趋势要看 `pmset -g therm`。
