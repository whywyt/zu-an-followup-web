# 足安随访 · 医院端 Web 工作台（GitHub Pages 版）

零构建的原生 HTML / CSS / ES Module 前端，托管在 GitHub Pages：

**https://whywyt.github.io/zu-an-followup-web/**

这是「B 方案」独立前端仓库：便于单独给前端同学权限、单独配置 Pages 与发布流程。
本仓库用**原生 Pages**（`main` 分支根目录 `/`，legacy 构建），无需 Actions 工作流；
`index.html` / `app.js` / `style.css` / `.nojekyll` 与 A 仓库 `web/`、本地 `backend/web/` 内容完全一致。
同源部署（非静态托管域名）下，登录页「后端地址」输入行与静态站点说明自动隐藏。

## 部署方式（四处前端，同一份代码）

| 方式 | 前端地址 | 后端地址怎么配 | 发布机制 |
|---|---|---|---|
| A 同源部署（推荐院内网） | 后端 StaticFiles 同源托管 `http://<host>:8765/` | **无需填写**（该行自动隐藏），所有请求走当前域名 | `python -m uvicorn app.main:app --port 8765` |
| A 仓库 Pages | `https://whywyt.github.io/foot-care-followup-/` | 登录页「后端地址」输入框，或 `?api=https://...` | `.github/workflows/pages.yml` 用 Actions 发布 `web/` |
| B 仓库 Pages（本仓库） | `https://whywyt.github.io/zu-an-followup-web/` | 同上 | 原生 Pages，source `main` + `/` |
| C 独立 Workers（Cloudflare） | `https://zu-an-followup-web.2249471196.workers.dev/` | 同上 | Workers 服务，生产 URL + 预览 `*-zu-an-followup-web.2249471196.workers.dev` |

> A 仓库之所以用 Actions：GitHub Pages 原生 source.path 只允许 `/` 或 `/docs`，传 `/web` 会 422，
> 而 `docs/` 已被训练文档占用。B 仓库前端就在根目录，直接用原生 Pages 即可。

`API_BASE` 优先级：`?api=` 查询参数 > `localStorage['za_api_base']` > 空（同源）。
仅在已知静态托管域名（`github.io` / `pages.dev` / `workers.dev`）且 `API_BASE` 为空时显示「后端地址」输入；
其余域名视为同源部署，自动隐藏该行与说明。输入框改动后会自动刷新并持久化到 localStorage；
清空即回到同源模式。
`apiUrl()` 对后端返回的绝对 URL 原样使用，相对路径则拼接 `API_BASE`。

## 后端要求（Pages 方式必读）

1. 后端必须与 Pages **同为 HTTPS**。Pages 是 HTTPS 站点，浏览器会拦截 `http://` 请求（mixed content）。
   院内部署请用 Nginx 反向代理 + 证书，见 `docs/PhaseA-网页部署步骤.md`。
   本地 `http://127.0.0.1:8765` 只能在浏览器手动放行「不安全内容」时用于调试，不是可用方案。
2. 允许跨域：`backend/app/main.py` 在 `APP_ENV=dev` 时 `CORS_ORIGINS=["*"]`；
   生产环境必须显式配置 `CORS_ORIGINS`（origin 只含协议 + 域名，不含路径），至少包含
   `https://whywyt.github.io`（同一条覆盖 A、B 两个 GitHub Pages 站点）与
   `https://zu-an-followup-web.2249471196.workers.dev`（Cloudflare Workers 站点），以及院内自定义域；
   否则跨域登录会被拒。
3. 无后端时页面能正常打开并显示登录页，但登录会提示「静态站点未配置后端」。

## 本地运行（方式 A）

```bash
cd zu-an-followup/backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8765
# 打开 http://127.0.0.1:8765/
```

演示账号：`doctor / doctor123`（医院医生）、`admin / admin123`；接口文档 `/docs`。

## 相对原同源版做的改动（仅 4 处）

- `index.html`：资源引用由 `/style.css`、`/app.js` 改为 `./style.css`、`./app.js`（适配项目站点子路径）；登录卡片增加「后端地址」输入。
- `app.js`：新增 `API_BASE` / `apiUrl()`，`api()` 与 `imgBlob()` 的请求经它拼接；未配置后端时给出明确提示；同源部署时自动隐藏「后端地址」行与静态站点说明。
- `style.css`：新增 `.api-base-row` 一行样式。
- `.nojekyll`：跳过 Jekyll 处理（本仓库 Pages source 为根目录，故放在仓库根）。

业务逻辑、接口路径、JWT 存储方式、样式与原版完全一致；`API_BASE` 为空时请求 URL 与改造前逐字相同。

## 代码同步约定

改前端时需同步三处：本地 `backend/web/`、A 仓库 `web/`、本仓库根目录。
三处代码文件保持一致，仅 README 因仓库布局不同。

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
