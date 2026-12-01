"use strict";
(() => {
  const viewerURL = new URL("viewer.js", document.baseURI).href;
  function load(url, done) {
    const script = document.createElement("script");
    script.src = url;
    if (done) script.onload = done;
    script.onerror = () => { document.getElementById("title").textContent = "无法加载轨迹文件"; };
    document.body.append(script);
  }
  const cases = window.batchCases;
  if (!cases) {
    load(viewerURL);
    return;
  }
  const page = new URL(location.href);
  const current = cases.find(c => c.id === page.searchParams.get("case")) || cases[0];
  const select = document.getElementById("caseSelect");
  cases.forEach(c => select.add(new Option(c.id, c.id)));
  select.value = current.id;
  document.getElementById("casePicker").hidden = false;
  select.onchange = () => {
    page.searchParams.set("case", select.value);
    page.hash = "";
    location.assign(page.href);
  };
  const base = document.createElement("base");
  base.href = new URL(current.path, location.href).href;
  document.head.append(base);
  load("episode.js", () => load(viewerURL));
})();
