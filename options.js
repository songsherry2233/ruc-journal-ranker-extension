const input = document.getElementById("jsonInput");
const msg = document.getElementById("msg");

function setMsg(text, ok = true) {
  msg.textContent = text;
  msg.style.color = ok ? "#047857" : "#b91c1c";
}

document.getElementById("save").addEventListener("click", async () => {
  try {
    const data = JSON.parse(input.value || "[]");
    if (!Array.isArray(data)) throw new Error("必须是 JSON 数组。");
    for (const item of data) {
      if (!item.name) throw new Error("每条数据都必须有 name 字段。");
    }
    await chrome.storage.local.set({ userJournalData: data });
    setMsg(`已保存 ${data.length} 条自定义期刊数据。刷新学术网页后生效。`);
  } catch (e) {
    setMsg(`保存失败：${e.message}`, false);
  }
});

document.getElementById("clear").addEventListener("click", async () => {
  await chrome.storage.local.set({ userJournalData: [] });
  input.value = "[]";
  setMsg("已清空自定义数据。");
});

document.getElementById("loadCurrent").addEventListener("click", async () => {
  const obj = await chrome.storage.local.get(["userJournalData"]);
  input.value = JSON.stringify(obj.userJournalData || [], null, 2);
  setMsg("已读取当前保存的数据。");
});

document.addEventListener("DOMContentLoaded", async () => {
  const obj = await chrome.storage.local.get(["userJournalData"]);
  input.value = JSON.stringify(obj.userJournalData || [], null, 2);
});


// ===== v3.9 WoS CSV Importer =====
function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const next = line[i + 1];
    if (ch === '"' && inQuotes && next === '"') {
      cur += '"';
      i++;
    } else if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map(x => x.trim());
}

function parseCsv(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n").filter(x => x.trim());
  if (!lines.length) return [];
  const headers = parseCsvLine(lines[0]).map(h => h.trim());
  const rows = [];
  for (const line of lines.slice(1)) {
    const vals = parseCsvLine(line);
    const obj = {};
    headers.forEach((h, i) => obj[h] = vals[i] || "");
    rows.push(obj);
  }
  return rows;
}

function pickField(row, names) {
  const keys = Object.keys(row);
  for (const n of names) {
    const exact = keys.find(k => k.toLowerCase().trim() === n.toLowerCase().trim());
    if (exact && row[exact]) return row[exact];
  }
  for (const n of names) {
    const fuzzy = keys.find(k => k.toLowerCase().includes(n.toLowerCase()));
    if (fuzzy && row[fuzzy]) return row[fuzzy];
  }
  return "";
}

function detectWosIndex(row) {
  const blob = Object.values(row).join(" ").toUpperCase();
  const indexes = [];
  if (blob.includes("SSCI") || blob.includes("SOCIAL SCIENCES CITATION INDEX")) indexes.push("SSCI");
  if (blob.includes("SCIE") || blob.includes("SCI-EXPANDED") || blob.includes("SCIENCE CITATION INDEX EXPANDED")) indexes.push("SCIE");
  if (blob.includes("A&HCI") || blob.includes("AHCI") || blob.includes("ARTS & HUMANITIES CITATION INDEX")) indexes.push("A&HCI");
  if (blob.includes("ESCI") || blob.includes("EMERGING SOURCES CITATION INDEX")) indexes.push("ESCI");
  return indexes.length ? Array.from(new Set(indexes)).join(";") : "WoS Core Collection";
}

function wosRowsToJournalData(rows) {
  const out = [];
  const seen = new Set();

  for (const row of rows) {
    const title = pickField(row, [
      "Journal title", "Full Journal Title", "Journal Title", "Title", "Source Title", "Journal Name", "Publication Name"
    ]);
    if (!title) continue;
    const name = title.replace(/\s+/g, " ").trim();
    const key = name.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const issn = pickField(row, ["ISSN", "Print ISSN"]);
    const eissn = pickField(row, ["eISSN", "E-ISSN", "Electronic ISSN"]);
    const category = pickField(row, ["Web of Science Categories", "Category", "Categories", "WoS Category"]);
    const indexedBy = detectWosIndex(row);

    out.push({
      name,
      aliases: [],
      issn,
      eissn,
      indexedBy,
      coreCSource: `Clarivate Master Journal List: ${indexedBy}`,
      pamLevel: "C",
      pamCategory: "SCI/SSCI/A&HCI来源期刊",
      pamSource: "学院C类兜底：Clarivate Web of Science Core Collection title list",
      source: "User imported Clarivate Master Journal List CSV",
      coreCategory: category
    });
  }
  return out;
}

async function getCurrentUserJournalData() {
  const obj = await chrome.storage.local.get(["userJournalData"]);
  return Array.isArray(obj.userJournalData) ? obj.userJournalData : [];
}

function mergeByName(oldList, newList) {
  const map = new Map();
  const norm = s => String(s || "").toLowerCase().replace(/[\s\-–—:：,，.;；'"“”‘’《》]/g, "");
  for (const item of oldList) {
    if (item && item.name) map.set(norm(item.name), item);
  }
  for (const item of newList) {
    if (!item || !item.name) continue;
    const k = norm(item.name);
    const old = map.get(k) || {};
    // 不降级：如果已有 A+/A/B，保留；否则设 C
    const oldLevel = String(old.pamLevel || old.rucLevel || old.level || "").toUpperCase();
    const keepOldLevel = ["A+", "A", "A-", "B"].includes(oldLevel);
    map.set(k, {
      ...old,
      ...item,
      pamLevel: keepOldLevel ? oldLevel : (old.pamLevel || item.pamLevel || "C"),
      aliases: Array.from(new Set([...(old.aliases || []), ...(item.aliases || [])]))
    });
  }
  return Array.from(map.values());
}

async function importWosCsv(previewOnly=false) {
  const textarea = document.getElementById("wosCsvInput");
  const msg = document.getElementById("wosImportMsg");
  if (!textarea || !msg) return;

  try {
    const rows = parseCsv(textarea.value);
    const journals = wosRowsToJournalData(rows);
    if (previewOnly) {
      msg.textContent = `可解析 ${journals.length} 条 WoS title list 记录。`;
      msg.style.color = "#2563eb";
      return;
    }
    const current = await getCurrentUserJournalData();
    const merged = mergeByName(current, journals);
    await chrome.storage.local.set({ userJournalData: merged });
    msg.textContent = `已导入 ${journals.length} 条 WoS 记录；当前自定义库共 ${merged.length} 条。刷新网页后生效。`;
    msg.style.color = "#047857";
  } catch (e) {
    msg.textContent = `导入失败：${e.message}`;
    msg.style.color = "#b91c1c";
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const importBtn = document.getElementById("importWosCsv");
  const previewBtn = document.getElementById("previewWosCsv");
  if (importBtn) importBtn.addEventListener("click", () => importWosCsv(false));
  if (previewBtn) previewBtn.addEventListener("click", () => importWosCsv(true));
});
