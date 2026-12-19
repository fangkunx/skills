#!/usr/bin/env python3
"""Validate a MiniMax H3 natural-language prompt produced by this skill."""

from __future__ import annotations

import argparse
import math
import re
from pathlib import Path


DURATION_RE = re.compile(r"生成一段\s*(\d+(?:\.\d+)?)\s*秒")
INTERVAL_RE = re.compile(r"(?<!\d)(\d+(?:\.\d+)?)\s*[—–-]\s*(\d+(?:\.\d+)?)\s*秒")
IMAGE_RE = re.compile(r"@图片(\d+)作为")
QUOTED_RE = re.compile(r"[“\"]([^”\"]+)[”\"]")
EFFECTIVE_CHAR_RE = re.compile(r"[\u4e00-\u9fffA-Za-z0-9]")
PLACEHOLDERS = ("TODO", "待确认", "待补充", "<填写", "[填写")
EPSILON = 1e-6


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("prompt", type=Path, help="UTF-8 text file containing one H3 prompt")
    parser.add_argument("--images", type=int, help="expected number of submitted images")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    text = args.prompt.read_text(encoding="utf-8-sig").strip()
    issues: list[str] = []
    warnings: list[str] = []

    duration_match = DURATION_RE.search(text)
    if not duration_match:
        issues.append("Missing '生成一段{时长}秒' declaration.")
        duration = None
    else:
        duration = float(duration_match.group(1))
        if not 1 <= duration <= 15:
            issues.append(f"Duration {duration:g}s is outside the supported 1–15s range.")

    intervals = [(float(a), float(b)) for a, b in INTERVAL_RE.findall(text)]
    if not intervals:
        issues.append("No time intervals such as '0—3秒' were found.")
    else:
        if abs(intervals[0][0]) > EPSILON:
            issues.append("The first interval must start at 0.")
        for index, (start, end) in enumerate(intervals, start=1):
            if end <= start:
                issues.append(
                    f"Interval {index} has a non-positive duration: {start:g}—{end:g}s."
                )
            if index > 1:
                previous_end = intervals[index - 2][1]
                if abs(start - previous_end) > EPSILON:
                    issues.append(
                        f"Timeline gap/overlap between intervals {index - 1} and {index}: "
                        f"{previous_end:g}s -> {start:g}s."
                    )
        if duration is not None and abs(intervals[-1][1] - duration) > EPSILON:
            issues.append(
                f"The final interval ends at {intervals[-1][1]:g}s, not {duration:g}s."
            )

    first_line = text.splitlines()[0] if text else ""
    image_ids = [int(value) for value in IMAGE_RE.findall(first_line)]
    if args.images is not None:
        expected = list(range(1, args.images + 1))
        if image_ids != expected:
            issues.append(f"First-line image IDs are {image_ids}; expected {expected}.")
    elif image_ids and image_ids != list(range(1, len(image_ids) + 1)):
        issues.append(f"First-line image IDs must be consecutive from 1; found {image_ids}.")

    leaked = [placeholder for placeholder in PLACEHOLDERS if placeholder in text]
    if leaked:
        issues.append("Unresolved placeholders: " + ", ".join(leaked))

    if duration is not None:
        dialogue = "".join(QUOTED_RE.findall(text))
        dialogue_chars = len(EFFECTIVE_CHAR_RE.findall(dialogue))
        recommended = min(36, max(2, math.floor(duration * 2.4)))
        if dialogue_chars > recommended:
            warnings.append(
                f"Dialogue has {dialogue_chars} effective characters; the approximate "
                f"upper budget for {duration:g}s is {recommended}. Review pacing, pauses, and actions."
            )

    for warning in warnings:
        print("WARN:", warning)
    for issue in issues:
        print("FAIL:", issue)
    if issues:
        return 1
    print("PASS: duration, timeline, image references, and placeholders are valid.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

