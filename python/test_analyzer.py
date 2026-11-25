"""Small deterministic smoke tests; run after installing requirements."""

from __future__ import annotations

import unittest

import numpy as np

from analyzer import analyze_frame


class AnalyzerTests(unittest.TestCase):
    def test_midgray_frame_stays_conservative(self) -> None:
        frame = np.full((180, 320, 3), 118, dtype=np.uint8)
        result = analyze_frame(frame)
        values = result["recommendations"]
        self.assertLess(abs(values["exposure"]), 0.5)
        self.assertLess(abs(values["temperature"]), 1.0)
        self.assertLess(abs(values["tint"]), 1.0)

    def test_dark_frame_recommends_positive_exposure(self) -> None:
        frame = np.full((180, 320, 3), 30, dtype=np.uint8)
        result = analyze_frame(frame)
        self.assertGreater(result["recommendations"]["exposure"], 0.0)
        self.assertGreaterEqual(result["recommendations"]["shadows"], 0.0)
        self.assertLessEqual(result["recommendations"]["exposure"], 0.45)

    def test_saturation_stays_in_conservative_range(self) -> None:
        muted = np.full((180, 320, 3), 100, dtype=np.uint8)
        vivid = np.zeros((180, 320, 3), dtype=np.uint8)
        vivid[:, :, 2] = 255
        for frame in (muted, vivid):
            saturation = analyze_frame(frame)["recommendations"]["saturation"]
            self.assertGreaterEqual(saturation, 96.0)
            self.assertLessEqual(saturation, 106.0)

    def test_warm_cast_recommends_cooling(self) -> None:
        frame = np.zeros((180, 320, 3), dtype=np.uint8)
        frame[:, :, 0] = 70
        frame[:, :, 1] = 110
        frame[:, :, 2] = 170
        result = analyze_frame(frame)
        self.assertLess(result["recommendations"]["temperature"], 0.0)


if __name__ == "__main__":
    unittest.main()
