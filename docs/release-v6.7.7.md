# Proxy Checker v6.7.7 — 代理探测强制 IPv4、复测攒批、结构化源接入维护

本版针对「导入到 zcode 容器的代理越来越少」做三处供给侧修正：把**仪器**修准（强制 IPv4 解析）、把**机时**用满（复测攒批）、把**货源**扩大（结构化源接入持续维护）。

## 背景

2026-12-12 生产核查发现导入链路的三个独立损耗（下游探针契约漂移由 zcode2api-plus v2.15.3-go 单独修复，不在本版范围）：

1. **上行测速有 40% 的线路根本测不到**：仓库 53 条里 21 条 `up_error=SOCKS握手失败`，只有 19 条有读数。订阅侧 `?up_min=85` 只能按「没测过」丢弃这些线路——可它们到 `zcode.z.ai` 明明通。
2. **复测批次的白扔机时**：仓库实际只有 45–53 条，复测 338 批/天、平均每批 12 条却占 **9.6h 墙钟（47% 维护机时）**，只换来 10.5% 的检测条数。批次墙钟不由条数决定（200 条与 12 条都在单线硬超时的量级上），所以拿整批去测十几条是纯浪费。
3. **货源只轮转了 22 个纯文本源**，另外 11 个结构化源（proxifly 单次 5000 条、geonode 500 条等）只在旧「全部来源」模式里用，不参与持续发现。

## 变更

### 一、代理探测强制 IPv4（`PROXY_IPRESOLVE`，默认 4）

- 新增 `PROXY_CURL_OPTIONS`：默认 `{CurlOpt.IPRESOLVE: CurlIpResolve.V4}`，注入到**所有经代理的请求**（服务探针、api、附加探针、协议探测、ip 探测、上行测速），异步走会话级 `AsyncSession(curl_options=...)`，同步走每请求 `curl_options=...`。
- 根因：`socks5://` 是 **curl 本地解析**目标域名，优先取 AAAA 记录，再让代理去 CONNECT 一个 IPv6 字面量；绝大多数免费 socks5/socks4 代理不支持 IPv6 目标，于是回 SOCKS 错误码（curl 97）。这不是线路质量，却会被记成「SOCKS握手失败」，直接把健康线路判死。
- 2026-12-12 生产实测（52 条仓库线路、每种组合交错执行 2 次以抵消抖动）：

  | 目标 | 默认解析 | 强制 IPv4 |
  | --- | --- | --- |
  | `speed.cloudflare.com/__up`（上行测速） | 25% 成功 | **46%** |
  | `api.z.ai/` | 24% 成功 | **55%** |
  | `zcode.z.ai/api/v1/client/configs` | 56% 成功 | 51%（该域名只有 IPv4 记录，差异是噪声） |

- 回滚：`PROXY_IPRESOLVE=any`（不干预）或 `=6`（强制 IPv6）。

### 二、上行失败区分「端点不可达」与「读数不足」

- `_finalize_uplink` 新增 `reason_kind`：一个字节都没写出去且有连接层错误 ⇒ `endpoint_unreachable`，`up_error` 记为 **`测速端点不可达`**；有过写入但算不出稳态 ⇒ `rate_insufficient`，保持原有错误串。
- 这样「代理屏蔽 cloudflare」不再看起来像「线路只能跑 0KB/s」，排查时能一眼分清是仪器问题还是线路问题。

### 三、复测攒批（`refresh_min_due`，默认 0＝旧行为）

- `choose_batch` 新增攒批闸：到期项不足 `refresh_min_due` 时先让位给发现，攒够再一批打完。
- 两个防饿死安全阀：① 最老到期项已等 ≥ 2×区间 ⇒ 强制复测；② 发现队列为空（无事可做）⇒ 立即复测。
- 生产建议值：仓库规模 45–53 条、`refresh_seconds=900` 时设 `25`（≈每 4–5 分钟攒一批 25 条，把 338 批/天 压到约 100 批/天，释放约 6 小时/天给发现）；仓库更大时按「一个批次能装下多少」等比放大即可。
- 配置项经 `normalize_auto_config` 归一（0–100），旧存档不写就是 0，行为逐字不变。

### 四、结构化源接入持续维护

- `fetch_proxies` 新增 `maintenance_sources()` / `maintenance_source_ids()`：维护轮转从「所有 `parser=plain`」改为「可用来源」，接入 8 个只用 HTTP + JSON/正则就能解析的结构化源：`proxifly`、`spysme_http`、`spysme_socks`、`proxyscrape_http`、`proxyscrape_socks5`、`geonode`、`my_proxy`、`hidemn`。覆盖 **30/33**。
- 新增 `_fetch_structured_for_maintenance()`：复用「全部来源」模式各自的解析器，统一收敛成代理串（与纯文本路径同形），同样受 50000 候选上限约束，并检查停止信号。
- 三个源明确排除（`MAINTENANCE_EXCLUDED_SOURCE_IDS`），仍在旧模式/手动「全部来源」可用：`proxynova`（IP 藏在 JS 里，须起 Node 进程解码，违反维护路径「不调浏览器/Node」的既定约束）、`checkerproxy`（接口 410 Gone，已下线）、`freeproxy`（页面结构变更，解析器返回 0 条）。
- 页面「来源覆盖」文案同步改为「结构化源需 HTTP 直取；需 Node/已下线的源仍在"全部来源"里」。

## 测试

- `tools/test_discovery_fairness.py` 新增 6 例：攒批让位、攒够开批、staleness 强制复测、发现空闲立即复测、`refresh_min_due=0` 保持旧行为、维护源覆盖结构化源且排除三项。
- 容器内全量回归：`test_maintenance` 29/29、`test_maintenance_pipeline` 17/17、`test_discovery_fairness` 20/20、`test_uplink` 182/182（跳过 2）、`test_repo_policy` 130/130、`test_zai_profile` 91/91、`test_workspace` 10/10（跳过 1）。
- `test_maintenance_api` / `test_audit_backend` 各有 2 例在**容器环境下**失败（`import server` 子进程超 10s）；用**未改动的基线副本**跑同样两条，失败完全一致，判定为环境既有问题，与本次改动无关（CI 在 Ubuntu 上历来通过）。

## 升级

- 版本为 `v6.7.7`；发布工作流生成 `linux/amd64` 与 `linux/arm64` 镜像并更新 `latest`。
- 无需迁移仓库数据。新配置项 `refresh_min_due` 默认 0（旧行为），生产要生效需显式设置（见下方部署记录）。
- `PROXY_IPRESOLVE` 默认已生效，无需配置；如需回滚设 `any`。

## 未验证

- 强制 IPv4 对「代理侧只提供 IPv6 出口」的极少数线路可能有副作用；当前池子全是 IPv4 落地，实测未见。
- 结构化源在维护路径的长跑稳定性（首轮体检：proxifly 2.1s/5000 条、geonode 1.1s/500 条、hidemn 2.2s/64 条，均远低于 20s 期限）。
