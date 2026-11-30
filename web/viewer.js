"use strict";
const data = window.episode;
const el = id => document.getElementById(id);
function node(tag, text) {
  const item = document.createElement(tag);
  if (text != null) item.textContent = text;
  return item;
}
function option(select, label, value) {
  select.add(new Option(label, value));
}
function picture(label, src) {
  const figure = node("figure");
  const link = node("a");
  link.href = src;
  link.target = "_blank";
  link.rel = "noopener";
  const img = node("img");
  img.src = src;
  img.alt = label;
  link.append(img);
  figure.append(link, node("figcaption", label));
  return figure;
}
document.title = data.task + " · RoboView";
el("title").textContent = data.task;
el("instruction").textContent = data.instruction || "";
el("meta").textContent = [data.kind, data.seed == null ? "" : "seed " + data.seed,
  data.success == null ? data.status : (data.success ? "成功" : "未成功"),
  data.steps == null ? "" : data.steps + (data.limit ? "/" + data.limit : "") + " 步"
].filter(Boolean).join(" · ");

const frames = data.frames;
let index = 0;
let timer;
function draw(i) {
  index = i;
  const frame = frames[i];
  el("seek").value = i;
  el("frameLabel").textContent = (data.kind === "HexaShell" ? "Cell " : "快照 ") + frame.id;
  el("cameras").replaceChildren(...Object.entries(frame.cameras).map(([name, src]) => picture(name, src)));
  el("prev").disabled = i === 0;
  el("next").disabled = i === frames.length - 1;
}
function pause() {
  clearInterval(timer);
  timer = undefined;
  el("play").textContent = "播放";
}
function play() {
  pause();
  el("play").textContent = "暂停";
  timer = setInterval(() => draw((index + 1) % frames.length), 1000 / Number(el("fps").value));
}
el("timeline").hidden = !frames.length;
if (frames.length) {
  el("fps").value = data.fps;
  el("seek").max = frames.length - 1;
  el("play").disabled = frames.length < 2;
  el("prev").onclick = () => { pause(); draw(index - 1); };
  el("next").onclick = () => { pause(); draw(index + 1); };
  el("play").onclick = () => timer ? pause() : play();
  el("seek").oninput = () => { pause(); draw(Number(el("seek").value)); };
  el("fps").onchange = () => {
    el("fps").value = Math.max(1, Math.min(25, Number(el("fps").value) || data.fps));
    if (timer) play();
  };
  draw(0);
}
const clips = Object.entries(data.clips).sort(([a,x],[b,y]) => Number(y.endsWith(".gif")) - Number(x.endsWith(".gif")) || a.localeCompare(b));
el("mediaPanel").hidden = !clips.length;
function showClip() {
  const [name, url] = clips[Number(el("clip").value)];
  const gif = url.endsWith(".gif");
  const media = node(gif ? "img" : "video");
  if (gif) media.alt = name;
  else { media.controls = true; media.preload = "metadata"; }
  media.src = url;
  el("screen").replaceChildren(media);
  el("download").href = url;
  el("download").download = name.includes(" · GIF") ? name.replace(" · GIF", ".gif") : name;
}
clips.forEach(([name], i) => option(el("clip"), name, i));
el("clip").onchange = showClip;
if (clips.length) showClip();

function field(title, value, open) {
  if (value == null || value === "" || (Array.isArray(value) && !value.length)) return;
  const details = node("details");
  details.open = open;
  details.append(node("summary", title), node("pre", typeof value === "string" ? value : JSON.stringify(value, null, 2)));
  el("detail").append(details);
}
function showCell(jump) {
  const cell = data.cells[Number(el("cell").value)];
  const i = frames.findIndex(f => f.id === cell.frame);
  if (jump) { pause(); if (i >= 0) draw(i); }
  el("detail").replaceChildren(node("p", (cell.steps ?? "—") + " 控制步 · " +
    (i < 0 ? "缺少对应快照" : (data.kind === "HexaShell" ? "Cell " : "快照 ") + cell.frame)));
  field("派单", cell.dispatch, false);
  field("记录的推理", cell.reasoning, false);
  field("Python", cell.code, true);
  field("异常", cell.error, true);
  field("输出", cell.output, false);
  field("原语调用", cell.calls, false);
  field("状态", cell.state, false);
  if (cell.pictures?.length) {
    const group = node("div");
    group.className = "gallery";
    cell.pictures.forEach((src, i) => group.append(picture("观察 " + (i + 1), src)));
    el("detail").append(group);
  }
}
el("cellPanel").hidden = !data.cells.length;
data.cells.forEach((c, i) => option(el("cell"), "Cell " + c.n + " · " + c.role, i));
el("cell").onchange = () => {
  location.hash = "cell=" + data.cells[Number(el("cell").value)].n;
  showCell(true);
};
function fromHash() {
  if (!data.cells.length) return;
  const n = Number(new URLSearchParams(location.hash.slice(1)).get("cell"));
  const i = data.cells.findIndex(c => c.n === n);
  el("cell").value = Math.max(0, i);
  showCell(i >= 0);
}
window.addEventListener("hashchange", fromHash);
fromHash();
el("picturePanel").hidden = !Object.keys(data.pictures).length;
Object.entries(data.pictures).forEach(([name, url]) => el("pictures").append(picture(name, url)));
