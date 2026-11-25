# Export presets

Version-controlled copies of the Adobe Media Encoder presets this extension
depends on. They live here so a preset can be restored after an AME upgrade,
a preferences reset, or a move to another machine.

**The extension does not read presets from this folder.** `host/exportFirstDraft.jsx`
asks Adobe Media Encoder for them by path:

```
~/Documents/Adobe/Adobe Media Encoder/26.0/Presets/Draft-Export.epr
```

So a preset here is only a backup. To put one into service, copy it into that
folder (or import it through AME) and restart Adobe Media Encoder.

| File | Used by | Notes |
| --- | --- | --- |
| `Draft-Export.epr` | First Draft Export (MP4) | 960×540 H.264, VBR 1-pass, 1.25 Mbps target / 2.5 Mbps max, AAC 48 kHz 96 kbps |
| `LowRes-CBR_1.epr` | — | Earlier low-res CBR preset, kept for reference |

If the MP4 export reports a missing preset, check that `Draft-Export.epr` is
in the AME presets folder above and that the version number in the path still
matches the Adobe Media Encoder release you are running.
