# 足安随访 · 医院端 Web 工作台（GitHub Pages 版）

零构建的原生 HTML / CSS / ES Module 前端，托管在 GitHub Pages：

**https://whywyt.github.io/zu-an-followup-web/**

这是「B 方案」独立前端仓库：便于单独给前端同学权限、单独配置 Pages 与发布流程。
同源部署版（不动 API 基址）仍在 `whywyt/foot-care-followup-` 仓库的 `web/` 目录。

## 两种部署方式

| 方式 | 前端地址 | 后端地址 | 后端地址怎么配 |
|---|---|---|---|
| A 同源部署（推荐院内网） | 后端 StaticFiles 同源托管 `http://<host>:8765/` | 同一域名 | **留空**，所有请求走当前域名 |
| B GitHub Pages（本仓库） | `https://whywyt.github.io/zu-an-followup-web/` | 自建 FastAPI 服务 | 登录页「后端地址」输入框，或 `?api=https://...` |

B 方式下 `API_BASE` 优先级：`?api=` 查询参数 > `localStorage['za_api_base']` > 空（同源）。
登录页输入框改动后会自动刷新并持久化到 localStorage；清空即回到同源模式。
`apiUrl()` 对后端返回的绝对 URL 原样使用，相对路径则拼接 `API_BASE`。

## 后端要求（B 方式必读）

1. 后端必须与 Pages **同为 HTTPS**。Pages 是 HTTPS 站点，浏览器会拦截 `http://` 请求（mixed content）。
   院内部署请用 Nginx 反向代理 + 证书，见 `docs/PhaseA-网页部署步骤.md`。
   本地 `http://127.0.0.1:8765` 只能在浏览器手动放行「不安全内容」时用于调试，不是可用方案。
2. 允许跨域：`backend/app/main.py` 在 `APP_ENV=dev` 时 `CORS_ORIGINS=["*"]`；
   生产环境必须显式配置 `CORS_ORIGINS`，加入 `https://whywyt.github.io`，否则跨域登录会被拒。
3. 无后端时页面能正常打开并显示登录页，但登录会提示「静态站点未配置后端」。

## 本地运行（方式 A）

```bash
cd zu-an-followup/backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8765
# 打开 http://127.0.0.1:8765/
```

演示账号：`doctor / doctor123`（医院医生）、`admin / admin123`；接口文档 `/docs`。

## 相对同源版做的改动（仅 4 处）

- `index.html`：资源引用由 `/style.css`、`/app.js` 改为 `./style.css`、`./app.js`（适配项目站点子路径）；登录卡片增加「后端地址」输入。
- `app.js`：新增 `API_BASE` / `apiUrl()`，`api()` 与 `imgBlob()` 的请求经它拼接；未配置后端时给出明确提示。
- `style.css`：新增 `.api-base-row` 一行样式。
- `.nojekyll`：跳过 Jekyll 处理。

业务逻辑、接口路径、JWT 存储方式、样式与同源版完全一致。

## 功能清单

随访列表 / 详情、新建随访（图片上传与分割结果查看）、愈合趋势、历史随访批量导入（CSV、预演、幂等）、审计日志、Wagner 分级确认、报告查看；按角色收口写操作入口（后端同样做 RBAC）。

## 口径红线

- 未完成面积标定（`CM2_PER_PIXEL` 为空）时，面积结果为**无量纲相对量，不可换算 cm²**；导入器对 cm² 列会拒绝。
- 分级结果是规则链（Wagner + 趋势）输出，不是 AI 看图判级；`degraded` 状态下为 heuristic 兜底，仅用于链路与界面验证。
- 本系统为辅助决策参考，不替代医师判断。

## 文件

| 文件 | 说明 |
|---|---|
| `index.html` | 页面骨架、登录卡片、导航 |
| `app.js` | 全部交互与接口调用（原生 ES Module） |
| `style.css` | 零构建样式 |
| `.nojekyll` | GitHub Pages 跳过 Jekyll |
