# Proxy Checker v6.7.9 — 上行测速不再被网页探针挡在门外

本版修复 `?up_min=` 订阅导出的假阴性：`usable=True`、ZCode 门禁通过的线路，因为 z.ai 网页
探针没过而**从未参与测速**，缺 `up_kbps` 后被导出过滤当成「没测过」丢掉。

## 背景（2026-12-28 生产实测）

生产仓库 14 条缺读数线路里 9 条属于这一类：`service_reachable` 是 `None` 或 `False`，
但 `api.z.ai` 与 `zcode.z.ai`（required_probes 门禁）都通、`usable=True`。
这些线路在 `?up_min=85` 下全部被排除，导出只剩约 15 条。

## 根因

成本闸门 `_uplink_cost_gate_ok` 把 `service_reachable is True` 当成测速的前置条件。
但 service 探针打的是 z.ai 网页（消费端站点），它与 zcode.z.ai 业务入口**会各自独立失败**：
ESA 边缘挑战页、代理侧拦截、单轮限速都只影响其中一个。真正决定一条线路对本档有没有用的
判据是 required_probes（zcode 门禁），网页通不通与它无关。

## 变更

- `_uplink_cost_gate_ok` 改为两层判据：档位声明了 `required_probes` 时**只认门禁**，
  门禁通过就测速、缺失或未通过记 `aux_gate_failed`；未声明门禁的档位仍按
  `service_reachable` 判定，行为逐字不变。
- 成本保护没有削弱：门禁不通过的线路仍然一个字节都不发（它本来也不可能 `usable`）。

## 测试

- `tools/test_uplink.py` 第 5 节改为三种情形：门禁通过但网页不通 → 仍然测速且不写「跳过」
  明细；门禁不通过 → 完全不搬 body、`reason=aux_gate_failed`；门禁探针缺失 → 按不通过处理。
- CI：分支 `codex/uplink-gate-followthrough`（`93fb818`）`tests` 工作流全绿
  （[run 52298640852](https://github.com/fujunchao/proxy-checker/actions/runs/52298640852)；
  上行回归 191/191，日志含 `PASS 门禁通过但网页不通 → 仍然测速（不产生假阴性）`）。
- 合并到 `main`（`93fb818`）后 `tests` 全绿（[run 52299657478]
  (https://github.com/fujunchao/proxy-checker/actions/runs/52299657478)）。

## 升级

- 版本为 `v6.7.9`；发布工作流生成 `linux/amd64` 与 `linux/arm64` 镜像并更新 `latest`。
- 无需迁移数据或配置；仓库快照、检测历史、自动配置格式均不变。
- 部署后第一轮巡检开始，之前缺 `up_kbps` 的可用线路会陆续补上读数；
  预期 `?up_min=85` 导出从约 15 条回升到 25–30 条（需下一轮 refresh 覆盖到对应线路）。

> 注意：`up_kbps` 有粘性——本轮测不到时沿用旧读数，所以缺少读数的历史条目只会被「新的测量」
> 补上，不会自动凭空生成。若某条线路在本轮被 refresh 跳过，读数要再等一轮。

## 回滚

- 镜像标签回退 `v6.7.8`；无数据回滚。
- 若只想止血不改镜像：把订阅链接里的 `up_min` 参数去掉即可恢复旧导出行为。