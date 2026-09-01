# Instagram Follower Exporter — MVP 实施计划

## 1. 文档范围与当前状态

本计划遵守仓库根目录的 `AGENTS.md`，用于指导下一阶段实施，不包含业务代码。

当前仓库状态（2026-08-31）：

- 项目尚未初始化为 Next.js 项目。
- 当前仅存在 `AGENTS.md` 和本计划文档。
- 不存在 `package.json`、Next.js 配置、TypeScript 配置或 Tailwind 配置。
- 不存在页面、API Route、`lib`、`components` 或 `types` 目录。
- 本阶段不初始化项目、不安装依赖、不调用 SocialCrawl。

固定技术方向：Next.js、App Router、TypeScript、Tailwind CSS、Vercel Serverless Functions。MVP 不增加数据库、登录、注册、Redis、Queue 或 Worker。

## 2. MVP 核心流程与边界

不可改变的流程：

```text
输入 Instagram handle
  → 前端 normalization
  → POST /api/instagram/profile
  → 服务端再次 normalization 与 validation
  → SocialCrawl Profile API（1 credit）
  → 展示真实 follower count 与预计 credits
  → 用户明确点击 Start Export
  → POST /api/instagram/export
  → SocialCrawl Followers API（5 credits/page）
  → next_cursor + has_more + maxPages 分页
  → 服务端聚合并生成 CSV
  → 浏览器下载 CSV
```

输入或查询 Profile 绝不能自动触发 Followers API。`POST /api/instagram/export` 只能由用户点击 Start Export 的事件调用，不能由 profile 请求成功后的 effect、预取或自动链式逻辑调用。

## 3. 首页结构

首页核心操作区首屏可见，用户无需登录或注册即可直接输入 Instagram username。

| 区块 | 作用 | 显示阶段 | 与流程的关系 |
| --- | --- | --- | --- |
| Hero / 标题区 | 用唯一主关键词 `ig follower export tool` 解释产品价值和用途 | 始终显示 | 引导用户开始查询 |
| Username 输入区 | 接受 username、`@username` 或 Instagram profile URL，并显示格式错误 | `idle`、出错后、完成后 | 发起 Profile 查询，不发起 export |
| Profile 信息区 | 显示 API 真实返回的头像、username、bio 等可用公开字段 | `profileReady` 之后 | 让用户确认目标账号 |
| Follower count | 显示 Profile API 返回的准确粉丝数 | `profileReady` 之后 | 成本估算的输入 |
| Estimated credits | 显示预计页数、followers credits、包含 profile 查询的预计总 credits及上限 | `profileReady` 之后 | 用户确认前的成本提示 |
| Start Export | 用户明确授权开始消耗 Followers API credits | 仅 `profileReady` | 唯一触发 export API 的 UI 操作 |
| 导出进度区 | 显示进行中状态、预计页数上限，完成后显示实际页数与实际 credits | `exporting`、完成或部分完成 | 解释分页状态和等待时间 |
| 导出结果区 | 显示导出条数、实际页数、完整/partial 状态和警告 | `exportSucceeded` / `exportPartial` | 汇总本次导出结果 |
| CSV Download | 下载本次响应生成的 CSV | 成功或部分成功且至少有可导出数据 | 流程终点 |
| Pricing / Credits | 解释 Profile 1 credit、Followers 5 credits/page，强调估算与实际可能不同 | 首页说明区，确认区重复摘要 | 提高成本透明度 |
| 免费试用入口 | 引导用户直接使用顶部工具；若未来有外部试用方案须明确后再链接 | 始终显示 | 不引入登录或注册 |
| FAQ | 围绕主关键词回答数据范围、private account、credits、partial export、CSV 等问题 | 页面下部 | SEO 与用户教育 |

所有核心 SEO 内容围绕唯一关键词 `ig follower export tool`，但不得写出 SocialCrawl 未提供的能力或字段。结构化数据优先考虑与页面可见 FAQ 一致的 `FAQPage`；实施时需确保内容与实际页面同步。

## 4. 输入 normalization 与 validation

前端 normalization 用于即时体验；服务端必须独立重复执行，不能信任浏览器输入。

计划支持：

1. 去除首尾空白。
2. 接受并移除一个或多个前导 `@`，最后得到纯 handle。
3. 对可识别的 `instagram.com/<handle>` URL 只提取 profile path 的首段，忽略 query/hash/trailing slash。
4. 拒绝空值、非 Instagram host 的 URL、明显属于帖子/reel 等非 profile URL，以及不符合 Instagram handle 规则的内容。
5. 最终传给 SocialCrawl 的 handle 不包含 `@`，并通过 `URLSearchParams`/`URL` 安全编码，绝不字符串拼接未编码输入。

具体 handle 长度和字符规则在 Phase 3 实现前需与 Instagram 当前规则或 SocialCrawl 文档核对；校验不得错误排除 SocialCrawl 支持的合法 handle。

## 5. API Route 设计

MVP 使用 **2 个 API Route**，保持 profile 查询与付费导出职责分离。

### 5.1 `POST /api/instagram/profile`

- 输入：JSON `{ "handle": string }`。
- 返回：应用自有的最小 JSON DTO，包括 normalized handle、真实 profile 公共字段、真实 `followersCount`、成本估算对象；错误使用统一安全错误结构。
- 职责：服务端 normalization、validation、读取 `SOCIALCRAWL_API_KEY`、调用 Profile API、校验 envelope、映射真实字段、计算估算值。
- SocialCrawl：调用 `GET https://www.socialcrawl.dev/v1/instagram/profile?handle={username}`。
- Credits：每次成功上游调用消耗 1 credit。
- Rate limit：需要。按来源对短时间重复查询做限制，同时避免在 Serverless 中把进程内 Map 当成全局可靠方案。Phase 3 优先使用 Vercel 可用的平台级限制；若没有可用能力，则实现明确的最小防滥用策略并记录其 Serverless 局限，不因此引入数据库/Redis。
- 用户确认：查询 profile 不需要 Start Export 确认；但它绝不能触发 Followers API。
- 缓存：默认不缓存用户查询响应，避免陈旧 follower count 和跨用户缓存；如后续添加短缓存必须明确成本/新鲜度权衡。

### 5.2 `POST /api/instagram/export`

- 输入：JSON `{ "handle": string }`。浏览器不提供可信的 `maxPages`；如未来接收期望值，服务端只能取 `min(requested, serverMaxPages)`。
- 返回：成功或 partial success 时返回 `text/csv` 文件；通过安全响应头返回实际导出条数、实际页数、实际 followers credits、是否 partial 和停止原因。失败时返回统一 JSON 错误。
- 职责：服务端 normalization、validation、读取服务端 `maxPages`、调用 followers 分页函数、聚合真实数据、生成 CSV、返回下载响应。
- SocialCrawl：调用 `GET https://www.socialcrawl.dev/v1/instagram/followers?handle={username}`，后续页追加上一页返回的原始 cursor。
- Credits：5 credits/实际请求页；累计优先使用响应 `credits_used` 的真实值，同时校验并保留按 5 credits/page 计算的预期值用于诊断，不把异常细节泄露给浏览器。
- Rate limit：必须比 profile route 更严格，因为它可消耗多页 credits；同样优先平台级限制，并限制并发/重复提交。
- 用户确认：必须。前端只在用户明确点击 Start Export 后调用。按钮在请求期间禁用，防止双击重复消耗。

不增加独立的 progress、CSV 或 status Route。MVP 无数据库，无法可靠保存跨请求导出任务状态；增加这些 Route 只会制造无持久状态的伪任务系统。

## 6. Profile 服务规划

建议在 `lib/instagram/profile.ts` 中实现服务层函数，由 Route 调用：

1. Route 读取请求体并调用共享 normalization/validation。
2. 仅服务端读取 `process.env.SOCIALCRAWL_API_KEY`；缺失时返回安全配置错误。
3. 使用统一 SocialCrawl client 设置 base URL、`x-api-key`、超时和错误解析。
4. 调用 Profile endpoint，绝不调用 Followers endpoint。
5. 先把上游 JSON 视为 `unknown`，校验 envelope 和实际字段后再映射。
6. Profile DTO 仅暴露 UI 所需的真实公共字段；不把完整上游响应、credits remaining 或内部错误原样透传。
7. 必须取得可验证的 follower count 才能进入 `profileReady`。缺失或非法时返回上游响应错误，不伪造为 0。
8. 使用 follower count 与明确标为估算值的 `ESTIMATED_FOLLOWERS_PAGE_SIZE` 计算预估；真实导出读取每页 `pagination.page_size`。

## 7. page size 与成本估算

SocialCrawl Followers API 的 page size 已在 2026-09-01 的单页 live validation 中观察到为 `50`。这只证明本次响应，不代表 API 永久固定，因此不得把估算值当作不变承诺。

当前实现使用经本次真实响应校准的代码常量 `ESTIMATED_FOLLOWERS_PAGE_SIZE = 50` 进行用户确认前的明确估算，不使用 `SOCIALCRAWL_FOLLOWERS_PAGE_SIZE` 环境变量，也不会为了估算提前调用 Followers API。真正导出时，每一页仍读取并记录响应的 `pagination.page_size`。

估算时：

```text
uncappedEstimatedPages = ceil(followers_count / ESTIMATED_FOLLOWERS_PAGE_SIZE)
estimatedPages = min(uncappedEstimatedPages, maxPages)
estimatedFollowersCredits = estimatedPages * 5
estimatedTotalCredits = 1 + estimatedFollowersCredits
estimateIsCapped = uncappedEstimatedPages > maxPages
```

说明：

- 总 credits 中的 `1` 是本次已执行的 Profile 查询成本。
- `estimatedFollowersCredits` 仅表示点击 Start Export 后预计额外消耗。
- `estimatedPages` 是估算值，不是承诺值；实际分页以 `has_more` 为准。
- 如果上游页面长度不稳定，UI 仍明确显示估算属性，完成后展示实际 page sizes。
- UI 必须把页数和 credits 标为 Estimated，并说明真实导出会使用每页响应的 `pagination.page_size` 和 `credits_used`。

## 8. Followers 分页服务

`fetchInstagramFollowers(handle, maxPages)` 计划放在：

`lib/instagram/followers.ts`

它是纯服务端服务层函数，不导出给 Client Component。计划行为：

1. `handle` 使用服务端 normalization/validation 后的值。
2. `maxPages` 由 export Route 从服务端配置读取并校验后传入，不直接信任请求值。
3. 初始化 `currentPage = 0`、`cursor = undefined`、空聚合数组和实际 credits 累计值。
4. 第一次请求不带 `cursor` 参数；不得发送空字符串 cursor。
5. 每轮请求前判断 `currentPage < maxPages`。
6. 请求成功后校验 envelope，聚合该页真实 followers，递增实际页数并累计响应中的 `credits_used`。
7. 若 `pagination.has_more === false`，立即以完整导出结束。
8. 若 `pagination.has_more === true`，必须取得有效 `pagination.next_cursor`；下一次请求原样使用该值。
9. 绝不生成、修改、解码、预测或用页码替代 cursor。
10. 若 `has_more` 为 true 但 cursor 缺失/无效，停止并返回安全的上游错误，不猜测下一页。
11. 达到 `maxPages` 且仍有更多数据时立即停止，返回 `partial: true`、`stopReason: "max_pages"`。
12. 返回聚合数据、pagesFetched、creditsUsed、partial、stopReason，以及 API 能可靠提供的其他必要元数据。

聚合时需考虑跨页重复项；只有在真实响应中存在稳定唯一键（例如真实 username 或 ID）时才可去重，并记录去重策略，不能凭空构造 ID。

## 9. `maxPages` 设计

权威上限计划使用仅服务端环境变量：

`INSTAGRAM_EXPORT_MAX_PAGES`

服务端在启动/请求边界把它解析为有限正整数。若配置缺失或非法，必须 fail closed，或使用代码中经产品明确批准的保守有限默认值；绝不能退化为无限分页。具体数值须由产品根据预算和 Vercel 时限在 Phase 3 前确认，本计划不擅自给出数字。

约束：

- 不使用 `NEXT_PUBLIC_` 前缀。
- 不把权威值交给浏览器决定。
- 即便未来请求体包含 `maxPages`，也不能超过服务器上限。
- 每次上游请求前检查限制，达到上限不再发请求。
- 若 API 仍有下一页，返回 partial success，而不是 HTTP 500。
- 前端显示导出条数和“已达到当前导出上限”的提示；最终文案在实现阶段确定。

## 10. CSV 生成计划

CSV 在服务端生成，建议放在 `lib/csv/generate-followers-csv.ts`，由 export Route 在分页完成后调用。Route 直接返回 CSV Blob/字节响应，浏览器只负责保存，不负责接触原始 API secret 或重新转换敏感上游结构。

候选列与规则：

| CSV 列 | 来源类别 | 规则 |
| --- | --- | --- |
| `username` | API 原始字段 | 仅当 followers response 真实存在并通过校验时写入 |
| `full_name` | API 原始字段 | 不存在则留空或从 schema 移除，不推测 |
| `followers_count` | API 原始字段 | 仅当每个 follower 对象真实提供时写入；不能拿目标 profile 的 follower count 填给每个 follower |
| `avatar_url` | API 原始字段 | 使用响应中的真实 avatar 字段映射；字段名须按真实响应确认 |
| `profile_url` | 可安全派生字段 | 仅在真实 `username` 存在时生成 `https://www.instagram.com/{encodedUsername}/` |

Phase 3 在取得真实响应 schema 后固定列映射。可选字段缺失时选择“空值”还是“移除整列”需保持一次导出内 schema 稳定，并在结果说明。生成器必须处理引号、逗号、换行、UTF-8 BOM（按兼容性决定）和 spreadsheet formula injection（以 `=`, `+`, `-`, `@` 等危险前缀开头的单元格）。文件名只使用已清理 handle 和安全时间戳。

## 11. Export Progress 规划

### MVP 可准确实现的进度

- `X`：分页函数完成后返回的 `pagesFetched`，是真实已请求页数。
- `Y`：`min(ceil(followers_count / ESTIMATED_FOLLOWERS_PAGE_SIZE), maxPages)`，始终明确标为估算。
- `maxPages` 会截断 Y，并单独标记 `estimateIsCapped`。
- 完整结束显示实际页数、导出条数与实际 credits。
- 达到上限显示 `exportPartial`，说明已导出 X 条且仍可能有更多。

单个普通 HTTP 响应在结束前无法向前端持续提供真实 `X`。因此简单 MVP 在请求进行中显示“不确定进度 + 预计最多 Y 页”，完成后再显示真实 `已拉取 X 页 / 预计 Y 页`；禁止用计时器伪造页数。

若产品后续要求实时逐页更新，可评估流式 NDJSON/SSE 响应，但必须同时解决 Vercel 流式时限、断线、CSV 最终交付和错误恢复。本 MVP 不新增 progress API、数据库或任务队列。

### Vercel 超时与大小风险

单次 Serverless 请求顺序拉取多页存在明确风险：

- 上游延迟叠加可能超过 Vercel function duration。
- 聚合大量 followers 和生成 CSV 会增加内存与响应体大小。
- 429 retry 和 5xx retry 会进一步延长请求。
- 客户端断线后服务器可能已产生部分 credits 消耗。

MVP 缓解方式：选择保守 `maxPages`、为单次上游请求设置超时、设置整体时间预算、限制 retry 次数、在接近时间预算时安全停止并按可用数据决定 partial 状态。Phase 3 必须结合实际 Vercel plan 限制和 SocialCrawl 延迟确定数值。若实际规模证明单请求不可行，再提出持久任务架构；本阶段及 MVP 不引入数据库、Redis、Queue 或 Worker。

## 12. 统一错误处理与 retry

服务层把上游 HTTP 状态、`success: false`、网络异常和 schema 异常映射为内部错误枚举；Route 返回稳定、安全、可本地化的应用错误码和通用消息，不透传 API key、stack trace、环境变量或私密上游配置。

| 情况 | 计划处理 | 是否 retry |
| --- | --- | --- |
| Invalid username | normalization/validation 后返回 400；不调用 SocialCrawl | 否 |
| Account not found | 映射为 404/`ACCOUNT_NOT_FOUND` | 否 |
| Private account | 映射为 403 或业务状态 `PRIVATE_ACCOUNT`，不继续 followers | 否 |
| SocialCrawl `success: false` | 结合安全可识别的上游 code/status 映射；未知情况为 502 | 视原因 |
| HTTP 429 | 返回/记录 `RATE_LIMITED`；解析合法 `Retry-After` | 有限次数，遵守 Retry-After、整体时间预算和 maxPages；不无限重试 |
| HTTP 503 / 5xx | 映射为暂时不可用 | 仅幂等 GET 有限次数指数退避并加入 jitter；受整体时间预算限制 |
| Credits insufficient | 映射为 `INSUFFICIENT_CREDITS`，提示服务当前无法完成 | 否 |
| Network/timeout | 映射为 `UPSTREAM_UNAVAILABLE` | 有限次数，受整体时间预算限制 |
| maxPages reached | 返回 CSV + partial 元数据 | 否；这是 partial success，不是服务器错误 |
| malformed envelope/cursor | 安全停止，返回 `UPSTREAM_INVALID_RESPONSE` | 默认否，绝不猜 cursor |

如果导出已成功消费若干页后发生上游错误，Phase 3 需要明确策略：优先返回带警告的 partial CSV（若数据完整可用且不会掩盖错误），并使用不同于 `max_pages` 的停止原因；不得把不完整结果标为完整成功。

## 13. 前端状态设计

使用显式状态机式联合状态，避免多个布尔值组合出非法 UI。

| 状态 | 进入条件 | 页面显示 | 用户可执行动作 |
| --- | --- | --- | --- |
| `idle` | 初始或重置 | Hero、输入框、说明内容 | 输入并查询 profile |
| `loadingProfile` | profile 请求已开始 | 输入禁用/加载提示，不显示 Start Export | 等待或取消后重试（若实现取消） |
| `profileReady` | profile 数据和合法成本估算已返回 | Profile、follower count、估算、Start Export | 确认目标并点击导出；修改 handle 会清空旧确认数据 |
| `exporting` | 用户点击 Start Export 且 export 请求进行中 | 预计最多页数、不确定进度、取消/等待说明；按钮禁用 | 等待；不得重复提交 |
| `exportSucceeded` | `has_more === false` 完整结束 | 实际页数、条数、credits、CSV 下载 | 下载、重新查询 |
| `exportPartial` | maxPages、时间预算或允许返回部分数据的中途错误 | partial 原因、实际页数/条数、CSV 下载（有数据时） | 下载部分 CSV、缩小范围或稍后重试 |
| `error` | validation、profile、export 或下载失败 | 安全且可操作的错误提示 | 修正输入、重试 profile 或重新确认 export |

新 handle 输入后必须清除旧 profile、旧估算和旧 CSV，防止用户对 A 账号确认后导出 B 账号。export 请求应绑定当前 normalized handle，并在响应回来时避免把过期响应渲染到新查询状态。

## 14. 推荐文件结构

由于项目尚未初始化，以下仅为 Phase 3 推荐结构，不在本阶段创建：

```text
app/
  api/
    instagram/
      profile/route.ts
      export/route.ts
  globals.css
  layout.tsx
  page.tsx
components/
  instagram-exporter.tsx
  profile-summary.tsx
  export-progress.tsx
  export-result.tsx
  faq.tsx
  credits-explainer.tsx
lib/
  instagram/
    normalize-handle.ts
    profile.ts
    followers.ts
  socialcrawl/
    client.ts
    errors.ts
  csv/
    generate-followers-csv.ts
  config.ts
types/
  instagram.ts
  socialcrawl.ts
docs/
  implementation-plan.md
AGENTS.md
.env.example
package.json
next.config.*
tsconfig.json
```

预计新增文件及职责：

- `app/page.tsx`：SEO 页面服务端壳与首页结构。
- `app/layout.tsx`：全局 metadata、字体和结构。
- `app/globals.css`：Tailwind 和全局样式。
- `app/api/instagram/profile/route.ts`：Profile 应用边界。
- `app/api/instagram/export/route.ts`：确认后的 export/CSV 应用边界。
- `components/instagram-exporter.tsx`：输入、显式状态和请求协调。
- `components/profile-summary.tsx`：Profile、follower count 和估算展示。
- `components/export-progress.tsx`：导出中及页数状态。
- `components/export-result.tsx`：完整/partial 结果和下载入口。
- `components/faq.tsx`：可见 FAQ 内容。
- `components/credits-explainer.tsx`：credits 规则及试用引导。
- `lib/instagram/normalize-handle.ts`：共享 normalization/validation。
- `lib/instagram/profile.ts`：Profile 服务函数。
- `lib/instagram/followers.ts`：`fetchInstagramFollowers(handle, maxPages)`。
- `lib/socialcrawl/client.ts`：仅服务端 API client、header、timeout、retry 基础逻辑。
- `lib/socialcrawl/errors.ts`：上游错误分类和安全映射。
- `lib/csv/generate-followers-csv.ts`：安全 CSV 生成。
- `lib/config.ts`：严格解析 server-only 环境配置。
- `types/instagram.ts`：应用内部 DTO 和 UI 状态类型。
- `types/socialcrawl.ts`：基于真实响应确认的最小上游类型/guards；未确认字段保持 unknown。
- `.env.example`：只列变量名和说明，不含真实 secret；不得创建 `.env.local`。
- Next.js/TypeScript/Tailwind 基础配置：项目初始化时生成并按实际版本调整。

预计修改文件：

- `package.json`：只加入初始化和必要的 lint/typecheck/build scripts、必要依赖。
- `AGENTS.md`：仅在发现新长期约束时补充，不为实现细节频繁改写。
- `docs/implementation-plan.md`：实施中记录经验证的 page size、真实响应字段与架构偏差。

组件数量可在保持职责清晰的前提下按实际复杂度合并，避免机械拆分。

## 15. Phase 3 实施顺序

1. 再次读取 `AGENTS.md` 和本计划，确认预算对应的 `maxPages`、真实 response 样例/文档，以及 Vercel plan 限制。
2. 初始化固定技术栈，检查生成的实际版本和配置。
3. 建立 server-only 配置解析、共享 handle normalization、SocialCrawl client 和安全错误模型。
4. 实现 Profile 服务与 profile Route，先用 fixture/mock 验证，不在测试中意外消耗 credits。
5. 实现页面输入、profile 状态和成本确认门禁。
6. 实现严格 cursor 分页、maxPages、retry、partial 结果和测试。
7. 实现真实字段映射与安全 CSV 生成。
8. 实现 export Route 与前端显式点击触发、结果下载。
9. 完成 SEO 可见内容、FAQ、metadata 和与页面一致的结构化数据。
10. 执行 lint、typecheck、测试和 production build；进行 secret/client bundle 检查及关键流程验收。

## 16. Phase 3 验收标准

Phase 3 完成后应满足：

1. 用户无需登录即可输入 Instagram username。
2. 前后端均可安全 normalization，支持去除 `@` 或 Instagram profile URL。
3. 只先查询 Profile API，绝不自动查询 followers。
4. 页面显示 Profile API 的真实 follower count。
5. 使用明确标识的估算页大小显示 estimated pages、followers credits 和 total credits；实际导出逐页读取真实 `pagination.page_size`。
6. 只有用户明确点击 Start Export 才调用 export Route。
7. 第一次 followers 请求不带 cursor，后续 cursor 只原样使用上一页 `next_cursor`。
8. `has_more === false` 立即停止；异常 pagination 不猜测。
9. 服务端 `maxPages` 强制生效，浏览器无法绕过。
10. 多页真实 followers 可聚合，并准确报告页数、条数和 credits。
11. 完整或 partial 数据可下载为安全、合法 CSV。
12. API key 只存在于服务端环境变量，不出现在客户端 bundle、URL、响应或日志。
13. Invalid username、not found、private account、429、5xx、credits insufficient、network error 和 export limit 均有正确状态。
14. 达到 maxPages 返回 partial success，而不是普通 500。
15. lint、typecheck、相关测试和 production build 全部通过。

## 17. 仍待确认事项

- SocialCrawl Followers API 是否长期固定 page size；本次只确认单页响应为 `50`。
- Private、not-found、insufficient-credit、429 与 5xx 的真实错误 envelope。
- 第二页及以后是否保持相同 item schema 和 page size，以及 cursor 连续分页的真实行为。
- 产品批准的 `INSTAGRAM_EXPORT_MAX_PAGES` 数值。
- Vercel 使用的 plan、function 最大执行时间和响应体限制。
- 可用的平台级 rate limit 能力；若没有，接受 MVP 的明确限制或另行授权基础设施。
- partial export 在非 maxPages 错误后的产品策略。

以上信息未确认前，可以继续使用类型安全边界和 fixture，但不能声称未知错误或多页行为已被真实 API 验证。

## 18. Live API validation（2026-09-01）

本次只对公开账号 `instagram` 执行 1 次 Profile 请求和 1 次 Followers 请求。服务端配置 `INSTAGRAM_EXPORT_MAX_PAGES=1`，没有请求第二页。

### Profile：VERIFIED AGAINST LIVE API

- 应用 Route：`POST /api/instagram/profile` 返回 200。
- 上游 envelope 顶层包含 `success`、`data`、`credits_used`、`credits_remaining`、`cached`、`endpoint`、`platform` 和 `request_id`；本次 Profile 响应没有 `pagination`。
- Profile 数据位于 `data.author`，同时存在 `data.computed`。
- `data.author` 实际字段包括 `username`、`display_name`、`avatar_url`、`bio`、`followers`、`following`、`posts_count`、`verified`、`private`、`url`，以及未对外映射的 `id`、`joined_at`、`likes_count`。本次 `author.url` 是外部网站地址，不是 Instagram profile URL，因此不映射为 `profileUrl`。
- 精确 follower count 路径为 `data.author.followers`。
- 私密标志路径为 `data.author.private`，实现已从未验证的 `is_private` 修正为 `private`。
- 本次 `credits_used` 为 `1`。应用只返回前端需要的映射结果，没有透传完整上游响应或 `credits_remaining`。

### Followers：VERIFIED AGAINST LIVE API

- 应用 Route：`POST /api/instagram/export` 返回 200 和 CSV。
- Followers 数据位于 `data.items[]`，每个已验证样例的公开账号数据位于 `data.items[].author`；实现不再接受未验证的扁平 item 假设。
- 抽样的 `data.items[].author` 字段包括 `username`、`display_name`、`avatar_url`、`followers`、`following`、`posts_count`、`verified`、`url`、`bio`、`id` 和 `likes_count`。
- 分页位于 envelope 的 `pagination`，本次包含 `next_cursor`、`has_more` 和 `page_size`。
- 本次 `pagination.page_size=50`、`pagination.has_more=true`，并存在字符串类型的 `pagination.next_cursor`。
- 本次 `credits_used` 为 `5`，Route 返回 `pagesFetched=1`、`followersExported=50`、`partial=true`、`stopReason=max_pages`。
- cursor 只验证了存在与类型；没有用它请求第二页。

### CSV mapping：VERIFIED AGAINST LIVE API

稳定列保持为：

```text
username,full_name,followers_count,profile_url,avatar_url,verified
```

- `username` ← `data.items[].author.username`
- `full_name` ← `data.items[].author.display_name`
- `followers_count` ← `data.items[].author.followers`，仅接受真实有限数值
- `profile_url` ← 根据真实 `data.items[].author.username` 安全派生 `https://www.instagram.com/{username}/`；`author.url` 可能是外部网站地址，不作为 Instagram profile URL
- `avatar_url` ← `data.items[].author.avatar_url`
- `verified` ← `data.items[].author.verified`

第一页实际生成 50 行 CSV：`username`、派生的 `profile_url`、`avatar_url` 和 `verified` 均有输出，`full_name` 有 6 行为空，`followers_count` 50 行全部为空。上游抽样 author 中虽然存在 `followers` 键，但本次没有产生可用的数值型 follower count；因此稳定列继续保留为空，不使用目标账号数据填充，也不把未知值强制转换或伪造。

### NOT VERIFIED AGAINST LIVE API

- Followers 第二页及后续 cursor 请求。
- Page size 是否在所有账号、缓存状态和后续页面上始终为 `50`。
- Private、not-found、insufficient-credit、429、503、其他 5xx 和 malformed envelope 的真实响应。
- 多页去重、非 `max_pages` 的中途 partial export，以及 Vercel 生产环境时限。

## 19. Phase 5 production security decisions

- Export requests now require Cloudflare Turnstile server validation before SocialCrawl configuration is read or `fetchInstagramFollowers` is called.
- Profile requests remain free of Turnstile friction.
- Turnstile tokens are cleared after use, export completion, export failure, timeout, expiration, and handle changes. A synchronous in-flight guard prevents duplicate export handlers.
- Production rate limiting is intentionally delegated to Cloudflare WAF Rate Limiting. Suggested starting thresholds are documented in `docs/deployment.md`; no process-local `Map`, Redis, database, or queue was added.
- Both API Routes return browser, CDN, and Vercel no-store headers. Cloudflare must also receive an explicit `/api/*` cache bypass rule.
- Vercel Web Analytics provides visitors and page views. Custom events are `profile_check`, `export_start`, `export_success`, `export_partial`, and `export_error`; event payloads exclude usernames and exported data.
- Production `SITE_URL` is required. A Vercel production build fails if it is missing or still uses a placeholder host.
- Dashboard work, DNS changes, production deployment, Search Console verification, and Bing verification remain manual and are NOT completed by repository code.
