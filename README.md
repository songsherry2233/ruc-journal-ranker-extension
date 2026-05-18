# RUC PAM Journal Ranker

一个 Chrome Manifest V3 插件，用于在学术网页中自动显示：

- 人民大学公共管理学院期刊等级：A+ / A / B / C
- 中国人民大学学校核心期刊目录等级：中文 A/B、国际 A+/A/A-/B
- 预留字段：中科院分区、影响因子、CSSCI
- 支持用户在选项页导入自定义 JSON 数据

## 本版更新

本版已根据你上传的 3 份 PDF 重新整理数据：

1. `公共管理学院核心期刊目录（2022年修订）.pdf`
   - 直接录入学院中文 A+、A、B 类期刊。
   - 根据说明，学校国际 A+ 对接学院国际 A+；学校国际 A、A- 对接学院国际 A；学校国际 B 对接学院国际 B。
   - 根据说明，2017 年人大核心目录及相关补充文件规定报刊可作为学院 C 类依据；插件中以 `人大公管 C` 显示，并在 tooltip/source 中提醒复核。

2. `人大list目录.pdf`
   - 抽取学校 2022 版中文 A、中文 B、国际 A+、国际 A、国际 A-、国际 B。

3. `中国人民大学核心期刊目录（2017年修订试行）.pdf`
   - 抽取 2017 核心目录，作为学院 C 类映射依据之一。

## 安装方法

1. 解压 zip。
2. 打开 Chrome：`chrome://extensions/`
3. 打开右上角“开发者模式”。
4. 点击“加载已解压的扩展程序”。
5. 选择 `ruc-journal-ranker-extension` 文件夹。
6. 打开 Google Scholar、知网、万方或普通学术网页，出现目录内期刊名时会自动插入徽章。

## 数据文件

- `data/unified_journals.json`：合并后的主数据，插件默认读取它。
- `data/ruc_pam_journals.json`：初始整理的学院中文 A+、A、B 类目录。
- `data/school_2022_extracted.json`：从 2022 学校目录 PDF 抽取的数据。
- `data/school_2017_extracted.json`：从 2017 学校目录 PDF 抽取的数据。
- `data/data_stats.json`：抽取数量统计。

## 自定义数据格式

进入插件选项页，粘贴 JSON 数组：

```json
[
  {
    "name": "Journal of Public Administration Research and Theory",
    "aliases": ["JPART"],
    "pamLevel": "A+",
    "school2022Level": "学校国际A+",
    "cas": "1区",
    "impactFactor": "请填年份IF",
    "cssci": ""
  }
]
```

## 注意

中科院分区、JCR 影响因子、CSSCI 完整数据通常涉及年份、授权或数据库来源，本插件默认只提供字段结构和导入入口，不内置完整商业/受限数据。

PDF 表格抽取已经做了清洗，但国际期刊名称存在少量 PDF 原文断词/连词问题，例如 `ANDTHEORY`。插件检索时会去除空格和标点进行匹配，所以不影响常规识别。正式长期使用前，建议在 `data/unified_journals.json` 中对关键期刊人工核对一次。


## v0.3.0 修复说明

本版修复了在 Elsevier / Recommended articles 等页面中，由于扫描整个文章卡片或推荐区块导致同一位置同时显示 A+、A、B 的问题。

主要策略：

1. 移除 `article`、`li`、`tr`、`p` 等过宽选择器。
2. 优先读取 `journal`、`publication`、`source`、`citation` 等字段。
3. 默认只显示最可信的一个期刊命中。
4. 短中文刊名如“社会”“法学”“文史”必须有书名号或明确期刊字段才识别。
5. 弹窗里可打开“调试：同一位置显示多个候选命中”。


## v0.3.1 修复说明

v0.3.0 为防误伤收窄了扫描范围，部分 Elsevier / ScienceDirect 页面可能完全不显示。
v0.3.1 恢复了卡片级容器扫描，但仍然坚持同一卡片默认只显示一个最高置信匹配，避免 A+ / A / B 同时出现。

如果仍不显示：
1. 刷新网页；
2. 确认插件已重新加载；
3. 打开插件弹窗中的调试开关，查看是否有多个候选命中。


## v0.3.2 套件版修复说明

1. 增加平台定制规则：
   - ScienceDirect 正文页：.publication-title
   - CNKI 正文页：#journalName
   - Google Scholar 搜索结果：.gs_ri .gs_a

2. 保持默认只显示一个最可信匹配，不会再出现 A+/A/B 同时贴出。

3. 兼容原有人大公管/人大校级目录和用户自定义 JSON 数据。

4. 插件选项页仍可开启“调试：同一位置显示多个候选”。


## v0.3.4 稳定版说明

本版重写了 contentScript.js，重点解决：

1. ScienceDirect 正文页能查询但不显示的问题；
2. 期刊名位置不固定导致插入失败的问题；
3. A+ / A / B 多个徽章同时乱贴的问题；
4. ScienceDirect 页面 CSS 覆盖导致徽章不可见的问题。

核心策略：

- ScienceDirect：优先读取 `.publication-title`、`a[href*="/journal/"]`、页面顶部短文本，并把徽章插入期刊名附近；
- 若 ScienceDirect 插入失败，右上角显示固定浮层兜底；
- Google Scholar：读取 `.gs_ri .gs_a`；
- CNKI：读取 `#journalName`、journal/source 类字段；
- 默认每个位置只显示一个最高置信匹配；
- 浏览器控制台可运行 `window.__RUC_PAM_DEBUG__.enhance()` 手动触发识别。


## v0.3.5 字段映射修复

修复 v0.3.4 中“能识别期刊名但不显示等级，只显示已识别”的问题。

原因：
- `unified_journals.json` 中的字段是 `pamLevel`、`school2022Level`；
- v0.3.4 的显示脚本读取的是 `rucLevel`、`schoolLevel`；
- 因此匹配到了期刊名，但没有读取到等级。

修复：
- `pamLevel` → 人大公管等级；
- `school2022Level` / `school2017Level` → 人大校级目录等级；
- 校级标签显示为“人大国际A”“人大中文A”等。


## v0.3.6 精确匹配与 C 类兜底

1. 所有期刊名默认精确匹配，不再进行子串匹配。
   - “广东社会科学”不会再误命中“社会科学”。
   - “中国青年研究”不会再误命中“青年研究”。

2. Google Scholar 等 citation 行会先提取候选刊名，再精确匹配。
   - 例如 “作者 - Journal of Rural Studies, 1985 - Elsevier”
   - 会提取 “Journal of Rural Studies” 后再精确匹配。

3. C 类兜底逻辑：
   - 若记录不属于学院 A+/A/B；
   - 但带有 school2017、CSSCI、CSCD、SCI、SSCI、A&HCI、EI、人大复印报刊资料、人大评价研究中心等核心来源标识；
   - 自动显示为“人大公管 C”。

4. 注意：插件只能基于内置数据库和用户导入数据识别。
   - 若某 SCI/SSCI/CSCD 期刊不在数据库中，需要通过选项页导入，或后续补充完整来源列表。


## v0.3.7 数据库与规则修订

本版根据学校目录和学院目录做第一轮数据库修正：

1. 补入缺失的《马克思主义理论学科研究》，标为：
   - 人大公管 B
   - 人大中文B

2. 修正映射规则：
   - 学校国际A+ → 学院 A+
   - 学校国际A / A- → 学院 A
   - 学校国际B → 学院 B
   - 学院中文A+/A/B 单列目录 → 按学院等级
   - 学校中文A/B 但不在学院单列 A/B 目录 → 不自动标 A/B，按核心来源兜底 C

3. 把原先 pamLevel 空值的校级中文核心刊物改为 C 类兜底。

4. 清理部分 OCR 断行刊名，例如：
   - 中国人民大学学 报 → 中国人民大学学报
   - 中国临床心理学 杂志 → 中国临床心理学杂志
   - 现代传播(中国传 媒大学学报) → 现代传播(中国传媒大学学报)

5. 保留 v3.6 的精确匹配，避免“广东社会科学”误命中“社会科学”。


## v0.3.8 C刊补库基础版

1. 保留 v0.3.7 的精确匹配。
2. 新增 `coreCSource` 字段。
3. 补入 CSSCI 2023-2024 来源期刊基础库：
   - 已是学院 A+/A/B 的期刊不降级；
   - 其他期刊标为“人大公管 C + CSSCI”。
4. 补入 CSCD 2025-2026 来源期刊基础库：
   - 已是学院 A+/A/B 的期刊不降级；
   - 其他期刊标为“人大公管 C + CSCD”。
5. SCI / SSCI / A&HCI 暂不使用第三方转载表硬补，预留 Clarivate Master Journal List 导入接口。
6. 本版 `CSSCI` 标记数：269；`CSCD` 标记数：103。


## v0.3.9 WoS SCI/SSCI/A&HCI 导入版

重要说明：
- Clarivate 官方 SCI-Expanded、SSCI、A&HCI、ESCI title list 需要通过 Web of Science / Master Journal List 下载；
- 官方帮助说明这些 downloadable journal lists 包含 categories、ISSN/eISSN；
- 由于官方 CSV 下载入口需要访问权限/注册，本插件不伪造全量 SCI/SSCI/A&HCI 名单。

本版新增：
1. 插件选项页新增 WoS CSV 导入器。
2. 支持字段：Journal title / Full Journal Title / Title / Source Title / Journal Name、ISSN、eISSN、Index、Edition、Category 等。
3. 导入后：
   - 若期刊已是学院 A+/A/B，保留高等级；
   - 若不在学院 A+/A/B，则标为“人大公管 C”；
   - coreCSource 记录为 Clarivate Master Journal List。
4. 对当前内置的学校国际期刊记录补充 `indexedBy: WoS Core Collection` 与 `coreCSource` 说明。


## v0.4.0 CNKI 显示修复

针对中国知网 / 人大知网镜像页面做增强：

1. 搜索结果页解析：
   - `出处：中国土地科学 2018...`
   - `来源：中国土地科学`
   - `刊名：中国土地科学`

2. 详情页解析：
   - `中国土地科学，2015,29(02)`
   - 中文逗号、年份、卷期会被截断，只保留刊名再精确匹配。

3. 扩大 CNKI 专用候选选择器：
   - `.result-list`、`.list-item`、`.essayBox`、`.info`、`.source`、`span`、`div` 等。
   - 但仍然只做精确匹配，避免子串误判。

4. 搜索列表页允许多条结果显示同一期刊等级；详情页同一区域避免重复插入。


## v0.4.1 超星 / 中文发现适配

新增对人大图书馆“中文发现 / 超星发现系统”（ss.zhizhen.com）的适配。

识别规则：
- 优先读取 `.zylist_font` 元数据行；
- 支持格式：
  - `中国土地科学 2015 第29卷 第2期 pp.30-37 1001-8158`
  - `中国土地科学，2015,29(02)`
- 先抽取“干净刊名”，再进行精确匹配；
- 保留“广东社会科学 ≠ 社会科学”的精确匹配规则。

manifest 更新：
- 对 content script 增加 `all_frames: true`，应对页面 iframe。
- 增加 `*.zhizhen.com` host permission。


## v0.4.2 真实 zyList 结构适配

基于真实超星/中文发现搜索结果 HTML 修复：

```html
<div class="zyList">
  ...
  <li>
    <span class="fl col9">出处</span><i>：</i>
    <div class="fl zylist_font">湖州职业技术学院学报 2026 第1期 pp.78-83 1672-2388</div>
  </li>
</div>
```

修复点：
1. 优先只读 label 为“出处 / 来源 / 来源期刊 / 刊名 / 期刊”的行；
2. 不再把“作者 / 关键词 / 摘要”的 `.zylist_font` 当作期刊字段；
3. 支持“期刊名 + 年份 + 第N卷/第N期 + 页码 + ISSN”格式；
4. 一条 `.zyList` 结果只插入一次徽章；
5. 继续保留精确匹配，避免子串误判。
