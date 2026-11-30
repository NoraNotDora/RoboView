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
let index = -1;
let selected = -1;
const cellButtons = [];
const clips = Object.entries(data.clips).sort(([a,x],[b,y]) => Number(y.endsWith(".gif")) - Number(x.endsWith(".gif")) || a.localeCompare(b));
let timer;
// PyRUA cells report their last snapshot. A cell can issue several motions.
const frameOwners = frames.map(f => data.cells.findIndex(c =>
  data.kind === "PyRUA" ? Number.isInteger(c.frame) && c.frame >= f.id : c.frame === f.id
));
function followFrame(i) {
  const owner = frameOwners[i];
  if (owner >= 0 && owner !== selected) highlightCell(owner);
}
function draw(i, follow = true) {
  if (follow) followFrame(i);
  index = i;
  const frame = frames[i];
  el("seek").value = i;
  el("frameLabel").textContent = (data.kind === "HexaShell" ? "Cell " : "快照 ") + frame.id;
  el("cameras").replaceChildren(...Object.entries(frame.cameras).map(([name, src]) => picture(name, src)));
  const same = selected >= 0 && (data.cells[selected].frame === frame.id || frameOwners[i] === selected);
  el("frameTitle").textContent = same ? "Cell " + data.cells[selected].n + " · 相机快照" : "相机快照";
  el("cellLooks").hidden = data.cells[selected]?.frame !== frame.id || !data.cells[selected]?.pictures?.length;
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
el("transport").hidden = !frames.length;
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
}
function showClip() {
  const [name, url] = clips[Number(el("clip").value)];
  const gif = url.endsWith(".gif");
  pause();
  const media = node(gif ? "img" : "video");
  const camera = data.gifCameras?.[url];
  const sequence = camera ? frames.map((f, i) => ({src: f.cameras[camera], i})).filter(f => f.src) : [];
  const sync = data.videoSync?.[url];
  const message = el("clipPosition");
  message.textContent = data.cells.length ? "此媒体缺少轨迹时间映射" : "";
  el("clipPause").hidden = !sequence.length;
  if (sequence.length) {
    let position = 0;
    function paint() {
      const frame = sequence[position];
      media.src = frame.src;
      followFrame(frame.i);
      message.textContent = "快照 " + frames[frame.i].id;
    }
    function resume() {
      timer = setInterval(() => {
        position = (position + 1) % sequence.length;
        paint();
      }, 1000 / data.fps);
      el("clipPause").textContent = "暂停";
    }
    el("clipPause").onclick = () => {
      if (timer) { pause(); el("clipPause").textContent = "播放"; }
      else resume();
    };
    paint();
    resume();
  } else {
    media.src = url;
  }
  if (gif) media.alt = name;
  else {
    media.controls = true;
    media.preload = "metadata";
    if (sync) {
      function followVideo(seconds) {
        if (!media.isConnected) return;
        const step = Math.min(sync.steps, 1 + Math.floor(seconds * sync.fps));
        const interval = sync.ends.findIndex(end => end >= step);
        if (interval >= 0 && interval !== selected) highlightCell(interval);
        message.textContent = "控制步 " + step + " / " + sync.steps;
      }
      for (const event of ["loadedmetadata", "timeupdate", "seeked", "ended"]) {
        media.addEventListener(event, () => followVideo(media.currentTime));
      }
      if (media.requestVideoFrameCallback) {
        function presented(now, info) {
          if (!media.isConnected) return;
          followVideo(info.mediaTime);
          media.requestVideoFrameCallback(presented);
        }
        media.requestVideoFrameCallback(presented);
      }
    }
  }
  el("screen").replaceChildren(media);
  el("download").href = url;
  el("download").download = name.includes(" · GIF") ? name.replace(" · GIF", ".gif") : name;
}
clips.forEach(([name], i) => option(el("clip"), name, i));
el("clip").onchange = showClip;


function field(title, value, open) {
  if (value == null || value === "" || (Array.isArray(value) && !value.length)) return;
  const details = node("details");
  details.open = open;
  details.append(node("summary", title), node("pre", typeof value === "string" ? value : JSON.stringify(value, null, 2)));
  el("detail").append(details);
}
const hasFramePanel = Boolean(frames.length || data.cells.length);
const hasPictures = Object.keys(data.pictures).length > 0;
el("framesMode").hidden = !hasFramePanel;
el("clipsMode").hidden = !clips.length;
el("picturesMode").hidden = !hasPictures;
function mode(name) {
  pause();
  for (const [button, panel] of [["frames", "timeline"], ["clips", "mediaPanel"], ["pictures", "picturePanel"]]) {
    el(panel).hidden = name !== button;
    el(button + "Mode").setAttribute("aria-pressed", String(name === button));
  }
  if (name === "clips") showClip();
  else el("screen").replaceChildren();
}
for (const name of ["frames", "clips", "pictures"]) {
  el(name + "Mode").onclick = () => {
    if (name === "frames" && selected >= 0 && el("timeline").hidden) selectCell(selected);
    else mode(name);
  };
}
function highlightCell(i) {
  selected = i;
  const cell = data.cells[i];
  el("selectedCell").textContent = "Cell " + cell.n + " · " + cell.role;
  cellButtons.forEach((b, j) => b.setAttribute("aria-current", String(i === j)));
  const row = cellButtons[i], list = el("cellList");
  const rect = row.getBoundingClientRect(), bounds = list.getBoundingClientRect();
  if (rect.top < bounds.top) list.scrollTop += rect.top - bounds.top;
  else if (rect.bottom > bounds.bottom) list.scrollTop += rect.bottom - bounds.bottom;
  el("prevCell").disabled = i === 0;
  el("nextCell").disabled = i === data.cells.length - 1;
  el("detail").replaceChildren();
  field("派单", cell.dispatch, false);
  field("记录的推理", cell.reasoning, false);
  field("Python", cell.code, true);
  field("异常", cell.error, true);
  field("输出", cell.output, false);
  field("原语调用", cell.calls, false);
  field("状态", cell.state, false);
  el("lookTitle").textContent = "Cell " + cell.n + " · Agent 观察图";
  el("lookImages").replaceChildren(...(cell.pictures || []).map((url, j) => picture("观察 " + (j + 1), url)));
  el("cellLooks").hidden = !cell.pictures?.length;
}
function selectCell(i) {
  highlightCell(i);
  mode("frames");
  const cell = data.cells[i];
  const frameIndex = frames.findIndex(f => f.id === cell.frame);
  if (frameIndex >= 0) draw(frameIndex, false);
  else {
    index = -1;
    el("seek").value = 0;
    el("prev").disabled = true;
    el("next").disabled = !frames.length;
    el("cameras").replaceChildren();
    el("frameTitle").textContent = "Cell " + cell.n + " · 相机快照";
    el("frameLabel").textContent = "此 cell 未保存快照";
  }
}
function jump(i) {
  const hash = "#cell=" + data.cells[i].n;
  if (location.hash === hash) selectCell(i);
  else location.hash = hash;
}
el("cellPanel").hidden = !data.cells.length;
el("cellCount").textContent = data.cells.length + " cells";
data.cells.forEach((c, i) => {
  const button = node("button");
  button.className = "cellRow";
  const calls = [...new Set((Array.isArray(c.calls) ? c.calls : []).map(call => call.name || call.tool).filter(Boolean))];
  const summary = [c.role, ...calls.filter(name => name !== "view_env_state")].join(" · ");
  button.append(node("span", "Cell " + c.n), node("span", summary), node("small", (c.steps ?? "—") + " 步"));
  button.title = summary;
  button.onclick = () => jump(i);
  cellButtons.push(button);
  el("cellList").append(button);
});
el("prevCell").onclick = () => jump(selected - 1);
el("nextCell").onclick = () => jump(selected + 1);
function fromHash() {
  if (!data.cells.length) return;
  const n = Number(new URLSearchParams(location.hash.slice(1)).get("cell"));
  selectCell(Math.max(0, data.cells.findIndex(c => c.n === n)));
}
window.addEventListener("hashchange", fromHash);
Object.entries(data.pictures).forEach(([name, url]) => el("pictures").append(picture(name, url)));
if (data.cells.length) fromHash();
else {
  if (frames.length) draw(0);
  mode(frames.length ? "frames" : clips.length ? "clips" : "pictures");
}
