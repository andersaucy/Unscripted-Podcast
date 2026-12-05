# Presets

Version-controlled copies of the Adobe presets this extension depends on. They
live here so a preset can be restored after an application upgrade, a
preferences reset, or a move to another machine.

**The extension does not read presets from this folder.** It asks Premiere and
Adobe Media Encoder for them by name or by path, and both applications only
look inside their own preset folders. A preset here is a backup; to put one
into service, copy it into the matching folder below and restart the
application.

## Media Encoder export presets

`host/exportFirstDraft.jsx` scans for the highest installed Media Encoder
version that contains the preset:

```
~/Documents/Adobe/Adobe Media Encoder/<version>/Presets/Draft-Export.epr
```

| File | Used by | Notes |
| --- | --- | --- |
| `Draft-Export.epr` | First Draft Export (MP4) | 960×540 H.264, VBR 1-pass, 1.25 Mbps target / 2.5 Mbps max, AAC 48 kHz 96 kbps |
| `LowRes-CBR_1.epr` | — | Earlier low-res CBR preset, kept for reference |

If the MP4 export reports a missing preset, copy `Draft-Export.epr` into the
Presets folder of whichever Media Encoder version is installed.

## Premiere audio channel presets

Import & Configure Footage applies these through the Modify > Audio Channels
dialog, driven by `client/scripts/applyAudioChannelPreset.applescript`. The
AppleScript selects them *by name*, so a machine without them gets no useful
error — the dialog simply has nothing to pick. They belong in:

```
~/Documents/Adobe/Premiere Pro/<version>/Profile-<user>/Audio Channels Presets/
```

| File | Applied to | Notes |
| --- | --- | --- |
| `Unscripted-MXF1.acpreset` | Camera MXF clips | Single mono source channel |
| `Unscripted-WAV3.acpreset` | Recorder WAV clips | Multi-channel recorder layout |

Note the profile folder is named after the macOS user account, so the path
differs per machine even when the Premiere version matches.
