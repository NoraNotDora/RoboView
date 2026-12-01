"""Build an offline trajectory review from saved robot episodes."""
from collections import Counter

import argparse
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

WEB = Path(__file__).with_name("web")
IMAGES = {".jpg", ".jpeg", ".png", ".webp"}


def read(path, default=None):
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else default


def lines(path):
    if path.is_file():
        with path.open(encoding="utf-8") as stream:
            yield from (json.loads(line) for line in stream if line.strip())


def cell_messages(messages):
    """Join a tool reply to the assistant call by ID, including retries."""
    pending = {}
    found = {}
    for msg in messages:
        for call in msg.get("tool_calls", []):
            pending[call["id"]] = (call.get("function", {}), msg.get("reasoning_content"))
        if msg.get("role") != "tool":
            continue
        fn, reason = pending.pop(msg.get("tool_call_id"), ({}, None))
        try:
            reply = json.loads(msg["content"])
            args = json.loads(fn.get("arguments", "{}"))
        except (ValueError, TypeError):
            continue
        if isinstance(reply, dict) and isinstance(reply.get("cell"), int):
            found[reply["cell"]] = {k: v for k, v in {
                "condition": args.get("condition"), "task": args.get("task"),
                "reasoning": reason}.items() if v}
    return found


def pyr_cells(work, asset):
    dispatch = cell_messages(read(work / "agent/messages.json", []))
    cells = []
    for role in ("action", "perception"):
        results = work / role / "results"
        worker = {}
        for session in read(results / "messages.json", []):
            if isinstance(session, list):
                worker.update(cell_messages(session))
        for path in results.glob("cell_*.json"):
            record = read(path)
            n = record["cell"]
            code = work / role / "cells" / (path.stem + ".py")
            state = record.get("state") or {}
            pictures = [results / Path(name).name for name in record.get("image_files", [])]
            cells.append(dict(n=n, role=role, frame=state.get("step"), steps=record.get("env_steps"),
                              code=code.read_text() if code.exists() else None,
                              dispatch=dispatch.get(n), reasoning=worker.get(n, {}).get("reasoning"),
                              output=record.get("stdout"), error=record.get("exception") or record.get("stderr"),
                              calls=record.get("primitive_calls"), state=state,
                              pictures=[asset(p) for p in pictures if p.is_file()]))
    return sorted(cells, key=lambda c: c["n"])


def hexa_turn_pictures(root, pictures):
    """Associate recorded look images with the assistant turn that produced them."""
    found = {}
    turn = 0
    for message in read(root / "transcript.json", []):
        if message.get("role") == "assistant":
            turn += 1
        content = message.get("content")
        if turn and message.get("role") == "user" and isinstance(content, list):
            for block in content:
                if not isinstance(block, dict) or block.get("type") != "picture":
                    continue
                name = Path(block.get("file") or "").name
                if name in pictures:
                    found.setdefault(turn, []).append(pictures[name])
    return found


def hexa_cells(root, pictures):
    replies = {e["turn"]: e for e in lines(root / "events.jsonl") if e.get("kind") == "reply"}
    cells = []
    records = list(lines(root / "cells.jsonl"))
    counts = Counter(c.get("turn") for c in records)
    looks = hexa_turn_pictures(root, pictures)
    for c in records:
        n = c["cell"]
        cells.append(dict(n=n, role="python", frame=n, steps=c["step_after"] - c["step_before"],
                          code=c.get("code"), output=c.get("output"), error=c.get("error"),
                          pictures=looks.get(c.get("turn"), []) if counts[c.get("turn")] == 1 else [],
                          calls=c.get("calls"), reasoning=replies.get(c.get("turn"), {}).get("reasoning"),
                          state={"step_before": c["step_before"], "step_after": c["step_after"]}))
    return cells


def make_gif(frames, site, fps, output):
    # Number files in snapshot order even when recording IDs have gaps.
    with tempfile.TemporaryDirectory() as tmp:
        listing = Path(tmp) / "sequence.txt"
        listing.write_text("".join("file '" + str((site / name).resolve()).replace("'", "'\\''") +
                                   "'\n" for name in frames))
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0",
                        "-i", str(listing), "-filter_complex_threads", "1", "-filter_complex",
                        f"setpts=N/({fps}*TB),split[a][b];[a]palettegen[p];[b][p]paletteuse",
                        "-r", str(fps), "-loop", "0", str(output)], check=True)


def video_step_index(movie, cells, steps):
    """Index a constant-rate PyRUA recording with one video frame per control step."""
    from fractions import Fraction

    ends = []
    total = 0
    for cell in cells:
        count = cell.get("steps")
        if not isinstance(count, int) or count < 0:
            return None
        total += count
        ends.append(total)
    if not total or total != steps:
        return None
    probe = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0",
                            "-show_entries", "stream=nb_frames,r_frame_rate,avg_frame_rate",
                            "-of", "json", str(movie)], capture_output=True, text=True)
    if probe.returncode:
        return None
    for stream in json.loads(probe.stdout).get("streams", []):
        if stream.get("nb_frames") != str(total):
            continue
        try:
            rate = Fraction(stream["avg_frame_rate"])
            if rate > 0 and rate == Fraction(stream["r_frame_rate"]):
                return dict(steps=total, fps=float(rate), ends=ends)
        except (KeyError, ValueError, ZeroDivisionError):
            continue
    return None


def build(root, site, gifs, fps):
    cache = {}
    media = site / "media"
    media.mkdir()

    def asset(path):
        path = path.resolve()
        if not path.is_relative_to(root):
            raise ValueError(f"Media outside the episode: {path}")
        if path not in cache:
            dest = media / f"{len(cache):06d}{path.suffix.lower()}"
            shutil.copyfile(path, dest)
            cache[path] = dest.relative_to(site).as_posix()
        return cache[path]

    result = read(root / "result.json", {})
    work = root / "workspace"
    sim = work / "simulator"
    frames = {}
    pictures = {}
    if (root / "cells.jsonl").is_file():
        kind = "HexaShell"
        for p in sorted((root / "frames").glob("*")):
            match = re.fullmatch(r"cell(\d+)_(.+)", p.stem)
            if match and p.suffix.lower() in IMAGES:
                frames.setdefault(int(match[1]), {})[match[2]] = asset(p)
        for p in sorted((root / "pictures").glob("*")):
            if p.suffix.lower() in IMAGES:
                pictures[p.name] = asset(p)
        cells = hexa_cells(root, pictures)
    elif sim.is_dir():
        kind = "PyRUA"
        cells = pyr_cells(work, asset)
        for camera in sorted(sim.glob("*.png")):
            if camera.is_dir():
                for p in sorted(camera.glob("*.png")):
                    if p.stem.isdecimal():
                        frames.setdefault(int(p.stem), {})[camera.stem] = asset(p)
    else:
        kind = "Media"
        cells = []
    clips = {p.name: asset(p) for folder in (root, sim) for p in sorted(folder.glob("*"))
             if p.is_file() and p.suffix.lower() in {".gif", ".mp4", ".webm"}}
    if not (frames or cells or clips or pictures):
        raise ValueError(f"No supported trajectory artifacts in {root}")
    ordered = [dict(id=n, cameras=frames[n]) for n in sorted(frames)]
    gif_cameras = {}
    video_sync = {}
    movie = sim / "episode.mp4"
    if kind == "PyRUA" and movie.is_file() and shutil.which("ffprobe"):
        sync = video_step_index(movie, cells, result.get("env_steps"))
        if sync:
            video_sync[clips[movie.name]] = sync
    if gifs:
        for i, camera in enumerate(sorted({c for row in frames.values() for c in row})):
            seq = [f["cameras"][camera] for f in ordered if camera in f["cameras"]]
            dest = media / f"camera-{i}.gif"
            make_gif(seq, site, fps, dest)
            url = dest.relative_to(site).as_posix()
            gif_cameras[url] = camera
            clips[camera + " · GIF"] = url
    data = dict(task=result.get("task", root.name), kind=kind, seed=result.get("seed"),
                instruction=result.get("task_language") or result.get("instruction"),
                status=result.get("status") or result.get("verdict"),
                success=result.get("official_environment_success", result.get("success")),
                steps=result.get("env_steps", result.get("step")),
                limit=result.get("max_episode_steps", result.get("step_limit")),
                frames=ordered, clips=clips, gifCameras=gif_cameras, videoSync=video_sync, pictures=pictures, cells=cells, fps=fps)
    for p in WEB.iterdir():
        shutil.copyfile(p, site / p.name)
    (site / "episode.js").write_text("window.episode = " + json.dumps(data, ensure_ascii=True) + ";\n")


def build_batch(root, site, gifs, fps):
    entries = []
    for folder in sorted(root.iterdir()):
        if not folder.is_dir():
            continue
        supported = ((folder / "workspace/simulator").is_dir() or (folder / "cells.jsonl").is_file()
                     or any(p.is_file() and p.suffix.lower() in {".gif", ".mp4", ".webm"}
                            for p in folder.iterdir()))
        if not supported:
            continue
        path = f"cases/{len(entries) + 1}/"
        case_site = site / path
        case_site.mkdir(parents=True)
        build(folder, case_site, gifs, fps)
        entries.append(dict(id=folder.name, path=path))
    if not entries:
        raise ValueError(f"No episode directories found in {root}")
    for p in WEB.iterdir():
        shutil.copyfile(p, site / p.name)
    (site / "episode.js").write_text("window.batchCases = " + json.dumps(entries) + ";\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("episode", type=Path)
    parser.add_argument("output", type=Path, help="new directory for the portable review")
    parser.add_argument("--batch", action="store_true", help="review the immediate episode directories together")
    parser.add_argument("--gif", action="store_true", help="also encode each camera as a looping GIF using FFmpeg")
    parser.add_argument("--fps", type=int, default=4, choices=range(1, 26), metavar="1..25")
    args = parser.parse_args()
    root, out = args.episode.resolve(), args.output.resolve()
    if not root.is_dir() or out.exists() or out.is_relative_to(root):
        parser.error("Choose an existing episode and a new output directory outside the episode.")
    if args.gif and not shutil.which("ffmpeg"):
        parser.error("--gif requires ffmpeg on PATH")
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        site = Path(tmp) / "site"
        site.mkdir()
        if args.batch:
            build_batch(root, site, args.gif, args.fps)
        else:
            build(root, site, args.gif, args.fps)
        site.rename(out)
    print(out / "index.html")


if __name__ == "__main__":
    main()
