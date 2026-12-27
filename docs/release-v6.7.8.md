# Proxy Checker v6.7.8 — 检测历史封顶不再拖死持续维护

本版修复 2026-12-18 起生产持续维护永久停摆的根因：`force` 模式仍在写检测历史，撞到 20 万条上限后把已经成功发布的批次改判为 `failed`，随后 `maintenance_paused=true` 让调度器永久跳过。

## 背景（2026-12-27 生产事故）

- 2026-12-18 01:03 起，154 生产 proxy-checker 的 `auto_data` 停在 `status=failed`、`maintenance_paused=true`、`error=检测历史达到 200000 条容量上限，请导出后显式清理`；`checked_data` 恰好 200000 行；`repo_data` 冻结在 revision 392143（57 条旧库）。`server.log` 只有一条 `maintenance failed`，此前 `revision=392143 added=8` 已成功发布。
- 停摆 9 天里下游 zcode2api 的代理池从 30–57 条跌到 3 条。2026-12-27 人工清空历史并重新保存自动配置后，13:05 恢复维护、13:25 自动导入 19 条（池 3→24），确认停摆完全由该缺陷造成。

## 根因

1. `execute_maintenance_run` 与 `execute_auto_run` 在 `detect_mode=force` 下仍每批 `append_checked_list`；而检测历史只在 `skip` 模式被读取。
2. `write_checked_list` 超过 200000 抛 `RepositoryError`；它发生在批次发布成功之后，整轮因此被记为 `failed`。
3. `finalize_auto_run` 在 continuous 模式下把 `failed` 置为 `maintenance_paused=true` + `next_run_at=None`，`scheduler_tick` 永久跳过，重启也不恢复。
4. 页面在 force 模式收到手动/自动结果时也经 `/api/checked/append` 写历史。

## 变更

### 一、检测历史只服务 `skip`

- 后端：持续维护与旧版自动任务只在 `detect_mode == 'skip'` 时写检测历史；`force` 不追加。`skip` 的读取/跳过语义不变。
- 前端：自动结果仅当本次 run 启动时的 `detect_mode === 'skip'` 时标记/上传（后端在 run 启动时把 `detect_mode` 写入 `state`，优先于当前配置）；手动检测仅当本次以 skip 语义启动（非“强制检测全部”）时写入；活动会话持久化 `record_history`，刷新恢复后保持原语义。
- 显式 `/api/checked/append`、`/api/checked/save` 与页面「清空检测记录」保持可用；`save` 超限仍拒绝。

### 二、超限降级（append 不再致命）

- `CHECKED_HISTORY_LIMIT = 200000`。`append_checked_list` 满额后只停止接收新条目，返回 `(merged, dropped)`；不抛错、不淘汰已有记录；`dropped>0` 时记录 `checked history full ...` 警告。
- 自动任务路径用 `record_checked_history` 包裹：任何历史写入异常只记 error，不再把已经完成/发布的批次改判为 failed。
- `/api/checked/append` 响应增加 `dropped` / `full`（`full` 表示历史已达上限；`ok`、`count` 兼容不变）。显式 `/api/checked/save` 超限仍返回拒绝（503）。

### 三、失败自动退避重试，不再永久 paused

- 连续失败退避 60 / 120 / 300 / 600 / 1800 秒（封顶 30 分钟）：`finalize_auto_run` 失败时 `consecutive_failures += 1`、`failure_retry_seconds = delay`、`maintenance_paused = False`、`next_run_at = now + delay`；状态仍为 `failed` 并保留 error，页面显示“自动上次失败 / 错误 / 下次执行”。
- 成功完成、用户主动停止、保存配置、手动“立即运行”都会清零失败计数；用户主动停止仍保持 `maintenance_paused=true`。
- 用户已点停止后的异常收尾（`execute_auto_run` 的 except）按 `stopped` 处理，保持在暂停态，不会被失败退避重新拉起。
- 启动迁移：`mark_interrupted_auto_runs` 会把旧版本遗留的 `failed + maintenance_paused` 且 `enabled` 的持续维护记录清 paused 并排一次 now+2 的重试（记录 warning）；`status=stopped` 的人工停止不动。

## 测试

- `tools/test_maintenance.py` 新增：force 不写历史、skip 仍写历史、历史满额时批次仍完成且只告警、失败退避/成功清零/调度可再次启动、人工停止仍暂停、停止后的异常收尾仍保持停止不重试、退避表封顶、启动恢复旧 failed+paused 且不恢复人工 stopped。
- `tools/test_performance_api.py` 新增：`/api/checked/append` 满额降级（`ok=true`、`count=上限`、`dropped`、`full`、保留已有记录、重复条目不算 dropped）；`/api/checked/save` 超限仍拒绝。
- `tools/test_frontend_pipeline.js` 新增：自动/手动结果在 force 下不写历史、skip 下仍上传、run 的 `detect_mode` 优先于当前配置、`shouldRecordChecked` 真值表、活动会话刷新恢复（skip / force / 旧存档缺字段回退）后仍按原语义写历史。
- 本地定向回归：Python 10 个测试文件全部通过（`test_maintenance` 36、`test_maintenance_pipeline` 17、`test_maintenance_api` 13、`test_discovery_fairness` 20、`test_performance_api` 19、`test_audit_backend` 17、`test_workspace` 10、`test_repo_policy` 130、`test_zai_profile` 91、`test_uplink` 192）；前端 7 个 JS 测试全部通过。

## 升级

- 版本为 `v6.7.8`；发布工作流生成 `linux/amd64` 与 `linux/arm64` 镜像并更新 `latest`。
- 无需迁移数据或配置；旧自动配置、检测历史、仓库快照格式均不变。
- 部署后：`force` 模式的 `checked_data` 不再增长；若旧状态仍是 `failed + maintenance_paused`，重启后会自动排一次重试。
- 回滚：镜像标签回退 `v6.7.7`；无需数据回滚。

## 未验证

- 生产 24h 长跑观察（维护持续运行、`checked_data` 在 force 下不增长、池子稳定）在发布后补记。
- 手动在页面切换 skip/force 的浏览器端到端点击由前端桩测试覆盖，未做真实浏览器点击。

## 发布验证记录

（发布与部署后补充）
