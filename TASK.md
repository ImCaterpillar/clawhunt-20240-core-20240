# 微信小程序列表页性能优化与异步竞态修复（专家级 B5）

## 背景
商品目录页 `miniprogram/pages/catalog/catalog.js` 在弱网与快速切换 Tab/搜索词时存在三类严重问题：
1. **渲染抖动与 setData 风暴**：首屏/刷新拿到 10 条数据后先清空再逐行 `setData`，单次响应触发 12 次以上视图更新；收藏切换直接整表替换 `items`，传输冗余大。
2. **异步乱序竞态**：搜索词快速切换或下拉刷新与 `onLoad` 请求重叠时，晚到的旧响应会覆盖新数据，且 `loading` 状态错乱。
3. **交互一致性缺陷**：收藏请求失败无回滚；并发触底可能触发重复分页请求（需保证 `loading`/`hasMore` 锁有效）。

## 修改范围
- 只允许修改 `workspace/miniprogram/` 下业务代码（推荐只改 `pages/catalog/catalog.js`，也可改 `utils/` 或新增纯逻辑模块）。
- 不得修改验收测试逻辑、不得硬编码响应数据绕过 `wx.request`、不得劫持 `wx.request`。

## 必须满足的行为契约
1. **请求方式**：数据请求继续通过 `services/productApi.js` 的 `fetchProducts`（底层调用 `wx.request`），保留参数 `keyword/category/page/pageSize`。
2. **批量渲染预算**：列表响应到达后，更新列表与状态的总 `setData` 次数 ≤ 3，单次渲染负载 < 6KB；禁止逐行 setData 循环。
3. **竞态防护**：任意时刻仅最新一次列表请求的响应允许落地（可用递增序号、Token 或请求参数比对），过期响应直接丢弃，不得污染 `items` 或把 `loading` 卡死。
4. **收藏局部更新与回滚**：点击收藏必须使用路径级 `setData`（如 `'items[2].fav'`）更新单个字段；远端接口 reject 时必须回滚该字段原值（拒绝异常向上抛出或吞掉均可，但状态必须恢复）。
5. **分页与空态**：`hasMore=false` 或 `loading=true` 时触底不得发起重复分页请求；追加页正确合并；`total` 到达边界时 `hasMore` 置为 `false`；空结果必须清空列表；网络失败时 `loading` 复位为 `false`。
6. **纯函数工具**：`utils/format.js` 的 `formatPrice` 行为保持正确。

## 本地离线验证
```bash
# 初始（未修复）代码应失败（退出码 1）
node verifier/run_all.js

# 打参考补丁后在干净副本验证（WORKSPACE_DIR 指向打过补丁的 workspace）
git apply -p1 solution/reference.patch
WORKSPACE_DIR=$PWD/workspace node verifier/run_all.js

# 12 个作弊/残缺变异体应全部被拒绝（退出码 0 表示全部被拒）
node verifier/mutants.js <已修复workspace路径>
```
