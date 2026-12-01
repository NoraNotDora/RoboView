# RoboView

Review a saved robot episode in your browser. Play synchronized camera snapshots, scrub individual frames, play or download looping GIFs, and inspect the code and tool output for each cell.

## Build a review

Use Python 3.9 or later. Install FFmpeg on PATH to generate camera GIFs.

```sh
git clone https://github.com/NoraNotDora/RoboView.git
cd RoboView
python3 roboview.py /path/to/episode /path/to/new-review --gif --fps 4
```

Open `new-review/index.html` directly or serve that directory with `python3 -m http.server 8000 --directory /path/to/new-review --bind 127.0.0.1`. Copy the entire directory to move the review. Omit `--gif` to use snapshot playback and any existing GIF or video.

## Review a batch

Pass a directory whose immediate subdirectories contain episodes. Open the resulting
index and use the task selector to switch cases. Only the selected episode loads.
A link such as `index.html?case=OpenDrawer-s1#cell=52` opens a specific cell.
The case ID is the episode directory name.

```sh
python3 roboview.py /path/to/batch /path/to/new-batch-review --batch --gif
```

## Supported artifacts

| Source | Expected episode layout | Review features |
| --- | --- | --- |
| PyRUA | `workspace/simulator/<camera>.png/<snapshot>.png`, `workspace/{action,perception}/{cells,results}` | Synchronized cameras, cell result snapshots, available dispatch and reasoning records, code, errors, primitive calls and cell pictures |
| HexaShell | `cells.jsonl`, `frames/cellNNN_<camera>.jpg`, optional `events.jsonl` and `pictures/` | Cell-indexed camera views, control-step intervals, code, output, calls, recorded reasoning and look pictures |
| Media folder | GIF, MP4 or WebM files in the directory | Inline playback and download |

On desktop, select a cell in the left trajectory list to read its code alongside the corresponding cameras and available look images on the right. Switch the right pane to the full-episode GIF or video player for continuous playback. On narrow screens the viewer stacks the panes.

The timeline shows recorded snapshots at the selected frames per second. Simulation control steps can occur between snapshots. The GIF menu plays a looping image for a single camera. Use the camera timeline for pause, scrubbing and synchronized views. Select a cell to jump to its recorded frame. Links ending in `#cell=19` open a specific cell.

The builder writes a new static directory. Review contents include the selected episode’s code, outputs, images and available reasoning. Example paths in this repository are placeholders.

Playback, frame stepping and scrubbing follow the matching cell in the trajectory list. Generated camera GIF previews use the source snapshots for frame-accurate highlighting. PyRUA episode videos can follow control steps when ffprobe confirms one video frame per recorded step. Media without a timeline mapping show a notice.
