# Unscripted-Podcast

[![Validate CEP extension](https://github.com/andersaucy/Unscripted-Podcast/actions/workflows/validate.yml/badge.svg)](https://github.com/andersaucy/Unscripted-Podcast/actions/workflows/validate.yml)
![Premiere Pro](https://img.shields.io/badge/Premiere%20Pro-24%2B-9999ff)
![CEP](https://img.shields.io/badge/Adobe%20CEP-9.0-222222)
![Version](https://img.shields.io/badge/version-1.3.0-4b8bf5)

A focused Adobe Premiere Pro automation panel for recurring podcast editing and
delivery. It turns timestamp notes into export-ready sequences, automates episode
media setup, and queues multi-format deliverables in Adobe Media Encoder.

It also includes an optional local OpenCV analysis engine that recommends and
applies deterministic Lumetri Basic Correction values by camera group.

> Portfolio note: this repository is a sanitized development snapshot. Personal
> filesystem paths and production-specific destinations have been replaced with
> portable defaults. The source is published for portfolio review; it is not
> released under an open-source license.

## Why it exists

Podcast production often repeats the same mechanical work: translate timestamp
notes into markers, duplicate templates, build social clips, organize media,
and queue several output formats. Unscripted-Podcast consolidates those
steps into one Premiere panel while keeping editorial decisions inside Premiere.

## Features

### Episode footage setup

- Resolves `01_Assets/Footage` beside the active project's parent folder,
  `00_Projects`.
- Recursively imports media without opening Finder or Explorer.
- Mirrors the on-disk directory hierarchy beneath a Premiere `Footage` bin.
- Compares normalized media paths and skips clips already in the project.
- Imports files independently so an unsupported sidecar cannot block a folder.
- Batch-selects MXF and WAV clips in the `Footage` bin and applies the saved
  Audio Channels presets `Unscripted-MXF1` and `Unscripted-WAV3` on macOS.
- Uses semantic macOS Accessibility controls rather than screen coordinates to
  select each preset in Premiere's native Modify Clip dialog.
- Retains the direct source-audio mapping path for Premiere versions where the
  legacy API remains writable.
- Detects the Premiere 26.x read-only audio-mapping regression instead of
  reporting false success.
- Shows persistent imported-footage and configured-audio checks in the panel,
  derived from the active project rather than button-click history.
- Writes the project episode number to the AE MOGRT control named
  `Episode Number` on V2 of `_CLIP INTRO` and renames `LowRes` to
  `### LowRes_v1` before the longer footage import and MXF/WAV preset stages,
  with independent completion badges.
- Verifies the numeric MOGRT value directly and rejects missing or ambiguous
  controls without relying on Effect Controls UI automation.
- Provides an expandable full-panel activity log for long import, audio, and
  multicam diagnostics.
- Applies Premiere's Teal label to video and Green label to audio sourced from
  `01_Assets/Footage`, even after media is moved into another project bin.
- Prepares a clean bin for Premiere's supported multicamera creation workflow.
- Creates `INTRO-###` and `TALK-###` multicamera source sequences from flexible
  episode filename stems, always ordering CAM1 first.
- Gracefully skips INTRO multicam creation if no INTRO files are found in the 
  project, allowing episodes without intro sequences to proceed with only the 
  TALK multicam.
- Keeps multicam creation independent from the separate **Finish TALK Layout**
  action, so optional Zencastr placement cannot block a valid multicam result.
- Opens both verified multicam source sequences as Timeline tabs and leaves
  `TALK-###` active when creation finishes.
- Extends **Create Episode Multicams** to apply Lumetri Color to every video
  TrackItem in `INTRO-###` and `TALK-###`, while skipping duplicate Lumetri
  instances. Separate Multicam and Lumetri badges show completion coverage.
- Leaves Lumetri's Basic Correction **Auto** button to the editor because that
  control is not exposed by Premiere's CEP scripting API.
- Includes matching recorder WAVs and prefers a unique MP3 containing
  `audio for sync`, `FORSYNC`, `FOR-SYNC`, or `Zencastr` as the TALK sync
  proxy. After synchronization,
  it places the Zencastr MOV on a new track at the MP3's exact timeline start.
- Falls back to direct Zencastr MOV synchronization when no proxy MP3 exists.
- Finishes TALK layout by first moving CAM2, CAM3, and CAM4 to V6-V8 to preserve 
  them from being overwritten. Then sets up V1=CAM1, V2=Zencastr guest video, 
  V3=CAM1 duplicate, V4=Zencastr duplicate, and V5=2x1 PNG graphic (extended across 
  timeline). The recorder's three WAV mono channels are sequentially placed on A1-A3 
  (P1 then P2) and Zencastr audio on A4.
- Prepares materials for manual side-by-side scene creation by duplicating CAM1 
  and Zencastr video to V3-V4, and placing the 2x1 PNG overlay graphic on V5. 
  The editor then resizes/repositions V3-V4 and nests them with V5 to create 
  the final side-by-side composition. CAM2-4 remain safely on V6-V8.
- Stores the synchronized MP3 time in an `Unscripted Zencastr Sync` sequence
  marker, removes the now-unneeded MP3, then uses the marker for Zencastr.
- Preserves recorder TrackItems by leaving WAV movement to the editor: P1 and P2
  are arranged sequentially on A1-A3 without any scripted reconstruction.
- Recognizes the completed manual layout, creates an `Unscripted WAV P2 Start`
  marker from P1's exact end, and only then places Zencastr on V2/A4.
- Verifies exact sequence creation, safely skips completed work, and refuses
  ambiguous stems, offline media, or uncertain Zencastr matches.
- Provides a quick-access button to open Premiere's native Project Manager dialog,
  allowing manual control over media collection settings including destination folder,
  consolidation options, and trimming to used portions only.

### First draft export

- Exports the active timeline in two formats simultaneously for rough-cut review:
  - MP4 video using the "low res CBR" preset to `Desktop/Podcast Exports`
  - OMF audio (48kHz, 16-bit, AIFF, separate tracks, complete files) to
    `{episode root}/02_Exports/Podcast###_Audio/{timeline name} audio.omf`
- Always exports the **full timeline** (entire sequence) to prevent accidental 
  partial exports from in/out point mistakes.
- Queues the MP4 export to Adobe Media Encoder while directly exporting the OMF file.
- Automatically creates the episode's `02_Exports/Podcast###_Audio` folder if
  it doesn't exist.

#### Operational notes

- On macOS, the first saved-audio-preset run may request Accessibility
  permission to control Premiere Pro. The `Unscripted-MXF1` and
  `Unscripted-WAV3` presets must exist in the active Premiere profile.
- For the optional TALK sidecar workflow, name the proxy MP3 with
  `audio for sync` or `Zencastr`. Multicam creation and TALK/Zencastr finishing
   remain separate actions so a sidecar problem cannot block multicam creation.
- For side-by-side scene preparation, ensure a PNG file with "2x1" or "2 by 1" 
  in its name is imported in your project. The panel will find this 2x1 overlay 
  graphic and place it on V5, extended across the timeline. It will also duplicate 
  CAM1 to V3 and Zencastr video to V4. You then manually resize/reposition clips 
  on V3-V4 and nest them together with V5 to create the final side-by-side composition.

### Auto Cut camera switching

Switches shots automatically based on who is talking, using the finished TALK
layout as its shot list. It only adds clips to a new top video track, so the
stacked layout underneath is never modified and the whole cut can be thrown
away by deleting that track's clips.

How a shot is chosen:

| Who is talking | Shots used, in rotation order |
| --- | --- |
| A host | the nested hosts-and-guest shot, CAM1 wide, that host's own camera |
| The guest | the Zencastr shot, the nested hosts-and-guest shot |
| Several people at once | CAM1 wide, the nested hosts-and-guest shot |
| Nobody | holds whatever is already on screen |

Host turns tighten gradually, opening on the widest framing and only reaching
the speaker's own camera if they keep going. The rotation advances every
`rotateSeconds` (12 by default), drifting up to `rotateVarianceSeconds`
either side so the cutting never settles into an audible beat. The variance
is deterministic, so re-running only changes what a rule change actually
changed. The same shot is never cut back to back, and no shot is shorter than
`minShotSeconds`.

Speaker detection reads the microphone tracks rather than the video: host
channels come off A1-A3 of the recorder WAV and the guest off the Zencastr
track. Each microphone is measured against its own noise floor and speaking
level, so uneven gain staging does not decide the edit, and a host only wins a
moment if they beat the next loudest mic by `bleedMarginDb` — which is what
stops in-room mic bleed from flickering between host cameras.

Every rule is in `config/autocut.json`. Loudness measurements are cached per
media file, so re-running after a rule change takes under a second instead of
re-analyzing the whole episode.

Shots are detected from the timeline rather than hardcoded: CAM1 becomes the
wide shot, the Zencastr clip becomes the guest shot, a nested sequence becomes
the hosts-and-guest shot, and CAM2/CAM3/CAM4 map to hosts 1/2/3 via
`hostCameraOrder`. Episodes missing any of these — two hosts, no nested shot
yet, no guest — fall back to whatever shots do exist.

### Timestamp-driven clip assembly

- Discovers `PodcastClips.txt` beside the active Premiere project and prompts
  for another local TXT file when it is missing.
- Parses titled `FROM`/`TO` ranges.
- Detects the number of valid ranges and preserves the established optional
  Clip Count override in the panel.
- Adds segmentation markers to the episode-aware `### LowRes_v1` sequence.
- Clones full-episode and `CLIP` template sequences into `ExportBin`.
- Inserts each range and applies Cross Dissolve and Constant Power transitions.
- Detects invalid, inverted, and zero-length ranges before editing the project.

### Intelligent camera-group color

- Uses selected video clips, falling back to all video clips in the active
  sequence when nothing is selected.
- Groups media by camera tokens such as `CAM1`/`CAM2`, then by media folder when
  filenames contain no camera identifier.
- Analyzes one representative frame per group in an independent localhost
  Python service using OpenCV and NumPy.
- Previews Exposure, Contrast, Highlights, Shadows, Whites, Blacks,
  Temperature, Tint, and Saturation before changing Premiere clips.
- Adds Lumetri only when needed and applies the approved Basic Correction values
  consistently to every clip in the group.
- Uses a versioned JSON API so a future vision/ML analyzer can replace the
  deterministic implementation without changing the Premiere integration.

Install the local engine once:

```bash
./scripts/setup_color_engine.sh
```

The panel starts `python/.venv/bin/python python/server.py` automatically on the
first analysis request. FFmpeg is optional and is used when OpenCV cannot decode
a camera container directly. The service binds only to `127.0.0.1:8765`.

Run its deterministic tests after setup:

```bash
python/.venv/bin/python python/test_analyzer.py
```

### Adobe Media Encoder delivery

- Recursively discovers sequences inside `ExportBin`.
- Queues H.264 video and MP3 audio deliverables.
- Sanitizes sequence names for safe output filenames.
- Supports configurable presets, output locations, and optional batch start.

## Architecture

```mermaid
flowchart LR
    UI["CEP panel<br/>HTML · CSS · JavaScript"]
    Bridge["CSInterface<br/>evalScript"]
    Host["Premiere host<br/>ExtendScript"]
    Presets["macOS helper<br/>named Audio Channels presets"]
    PPro["Premiere project<br/>Sequences · clips · markers"]
    AME["Adobe Media Encoder"]
    ColorAPI["Local color API<br/>HTTP · JSON v1"]
    Analyzer["OpenCV analyzer<br/>deterministic heuristics"]

    UI --> Bridge --> Host
    UI --> Presets --> PPro
    Host --> PPro
    Host --> AME
    UI --> ColorAPI --> Analyzer
```

The CEP interface calls modular ExtendScript tasks through Adobe's
`CSInterface.evalScript` bridge. Premiere project mutations remain in the host
layer.

See [Architecture](docs/ARCHITECTURE.md) for module responsibilities and data
flows.

## Project structure

```text
.
├── CSXS/manifest.xml          CEP extension manifest
├── client/
│   ├── index.html             Panel markup
│   ├── css/style.css          Premiere-style interface
│   └── js/
│       ├── main.js            Panel UI orchestration
│       └── CSInterface.js     Adobe CEP bridge
│   └── scripts/
│       ├── applyAudioChannelPreset.applescript
│       └── createEpisodeMulticam.applescript
├── host/
│   ├── index.jsx              Shared helpers and task includes
│   ├── episodeIdentity.jsx    Episode graphic and LowRes naming
│   ├── episodeSetup.jsx       Footage import and audio interpretation
│   ├── multicamSetup.jsx      INTRO/TALK discovery and selection
│   ├── collectEpisode.jsx     Premiere Project Manager collection workflow
│   ├── projectManager.jsx     Quick access to native Project Manager dialog
│   ├── exportFirstDraft.jsx   First draft MP4 + OMF export automation
│   ├── autoCut.jsx            Auto Cut inspection and timeline assembly
│   ├── markClips.jsx          Timestamp-to-sequence workflow
│   └── renderUnscripted.jsx   Adobe Media Encoder queueing
├── config/autocut.json        Auto Cut editorial rules
├── docs/ARCHITECTURE.md
└── scripts/
    ├── validate.sh
    └── autocut/
        ├── analyze.js         Auto Cut CLI: job file in, cut plan out
        ├── envelope.js        ffmpeg loudness measurement and caching
        └── rules.js           Speaker detection and shot selection
```

## Requirements

- Adobe Premiere Pro 24.0 or newer.
- A CEP-compatible development environment.
- Adobe Media Encoder for queued exports.
- On macOS, the saved Premiere Audio Channels presets `Unscripted-MXF1` and
  `Unscripted-WAV3`, plus permission for Premiere Pro to control System Events.
- Node.js and ffmpeg for Auto Cut. Node.js and `xmllint` are also used for
  repository validation.

On macOS with Homebrew:

```bash
brew install libxml2 node ffmpeg
```

## Installation for development

Clone the repository:

```bash
git clone https://github.com/andersaucy/Unscripted-Podcast.git
```

Place the repository—or a symbolic link to it—in the user CEP extensions
directory:

```text
macOS:   ~/Library/Application Support/Adobe/CEP/extensions/
Windows: %APPDATA%\Adobe\CEP\extensions\
```

Because this is an unsigned development extension, CEP debug mode must be
enabled for the installed CSXS runtime. Restart Premiere after installing or
updating the panel, then open **Window → Extensions → Unscripted-Podcast**.

## Project conventions

The baseline workflow expects:

- A saved project directly inside `00_Projects`.
- A `01_Assets/Footage` folder beside `00_Projects`.
- A legacy sequence named `LowRes` (renamed automatically to `### LowRes_v1`).
- A sequence named `_CLIP INTRO` with one AE MOGRT on V2 exposing a numeric
  control named `Episode Number`.
- A template sequence named `CLIP`.
- Timestamp notes named `PodcastClips.txt` beside the saved project.
- Generated sequences collected beneath `ExportBin`.

`Unscripted-MXF1` should contain one mono clip mapped to source channel 1.
`Unscripted-WAV3` should contain three mono clips mapped to source channels 5,
6, and 7.

```text
Episode 123/
├── 00_Projects/
│   ├── Episode123.prproj
│   └── PodcastClips.txt
└── 01_Assets/
    └── Footage/
        ├── CameraA.mxf
        └── Recorder.wav
```

Example timestamp file:

```text
TITLE= Episode 123

TITLE= The opening story
FROM= 1:24
TO= 3:08

TITLE= A useful takeaway
FROM= 12:40
TO= 14:02
```

## Export configuration

The **Render / Queue in AME** task looks for:

```text
Documents/
└── Adobe/Adobe Media Encoder/26.0/Presets/
    ├── YouTube-1080.epr
    └── Mp3-Export.epr
```

The **Export First Draft** task looks for:

```text
Documents/
└── Adobe/Adobe Media Encoder/26.0/Presets/
    └── low res CBR.epr
```

Final exports are written to `Podcast Exports` on the current user's Desktop. 
First draft OMF audio files are written to
`02_Exports/Podcast###_Audio` alongside `00_Projects`. Update the configuration
block near the top of the respective `.jsx` files when preset versions, names,
or destinations differ.

## Validation

Run the same checks used by CI:

```bash
bash scripts/validate.sh
```

The script verifies:

- Panel JavaScript syntax.
- ExtendScript module syntax where Node parsing is compatible.
- CEP manifest XML validity.
- Expected extension entry points.

Premiere DOM behavior still requires an integration test inside Premiere with
representative project media.

## Engineering decisions

- **Additive task modules:** each panel action lives in a focused host module.
- **Structured host responses:** ExtendScript tasks return serialized status,
  message, and log data instead of blocking alerts.
- **Graceful degradation:** missing projects, sequences, timestamp files, or
  presets produce actionable panel errors.
- **Portable public configuration:** user-specific paths are not committed.

## Roadmap

- Configurable episode folder and channel-mapping profiles.
- Camera-label metadata derived from filename patterns.
- Import progress events for very large episode folders.
- Native multicamera creation when Adobe exposes a supported scripting API.
- Configurable export presets through the panel UI.

## Status

This is a working internal automation tool presented as a portfolio case study.
It is not an Adobe product and is not affiliated with or endorsed by Adobe.

See [CHANGELOG.md](CHANGELOG.md) for repository history.

## License and third-party code

Copyright © 2026 `andersaucy`. All rights reserved. The original project code is
published for viewing and portfolio evaluation only; no permission to use,
modify, redistribute, or commercialize it is granted. See [LICENSE.md](LICENSE.md).

`client/js/CSInterface.js` is supplied by Adobe and remains governed by Adobe's
own license terms. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
