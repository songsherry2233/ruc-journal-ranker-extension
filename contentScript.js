/**
 * RUC PAM Journal Ranker - content script v3.7
 *
 * v3.7 重点：
 * 1. 所有期刊名默认精确匹配，禁止子串匹配；
 *    例如“广东社会科学”不会再误命中“社会科学”。
 * 2. Google Scholar 等 citation 行会先提取可能的刊名，再精确匹配；
 *    例如 “作者 - Journal of Rural Studies, 1985 - Elsevier” 会提取 Journal of Rural Studies。
 * 3. C 类兜底：
 *    如果记录不属于学院 A+/A/B，但有 school2017、CSSCI、CSCD、SCI、SSCI、A&HCI、EI 等核心来源标识，
 *    自动映射为“人大公管 C”。
 * 4. ScienceDirect / Google Scholar / CNKI 多平台适配。
 */

const RUC_BADGE_LINE = "ruc-pam-badge-line";
const RUC_BADGE_DONE = "data-ruc-pam-v42-done";
const RUC_FLOAT_ID = "ruc-pam-floating-detected-badge";
const DEBUG = false;

function log(...args) {
  if (DEBUG) console.log("[RUC PAM v3.7]", ...args);
}

function normalizeJournalName(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[《》<>\[\]【】]/g, "")
    .replace(/[（）]/g, m => m === "（" ? "(" : ")")
    .replace(/[–—]/g, "-")
    .replace(/[·•]/g, "·")
    .replace(/&/g, "and")
    .replace(/\band\b/g, "and")
    .replace(/\s+/g, "")
    .replace(/[：:，,。.;；"'“”‘’]/g, "")
    .trim();
}

function normalizeDisplayName(s) {
  return String(s || "")
    .replace(/[《》【】]/g, "")
    .replace(/[“”]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeLevel(level) {
  return String(level || "")
    .replace(/\s+/g, "")
    .replace("Ａ", "A")
    .replace("＋", "+")
    .toUpperCase();
}

const LEVEL_WEIGHT = { "A+": 500, "A": 400, "A-": 350, "B": 300, "C": 200 };

function levelWeight(level) {
  return LEVEL_WEIGHT[normalizeLevel(level)] || 0;
}

function preferLevel(a, b) {
  return levelWeight(a) >= levelWeight(b) ? a : b;
}

function isABLevel(level) {
  const lv = normalizeLevel(level);
  return lv === "A+" || lv === "A" || lv === "A-" || lv === "B";
}

async function loadOptionalJson(path) {
  try {
    const url = chrome.runtime.getURL(path);
    const res = await fetch(url);
    if (!res.ok) return [];
    return await res.json();
  } catch (e) {
    return [];
  }
}

async function getUserSettings() {
  const obj = await chrome.storage.local.get([
    "userJournalData",
    "enableRuc",
    "enableMeta",
    "enableSchool",
    "showMultipleHits"
  ]);
  return {
    userJournalData: Array.isArray(obj.userJournalData) ? obj.userJournalData : [],
    enableRuc: obj.enableRuc !== false,
    enableMeta: obj.enableMeta !== false,
    enableSchool: obj.enableSchool !== false,
    showMultipleHits: obj.showMultipleHits === true
  };
}

function hasCoreCSource(item) {
  const joined = [
    item.school2017Level,
    item.school2017Source,
    item.school2022Level,
    item.school2022Source,
    item.cssci,
    item.cscd,
    item.sci,
    item.ssci,
    item.ahci,
    item.ei,
    item.index,
    item.indexedBy,
    item.database,
    item.source,
    item.coreSource,
    item.core,
    item.tags
  ].filter(Boolean).join(" ").toLowerCase();

  if (item.isSCI || item.isSSCI || item.isCSCD || item.isCSSCI || item.isEI || item.isAHCI) return true;

  return (
    joined.includes("school2017") ||
    joined.includes("2017") && joined.includes("核心") ||
    joined.includes("cssci") ||
    joined.includes("cscd") ||
    joined.includes("sci") ||
    joined.includes("ssci") ||
    joined.includes("a&hci") ||
    joined.includes("ahci") ||
    joined.includes("ei") ||
    joined.includes("复印报刊资料") ||
    joined.includes("人文社科学术文摘") ||
    joined.includes("人大评价研究中心")
  );
}

function derivePamLevel(item) {
  const explicit = item.rucLevel || item.pamLevel || item.level;
  if (explicit) return explicit;

  const schoolLevel = String(item.schoolLevel || item.school2022Level || item.school2017Level || "");
  const sourceBlob = [
    item.school2017Level, item.school2017Source, item.school2022Level, item.school2022Source,
    item.cssci, item.cscd, item.sci, item.ssci, item.ahci, item.ei,
    item.index, item.indexedBy, item.database, item.source, item.coreSource, item.core, item.tags
  ].filter(Boolean).join(" ").toLowerCase();

  // 只有国际期刊按学校国际分类直接对接学院 A+/A/B
  if (schoolLevel.includes("国际A+")) return "A+";
  if (schoolLevel.includes("国际A-")) return "A";
  if (schoolLevel.includes("国际A")) return "A";
  if (schoolLevel.includes("国际B")) return "B";

  // 中文学校 A/B 如果没有学院显式 pamLevel，不再自动映射 A/B，只兜底 C
  if (
    schoolLevel.includes("中文A") ||
    schoolLevel.includes("中文B") ||
    schoolLevel.includes("中文C") ||
    sourceBlob.includes("school2017") ||
    (sourceBlob.includes("2017") && sourceBlob.includes("核心")) ||
    sourceBlob.includes("cssci") ||
    sourceBlob.includes("cscd") ||
    sourceBlob.includes("ssci") ||
    sourceBlob.includes("sci") ||
    sourceBlob.includes("a&hci") ||
    sourceBlob.includes("ahci") ||
    sourceBlob.includes("ei") ||
    sourceBlob.includes("复印报刊资料") ||
    sourceBlob.includes("人文社科学术文摘") ||
    sourceBlob.includes("人大评价研究中心")
  ) return "C";

  if (item.isSCI || item.isSSCI || item.isCSCD || item.isCSSCI || item.isEI || item.isAHCI) return "C";

  return "";
}

function mergeJournalRecord(old, item, sourceType) {
  const out = { ...(old || {}) };
  out.name = out.name || item.name;

  const pamLevel = derivePamLevel(item);
  const schoolLevel = item.schoolLevel || item.school2022Level || item.school2017Level;

  if (pamLevel) {
    out.rucLevel = out.rucLevel ? preferLevel(out.rucLevel, pamLevel) : pamLevel;
  }

  if (schoolLevel) {
    if (!out.schoolLevel || String(out.schoolLevel).includes("2017")) {
      out.schoolLevel = schoolLevel;
    }
  }

  if ((item.rucCategory || item.pamCategory) && !out.rucCategory) out.rucCategory = item.rucCategory || item.pamCategory;
  if ((item.category || item.school2022Category || item.school2017Category) && !out.category) {
    out.category = item.category || item.school2022Category || item.school2017Category;
  }

  if (item.cn && !out.cn) out.cn = item.cn;
  if (item.issn && !out.issn) out.issn = item.issn;
  if (item.cas && !out.cas) out.cas = item.cas;
  if (item.impactFactor && !out.impactFactor) out.impactFactor = item.impactFactor;
  if (item.cssci && !out.cssci) out.cssci = item.cssci;
  if (item.cscd && !out.cscd) out.cscd = item.cscd;
  if (item.sci && !out.sci) out.sci = item.sci;
  if (item.ssci && !out.ssci) out.ssci = item.ssci;

  const source = item.source || item.pamSource || item.school2022Source || item.school2017Source || item.coreSource;
  if (source && !out.source) out.source = source;

  out.aliases = Array.from(new Set([...(out.aliases || []), ...(item.aliases || [])].filter(Boolean)));
  out.sourceType = out.sourceType ? `${out.sourceType},${sourceType}` : sourceType;
  return out;
}

function buildIndex(unifiedList, rucList, metaList, userList) {
  const index = new Map();

  function upsert(item, sourceType) {
    if (!item || !item.name) return;
    const key = normalizeJournalName(item.name);
    if (!key || key.length < 2) return;
    index.set(key, mergeJournalRecord(index.get(key), item, sourceType));
  }

  (unifiedList || []).forEach(x => upsert(x, "unified"));

  (rucList || []).forEach(x => upsert({
    name: x.name,
    rucLevel: x.rucLevel || x.pamLevel || x.level,
    rucCategory: x.rucCategory || x.pamCategory || x.category,
    cn: x.cn,
    source: x.source
  }, "ruc"));

  (metaList || []).forEach(x => upsert(x, "meta"));
  (userList || []).forEach(x => upsert(x, "user"));

  for (const item of Array.from(index.values())) {
    for (const alias of item.aliases || []) {
      const k = normalizeJournalName(alias);
      if (k) index.set(k, mergeJournalRecord(index.get(k), item, "alias"));
    }
  }

  return index;
}

function levelClass(level) {
  const lv = normalizeLevel(level);
  if (lv === "A+") return "ruc-level-aplus";
  if (lv === "A") return "ruc-level-a";
  if (lv === "A-") return "ruc-level-aminus";
  if (lv === "B") return "ruc-level-b";
  if (lv === "C") return "ruc-level-c";
  return "ruc-level-unknown";
}

function createChip(text, className, title) {
  const chip = document.createElement("span");
  chip.className = `ruc-pam-chip ${className}`;
  chip.textContent = text;
  if (title) chip.title = title;
  return chip;
}

function createBadgeLine(item, settings) {
  const line = document.createElement("span");
  line.className = RUC_BADGE_LINE;
  line.setAttribute("data-ruc-pam-journal", item.name || "");

  const title = [
    item.name,
    item.rucCategory || item.category,
    item.cn ? `CN ${item.cn}` : "",
    item.issn ? `ISSN ${item.issn}` : "",
    item.source || ""
  ].filter(Boolean).join("｜");

  if (settings.enableRuc && item.rucLevel) {
    const lv = normalizeLevel(item.rucLevel);
    line.appendChild(createChip(`人大公管 ${lv}`, levelClass(lv), title));
  }

  if (settings.enableSchool && item.schoolLevel) {
    const schoolText = String(item.schoolLevel).replace(/^学校/, "");
    line.appendChild(createChip(`人大${schoolText}`, "ruc-school", title));
  }

  if (settings.enableMeta && item.cssci) line.appendChild(createChip("CSSCI", "ruc-meta", title));
  if (settings.enableMeta && item.cscd) line.appendChild(createChip("CSCD", "ruc-meta", title));
  if (settings.enableMeta && item.sci) line.appendChild(createChip("SCI", "ruc-meta", title));
  if (settings.enableMeta && item.ssci) line.appendChild(createChip("SSCI", "ruc-meta", title));
  if (settings.enableMeta && item.cas) line.appendChild(createChip(`中科院 ${item.cas}`, "ruc-meta", title));
  if (settings.enableMeta && item.impactFactor) line.appendChild(createChip(`IF ${item.impactFactor}`, "ruc-meta", title));

  if (!line.childNodes.length && item.name) {
    line.appendChild(createChip(`已识别：${item.name}`, "ruc-meta", title));
  }

  return line.childNodes.length ? line : null;
}

function isElementVisible(el) {
  if (!el || !(el instanceof Element)) return false;
  const rect = el.getBoundingClientRect();
  const style = window.getComputedStyle(el);
  return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
}

function extractJournalCandidates(text, context = "") {
  const raw = normalizeDisplayName(text);
  const candidates = new Set();

  function add(x) {
    x = normalizeDisplayName(x);
    if (!x) return;
    x = x.replace(/&nbsp;/gi, " ");
    x = x.replace(/^[\-—–:：,，;；]+|[\-—–:：,，;；]+$/g, "").trim();
    x = x.replace(/^(\[?期刊\]?|\[?报纸\]?|\[?会议\]?|\[?图书\]?)/g, "").trim();
    x = x.replace(/^(来源期刊|来源|出处|刊名|期刊|Journal|Source)\s*[:：]\s*/i, "").trim();
    x = x.replace(/\s+/g, " ");
    if (x.length >= 2 && x.length <= 180) candidates.add(x);
  }

  add(raw);

  // CNKI / 超星发现: 来源/出处/刊名字段，形如：出处：中国土地科学 2018...
  const cnkiSourcePatterns = [
    /(?:来源期刊|来源|出处|刊名|期刊)\s*[:：]\s*([^\n\r；;]+)/gi,
    /(?:Journal|Source)\s*[:：]\s*([^\n\r；;]+)/gi
  ];
  for (const p of cnkiSourcePatterns) {
    let m;
    while ((m = p.exec(raw))) {
      let s = m[1].trim();
      s = s.replace(/[，,]\s*\d{4}.*$/g, "");
      s = s.replace(/\s+\d{4}.*$/g, "");
      s = s.replace(/\s*第?\d+\s*(卷|期).*$/g, "");
      s = s.replace(/\s*(年|第).*$/g, "");
      add(s);
    }
  }

  // 书名号/引号中的中文刊名
  const bracketPatterns = [
    /《([^》]{2,100})》/g,
    /“([^”]{2,100})”/g,
    /"([^"]{2,100})"/g
  ];
  for (const p of bracketPatterns) {
    let m;
    while ((m = p.exec(raw))) add(m[1]);
  }

  // Google Scholar: Author - Journal Name, 1985 - Publisher
  if (raw.includes(" - ")) {
    const parts = raw.split(/\s+-\s+/).map(x => x.trim()).filter(Boolean);
    if (parts.length >= 2) {
      let mid = parts[1];
      mid = mid.replace(/[，,]\s*\d{4}.*$/g, "").trim();
      add(mid);
    }
  }

  // CNKI详情页 / 超星发现 zylist_font:
  // 中国土地科学 2015 第29卷 第2期 pp.30-37 1001-8158
  // 中国土地科学，2015,29(02)
  let t = raw
    .replace(/[，,]\s*\d{4}.*$/g, "")
    .replace(/\s+\d{4}(\s|[-/年]).*$/g, "")
    .replace(/\s+第?\d+\s*(卷|期).*$/g, "")
    .replace(/\s+pp\.?.*$/i, "")
    .replace(/\s+p\.?.*$/i, "")
    .replace(/\s+\d{4}-\d{4}.*$/g, "")
    .replace(/\s+\d{4}\s*第.*$/g, "")
    .replace(/Volume\s+\d+.*$/i, "")
    .replace(/Vol\.?\s*\d+.*$/i, "")
    .replace(/Issue\s+\d+.*$/i, "")
    .trim();
  add(t);

  // ScienceDirect URL /journal/journal-of-rural-studies 推导
  if (/scienceDirectHref/i.test(context)) {
    add(raw.split("-").map(w => w ? w[0].toUpperCase() + w.slice(1) : "").join(" "));
  }

  
  // v4.2 超星发现真实元数据行：湖州职业技术学院学报 2026 第1期 pp.78-83 1672-2388
  // 抽取最前面的刊名部分。
  const zhizhenMeta = raw.match(/^(.+?)\s+\d{4}\s+(第?\d+卷\s+)?第?\d+期\b/i);
  if (zhizhenMeta && zhizhenMeta[1]) add(zhizhenMeta[1]);

  const zhizhenMeta2 = raw.match(/^(.+?)\s+\d{4}\s+第?\d+卷\b/i);
  if (zhizhenMeta2 && zhizhenMeta2[1]) add(zhizhenMeta2[1]);

  return Array.from(candidates);
}

function findBestJournal(text, index, context = "") {
  const candidates = extractJournalCandidates(text, context);
  const hits = [];

  for (const cand of candidates) {
    const key = normalizeJournalName(cand);
    if (!key) continue;

    // v3.7 核心：只允许精确匹配，不允许 includes 子串匹配
    const item = index.get(key);
    if (item) {
      let score = key.length;
      if (/journal|publication|source|citation|cnki|sciencedirect|scholar/i.test(context)) score += 60;
      if (normalizeJournalName(item.name) === key) score += 200;
      if (item.issn && String(text).includes(item.issn)) score += 100;
      if (item.cn && String(text).includes(item.cn)) score += 100;
      score += Math.min(levelWeight(item.rucLevel) / 100, 5);
      hits.push({ item, score, candidate: cand });
    }
  }

  if (!hits.length) return null;
  hits.sort((a, b) => b.score - a.score);
  log("exact match", hits[0].candidate, hits[0].item);
  return hits[0].item;
}

function insertBadgeAfter(anchor, item, settings, mode = "inline") {
  if (!anchor || !item) return false;

  const parent = anchor.parentElement || anchor;
  try {
    if (parent.querySelector && parent.querySelector(`.${RUC_BADGE_LINE}[data-ruc-pam-journal="${CSS.escape(item.name || "")}"]`)) {
      return true;
    }
  } catch (e) {}

  const badge = createBadgeLine(item, settings);
  if (!badge) return false;

  badge.classList.add(mode === "block" ? "ruc-pam-block" : "ruc-pam-inline");

  try {
    anchor.insertAdjacentElement("afterend", badge);
    return true;
  } catch (e) {
    try {
      parent.appendChild(badge);
      return true;
    } catch (e2) {
      return false;
    }
  }
}

function insertFloatingBadge(item, settings) {
  if (!item || document.getElementById(RUC_FLOAT_ID)) return false;
  const wrap = document.createElement("div");
  wrap.id = RUC_FLOAT_ID;

  const title = document.createElement("div");
  title.className = "ruc-pam-floating-title";
  title.textContent = item.name || "识别到期刊";

  const badge = createBadgeLine(item, settings);
  if (badge) wrap.appendChild(title), wrap.appendChild(badge);

  const close = document.createElement("button");
  close.textContent = "×";
  close.className = "ruc-pam-floating-close";
  close.addEventListener("click", () => wrap.remove());
  wrap.appendChild(close);

  document.body.appendChild(wrap);
  return true;
}

function candidateTextFromHref(href) {
  try {
    const u = new URL(href, location.href);
    const m = u.pathname.match(/\/journal\/([^/?#]+)/i);
    if (!m) return "";
    return m[1];
  } catch (e) {
    return "";
  }
}

function enhanceScienceDirect(index, settings) {
  if (!/sciencedirect\.com/i.test(location.hostname)) return false;

  const selectors = [
    ".publication-title",
    "[class*='publication-title' i]",
    "[class*='journal-title' i]",
    "[data-testid*='publication-title' i]",
    "a[href*='/journal/']",
    "header a",
    "header span",
    "header div",
    "h1",
    "h2",
    "h3"
  ];

  const candidates = [];
  selectors.forEach(sel => {
    try {
      document.querySelectorAll(sel).forEach(el => {
        if (!isElementVisible(el)) return;
        const txt = (el.innerText || el.textContent || "").trim();
        const hrefRaw = el.getAttribute && el.getAttribute("href") ? candidateTextFromHref(el.getAttribute("href")) : "";
        const textList = [];
        if (txt) textList.push({ text: txt, context: `ScienceDirect ${sel}` });
        if (hrefRaw) textList.push({ text: hrefRaw, context: `ScienceDirectHref ${sel}` });

        for (const obj of textList) {
          if (!obj.text || obj.text.length < 2 || obj.text.length > 220) continue;
          const item = findBestJournal(obj.text, index, obj.context);
          if (!item) continue;
          const rect = el.getBoundingClientRect();

          let score = 0;
          if (/publication-title|journal-title/i.test(sel)) score += 300;
          if (el.matches && el.matches("a[href*='/journal/']")) score += 220;
          if (rect.top >= 0 && rect.top < window.innerHeight * 0.7) score += 80;
          if (normalizeJournalName(obj.text) === normalizeJournalName(item.name)) score += 200;
          score -= Math.max(0, obj.text.length - 120);

          candidates.push({ el, item, score, text: obj.text, sel });
        }
      });
    } catch (e) {}
  });

  if (!candidates.length) return false;
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  const inserted = insertBadgeAfter(best.el, best.item, settings, "inline");
  if (!inserted) insertFloatingBadge(best.item, settings);

  return true;
}

function enhanceGoogleScholar(index, settings) {
  if (!/scholar\.google\./i.test(location.hostname)) return false;

  let done = false;
  document.querySelectorAll(".gs_ri").forEach(card => {
    if (card.getAttribute(RUC_BADGE_DONE) === "1") return;
    const src = card.querySelector(".gs_a");
    if (!src) return;
    const item = findBestJournal(src.innerText || "", index, "Google Scholar gs_a");
    if (!item) return;
    insertBadgeAfter(src, item, settings, "block");
    card.setAttribute(RUC_BADGE_DONE, "1");
    done = true;
  });
  return done;
}

function enhanceZhizhenDiscovery(index, settings) {
  if (!/zhizhen\.com|ss\.zhizhen\.com/i.test(location.hostname)) return false;

  // v4.2: 按真实 HTML 结构适配：
  // <div class="zyList"> ... <li><span class="fl col9">出处</span><i>：</i><div class="fl zylist_font">湖州职业技术学院学报 2026 第1期...</div></li>
  // 只优先识别 label 为“出处/来源/刊名/期刊”的 li，避免作者、关键词、摘要等 zylist_font 误扫。
  const hits = [];

  function pushHit(el, item, score, text, row) {
    hits.push({ el, item, score, text, row: row || el.closest(".zyList, li, tr, .result, .item, .list") || el.parentElement || el });
  }

  // 1) 最稳规则：zyList 卡片里的“出处/来源/刊名/期刊”行
  document.querySelectorAll(".zyList li, .zylist li, .zyList_right li").forEach(li => {
    if (!isElementVisible(li)) return;
    if (li.getAttribute(RUC_BADGE_DONE) === "1") return;

    const labelEl = li.querySelector("span.col9, span, label, b");
    const label = (labelEl?.innerText || labelEl?.textContent || "").replace(/\s+/g, "").trim();
    if (!/^(出处|来源|来源期刊|刊名|期刊)$/.test(label)) return;

    const valEl = li.querySelector(".zylist_font, .zyList_font, .fontlist, .value, div, span:last-child");
    if (!valEl || !isElementVisible(valEl)) return;

    const text = (valEl.innerText || valEl.textContent || "").replace(/\u00a0/g, " ").trim();
    if (!text || text.length < 2 || text.length > 260) return;

    const item = findBestJournal(text, index, `Zhizhen labeled ${label}`);
    if (!item) return;

    let score = 600;
    if (label === "出处") score += 80;
    if (/^\S+\s+\d{4}\s+第?\d+/.test(text)) score += 80;
    if (normalizeJournalName(text) === normalizeJournalName(item.name)) score += 240;
    score -= Math.max(0, text.length - 120) / 4;

    pushHit(valEl, item, score, text, li);
  });

  // 2) 次稳规则：孤立的 zylist_font 行，但必须长得像“期刊名 + 年份/卷期/ISSN”
  document.querySelectorAll(".zylist_font, .zyList_font").forEach(el => {
    if (!isElementVisible(el)) return;
    if (el.getAttribute(RUC_BADGE_DONE) === "1") return;

    const text = (el.innerText || el.textContent || "").replace(/\u00a0/g, " ").trim();
    if (!text || text.length < 2 || text.length > 260) return;

    const parentText = (el.closest("li")?.innerText || "").replace(/\s+/g, "");
    const looksLikeSource =
      /出处|来源|刊名|期刊/.test(parentText) ||
      /^\S+\s+\d{4}\s+第?\d+(卷|期)/.test(text) ||
      /^\S+[，,]\s*\d{4}/.test(text) ||
      /\d{4}-\d{4}/.test(text);

    if (!looksLikeSource) return;

    const item = findBestJournal(text, index, `Zhizhen zylist_font`);
    if (!item) return;

    let score = 300;
    if (/出处|来源|刊名|期刊/.test(parentText)) score += 200;
    if (/^\S+\s+\d{4}\s+第?\d+/.test(text)) score += 100;
    if (text.length < 120) score += 40;
    score -= Math.max(0, text.length - 140) / 4;

    pushHit(el, item, score, text, el.closest("li, .zyList") || el);
  });

  // 3) 兜底规则：整条 zyList 卡片中寻找“出处”行
  document.querySelectorAll(".zyList, .zylist").forEach(card => {
    if (!isElementVisible(card)) return;
    if (card.querySelector(`.${RUC_BADGE_LINE}`)) return;

    const lines = (card.innerText || "").replace(/\u00a0/g, " ").split(/\n+/).map(s => s.trim()).filter(Boolean);
    const sourceLine = lines.find(s => /^(出处|来源|刊名|期刊)\s*[：:]/.test(s));
    if (!sourceLine) return;

    const item = findBestJournal(sourceLine, index, "Zhizhen card source line");
    if (!item) return;

    const anchor = card.querySelector(".zylist_font, .zyList_font") || card.querySelector(".card_name") || card;
    pushHit(anchor, item, 180, sourceLine, card);
  });

  if (!hits.length) return false;
  hits.sort((a, b) => b.score - a.score);

  let inserted = 0;
  const seenRows = new Set();

  for (const hit of hits) {
    const row = hit.row || hit.el.closest(".zyList, li, tr, .result, .item, .list") || hit.el.parentElement || hit.el;
    const rowKey = row.getAttribute("data-ruc-row-key") || Math.random().toString(36).slice(2);
    row.setAttribute("data-ruc-row-key", rowKey);

    // 一条结果只标一次；但不同结果可以标同一期刊
    if (seenRows.has(rowKey)) continue;
    try {
      if (row.querySelector && row.querySelector(`.${RUC_BADGE_LINE}`)) continue;
    } catch (e) {}

    const ok = insertBadgeAfter(hit.el, hit.item, settings, "inline");
    if (ok) {
      hit.el.setAttribute(RUC_BADGE_DONE, "1");
      row.setAttribute(RUC_BADGE_DONE, "1");
      seenRows.add(rowKey);
      inserted += 1;
    }

    if (inserted >= 40) break;
  }

  return inserted > 0;
}

function enhanceCNKI(index, settings) {
  if (!/cnki|ki\.net|cnki\.net|ruc\.edu/i.test(location.hostname)) return false;

  const candidateSelectors = [
    "#journalName",
    "[id*='journal' i]",
    "[class*='journal' i]",
    "[class*='source' i]",
    ".wx-tit",
    ".top-tip",
    ".sourinfo",
    ".doc-source",
    ".result-table-list tr",
    ".result-table-list td",
    ".result-list",
    ".list-item",
    ".literature-list",
    ".essayBox",
    ".result",
    ".info",
    ".middle",
    ".content",
    ".name",
    ".source",
    "td",
    "li",
    "p",
    "span",
    "a",
    "div"
  ];

  const nodes = new Set();
  candidateSelectors.forEach(sel => {
    try {
      document.querySelectorAll(sel).forEach(el => nodes.add(el));
    } catch (e) {}
  });

  const scored = [];
  nodes.forEach(el => {
    if (!isElementVisible(el)) return;
    if (el.getAttribute(RUC_BADGE_DONE) === "1") return;

    const text = (el.innerText || el.textContent || "").trim();
    if (!text || text.length < 2 || text.length > 650) return;

    const item = findBestJournal(text, index, `CNKI ${el.tagName || ""} ${el.id || ""} ${el.className || ""}`);
    if (!item) return;

    const rect = el.getBoundingClientRect();
    let score = 0;
    const hint = `${el.id || ""} ${el.className || ""}`.toLowerCase();

    if (/来源|出处|刊名|期刊/.test(text)) score += 220;
    if (/journal|source|sour|刊名|来源|出处/.test(hint)) score += 180;
    if (normalizeJournalName(text) === normalizeJournalName(item.name)) score += 250;
    if (rect.top >= 0 && rect.top < window.innerHeight * 0.9) score += 60;
    if (text.length < 80) score += 40;
    score -= Math.max(0, text.length - 160) / 3;

    scored.push({ el, item, score, text });
  });

  if (!scored.length) return false;

  scored.sort((a, b) => b.score - a.score);

  let insertedAny = false;
  const insertedKeys = new Set();

  for (const hit of scored) {
    const key = normalizeJournalName(hit.item.name);
    const rectKey = `${Math.round(hit.el.getBoundingClientRect().top)}-${Math.round(hit.el.getBoundingClientRect().left)}-${key}`;
    if (insertedKeys.has(rectKey)) continue;

    const parent = hit.el.closest("tr, li, .result, .result-list, .list-item, .essayBox, .content, .middle") || hit.el.parentElement || hit.el;
    try {
      if (parent.querySelector && parent.querySelector(`.${RUC_BADGE_LINE}[data-ruc-pam-journal="${CSS.escape(hit.item.name || "")}"]`)) continue;
    } catch (e) {}

    const ok = insertBadgeAfter(hit.el, hit.item, settings, "inline");
    if (ok) {
      hit.el.setAttribute(RUC_BADGE_DONE, "1");
      insertedAny = true;
      insertedKeys.add(rectKey);
    }

    if (insertedKeys.size >= 30) break;
  }

  return insertedAny;
}

function getGenericContainers() {
  const selectors = [
    ".result",
    ".result-item",
    ".paper-item",
    "[class*='citation' i]",
    "[class*='journal' i]",
    "[class*='publication' i]",
    "[class*='source' i]",
    "article",
    "li[class]",
    "div[class*='article' i]",
    "div[class*='result' i]"
  ];
  const nodes = new Set();
  selectors.forEach(sel => {
    try { document.querySelectorAll(sel).forEach(n => nodes.add(n)); } catch (e) {}
  });
  return Array.from(nodes).filter(n => {
    const text = (n.innerText || "").trim();
    return text.length >= 4 && text.length <= 1500 && isElementVisible(n);
  });
}

function enhanceGeneric(index, settings) {
  let done = false;
  getGenericContainers().forEach(node => {
    if (node.getAttribute(RUC_BADGE_DONE) === "1") return;

    let source = node.querySelector("[class*='journal' i], [class*='publication' i], [class*='source' i], [class*='citation' i]");
    if (!source) source = node;

    const text = (source.innerText || source.textContent || "").trim();
    if (!text) return;

    const item = findBestJournal(text, index, "generic");
    if (!item) return;

    insertBadgeAfter(source, item, settings, "block");
    node.setAttribute(RUC_BADGE_DONE, "1");
    done = true;
  });
  return done;
}

function enhanceAll(index, settings) {
  const sd = enhanceScienceDirect(index, settings);
  const gs = enhanceGoogleScholar(index, settings);
  const zhizhen = enhanceZhizhenDiscovery(index, settings);
  const cnki = enhanceCNKI(index, settings);

  if (/sciencedirect\.com/i.test(location.hostname)) return sd;
  if (/zhizhen\.com|ss\.zhizhen\.com/i.test(location.hostname)) return zhizhen;
  return sd || gs || zhizhen || cnki || enhanceGeneric(index, settings);
}

function setupObserver(index, settings) {
  let timer = null;
  const run = () => {
    clearTimeout(timer);
    timer = setTimeout(() => enhanceAll(index, settings), 350);
  };

  enhanceAll(index, settings);
  setTimeout(() => enhanceAll(index, settings), 800);
  setTimeout(() => enhanceAll(index, settings), 1800);
  setTimeout(() => enhanceAll(index, settings), 3500);
  setTimeout(() => enhanceAll(index, settings), 6000);

  const observer = new MutationObserver(run);
  observer.observe(document.documentElement || document.body, {
    childList: true,
    subtree: true,
    characterData: false
  });
}

(async function main() {
  try {
    const [unifiedList, rucList, metaList, settings] = await Promise.all([
      loadOptionalJson("data/unified_journals.json"),
      loadOptionalJson("data/ruc_pam_journals.json"),
      loadOptionalJson("data/journal_meta_sample.json"),
      getUserSettings()
    ]);

    const index = buildIndex(unifiedList, rucList, metaList, settings.userJournalData);
    window.__RUC_PAM_DEBUG__ = {
      index,
      normalizeJournalName,
      extractJournalCandidates,
      findBestJournal: (text) => findBestJournal(text, index, "manual debug"),
      enhance: () => enhanceAll(index, settings)
    };

    setupObserver(index, settings);
  } catch (err) {
    console.warn("[RUC PAM Journal Ranker v3.7] failed:", err);
  }
})();