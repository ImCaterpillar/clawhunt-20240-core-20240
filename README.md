# ClawHunt #20240 — 微信小程序列表性能优化与异步竞态评测题包（B5 · 专家）

面向微信小程序 `Page`/`setData` 工程场景的性能优化与异步正确性评测题包。**100% 纯 Node.js 零第三方依赖 verifier**，内置自研微信小程序运行时沙箱（`Page`/`App` 生命周期、`setData` 路径更新 `'items[0].fav'`、视图快照、可控延迟/乱序 `wx.request` Mock），无需微信开发者工具即可离线稳定复现。

## 目录结构
- `TASK.md`：任务说明、修改边界与行为契约。
- `workspace/`：初始带真实病灶的小程序工程（`miniprogram/pages/catalog/`、`services/productApi.js`、`utils/format.js`、`utils/cache.js`、`project.config.json`）。
- `solution/reference.patch`：参考解（递增序号防乱序 + 合并单次 `setData` + 路径级收藏与回滚 + 分页锁）。
- `solution/alternative.patch`：第二独立正确实现（Token 引用比较 + 不同代码组织方式）。
- `verifier/wx_simulator.js`：零依赖小程序模拟器（CommonJS VM 沙箱、路径 setData、`wx.request` 拦截与手动 resolve/reject）。
- `verifier/run_all.js`：独立验收测试 7 组（T01 渲染批量预算、T02 搜索乱序覆盖、T03 下拉刷新与初始请求竞态、T04 路径级收藏与失败回滚、T05 分页并发与 hasMore、T06 空态/请求参数/网络异常 loading 复位与 formatPrice、T07 反作弊静态检查）。支持环境变量 `WORKSPACE_DIR`（默认 `../workspace`）。
- `verifier/mutants.js`：12 个作弊/残缺/回归变异体，验证全部拒绝（脚本退出码 0 表示 12/12 被拒）。
- `verifier/docker_verify.js` / `Dockerfile`（`node:20-alpine`）：容器内离线全链路验证。
- `evidence/clean_verify.log` 与 `evidence/*.png`：真实运行回执与结果图。

## 快速运行（本机只需 Node.js 18+）
```bash
# 1) 初始代码：预期失败，退出码 1（3/7 passed, REWARD 0.0）
node verifier/run_all.js

# 2) 在干净副本用 git 应用参考解/第二实现补丁并验证（退出码 0）
cp -r workspace /tmp/ws_ref
git -C /tmp/ws_ref apply --directory=. /path/to/solution/reference.patch   # 或在含 workspace/ 的上级目录执行 git apply -p1
WORKSPACE_DIR=/tmp/ws_ref node verifier/run_all.js

# 3) 变异体测试：12/12 被拒绝时退出码 0
node verifier/mutants.js /tmp/ws_ref
```

Docker 离线一键验证（内部已检查 initial 必挂、reference/alternative 必过、mutants 全拒）：
```bash
docker build -t clawhunt-20240-wx-verify .
docker run --rm --network none clawhunt-20240-wx-verify
```

## 验收标准对应关系
1. 完整题包：`TASK.md` + `workspace/` + `solution/reference.patch` + `solution/alternative.patch` + `verifier/` 齐全。
2. 独立启动与稳定复现：零 npm 依赖；本地 `node` 直接跑，或 `Dockerfile` 基于 `node:20-alpine` 断网运行。
3. 独立设计 verifier：7 项功能/性能/竞态/交互回归 + 正确性断言，覆盖 `setData` 次数与字节预算、乱序响应、乐观更新回滚、分页去重。
4. 反规避与多解兼容：初始代码不通过（reward 0）；12 个变异体全部拒绝；reference 与 alternative 两种不同正确实现均满分通过。
5. 来源与授权：全部代码由资深工程师为本评测任务原创构建，不含任何真实生产数据、个人隐私或有效凭证；采用 MIT 许可证（见 `LICENSE`），明确授权用于 AI 模型训练、评测、改写与二次分发。
