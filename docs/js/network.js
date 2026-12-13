// 1. 受賞者の師弟系譜（D3.js の力学モデルで配置した相関図）
(async function () {
  const data = await d3.json("data/network.json");
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  for (const n of data.nodes) {
    n.teachers = [];
    n.students = [];
  }
  for (const l of data.links) {
    byId.get(l.source).students.push(l.target);
    byId.get(l.target).teachers.push(l.source);
  }

  const STORIES = {
    chain: {
      title: "8代続く受賞者の系譜",
      text: "ブンゼンの弟子バイヤーから、2021年受賞のジュリアスまで、師から弟子へ8人続けて受賞しています。",
      ids: () => data.stories.chain,
      keepOrder: true,
    },
    uncrowned: {
      title: "受賞しなかった名伯楽",
      text: "自分は受賞していないのに、受賞者を3人以上育てた先生です。ゾンマーフェルトの弟子にはハイゼンベルク、パウリ、デバイ、ベーテ、ポーリングがいます。",
      ids: () => data.stories.uncrowned.flatMap((id) => [id, ...byId.get(id).students]),
    },
    japan: {
      title: "日本の受賞者",
      text: "日本生まれの受賞者のうち、師弟関係がこの図に入る人と、その師・弟子です。朝永振一郎→小柴昌俊→梶田隆章は3代続けての受賞です。",
      ids: () => data.stories.japan.flatMap((id) => {
        const n = byId.get(id);
        return [id, ...n.teachers, ...n.students];
      }),
    },
  };

  renderStats(data);
  renderTeacherTable(data.nodes);

  // ---- 配置 ----
  const width = 1000;
  const height = 860;
  const margin = { top: 24, right: 16, bottom: 24, left: 52 };
  const [firstYear, lastYear] = [1880, 2030];
  const y = d3.scaleLinear().domain([firstYear, lastYear]).range([margin.top, height - margin.bottom]);
  const GENERATION_YEARS = 15; // 弟子の受賞は師の受賞の15年後が中央値

  // 受賞していない人は受賞年がないので、師なら弟子の受賞年の15年前、弟子なら師の受賞年の15年後に置く
  for (const n of data.nodes) {
    if (n.award_year) {
      n.yearPos = n.award_year;
      continue;
    }
    const guesses = [
      ...n.students.map((id) => byId.get(id).award_year - GENERATION_YEARS),
      ...n.teachers.map((id) => byId.get(id).award_year + GENERATION_YEARS),
    ].filter(Number.isFinite);
    n.yearPos = Math.min(lastYear - 4, Math.max(firstYear, guesses.length ? d3.mean(guesses) : 1950));
  }

  const radius = (n) => (n.role === "laureate" ? 3.5 + Math.sqrt(n.laureate_students) * 2.2 : 3);
  const links = data.links.map((l) => ({ ...l, source: byId.get(l.source), target: byId.get(l.target) }));

  const simulation = d3.forceSimulation(data.nodes)
    .force("link", d3.forceLink(links).distance(26).strength(0.4))
    .force("charge", d3.forceManyBody().strength(-16).distanceMax(250))
    .force("x", d3.forceX(width / 2).strength(0.07))
    .force("y", d3.forceY((n) => y(n.yearPos)).strength((n) => (n.role === "laureate" ? 0.9 : 0.3)))
    .force("collide", d3.forceCollide((n) => radius(n) + 1.5))
    .stop();
  for (let i = 0; i < 400; i++) simulation.tick();

  // 横方向にはみ出した分は、全体を縮めて枠に収める
  const [xMin, xMax] = d3.extent(data.nodes, (n) => n.x);
  const fitX = d3.scaleLinear().domain([xMin, xMax]).range([margin.left + 16, width - margin.right - 90]);
  for (const n of data.nodes) n.x = fitX(n.x);

  // ---- 描画 ----
  const svg = d3.select("#network").append("svg")
    .attr("viewBox", [0, 0, width, height])
    .attr("role", "img")
    .attr("aria-label", "ノーベル賞受賞者の師弟関係のネットワーク");
  const zoomLayer = svg.append("g");
  const axisLayer = svg.append("g").attr("class", "axis").attr("transform", `translate(${margin.left},0)`);
  const yAxis = d3.axisLeft(y).tickFormat(d3.format("d")).tickSize(-8);
  axisLayer.call(yAxis);

  const linkSel = zoomLayer.append("g").attr("class", "links").selectAll("line").data(links).join("line")
    .attr("x1", (l) => l.source.x).attr("y1", (l) => l.source.y)
    .attr("x2", (l) => l.target.x).attr("y2", (l) => l.target.y)
    .attr("stroke-dasharray", (l) => (l.kind === "doctoral" ? null : "3 3"));

  const nodeSel = zoomLayer.append("g").selectAll("circle").data(data.nodes).join("circle")
    .attr("class", "node")
    .attr("cx", (n) => n.x).attr("cy", (n) => n.y).attr("r", radius)
    .attr("stroke", "var(--node-rim)").attr("stroke-width", 0.6)
    .attr("tabindex", 0)
    .attr("aria-label", (n) => n.name)
    .on("mouseenter", (event, n) => tooltip.show(tooltipHtml(n), event))
    .on("mousemove", (event) => tooltip.move(event))
    .on("mouseleave", () => tooltip.hide())
    .on("click", (event, n) => selectPerson(n.id))
    .on("keydown", (event, n) => { if (event.key === "Enter") selectPerson(n.id); });

  const labelSel = zoomLayer.append("g").selectAll("text").data(data.nodes).join("text")
    .attr("class", "label")
    .attr("x", (n) => n.x + radius(n) + 3).attr("y", (n) => n.y + 4)
    .text((n) => n.name);

  const zoom = d3.zoom().scaleExtent([0.6, 8]).on("zoom", (event) => {
    zoomLayer.attr("transform", event.transform);
    // 拡大しても人名の縁取りが太くならないよう、倍率で割って画面上の太さを一定にする
    labelSel.style("stroke-width", `${1.5 / event.transform.k}px`);
    axisLayer.call(yAxis.scale(event.transform.rescaleY(y)));
  });
  svg.call(zoom);

  // ---- 状態と更新 ----
  const state = { highlight: null, story: null, selected: null, field: "" };

  function matchesField(n) {
    if (!state.field) return true;
    if (n.role === "laureate") return n.fields.includes(state.field);
    return [...n.teachers, ...n.students].some((id) => byId.get(id).fields.includes(state.field));
  }

  function update() {
    const hl = state.highlight;
    const visible = (n) => matchesField(n) && (!hl || hl.has(n.id));
    const isHighlighted = (n) => Boolean(hl && hl.has(n.id));
    nodeSel
      .classed("is-highlight", isHighlighted)
      .classed("is-laureate", (n) => n.role === "laureate")
      .classed("is-selected", (n) => n.id === state.selected)
      .attr("fill", (n) => (isHighlighted(n) ? "var(--highlight)" : n.role === "laureate" ? "var(--laureate)" : "var(--bridge)"))
      .attr("fill-opacity", (n) => (isHighlighted(n) ? 0.95 : 0.8))
      .attr("opacity", (n) => (visible(n) ? 1 : 0.08));
    const linkHighlighted = (l) => isHighlighted(l.source) && isHighlighted(l.target);
    linkSel
      .attr("stroke", (l) => (linkHighlighted(l) ? "var(--highlight)" : "var(--link)"))
      .attr("stroke-width", (l) => (linkHighlighted(l) ? 1.1 : 0.6))
      .attr("opacity", (l) => (!(visible(l.source) && visible(l.target)) ? 0.04 : linkHighlighted(l) ? 0.85 : 1));
    // 名前は、選択中の系譜の人物か、受賞者の弟子が5人以上いる先生だけに出す
    // 選んだ人物の点は、ほかの点に隠れないよう一番手前に出す
    nodeSel.filter((n) => n.id === state.selected).raise();
    labelSel.attr("display", (n) => {
      if (!visible(n)) return "none";
      if (hl) return hl.size <= 40 ? null : "none";
      return n.laureate_students >= 5 ? null : "none";
    });
    d3.selectAll("button[data-story]").attr("aria-pressed", function () {
      return String(state.story === this.dataset.story);
    });
    d3.selectAll("button[data-field]").attr("aria-pressed", function () {
      return String(state.field === this.dataset.field);
    });
  }

  function zoomTo(ids) {
    const pts = [...ids].map((id) => byId.get(id));
    const [x0, x1] = d3.extent(pts, (n) => n.x);
    const [y0, y1] = d3.extent(pts, (n) => n.y);
    const scale = Math.min(4, 0.8 / Math.max((x1 - x0 + 80) / width, (y1 - y0 + 80) / height));
    const t = d3.zoomIdentity.translate(width / 2, height / 2).scale(scale).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
    svg.transition().duration(600).call(zoom.transform, t);
  }

  function lineage(id) {
    const ids = new Set([id]);
    const walk = (start, key) => {
      const stack = [start];
      while (stack.length) {
        for (const next of byId.get(stack.pop())[key]) {
          if (!ids.has(next)) { ids.add(next); stack.push(next); }
        }
      }
    };
    walk(id, "teachers");
    walk(id, "students");
    return ids;
  }

  function selectPerson(id) {
    const n = byId.get(id);
    state.story = null;
    state.selected = id;
    state.highlight = lineage(id);
    update();
    zoomTo(new Set([id, ...n.teachers, ...n.students]));
    renderPersonPanel(n);
  }

  function selectStory(key) {
    if (state.story === key) return reset();
    state.story = key;
    state.selected = null;
    state.highlight = new Set(STORIES[key].ids());
    update();
    zoomTo(state.highlight);
    renderStoryPanel(STORIES[key], state.highlight);
  }

  function reset() {
    state.story = null;
    state.selected = null;
    state.highlight = null;
    update();
    svg.transition().duration(600).call(zoom.transform, d3.zoomIdentity);
    renderIntroPanel();
  }

  // ---- パネル ----
  const panel = d3.select("#panel");

  function personLink(id) {
    const n = byId.get(id);
    const mark = n.role === "laureate" ? `（${n.award_year}）` : "";
    return `<li><button class="person" data-id="${id}">${escapeHtml(n.name)}</button>${mark}</li>`;
  }

  function bindPersonButtons() {
    panel.selectAll("button.person").on("click", function () { selectPerson(this.dataset.id); });
    panel.selectAll("button.reset").on("click", reset);
  }

  function renderPersonPanel(n) {
    const lineageIds = state.highlight;
    const laureatesInLineage = [...lineageIds].filter((id) => byId.get(id).role === "laureate").length;
    panel.html(`
      <h3>${escapeHtml(n.name)}</h3>
      <div class="sub">${escapeHtml(n.name_en ?? "")}</div>
      <p>${n.role === "laureate" ? `${n.award_year}年 ${n.fields.join("・")}賞` : "受賞なし（橋渡し役）"}</p>
      <p class="note">この人の師・弟子をたどった系譜（ピーチ色）に、受賞者が${laureatesInLineage}人います。</p>
      <strong>師（${n.teachers.length}人）</strong>
      <ul>${n.teachers.map(personLink).join("") || "<li>この図の範囲にはいない</li>"}</ul>
      <strong>弟子（${n.students.length}人）</strong>
      <ul>${n.students.map(personLink).join("") || "<li>この図の範囲にはいない</li>"}</ul>
      <p><a href="https://www.wikidata.org/wiki/${n.id}" target="_blank" rel="noopener">Wikidataで見る</a></p>
      <button class="chip reset">選択を解除</button>`);
    bindPersonButtons();
  }

  function renderStoryPanel(story, ids) {
    // 系譜は師→弟子の順のまま、それ以外は年の順に並べる
    const people = [...ids].map((id) => byId.get(id));
    if (!story.keepOrder) people.sort((a, b) => a.yearPos - b.yearPos);
    panel.html(`
      <h3>${story.title}</h3>
      <p>${story.text}</p>
      <ul>${people.map((n) => personLink(n.id)).join("")}</ul>
      <button class="chip reset">選択を解除</button>`);
    bindPersonButtons();
  }

  function renderIntroPanel() {
    panel.html(`
      <h3>見方</h3>
      <p>青は受賞者、灰色は受賞していない「橋渡し役」（受賞者2人以上と師弟関係がある人）です。点が大きいほど、受賞者の弟子が多い人です。</p>
      <p>上のボタンで注目する系譜を選ぶか、点をクリックしてください。ホイールで拡大、ドラッグで移動できます。</p>`);
  }

  function tooltipHtml(n) {
    const role = n.role === "laureate" ? `${n.award_year}年 ${n.fields.join("・")}賞` : "受賞なし（橋渡し役）";
    const students = n.laureate_students ? `<br>受賞者の弟子：${n.laureate_students}人` : "";
    return `<strong>${escapeHtml(n.name)}</strong><br><span class="sub">${escapeHtml(n.name_en ?? "")}</span><br>${role}${students}`;
  }

  // ---- 操作 ----
  d3.selectAll("button[data-story]").on("click", function () { selectStory(this.dataset.story); });
  d3.selectAll("button[data-field]").on("click", function () {
    state.field = this.dataset.field;
    update();
  });
  // 検索は名前の一部でもよい。「・」や空白、英字の大小は無視して比べる
  const normalize = (text) => (text ?? "").toLowerCase().replace(/[\s・･=＝\-‐.]/g, "");
  const searchInput = document.getElementById("person-search");

  function searchPeople(query) {
    const q = normalize(query);
    if (!q) return [];
    // 名前が完全に一致する人を先に、その次に受賞者を先に並べる
    const rank = (n) => (normalize(n.name) === q ? 0 : 2) + (n.role === "laureate" ? 0 : 1);
    return data.nodes
      .filter((n) => normalize(n.name).includes(q) || normalize(n.name_en).includes(q))
      .sort((a, b) => rank(a) - rank(b));
  }

  function runSearch() {
    const query = searchInput.value.trim();
    const hits = searchPeople(query);
    if (hits.length === 1 || (hits.length && normalize(hits[0].name) === normalize(query))) {
      selectPerson(hits[0].id);
    } else if (hits.length > 1) {
      renderSearchResults(query, hits);
    } else if (query) {
      panel.html(`<h3>「${escapeHtml(query)}」は見つかりませんでした</h3>
        <p class="note">この図に入っているのは、物理学・化学・生理学・医学・経済学の受賞者のうち師弟関係がある人と、橋渡し役だけです。</p>`);
    }
  }

  function renderSearchResults(query, hits) {
    panel.html(`<h3>「${escapeHtml(query)}」の検索結果（${hits.length}人）</h3>
      <ul>${hits.slice(0, 30).map((n) => personLink(n.id)).join("")}</ul>`);
    bindPersonButtons();
  }

  // ---- 検索候補のプルダウン ----
  const suggest = document.getElementById("search-suggest");
  const MAX_SUGGESTIONS = 10;
  let suggestions = [];
  let activeIndex = -1;

  function openSuggest() {
    suggestions = searchPeople(searchInput.value.trim()).slice(0, MAX_SUGGESTIONS);
    activeIndex = -1;
    suggest.innerHTML = suggestions.map((n, i) => {
      const detail = n.role === "laureate" ? `${n.award_year}年 ${n.fields.join("・")}賞` : "橋渡し役";
      return `<li role="option" id="suggest-${i}" data-id="${n.id}">
        <span>${escapeHtml(n.name)}</span><span class="sub">${detail}</span></li>`;
    }).join("");
    const visible = suggestions.length > 0;
    suggest.hidden = !visible;
    searchInput.setAttribute("aria-expanded", String(visible));
  }

  function closeSuggest() {
    suggest.hidden = true;
    activeIndex = -1;
    searchInput.setAttribute("aria-expanded", "false");
    searchInput.removeAttribute("aria-activedescendant");
  }

  function setActive(index) {
    activeIndex = index;
    suggest.querySelectorAll("li").forEach((li, i) => li.classList.toggle("is-active", i === index));
    if (index >= 0) {
      searchInput.setAttribute("aria-activedescendant", `suggest-${index}`);
      suggest.children[index].scrollIntoView({ block: "nearest" });
    }
  }

  function pickSuggestion(index) {
    const n = suggestions[index];
    searchInput.value = n.name;
    closeSuggest();
    selectPerson(n.id);
  }

  searchInput.addEventListener("input", openSuggest);
  searchInput.addEventListener("focus", () => { if (searchInput.value.trim()) openSuggest(); });
  searchInput.addEventListener("blur", closeSuggest);
  searchInput.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    const count = suggest.hidden ? 0 : suggestions.length;
    if (event.key === "ArrowDown" && count) {
      event.preventDefault();
      setActive((activeIndex + 1) % count);
    } else if (event.key === "ArrowUp" && count) {
      event.preventDefault();
      setActive((activeIndex - 1 + count) % count);
    } else if (event.key === "Enter") {
      if (activeIndex >= 0) {
        pickSuggestion(activeIndex);
      } else {
        closeSuggest();
        runSearch();
      }
    } else if (event.key === "Escape") {
      closeSuggest();
    }
  });
  // mousedownで選ぶと、入力欄のblurで候補が閉じる前に処理できる
  suggest.addEventListener("mousedown", (event) => {
    const li = event.target.closest("li");
    if (!li) return;
    event.preventDefault();
    pickSuggestion([...suggest.children].indexOf(li));
  });

  renderLegend();
  renderIntroPanel();
  update();

  // ---- 上部の数字・凡例・表 ----
  function renderStats({ summary, stories }) {
    const chainLaureates = stories.chain.filter((id) => byId.get(id).role === "laureate").length;
    const stats = [
      [percent(summary.share_with_laureate_teacher), "師も受賞者だった受賞者の割合"],
      [percent(summary.share_in_largest_lineage), "師弟関係をたどると1つの大きな系譜で繋がる受賞者の割合"],
      [`${chainLaureates}代`, "師から弟子へ続けて受賞した最長の系譜"],
      [`${summary.same_year_pairs}組`, "師と弟子が同じ年に受賞した組"],
    ];
    d3.select("#stats").selectAll("div").data(stats).join("div").attr("class", "stat")
      .html(([value, label]) => `<div class="value">${value}</div><div class="label">${label}</div>`);
    d3.select("#stats").append("p").attr("class", "note").style("grid-column", "1 / -1")
      .text(`対象：物理学・化学・生理学・医学・経済学の受賞者${summary.laureates}人`);
  }

  function renderLegend() {
    const item = (svgInner, label) => `<span><svg width="22" height="12">${svgInner}</svg>${label}</span>`;
    d3.select("#network-legend").html([
      item(`<circle cx="6" cy="6" r="5" fill="var(--laureate)"/>`, "受賞者"),
      item(`<circle cx="6" cy="6" r="3" fill="var(--bridge)"/>`, "受賞していない橋渡し役"),
      item(`<circle cx="6" cy="6" r="5" fill="var(--highlight)"/>`, "選択中の系譜"),
      item(`<line x1="0" y1="6" x2="22" y2="6" stroke="var(--text-secondary)"/>`, "博士課程の指導"),
      item(`<line x1="0" y1="6" x2="22" y2="6" stroke="var(--text-secondary)" stroke-dasharray="3 3"/>`, "その他の師事"),
    ].join(""));
  }

  function renderTeacherTable(nodes) {
    const rows = nodes.filter((n) => n.laureate_students >= 3)
      .sort((a, b) => b.laureate_students - a.laureate_students);
    d3.select("#teacher-table").html(`
      <table>
        <thead><tr><th>先生</th><th>本人の受賞</th><th>受賞者の弟子</th></tr></thead>
        <tbody>${rows.map((n) => `<tr><td>${escapeHtml(n.name)}</td><td>${n.award_year ?? "なし"}</td><td>${n.laureate_students}人</td></tr>`).join("")}</tbody>
      </table>`);
  }
})();
