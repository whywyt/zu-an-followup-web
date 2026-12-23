/* 足安随访 Web 工作台 · 零构建原生 ES Module
   同源部署（uvicorn / Nginx）：API_BASE 为空，所有请求走当前域名。
   GitHub Pages 静态托管：在登录页填后端地址，或用 ?api=https://... 指定。
   JWT 存 localStorage；图片通过 fetch(blob) 加载，避免把令牌放进 URL。 */
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// 后端基址优先级：URL 查询参数 ?api= > localStorage > 同源（空串）
const _qpApi = new URLSearchParams(location.search).get('api');
if (_qpApi) localStorage.setItem('za_api_base', _qpApi);
const API_BASE = (localStorage.getItem('za_api_base') || '').replace(/\/+$/, '');
const apiUrl = (p) => (/^https?:\/\//i.test(p) ? p : API_BASE + p);

// 已知纯静态托管域名：仅这些域名保留「后端地址」输入，同源部署时自动隐藏该行与说明
const STATIC_HOST = /(^|\.)github\.io$|(^|\.)pages\.dev$|(^|\.)workers\.dev$/i;
if (!API_BASE && !STATIC_HOST.test(location.hostname)) {
  const $apiBaseRow = $('#api-base-row');
  const $hintPages = $('#hint-pages');
  if ($apiBaseRow) $apiBaseRow.classList.add('hidden');
  if ($hintPages) $hintPages.classList.add('hidden');
}

const S = { token: localStorage.getItem('za_token') || '', user: null, meta: null, view: 'list' };

async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (S.token) headers['Authorization'] = `Bearer ${S.token}`;
  const res = await fetch(apiUrl(path), { ...opts, headers });
  let data = null;
  try { data = await res.json(); } catch { data = {}; }
  if (!res.ok) {
    // 422 逐行校验清单的 detail 是对象（{message, errors}），保留原结构供导入面板渲染
    const d = data.detail;
    const msg = (d && typeof d === 'object') ? (d.message || JSON.stringify(d)) : (d || `HTTP ${res.status}`);
    const err = new Error(msg);
    err.detail = d; err.status = res.status;
    throw err;
  }
  return data;
}
async function imgBlob(url) {
  const res = await fetch(apiUrl(url), { headers: { Authorization: `Bearer ${S.token}` } });
  if (!res.ok) return '';
  return URL.createObjectURL(await res.blob());
}
function alertBox(msg) {
  const el = $('#alert');
  el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(alertBox._t); alertBox._t = setTimeout(() => el.classList.add('hidden'), 6000);
}
function tag(text, cls = 'gray') { return `<span class="tag ${cls}">${esc(text)}</span>`; }
function fmt(t) { return t ? String(t).replace('T', ' ').slice(0, 16) : '—'; }

/* ---------------- 登录 ---------------- */
// 后端地址设置：仅静态托管（GitHub Pages）时需要填写；同源部署留空即可
const $apiBase = $('#api-base');
if ($apiBase) {
  $apiBase.value = API_BASE;
  $apiBase.addEventListener('change', () => {
    const v = $apiBase.value.trim().replace(/\/+$/, '');
    if (v) localStorage.setItem('za_api_base', v); else localStorage.removeItem('za_api_base');
    const u = new URL(location.href); u.searchParams.delete('api');
    location.href = u.toString();
  });
}
$('#btn-login').onclick = async () => {
  $('#login-err').textContent = '';
  try {
    const d = await api('/api/v1/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: $('#u').value.trim(), password: $('#p').value })
    });
    S.token = d.access_token; S.user = d.user;
    localStorage.setItem('za_token', S.token);
    await boot();
  } catch (e) {
    const noBackend = !API_BASE && STATIC_HOST.test(location.hostname);
    $('#login-err').textContent = noBackend
      ? '静态站点未配置后端：请在上方填写后端 HTTPS 地址后再登录。'
      : e.message;
  }
};
$('#p').addEventListener('keydown', e => { if (e.key === 'Enter') $('#btn-login').click(); });
$('#btn-logout').onclick = () => {
  localStorage.removeItem('za_token'); S.token = ''; S.user = null;
  $('#app').classList.add('hidden'); $('#login').classList.remove('hidden');
};

async function boot() {
  try {
    S.user = await api('/api/v1/me');
    S.meta = await api('/api/v1/meta');
  } catch { $('#login').classList.remove('hidden'); $('#app').classList.add('hidden'); return; }
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#who-name').textContent = `${S.user.display_name || S.user.username}（${S.user.role}）`;
  const m = S.meta;
  $('#meta-line').textContent = `推理引擎 ${m.inference_engine} · ${m.cm2_calibrated ? '已标定' : '未标定 cm²'} · ${m.database}`;
  if (m.degraded) $('#alert').textContent =
    '⚠ 当前为 heuristic 兜底推理（无可用模型），输出结果标记为非 AI 生成，仅用于链路与界面验证，不构成模型证据。';
  $('#alert').classList.toggle('hidden', !m.degraded);
  // 历史导入是写操作：仅医生/管理员可见入口（后端同样做 RBAC，前端只是收口）
  $('#nav-import').classList.toggle('hidden', !['community_doctor', 'hospital_doctor', 'admin'].includes(S.user.role));
  switchView('list');
}

/* ---------------- 视图切换 ---------------- */
$$('.nav').forEach(b => b.onclick = () => switchView(b.dataset.view));
function switchView(v) {
  S.view = v;
  $$('.nav').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  $$('.view').forEach(s => s.classList.add('hidden'));
  $(`#view-${v}`).classList.remove('hidden');
  const fn = { list: renderList, new: renderNew, trend: renderTrend,
               import: renderImport, audit: renderAudit }[v];
  if (fn) fn();
}

/* ---------------- 随访列表 ---------------- */
async function renderList() {
  const el = $('#view-list');
  el.innerHTML = '<div class="spin">加载中…</div>';
  try {
    const rows = await api('/api/v1/visits');
    el.innerHTML = `
      <div class="page-head"><h2>随访列表</h2><div class="sub">共 ${rows.length} 条 · 点击编号查看影像与分级详情</div></div>
      <div class="grid3" style="margin-bottom:16px">
        <div class="kpi"><div class="n">${rows.length}</div><div class="l">累计随访记录</div></div>
        <div class="kpi"><div class="n">${new Set(rows.map(r => r.wound_id)).size}</div><div class="l">在管伤口部位</div></div>
        <div class="kpi"><div class="n">${S.meta.degraded ? '兜底' : esc(S.meta.inference_engine)}</div><div class="l">当前推理引擎</div></div>
      </div>
      <div class="card"><table><thead><tr>
        <th>编号</th><th>时间</th><th>患者</th><th>部位</th><th>引擎</th><th>相对面积</th>
        <th>Wagner</th><th>状态</th><th>来源</th></tr></thead><tbody>
        ${rows.length ? rows.map(r => `<tr>
          <td><span class="link" data-id="${r.id}">#${r.id}</span></td>
          <td>${esc(fmt(r.visited_at))}</td><td>ZA-${String(r.patient_id).padStart(4, '0')}</td>
          <td>#${r.wound_id}</td>
          <td>${tag(r.engine || '—', r.engine === 'heuristic' ? 'orange' : 'blue')}</td>
          <td>${r.area_ratio != null ? r.area_ratio.toFixed(4) : '—'}</td>
          <td>${r.final_grade != null ? tag(`${r.final_grade} 级（已确认）`, 'green') : (r.wagner_grade != null ? tag(`${r.wagner_grade} 级（建议）`, 'orange') : '—')}</td>
          <td>${tag(r.status, r.status === 'confirmed' ? 'green' : 'gray')}</td>
          <td>${esc(r.source)}</td></tr>`).join('') :
          '<tr><td colspan="9" style="text-align:center;color:var(--muted);padding:30px">暂无随访记录，去「新建随访」上传第一张照片</td></tr>'}
        </tbody></table></div>
      <div class="notice">面积结果为<b>无量纲相对面积</b>（像素面积 / 图像面积）；系统未完成物理面积标定，不可换算 cm²。分级由可解释规则链给出，需医院医生确认后方为最终结论。</div>`;
    el.querySelectorAll('.link').forEach(a => a.onclick = () => showDetail(+a.dataset.id));
  } catch (e) { el.innerHTML = `<div class="notice">加载失败：${esc(e.message)}</div>`; }
}

/* ---------------- 详情 ---------------- */
async function showDetail(id) {
  switchView('detail');
  const el = $('#view-detail');
  el.innerHTML = '<div class="spin">加载中…</div>';
  try {
    const d = await api(`/api/v1/visits/${id}`);
    const seg = d.segments[0] || null, img = d.images[0] || null, g = d.grade;
    let orig = '', mask = '';
    if (img) orig = await imgBlob(img.file_url);
    if (seg) mask = await imgBlob(seg.mask_url);
    const canConfirm = ['hospital_doctor', 'admin'].includes(S.user.role);
    const report = await api(`/api/v1/visits/${id}/report`).catch(() => null);

    el.innerHTML = `
      <div class="page-head"><h2>随访 #${id} 详情</h2>
        <div class="sub"><span class="link" id="back">← 返回列表</span></div></div>
      <div class="grid2">
        <div>
          <div class="card"><h3>创面影像与分割掩膜</h3>
            ${orig ? `<div class="imgbox"><img src="${orig}" alt="创面原图"/>
              ${mask ? `<img class="mask" id="maskimg" src="${mask}" alt="掩膜"/>` : ''}
              <div class="badge">${esc(seg ? seg.engine : '无分割结果')}${seg && !seg.is_ai_generated ? ' · 非 AI 生成' : ''}</div></div>
              <div class="overlay-tools"><label><input type="checkbox" id="toggle-mask" checked/> 显示掩膜叠加</label>
              <span>掩膜透明度 45%</span></div>` : '<div class="notice">无影像</div>'}
          </div>
          <div class="card"><h3>分割与面积</h3>
            <div class="kv">
              <div class="k">推理引擎</div><div>${esc(seg ? seg.engine : '—')} ${seg && !seg.is_ai_generated ? tag('兜底，非模型输出', 'orange') : ''}</div>
              <div class="k">模型版本</div><div>${esc(seg ? seg.model_version : '—')}</div>
              <div class="k">置信度</div><div>${seg ? seg.confidence.toFixed(3) : '—'}</div>
              <div class="k">像素面积</div><div>${seg ? seg.pixel_area.toLocaleString() : '—'} px</div>
              <div class="k">相对面积</div><div><b>${seg ? seg.area_ratio.toFixed(6) : '—'}</b>（无量纲）</div>
              <div class="k">图像尺寸</div><div>${img ? `${img.width} × ${img.height}` : '—'}</div>
              <div class="k">SHA256</div><div style="word-break:break-all;font-size:11px">${esc(img ? img.sha256 : '—')}</div>
            </div>
            <div class="notice" style="margin-top:12px">未完成物理面积标定，不输出 cm²；趋势判定基于相对面积变化率。</div>
          </div>
        </div>
        <div>
          <div class="card"><h3>Wagner 分级 · 可解释规则链</h3>
            ${g ? `<div style="margin-bottom:14px">
                ${tag(`规则链建议 ${g.wagner_grade} 级`, 'orange')}
                ${g.final_grade != null ? tag(`医师确认 ${g.final_grade} 级`, 'green') : tag('待医师确认', 'gray')}
              </div>
              <ul class="trace">${g.rule_trace.map(t => `<li class="${t.result === 'hit' ? 'hit' : ''}">
                <b>步骤 ${t.step} · ${esc(t.check)}</b> <span class="s">[${t.result === 'hit' ? '命中' : '未命中'}]</span>
                <div class="s">${esc(t.reason)}</div></li>`).join('')}</ul>
              <div class="notice" style="margin-top:10px">分级依据为结构化临床字段的规则推理，<b>并非 AI 从图像直接判断</b>；医师可覆盖。</div>`
              : '<div class="notice">暂无分级记录</div>'}
          </div>
          ${canConfirm && g ? `<div class="card"><h3>医师确认 / 覆盖</h3>
            <div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap">
              <label class="f" style="flex:1">最终分级<select id="final-grade">
                ${[0,1,2,3,4,5].map(n => `<option value="${n}" ${g.final_grade === n ? 'selected' : ''}>${n} 级</option>`).join('')}
              </select></label>
              <label class="f" style="flex:2">备注<input id="grade-note" placeholder="选填"/></label>
              <button class="btn warn" id="btn-confirm">确认分级</button>
            </div></div>` : ''}
          <div class="card"><h3>趋势与报告</h3>
            <div class="kv"><div class="k">本次趋势</div><div>${d.trend.length ? d.trend.map(t => tag(`${t.label_cn}${t.delta_ratio != null ? ` (${(t.delta_ratio*100).toFixed(1)}%)` : ''}`, t.label === 'worsened' ? 'red' : t.label === 'improved' ? 'green' : 'gray')).join(' ') : tag('数据不足', 'gray')}</div>
              <div class="k">标定状态</div><div>${tag(d.cm2_calibrated ? '已标定' : '未标定（不输出 cm²）', d.cm2_calibrated ? 'green' : 'orange')}</div>
              <div class="k">引擎降级</div><div>${tag(d.degraded ? '是（兜底结果）' : '否', d.degraded ? 'orange' : 'green')}</div>
            </div>
            ${report ? `<details style="margin-top:12px"><summary class="link">查看结构化报告 JSON</summary>
              <pre style="font-size:11px;overflow:auto;background:#FAFCFB;padding:10px;border-radius:6px">${esc(JSON.stringify(report.content, null, 2))}</pre></details>` : ''}
            <div class="notice" style="margin-top:10px">${esc(d.disclaimer)}</div>
          </div>
        </div>
      </div>`;
    $('#back').onclick = () => switchView('list');
    const tm = $('#toggle-mask'), mi = $('#maskimg');
    if (tm && mi) tm.onchange = () => mi.style.display = tm.checked ? 'block' : 'none';
    const bc = $('#btn-confirm');
    if (bc) bc.onclick = async () => {
      try {
        await api(`/api/v1/grades/${g.id}/confirm`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ final_grade: +$('#final-grade').value, note: $('#grade-note').value })
        });
        alertBox('分级已确认并写入审计日志'); showDetail(id);
      } catch (e) { alertBox(`确认失败：${e.message}`); }
    };
  } catch (e) { el.innerHTML = `<div class="notice">加载失败：${esc(e.message)}</div>`; }
}

/* ---------------- 新建随访 ---------------- */
async function renderNew() {
  const el = $('#view-new');
  let patients = [], wounds = [];
  try {
    patients = await api('/api/v1/patients');
    // 伤口列表接口未单独提供，用随访列表与建档接口配合；此处按患者查已有部位
    wounds = await api('/api/v1/wounds').catch(() => []);
  } catch (e) { /* 患者角色仅能看自己档案，忽略 */ }
  el.innerHTML = `
    <div class="page-head"><h2>新建随访</h2><div class="sub">上传一张创面照片，自动跑通分割 → 分级 → 趋势 → 报告</div></div>
    <div class="grid2">
      <div class="card"><h3>上传信息</h3>
        <div style="display:grid;gap:12px">
          <label class="f">患者档案<select id="f-patient">${patients.map(p => `<option value="${p.id}">${esc(p.alias)}</option>`).join('')}</select></label>
          <label class="f">伤口部位 ID<input id="f-wound" type="number" value="1" min="1"/></label>
          <label class="f">创面照片（手机原图，勿裁剪/美颜）<input id="f-file" type="file" accept="image/*"/></label>
          <label class="f">随访时间（留空为当前）<input id="f-time" placeholder="2026-12-21T10:00:00"/></label>
          <label class="f">备注<textarea id="f-note" rows="2"></textarea></label>
        </div>
      </div>
      <div class="card"><h3>结构化临床字段（Wagner 规则链输入）</h3>
        <div style="display:grid;gap:12px">
          <label class="f">是否存在开放性溃疡<select id="c-ulcer"><option value="true">是</option><option value="false">否</option></select></label>
          <label class="f">深度<select id="c-depth">
            <option value="shallow">浅表（shallow）</option><option value="deep">深部，累及肌腱/骨/关节囊</option>
            <option value="bone_joint">深达骨/关节</option><option value="none">无</option></select></label>
          <label class="f">感染<select id="c-infection">
            <option value="none">无</option><option value="superficial">浅表感染（不单独升级）</option>
            <option value="deep_abscess">深部脓肿</option><option value="osteomyelitis">骨髓炎</option>
            <option value="septic_arthritis">关节脓毒症</option></select></label>
          <label class="f">缺血<select id="c-ischemia"><option value="none">无</option><option value="moderate">中度</option><option value="severe">重度</option></select></label>
          <label class="f">坏疽<select id="c-necrosis"><option value="none">无</option><option value="dry">干性坏疽</option><option value="wet">湿性坏疽</option></select></label>
        </div>
        <div class="notice" style="margin-top:12px">分级由这些结构化字段经规则链推理得出，<b>不是 AI 看图像直接判级</b>；单纯浅表感染不单独升级为 3 级。</div>
      </div>
    </div>
    <button class="btn warn" id="btn-upload" style="margin-top:6px;padding:11px 26px">上传并运行闭环</button>
    <div id="upload-result" style="margin-top:16px"></div>`;
  $('#btn-upload').onclick = async () => {
    const f = $('#f-file').files[0];
    if (!f) { alertBox('请先选择创面照片'); return; }
    const fd = new FormData();
    fd.append('patient_id', $('#f-patient').value);
    fd.append('wound_id', $('#f-wound').value);
    fd.append('file', f);
    fd.append('note', $('#f-note').value);
    fd.append('visited_at', $('#f-time').value);
    fd.append('source', 'web');
    fd.append('clinical', JSON.stringify({
      ulcer_present: $('#c-ulcer').value === 'true',
      depth: $('#c-depth').value, infection: $('#c-infection').value,
      ischemia: $('#c-ischemia').value, necrosis: $('#c-necrosis').value
    }));
    const btn = $('#btn-upload'); btn.disabled = true; btn.textContent = '处理中…';
    try {
      const d = await api('/api/v1/visits', { method: 'POST', body: fd });
      $('#upload-result').innerHTML = `<div class="card"><h3>闭环完成</h3><div class="kv">
        <div class="k">随访编号</div><div><span class="link" id="go-detail">#${d.visit_id}</span></div>
        <div class="k">推理引擎</div><div>${esc(d.engine)} ${d.degraded ? tag('兜底降级', 'orange') : ''}</div>
        <div class="k">相对面积</div><div>${d.area_ratio}</div>
        <div class="k">Wagner 建议</div><div>${d.wagner_grade} 级（待医师确认）</div></div></div>`;
      $('#go-detail').onclick = () => showDetail(d.visit_id);
      alertBox('上传成功，闭环已跑通');
    } catch (e) { $('#upload-result').innerHTML = `<div class="notice">失败：${esc(e.message)}</div>`; }
    btn.disabled = false; btn.textContent = '上传并运行闭环';
  };
}

/* ---------------- 趋势 ---------------- */
async function renderTrend() {
  const el = $('#view-trend');
  el.innerHTML = '<div class="spin">加载中…</div>';
  try {
    const d = await api('/api/v1/wounds/1/trend');
    const pts = d.points, vals = pts.map(p => p.area_ratio);
    const max = Math.max(...vals, 0.000001), min = Math.min(...vals, 0);
    const W = 900, H = 220, P = 34;
    const xy = (i, v) => [P + i * (W - 2 * P) / Math.max(1, pts.length - 1),
                          H - P - (v - min) / Math.max(1e-9, max - min) * (H - 2 * P)];
    const line = pts.map((p, i) => xy(i, p.area_ratio).join(',')).join(' ');
    const dots = pts.map((p, i) => `<circle cx="${xy(i, p.area_ratio)[0]}" cy="${xy(i, p.area_ratio)[1]}" r="5"
      fill="${p.label === 'worsened' ? '#C0392B' : p.label === 'improved' ? '#1E7A5A' : '#2E7D74'}"/>`).join('');
    el.innerHTML = `
      <div class="page-head"><h2>相对面积趋势 · 部位 #1</h2>
        <div class="sub">阈值：≤ ${(d.thresholds.improvement*100).toFixed(0)}% 改善 / ≥ +${(d.thresholds.worsening*100).toFixed(0)}% 恶化 / 至少 ${d.min_records} 次记录</div></div>
      <div class="card"><h3>面积变化序列（无量纲）</h3>
        <svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
          ${[0,1,2,3,4].map(k => `<line x1="${P}" y1="${P + k*(H-2*P)/4}" x2="${W-P}" y2="${P + k*(H-2*P)/4}" stroke="#E3EBE9"/>`).join('')}
          ${pts.length > 1 ? `<polyline points="${line}" fill="none" stroke="#2E7D74" stroke-width="2.5"/>` : ''}
          ${dots}
        </svg>
        <div class="legend"><span><i style="background:#1E7A5A"></i>改善</span><span><i style="background:#2E7D74"></i>稳定/数据不足</span><span><i style="background:#C0392B"></i>恶化</span>
          <span style="margin-left:auto">${esc(d.unit)}</span></div>
      </div>
      <div class="card"><table><thead><tr><th>序号</th><th>随访</th><th>相对面积</th><th>变化率</th><th>判定</th></tr></thead><tbody>
        ${pts.map((p, i) => `<tr><td>${i+1}</td><td><span class="link" data-id="${p.visit_id}">#${p.visit_id}</span></td>
          <td>${p.area_ratio.toFixed(6)}</td><td>${p.delta_ratio != null ? (p.delta_ratio*100).toFixed(1)+'%' : '—'}</td>
          <td>${tag(p.label_cn, p.label === 'worsened' ? 'red' : p.label === 'improved' ? 'green' : 'gray')}</td></tr>`).join('') ||
          '<tr><td colspan="5" style="text-align:center;color:var(--muted)">暂无数据</td></tr>'}
      </tbody></table></div>`;
    el.querySelectorAll('.link').forEach(a => a.onclick = () => showDetail(+a.dataset.id));
  } catch (e) { el.innerHTML = `<div class="notice">加载失败：${esc(e.message)}</div>`; }
}

/* ---------------- 历史随访台账导入 ----------------
   流程被刻意设计为「预演 → 通过 → 二次确认 → 正式导入」：
   预演与正式导入共用后端同一套校验，任何参数变动都重置预演状态，防止误写库。 */
const IMP = { template: null, file: null, dryOk: false, lastPlan: 0 };

function impButtons() {
  const a = $('#imp-apply'), d = $('#imp-dry');
  if (a) a.disabled = !IMP.dryOk;
  if (d) d.disabled = false;
}
function impReset() {
  IMP.dryOk = false; IMP.lastPlan = 0;
  $('#imp-result').innerHTML = '';
  impButtons();
}
function impDownloadTemplate() {
  if (!IMP.template) return;
  // 加 UTF-8 BOM，Excel 直接打开中文表头不乱码
  const blob = new Blob(['\ufeff' + IMP.template.csv_template], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = '历史随访导入模板.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function renderImport() {
  const el = $('#view-import');
  el.innerHTML = '<div class="spin">加载中…</div>';
  let tpl;
  try { tpl = await api('/api/v1/imports/visits/template'); }
  catch (e) { el.innerHTML = `<div class="notice">加载模板失败：${esc(e.message)}</div>`; return; }
  IMP.template = tpl; IMP.file = null; IMP.dryOk = false; IMP.lastPlan = 0;
  const cols = tpl.columns || [];
  el.innerHTML = `
    <div class="page-head"><h2>历史随访台账导入</h2>
      <div class="sub">把院方既有台账灌入，补齐趋势纵向基线 · 无影像、不跑推理、不生成 AI 报告</div></div>
    <div class="grid3" style="margin-bottom:16px">
      <div class="kpi"><div class="n">${tpl.max_rows_per_batch}</div><div class="l">单次导入上限（行）</div></div>
      <div class="kpi"><div class="n">${esc((tpl.required || []).join(' / '))}</div><div class="l">必填列</div></div>
      <div class="kpi"><div class="n">无量纲</div><div class="l">面积口径（未标定，不输出 cm²）</div></div>
    </div>
    <div class="grid2">
      <div class="card"><h3>① 上传台账 CSV</h3>
        <label class="f">CSV 文件（${esc(tpl.encoding)}）<input id="imp-file" type="file" accept=".csv,text/csv"/></label>
        <div id="imp-fileinfo" class="fileinfo">未选择文件</div>
        <div class="opt-row">
          <label><input type="checkbox" id="imp-cp"/> 档案不存在时自动建档</label>
          <label><input type="checkbox" id="imp-cw"/> 部位不存在时自动登记</label>
        </div>
        <div class="btn-row">
          <button class="btn" id="imp-dry">预演校验（不写库）</button>
          <button class="btn warn" id="imp-apply" disabled>确认导入</button>
        </div>
        <div class="notice">
          正式导入前必须先<b>预演通过</b>；任一行不合法则整批不落库。<br/>
          口径红线：只接 0~1 的 <b>area_ratio</b>，CSV 含 cm² 相关列会被直接拒绝；
          历史数据不创建影像/掩膜、不调用推理引擎、不生成 AI 报告，仅参与趋势。
        </div>
      </div>
      <div class="card"><h3>字段说明与模板</h3>
        <div class="btn-row"><button class="btn" id="imp-tpl">下载 CSV 模板</button></div>
        <div class="scrollbox"><table><thead><tr>
          <th>字段</th><th>名称</th><th>必填</th><th>示例</th></tr></thead><tbody>
          ${cols.map(c => `<tr><td><code>${esc(c.key)}</code></td><td>${esc(c.label)}</td>
            <td>${c.required ? tag('必填', 'orange') : tag('选填', 'gray')}</td>
            <td>${esc(c.example || '—')}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="notice" style="margin-top:12px">${esc(tpl.boundary)}</div>
      </div>
    </div>
    <div id="imp-result"></div>`;

  $('#imp-file').onchange = (e) => {
    IMP.file = e.target.files[0] || null;
    $('#imp-fileinfo').textContent = IMP.file
      ? `${IMP.file.name} · ${(IMP.file.size / 1024).toFixed(1)} KB`
      : '未选择文件';
    impReset();
  };
  ['#imp-cp', '#imp-cw'].forEach(s => $(s).onchange = impReset);
  $('#imp-tpl').onclick = impDownloadTemplate;
  $('#imp-dry').onclick = () => doImport(true);
  $('#imp-apply').onclick = () => doImport(false);
}

async function doImport(isDry) {
  const f = IMP.file;
  if (!f) { alertBox('请先选择 CSV 台账文件'); return; }
  if (!isDry) {
    if (!IMP.dryOk) { alertBox('请先通过「预演校验」再正式导入'); return; }
    if (!confirm(`确认正式导入 ${f.name}？\n预计写入 ${IMP.lastPlan} 行历史随访记录，`
      + '并自动重算受影响部位的趋势；操作会写入审计日志。')) return;
  }
  const fd = new FormData();
  fd.append('file', f);
  fd.append('dry_run', isDry ? 'true' : 'false');
  fd.append('create_patients', $('#imp-cp').checked ? 'true' : 'false');
  fd.append('create_wounds', $('#imp-cw').checked ? 'true' : 'false');
  const btn = isDry ? $('#imp-dry') : $('#imp-apply');
  btn.disabled = true; btn.textContent = '处理中…';
  $('#imp-result').innerHTML = '<div class="spin">处理中…</div>';
  try {
    const d = await api('/api/v1/imports/visits/csv', { method: 'POST', body: fd });
    impRenderResult(d, isDry);
    if (isDry) {
      IMP.dryOk = (d.errors || []).length === 0 && d.would_create > 0;
      IMP.lastPlan = d.would_create;
      if (IMP.dryOk) alertBox(`预演通过：${d.would_create} 行可写入，请确认后正式导入`);
    } else {
      IMP.dryOk = false; IMP.lastPlan = 0;
      alertBox(`导入完成：写入 ${d.created} 行，跳过重复 ${d.duplicates} 行`);
    }
  } catch (e) {
    impRenderError(e);
    IMP.dryOk = false; IMP.lastPlan = 0;
  } finally {
    const dry = $('#imp-dry'), apply = $('#imp-apply');
    if (dry) dry.textContent = '预演校验（不写库）';
    if (apply) apply.textContent = '确认导入';
    impButtons();
  }
}

function impRenderResult(d, isDry) {
  const rows = d.rows || [];
  const statusTag = (s) => s === 'error' ? tag('错误', 'red')
    : s === 'duplicate' ? tag('跳过重复', 'gray')
    : tag(isDry ? '将写入' : '已写入', 'green');
  $('#imp-result').innerHTML = `
    <div class="card"><h3>${isDry ? '预演结果（未写库）' : '导入结果'}</h3>
      <div class="grid3">
        <div class="kpi"><div class="n">${d.total}</div><div class="l">总行数</div></div>
        <div class="kpi"><div class="n">${d.created}</div><div class="l">${isDry ? '本次写入（预演恒为 0）' : '实际写入'}</div></div>
        <div class="kpi"><div class="n">${d.duplicates}</div><div class="l">跳过重复</div></div>
      </div>
      <div class="kv" style="margin-top:14px">
        <div class="k">批次指纹</div><div>${esc(d.batch_sha256 || '—')}</div>
        <div class="k">重算趋势部位</div><div>${esc((d.trend_recomputed_for || []).join('、') || '—')}</div>
        <div class="k">自动建档</div><div>${esc((d.new_patient_aliases || []).join('、') || '—')}</div>
        <div class="k">警告</div><div>${(d.warnings || []).length ? (d.warnings || []).map(w => esc(w)).join('；') : '无'}</div>
      </div>
      ${rows.length ? `<div class="scrollbox" style="margin-top:14px"><table><thead><tr>
        <th>行号</th><th>状态</th><th>档案</th><th>随访时间</th><th>相对面积</th><th>说明</th>
        </tr></thead><tbody>${rows.map(r => `<tr>
          <td>${r.line}</td><td>${statusTag(r.status)}</td><td>${esc(r.patient_alias || '—')}</td>
          <td>${esc(String(r.visited_at || '').replace('T', ' '))}</td>
          <td>${r.area_ratio != null ? Number(r.area_ratio).toFixed(6) : '—'}</td>
          <td>${esc(r.error || '')}</td></tr>`).join('')}</tbody></table></div>
          ${d.rows_truncated ? '<div class="fileinfo">仅显示前 200 行明细</div>' : ''}` : ''}
      <div class="imp-summary">
        ${!isDry && d.created ? '<button class="btn" id="imp-go-trend">去趋势页查看</button>' : ''}
        <span class="fileinfo">${esc(d.note || '')}</span>
      </div>
    </div>`;
  const go = $('#imp-go-trend');
  if (go) go.onclick = () => switchView('trend');
}

function impRenderError(e) {
  const det = e.detail;
  const errs = (det && typeof det === 'object' && Array.isArray(det.errors)) ? det.errors : null;
  $('#imp-result').innerHTML = `<div class="card">
    <h3>${errs ? '校验未通过（整批未写入）' : '导入失败'}</h3>
    <div class="notice">${esc(e.message)}</div>
    ${errs ? `<div class="scrollbox" style="margin-top:12px"><table><thead><tr>
      <th>行号</th><th>错误原因</th></tr></thead><tbody>
      ${errs.map(x => `<tr><td>${x.line}</td><td>${esc(x.error)}</td></tr>`).join('')}
      </tbody></table></div><div class="fileinfo">修正 CSV 后重新预演；不会留下半批数据。</div>` : ''}
  </div>`;
}

/* ---------------- 审计 ---------------- */
async function renderAudit() {
  const el = $('#view-audit');
  el.innerHTML = '<div class="spin">加载中…</div>';
  try {
    if (S.user.role !== 'admin') {
      el.innerHTML = '<div class="notice">审计日志仅 admin 可查看。</div>'; return;
    }
    const rows = await api('/api/v1/audit/logs?limit=100');
    el.innerHTML = `<div class="page-head"><h2>审计日志</h2><div class="sub">敏感影像访问与关键操作全留痕</div></div>
      <div class="card"><table><thead><tr><th>时间</th><th>操作人</th><th>动作</th><th>对象</th><th>详情</th><th>IP</th></tr></thead><tbody>
      ${rows.map(a => `<tr><td>${esc(fmt(a.created_at))}</td><td>#${a.actor_id ?? '—'}</td>
        <td>${tag(a.action, 'blue')}</td><td>${esc(a.target_type)}#${a.target_id ?? '—'}</td>
        <td style="font-size:11px;max-width:340px;word-break:break-all">${esc(JSON.stringify(a.detail))}</td>
        <td>${esc(a.ip)}</td></tr>`).join('')}</tbody></table></div>`;
  } catch (e) { el.innerHTML = `<div class="notice">加载失败：${esc(e.message)}</div>`; }
}

if (S.token) boot();
