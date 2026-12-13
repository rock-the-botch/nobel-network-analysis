// 2. 受賞者のいる場所の移り変わり（Leaflet.js の地図と、国別の割合の折れ線）
(async function () {
  const data = await d3.json("data/map.json");
  const WINDOW_YEARS = 20;
  const YEARS_PER_SECOND = 5;
  const [minYear, maxYear] = d3.extent(data.points, (p) => p.year);
  const seriesColor = (i) => cssVar(`--series-${i + 1}`);

  // ---- 地図 ----
  // 背景はAPIキー不要のOpenStreetMap。色はCSSで灰色に落として、受賞の点を目立たせる
  const map = L.map("map", { scrollWheelZoom: false, worldCopyJump: true }).setView([40, -30], 2);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 10,
  }).addTo(map);
  const markers = L.layerGroup().addTo(map);

  const slider = document.getElementById("year-slider");
  slider.min = minYear;
  slider.max = maxYear;

  // 位置は機関ではなく都市の座標なので、同じ都市の受賞を1つの円にまとめ、件数で大きさを変える。
  // 円は都市ごとに1つだけ作って使い回し、大きさと色を少しずつ変えて滑らかに見せる
  const cities = d3.groups(data.points, (p) => `${p.lat},${p.lon}`)
    .map(([, points]) => ({ points, marker: null }));
  const colorMix = d3.interpolateRgb(cssVar("--laureate"), cssVar("--highlight"));
  const smoothstep = (v) => { const c = Math.max(0, Math.min(1, v)); return c * c * (3 - 2 * c); };
  const inWindowOf = (year) => (p) => p.year > year - WINDOW_YEARS && p.year <= year;

  // t は小数の年。受賞の1年前から現れ、20年の期間の終わりに消える（整数の年では元の表示と一致する）
  const visibility = (p, t) => Math.min(smoothstep(t - p.year + 1), smoothstep(p.year + WINDOW_YEARS - t));
  // 選択中の年の受賞ほど1に近い。前後1年で徐々に変わる
  const thisYearness = (p, t) => smoothstep(1 - Math.abs(t - p.year));

  function cityTooltip(city) {
    const year = Math.round(currentT);
    const people = city.points.filter(inWindowOf(year)).sort((a, b) => b.year - a.year)
      .map((p) => `${p.year} ${escapeHtml(p.name)}（${p.field}）<br><span class="sub">${escapeHtml(p.institution)}</span>`)
      .join("<br>");
    return `<strong>${escapeHtml(city.points[0].city)}</strong><br>${people}`;
  }

  function drawMap(t, paused) {
    for (const city of cities) {
      let total = 0;
      let visible = 0;
      let current = 0;
      for (const p of city.points) {
        const v = visibility(p, t);
        if (v <= 0) continue;
        total += v;
        visible = Math.max(visible, v);
        current = Math.max(current, thisYearness(p, t));
      }
      if (total <= 0) {
        if (city.marker) markers.removeLayer(city.marker);
        city.marker = null;
        continue;
      }
      if (!city.marker) {
        city.marker = L.circleMarker([city.points[0].lat, city.points[0].lon], { color: cssVar("--node-rim"), weight: 0.8 })
          .bindTooltip(() => cityTooltip(city))
          .addTo(markers);
      }
      city.marker.setRadius(4 + Math.sqrt(total) * 3);
      city.marker.setStyle({ fillColor: colorMix(current), fillOpacity: (0.6 + 0.35 * current) * visible, opacity: visible });
      // 停止中は、選択中の年の受賞をうっすら点滅させる
      const blinking = paused && current === 1;
      city.marker.getElement()?.classList.toggle("is-current", blinking);
      if (current > 0.5) city.marker.bringToFront();
    }
  }

  function renderReadout(year) {
    const inWindow = data.points.filter(inWindowOf(year));
    const from = Math.max(minYear, year - WINDOW_YEARS + 1);
    const total = inWindow.length;
    const byCountry = d3.rollup(inWindow, (v) => v.length, (p) => p.country);
    const parts = [["USA", "アメリカ"], ["Germany", "ドイツ"], ["United Kingdom", "イギリス"]]
      .map(([en, ja]) => `${ja} ${total ? percent((byCountry.get(en) ?? 0) / total) : "–"}`);
    document.getElementById("year-label").textContent = year;
    document.getElementById("map-readout").textContent =
      `${from}〜${year}年の受賞 ${total}件（ピーチ色は${year}年の受賞）：${parts.join(" / ")}`;
  }

  // ---- 国別の割合の折れ線 ----
  const width = 1100;
  const height = 260;
  const margin = { top: 20, right: 90, bottom: 28, left: 44 };
  const x = d3.scaleLinear().domain([1900, 2020]).range([margin.left, width - margin.right]);
  const y = d3.scaleLinear().domain([0, 0.8]).range([height - margin.bottom, margin.top]);
  const svg = d3.select("#share-chart").append("svg")
    .attr("viewBox", [0, 0, width, height])
    .attr("role", "img")
    .attr("aria-label", "受賞時の所属機関の国の割合（10年ごと）");

  svg.append("g").attr("class", "axis").attr("transform", `translate(0,${height - margin.bottom})`)
    .call(d3.axisBottom(x).tickValues(data.shares.map((d) => d.decade)).tickFormat((d) => `${d}年代`).tickSize(0).tickPadding(8));
  svg.append("g").attr("class", "axis").attr("transform", `translate(${margin.left},0)`)
    .call(d3.axisLeft(y).ticks(4).tickFormat(d3.format(".0%")).tickSize(-(width - margin.left - margin.right)));
  svg.append("line").attr("class", "baseline")
    .attr("x1", margin.left).attr("x2", width - margin.right)
    .attr("y1", y(0)).attr("y2", y(0));

  const marker = svg.append("line").attr("stroke", "var(--text-secondary)")
    .attr("y1", margin.top).attr("y2", height - margin.bottom);

  // 線の右端の国名が重ならないよう、近すぎるときは上下にずらす
  const last = data.shares[data.shares.length - 1];
  const labelY = new Map();
  let prevY = -Infinity;
  for (const country of data.countries.slice().sort((a, b) => y(last[a]) - y(last[b]))) {
    const ly = Math.max(y(last[country]) + 4, prevY + 15);
    labelY.set(country, ly);
    prevY = ly;
  }

  data.countries.forEach((country, i) => {
    const line = d3.line().x((d) => x(d.decade)).y((d) => y(d[country]));
    svg.append("path").datum(data.shares)
      .attr("fill", "none").attr("stroke", seriesColor(i)).attr("stroke-width", 2).attr("d", line);
    svg.append("g").selectAll("circle").data(data.shares).join("circle")
      .attr("cx", (d) => x(d.decade)).attr("cy", (d) => y(d[country])).attr("r", 4)
      .attr("fill", seriesColor(i)).attr("stroke", "var(--surface)").attr("stroke-width", 2);
    svg.append("text").attr("x", x(last.decade) + 10).attr("y", labelY.get(country))
      .attr("fill", "var(--text-primary)").attr("font-size", 14).text(country);
  });

  const legend = d3.select("#share-chart").append("div").attr("class", "legend").style("padding", "0 16px 12px");
  legend.html(data.countries.map((c, i) =>
    `<span><svg width="22" height="12"><line x1="0" y1="6" x2="22" y2="6" stroke="${seriesColor(i)}" stroke-width="2"/></svg>${c}</span>`).join("")
    + `<span>（受賞した時に所属していた研究機関の国。所属が複数ある人は、1つ目に書かれた機関で数えた）</span>`);

  // ホバーで10年ごとの値を表示し、クリックでその年代へ移動する
  svg.append("rect")
    .attr("x", margin.left).attr("y", margin.top)
    .attr("width", width - margin.left - margin.right).attr("height", height - margin.top - margin.bottom)
    .attr("fill", "transparent")
    .on("mousemove", (event) => {
      const d = nearestDecade(event);
      const rows = data.countries.map((c) => `${c} ${percent(d[c])}`).join("<br>");
      tooltip.show(`<strong>${d.decade}年代</strong>（受賞${d.prizes}件）<br>${rows}`, event);
    })
    .on("mouseleave", () => tooltip.hide())
    .on("click", (event) => setYear(nearestDecade(event).decade + 9));

  function nearestDecade(event) {
    const [mx] = d3.pointer(event);
    return d3.least(data.shares, (d) => Math.abs(x(d.decade) - mx));
  }

  // ---- 年の操作 ----
  let currentT = Number(slider.value);
  let shownYear = null;
  let playing = false;
  let frameId = null;
  let lastFrameTime = null;

  function render() {
    drawMap(currentT, !playing);
    const year = Math.round(currentT);
    if (year === shownYear) return;
    shownYear = year;
    slider.value = year;
    renderReadout(year);
    const decadeX = x(Math.floor(year / 10) * 10);
    marker.attr("x1", decadeX).attr("x2", decadeX);
  }

  function setYear(year) {
    currentT = Math.max(minYear, Math.min(maxYear, year));
    render();
  }

  // 再生は1年ずつ飛ばさず、画面の描き替えごとに少しずつ年を進める
  function frame(now) {
    if (lastFrameTime !== null) currentT += ((now - lastFrameTime) / 1000) * YEARS_PER_SECOND;
    lastFrameTime = now;
    if (currentT >= maxYear) return stop();
    render();
    frameId = requestAnimationFrame(frame);
  }

  const playButton = document.getElementById("play");
  function stop() {
    cancelAnimationFrame(frameId);
    playing = false;
    playButton.textContent = "▶ 再生";
    playButton.setAttribute("aria-pressed", "false");
    setYear(Math.round(currentT));
  }
  playButton.addEventListener("click", () => {
    if (playing) return stop();
    if (currentT >= maxYear) currentT = minYear;
    playing = true;
    lastFrameTime = null;
    playButton.textContent = "■ 停止";
    playButton.setAttribute("aria-pressed", "true");
    frameId = requestAnimationFrame(frame);
  });
  slider.addEventListener("input", () => {
    if (playing) stop();
    setYear(Number(slider.value));
  });

  renderShareTable();
  setYear(currentT);

  function renderShareTable() {
    d3.select("#share-table").html(`
      <table>
        <thead><tr><th>年代</th>${data.countries.map((c) => `<th>${c}</th>`).join("")}<th>受賞件数</th></tr></thead>
        <tbody>${data.shares.map((d) => `<tr><td>${d.decade}年代</td>${data.countries.map((c) => `<td>${percent(d[c])}</td>`).join("")}<td>${d.prizes}</td></tr>`).join("")}</tbody>
      </table>`);
  }
})();
