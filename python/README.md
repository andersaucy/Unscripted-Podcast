# Unscripted Color Engine

This service is deliberately independent of Premiere Pro. It accepts a media
path and timestamp, extracts one frame, and returns a versioned Lumetri-style
recommendation object. It never modifies media and never uploads frames.

## Setup

Python 3.10 or later is recommended.

```bash
../scripts/setup_color_engine.sh
```

Start manually when developing:

```bash
.venv/bin/python server.py --host 127.0.0.1 --port 8765
```

The CEP panel starts the same process automatically when its health check fails.

## API

`POST /v1/analyze`

```json
{
  "schema_version": "1.0",
  "media_path": "/absolute/path/CAM1.mxf",
  "timestamp_seconds": 7.0
}
```

The stable response fields are `schema_version`, `recommendations`,
`confidence`, and `warnings`. Metrics are diagnostic and may grow over time.
Any replacement analyzer should preserve the nine recommendation names and
their Lumetri ranges.

## Heuristic boundaries

- Exposure targets a conservative midtone median and is capped at ±1.25 stops.
- Highlights and shadows react to percentiles and measured clipping.
- Contrast reacts to the 5th–95th percentile dynamic range.
- Temperature and Tint use a bounded gray-world channel-balance estimate.
- Saturation correction is deliberately small.

These are neutral starting points, not creative grades or a Sensei replica.

## Tests

```bash
.venv/bin/python test_analyzer.py
```

