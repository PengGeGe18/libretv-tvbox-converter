import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import process from "node:process";

const DEFAULT_URL =
  "https://cdn.jsdelivr.net/gh/rss1126/libretv-sources@main/libretv-sources.json";
const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const inputPath = argValue("--input");
const sourceUrl = argValue("--url") || process.env.SOURCE_URL || DEFAULT_URL;
const outputDir = path.resolve(ROOT, argValue("--out") || "dist");
const timeoutMs = Number(process.env.FETCH_TIMEOUT_MS || 20000);
const minVod = Number(process.env.MIN_VOD_SOURCES || 1);
const minLive = Number(process.env.MIN_LIVE_SOURCES || 1);

function fail(message) {
  console.error(`ERROR: ${message}`);
  process.exitCode = 1;
  throw new Error(message);
}
function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function sha(input) {
  return crypto.createHash("sha256").update(input).digest("hex").slice(0, 8);
}
function validHttpUrl(value) {
  try {
    const u = new URL(value);
    return (u.protocol === "https:" || u.protocol === "http:") && Boolean(u.hostname);
  } catch {
    return false;
  }
}
function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}
function stableKey(name, url, prefix) {
  const ascii = cleanText(name)
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);
  return `${prefix}-${ascii || "source"}-${sha(url)}`;
}
function validateSourceDocument(doc) {
  if (!isObject(doc)) fail("上游 JSON 顶层必须是对象。");
  if (!Array.isArray(doc.sources)) fail("上游 JSON 缺少 sources 数组。");
  if (!Array.isArray(doc.liveSources)) fail("上游 JSON 缺少 liveSources 数组。");

  const errors = [];
  const warnings = [];
  const normalizeList = (list, field) => {
    const out = [];
    const seenUrls = new Set();
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!isObject(item)) {
        errors.push(`${field}[${i}] 不是对象`);
        continue;
      }
      const name = cleanText(item.name);
      const url = cleanText(item.url);
      if (!name) {
        errors.push(`${field}[${i}] 缺少有效 name`);
        continue;
      }
      if (!validHttpUrl(url)) {
        errors.push(`${field}[${i}] URL 必须是有效的 HTTP(S) 地址：${url || "(空)"}`);
        continue;
      }
      if (seenUrls.has(url)) {
        warnings.push(`${field} 中重复 URL 已跳过：${url}`);
        continue;
      }
      seenUrls.add(url);
      out.push({ name, url });
    }
    return out;
  };

  const sources = normalizeList(doc.sources, "sources");
  const liveSources = normalizeList(doc.liveSources, "liveSources");

  if (errors.length) fail(`上游数据校验失败：\n- ${errors.join("\n- ")}`);
  if (sources.length < minVod) fail(`点播源数量 ${sources.length} 低于安全阈值 ${minVod}，拒绝覆盖现有输出。`);
  if (liveSources.length < minLive) fail(`直播源数量 ${liveSources.length} 低于安全阈值 ${minLive}，拒绝覆盖现有输出。`);

  return {
    sources,
    liveSources,
    warnings,
    metadata: {
      name: cleanText(doc.name) || "LibreTV sources",
      version: doc.version ?? null,
      snapshotDate: cleanText(doc.snapshotDate) || null
    }
  };
}

function convertToTvbox(data, generatedAt) {
  const sites = data.sources.map(({ name, url }) => ({
    key: stableKey(name, url, "cms"),
    name,
    type: 1,
    api: url,
    searchable: 1,
    quickSearch: 1,
    filterable: 1,
    changeable: 1
  }));

  const lives = data.liveSources.map(({ name, url }) => ({
    name,
    type: 0,
    url
  }));

  return {
    spider: "",
    wallpaper: "",
    lives,
    sites,
    parses: [],
    flags: ["youku", "优酷", "优酷视频", "qq", "腾讯", "腾讯视频", "iqiyi", "爱奇艺", "qiyi", "奇艺", "letv", "乐视", "sohu", "搜狐", "tudou", "土豆", "pptv", "PPTV", "mgtv", "芒果", "imgo", "芒果TV", "bilibili", "哔哩哔哩", "b站"],
    ads: [],
    _generated: {
      generator: "libretv-tvbox-converter",
      generatedAt,
      upstream: DEFAULT_URL,
      upstreamVersion: data.metadata.version,
      upstreamSnapshotDate: data.metadata.snapshotDate,
      note: "Generated from source URL lists. Site/player compatibility depends on each upstream provider and the target TVBox fork."
    }
  };
}

async function fetchJson(url) {
  if (!validHttpUrl(url)) fail(`无效的上游 URL：${url}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { "accept": "application/json", "user-agent": "libretv-tvbox-converter/1.0" }
    });
    if (!response.ok) fail(`下载上游失败：HTTP ${response.status} ${response.statusText}`);
    const text = await response.text();
    if (!text.trim()) fail("上游返回空内容。");
    try {
      return JSON.parse(text);
    } catch {
      fail("上游返回的内容不是合法 JSON。");
    }
  } catch (err) {
    if (err.name === "AbortError") fail(`请求超时（${timeoutMs}ms）：${url}`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  let doc;
  let actualUpstream = sourceUrl;
  if (inputPath) {
    const abs = path.resolve(ROOT, inputPath);
    doc = JSON.parse(await fs.readFile(abs, "utf8"));
    actualUpstream = `file://${abs}`;
  } else {
    doc = await fetchJson(sourceUrl);
  }

  const data = validateSourceDocument(doc);
  const generatedAt = new Date().toISOString();
  const tvbox = convertToTvbox(data, generatedAt);
  tvbox._generated.upstream = actualUpstream;

  // Final output sanity checks before writing any files.
  if (!Array.isArray(tvbox.sites) || !Array.isArray(tvbox.lives)) fail("内部校验失败：sites/lives 不是数组。");
  const keys = tvbox.sites.map(s => s.key);
  if (new Set(keys).size !== keys.length) fail("内部校验失败：站点 key 重复。");
  if (tvbox.sites.some(s => !s.api || !validHttpUrl(s.api))) fail("内部校验失败：存在无效站点 API。");
  if (tvbox.lives.some(s => !s.url || !validHttpUrl(s.url))) fail("内部校验失败：存在无效直播 URL。");

  await fs.mkdir(outputDir, { recursive: true });
  const report = {
    success: true,
    generatedAt,
    upstream: actualUpstream,
    upstreamMetadata: data.metadata,
    counts: { vodSourcesInput: data.sources.length, liveSourcesInput: data.liveSources.length, sitesOutput: tvbox.sites.length, livesOutput: tvbox.lives.length },
    warnings: data.warnings,
    limitations: [
      "本转换器只将点播接口映射为 TVBox CMS/type=1 站点；不会自动生成缺失的 Spider/JAR/DRPY 适配器。",
      "直播源以原始 M3U/TXT URL 写入 lives；播放能力取决于目标 TVBox 版本及源格式。",
      "转换成功只代表数据结构通过校验，不代表第三方源在线或内容可播放。"
    ]
  };

  // Write temp files first, then rename to reduce the chance of partial outputs.
  const outputs = [
    ["tvbox.json", JSON.stringify(tvbox, null, 2) + "\n"],
    ["report.json", JSON.stringify(report, null, 2) + "\n"],
    ["live-sources.json", JSON.stringify({ generatedAt, liveSources: data.liveSources }, null, 2) + "\n"]
  ];
  for (const [name, content] of outputs) {
    const target = path.join(outputDir, name);
    const temp = `${target}.tmp`;
    await fs.writeFile(temp, content, "utf8");
    await fs.rename(temp, target);
  }

  for (const warning of data.warnings) console.warn(`WARN: ${warning}`);
  console.log(`转换成功：${data.sources.length} 个点播源，${data.liveSources.length} 个直播源。`);
  console.log(`输出目录：${outputDir}`);
}

main().catch(err => {
  if (!process.exitCode) process.exitCode = 1;
  console.error(err?.stack || String(err));
});
