# v6.7.8：检测历史封顶不再拖死持续维护

## 背景（2026-12-27 生产事故）

2026-12-18 01:03 起，154 生产 proxy-checker 的持续维护永久停摆 9 天，下游 zcode2api 的代理池从 30–57 条跌到 3 条：

- `auto_data` 状态 `status=failed`、`maintenance_paused=true`、`error=检测历史达到 200000 条容量上限，请导出后显式清理`；
- `checked_data` 恰好 200000 行（4.97MB），`repo_data` 停在 revision 392143（57 条旧库）；
- `server.log` 只有一条 `maintenance failed ... error_type=RepositoryError`（12-18 01:03:04），前一行 `revision=392143 added=8` 已成功发布；此后再无任何 maintenance 日志；
- 生产配置 `detect_mode=force`、`maintenance_mode=continuous`；prx 容器健康、30 个来源轮转正常、`discovery_pending=13791`。

人工清空检测历史 + 保存完整自动配置后，13:05 起恢复运行，13:25 自动导入 19 条、池 3→24。说明停摆完全由这条软件缺陷造成。

## 根因

1. **`force` 模式仍每批写检测历史**：`execute_maintenance_run`（server.py:1690）与 `execute_auto_run`（1772）无条件 `append_checked_list(completed)`；而检测历史唯一用途是 `skip` 模式的“跳过已检测”（1606、1723-1728）。`force` 下它是只增不减的死重。
2. **上限抛错发生在发布之后**：`write_checked_list`（664-670）超过 200000 直接抛 `RepositoryError`。批次已经成功发布到仓库，却在收尾写历史时抛错，整轮被 `execute_auto_run` 记为 `failed`。
3. **failed 把持续维护永久锁死**：`finalize_auto_run`（1479-1481）只在 `continuous` 模式下把 `failed` 置 `maintenance_paused=true`、`next_run_at=None`；`scheduler_tick`（2007）见 paused 永远跳过。没有重试、没有告警；重启也不清除（`maintenance_paused` 持久化）。
4. **前端同样会写**：`force` 下页面收到自动/手动检测结果仍 `markCheckedBatch` + `syncCheckedToServer`（app.js:590-593、1455-1457），经 `/api/checked/append` 继续增长历史。
5. 次生问题：`/api/checked/append` 在满额后 500/503；页面重试不会成功；即便不抛错，新条目也永远写不进去。

## 目标 / 非目标

- 目标：`force` 模式不再增长检测历史；`skip` 模式保留既有语义；历史满额后自动任务不再失败；失败后自动退避重试而非永久暂停；旧版本遗留的“failed+paused”状态升级后能自行恢复。
- 非目标：不把检测历史改成自动淘汰（不改变 `skip` 已有记录）；不改仓库/订阅格式；不改检测、选批、发布策略；不引入新依赖。

## 设计

### 1. 检测历史只服务 `skip`：写入边界

- `server.py`：`execute_maintenance_run`（continuous）与 `execute_auto_run`（legacy）只在 `config["detect_mode"] == "skip"` 时写历史；`force` 完全不追加。读取逻辑不变（仍只在 `skip` 时读）。
- `app.js`：
  - 手动检测完成（`poll` 的 `res.finished`）：仅当本次以 skip 语义启动（`!options.force && detectMode === 'skip'`）才 `markCheckedBatch` + `saveCheckedLocal` + `syncCheckedToServer`；
  - 自动结果实时流（`processAutoRealtimeResults`）：仅当本次 run 启动时的 `detect_mode === 'skip'` 才标记/上传。run 启动时把 `detect_mode` 写入 `state.detect_mode`，前端优先使用它，避免保存配置切换模式瞬间旧 run 尾页结果被按新配置误判；旧状态缺失时回退 `config.detect_mode`；
  - 手动检测把“本次是否写历史”随活动会话持久化（`record_history`），刷新恢复后仍按原语义；旧存档无该字段时按旧行为跟随当前检测模式；
  - 纯逻辑抽成 `shouldRecordChecked(force, mode)`，便于单测。
- 显式 `/api/checked/append`、`/api/checked/save`、页面「清空检测记录」保留：它们仍可手工维护历史；`save` 超限仍拒绝。
- 语义说明：切到 `skip` 后，历史里没有的线路会被重新检测一次（这就是“已检测”缓存的含义）。历史本来就不是审计日志。

### 2. 超限降级（append）

- 新常量 `CHECKED_HISTORY_LIMIT = 200000`。
- `write_checked_list`：显式覆盖写入仍严格拒绝超限（`RepositoryError`，`/api/checked/save` 原样返回 503）。
- `append_checked_list` 改为返回 `(merged, dropped)`：按到达顺序去重追加，已满则只接收能放下的新条目，其余计入 `dropped`；**不抛错、不淘汰已有记录**（不偷偷改变 `skip` 已有条目语义）。
- `dropped>0` 时 `log.warning("checked history full workspace=... limit=... dropped=... count=...")`；`/api/checked/append` 响应增加 `dropped` / `full` 字段（`full` 表示合并后历史已达上限，与本次是否丢弃无关；原 `ok`/`count` 不变，旧调用方兼容）。
- 自动任务路径用 `record_checked_history(token, proxies)` 包裹：`append` 任何异常只 `log.error`，绝不把已经完成/发布的批次改判为 failed。

### 3. 失败自动退避重试（不再永久 paused）

- 退避表 `AUTO_FAILURE_RETRY_SECONDS = (60, 120, 300, 600, 1800)`；`auto_failure_retry_seconds(n)` 取第 n 项，封顶 30 分钟。
- `finalize_auto_run`（continuous）：
  - `failed`：`consecutive_failures += 1`，`failure_retry_seconds = delay`，`maintenance_paused = False`，`next_run_at = now + delay`（`enabled` 为真时）；状态仍标 `failed` + `error`，页面显示“自动上次失败 / 错误 / 下次执行”。
  - `completed`：`consecutive_failures=0`、`failure_retry_seconds=0`；后续 next_delay 逻辑保持原样。
  - 用户主动 `stopped`：仍置 `maintenance_paused=True`、`next_run_at=None`（人工停止语义不变），并清空失败计数。
  - 其它（如配置代次变化后的收尾）：沿用原有 `next_delay` 分支。
- `save_auto_config`、手动 `run-now`（`start_auto_run(reason != 'schedule')`）清空失败计数；调度触发的重试保留计数以升级退避。
- 用户已经点了“停止”后发生的异常收尾（`execute_auto_run` 的 except）按 `stopped` 处理：停在 `maintenance_paused=true`，不会被失败退避重新拉起；`failed` 分支只用于非用户停止的失败。
- 启动迁移 `recover_failed_pause(record)`：`mark_interrupted_auto_runs()` 中对“`enabled` + continuous + `maintenance_paused` + `status=='failed'` + 不在运行”的旧记录清 paused 并排 `now+2` 的下一次执行，同时记录 warning；`status=='stopped'` 的人工停止不受影响。
- 不自动暂停：持续性错误也会每 30 分钟重试并更新 error / last_summary，页面可见；不会再有“静默停摆 9 天”。

### 4. 兼容性与回滚

- 旧自动配置无需迁移；新增状态字段缺失时按 0 / 未设置处理。
- 检测历史文件格式不变；超限时保留原有 200000 行。
- 回滚：降回 v6.7.7 即可；无需数据迁移。若旧版本再次触发上限，可按 2026-12-27 方式清空历史恢复。

## 测试

- `tools/test_maintenance.py`：force 不写历史 / skip 写历史；历史满额时批次仍完成且只降级告警（monkeypatch 小上限）；失败退避不暂停 + 连续失败递增 + 成功清零 + scheduler 能取到；启动恢复旧 failed+paused 而不恢复人工 stopped。
- `tools/test_performance_api.py`：`/api/checked/append` 超限返回 `ok=true`、`count=上限`、`dropped>0`、`full=true`，已有记录不回退；`/api/checked/save` 超限仍拒绝且不改文件。
- `tools/test_frontend_pipeline.js`：自动结果在 `detect_mode=force` 不进入 checked/不上传；`skip` 仍标记并按增量上传；`shouldRecordChecked` 真值表；手动 force/skip 标记路径。
- 远端 CI（`.github/workflows/ci.yml`，含 Docker 冒烟双模式）作为验收门槛；本地仅做语法/定向验证。

## 验收（部署后 24h）

- prx：`maintenance end` 持续出现、无 `maintenance failed`；`checked_data` 在 `force` 模式下不再增长（或仅页面切 skip 时增长）；`repo_count`、`repo_added` 正常。
- 下游 zcode2api：15 分钟自动导入周期持续 `completed`、`added>0`；池子稳定在 30+。
- 下线/回滚：镜像标签回退 `v6.7.7`。
