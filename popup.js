const $ = (id) => document.getElementById(id);

const SETTING_KEYS = [
  "repos",
  "token-gitlab",
  "token-github",
  "token-gitee",
  "author",
  "branches",
  "range",
  "mode",
  "claude-key",
  "api-base",
  "api-model",
  "date-start",
  "date-end",
];
const LAST_RESULT_KEY = "last-result";

// AI 接口地址：默认 Anthropic 官方；也可指向任何兼容 /v1/messages 的代理或网关
function getApiBase() {
  let base = $("api-base").value.trim();
  if (!base) return "https://api.anthropic.com";
  if (!/^https?:\/\//.test(base)) base = "https://" + base;
  return base.replace(/\/+$/, "");
}

function getApiModel() {
  return $("api-model").value.trim() || "claude-opus-4-8";
}

function isOfficialApi(base) {
  try {
    return /(^|\.)anthropic\.com$/.test(new URL(base).hostname);
  } catch (_) {
    return false;
  }
}

// 用户指定的分支列表；空数组表示未指定（GitLab 自动扫描活跃分支，GitHub/Gitee 查默认分支）
function getUserBranches() {
  return $("branches")
    .value.split(/[,，;；\s]+/)
    .map((b) => b.trim())
    .filter(Boolean);
}

// manifest 中已固定授权的平台域名；其余域名（自建 GitLab 等）需运行时动态申请
const BUILTIN_HOSTS = new Set(["github.com", "gitee.com"]);

document.addEventListener("DOMContentLoaded", async () => {
  await restoreSettings();
  await restoreLastResult();
  toggleClaudeKeyField();
  toggleCustomRange();

  const isStandalone = new URLSearchParams(location.search).get("standalone") === "1";
  const isEmbedded = new URLSearchParams(location.search).get("embedded") === "1";
  const detachButton = $("detach");
  if (isStandalone) {
    document.body.classList.add("standalone");
    detachButton.textContent = "关闭独立页签";
    detachButton.title = "关闭当前页签";
  }
  if (isEmbedded) document.body.classList.add("embedded");

  $("mode").addEventListener("change", toggleClaudeKeyField);
  $("range").addEventListener("change", toggleCustomRange);
  $("generate").addEventListener("click", generate);
  $("diagnose").addEventListener("click", diagnose);
  $("copy").addEventListener("click", copyResult);
  detachButton.addEventListener("click", isStandalone ? closeIndependentTab : openIndependentTab);
  $("settings-panel").addEventListener("input", scheduleSaveSettings);
  $("settings-panel").addEventListener("change", scheduleSaveSettings);
});

function toggleClaudeKeyField() {
  $("claude-key-field").style.display = $("mode").value === "ai" ? "" : "none";
}

// 生成结果后：隐藏右栏占位、显示结果，并把右栏滚回顶部
function revealResult() {
  $("result-empty").classList.add("hidden");
  $("result-panel").classList.remove("hidden");
  document.querySelector(".col-right").scrollTop = 0;
}

function toggleCustomRange() {
  $("custom-range").classList.toggle("hidden", $("range").value !== "custom");
}

async function restoreSettings() {
  const saved = await chrome.storage.local.get(SETTING_KEYS);
  for (const key of SETTING_KEYS) {
    if (saved[key] !== undefined) $(key).value = saved[key];
  }
}

async function restoreLastResult() {
  const saved = await chrome.storage.local.get(LAST_RESULT_KEY);
  if (!saved[LAST_RESULT_KEY]) return;
  $("result").textContent = saved[LAST_RESULT_KEY];
  revealResult();
}

async function saveSettings() {
  const data = {};
  for (const key of SETTING_KEYS) data[key] = $(key).value;
  await chrome.storage.local.set(data);
}

function scheduleSaveSettings() {
  saveSettings();
}

async function saveResult(result) {
  await chrome.storage.local.set({ [LAST_RESULT_KEY]: result });
}

async function openIndependentTab() {
  await saveSettings();
  await chrome.tabs.create({ url: chrome.runtime.getURL("popup.html?standalone=1") });
  window.close();
}

async function closeIndependentTab() {
  await saveSettings();
  const tab = await chrome.tabs.getCurrent();
  if (tab?.id) {
    await chrome.tabs.remove(tab.id);
  } else {
    window.close();
  }
}

function setStatus(text, type = "info", action) {
  const el = $("status");
  if (!text) {
    el.classList.add("hidden");
    return;
  }
  el.textContent = text;
  el.className = `status ${type}`;
  if (action) {
    const btn = document.createElement("button");
    btn.textContent = action.label;
    btn.className = "status-action";
    btn.addEventListener("click", () => chrome.tabs.create({ url: action.url }));
    el.appendChild(btn);
  }
}

function getDateRange(range) {
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const now = new Date();
  const today = startOfDay(now);

  switch (range) {
    case "yesterday": {
      const since = new Date(today.getTime() - 86400000);
      return { since, until: today, label: "昨天" };
    }
    case "3days":
      return { since: new Date(today.getTime() - 2 * 86400000), until: now, label: "最近 3 天" };
    case "week": {
      const day = today.getDay() || 7; // 周一为一周之始
      return { since: new Date(today.getTime() - (day - 1) * 86400000), until: now, label: "本周" };
    }
    case "custom": {
      const s = $("date-start").value;
      const e = $("date-end").value;
      if (!s || !e) throw new Error("自定义时间范围需要选择开始日期和结束日期");
      const since = new Date(`${s}T00:00:00`);
      const until = new Date(`${e}T23:59:59.999`);
      if (since > until) throw new Error("开始日期不能晚于结束日期");
      return { since, until, label: `${s} ~ ${e}` };
    }
    default:
      return { since: today, until: now, label: "今天" };
  }
}

// ---- 仓库地址解析与平台识别 ----

function detectPlatform(host) {
  if (host === "github.com") return "github";
  if (host === "gitee.com") return "gitee";
  return "gitlab"; // 自建 GitLab 及其他 GitLab 风格平台
}

function makeRepo(host, path) {
  const cleanPath = path.replace(/\.git$/, "").replace(/\/+$/, "");
  return {
    host,
    path: cleanPath, // GitLab 支持多级群组，path 可能是 group/sub/project
    platform: detectPlatform(host),
    display: `${host}/${cleanPath}`,
  };
}

function parseRepo(line) {
  const t = line.trim();
  if (!t) return null;

  // git@host:group/project.git
  const ssh = t.match(/^git@([^:]+):(.+)$/);
  if (ssh) return makeRepo(ssh[1], ssh[2]);

  // http(s)://host/group/project
  const url = t.match(/^https?:\/\/([^/]+)\/(.+)$/);
  if (url) return makeRepo(url[1], url[2]);

  // 裸 owner/repo，默认视为 GitHub
  if (/^[\w.-]+(\/[\w.-]+)+$/.test(t)) return makeRepo("github.com", t);

  return null;
}

// 探测浏览器网页端是否已登录该站点：已登录时访问首页不会被重定向到 SSO 域名
async function probeWebLoggedIn(host) {
  try {
    const res = await fetch(`https://${host}/`, {
      credentials: "include",
      redirect: "follow",
    });
    return res.ok && new URL(res.url).host === host;
  } catch (_) {
    return false;
  }
}

// 自定义域名（自建 GitLab、自建 AI 网关等）不在 manifest 固定授权中，首次使用时动态申请访问权限
async function ensureHostPermissions(repos, extraOrigins = []) {
  const origins = [
    ...new Set([
      ...repos.filter((r) => !BUILTIN_HOSTS.has(r.host)).map((r) => `https://${r.host}/*`),
      ...extraOrigins,
    ]),
  ];
  if (!origins.length) return;

  if (await chrome.permissions.contains({ origins })) return;
  const granted = await chrome.permissions.request({ origins });
  if (!granted) {
    throw new Error(`需要授权访问 ${origins.join("、")} 才能拉取该仓库的提交记录`);
  }
}

// ---- 各平台提交记录拉取 ----

function getToken(platform) {
  return $(`token-${platform}`).value.trim();
}

async function fetchCommits(repo, author, since, until, branches) {
  const token = getToken(repo.platform);
  switch (repo.platform) {
    case "github":
      return fetchCommitsGitHub(repo, token, author, since, until, branches);
    case "gitee":
      return fetchCommitsGitee(repo, token, author, since, until, branches);
    default:
      return fetchCommitsGitLab(repo, token, since, until, branches);
  }
}

// GitHub/Gitee 的 commits 接口一次只能查一个分支（sha 参数）：
// 未指定分支时查默认分支；指定了就逐分支查询后按 sha 去重
async function fetchCommitsGitHub(repo, token, author, since, until, branches) {
  const headers = { Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const seen = new Set();
  const all = [];
  for (const branch of branches.length ? branches : [""]) {
    const params = new URLSearchParams({
      since: since.toISOString(),
      until: until.toISOString(),
      per_page: "100",
    });
    if (author) params.set("author", author);
    if (branch) params.set("sha", branch);

    const res = await fetch(`https://api.github.com/repos/${repo.path}/commits?${params}`, {
      headers,
    });
    if (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0") {
      throw new Error(
        "GitHub 匿名调用频率已用尽（公司网络共用出口 IP 时很常见），请填写 GitHub Token 后重试"
      );
    }
    if (res.status === 404 && branch) {
      throw new Error(`仓库 ${repo.display} 中不存在分支「${branch}」，请检查分支名`);
    }
    await assertOk(res, repo, "GitHub");

    for (const c of await res.json()) {
      if (seen.has(c.sha)) continue;
      seen.add(c.sha);
      all.push({
        repo: repo.display,
        sha: c.sha.slice(0, 7),
        author: c.commit.author?.name || c.author?.login || "未知",
        date: c.commit.author?.date || "",
        message: c.commit.message,
      });
    }
  }
  return all;
}

async function fetchCommitsGitee(repo, token, author, since, until, branches) {
  const seen = new Set();
  const all = [];
  for (const branch of branches.length ? branches : [""]) {
    const params = new URLSearchParams({
      since: since.toISOString(),
      until: until.toISOString(),
      per_page: "100",
    });
    if (author) params.set("author", author);
    if (token) params.set("access_token", token);
    if (branch) params.set("sha", branch);

    const res = await fetch(`https://gitee.com/api/v5/repos/${repo.path}/commits?${params}`);
    if (res.status === 404 && branch) {
      throw new Error(`仓库 ${repo.display} 中不存在分支「${branch}」，请检查分支名`);
    }
    await assertOk(res, repo, "Gitee");

    for (const c of await res.json()) {
      if (seen.has(c.sha)) continue;
      seen.add(c.sha);
      all.push({
        repo: repo.display,
        sha: c.sha.slice(0, 7),
        author: c.commit.author?.name || c.author?.login || "未知",
        date: c.commit.author?.date || "",
        message: c.commit.message,
      });
    }
  }
  return all;
}

// ---- 自建 GitLab 及 GitLab 风格平台 ----
// API 版本：现代 GitLab 只有 /api/v4，老部署可能只有 /api/v3，因此优先 v4 并在
//           「该版本不存在」时回退，两种部署都能用（探测结果按域名缓存，避免每次多发一次请求）。
// 认证：填了私人令牌走 PRIVATE-TOKEN；没填则尝试复用浏览器登录态 Cookie。
// 分支：日报需要统计所有分支（开发提交常在 dev/feature 分支、未合入主干），
//       因此先拉分支列表，逐分支取提交后按 sha 去重。

// 「该 API 版本在此部署上不存在」的信号：
// 404 = 路径不存在（老部署没有 v4）；410 = GitLab 官方对已下线的 v3 的响应
const API_VERSION_ABSENT = new Set([404, 410]);

// host -> 可用的 API 版本，避免对同一站点重复探测
const apiVersionCache = new Map();

async function gitlabApi(repo, resource, fetchOpts) {
  const encoded = encodeURIComponent(repo.path);
  const call = (ver) =>
    fetch(`https://${repo.host}/api/${ver}/projects/${encoded}/${resource}`, fetchOpts);

  const cached = apiVersionCache.get(repo.host);
  if (cached) return call(cached);

  let res;
  for (const ver of ["v4", "v3"]) {
    res = await call(ver);
    if (!API_VERSION_ABSENT.has(res.status)) {
      apiVersionCache.set(repo.host, ver);
      break;
    }
  }
  return res;
}

function gitlabCommitsRequest(repo, query, fetchOpts) {
  return gitlabApi(repo, `repository/commits?${query}`, fetchOpts);
}

// GET /api/<ver>/user：用于诊断认证是否可用。不在 /projects 下，因此单独按同样规则探测版本
async function gitlabUserApi(host, fetchOpts) {
  const cached = apiVersionCache.get(host);
  const versions = cached ? [cached] : ["v4", "v3"];
  let res;
  let version = versions[0];
  for (const ver of versions) {
    version = ver;
    res = await fetch(`https://${host}/api/${ver}/user`, fetchOpts);
    if (!API_VERSION_ABSENT.has(res.status)) {
      apiVersionCache.set(host, ver);
      break;
    }
  }
  return { res, version };
}

// 未填令牌且认证失败时，区分「未登录」和「登录了但 API 不认 Cookie」两种情况
async function throwGitLabAuthError(repo) {
  if (await probeWebLoggedIn(repo.host)) {
    const err = new Error(
      `浏览器已登录 ${repo.host}，但该站点的 API 不接受会话认证。请创建私人令牌（个人设置 → 访问令牌，勾选 api 权限），填入上方「GitLab 私人令牌」后重试（一次创建长期有效）`
    );
    err.tokenHost = repo.host;
    throw err;
  }
  const err = new Error(
    `尚未在浏览器中登录 ${repo.host}：请先打开该站点完成登录，再回来点「生成日报」`
  );
  err.loginHost = repo.host;
  throw err;
}

// 拉取单个分支在时间窗口内的提交；branch 为空串表示默认分支
async function fetchBranchCommits(repo, fetchOpts, branch, since, until) {
  // 尝试1：带 since/until（标准 GitLab 支持；部分旧版本会忽略或报错）
  const params = new URLSearchParams({
    since: since.toISOString(),
    until: until.toISOString(),
    per_page: "100",
  });
  if (branch) params.set("ref_name", branch);

  const res = await gitlabCommitsRequest(repo, params, fetchOpts);
  if (res.ok) {
    const body = await res.json();
    if (Array.isArray(body)) return body;
  }
  if ([401, 403, 404].includes(res.status)) {
    await assertOk(res, repo, "GitLab");
  }

  // 尝试2：该版本不支持 since/until 时，回退为分页拉取（翻页到越过时间窗口，
  // 最多 3 页），时间过滤由调用方统一在本地完成
  const out = [];
  for (let page = 1; page <= 3; page++) {
    const q = new URLSearchParams({ per_page: "100", page: String(page) });
    if (branch) q.set("ref_name", branch);
    const r = await gitlabCommitsRequest(repo, q, fetchOpts);
    await assertOk(r, repo, "GitLab");
    const batch = await r.json();
    if (!Array.isArray(batch) || !batch.length) break;
    out.push(...batch);
    const last = batch[batch.length - 1];
    const oldest = new Date(last.authored_date || last.created_at || 0);
    if (!isNaN(oldest) && oldest < since) break; // 已翻过时间窗口
  }
  return out;
}

// 识别 MR 合入主干产生的合并提交
function isMergeCommitMessage(message) {
  return /^Merge (branch|remote-tracking branch|pull request|request)/i.test(
    (message || "").trim()
  );
}

// 把时间范围内的合并提交展开为其实际带入的详细提交：
// 取合并提交的两个父节点，用 compare 接口算出功能分支侧的提交列表。
// 功能分支合入后即使已被删除，也能还原出完整的开发明细。
async function expandMergeCommits(repo, fetchOpts, mapped, seen) {
  const merges = mapped.filter((c) => isMergeCommitMessage(c.message)).slice(0, 10);
  if (!merges.length) return mapped;

  const dropped = new Set();
  const added = [];
  for (const m of merges) {
    try {
      const detailRes = await gitlabApi(repo, `repository/commits/${m.sha}`, fetchOpts);
      if (!detailRes.ok) continue;
      const detail = await detailRes.json();
      const parents = detail.parent_ids || detail.parents?.map((p) => p.id) || [];
      if (parents.length < 2) continue;

      const cmpRes = await gitlabApi(
        repo,
        `repository/compare?from=${encodeURIComponent(parents[0])}&to=${encodeURIComponent(parents[1])}`,
        fetchOpts
      );
      if (!cmpRes.ok) continue;
      const cmp = await cmpRes.json();
      const commits = Array.isArray(cmp.commits) ? cmp.commits : [];
      if (!commits.length) continue;

      dropped.add(m.sha); // 展开成功后，去掉没有信息量的 Merge 提交本身
      for (const c of commits) {
        const key = c.id || c.short_id;
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        if (isMergeCommitMessage(c.message || c.title)) continue; // 嵌套 merge 不递归展开
        added.push({
          repo: repo.display,
          sha: (c.short_id || c.id || "").slice(0, 7),
          author: c.author_name || "未知",
          authorEmail: c.author_email || "",
          date: c.authored_date || c.created_at || "",
          message: c.message || c.title || "",
          needsLocalAuthorFilter: true,
        });
      }
    } catch (_) {
      // 单个合并展开失败不影响整体：保留原 Merge 提交作为记录
    }
  }
  return mapped.filter((c) => !dropped.has(c.sha)).concat(added);
}

async function fetchCommitsGitLab(repo, token, since, until, userBranches = []) {
  const headers = {};
  const fetchOpts = { headers };
  if (token) {
    headers["PRIVATE-TOKEN"] = token;
  } else {
    fetchOpts.credentials = "include";
  }

  let branches = [];
  if (userBranches.length) {
    // 用户指定了分支，只查这些分支
    branches = userBranches;
  } else {
    // 未指定：取分支列表，按最近活跃排序，最多扫描 8 个分支
    const brRes = await gitlabApi(repo, "repository/branches?per_page=100", fetchOpts);
    if ((brRes.status === 401 || brRes.status === 403) && !token) {
      await throwGitLabAuthError(repo);
    }
    if (brRes.ok) {
      const list = await brRes.json();
      if (Array.isArray(list)) {
        branches = list
          .map((b) => ({
            name: b.name,
            date: new Date(b.commit?.committed_date || b.commit?.authored_date || 0),
          }))
          .sort((a, b) => b.date - a.date)
          .slice(0, 8)
          .map((b) => b.name);
      }
    }
  }
  if (!branches.length) branches = [""]; // 拉不到分支列表时退回默认分支

  const seen = new Set();
  const raw = [];
  for (const branch of branches) {
    const batch = await fetchBranchCommits(repo, fetchOpts, branch, since, until);
    for (const c of batch) {
      const key = c.id || c.short_id;
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      raw.push(c);
    }
  }

  let mapped = raw.map((c) => ({
    repo: repo.display,
    sha: (c.short_id || c.id || "").slice(0, 7),
    author: c.author_name || "未知",
    authorEmail: c.author_email || "",
    date: c.authored_date || c.created_at || "",
    message: c.message || c.title || "",
    needsLocalAuthorFilter: true, // GitLab 不支持服务端作者过滤，由 generate 本地过滤
  }));

  // 本地按时间窗口精确过滤（无论走哪条拉取路径都过滤一次，保证范围准确）
  mapped = mapped.filter((c) => {
    const d = new Date(c.date);
    return !isNaN(d) && d >= since && d <= until;
  });

  // 展开时间范围内的合并提交为详细提交（展开出的提交代表本期合入主干的工作，
  // 即使其作者时间早于时间窗口也保留）
  mapped = await expandMergeCommits(repo, fetchOpts, mapped, seen);
  return mapped;
}

async function assertOk(res, repo, platformName) {
  if (res.ok) return;
  if (res.status === 401 || res.status === 403) {
    throw new Error(`${platformName} 认证失败（${res.status}）：请检查 ${repo.display} 对应的访问令牌`);
  }
  if (res.status === 404) {
    throw new Error(`未找到仓库 ${repo.display}：请确认地址正确，私有仓库需填写对应平台的令牌`);
  }
  let detail = "";
  try {
    detail = (await res.text()).replace(/\s+/g, " ").slice(0, 150);
  } catch (_) {}
  throw new Error(
    `获取 ${repo.display} 提交记录失败：HTTP ${res.status}${detail ? `，服务端返回：${detail}` : ""}`
  );
}

// GitLab 平台的提交在本地按作者过滤（姓名或邮箱模糊匹配）；
// GitHub/Gitee 已在服务端按用户名过滤，不重复处理
function applyLocalAuthorFilter(commits, author) {
  const kw = author.toLowerCase();
  return commits.filter(
    (c) =>
      !c.needsLocalAuthorFilter ||
      c.author.toLowerCase().includes(kw) ||
      (c.authorEmail || "").toLowerCase().includes(kw)
  );
}

// ---- GitLab 连接诊断：一键查清 域名权限 → 登录态 → API 认证 → 真实拉取 ----

async function diagnose() {
  const repos = $("repos").value.split("\n").map(parseRepo).filter(Boolean);
  const host = repos.find((r) => r.platform === "gitlab")?.host || "gitlab.example.com";
  const token = getToken("gitlab");
  const lines = [`诊断目标：${host}`, ""];

  $("diagnose").disabled = true;
  setStatus("正在诊断…");
  try {
    const origin = `https://${host}/*`;
    let hasPerm = await chrome.permissions.contains({ origins: [origin] });
    if (!hasPerm) hasPerm = await chrome.permissions.request({ origins: [origin] });
    lines.push(`1) 域名访问权限：${hasPerm ? "已授权 ✓" : "未授权 ✗（请重新点击并在弹窗中允许）"}`);

    if (hasPerm) {
      const web = await probeWebLoggedIn(host);
      lines.push(`2) 网页登录态（Cookie 是否随扩展请求发送）：${web ? "已登录 ✓" : "未登录 / Cookie 未携带 ✗"}`);

      // /user 不在 /projects 下，不能走 gitlabApi，这里按同样的规则自行探测版本
      const userApi = (fetchOpts) => gitlabUserApi(host, fetchOpts);

      const { res: cookieRes, version: apiVer } = await userApi({ credentials: "include" });
      let who = "";
      if (cookieRes.ok) {
        try {
          const u = await cookieRes.json();
          who = `，当前用户：${u.username || u.name || "?"}`;
        } catch (_) {}
      }
      lines.push(
        `3) API 会话认证（GET /api/${apiVer}/user）：HTTP ${cookieRes.status}${cookieRes.ok ? " 可用 ✓" + who : " 不可用 ✗"}`
      );

      let tokenOk = false;
      if (token) {
        const { res: tokenRes } = await userApi({ headers: { "PRIVATE-TOKEN": token } });
        tokenOk = tokenRes.ok;
        lines.push(`4) API 私人令牌认证：HTTP ${tokenRes.status}${tokenRes.ok ? " 可用 ✓" : " 不可用 ✗（令牌无效或缺少 api 权限）"}`);
      }

      // 5) 端到端拉取测试：用当前配置真实拉一次提交记录（扫描所有活跃分支）
      const gitlabRepo = repos.find((r) => r.platform === "gitlab");
      if (gitlabRepo && (tokenOk || cookieRes.ok)) {
        const { since, until, label } = getDateRange($("range").value);
        try {
          const userBranches = getUserBranches();
          const commits = await fetchCommitsGitLab(
            gitlabRepo,
            tokenOk ? token : "",
            since,
            until,
            userBranches
          );
          const scope = userBranches.length ? `分支 ${userBranches.join("/")}` : "全部活跃分支";
          lines.push(`5) 拉取 ${gitlabRepo.display}「${label}」（${scope}）提交：成功 ✓，共 ${commits.length} 条`);

          const author = $("author").value.trim();
          if (author && commits.length) {
            const matched = applyLocalAuthorFilter(commits, author);
            lines.push(`   其中作者匹配「${author}」的：${matched.length} 条`);
            if (!matched.length) {
              const names = [...new Set(commits.map((c) => c.author))].slice(0, 10);
              lines.push(`   该仓库${label}的实际提交者：${names.join("、")}`);
              lines.push(`   → 请把「提交作者」改成上面的名字之一，或留空后重新生成`);
            }
          } else if (!commits.length) {
            lines.push(`   → ${label}所有活跃分支都没有提交`);
            // 补充展示最近一次提交，帮助判断是仓库填错了还是时间没对上
            try {
              const r = await gitlabCommitsRequest(
                gitlabRepo,
                new URLSearchParams({ per_page: "3" }),
                tokenOk
                  ? { headers: { "PRIVATE-TOKEN": token } }
                  : { credentials: "include" }
              );
              if (r.ok) {
                const latest = await r.json();
                if (Array.isArray(latest) && latest.length) {
                  const c = latest[0];
                  const msg = (c.title || (c.message || "").split("\n")[0] || "").slice(0, 50);
                  lines.push(
                    `   该仓库默认分支最近一次提交：${c.authored_date || c.created_at || "?"}，作者 ${c.author_name || "?"}，「${msg}」`
                  );
                  lines.push(
                    "   → 如果你刚才的提交不是上面这条，请检查「仓库地址」是否填的就是刚提交的那个仓库"
                  );
                }
              }
            } catch (_) {}
          }
        } catch (e) {
          lines.push(`5) 拉取 ${gitlabRepo.display} 提交失败 ✗：${e.message}`);
        }
      }

      lines.push("");
      if (tokenOk) {
        lines.push("✅ 结论：私人令牌认证已通过，直接点「生成日报」即可。");
        lines.push("   （Cookie 免令牌模式在该部署不可用，但不影响使用）");
      } else if (cookieRes.ok) {
        lines.push("✅ 结论：免令牌模式可用，直接点「生成日报」即可。");
      } else if (web) {
        lines.push("❌ 结论：网页已登录，但该 GitLab API 不接受会话 Cookie，只认私人令牌。");
        lines.push(`   请打开 ${host} → 个人设置 → 访问令牌（勾选 api 权限），把令牌填入上方「GitLab 私人令牌」。`);
      } else {
        lines.push("❌ 结论：扩展请求未携带该站点登录态。请先在浏览器打开并登录，再点一次本诊断；");
        lines.push("   若网页明明已登录仍显示未登录，说明 Cookie 被浏览器隐私策略拦截，请改用私人令牌。");
      }
    }
  } catch (e) {
    lines.push(`诊断出错：${e.message}`);
  } finally {
    $("diagnose").disabled = false;
    setStatus("");
  }

  $("result").textContent = lines.join("\n");
  await saveResult($("result").textContent);
  revealResult();
}

// ---- 生成日报 ----

async function generate() {
  const repoLines = $("repos").value.split("\n").filter((l) => l.trim());
  if (!repoLines.length) {
    setStatus("请先填写仓库地址", "error");
    return;
  }

  const repos = [];
  for (const line of repoLines) {
    const parsed = parseRepo(line);
    if (!parsed) {
      setStatus(`无法识别仓库地址：${line.trim()}`, "error");
      return;
    }
    repos.push(parsed);
  }

  const mode = $("mode").value;
  const claudeKey = $("claude-key").value.trim();
  if (mode === "ai" && !claudeKey) {
    setStatus("AI 模式需要填写 Claude API Key，或切换到本地模板模式", "error");
    return;
  }

  $("generate").disabled = true;
  $("result-empty").classList.add("hidden");
  $("result-panel").classList.add("hidden");

  try {
    // 动态授权必须在用户点击手势内尽早发起，放在任何耗时操作之前；
    // AI 模式使用自定义网关时，网关域名也需要一并授权
    const extraOrigins = [];
    if (mode === "ai") {
      const base = getApiBase();
      if (!isOfficialApi(base)) {
        const u = new URL(base);
        extraOrigins.push(`${u.protocol}//${u.host}/*`);
      }
    }
    await ensureHostPermissions(repos, extraOrigins);
    await saveSettings();

    const { since, until, label } = getDateRange($("range").value);
    setStatus(`正在获取 ${label} 的提交记录…`);

    const author = $("author").value.trim();
    const userBranches = getUserBranches();
    const results = await Promise.all(
      repos.map((r) => fetchCommits(r, author, since, until, userBranches))
    );
    let commits = results.flat();

    // GitLab 平台的作者过滤在本地完成；无匹配时列出实际提交者，方便修正
    if (author && commits.length) {
      const kept = applyLocalAuthorFilter(commits, author);
      if (!kept.length) {
        const names = [
          ...new Set(commits.filter((c) => c.needsLocalAuthorFilter).map((c) => c.author)),
        ].slice(0, 10);
        setStatus(
          `${label} 共拉到 ${commits.length} 条提交，但没有作者匹配「${author}」的。` +
            (names.length ? `实际提交者：${names.join("、")}。` : "") +
            `请把「提交作者」改成实际署名，或留空统计全部`,
          "error"
        );
        return;
      }
      commits = kept;
    }

    if (!commits.length) {
      setStatus(
        `${label} 没有找到提交记录${author ? `（作者：${author}）` : ""}。可尝试放宽时间范围，或点「检查 GitLab 连接」查看该仓库最近的提交情况`,
        "error"
      );
      return;
    }

    // 按开发时间正序排列：先开发的在前，后面的功能基于前面迭代，保证叙事顺序
    commits.sort((a, b) => new Date(a.date) - new Date(b.date));

    let report;
    if (mode === "ai") {
      setStatus(`已获取 ${commits.length} 条提交，正在调用 Claude 生成 STAR 日报…`);
      report = await summarizeWithClaude(commits, label, claudeKey);
    } else {
      report = buildLocalReport(commits, label);
    }

    $("result").textContent = report;
    await saveResult(report);
    revealResult();
    setStatus("");
  } catch (err) {
    if (err.loginHost) {
      setStatus(err.message, "error", {
        label: `打开 ${err.loginHost} 登录授权`,
        url: `https://${err.loginHost}`,
      });
    } else if (err.tokenHost) {
      setStatus(err.message, "error", {
        label: "打开访问令牌创建页",
        url: `https://${err.tokenHost}/profile/personal_access_tokens`,
      });
    } else {
      setStatus(err.message, "error");
    }
  } finally {
    $("generate").disabled = false;
  }
}

function formatCommitsForPrompt(commits) {
  return commits
    .map((c) => `[${c.repo}] ${c.sha} (${c.author}, ${c.date})\n${c.message}`)
    .join("\n\n");
}

async function summarizeWithClaude(commits, rangeLabel, apiKey) {
  const system = `你是一位资深研发工程师的日报助手。用户会提供 Git 提交记录，请据此生成一份中文工作日报。

核心组织原则：**按功能模块和实际解决的问题来组织内容**，绝对不要按 STAR 四个字母分节。
- 服务于同一个功能、同一个问题的多条提交，必须合并为一个工作项来写（例如：某功能的开发、联调、修 bug、加测试的提交，合起来就是一项工作）
- 每个工作项用 2~4 句话连贯地讲清楚：为解决什么问题/达成什么目标 → 具体做了什么（关键方案与决策）→ 达到了什么效果（尽量量化）。这就是 STAR 的精神，但要融入自然叙述，禁止出现「S/T/A/R」「情境/任务/行动/结果」这类小标题
- 工作项按开发时间先后排序：先开发的功能在前（用户提供的提交记录已按时间正序排列），因为后面的功能是基于前面的成果迭代的，倒序会破坏叙事逻辑；杂项（配置、文档等）合并到最后一项
- 每个工作项内部描述多条改动时，同样按先后顺序叙述，体现「先搭建基础 → 再完善迭代」的脉络

输出格式（Markdown）：
# 工作日报（时间范围）

## 1. <功能或问题的名称，如「商品列表页开发」>
<2~4 句连贯描述>

## 2. <下一个工作项>
...

## 本期成果小结
- <量化汇总：完成功能 N 项、修复问题 N 个、共提交 N 次等>

## 明日计划
- （待补充）

其他要求：
1. 语言专业、简洁，面向汇报对象（上级/团队），体现工作价值而非提交流水账
2. 涉及多个项目（仓库）时：先按项目分组（一级标题用项目名，如「## web-frontend」），项目内再按功能组织工作项；只有一个项目时省略项目层级
3. 严禁在每条内容后面括注仓库地址或仓库名——项目归属由分组标题体现一次即可
4. 提交信息里的技术细节（文件名、函数名）适度提炼为业务语言`;

  const base = getApiBase();
  const official = isOfficialApi(base);
  const model = getApiModel();

  const headers = {
    "Content-Type": "application/json",
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
  };
  if (official) {
    headers["anthropic-dangerous-direct-browser-access"] = "true";
  } else {
    // 第三方网关通常以 Bearer 方式认证；x-api-key 同时保留以兼容两种实现
    headers["Authorization"] = `Bearer ${apiKey}`;
  }

  const body = {
    model,
    max_tokens: 16000,
    system,
    messages: [
      {
        role: "user",
        content: `时间范围：${rangeLabel}\n\n以下是提交记录（共 ${commits.length} 条）：\n\n${formatCommitsForPrompt(commits)}`,
      },
    ],
  };
  // 自适应思考仅官方接口稳定支持；自定义网关不传，避免参数不兼容
  if (official) body.thinking = { type: "adaptive" };

  const res = await fetch(`${base}/v1/messages`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error(
      official
        ? "Claude API Key 无效（官方 Key 为 sk-ant- 开头，在 platform.claude.com 获取）。若你用的是第三方网关的 Key，请同时填写「API 地址」"
        : `网关（${base}）认证失败：请检查 Key 是否正确、是否有权访问模型「${model}」`
    );
  }
  if (res.status === 404) {
    throw new Error(
      official
        ? `模型「${model}」不存在，请检查模型名`
        : `网关（${base}）返回 404：请检查 API 地址是否正确、是否支持 /v1/messages 接口，以及模型名「${model}」是否在网关的模型列表中`
    );
  }
  if (!res.ok) {
    let detail = "";
    try {
      detail = (await res.json()).error?.message || "";
    } catch (_) {}
    throw new Error(`Claude API 调用失败（HTTP ${res.status}）${detail ? "：" + detail : ""}`);
  }

  const data = await res.json();
  if (data.stop_reason === "refusal") {
    throw new Error("Claude 拒绝了本次请求，请调整提交内容后重试");
  }
  const text = data.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("\n");
  if (!text) throw new Error("Claude 返回内容为空，请重试");
  return text;
}

// ---- 本地模板模式：按约定式提交前缀归类，套用 STAR 模板 ----

const COMMIT_CATEGORIES = [
  { key: "feat", label: "功能开发", pattern: /^(feat|feature)\b/i },
  { key: "fix", label: "缺陷修复", pattern: /^(fix|bugfix|hotfix)\b/i },
  { key: "refactor", label: "重构优化", pattern: /^(refactor|perf|style)\b/i },
  { key: "test", label: "测试完善", pattern: /^test\b/i },
  { key: "docs", label: "文档整理", pattern: /^docs?\b/i },
  { key: "chore", label: "工程配置", pattern: /^(chore|build|ci)\b/i },
];

function categorize(subject) {
  for (const cat of COMMIT_CATEGORIES) {
    if (cat.pattern.test(subject)) return cat.label;
  }
  return "其他事项";
}

function cleanSubject(subject) {
  // 去掉约定式提交前缀，如 "feat(scope): xxx" -> "xxx"
  return subject.replace(/^\w+(\([^)]*\))?[!]?\s*[:：]\s*/, "").trim() || subject;
}

// 从约定式提交中提取模块名，如 "feat(userProfile): xxx" -> "userProfile"
function extractScope(subject) {
  const m = subject.match(/^\w+\(([^)]+)\)/);
  return m ? m[1].trim() : "";
}

function buildLocalReport(commits, rangeLabel) {
  // 先按项目（仓库）分组，项目内再按功能模块归组；
  // 单条内容后不标注仓库，项目归属由分组标题体现
  const byRepo = new Map();
  for (const c of commits) {
    if (!byRepo.has(c.repo)) byRepo.set(c.repo, []);
    byRepo.get(c.repo).push(c);
  }
  const multiRepo = byRepo.size > 1;

  const sections = [];
  let moduleCount = 0;
  for (const [repoName, repoCommits] of byRepo) {
    if (multiRepo) {
      sections.push(`## 项目：${repoName.split("/").pop()}`);
    }

    // 项目内按功能模块归组：优先用提交 scope（同一模块的 feat/fix/chore 合并），
    // 没有 scope 的按提交类型归组
    const groups = new Map();
    for (const c of repoCommits) {
      const subject = c.message.split("\n")[0];
      const scope = extractScope(subject);
      const key = scope ? `「${scope}」模块` : categorize(subject);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ ...c, subject: cleanSubject(subject) });
    }

    // 按开发时间先后排序：最早动工的功能在前（后面的功能基于前面迭代），
    // commits 已在 generate 中按时间正序排列，组内条目天然有序
    const sorted = [...groups.entries()].sort(
      (a, b) => new Date(a[1][0].date) - new Date(b[1][0].date)
    );
    let idx = 0;
    for (const [key, items] of sorted) {
      idx += 1;
      moduleCount += 1;
      const feats = items.filter((i) => /^feat/i.test(i.message));
      const fixes = items.filter((i) => /^(fix|bugfix|hotfix)/i.test(i.message));
      const parts = [];
      if (feats.length) parts.push(`推进功能开发 ${feats.length} 项`);
      if (fixes.length) parts.push(`解决问题 ${fixes.length} 个`);
      const summary = parts.length ? `${parts.join("，")}，` : "";
      const details = items.map((i) => `- ${i.subject}`).join("\n");
      const heading = multiRepo ? `### ${idx}. ${key}` : `## ${idx}. ${key}`;
      sections.push(`${heading}\n${summary}共 ${items.length} 次提交：\n${details}`);
    }
  }

  const repoNames = [...byRepo.keys()].map((r) => r.split("/").pop());
  return `# 工作日报（${rangeLabel}）

${sections.join("\n\n")}

## 本期成果小结
- 共完成 ${commits.length} 次提交，覆盖 ${moduleCount} 个功能模块/事项${multiRepo ? `，涉及 ${byRepo.size} 个项目（${repoNames.join("、")}）` : ""}

## 明日计划
- （待补充）
`;
}

async function copyResult() {
  await navigator.clipboard.writeText($("result").textContent);
  const btn = $("copy");
  btn.textContent = "已复制 ✓";
  setTimeout(() => (btn.textContent = "复制"), 1500);
}
