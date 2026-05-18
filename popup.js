function normalizeJournalName(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[《》<>\[\]【】]/g, "")
    .replace(/[（）]/g, m => (m === "（" ? "(" : ")"))
    .replace(/[·•]/g, "")
    .replace(/[&＆]/g, "and")
    .replace(/[\s\n\r\t：:，,。.;；\-–—_\/]/g, "")
    .trim();
}

async function loadJson(path) {
  const url = chrome.runtime.getURL(path);
  const res = await fetch(url);
  return await res.json();
}

async function getAllData() {
  const [base, stats, store] = await Promise.all([
    loadJson("data/unified_journals.json"),
    loadJson("data/data_stats.json"),
    chrome.storage.local.get(["userJournalData", "enableRuc", "enableSchool", "enableMeta"])
  ]);
  const m = new Map();
  base.forEach(x => m.set(normalizeJournalName(x.name), x));
  (store.userJournalData || []).forEach(x => {
    const key = normalizeJournalName(x.name);
    m.set(key, { ...(m.get(key) || {}), ...x });
  });
  return { data: Array.from(m.values()), stats, store };
}

function badge(text, cls="") {
  return `<span class="badge ${cls}">${text}</span>`;
}

function render(item) {
  const result = document.getElementById("result");
  if (!item) {
    result.innerHTML = `<div class="muted">输入期刊名查询。支持中文期刊、学校国际 A+/A/A-/B 列表，以及根据 2017 目录推断的学院 C 类。</div>`;
    return;
  }

  result.innerHTML = `
    <div><strong>${item.name || ""}</strong></div>
    <div class="badges">
      ${item.pamLevel ? badge(`人大公管 ${item.pamLevel}`, `level-${String(item.pamLevel).replace("+", "plus").toLowerCase()}`) : ""}
      ${item.school2022Level ? badge(item.school2022Level.replace("学校", "人大"), "school") : ""}
      ${!item.school2022Level && item.school2017Core ? badge("人大2017核心", "school-old") : ""}
      ${item.cssci ? badge(item.cssci, "meta") : ""}
      ${item.cas ? badge(`中科院 ${item.cas}`, "meta") : ""}
      ${item.impactFactor ? badge(`IF ${item.impactFactor}`, "meta") : ""}
    </div>
    <div class="muted">${item.pamCategory || ""}${item.cn ? "｜CN " + item.cn : ""}</div>
    <div class="muted">${item.school2022Category || item.school2017Category || ""}</div>
    <div class="source">${item.pamSource || item.school2022Source || item.school2017Source || ""}</div>
  `;
}

document.addEventListener("DOMContentLoaded", async () => {
  const { data, stats, store } = await getAllData();
  const search = document.getElementById("search");
  const enableRuc = document.getElementById("enableRuc");
  const enableSchool = document.getElementById("enableSchool");
  const enableMeta = document.getElementById("enableMeta");
  const showMultipleHits = document.getElementById("showMultipleHits");
  const statBox = document.getElementById("statBox");

  enableRuc.checked = store.enableRuc !== false;
  enableSchool.checked = store.enableSchool !== false;
  enableMeta.checked = store.enableMeta !== false;
  if (showMultipleHits) showMultipleHits.checked = store.showMultipleHits === true;

  enableRuc.addEventListener("change", () => chrome.storage.local.set({ enableRuc: enableRuc.checked }));
  enableSchool.addEventListener("change", () => chrome.storage.local.set({ enableSchool: enableSchool.checked }));
  enableMeta.addEventListener("change", () => chrome.storage.local.set({ enableMeta: enableMeta.checked }));
  if (showMultipleHits) showMultipleHits.addEventListener("change", () => chrome.storage.local.set({ showMultipleHits: showMultipleHits.checked }));

  statBox.textContent = `已载入 ${stats.unified_count} 条合并期刊记录；PDF抽取：学校2022 ${stats.school_2022_extracted_count} 条，学校2017 ${stats.school_2017_extracted_count} 条。`;

  search.addEventListener("input", () => {
    const q = normalizeJournalName(search.value);
    if (!q) return render(null);
    const hit = data.find(x => normalizeJournalName(x.name) === q || (x.aliases || []).some(a => normalizeJournalName(a) === q))
      || data.find(x => normalizeJournalName(x.name).includes(q) || q.includes(normalizeJournalName(x.name)));
    render(hit);
  });

  render(null);
});
