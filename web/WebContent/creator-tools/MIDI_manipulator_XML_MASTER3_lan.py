"""
MusicXML Manipulator — LAN copy only.
The desktop script stays MIDI_manipulator_XML_MASTER3.py.
This file is what the private web page loads. It skips Sibelius fretboard
diagrams (ChordWithFretBoard) so a guitar MusicXML file does not crash.
It writes MusicXML 3.1 so Sibelius 2021.2 build 3268 can import the file.
music21's own default is 4.0, which that Sibelius build rejects and then freezes on.
Backup of the desktop script before the fretboard change: MIDI_manipulator_XML_MASTER3_v3_backup.py
"""

# =============================================================================
# DEPENDENCIES (install before first use)
# =============================================================================
# Python 3.7+. Standard library: argparse, copy, os, sys, typing.
#
# External (pip):
#   pip install music21
#
# That is the only required package. music21 reads/writes MusicXML and many
# other formats.
# =============================================================================
# PATHS WITH SPACES OR QUOTES
# =============================================================================
# File paths often contain spaces (e.g. "My Song.musicxml"). This script handles
# them: when you type or paste a path in the menu, spaces are preserved and
# surrounding quotes are stripped, so you can paste paths like:
#   /Users/me/My Folder/My Song.musicxml
#   "C:\Documents\My Song.xml"
# Do not run the path as a shell command; enter it only when the script asks
# for "Input MusicXML file path" or "Output MusicXML file path".
# =============================================================================
# FEATURES (menu options 1–8, 0)
# =============================================================================
# 1. Merge all parts into one
# 2. Min pitch (raise notes below) — e.g. 40 = E2
# 3. Remove unison duplicates
# 4. Remove redundant pitch classes (one note per note name in chords)
# 5. Quantize timing (whole → thirtysecond)
# 6. Add text annotations (lyric, expression, fingering, articulation)
# 7. Auto-number (guitar string or finger labels)
# 8. Process MusicXML
# 0. Quit
# =============================================================================
# HOW TO USE
# =============================================================================
# Menu:  python MIDI_manipulator_XML_MASTER3.py
# CLI:   python MIDI_manipulator_XML_MASTER3.py -i input.musicxml -o output.musicxml [options]
# =============================================================================

import argparse
import os
import random
import re
import sys
import xml.etree.ElementTree as ET
from copy import deepcopy
from typing import Callable, Dict, List, Optional, Sequence, Set, Tuple

from fractions import Fraction

from music21 import (
    articulations,
    chord,
    clef,
    converter,
    defaults,
    duration as m21duration,
    expressions,
    harmony,
    instrument,
    interval,
    key,
    layout,
    meter,
    note,
    pitch,
    spanner,
    stream,
)


GRID_MAP = {
    "whole": 4.0,
    "half": 2.0,
    "quarter": 1.0,
    "eighth": 0.5,
    "sixteenth": 0.25,
    "thirtysecond": 0.125,
}

# Max onset slip in quarterLength. "tighter" is a bit faster than a 128th.
HUMANIZE_TIMING_QL = {
    "tighter": 1.0 / 128.0,
    "hundredtwentyeighth": 1.0 / 96.0,
    "sixtyfourth": 1.0 / 64.0,
    "thirtysecond": 1.0 / 32.0,
}

# ---------------------------------------------------------------------------
# Expressible duration grid (binary + common triplets) — 2026-12-07
# ---------------------------------------------------------------------------
# Pure 64th lattice (0.0625) cannot hold triplets; old repairs rewrote
# 16th-triplet notes (ql=1/6) into nearby binary lengths, then often blanked
# the measure as a rest when export still failed.
#
# MIDI ticks at TPB=480: 32nd trip=40, 16th trip=80, 8th trip=160, qtr trip=320
# ---------------------------------------------------------------------------
_BINARY_QL_POWERS = [
    Fraction(1, 64), Fraction(1, 32), Fraction(1, 16), Fraction(1, 8),
    Fraction(1, 4), Fraction(1, 2), Fraction(1), Fraction(2), Fraction(4),
]
_TRIPLET_QL = [
    Fraction(1, 12), Fraction(1, 6), Fraction(1, 3),
    Fraction(2, 3), Fraction(4, 3),
    Fraction(1, 9), Fraction(2, 9), Fraction(4, 9),
]


def _build_expressible_ql_candidates() -> List[Fraction]:
    out: Set[Fraction] = set()
    for q in _BINARY_QL_POWERS:
        out.add(q)
        out.add(q * Fraction(3, 2))
        out.add(q * Fraction(7, 4))
    for q in _TRIPLET_QL:
        out.add(q)
        out.add(q * Fraction(3, 2))
    for a in list(out):
        for b in _BINARY_QL_POWERS[:6]:
            out.add(a + b)
    return sorted(q for q in out if q > 0)


_EXPRESSIBLE_QL = _build_expressible_ql_candidates()


def _denom_factors_only_2_and_3(denominator: int) -> bool:
    d = abs(int(denominator))
    if d == 0:
        return False
    while d % 2 == 0:
        d //= 2
    while d % 3 == 0:
        d //= 3
    return d == 1


def _nearest_expressible_ql(ql: float) -> Fraction:
    try:
        target = Fraction(ql).limit_denominator(192)
    except Exception:
        target = Fraction(1, 16)
    if target <= 0:
        return Fraction(1, 64)
    for cand in _EXPRESSIBLE_QL:
        if abs(float(cand) - float(target)) < 1e-6:
            return cand
    if _denom_factors_only_2_and_3(target.denominator) and target.denominator <= 96:
        return target
    return min(_EXPRESSIBLE_QL, key=lambda c: abs(float(c) - float(target)))


def _strip_copied_voice_tags(el) -> None:
    """Clear voice/stem copied from multi-staff sources (piano RH+LH both use 1–2)."""
    try:
        if hasattr(el, "voice"):
            el.voice = None
    except Exception:
        pass
    try:
        if hasattr(el, "stemDirection"):
            el.stemDirection = None
    except Exception:
        pass


DEFAULT_TIME_WINDOW = 0.01

GUITAR_STRINGS: List[Tuple[int, int]] = [
    (6, 40), (5, 45), (4, 50), (3, 55), (2, 59), (1, 64),
]


def load_score(path: str) -> stream.Score:
    return converter.parse(path)


def _duration_needs_repair(el) -> bool:
    dur = getattr(el, "duration", None)
    if dur is None:
        return False
    dtype = getattr(dur, "type", None)
    return dtype in ("inexpressible", None) or dtype == ""


def _element_measure_label(el) -> str:
    m = el.getContextByClass(stream.Measure)
    part = el.getContextByClass(stream.Part)
    mnum = str(m.number) if m is not None else "?"
    pname = getattr(part, "partName", None) or getattr(part, "id", None) or ""
    return f"measure {mnum}" + (f" ({pname})" if pname else "")


def _force_expressible_duration(el, grid: float = 0.0625) -> bool:
    """Rebuild durations MusicXML cannot write; prefer binary+triplet cells."""
    dur = getattr(el, "duration", None)
    if dur is None:
        return False
    before = (getattr(dur, "type", None), float(dur.quarterLength))
    try:
        ql = dur.quarterLength
        dur.quarterLength = Fraction(ql).limit_denominator(96)
    except Exception:
        try:
            dur.quarterLength = ql
        except Exception:
            pass
    if getattr(dur, "type", None) == "inexpressible" or getattr(dur, "type", None) in (None, ""):
        try:
            ql = float(dur.quarterLength)
            if ql <= 0:
                ql = grid
            snapped = _nearest_expressible_ql(ql)
            el.duration = m21duration.Duration(quarterLength=snapped)
        except Exception:
            try:
                el.duration = m21duration.Duration(
                    quarterLength=_nearest_expressible_ql(grid)
                )
            except Exception:
                return False
    after = (
        getattr(el.duration, "type", None),
        float(el.duration.quarterLength),
    )
    return after != before


def _duration_is_weird(el, max_denominator: int = 96) -> bool:
    dur = getattr(el, "duration", None)
    if dur is None:
        return False
    if getattr(dur, "type", None) in ("inexpressible", None, ""):
        return True
    try:
        fr = Fraction(dur.quarterLength).limit_denominator(10**6)
        if fr.denominator > max_denominator:
            return True
        if not _denom_factors_only_2_and_3(fr.denominator):
            return True
    except Exception:
        return True
    try:
        components = list(getattr(dur, "components", []) or [])
        if components:
            # Tuplet durations: component ql is written length; actual ql is scaled.
            tuplets = list(getattr(dur, "tuplets", []) or [])
            if not tuplets:
                comp_sum = sum(float(c.quarterLength) for c in components)
                if abs(comp_sum - float(dur.quarterLength)) > 1e-6:
                    return True
            if any(getattr(c, "type", None) == "inexpressible" for c in components):
                return True
    except Exception:
        return True
    return False


def _snap_duration(el, grid: float = 0.0625) -> bool:
    """Snap onto nearest expressible (binary+triplet) length. Never wipe triplets for 32nd grid."""
    try:
        ql = float(el.duration.quarterLength)
    except Exception:
        ql = grid
    if ql <= 0:
        ql = grid
    snapped = _nearest_expressible_ql(ql)
    if grid and grid >= 0.125:
        near_triplet = any(abs(float(t) - ql) < 1e-4 for t in _TRIPLET_QL)
        if not near_triplet:
            snapped = Fraction(max(grid, round(ql / grid) * grid)).limit_denominator(64)
    try:
        before = float(el.duration.quarterLength)
        el.duration = m21duration.Duration(quarterLength=snapped)
        return abs(before - float(snapped)) > 1e-9 or _duration_is_weird(el)
    except Exception:
        return False


def _snap_weird_durations(
    score: stream.Score,
    grid: float = 0.0625,
    force_all: bool = False,
) -> List[str]:
    """Snap free / broken Fraction durations onto an expressible grid for export."""
    touched: Set[str] = set()
    for el in score.recurse().notesAndRests:
        if not force_all and not _duration_is_weird(el):
            continue
        if _snap_duration(el, grid):
            touched.add(_element_measure_label(el))
    grid_label = (
        "binary+triplet cell"
        if abs(grid - 0.0625) < 1e-9
        else ("32nd" if abs(grid - 0.125) < 1e-9 else f"{grid}ql")
    )
    return sorted(
        f"{label}: snapped a weird rhythm to the nearest {grid_label} so MusicXML could export"
        for label in touched
    )


def _repair_inexpressible_durations(score: stream.Score) -> List[str]:
    """Walk the score and fix inexpressible / weird Fraction durations before write."""
    touched: Set[str] = set()
    for el in score.recurse().notesAndRests:
        if not (_duration_needs_repair(el) or _duration_is_weird(el)):
            continue
        if _force_expressible_duration(el) or _snap_duration(el, 0.0625):
            touched.add(_element_measure_label(el))
    return sorted(
        f"{label}: approximated an inexpressible rhythm so MusicXML could export"
        for label in touched
    )


def _is_duration_export_error(exc: BaseException) -> bool:
    msg = str(exc).lower()
    return any(
        token in msg
        for token in (
            "inexpressible",
            "cannot split",
            "quarterlength",
            "quarter length",
            "duration",
            "musicxml",
        )
    )


def _exception_measure_context(exc: BaseException) -> Tuple[str, str]:
    """Pull measure/part labels off an export exception when music21 provides them."""
    mnum = str(getattr(exc, "measureNumber", "") or "").strip()
    pname = str(getattr(exc, "partName", "") or "").strip()
    if mnum:
        return mnum, pname
    text = str(exc)
    m = re.search(r"measure\s*\(([^)]*)\)", text, re.I)
    p = re.search(r"part\s*\(([^)]*)\)", text, re.I)
    if m:
        mnum = (m.group(1) or "").strip()
    if p:
        pname = (p.group(1) or "").strip()
    return mnum, pname


def _probe_split_problem_labels(score: stream.Score) -> List[str]:
    """Find notes whose durations cannot split cleanly; return measure labels.

    The Fraction / 'cannot split by quarter length list' error often has no
    measureNumber on the exception. Probing each note recovers it.
    """
    from copy import deepcopy

    labels: Set[str] = set()
    notes = list(score.recurse().notesAndRests)
    pool = [el for el in notes if _duration_is_weird(el)]
    if not pool:
        pool = [
            el
            for el in notes
            if len(list(getattr(getattr(el, "duration", None), "components", []) or [])) > 1
            or getattr(getattr(el, "duration", None), "type", None) in ("complex", "inexpressible")
        ]
    if not pool:
        pool = notes
    for el in pool:
        label = _element_measure_label(el)
        dur = getattr(el, "duration", None)
        if dur is None:
            continue
        try:
            components = list(getattr(dur, "components", []) or [])
            if len(components) > 1:
                comp_sum = sum(Fraction(str(c.quarterLength)) for c in components)
                if Fraction(str(dur.quarterLength)) != comp_sum:
                    labels.add(label)
                    continue
            if _duration_is_weird(el):
                labels.add(label)
                continue
            if getattr(dur, "type", None) in ("complex", "inexpressible") or len(components) > 1:
                deepcopy(el).splitAtDurations()
        except Exception:
            labels.add(label)
    return sorted(labels)


def _warn_for_split_failure(
    score: stream.Score,
    exc: BaseException,
    warnings: List[str],
) -> str:
    """Append user-facing warnings with measure numbers; return a primary label."""
    mnum, pname = _exception_measure_context(exc)
    if mnum:
        label = f"measure {mnum}" + (f" ({pname})" if pname else "")
        msg = f"{label}: rhythm could not be written exactly; approximated for export"
        if msg not in warnings:
            warnings.append(msg)
        return label

    labels = _probe_split_problem_labels(score)
    if labels:
        for label in labels:
            msg = f"{label}: rhythm could not be written exactly; approximated for export"
            if msg not in warnings:
                warnings.append(msg)
        return labels[0]

    # Last resort: still warn, even without a measure number.
    short = str(exc).split(":")[0].strip()
    msg = (
        "A rhythm could not be written exactly (measure number unknown); "
        f"approximated for export — {short}"
    )
    if msg not in warnings:
        warnings.append(msg)
    return ""


def remove_long_phrase_slurs(score: stream.Score, min_notes: int = 5) -> int:
    """Remove slur/phrase marks that span more than four notes.

    In MusicXML, phrase marks are usually long slurs. Short legato slurs
    (2–4 notes) are left alone.
    """
    removed = 0
    for slur in list(score.recurse().getElementsByClass(spanner.Slur)):
        spanned = list(slur.getSpannedElements())
        if len(spanned) < min_notes:
            continue
        site = slur.activeSite
        if site is None:
            continue
        try:
            site.remove(slur)
            removed += 1
        except Exception:
            pass
    return removed


def remove_pedal_marks(score: stream.Score) -> int:
    """Remove pedal lines and pedal bounce/gap objects from the score."""
    removed = 0
    pedal_classes = (
        expressions.PedalMark,
        expressions.PedalBounce,
        expressions.PedalGapStart,
        expressions.PedalGapEnd,
    )
    for cls in pedal_classes:
        for el in list(score.recurse().getElementsByClass(cls)):
            site = el.activeSite
            if site is None:
                continue
            try:
                site.remove(el)
                removed += 1
            except Exception:
                pass
    # Some exports store Ped. / * as bare text expressions.
    for el in list(score.recurse().getElementsByClass(expressions.TextExpression)):
        raw = str(getattr(el, "content", "") or "").strip().lower()
        if raw in {"ped", "ped.", "pedal", "*", "sos", "sostenuto"}:
            site = el.activeSite
            if site is None:
                continue
            try:
                site.remove(el)
                removed += 1
            except Exception:
                pass
    return removed


def _iter_target_measures(score: stream.Score, measure_number: str, part_name: str):
    """Yield measures matching the exporter's measure/part labels."""
    want_m = str(measure_number or "").strip()
    want_p = str(part_name or "").strip()
    parts = list(score.parts) if hasattr(score, "parts") and score.parts else [score]
    for part in parts:
        pname = str(getattr(part, "partName", None) or getattr(part, "id", None) or "").strip()
        if want_p and pname and want_p != pname:
            continue
        for m in part.getElementsByClass(stream.Measure):
            if want_m and str(m.number) != want_m:
                continue
            yield part, m


def _scrub_measure_durations(score: stream.Score, measure_number: str, part_name: str) -> bool:
    changed = False
    for _part, m in _iter_target_measures(score, measure_number, part_name):
        for el in m.recurse().notesAndRests:
            if _force_expressible_duration(el):
                changed = True
            else:
                # Still try a rebuild even when type looks fine — export failed here.
                if _force_expressible_duration(el, grid=0.03125):
                    changed = True
    return changed


def _bar_quarter_length(measure) -> float:
    try:
        ts = measure.timeSignature or measure.getContextByClass(meter.TimeSignature)
        if ts is not None:
            return float(ts.barDuration.quarterLength)
    except Exception:
        pass
    try:
        return float(measure.barDuration.quarterLength)
    except Exception:
        return 4.0


def _expressible_bar_rest(bar_ql: float):
    """Build a full-bar rest with a duration MusicXML can always write."""
    ql = float(bar_ql) if bar_ql and bar_ql > 0 else 4.0
    # Prefer a small number of plain quarter rests tied via one complex duration.
    quarters = max(1, int(round(ql)))
    if abs(quarters - ql) > 0.001:
        quarters = max(1, int(ql)) or 4
    rest = note.Rest()
    # Explicit quarter components avoid 'inexpressible' for odd bar lengths.
    rest.duration = m21duration.Duration()
    rest.duration.clear()
    for _ in range(quarters):
        rest.duration.addDurationTuple(
            m21duration.durationTupleFromTypeDots("quarter", 0)
        )
    if getattr(rest.duration, "type", None) == "inexpressible":
        rest.duration = m21duration.Duration(quarterLength=float(quarters))
    if getattr(rest.duration, "type", None) == "inexpressible":
        rest.duration = m21duration.Duration(type="whole")
    return rest


def _blank_measure_as_rest(score: stream.Score, measure_number: str, part_name: str) -> bool:
    """Last resort: replace a measure's notes with a clean expressible rest."""
    blanked = False
    targets = list(_iter_target_measures(score, measure_number, part_name))
    if not targets and measure_number:
        # Fallback: match by measure number only across the whole score.
        for m in score.recurse().getElementsByClass(stream.Measure):
            if str(m.number) == str(measure_number):
                targets.append((m.getContextByClass(stream.Part), m))
    for _part, m in targets:
        bar_ql = _bar_quarter_length(m)
        for el in list(m.recurse().notesAndRests):
            site = el.activeSite
            if site is not None:
                try:
                    site.remove(el)
                except Exception:
                    pass
        for voice in list(m.recurse().getElementsByClass(stream.Voice)):
            site = voice.activeSite
            if site is not None:
                try:
                    site.remove(voice)
                except Exception:
                    pass
        m.insert(0.0, _expressible_bar_rest(bar_ql))
        blanked = True
        print(f"[export] Blanked measure {measure_number} to a clean rest (bar_ql={bar_ql}).")
    return blanked


def _force_snap_measure(score: stream.Score, measure_number: str, part_name: str, grid: float = 0.0625) -> int:
    """Snap every note/rest in a measure onto a fine grid with fresh Duration objects."""
    changed = 0
    targets = list(_iter_target_measures(score, measure_number, part_name))
    if not targets and measure_number:
        for m in score.recurse().getElementsByClass(stream.Measure):
            if str(m.number) == str(measure_number):
                targets.append((m.getContextByClass(stream.Part), m))
    for _part, m in targets:
        for el in list(m.recurse().notesAndRests):
            if _snap_duration(el, grid) or _force_expressible_duration(el, grid):
                changed += 1
            else:
                # Nuclear: still prefer triplet-aware cells over pure binary grid.
                try:
                    ql = float(el.duration.quarterLength)
                except Exception:
                    ql = grid
                el.duration = m21duration.Duration(
                    quarterLength=_nearest_expressible_ql(ql if ql > 0 else grid)
                )
                changed += 1
    return changed


def save_score(score: stream.Score, path: str) -> List[str]:
    """Write MusicXML 3.1, which Sibelius 2021.2 build 3268 can import.

    music21 10 writes version 4.0 unless this is set for the duration of the
    save. Sibelius then shows "newer version of MusicXML" and freezes when
    Yes is chosen. The desktop script is left on music21's own default.

    A path ending in .mxl is a zip. music21 builds that zip immediately, and
    reading the zip as text fails at the first binary byte. Write the plain
    MusicXML, adjust the tab staff, then compress.

    Free / inexpressible rhythms (common in Chopin) no longer abort the whole
    export. Those measures are approximated, and a list of warnings is returned.
    """
    from music21.musicxml.xmlObjects import MusicXMLExportException

    warnings: List[str] = _repair_inexpressible_durations(score)
    previous = defaults.musicxmlVersion
    defaults.musicxmlVersion = "3.1"
    wants_mxl = str(path).lower().endswith(".mxl")
    xml_path = os.path.splitext(path)[0] + ".musicxml" if wants_mxl else path
    try:
        scrubbed: Set[Tuple[str, str]] = set()
        blanked: Set[Tuple[str, str]] = set()
        snap_64_done = False
        snap_32_done = False
        global_repair_done = False
        for _attempt in range(64):
            try:
                score.write("musicxml", fp=xml_path, compress=False)
                break
            except Exception as exc:
                if not (
                    isinstance(exc, MusicXMLExportException)
                    or _is_duration_export_error(exc)
                ):
                    raise
                # Always record a user-facing warning; recover measure # when missing.
                _warn_for_split_failure(score, exc, warnings)
                mnum, pname = _exception_measure_context(exc)
                if not mnum:
                    probed = _probe_split_problem_labels(score)
                    if probed:
                        # Use first probed measure as the scrub target.
                        m = re.match(r"measure\s+(\S+)", probed[0])
                        if m:
                            mnum = m.group(1)
                        p = re.search(r"\(([^)]+)\)\s*$", probed[0])
                        if p:
                            pname = p.group(1)
                key = (mnum, pname)
                label = f"measure {mnum}" + (f" ({pname})" if pname else "")

                # Scrub the failing measure with triplet-aware snaps first.
                # (Old path blanked to a rest right after one scrub — that is why
                # 16th-triplet bars often came back as weird rests.)
                if mnum and key not in scrubbed:
                    scrubbed.add(key)
                    n = _force_snap_measure(score, mnum, pname, grid=0.0625)
                    _scrub_measure_durations(score, mnum, pname)
                    print(f"[export] Scrubbed {label} ({n} durations). Retrying.")
                    msg = (
                        f"{label}: rhythm could not be written exactly; "
                        "approximated for export"
                    )
                    if msg not in warnings:
                        warnings.append(msg)
                    continue

                if not snap_64_done:
                    snap_64_done = True
                    snapped = _snap_weird_durations(score, grid=0.0625, force_all=False)
                    for w in snapped:
                        if w not in warnings:
                            warnings.append(w)
                    if not snapped:
                        for w in _snap_weird_durations(score, grid=0.0625, force_all=True):
                            if w not in warnings:
                                warnings.append(w)
                    continue

                if not snap_32_done:
                    snap_32_done = True
                    # Second pass stays triplet-aware (old 0.125 binary pass wiped 16th trips).
                    for w in _snap_weird_durations(score, grid=0.0625, force_all=True):
                        if w not in warnings:
                            warnings.append(w)
                    continue

                if not global_repair_done:
                    global_repair_done = True
                    for w in _repair_inexpressible_durations(score):
                        if w not in warnings:
                            warnings.append(w)
                    # Last ditch only: blank failing measures (this is what made
                    # triplet bars look like "weird rests"). Prefer scrub first.
                    for w in list(warnings):
                        m = re.search(r"measure\s+(\S+)", w)
                        if not m:
                            continue
                        mnum = m.group(1).rstrip(":")
                        _force_snap_measure(score, mnum, "", grid=0.0625)
                        _scrub_measure_durations(score, mnum, "")
                    continue
                # Truly last: blank only the current failing measure, not every warning.
                if mnum and key not in blanked:
                    blanked.add(key)
                    if _blank_measure_as_rest(score, mnum, pname):
                        msg = (
                            f"{label}: still could not write that rhythm; "
                            "replaced that measure with a rest so the rest of the score could export"
                        )
                        if msg not in warnings:
                            warnings.append(msg)
                        continue
                raise
        else:
            raise MusicXMLExportException(
                "Could not export MusicXML after repeated duration repairs"
            )
    finally:
        defaults.musicxmlVersion = previous
    _repair_guitar_tab_export(xml_path)
    if wants_mxl:
        from music21.musicxml import archiveTools
        archiveTools.compressXML(
            xml_path,
            deleteOriginal=True,
            silent=True,
            strictMxlCheck=False,
        )
    return warnings


def _source_is_guitar_written(part) -> bool:
    """True when this staff is already written an octave above sounding pitch."""
    for inst in part.recurse().getElementsByClass(instrument.Instrument):
        trans = getattr(inst, "transposition", None)
        if trans is not None and getattr(trans, "semitones", None) == -12:
            return True
    for clef_obj in part.recurse().getElementsByClass(clef.Clef):
        if getattr(clef_obj, "octaveChange", 0) not in (0, None):
            return True
    return False


def _raise_written_octave(elem) -> None:
    """Guitar writes the note an octave higher than it sounds. No little 8 on the clef."""
    pitches = list(getattr(elem, "pitches", ()))
    for pitched in pitches:
        if pitched.midi <= 115:
            pitched.midi += 12


def merge_parts(score: stream.Score) -> stream.Score:
    """Put every staff into one unnamed guitar treble staff.

    music21 10 uses flatten(), not flat. Sibelius guitar MusicXML is read as a
    PartStaff, which is the object in "Part staff object has no attribute flat".
    The same pitches at the same moment are kept once, so a notation staff and
    its tab staff do not copy every note twice.

    Concert-pitch notes are written up an octave, and the part is marked so
    they still sound where they did. A plain treble clef is used, with no 8.

    Time / key signatures from the source are copied (notesAndRests alone used
    to drop them). Use the manual time-signature toggle if the file had none.
    """
    merged_score = stream.Score()
    merged_part = stream.Part()
    merged_part.partName = ""
    merged_part.partAbbreviation = None
    merged_part.style.printPartName = False
    merged_part.style.printPartAbbreviation = False
    guitar = instrument.Instrument()
    guitar.instrumentName = None
    guitar.instrumentAbbreviation = None
    guitar.midiProgram = None
    guitar.partName = None
    guitar.partAbbreviation = None
    guitar.transposition = interval.Interval("P-8")
    merged_part.insert(0, guitar)
    merged_part.insert(0, clef.TrebleClef())
    # Preserve meter / key (first occurrence wins) so merge does not invent 4/4 silence.
    copied_ts = False
    copied_key = False
    for part in score.parts:
        flat = part.flatten()
        if not copied_ts:
            tss = sorted(
                list(flat.getElementsByClass(meter.TimeSignature)),
                key=lambda el: float(el.offset),
            )
            if tss:
                merged_part.insert(float(tss[0].offset), deepcopy(tss[0]))
                copied_ts = True
        if not copied_key:
            keys = sorted(
                list(flat.getElementsByClass(key.KeySignature)),
                key=lambda el: float(el.offset),
            )
            if keys:
                merged_part.insert(float(keys[0].offset), deepcopy(keys[0]))
                copied_key = True
        if copied_ts and copied_key:
            break
    seen = set()
    for part in score.parts:
        shift = not _source_is_guitar_written(part)
        flat = part.flatten()
        for elem in flat.notesAndRests:
            if elem.__class__.__name__ == "ChordWithFretBoard":
                continue
            if hasattr(elem, "pitches"):
                pitches = tuple(sorted(int(round(p.midi)) for p in elem.pitches))
            else:
                pitches = ()
            note_key = (round(float(elem.offset), 5), pitches)
            if note_key in seen:
                continue
            seen.add(note_key)
            copied = deepcopy(elem)
            # Piano RH+LH both tag voices 1–2; keeping them yields 4 voices in Sibelius.
            _strip_copied_voice_tags(copied)
            if shift:
                _raise_written_octave(copied)
            merged_part.insert(float(elem.offset), copied)
    if score.metadata:
        merged_score.insert(0, score.metadata)
    merged_score.append(merged_part)
    print(
        f"[merge] {len(list(score.parts))} staff/part(s) → 1 "
        f"({len(seen)} events; voice tags cleared — enable Highest→voice1 for 2-voice layout)."
    )
    return merged_score


def parse_time_signature_string(label: str) -> Optional[Tuple[int, int]]:
    """Parse '12/8' or '4 / 4' into (numerator, denominator)."""
    s = (label or "").strip()
    m = re.fullmatch(r"(\d+)\s*/\s*(\d+)", s)
    if not m:
        return None
    num, den = int(m.group(1)), int(m.group(2))
    if num < 1 or num > 64:
        return None
    if den not in (1, 2, 4, 8, 16, 32, 64):
        return None
    return num, den


def apply_manual_time_signature(score: stream.Score, label: str) -> int:
    """Force a written time signature on every part (replaces existing ones).

    For MusicXML that never had ``<time>`` (looks like 12/8 on the page but
    exports with no meter) or after transforms that need an explicit bar length.
    """
    parsed = parse_time_signature_string(label)
    if not parsed:
        print(
            f"[meter] Invalid time signature {label!r}; use forms like 4/4 or 12/8."
        )
        return 0
    num, den = parsed
    removed = 0
    for el in list(score.recurse().getElementsByClass(meter.TimeSignature)):
        site = getattr(el, "activeSite", None)
        if site is None:
            continue
        try:
            site.remove(el)
            removed += 1
        except Exception:
            pass
    inserted = 0
    parts = list(score.parts) if list(score.parts) else [score]
    for part in parts:
        ts = meter.TimeSignature(f"{num}/{den}")
        measures = list(part.getElementsByClass(stream.Measure))
        if measures:
            measures[0].insert(0.0, ts)
        else:
            part.insert(0.0, ts)
        inserted += 1
    print(
        f"[meter] Manual time signature {num}/{den} on {inserted} part(s) "
        f"(removed {removed} previous)."
    )
    return inserted


def _pitched_notes(container):
    """Notes that have a single .pitch.

    Sibelius MusicXML often includes guitar chord diagrams. music21 turns those
    into tablature.ChordWithFretBoard, which shows up in recurse().notes but has
    no .pitch. This is not the old Sibelius ManuScript plugin; skip those objects.
    Real chords (several pitches) are skipped here too — they are not single notes.
    """
    for n in container.recurse().notes:
        if hasattr(n, "pitch"):
            yield n


def transpose_score(score: stream.Score, semitones: int) -> int:
    """Transpose the whole score by chromatic half steps (−12…+12 typical).

    Uses music21's transpose so notes, chords, and key signatures move together
    — including the key signature at the beginning of the score.
    Returns the semitone shift applied (0 if skipped).
    """
    try:
        steps = int(semitones)
    except (TypeError, ValueError):
        return 0
    if steps == 0:
        return 0

    def _key_labels(sc: stream.Score):
        labels = []
        for ks in sc.recurse().getElementsByClass((key.KeySignature, key.Key)):
            if isinstance(ks, key.Key):
                labels.append(str(ks))
            else:
                labels.append(f"{ks.sharps} sharp(s)" if ks.sharps >= 0 else f"{abs(ks.sharps)} flat(s)")
        return labels

    before = _key_labels(score)
    score.transpose(steps, inPlace=True)
    after = _key_labels(score)
    direction = "up" if steps > 0 else "down"
    print(f"[transpose] Moved score {abs(steps)} half step(s) {direction}.")
    if before or after:
        print(
            f"[transpose] Key signature(s) at start/elsewhere: "
            f"{', '.join(before) or '(none)'} → {', '.join(after) or '(none)'}"
        )
    else:
        print("[transpose] No key signature found in the MusicXML (notes still moved).")
    return steps


def lift_notes_below_pitch(score: stream.Score, min_pitch: int) -> None:
    """Raise sounding pitches below min_pitch by octaves until they fit.

    Guitar writes an octave above the sound. The check uses the sounding
    pitch, so a merged staff still lifts a note that is drawn as E2 but
    sounds as E1.
    """
    def shift_for(event) -> int:
        inst = event.getContextByClass(instrument.Instrument)
        if inst is not None and inst.transposition is not None:
            semitones = getattr(inst.transposition, "semitones", None)
            if semitones:
                return int(semitones)
        return 0

    def raise_into_range(pitched, sounding_offset: int) -> None:
        while pitched.midi + sounding_offset < min_pitch and pitched.midi <= 115:
            pitched.midi += 12

    for n in _pitched_notes(score):
        raise_into_range(n.pitch, shift_for(n))
    for part in score.parts:
        for chord_obj in list(part.recurse().getElementsByClass("Chord")):
            if chord_obj.__class__.__name__ == "ChordWithFretBoard":
                continue
            if type(chord_obj).__module__.startswith("music21.harmony"):
                continue
            sounding_offset = shift_for(chord_obj)
            for pitched in chord_obj.pitches:
                raise_into_range(pitched, sounding_offset)


# G5 = MIDI 79. Written notes above this sit past ~fret 15 on high E (acoustic).
G5_MIDI = 79


def drop_notes_above_pitch(score: stream.Score, max_pitch: int = G5_MIDI) -> int:
    """Lower written pitches above max_pitch by octaves until they fit.

    Default max_pitch is G5 (79): anything higher drops by octave(s). Kept as
    a separate toggle from Force into Guitar Range so you can leave stratospheric
    piano toppers alone when you want them.
    """
    changed = 0

    def lower_into_range(pitched) -> bool:
        nonlocal changed
        moved = False
        while pitched.midi > max_pitch and pitched.midi >= 12:
            pitched.midi -= 12
            moved = True
        if moved:
            changed += 1
        return moved

    for n in _pitched_notes(score):
        lower_into_range(n.pitch)
    for part in score.parts:
        for chord_obj in list(part.recurse().getElementsByClass("Chord")):
            if chord_obj.__class__.__name__ == "ChordWithFretBoard":
                continue
            if type(chord_obj).__module__.startswith("music21.harmony"):
                continue
            for pitched in chord_obj.pitches:
                lower_into_range(pitched)
    print(
        f"[range] Dropped {changed} pitch(es) above MIDI {max_pitch} "
        f"(G5={G5_MIDI}) by octave(s)."
    )
    return changed


def _group_notes_by_time(part: stream.Part, time_window: float) -> Dict[int, List[note.Note]]:
    buckets: Dict[int, List[note.Note]] = {}
    for n in _pitched_notes(part):
        key = round(n.offset / time_window)
        buckets.setdefault(key, []).append(n)
    return buckets


def _remove_element(elem) -> None:
    parent = elem.activeSite
    if parent is not None:
        parent.remove(elem)


def remove_unison_notes(score: stream.Score, time_window: float = DEFAULT_TIME_WINDOW) -> None:
    for part in score.parts:
        buckets = _group_notes_by_time(part, time_window)
        for notes_at_time in buckets.values():
            seen: Set[int] = set()
            for n in sorted(notes_at_time, key=lambda x: (x.offset, x.pitch.midi)):
                midi_pitch = int(round(n.pitch.midi))
                if midi_pitch in seen:
                    _remove_element(n)
                else:
                    seen.add(midi_pitch)


def remove_redundant_pitch_classes(
    score: stream.Score, time_window: float = DEFAULT_TIME_WINDOW
) -> None:
    """Drop a lower octave when the same note name sounds together.

    A5 is kept and A4 is removed. The same rule applies inside a chord.
    Chord names are left alone.
    """
    for part in score.parts:
        buckets = _group_notes_by_time(part, time_window)
        for notes_at_time in buckets.values():
            seen_classes: Set[int] = set()
            for n in sorted(notes_at_time, key=lambda x: (x.offset, -x.pitch.midi)):
                pitch_class = n.pitch.pitchClass
                if pitch_class in seen_classes:
                    _remove_element(n)
                else:
                    seen_classes.add(pitch_class)
        for chord_obj in list(part.recurse().getElementsByClass("Chord")):
            if chord_obj.__class__.__name__ == "ChordWithFretBoard":
                continue
            if type(chord_obj).__module__.startswith("music21.harmony"):
                continue
            pitches = list(chord_obj.pitches)
            kept = []
            for pitched in pitches:
                lower_than_another = any(
                    other.pitchClass == pitched.pitchClass and other.midi > pitched.midi
                    for other in pitches
                )
                if not lower_than_another:
                    kept.append(pitched)
            if len(kept) != len(pitches) and kept:
                chord_obj.pitches = tuple(kept)


def quantize_score(score: stream.Score, grid_label: str) -> None:
    grid = GRID_MAP[grid_label]
    eps = 1e-6
    for part in score.parts:
        for n in list(part.recurse().notesAndRests):
            if n.__class__.__name__ == "ChordWithFretBoard":
                continue
            if n.duration.isGrace:
                continue
            parent = n.activeSite
            if parent is None:
                continue
            old_offset = n.offset
            new_offset = round(old_offset / grid) * grid
            if abs(new_offset - old_offset) > eps:
                parent.remove(n)
                parent.insert(new_offset, n)
            new_duration = max(grid, round(n.quarterLength / grid) * grid)
            n.quarterLength = new_duration


def humanize_timing_score(
    score: stream.Score,
    amount: str = "tighter",
    chaos: float = 0.4,
    seed: int = 1,
) -> None:
    """Opposite of quantize: slip note attacks early/late; lengths stay the same."""
    key = (amount or "tighter").strip().lower()
    if key not in HUMANIZE_TIMING_QL:
        raise ValueError(f"Invalid humanize timing amount: {amount}. Use: {list(HUMANIZE_TIMING_QL)}")
    strength = max(0.0, float(chaos))
    if strength <= 0:
        return
    max_off = float(HUMANIZE_TIMING_QL[key]) * strength
    if max_off <= 0:
        return
    rng = random.Random(seed)
    eps = 1e-9
    for part in score.parts:
        notes = []
        for n in list(part.recurse().notes):
            if n.__class__.__name__ == "ChordWithFretBoard":
                continue
            if getattr(n.duration, "isGrace", False):
                continue
            if n.activeSite is None:
                continue
            notes.append(n)
        if not notes:
            continue
        onset_shift = {}
        moves = []
        for n in notes:
            abs_off = float(n.getOffsetInHierarchy(part))
            bucket = round(abs_off, 6)
            if bucket not in onset_shift:
                onset_shift[bucket] = rng.triangular(-max_off, max_off, 0.0)
            slip = onset_shift[bucket]
            parent = n.activeSite
            local = float(n.offset)
            new_local = max(0.0, local + slip)
            if abs(new_local - local) > eps:
                moves.append((n, parent, new_local))
        for n, parent, new_local in moves:
            try:
                parent.remove(n)
            except Exception:
                continue
            parent.insert(new_local, n)


def add_text_to_notes(
    score: stream.Score,
    text_type: str = "expression",
    text: Optional[str] = None,
    filter_func: Optional[Callable] = None,
) -> None:
    if text_type == "lyric":
        default_text = text or "la"
        for n in _pitched_notes(score):
            if filter_func is None or filter_func(n):
                n.addLyric(default_text)
    elif text_type == "expression":
        default_text = text or "con fuoco"
        for part in score.parts:
            for n in _pitched_notes(part):
                if filter_func is None or filter_func(n):
                    measure = n.getContextByClass('Measure')
                    if measure is not None:
                        expr = expressions.TextExpression(default_text)
                        expr.placement = 'above'
                        measure.insert(n.offset, expr)
    elif text_type == "fingering":
        default_text = text or "1"
        for n in _pitched_notes(score):
            if filter_func is not None and not filter_func(n):
                continue
            fingering = articulations.Fingering(default_text)
            n.articulations.append(fingering)
    elif text_type == "articulation":
        articulation_type = text or "staccato"
        for n in _pitched_notes(score):
            if filter_func is None or filter_func(n):
                if articulation_type.lower() == "staccato":
                    n.articulations.append(articulations.Staccato())
                elif articulation_type.lower() == "accent":
                    n.articulations.append(articulations.Accent())
                elif articulation_type.lower() == "tenuto":
                    n.articulations.append(articulations.Tenuto())
                elif articulation_type.lower() == "fermata":
                    n.articulations.append(articulations.Fermata())


def add_text_by_pitch(
    score: stream.Score,
    pitch_midi: int,
    text: str,
    text_type: str = "expression",
) -> None:
    def pitch_filter(n):
        return hasattr(n, 'pitch') and int(round(n.pitch.midi)) == pitch_midi
    add_text_to_notes(score, text_type=text_type, text=text, filter_func=pitch_filter)


def add_text_by_rhythm(
    score: stream.Score,
    offset: float,
    text: str,
    text_type: str = "expression",
) -> None:
    def rhythm_filter(n):
        return abs(n.offset - offset) < 0.01
    add_text_to_notes(score, text_type=text_type, text=text, filter_func=rhythm_filter)


def compute_basic_guitar_string(midi_pitch: int) -> int:
    for string_num, open_pitch in sorted(GUITAR_STRINGS, key=lambda x: x[1], reverse=True):
        if midi_pitch >= open_pitch:
            return string_num
    return GUITAR_STRINGS[-1][0]


def compute_guitar_string_and_finger(midi_pitch: int) -> Optional[Tuple[int, int]]:
    """First-position string and finger (0=open). Prefer the lowest fret (open first).

    B3 (59) must be open B string (2, 0), not 4th fret on the G string (3, 4).
    """
    best: Optional[Tuple[int, int]] = None
    for string_num, open_pitch in GUITAR_STRINGS:
        delta = midi_pitch - open_pitch
        if 0 <= delta <= 4:
            if best is None or delta < best[1] or (delta == best[1] and string_num < best[0]):
                best = (string_num, delta)
    return best


def _auto_number_digit(midi_pitch: int, mode: str) -> str:
    """One visible digit for a pitch.

    string: guitar string 6 (low E) through 1 (high E).
    finger: 0 open through 4 pinky, when the note is within four frets of an
    open string. Farther up the neck there is no first-position finger, so the
    string number is used and the pitch still gets a digit.
    """
    if mode == "string":
        return str(compute_basic_guitar_string(midi_pitch))
    result = compute_guitar_string_and_finger(midi_pitch)
    if result is None:
        return str(compute_basic_guitar_string(midi_pitch))
    _, finger = result
    return str(finger)


def _sounding_from_written(event, written: int) -> int:
    """Sounding pitch for a written MIDI number on this note's staff."""
    inst = event.getContextByClass(instrument.Instrument)
    if inst is not None and inst.transposition is not None:
        semitones = getattr(inst.transposition, "semitones", None)
        if semitones:
            return written + int(semitones)
    return written


def _sounding_midi(event) -> int:
    """Pitch the note actually sounds, not the octave guitar writes it in.

    A merged guitar staff draws E3 as E4 and marks the part an octave lower.
    Fingering has to use E3, or the open high E (0) is applied to the wrong note.
    """
    return _sounding_from_written(event, int(round(event.pitch.midi)))


def _midi_for_auto_number(event, written_midi: int, fingering_octave_lower: bool) -> int:
    """MIDI pitch used for string/finger digits (after transposition, optional −12)."""
    sounding = _sounding_from_written(event, written_midi)
    if fingering_octave_lower:
        sounding -= 12
    return sounding


def _is_chord_name(event) -> bool:
    """A written chord symbol such as C or Am, not notes that sound."""
    return type(event).__module__.startswith("music21.harmony")


def _offset_in_part(event, part) -> float:
    try:
        return round(float(event.getOffsetInHierarchy(part)), 5)
    except Exception:
        return round(float(event.offset), 5)


def _close_to_note_y(event, pitched=None) -> float:
    """Tenths above the page origin of the top staff line, just over this note.

    MusicXML default-y is measured from the top line. Expression text with no
    position sits well above the staff. A small offset from the notehead is
    about where Sibelius draws fingering.
    """
    pitched = event.pitch if pitched is None else pitched
    clef_obj = event.getContextByClass(clef.Clef)
    lowest = getattr(clef_obj, "lowestLine", None) if clef_obj is not None else None
    if not lowest:
        lowest = 31  # treble, E4
    top_line = lowest + 8
    note_center = (pitched.diatonicNoteNum - top_line) * 5
    return note_center + 15


def _place_expression_text(event, text: str, placed: Set[Tuple[int, float, str]], pitched=None) -> None:
    """One plain digit just above the notehead.

    After a merge the notes sit in a bare part with no measures yet, so the
    words go on that part and music21 builds the measures around them.
    """
    measure = event.getContextByClass(stream.Measure)
    site = measure if measure is not None else event.activeSite
    if site is None:
        return
    if measure is not None:
        try:
            offset = float(event.getOffsetInHierarchy(measure))
        except Exception:
            offset = float(event.offset)
    else:
        offset = float(event.offset)
    key = (id(site), round(offset, 5), text)
    if key in placed:
        return
    placed.add(key)
    expr = expressions.TextExpression(text)
    expr.style.fontSize = 10
    expr.style.fontStyle = "normal"
    target = pitched if pitched is not None else (event.pitch if hasattr(event, "pitch") else None)
    if target is not None:
        expr.style.absoluteY = _close_to_note_y(event, target)
    site.insert(offset, expr)


def _above_a5_for_fingering(event, pitched, fingering_octave_lower: bool) -> bool:
    return _midi_for_auto_number(event, int(round(pitched.midi)), fingering_octave_lower) > 81


def _write_number(event, label: str, placed: Set[Tuple[int, float, str]], sibelius_fingering: bool, pitched=None) -> None:
    if sibelius_fingering and hasattr(event, "pitch"):
        if hasattr(event, "articulations"):
            event.articulations = [
                mark for mark in event.articulations
                if not isinstance(mark, articulations.Fingering)
            ]
        marking = articulations.Fingering(label)
        marking.placement = "above"
        event.articulations.append(marking)
        return
    _place_expression_text(event, label, placed, pitched=pitched)


def _moment_key(part: stream.Part, event) -> Tuple[int, int, float]:
    measure = event.getContextByClass(stream.Measure)
    number = int(getattr(measure, "number", 0) or 0)
    if measure is not None:
        try:
            beat = round(float(event.getOffsetInHierarchy(measure)), 4)
        except Exception:
            beat = round(float(event.offset), 4)
    else:
        beat = round(float(event.offset), 4)
    return (id(part), number, beat)


def _parts_for_auto_number(score: stream.Score) -> List[stream.Part]:
    """Non-tab parts only; in a bracketed group, number just the first notation staff."""
    skip_ids: Set[int] = set()
    for el in score:
        if not isinstance(el, layout.StaffGroup):
            continue
        members = [m for m in el if isinstance(m, stream.Part)]
        non_tab = [m for m in members if not _part_is_tab(m)]
        for extra in non_tab[1:]:
            skip_ids.add(id(extra))
        for tab_part in members:
            if _part_is_tab(tab_part):
                skip_ids.add(id(tab_part))
    parts: List[stream.Part] = []
    seen: Set[int] = set()
    for part in score.parts:
        pid = id(part)
        if pid in skip_ids or pid in seen or _part_is_tab(part):
            continue
        parts.append(part)
        seen.add(pid)
    return parts


def _strip_auto_number_from_part(part: stream.Part) -> None:
    digit_expr = re.compile(r"^[0-6]$")
    for measure in part.getElementsByClass(stream.Measure):
        for expr in list(measure.getElementsByClass(expressions.TextExpression)):
            if digit_expr.match(str(getattr(expr, "content", "") or "").strip()):
                measure.remove(expr)
    for event in part.recurse().notes:
        if hasattr(event, "articulations"):
            event.articulations = [
                mark for mark in event.articulations
                if not isinstance(mark, articulations.Fingering)
            ]


def _append_sibelius_fingering(event, digit: str) -> None:
    if hasattr(event, "articulations"):
        event.articulations = [
            mark for mark in event.articulations
            if not isinstance(mark, articulations.Fingering)
        ]
    marking = articulations.Fingering(digit)
    marking.placement = "above"
    event.articulations.append(marking)


def add_auto_number_annotations(
    score: stream.Score,
    mode: str = "string",
    sibelius_fingering: bool = False,
    fingering_octave_lower: bool = False,
) -> None:
    """Put one digit on each notation note. Tab staves are skipped entirely.

    Chord names (C, Am, G7) are not numbered. A written pitch above A5 is
    skipped. At one moment on a staff, only the lowest note is labeled when
    several note objects share that offset. Sibelius fingering gets a single
    digit per note (not several fingerings on one chord).
    """
    if mode not in ("string", "finger"):
        raise ValueError(f"Unsupported auto number mode '{mode}'.")
    labeled_moments: Set[Tuple[int, int, float]] = set()
    placed: Set[Tuple[int, float, str]] = set()
    for part in _parts_for_auto_number(score):
        _strip_auto_number_from_part(part)
        pitched_at: Dict[Tuple[int, int, float], list] = {}
        for event in part.recurse().notes:
            if event.__class__.__name__ == "ChordWithFretBoard" or _is_chord_name(event):
                continue
            if isinstance(event, note.Note):
                if event.duration.isGrace:
                    continue
                if not hasattr(event, "pitch"):
                    continue
                pitched_at.setdefault(_moment_key(part, event), []).append(event)
            elif isinstance(event, chord.Chord) and event.pitches:
                pitched_at.setdefault(_moment_key(part, event), []).append(event)
        for moment, events in pitched_at.items():
            if moment in labeled_moments:
                continue
            notes = [e for e in events if isinstance(e, note.Note)]
            chords = [e for e in events if isinstance(e, chord.Chord)]
            if notes:
                event = sorted(notes, key=lambda e: e.pitch.midi)[0]
                pitch = event.pitch
            elif chords:
                event = chords[0]
                usable = sorted(
                    [p for p in event.pitches if not _above_a5_for_fingering(event, p, fingering_octave_lower)],
                    key=lambda p: p.midi,
                )
                if not usable:
                    continue
                pitch = usable[0]
            else:
                continue
            if isinstance(event, note.Note) and _above_a5_for_fingering(event, event.pitch, fingering_octave_lower):
                continue
            midi = _midi_for_auto_number(event, int(round(pitch.midi)), fingering_octave_lower)
            label = _auto_number_digit(midi, mode)
            labeled_moments.add(moment)
            if sibelius_fingering:
                _append_sibelius_fingering(event, label)
            else:
                _write_number(event, label, placed, False, pitched=pitch)


# Lengths written with at most one tie and at most one dot.
# Shortest is a 16th. Longest is 4 beats.
RHYTHM_LENGTHS = [
    0.25, 0.375, 0.5, 0.75,
    1.0, 1.25, 1.5,
    2.0, 2.25, 2.5, 2.75,
    3.0, 4.0,
]
# One notehead, and how many dots it uses. Two of these tied would be a second tie.
_ONE_NOTE_DOTS = {
    0.25: 0, 0.375: 1, 0.5: 0, 0.75: 1,
    1.0: 0, 1.5: 1, 2.0: 0, 3.0: 1, 4.0: 0,
}


def _bar_quarter_length(part) -> float:
    for el in part.recurse():
        if isinstance(el, meter.TimeSignature):
            return float(el.barDuration.quarterLength)
    return 4.0


def _duration_obeys_tie_and_dot(ql: float, offset: float, bar: float) -> bool:
    """True when this length, starting here, needs at most one tie and one dot.

    A value that stays inside the bar is taken from RHYTHM_LENGTHS, whose
    spellings already obey that. A value that crosses a barline spends its
    one tie on that barline, so each side must be a single notehead and the
    two sides together can have only one dot. The note also has to finish on
    the barline or leave at least a 16th, so the next note is not forced
    into a 32nd.
    """
    ql = round(float(ql), 5)
    if ql not in RHYTHM_LENGTHS:
        return False
    pos = round(offset % bar, 5)
    if pos < 1e-6 or abs(pos - bar) < 1e-6:
        pos = 0.0
    room = round(bar - pos, 5)
    if ql <= room + 1e-6:
        fits = True
    elif ql > room + bar + 1e-6:
        return False
    else:
        left = round(room, 5)
        right = round(ql - room, 5)
        if left not in _ONE_NOTE_DOTS or right not in _ONE_NOTE_DOTS:
            return False
        if _ONE_NOTE_DOTS[left] + _ONE_NOTE_DOTS[right] > 1:
            return False
        fits = True
    if not fits:
        return False
    end_pos = round((pos + ql) % bar, 5)
    if end_pos < 1e-6 or abs(end_pos - bar) < 1e-6:
        return True
    return round(bar - end_pos, 5) + 1e-6 >= 0.25


def _random_rhythm_length(offset: float, bar: float) -> float:
    choices = [ql for ql in RHYTHM_LENGTHS if _duration_obeys_tie_and_dot(ql, offset, bar)]
    if choices:
        return random.choice(choices)
    # Land on the barline with one undotted note when the grid has a gap.
    pos = round(offset % bar, 5)
    if pos < 1e-6:
        pos = 0.0
    room = round(bar - pos, 5)
    if room in _ONE_NOTE_DOTS and _ONE_NOTE_DOTS[room] == 0:
        return room
    return 0.25


def _part_timeline(part):
    """Notes, chords, and rests in the order they are heard. Skip chord names."""
    events = []
    for el in part.recurse().notesAndRests:
        if el.__class__.__name__ == "ChordWithFretBoard":
            continue
        if type(el).__module__.startswith("music21.harmony"):
            continue
        if getattr(getattr(el, "duration", None), "isGrace", False):
            continue
        events.append(el)

    def at(el) -> float:
        try:
            return float(el.getOffsetInHierarchy(part))
        except Exception:
            return float(el.offset)

    events.sort(key=at)
    return events


def _pitch_payload(el):
    if isinstance(el, note.Rest):
        return None
    if hasattr(el, "pitch"):
        return [deepcopy(el.pitch)]
    if hasattr(el, "pitches") and len(el.pitches) > 0:
        return [deepcopy(p) for p in el.pitches]
    return None


def _install_pitches(el, pitches):
    site = el.activeSite
    offset = float(el.offset)
    dur = el.quarterLength
    if len(pitches) == 1 and hasattr(el, "pitch"):
        el.pitch = pitches[0]
        return el
    if len(pitches) > 1 and hasattr(el, "pitches") and not hasattr(el, "pitch"):
        el.pitches = pitches
        return el
    if len(pitches) == 1:
        new = note.Note()
        new.pitch = pitches[0]
    else:
        new = chord.Chord(pitches)
    new.quarterLength = dur
    if site is not None:
        site.remove(el)
        site.insert(offset, new)
    return new


def _retrograde_pitch_list(events):
    indexes = [i for i, el in enumerate(events) if _pitch_payload(el) is not None]
    payloads = [_pitch_payload(events[i]) for i in indexes]
    for index, payload in zip(indexes, reversed(payloads)):
        events[index] = _install_pitches(events[index], payload)


def _reflow(part, events) -> None:
    """Lay events in from the start and drop the old measures.

    Leaving the notes inside the old measures made the file export empty
    once their durations no longer matched the bar.
    """
    keep = []
    seen = set()
    for el in part.recurse():
        if isinstance(el, (instrument.Instrument, clef.Clef, key.KeySignature, meter.TimeSignature)):
            kind = el.__class__.__name__
            if kind in seen:
                continue
            seen.add(kind)
            keep.append(deepcopy(el))
    for el in list(events):
        site = el.activeSite
        if site is not None:
            site.remove(el)
    for el in list(part):
        part.remove(el)
    for el in keep:
        part.insert(0, el)
    when = 0.0
    for el in events:
        part.insert(when, el)
        when += float(el.quarterLength)


def apply_retrograde_and_rhythm(
    score: stream.Score,
    retrograde_pitches: bool = False,
    retrograde_rhythms: bool = False,
    retrograde_both: bool = False,
    randomize_rhythms: bool = False,
) -> None:
    """Reverse pitches, rhythms, or both, then optionally pick new durations.

    Retrograde both is the line played backwards. Random lengths run from a
    sixteenth note through 4 beats. Each one is written with at most one tie
    and a single dot.
    """
    do_pitches = retrograde_pitches or retrograde_both
    do_rhythms = retrograde_rhythms or retrograde_both
    if not (do_pitches or do_rhythms or randomize_rhythms):
        return
    for part in list(score.parts):
        events = _part_timeline(part)
        if not events:
            continue
        if do_pitches and do_rhythms:
            events = list(reversed(events))
        elif do_pitches:
            _retrograde_pitch_list(events)
        if do_rhythms or randomize_rhythms:
            if randomize_rhythms:
                bar = _bar_quarter_length(part)
                when = 0.0
                for el in events:
                    el.quarterLength = _random_rhythm_length(when, bar)
                    when += float(el.quarterLength)
            elif do_rhythms and not do_pitches:
                durations = [float(el.quarterLength) for el in events]
                for el, dur in zip(events, reversed(durations)):
                    el.quarterLength = dur
            _reflow(part, events)


MAX_TAB_FRET = 22

# MusicXML numbers tab lines from the bottom. Line 1 is the low E string.
_TAB_TUNING = (
    (1, "E", "2"),
    (2, "A", "2"),
    (3, "D", "3"),
    (4, "G", "3"),
    (5, "B", "3"),
    (6, "E", "4"),
)


def _best_open_string(midi_pitch: int, used: Set[int]) -> Optional[Tuple[int, int]]:
    """Lowest fret on a free string, within a normal guitar neck."""
    choices = []
    for string_num, open_pitch in GUITAR_STRINGS:
        if string_num in used:
            continue
        fret = midi_pitch - open_pitch
        if 0 <= fret <= MAX_TAB_FRET:
            choices.append((fret, string_num))
    if not choices:
        return None
    return min(choices)


def _marks_at_one_moment(events, tab_octave_lower: bool = False) -> Dict[int, List[Tuple[int, int]]]:
    """String and fret for every pitch sounding at one moment.

    The highest pitch takes a string first. Marks for each event come back
    lowest pitch first, which is the order music21 writes a chord.
    """
    items = []
    for el in events:
        for index, pitched in enumerate(el.pitches):
            items.append((
                el,
                index,
                _midi_for_auto_number(el, int(round(pitched.midi)), tab_octave_lower),
            ))
    chosen: Dict[Tuple[int, int], Tuple[int, int]] = {}
    used: Set[int] = set()
    for el, index, midi_pitch in sorted(items, key=lambda row: -row[2]):
        choice = _best_open_string(midi_pitch, used)
        if choice is None:
            continue
        fret, string_num = choice
        used.add(string_num)
        chosen[(id(el), index)] = (string_num, fret)
    by_event: Dict[int, List[Tuple[int, int]]] = {}
    for el in events:
        order = sorted(
            range(len(el.pitches)),
            key=lambda index: _midi_for_auto_number(
                el, int(round(el.pitches[index].midi)), tab_octave_lower
            ),
        )
        by_event[id(el)] = [
            chosen[(id(el), index)]
            for index in order
            if (id(el), index) in chosen
        ]
    return by_event


def _prepare_tab_event(copied, marks: List[Tuple[int, int]]) -> None:
    """Drop notation fingerings from the tab copy and write string and fret."""
    if hasattr(copied, "articulations"):
        copied.articulations = [
            mark for mark in copied.articulations
            if not isinstance(
                mark,
                (articulations.Fingering, articulations.StringIndication, articulations.FretIndication),
            )
        ]
    if getattr(copied, "lyrics", None):
        copied.lyrics = []
    if getattr(copied, "expressions", None):
        copied.expressions = [
            expr for expr in copied.expressions
            if not isinstance(expr, expressions.TextExpression)
        ]
    for string_num, fret in marks:
        copied.articulations.append(articulations.FretIndication(fret))
        copied.articulations.append(articulations.StringIndication(string_num))


def _sounding_pitch(clone, original, tab_octave_lower: bool = False) -> None:
    """Tab is written where the note sounds. Guitar notation is an octave higher."""
    if not getattr(clone, "pitches", None):
        return
    for pitched in clone.pitches:
        pitched.midi = _midi_for_auto_number(
            original, int(round(pitched.midi)), tab_octave_lower
        )


def _part_is_tab(part: stream.Part) -> bool:
    for clef_obj in part.getElementsByClass(clef.Clef):
        if isinstance(clef_obj, clef.TabClef) or getattr(clef_obj, "sign", None) == "TAB":
            return True
    for clef_obj in part.recurse().getElementsByClass(clef.Clef):
        if isinstance(clef_obj, clef.TabClef) or getattr(clef_obj, "sign", None) == "TAB":
            return True
    name = (getattr(part, "partName", None) or "").lower()
    if "tab" in name:
        return True
    return False


def _score_has_tab(score: stream.Score) -> bool:
    return any(_part_is_tab(part) for part in score.parts)


def _strip_fingering_from_tab_parts(score: stream.Score) -> None:
    """Tab staves should show frets/strings only, never guitar finger or string labels."""
    digit_expr = re.compile(r"^[0-6]$")
    for part in score.parts:
        if not _part_is_tab(part):
            continue
        for event in part.recurse().notes:
            if hasattr(event, "articulations"):
                event.articulations = [
                    mark for mark in event.articulations
                    if not isinstance(mark, articulations.Fingering)
                ]
            if getattr(event, "expressions", None):
                event.expressions = [
                    expr for expr in event.expressions
                    if not (
                        isinstance(expr, expressions.TextExpression)
                        and digit_expr.match(str(getattr(expr, "content", "") or "").strip())
                    )
                ]


def add_guitar_tab(score: stream.Score, tab_octave_lower: bool = False) -> None:
    """Add a separate 6-line tab part under each treble part.

    Sibelius stores the tab as its own part, bracketed under the notation.
    Putting the tab notes in the same part prints them again on the treble
    staff, in unison. The tab part uses the sounding pitch, so a written F4
    on the guitar staff becomes F3, fret 3, on the D string. A file that
    already has a tab part is left alone.
    """
    if _score_has_tab(score):
        return
    for part in list(score.parts):
        tab = stream.Part()
        tab.partName = ""
        tab.partAbbreviation = None
        tab.style.printPartName = False
        tab.style.printPartAbbreviation = False
        tab_clef = clef.TabClef()
        tab_clef.line = 2
        tab.insert(0, tab_clef)
        tab.insert(0, layout.StaffLayout(distance=42, staffNumber=1, staffLines=6))
        events = []
        for el in list(part.recurse()):
            if isinstance(el, (key.KeySignature, meter.TimeSignature)):
                tab.insert(_offset_in_part(el, part), deepcopy(el))
                continue
            if el.__class__.__name__ == "ChordWithFretBoard" or _is_chord_name(el):
                continue
            site = getattr(el, "activeSite", None)
            if isinstance(site, chord.Chord) and site is not el:
                continue
            if not isinstance(el, (note.Note, note.Rest, chord.Chord)):
                continue
            events.append(el)
        pitched_at: Dict[float, list] = {}
        for el in events:
            if isinstance(el, note.Rest) or not getattr(el, "pitches", None):
                continue
            pitched_at.setdefault(_offset_in_part(el, part), []).append(el)
        marks_at = {
            offset: _marks_at_one_moment(group, tab_octave_lower)
            for offset, group in pitched_at.items()
        }
        for el in events:
            clone = deepcopy(el)
            offset = _offset_in_part(el, part)
            marks = marks_at.get(offset, {}).get(id(el), [])
            _prepare_tab_event(clone, marks)
            _sounding_pitch(clone, el, tab_octave_lower)
            tab.insert(offset, clone)
        score.insert(part.offset, tab)
        score.insert(0, layout.StaffGroup([part, tab], symbol="bracket", barTogether=False))


def _xml_name(element) -> str:
    return element.tag.rsplit("}", 1)[-1]


def _xml_children(element, name: str):
    return [child for child in list(element) if _xml_name(child) == name]


def _repair_guitar_tab_export(path: str) -> None:
    """Put one fret on each tab chord note, and declare standard guitar tuning.

    music21 writes every string and fret of a chord onto the first note, and
    it does not write the six-line staff tuning Sibelius needs for a tab staff.
    """
    try:
        text = open(path, encoding="utf-8").read()
    except (OSError, UnicodeDecodeError):
        return
    if "<sign>TAB</sign>" not in text:
        return
    try:
        root = ET.fromstring(text)
    except ET.ParseError:
        return
    changed = False
    for part in list(root):
        if _xml_name(part) != "part":
            continue
        for measure in list(part):
            if _xml_name(measure) != "measure":
                continue
            if _spread_tab_chord_frets(measure):
                changed = True
            if _ensure_tab_staff_details(measure):
                changed = True
    if not changed:
        return
    header, marker, _rest = text.partition("<score-partwise")
    body = ET.tostring(root, encoding="unicode")
    with open(path, "w", encoding="utf-8") as handle:
        if marker and header.strip():
            handle.write(header)
        handle.write(body)


def _note_staff(note_el) -> str:
    for child in _xml_children(note_el, "staff"):
        return (child.text or "").strip()
    return ""


def _technical(note_el):
    for notations in _xml_children(note_el, "notations"):
        found = _xml_children(notations, "technical")
        if found:
            return found[0]
    return None


def _string_fret_pairs(note_el):
    technical = _technical(note_el)
    if technical is None:
        return []
    strings = [child for child in list(technical) if _xml_name(child) == "string"]
    frets = [child for child in list(technical) if _xml_name(child) == "fret"]
    return list(zip(strings, frets))


def _spread_tab_chord_frets(measure) -> bool:
    notes = [el for el in list(measure) if _xml_name(el) == "note"]
    index = 0
    changed = False
    while index < len(notes):
        if _xml_children(notes[index], "chord"):
            index += 1
            continue
        group = [notes[index]]
        cursor = index + 1
        while cursor < len(notes) and _xml_children(notes[cursor], "chord"):
            group.append(notes[cursor])
            cursor += 1
        if len(group) > 1 and _string_count(group[0]) > 1 and all(_string_count(n) == 0 for n in group[1:]):
            pairs = []
            for note_el in group:
                pairs.extend(_string_fret_pairs(note_el))
            if len(pairs) == len(group):
                for note_el in group:
                    technical = _technical(note_el)
                    if technical is None:
                        continue
                    for child in list(technical):
                        if _xml_name(child) in ("string", "fret"):
                            technical.remove(child)
                for note_el, (string_el, fret_el) in zip(group, pairs):
                    technical = _ensure_technical(note_el)
                    technical.append(fret_el)
                    technical.append(string_el)
                changed = True
        index = cursor
    return changed


def _string_count(note_el) -> int:
    technical = _technical(note_el)
    if technical is None:
        return 0
    return sum(1 for child in list(technical) if _xml_name(child) == "string")


def _ensure_technical(note_el):
    notations = _xml_children(note_el, "notations")
    if notations:
        box = notations[0]
    else:
        box = ET.SubElement(note_el, "notations")
    technical = _xml_children(box, "technical")
    if technical:
        return technical[0]
    return ET.SubElement(box, "technical")


def _ensure_tab_staff_details(measure) -> bool:
    attributes = next((el for el in list(measure) if _xml_name(el) == "attributes"), None)
    if attributes is None:
        return False
    tab_clef = None
    for clef_el in _xml_children(attributes, "clef"):
        signs = _xml_children(clef_el, "sign")
        if signs and (signs[0].text or "").strip() == "TAB":
            tab_clef = clef_el
    if tab_clef is None:
        return False
    changed = False
    for line_el in _xml_children(tab_clef, "line"):
        if (line_el.text or "").strip() != "2":
            line_el.text = "2"
            changed = True
    if any(_xml_name(el) == "staff-lines" for el in attributes.iter()):
        details = next(iter(_xml_children(attributes, "staff-details")), None)
        if details is None:
            return changed
        if not details.get("number"):
            details.set("number", "1")
            changed = True
        if not any(_xml_name(el) == "staff-tuning" for el in list(details)):
            for line, step, octave in _TAB_TUNING:
                tuning = ET.SubElement(details, "staff-tuning", {"line": str(line)})
                ET.SubElement(tuning, "tuning-step").text = step
                ET.SubElement(tuning, "tuning-octave").text = octave
            changed = True
        return changed
    details = ET.Element("staff-details")
    details.set("number", tab_clef.get("number") or "1")
    lines = ET.SubElement(details, "staff-lines")
    lines.text = "6"
    for line, step, octave in _TAB_TUNING:
        tuning = ET.SubElement(details, "staff-tuning", {"line": str(line)})
        ET.SubElement(tuning, "tuning-step").text = step
        ET.SubElement(tuning, "tuning-octave").text = octave
    insert_at = list(attributes).index(tab_clef) + 1
    attributes.insert(insert_at, details)
    return True


def _hand_for_event(el) -> str:
    """Treble-clef notes go to the violins. Bass-clef notes go to viola and cello."""
    clef_obj = el.getContextByClass(clef.Clef)
    sign = getattr(clef_obj, "sign", None) if clef_obj is not None else None
    if sign == "F":
        return "bass"
    if sign == "G":
        return "treble"
    staff_number = getattr(el, "staffNumber", None)
    if staff_number == 2:
        return "bass"
    if staff_number == 1:
        return "treble"
    pitches = getattr(el, "pitches", None)
    if pitches:
        return "bass" if int(round(pitches[0].midi)) < 60 else "treble"
    return "treble"


def _quartet_part(name: str, clef_obj, events, meter_key, raise_octave: bool) -> stream.Part:
    part = stream.Part()
    part.partName = name
    part.partAbbreviation = None
    part.style.printPartName = True
    voice = instrument.Instrument()
    voice.instrumentName = name
    voice.partName = name
    voice.instrumentAbbreviation = None
    part.insert(0, voice)
    part.insert(0, clef_obj)
    for offset, el in meter_key:
        part.insert(offset, deepcopy(el))
    for offset, el in events:
        clone = deepcopy(el)
        if raise_octave and getattr(clone, "pitches", None):
            for pitched in clone.pitches:
                if pitched.midi <= 115:
                    pitched.midi += 12
        part.insert(offset, clone)
    return part


def _is_chord_symbol(el) -> bool:
    """A MusicXML chord name, including one that also carries a fretboard frame."""
    return el.__class__.__name__ in ("ChordSymbol", "ChordWithFretBoard") or _is_chord_name(el)


def _remember_chord_symbol(found: List[Tuple[float, list]], seen: set, el, offset: float) -> None:
    pitches = list(getattr(el, "pitches", []) or [])
    if not pitches:
        return
    key_id = round(offset, 5)
    if key_id in seen:
        return
    seen.add(key_id)
    found.append((key_id, pitches))


def _violin_arpeggio_pitches(pitches) -> list:
    """Keep the chord spelling and lift it into the violin range."""
    unique = []
    seen = set()
    for pitched in sorted(pitches, key=lambda item: item.midi):
        midi = int(round(pitched.midi))
        if midi in seen:
            continue
        seen.add(midi)
        unique.append(deepcopy(pitched))
    while unique and min(item.midi for item in unique) < 55 and max(item.midi for item in unique) + 12 <= 88:
        for item in unique:
            item.transpose(12, inPlace=True)
    return unique


def _events_end(events) -> float:
    end = 0.0
    for offset, el in events:
        end = max(end, offset + float(getattr(el, "quarterLength", 0) or 0))
    return end


def _bar_windows(meter_key, end_offset: float):
    """Each bar as (start, length in quarters, length of one written beat)."""
    changes = [(off, el) for off, el in meter_key if isinstance(el, meter.TimeSignature)]
    changes.sort(key=lambda item: item[0])
    if not changes or changes[0][0] > 0:
        changes.insert(0, (0.0, meter.TimeSignature("4/4")))
    windows = []
    for index, (off, time_sig) in enumerate(changes):
        bar_ql = float(time_sig.barDuration.quarterLength)
        beat_ql = 4.0 / float(time_sig.denominator)
        if bar_ql <= 0 or beat_ql <= 0:
            continue
        if index + 1 < len(changes):
            limit = changes[index + 1][0]
        else:
            span = max(0.0, end_offset - off)
            bars = int(span / bar_ql + 1e-6)
            if span - bars * bar_ql > 1e-3 or bars < 1:
                bars = max(1, bars + (1 if span - bars * bar_ql > 1e-3 else 0))
            if span <= 1e-6:
                bars = 0
            limit = off + bars * bar_ql
        cursor = off
        while cursor < limit - 1e-6:
            windows.append((round(cursor, 5), bar_ql, beat_ql))
            cursor += bar_ql
    return windows


def _bass_pitch_at(bass, when: float):
    """Lowest bass pitch that starts on this beat, or is already sounding there."""
    starting = []
    sounding = []
    for offset, el in bass:
        pitches = list(getattr(el, "pitches", None) or [])
        if not pitches:
            continue
        lowest = min(pitches, key=lambda pitched: pitched.midi)
        duration = float(getattr(el, "quarterLength", 0) or 0)
        if abs(offset - when) < 0.02:
            starting.append(lowest)
        elif offset < when < offset + duration - 1e-6:
            sounding.append(lowest)
    if starting:
        return min(starting, key=lambda pitched: pitched.midi)
    if sounding:
        return min(sounding, key=lambda pitched: pitched.midi)
    return None


def _simplified_cello(bass, meter_key, end_offset: float):
    """Two cello notes per bar: beat 1 and beat 3, each held until the next one."""
    events = []
    for bar_start, bar_ql, beat_ql in _bar_windows(meter_key, end_offset):
        attacks = [0.0]
        beat_three = 2.0 * beat_ql
        if beat_three < bar_ql - 0.02:
            attacks.append(beat_three)
        attacks.append(bar_ql)
        for left, right in zip(attacks, attacks[1:]):
            duration = round(right - left, 5)
            if duration <= 0:
                continue
            pitched = _bass_pitch_at(bass, bar_start + left)
            if pitched is None:
                event = note.Rest()
            else:
                event = note.Note()
                event.pitch = deepcopy(pitched)
            event.quarterLength = duration
            events.append((round(bar_start + left, 5), event))
    return events


def _violin_two_arpeggios(chord_symbols, end_offset: float):
    """Eighth-note arpeggios that spell each chord name until the next one."""
    if not chord_symbols:
        return None
    symbols = []
    for offset, pitches in chord_symbols:
        spelled = _violin_arpeggio_pitches(pitches)
        if spelled:
            symbols.append((offset, spelled))
    if not symbols:
        return None
    end = max(end_offset, symbols[-1][0] + 0.5)
    events = []
    if symbols[0][0] > 0.02:
        rest = note.Rest()
        rest.quarterLength = symbols[0][0]
        events.append((0.0, rest))
    for index, (start, spelled) in enumerate(symbols):
        stop = symbols[index + 1][0] if index + 1 < len(symbols) else end
        cursor = start
        step = 0
        while cursor < stop - 1e-4:
            remaining = stop - cursor
            duration = 0.5 if remaining >= 0.5 - 1e-4 else remaining
            event = note.Note()
            event.pitch = deepcopy(spelled[step % len(spelled)])
            event.quarterLength = duration
            events.append((round(cursor, 5), event))
            cursor += duration
            step += 1
    return events


def _collect_piano_hands(score: stream.Score):
    """Split a piano score into treble events, bass events, meter, and chord names."""
    treble = []
    bass = []
    meter_key = []
    chord_symbols = []
    seen_meter = set()
    seen_chords = set()
    for part in list(score.parts):
        for el in list(part.recurse()):
            if isinstance(el, (meter.TimeSignature, key.KeySignature)):
                offset = _offset_in_part(el, part)
                kind = (
                    round(offset, 5),
                    el.__class__.__name__,
                    getattr(el, "fifths", None),
                    getattr(el, "ratioString", None),
                )
                if kind not in seen_meter:
                    seen_meter.add(kind)
                    meter_key.append((offset, deepcopy(el)))
                continue
            if _is_chord_symbol(el):
                _remember_chord_symbol(chord_symbols, seen_chords, el, _offset_in_part(el, part))
                continue
            site = getattr(el, "activeSite", None)
            if isinstance(site, chord.Chord) and site is not el:
                continue
            if not isinstance(el, (note.Note, note.Rest, chord.Chord)):
                continue
            offset = _offset_in_part(el, part)
            if _hand_for_event(el) == "bass":
                bass.append((offset, el))
            else:
                treble.append((offset, el))
    chord_symbols.sort(key=lambda item: item[0])
    end_offset = max(_events_end(treble), _events_end(bass), chord_symbols[-1][0] if chord_symbols else 0.0)
    return treble, bass, meter_key, chord_symbols, end_offset


def _upper_and_bass_for_rules(treble, bass, meter_key, chord_symbols, end_offset, apply_rules: bool, upper_name: str):
    """Leave the upper part on the treble line unless rules turn it into arpeggios.

    The bass part becomes beat 1 and beat 3 only when rules are on.
    """
    upper_events = treble
    lower_events = bass
    if not apply_rules:
        return upper_events, lower_events
    lower_events = _simplified_cello(bass, meter_key, end_offset)
    arpeggios = _violin_two_arpeggios(chord_symbols, end_offset)
    if arpeggios is None:
        print(f"[quartet] No chord symbols found. {upper_name} keeps the treble line.")
    else:
        upper_events = arpeggios
        print(f"[quartet] {upper_name} arpeggios from {len(chord_symbols)} chord symbol(s).")
    return upper_events, lower_events


def _replace_with_quartet(score: stream.Score, parts) -> None:
    for el in list(score):
        if isinstance(el, (stream.Part, layout.StaffGroup)):
            score.remove(el)
    for part in parts:
        score.insert(0, part)
    score.insert(0, layout.StaffGroup(list(parts), symbol="bracket", barTogether=True))


LAN_SYSTEMS_PER_PAGE = 5
LAN_MEASURES_PER_SYSTEM = 4


def _part_measure_at_index(part: stream.Part, index: int) -> Optional[stream.Measure]:
    measures = list(part.getElementsByClass(stream.Measure))
    if index < len(measures):
        return measures[index]
    return None


def _clear_system_page_layout(measure: stream.Measure) -> None:
    for el in list(measure.getElementsByClass((layout.SystemLayout, layout.PageLayout))):
        measure.remove(el)


def _measure_by_number(part: stream.Part, number: int) -> Optional[stream.Measure]:
    for measure in part.getElementsByClass(stream.Measure):
        if int(getattr(measure, "number", 0) or 0) == int(number):
            return measure
    return None


def apply_lan_score_layout(
    score: stream.Score,
    *,
    four_measures_per_system: bool = False,
    five_systems_per_page: bool = False,
    systems_per_page: int = LAN_SYSTEMS_PER_PAGE,
    measures_per_system: int = LAN_MEASURES_PER_SYSTEM,
) -> None:
    """Insert explicit system and/or page breaks for Sibelius-style layout."""
    if not four_measures_per_system and not five_systems_per_page:
        return
    parts = list(score.parts)
    if not parts or measures_per_system < 1 or systems_per_page < 1:
        return
    ref_part = next((p for p in parts if not _part_is_tab(p)), parts[0])
    ref_measures = list(ref_part.getElementsByClass(stream.Measure))
    if len(ref_measures) <= 1:
        print("[layout] LAN: fewer than two measures; no breaks added.")
        return
    score.definesExplicitSystemBreaks = bool(four_measures_per_system)
    score.definesExplicitPageBreaks = bool(five_systems_per_page)
    for part in parts:
        for measure in part.getElementsByClass(stream.Measure):
            _clear_system_page_layout(measure)
    system_index = 0
    for idx in range(1, len(ref_measures)):
        if idx % measures_per_system != 0:
            continue
        system_index += 1
        page_break = five_systems_per_page and system_index % systems_per_page == 0
        need_system = four_measures_per_system
        if not need_system and not page_break:
            continue
        measure_number = int(getattr(ref_measures[idx], "number", idx + 1) or (idx + 1))
        for part in parts:
            measure = _measure_by_number(part, measure_number)
            if measure is None:
                measure = _part_measure_at_index(part, idx)
            if measure is None:
                continue
            if page_break:
                measure.insert(0, layout.PageLayout(isNew=True))
            if need_system:
                measure.insert(0, layout.SystemLayout(isNew=True))
    parts_msg = []
    if four_measures_per_system:
        parts_msg.append(f"{measures_per_system} measures per system")
    if five_systems_per_page:
        parts_msg.append(f"{systems_per_page} systems per page")
    print(f"[layout] LAN: {', '.join(parts_msg)} ({len(ref_measures)} bars).")


def apply_lan_five_systems_per_page(score: stream.Score) -> None:
    """Backward-compatible wrapper: both LAN layout checkboxes on."""
    apply_lan_score_layout(
        score,
        four_measures_per_system=True,
        five_systems_per_page=True,
    )


def piano_to_string_quartet(score: stream.Score, apply_rules: bool = False) -> None:
    """Replace the piano staves with Violin I, Violin II, Viola, and Cello.

    This runs only when that checkbox is on. Both violins receive the treble-clef
    notes, so they can match. Viola and cello receive the bass-clef notes. The
    viola is written an octave higher, on the alto clef. The cello stays in bass.

    The rules checkbox is separate. It simplifies the cello to beat 1 and beat 3,
    and it turns Violin II into eighth-note arpeggios of the chord names.
    """
    treble, bass, meter_key, chord_symbols, end_offset = _collect_piano_hands(score)
    violin_two_events, cello_events = _upper_and_bass_for_rules(
        treble, bass, meter_key, chord_symbols, end_offset, apply_rules, "Violin II"
    )
    violin_one = _quartet_part("Violin I", clef.TrebleClef(), treble, meter_key, False)
    violin_two = _quartet_part("Violin II", clef.TrebleClef(), violin_two_events, meter_key, False)
    viola = _quartet_part("Viola", clef.AltoClef(), bass, meter_key, True)
    cello = _quartet_part("Cello", clef.BassClef(), cello_events, meter_key, False)
    _replace_with_quartet(score, (violin_one, violin_two, viola, cello))


def _quarter_aligned(value: float) -> bool:
    return abs(value - round(value)) < 0.02


def _time_signature_labels(score: stream.Score) -> List[str]:
    labels = []
    for part in score.parts:
        for time_sig in part.recurse().getElementsByClass(meter.TimeSignature):
            labels.append(time_sig.ratioString)
    if not labels:
        for time_sig in score.recurse().getElementsByClass(meter.TimeSignature):
            labels.append(time_sig.ratioString)
    return labels


def _primary_time_signature(score: stream.Score) -> meter.TimeSignature:
    labels = _time_signature_labels(score)
    label = labels[0] if labels else "4/4"
    try:
        return meter.TimeSignature(label)
    except Exception:
        return meter.TimeSignature("4/4")


def _beat_bars_from_measures(part, bar_ql: float) -> Optional[List[Tuple[float, float, float, float]]]:
    """Each bar as (offset, written length, padding at the start, padding at the end)."""
    bars = []
    for measure in part.getElementsByClass(stream.Measure):
        length = round(float(measure.quarterLength), 5)
        pad_left = round(float(getattr(measure, "paddingLeft", 0) or 0), 5)
        pad_right = round(float(getattr(measure, "paddingRight", 0) or 0), 5)
        covered = length + pad_left + pad_right
        if abs(covered - bar_ql) > 0.08 and abs(length - bar_ql) > 0.08:
            # Pickups / partials still allowed; use written length as the window.
            pass
        if not (_quarter_aligned(length) or abs(length * 2 - round(length * 2)) < 0.02):
            print("[beat] A bar cuts through a subdivision. Skipping the beat.")
            return None
        bars.append((round(float(measure.offset), 5), length, pad_left, pad_right))
    return bars


def _beat_bars_from_length(score: stream.Score, bar_ql: float) -> Optional[List[Tuple[float, float, float, float]]]:
    """Full bars from the start, when the file has no measures to follow."""
    end = 0.0
    for part in score.parts:
        end = max(end, float(part.highestTime))
    if end <= 0:
        end = float(score.highestTime)
    if bar_ql <= 0:
        return None
    full_bars = int((end + 1e-3) // bar_ql)
    if full_bars < 1:
        print("[beat] The file is shorter than one bar. Skipping the beat.")
        return None
    if end - full_bars * bar_ql > 0.05:
        print("[beat] The last incomplete bar is left without a beat.")
    return [(float(index * bar_ql), float(bar_ql), 0.0, 0.0) for index in range(full_bars)]


def _prepare_simple_beat(score: stream.Score) -> Optional[List[Tuple[float, float, float, float]]]:
    """Bar map for the drum part. None means the beat stays off."""
    labels = _time_signature_labels(score)
    if not labels:
        print("[beat] No time signature found; assuming 4/4.")
    unique = sorted(set(labels)) if labels else ["4/4"]
    if len(unique) > 1:
        print(f"[beat] Multiple meters {unique}; using the first ({unique[0]}).")
    time_sig = _primary_time_signature(score)
    bar_ql = float(time_sig.barDuration.quarterLength)
    source = None
    source_count = 0
    for part in score.parts:
        count = len(list(part.getElementsByClass(stream.Measure)))
        if count > source_count:
            source = part
            source_count = count
    if source is not None:
        return _beat_bars_from_measures(source, bar_ql)
    return _beat_bars_from_length(score, bar_ql)


def _drum_hits_for_bar(bar_ql: float, numerator: int, denominator: int) -> List[Tuple[float, str, float]]:
    """Stereotypical kit hits as (offset in bar, pitch name, duration)."""
    hits: List[Tuple[float, str, float]] = []
    # Hats: steady eighths (or dotted feel in compound meters).
    hat_step = 0.5
    if denominator == 8 and numerator % 3 == 0:
        hat_step = 0.5  # eighths in 6/8, 12/8
    cursor = 0.0
    while cursor < bar_ql - 1e-4:
        dur = min(hat_step, bar_ql - cursor)
        hits.append((cursor, "F5", dur))
        cursor += hat_step
    # Kick / snare skeletons by meter family.
    if numerator == 4 and denominator == 4:
        for kick_at in (0.0, 2.0):
            if kick_at < bar_ql:
                hits.append((kick_at, "F4", 1.0))
        for snare_at in (1.0, 3.0):
            if snare_at < bar_ql:
                hits.append((snare_at, "B4", 1.0))
    elif numerator == 3 and denominator == 4:
        hits.append((0.0, "F4", 1.0))
        if bar_ql > 2.0:
            hits.append((2.0, "B4", 1.0))
    elif numerator == 2 and denominator == 4:
        hits.append((0.0, "F4", 1.0))
        if bar_ql > 1.0:
            hits.append((1.0, "B4", 1.0))
    elif numerator == 6 and denominator == 8:
        hits.append((0.0, "F4", 1.5))
        if bar_ql > 1.5:
            hits.append((1.5, "B4", 1.5))
    elif numerator == 12 and denominator == 8:
        for kick_at in (0.0, 3.0):
            if kick_at < bar_ql:
                hits.append((kick_at, "F4", 1.5))
        for snare_at in (1.5, 4.5):
            if snare_at < bar_ql:
                hits.append((snare_at, "B4", 1.5))
    elif numerator == 9 and denominator == 8:
        hits.append((0.0, "F4", 1.5))
        if bar_ql > 3.0:
            hits.append((3.0, "B4", 1.5))
    else:
        # Fallback: kick on 1, snare mid-bar.
        hits.append((0.0, "F4", min(1.0, bar_ql)))
        mid = round(bar_ql / 2.0, 5)
        if mid > 0.25 and mid < bar_ql - 0.25:
            hits.append((mid, "B4", min(1.0, bar_ql - mid)))
    return hits


def _beat_voices(pad_left: float, length: float, numerator: int = 4, denominator: int = 4):
    """Build kick/snare + hat voices for one written bar window."""
    low = stream.Voice(id="1")
    hats = stream.Voice(id="2")
    window_end = pad_left + length
    bar_ql = max(length + pad_left + float(0), length)
    # Use the sounding window length as the pattern span.
    pattern_ql = max(length, 0.25)
    hits = _drum_hits_for_bar(pattern_ql, numerator, denominator)
    kick_snare = sorted(
        [(off, name, dur) for off, name, dur in hits if name in ("F4", "B4")],
        key=lambda item: item[0],
    )
    hat_hits = sorted(
        [(off, name, dur) for off, name, dur in hits if name == "F5"],
        key=lambda item: item[0],
    )

    def _fill_voice(voice, events, stem):
        cursor = 0.0
        for off, name, dur in events:
            if off < pad_left - 1e-4 or off >= window_end - 1e-4:
                continue
            if off > cursor + 1e-4:
                voice.append(note.Rest(quarterLength=round(off - cursor, 5)))
                cursor = off
            use = min(dur, max(0.0, window_end - off))
            if use <= 1e-4:
                continue
            n = note.Note(name, quarterLength=round(use, 5))
            n.stemDirection = stem
            voice.append(n)
            cursor = off + use
        if cursor < length - 1e-4:
            voice.append(note.Rest(quarterLength=round(length - cursor, 5)))
        if not list(voice.notesAndRests) and length > 0:
            voice.append(note.Rest(quarterLength=length))

    _fill_voice(low, kick_snare, "down")
    _fill_voice(hats, hat_hits, "up")
    return low, hats


def _write_simple_beat(score: stream.Score, bars: List[Tuple[float, float, float, float]]) -> None:
    """Add one Beat/Drums part. The other parts are left as they are."""
    time_sig = _primary_time_signature(score)
    numerator = int(time_sig.numerator)
    denominator = int(time_sig.denominator)
    part = stream.Part()
    part.partName = "Drums"
    part.partAbbreviation = "Dr."
    drums = instrument.Instrument()
    drums.instrumentName = "Drums"
    drums.partName = "Drums"
    drums.midiChannel = 9
    first = True
    for number, (offset, length, pad_left, pad_right) in enumerate(bars, start=1):
        measure = stream.Measure(number=number)
        measure.paddingLeft = pad_left
        measure.paddingRight = pad_right
        if first:
            measure.insert(0, drums)
            measure.insert(0, clef.PercussionClef())
            measure.insert(0, deepcopy(time_sig))
            first = False
        low, hats = _beat_voices(pad_left, length, numerator, denominator)
        measure.insert(0, low)
        measure.insert(0, hats)
        part.insert(offset, measure)
    score.insert(0, part)
    print(
        f"[beat] Added a {time_sig.ratioString} drum part for {len(bars)} bar(s). "
        "Kick is F4, snare is B4, hi-hat is F5."
    )


def add_simple_beat(score: stream.Score) -> None:
    """Add a drum part matched to the score's time signature.

    Notes are ordinary pitches on a percussion staff (F4 / B4 / F5) so they can
    be dragged onto whatever drum sound is loaded.
    """
    bars = _prepare_simple_beat(score)
    if bars:
        _write_simple_beat(score, bars)


def piano_to_woodwind_quartet(score: stream.Score, apply_rules: bool = False) -> None:
    """Replace the piano staves with Flute, Oboe, Clarinet, and Bassoon.

    This runs only when that checkbox is on. Flute and oboe receive the treble-clef
    notes, so they can match. Clarinet and bassoon receive the bass-clef notes.
    The clarinet is written an octave higher, on the treble clef. The bassoon stays
    in bass. Parts are written at concert pitch.

    The rules checkbox is separate. It simplifies the bassoon to beat 1 and beat 3,
    and it turns the oboe into eighth-note arpeggios of the chord names.
    """
    treble, bass, meter_key, chord_symbols, end_offset = _collect_piano_hands(score)
    oboe_events, bassoon_events = _upper_and_bass_for_rules(
        treble, bass, meter_key, chord_symbols, end_offset, apply_rules, "Oboe"
    )
    flute = _quartet_part("Flute", clef.TrebleClef(), treble, meter_key, False)
    oboe = _quartet_part("Oboe", clef.TrebleClef(), oboe_events, meter_key, False)
    clarinet = _quartet_part("Clarinet", clef.TrebleClef(), bass, meter_key, True)
    bassoon = _quartet_part("Bassoon", clef.BassClef(), bassoon_events, meter_key, False)
    _replace_with_quartet(score, (flute, oboe, clarinet, bassoon))


def piano_to_brass_quartet(score: stream.Score, apply_rules: bool = False) -> None:
    """Replace the piano staves with Trumpet I, Trumpet II, Horn, and Trombone.

    Classical brass-quartet layout (concert pitch). Treble → both trumpets;
    bass → horn (written up an octave onto treble) and trombone. Optional rules
    simplify trombone to beats 1 and 3 and turn Trumpet II into chord arpeggios.
    """
    treble, bass, meter_key, chord_symbols, end_offset = _collect_piano_hands(score)
    trumpet_two_events, trombone_events = _upper_and_bass_for_rules(
        treble, bass, meter_key, chord_symbols, end_offset, apply_rules, "Trumpet II"
    )
    tpt1 = _quartet_part("Trumpet I", clef.TrebleClef(), treble, meter_key, False)
    tpt2 = _quartet_part("Trumpet II", clef.TrebleClef(), trumpet_two_events, meter_key, False)
    horn = _quartet_part("Horn", clef.TrebleClef(), bass, meter_key, True)
    trombone = _quartet_part("Trombone", clef.BassClef(), trombone_events, meter_key, False)
    _replace_with_quartet(score, (tpt1, tpt2, horn, trombone))
    print("[brass] Piano → Trumpet I / Trumpet II / Horn / Trombone.")


def _pitch_choice(pitches, which: str):
    ordered = sorted(pitches, key=lambda p: p.midi)
    if not ordered:
        return None
    if which == "highest":
        return ordered[-1]
    if which == "lowest":
        return ordered[0]
    if which == "second_highest":
        return ordered[-2] if len(ordered) > 1 else ordered[-1]
    if which == "second_lowest":
        return ordered[1] if len(ordered) > 1 else ordered[0]
    return ordered[-1]


def _voice_line_from_events(events, which: str, drop_octave: bool = False):
    """Build a single-note line from ranked pitches in each attack."""
    out = []
    for offset, el in events:
        pitches = list(getattr(el, "pitches", None) or [])
        if not pitches:
            out.append((offset, deepcopy(el)))
            continue
        chosen = _pitch_choice(pitches, which)
        if chosen is None:
            continue
        n = note.Note()
        n.pitch = deepcopy(chosen)
        if drop_octave and n.pitch.midi - 12 >= 24:
            n.pitch.midi -= 12
        n.quarterLength = float(getattr(el, "quarterLength", 1) or 1)
        out.append((offset, n))
    return out


def _satb_lines_from_piano(treble, bass):
    """Approximate SATB from a piano reduction (Czerny-style voice roles).

    Soprano = highest treble; Alto = second-highest treble; Tenor = highest bass;
    Bass = lowest bass. Thin textures fall back gracefully.
    """
    soprano = _voice_line_from_events(treble, "highest")
    alto = _voice_line_from_events(treble, "second_highest")
    tenor = _voice_line_from_events(bass, "highest")
    bass_line = _voice_line_from_events(bass, "lowest")
    return soprano, alto, tenor, bass_line


def _octave_shift_events(events, semitones: int):
    out = []
    for offset, el in events:
        clone = deepcopy(el)
        if getattr(clone, "pitches", None):
            for p in clone.pitches:
                midi = int(round(p.midi)) + semitones
                if 12 <= midi <= 108:
                    p.midi = midi
        out.append((offset, clone))
    return out


def piano_to_orchestra(score: stream.Score) -> None:
    """Expand a piano reduction into a classical orchestra (many staves).

    Inspired by Czerny's classical full-orchestra roster (School of Practical
    Composition / Op. 600 instrumentation): strings + double winds + horns +
    trumpets + trombone, with SATB voice roles doubled across families.

    Mapping (approximate):
      Soprano → Violin I, Flute, Oboe, Trumpet
      Alto    → Violin II, Clarinet, Horn
      Tenor   → Viola, Trombone
      Bass    → Cello, Bassoon, Contrabass (8vb)
    Concert pitch throughout. This is a drafting sketch — refine with real
    Czerny/Berlioz practice and range checks later.
    """
    treble, bass, meter_key, _chords, _end = _collect_piano_hands(score)
    soprano, alto, tenor, bass_line = _satb_lines_from_piano(treble, bass)
    contra = _octave_shift_events(bass_line, -12)

    parts = [
        _band_part("Violin I", clef.TrebleClef(), soprano, meter_key, instrument.Violin()),
        _band_part("Violin II", clef.TrebleClef(), alto, meter_key, instrument.Violin()),
        _band_part("Viola", clef.AltoClef(), tenor, meter_key, instrument.Viola()),
        _band_part("Cello", clef.BassClef(), bass_line, meter_key, instrument.Violoncello()),
        _band_part("Contrabass", clef.BassClef(), contra, meter_key, instrument.Contrabass()),
        _band_part("Flute", clef.TrebleClef(), soprano, meter_key, instrument.Flute()),
        _band_part("Oboe", clef.TrebleClef(), soprano, meter_key, instrument.Oboe()),
        _band_part("Clarinet", clef.TrebleClef(), alto, meter_key, instrument.Clarinet()),
        _band_part("Bassoon", clef.BassClef(), bass_line, meter_key, instrument.Bassoon()),
        _band_part("Horn", clef.TrebleClef(), alto, meter_key, instrument.Horn()),
        _band_part("Trumpet", clef.TrebleClef(), soprano, meter_key, instrument.Trumpet()),
        _band_part("Trombone", clef.BassClef(), tenor, meter_key, instrument.Trombone()),
    ]
    _replace_with_quartet(score, parts)
    print(
        "[orchestra] Piano → classical orchestra sketch (12 staves). "
        "SATB doubled across strings / winds / brass (Czerny-inspired roster)."
    )


# Open-position / common guitar shapes (MIDI note numbers, low→high).
# Expand this library anytime — unknown figures fall back to music21 pitches.
GUITAR_OPEN_SHAPES: Dict[str, List[int]] = {
    "C": [48, 52, 55, 60, 64],
    "Cmaj7": [48, 52, 55, 59, 64],
    "C7": [48, 52, 58, 64],
    "Cm": [48, 51, 55, 60, 63],
    "D": [50, 57, 62, 66],
    "D7": [50, 57, 60, 66],
    "Dm": [50, 57, 62, 65],
    "Dm7": [50, 57, 60, 65],
    "E": [40, 47, 52, 56, 59, 64],
    "E7": [40, 47, 50, 56, 59, 64],
    "Em": [40, 47, 52, 55, 59, 64],
    "Em7": [40, 47, 50, 55, 59, 64],
    "F": [41, 48, 53, 57, 60, 65],
    "Fmaj7": [41, 48, 52, 57, 60, 65],
    "Fm": [41, 48, 53, 56, 60, 65],
    "G": [43, 47, 50, 55, 59, 67],
    "G7": [43, 47, 50, 55, 59, 65],
    "Gm": [43, 46, 50, 55, 58, 67],
    "A": [45, 52, 57, 61, 64],
    "A7": [45, 52, 55, 61, 64],
    "Am": [45, 52, 57, 60, 64],
    "Am7": [45, 52, 55, 60, 64],
    "B": [47, 54, 59, 63, 66],
    "B7": [47, 51, 54, 59, 63],
    "Bm": [47, 54, 57, 62, 66],
    "Bb": [46, 50, 53, 58, 62, 65],
    "B-": [46, 50, 53, 58, 62, 65],
    "Bbmaj7": [46, 50, 53, 57, 62, 65],
}


def _normalize_chord_figure(figure: str) -> str:
    text = (figure or "").strip()
    if not text:
        return ""
    # music21 often uses '-' for flat in figures; keep both Bb and B- keys.
    text = text.replace("maj", "maj").replace("min", "m").replace("MIN", "m")
    if text.endswith("major"):
        text = text[:-5]
    if text.endswith("minor"):
        text = text[:-5] + "m"
    return text


def _fit_pitches_guitar_range(pitches_in) -> List[pitch.Pitch]:
    """Place chord tones into a playable guitar window (about E2–E5)."""
    out: List[pitch.Pitch] = []
    seen = set()
    for item in sorted(pitches_in, key=lambda p: p.midi):
        p = deepcopy(item) if hasattr(item, "midi") else pitch.Pitch(midi=int(item))
        midi = int(round(p.midi))
        while midi < 40:
            midi += 12
        while midi > 76:
            midi -= 12
        if midi in seen:
            continue
        seen.add(midi)
        p.midi = midi
        out.append(p)
    return out


def _guitar_shape_pitches(figure: str) -> List[pitch.Pitch]:
    key_id = _normalize_chord_figure(figure)
    midis = GUITAR_OPEN_SHAPES.get(key_id)
    if midis is None and key_id.endswith("m") and key_id[:-1] + "min" in GUITAR_OPEN_SHAPES:
        midis = GUITAR_OPEN_SHAPES[key_id[:-1] + "min"]
    if midis is not None:
        return [pitch.Pitch(midi=m) for m in midis]
    try:
        symbol = harmony.ChordSymbol(key_id if key_id else figure)
        return _fit_pitches_guitar_range(list(symbol.pitches))
    except Exception:
        try:
            # Flats: Bb → B-
            alt = key_id.replace("bb", "-").replace("Bb", "B-").replace("Eb", "E-").replace("Ab", "A-")
            alt = alt.replace("Db", "D-").replace("Gb", "G-")
            symbol = harmony.ChordSymbol(alt)
            return _fit_pitches_guitar_range(list(symbol.pitches))
        except Exception:
            return []


def _melody_events(treble):
    """Highest pitch at each treble attack → singer line."""
    events = []
    for offset, el in treble:
        pitches = list(getattr(el, "pitches", None) or [])
        if not pitches:
            events.append((offset, deepcopy(el)))
            continue
        top = max(pitches, key=lambda p: p.midi)
        n = note.Note()
        n.pitch = deepcopy(top)
        n.quarterLength = float(getattr(el, "quarterLength", 1) or 1)
        events.append((offset, n))
    return events


def _inner_voice_events(treble):
    """Treble pitches except the top note — a stand-in guitar inner part."""
    events = []
    for offset, el in treble:
        pitches = list(getattr(el, "pitches", None) or [])
        if len(pitches) <= 1:
            # Keep single notes as light pads an octave down when possible.
            if pitches:
                p = deepcopy(pitches[0])
                if p.midi - 12 >= 40:
                    p.midi -= 12
                n = note.Note()
                n.pitch = p
                n.quarterLength = float(getattr(el, "quarterLength", 1) or 1)
                events.append((offset, n))
            else:
                events.append((offset, deepcopy(el)))
            continue
        top_midi = max(p.midi for p in pitches)
        kept = [deepcopy(p) for p in pitches if p.midi < top_midi - 0.5]
        if not kept:
            kept = [deepcopy(min(pitches, key=lambda p: p.midi))]
        if len(kept) == 1:
            n = note.Note()
            n.pitch = kept[0]
            n.quarterLength = float(getattr(el, "quarterLength", 1) or 1)
            events.append((offset, n))
        else:
            c = chord.Chord(kept)
            c.quarterLength = float(getattr(el, "quarterLength", 1) or 1)
            events.append((offset, c))
    return events


def _bass_line_events(bass):
    """Lowest pitch of each bass attack."""
    events = []
    for offset, el in bass:
        pitches = list(getattr(el, "pitches", None) or [])
        if not pitches:
            events.append((offset, deepcopy(el)))
            continue
        low = min(pitches, key=lambda p: p.midi)
        n = note.Note()
        n.pitch = deepcopy(low)
        n.quarterLength = float(getattr(el, "quarterLength", 1) or 1)
        events.append((offset, n))
    return events


def _guitar_comp_from_chords(chord_symbols, end_offset: float):
    """Held guitar shapes from chord-symbol timeline."""
    if not chord_symbols:
        return None
    symbols = []
    for offset, pitches_or_figure in chord_symbols:
        if isinstance(pitches_or_figure, str):
            shaped = _guitar_shape_pitches(pitches_or_figure)
            figure = pitches_or_figure
        else:
            # Pitch list from _remember_chord_symbol — rebuild a figure when possible.
            try:
                tmp = chord.Chord(pitches_or_figure)
                figure = harmony.chordSymbolFigureFromChord(tmp)
            except Exception:
                figure = ""
            shaped = _guitar_shape_pitches(figure) if figure else _fit_pitches_guitar_range(pitches_or_figure)
        if shaped:
            symbols.append((offset, shaped, figure))
    if not symbols:
        return None
    end = max(end_offset, symbols[-1][0] + 1.0)
    events = []
    if symbols[0][0] > 0.02:
        rest = note.Rest()
        rest.quarterLength = symbols[0][0]
        events.append((0.0, rest))
    for index, (start, shaped, _figure) in enumerate(symbols):
        stop = symbols[index + 1][0] if index + 1 < len(symbols) else end
        dur = max(0.25, round(stop - start, 5))
        c = chord.Chord(shaped)
        c.quarterLength = dur
        events.append((round(start, 5), c))
    return events


def _chord_symbol_already_near(part: stream.Part, offset: float, window: float = 0.25) -> bool:
    for el in part.recurse():
        if not _is_chord_symbol(el):
            continue
        if abs(_offset_in_part(el, part) - offset) <= window:
            return True
    return False


def add_chord_names_to_score(score: stream.Score, min_ql: float = 0.9) -> int:
    """Analyze harmony and write ChordSymbol names onto the first notational part.

    Skips very short slices and avoids stacking duplicate labels. Existing chord
    names are left alone. Returns how many new symbols were added.
    """
    parts = [p for p in score.parts if not _part_is_tab(p)]
    if not parts:
        print("[chords] No notation part to label.")
        return 0
    target = parts[0]
    try:
        chopped = score.chordify()
    except Exception as exc:
        print(f"[chords] chordify failed: {exc}")
        return 0
    added = 0
    last_figure = None
    last_offset = -999.0
    for el in chopped.flatten().notes:
        if not isinstance(el, chord.Chord):
            continue
        ql = float(getattr(el, "quarterLength", 0) or 0)
        if ql < min_ql - 1e-4:
            continue
        if len(el.pitches) < 2:
            continue
        try:
            figure = harmony.chordSymbolFigureFromChord(el)
        except Exception:
            continue
        figure = (figure or "").strip()
        if not figure or figure in {"?", "Chord"}:
            continue
        off = float(el.offset)
        if figure == last_figure and off - last_offset < min_ql:
            continue
        if _chord_symbol_already_near(target, off):
            last_figure = figure
            last_offset = off
            continue
        try:
            symbol = harmony.ChordSymbol(figure)
        except Exception:
            # Retry common flat spellings.
            alt = figure.replace("bb", "-").replace("Bb", "B-").replace("Eb", "E-")
            alt = alt.replace("Ab", "A-").replace("Db", "D-").replace("Gb", "G-")
            try:
                symbol = harmony.ChordSymbol(alt)
                figure = alt
            except Exception:
                continue
        target.insert(off, symbol)
        added += 1
        last_figure = figure
        last_offset = off
    print(f"[chords] Added {added} chord name(s) to {target.partName or 'part 1'}.")
    return added


def _collect_chord_figures(score: stream.Score) -> List[Tuple[float, str]]:
    """Timeline of chord-symbol figures already on the score."""
    found: List[Tuple[float, str]] = []
    seen = set()
    for part in score.parts:
        for el in part.recurse():
            if not _is_chord_symbol(el):
                continue
            off = round(_offset_in_part(el, part), 5)
            if off in seen:
                continue
            figure = getattr(el, "figure", None) or str(el)
            figure = (figure or "").strip()
            if not figure:
                continue
            seen.add(off)
            found.append((off, figure))
    found.sort(key=lambda item: item[0])
    return found


def _band_part(name: str, clef_obj, events, meter_key, inst) -> stream.Part:
    part = stream.Part()
    part.partName = name
    part.partAbbreviation = None
    part.style.printPartName = True
    voice = deepcopy(inst) if inst is not None else instrument.Instrument()
    voice.instrumentName = name
    voice.partName = name
    part.insert(0, voice)
    part.insert(0, clef_obj)
    for offset, el in meter_key:
        part.insert(offset, deepcopy(el))
    for offset, el in events:
        part.insert(offset, deepcopy(el))
    return part


def piano_to_band(
    score: stream.Score,
    *,
    add_chord_names: bool = True,
    guitar_from_chords: bool = True,
    add_drums: bool = True,
) -> None:
    """Replace piano with Singer / Guitar / Bass / Drums.

    Singer = highest treble notes. Bass = lowest bass-clef notes. Guitar prefers
    analyzed/written chord shapes; otherwise uses inner treble voices. Drums get
    a stereotypical beat for the score's meter.
    """
    if add_chord_names:
        add_chord_names_to_score(score)
    treble, bass, meter_key, _pitch_chords, end_offset = _collect_piano_hands(score)
    figures = _collect_chord_figures(score)
    singer_events = _melody_events(treble)
    bass_events = _bass_line_events(bass)
    guitar_events = None
    if guitar_from_chords and figures:
        guitar_events = _guitar_comp_from_chords(
            [(off, fig) for off, fig in figures],
            end_offset,
        )
        if guitar_events:
            print(f"[band] Guitar from {len(figures)} chord name(s).")
    if guitar_events is None:
        guitar_events = _inner_voice_events(treble)
        print("[band] Guitar from inner piano voices (no usable chord names).")
    singer = _band_part("Singer", clef.TrebleClef(), singer_events, meter_key, instrument.Vocalist())
    guitar = _band_part("Guitar", clef.TrebleClef(), guitar_events, meter_key, instrument.Guitar())
    bass_part = _band_part("Bass", clef.BassClef(), bass_events, meter_key, instrument.ElectricBass())
    # Put chord names on the singer staff for readability.
    for off, fig in figures:
        if _chord_symbol_already_near(singer, off):
            continue
        try:
            singer.insert(off, harmony.ChordSymbol(fig))
        except Exception:
            pass
    _replace_with_quartet(score, (singer, guitar, bass_part))
    if add_drums:
        bars = _prepare_simple_beat(score)
        if bars:
            _write_simple_beat(score, bars)
        else:
            print("[band] Drums skipped — could not build a bar map.")
    print("[band] Piano → Singer / Guitar / Bass" + (" / Drums" if add_drums else "") + ".")


def condense_staves_to_one(
    score: stream.Score,
    expected_voices: Optional[int] = None,
) -> stream.Score:
    """Collapse every part/staff into one staff without guitar octave rewrite.

    For multi-voice / multi-stave scores (choir, madrigal, SATB, etc.). Unlike
    ``merge_parts``, pitches stay where they were (no P-8 guitar transposition).
    Same pitch at the same moment is kept once.

    ``expected_voices`` is optional UI metadata (how many voices the user said
    the source has); it does not invent parts — it only improves the log line.
    """
    out = stream.Score()
    part = stream.Part()
    part.partName = ""
    part.partAbbreviation = None
    part.style.printPartName = False
    part.style.printPartAbbreviation = False
    first_clef = None
    source_parts = list(score.parts)
    for src in source_parts:
        for c in src.recurse().getElementsByClass(clef.Clef):
            first_clef = c
            break
        if first_clef is not None:
            break
    part.insert(0, deepcopy(first_clef) if first_clef is not None else clef.TrebleClef())
    seen = set()
    for src in source_parts:
        flat = src.flatten()
        for elem in flat.notesAndRests:
            if elem.__class__.__name__ == "ChordWithFretBoard":
                continue
            if hasattr(elem, "pitches"):
                pitches = tuple(sorted(int(round(p.midi)) for p in elem.pitches))
            else:
                pitches = ()
            key = (round(float(elem.offset), 5), pitches)
            if key in seen:
                continue
            seen.add(key)
            copied = deepcopy(elem)
            _strip_copied_voice_tags(copied)
            part.insert(float(elem.offset), copied)
    if score.metadata:
        out.insert(0, score.metadata)
    out.append(part)
    expect = (
        f", user said {int(expected_voices)}-voice source"
        if expected_voices is not None
        else ""
    )
    print(
        f"[condense] {len(source_parts)} staff/part(s) → 1 staff "
        f"({len(seen)} events; voice tags cleared{expect})."
    )
    return out


def assign_highest_note_voice_one(score: stream.Score) -> int:
    """At each attack, highest pitch → voice 1 (stem up); others → voice 2 (stem down)."""
    tagged = 0
    for part in score.parts:
        measures = list(part.getElementsByClass(stream.Measure))
        containers = measures if measures else [part]
        for container in containers:
            by_offset = {}
            for el in list(container.notes):
                if el.__class__.__name__ == "ChordWithFretBoard":
                    continue
                off = round(float(el.offset), 5)
                by_offset.setdefault(off, []).append(el)

            for off, elements in by_offset.items():
                rows = []
                for el in elements:
                    dur = el.duration
                    if hasattr(el, "pitches") and len(getattr(el, "pitches", ())) > 1:
                        for p in el.pitches:
                            n = note.Note()
                            n.pitch = deepcopy(p)
                            n.duration = deepcopy(dur)
                            rows.append((int(round(p.midi)), n, el))
                    elif hasattr(el, "pitch"):
                        rows.append((int(round(el.pitch.midi)), el, el))
                    else:
                        continue

                if len(rows) < 2:
                    if len(rows) == 1:
                        _midi, n, src = rows[0]
                        if n is src:
                            n.voice = "1"
                            n.stemDirection = "up"
                            tagged += 1
                    continue

                rows.sort(key=lambda item: item[0], reverse=True)
                sources = {id(src): src for _m, _n, src in rows}
                for src in sources.values():
                    try:
                        container.remove(src)
                    except Exception:
                        pass

                for i, (_midi, n, _src) in enumerate(rows):
                    if i == 0:
                        n.voice = "1"
                        n.stemDirection = "up"
                    else:
                        n.voice = "2"
                        n.stemDirection = "down"
                    try:
                        n.editorial.misc["voice_assign"] = n.voice
                    except Exception:
                        pass
                    container.insert(off, n)
                    tagged += 1
    print(f"[voices] Highest→voice1 / others→voice2 on {tagged} notehead(s).")
    return tagged


def _voice_id_str(value) -> Optional[str]:
    """Normalize music21 / MusicXML voice ids to digit strings ('1'..'4')."""
    if value is None:
        return None
    s = str(value).strip().lower()
    if not s:
        return None
    if s.startswith("voice"):
        s = s[5:].strip()
    digits = "".join(ch for ch in s if ch.isdigit())
    return digits or None


# Piano/guitar cleanup: Sibelius often shows merged RH+LH as voices 1–4.
# Map the extras back onto a 2-voice stem layout.
_VOICE_COLLAPSE_MAP = {
    "1": "1",
    "2": "2",
    "3": "2",  # → stem down with voice 2
    "4": "1",  # → stem up with voice 1
}


def collapse_voices_four_to_two(score: stream.Score) -> int:
    """Remap MusicXML voices so only 1 and 2 remain.

    Conversion (as requested for piano→guitar clutter):
      voice 4 → voice 1 (stem up)
      voice 3 → voice 2 (stem down)
      voice 1 / 2 stay put (stems up / down)

    Also unpacks ``stream.Voice`` containers inside measures so Sibelius does not
    keep four independent voice streams after import. Returns how many
    notes/rests were retagged.
    """
    changed = 0

    # Unpack Voice streams into the parent measure so .voice tags drive export.
    for part in score.parts:
        for meas in list(part.getElementsByClass(stream.Measure)):
            for voice in list(meas.getElementsByClass(stream.Voice)):
                oid = _voice_id_str(getattr(voice, "id", None))
                for el in list(voice.notesAndRests):
                    try:
                        off = float(el.getOffsetBySite(voice))
                    except Exception:
                        off = float(el.offset)
                    if _voice_id_str(getattr(el, "voice", None)) is None and oid:
                        try:
                            el.voice = oid
                        except Exception:
                            pass
                    try:
                        voice.remove(el)
                    except Exception:
                        pass
                    meas.insert(off, el)
                try:
                    meas.remove(voice)
                except Exception:
                    pass

    for el in score.recurse().notesAndRests:
        if el.__class__.__name__ == "ChordWithFretBoard":
            continue
        vid = _voice_id_str(getattr(el, "voice", None))
        if vid is None:
            # Inherit from enclosing Voice if any remain
            try:
                for site in el.sites:
                    if isinstance(site, stream.Voice):
                        vid = _voice_id_str(getattr(site, "id", None))
                        if vid:
                            break
            except Exception:
                pass
        if vid is None:
            continue
        new = _VOICE_COLLAPSE_MAP.get(vid)
        if new is None:
            try:
                n = int(vid)
                new = "1" if n % 2 == 1 else "2"
            except ValueError:
                new = "1"
        old = _voice_id_str(getattr(el, "voice", None))
        try:
            el.voice = new
            el.stemDirection = "up" if new == "1" else "down"
        except Exception:
            continue
        if old != new:
            changed += 1

    print(
        f"[voices] Collapse 4→2: voice4→1 (up), voice3→2 (down); "
        f"retagged {changed} note/rest(s)."
    )
    return changed


def remove_all_lyrics(score: stream.Score) -> int:
    """Strip lyrics / syllable lines from every note (all verses).

    After condensing a madrigal, five lyric lines on one staff are unreadable —
    clear them so the single staff is notes-only.
    """
    removed = 0
    for el in score.recurse().notesAndRests:
        lyrics = getattr(el, "lyrics", None)
        if lyrics:
            removed += len(lyrics)
            try:
                el.lyrics = []
            except Exception:
                while getattr(el, "lyrics", None):
                    try:
                        el.lyrics.pop(0)
                    except Exception:
                        break
        try:
            if getattr(el, "lyric", None):
                el.lyric = None
        except Exception:
            pass
    for lyr in list(score.recurse().getElementsByClass(note.Lyric)):
        try:
            site = lyr.activeSite
            if site is not None:
                site.remove(lyr)
                removed += 1
        except Exception:
            pass
    print(f"[lyrics] Removed {removed} lyric/syllable mark(s).")
    return removed


def _rest_voice_number(el) -> int:
    """Voice id for a rest/note. Unlabeled rests count as voice 1."""
    v = getattr(el, "voice", None)
    if v is not None and str(v).strip() != "":
        try:
            return int(str(v).strip())
        except ValueError:
            pass
    site = getattr(el, "activeSite", None)
    depth = 0
    while site is not None and depth < 8:
        if isinstance(site, stream.Voice):
            vid = getattr(site, "id", None)
            if vid is not None and str(vid).strip() != "":
                try:
                    return int(str(vid).strip())
                except ValueError:
                    break
        site = getattr(site, "activeSite", None)
        depth += 1
    return 1


def remove_rests_by_voice(score: stream.Score, voices: Sequence[int]) -> int:
    """Delete rests belonging to the selected voice numbers (1–4).

    Sibelius often ignores MusicXML ``print-object="no"`` on rests (they still
    show on screen), so we remove the rest objects entirely. Notes are never
    touched. Unlabeled rests count as voice 1.

    After a piano grand-staff merge, LH/RH rests are usually still voice 1 —
    voice 2–4 checkboxes alone will remove nothing; use Remove redundant rests
    for rests sitting on top of notes.
    """
    wanted = {int(v) for v in voices if int(v) in (1, 2, 3, 4)}
    if not wanted:
        return 0
    removed = 0
    for el in list(score.recurse().getElementsByClass(note.Rest)):
        if _rest_voice_number(el) not in wanted:
            continue
        site = getattr(el, "activeSite", None)
        if site is None:
            continue
        try:
            site.remove(el)
            removed += 1
        except Exception:
            pass
    print(f"[rests] Removed {removed} rest(s) in voice(s) {sorted(wanted)}.")
    return removed


def hide_rests_by_voice(score: stream.Score, voices: Sequence[int]) -> int:
    """Backward-compatible alias: delete rests in those voices (not print-hide)."""
    return remove_rests_by_voice(score, voices)


def _offset_in_part(el, part: stream.Part) -> float:
    try:
        return float(el.getOffsetInHierarchy(part))
    except Exception:
        return float(el.offset)


def remove_redundant_rests(score: stream.Score) -> int:
    """Remove rests that overlap a sounding note in the same part.

    After condensing a 5-voice madrigal, you often get a half rest sitting on
    top of a half note from another voice — musically “someone is resting”
    but on one staff it just looks broken. Drop those covered rests; keep
    rests only in true silence (no note overlapping that span).
    """
    removed = 0
    parts = list(score.parts) if list(score.parts) else [score]
    for part in parts:
        sounding: List[Tuple[float, float]] = []
        for el in part.recurse().notes:
            if el.__class__.__name__ == "ChordWithFretBoard":
                continue
            off = _offset_in_part(el, part)
            dur = float(getattr(el.duration, "quarterLength", 0) or 0)
            if dur <= 0:
                continue
            sounding.append((off, off + dur))
        if not sounding:
            continue
        sounding.sort()
        for rest in list(part.recurse().getElementsByClass(note.Rest)):
            ro = _offset_in_part(rest, part)
            rd = float(getattr(rest.duration, "quarterLength", 0) or 0)
            re = ro + max(rd, 1e-9)
            overlaps = False
            for ns, ne in sounding:
                if ns >= re:
                    break
                if ns < re and ne > ro:
                    overlaps = True
                    break
            if not overlaps:
                continue
            site = getattr(rest, "activeSite", None)
            if site is None:
                continue
            try:
                site.remove(rest)
                removed += 1
            except Exception:
                pass
    print(
        f"[rests] Removed {removed} redundant rest(s) "
        f"(overlapped by sounding notes in the same staff)."
    )
    return removed


def manipulate_musicxml(
    input_path: str,
    output_path: str,
    min_pitch: Optional[int] = None,
    max_pitch: Optional[int] = None,
    merge_parts_flag: bool = False,
    condense_staves_flag: bool = False,
    condense_source_voices: Optional[int] = None,
    highest_voice_one_flag: bool = False,
    collapse_voices_to_two_flag: bool = False,
    remove_lyrics_flag: bool = False,
    remove_redundant_rests_flag: bool = False,
    remove_rest_voices: Optional[Sequence[int]] = None,
    remove_unisons_flag: bool = False,
    remove_redundant_pitch_classes_flag: bool = False,
    quantize: Optional[str] = None,
    add_text: Optional[str] = None,
    text_type: str = "expression",
    text_pitch: Optional[int] = None,
    text_offset: Optional[float] = None,
    auto_number: bool = False,
    auto_number_mode: str = "string",
    sibelius_fingering: bool = False,
    fingering_octave_lower: bool = False,
    tab_octave_lower: bool = False,
    retrograde_pitches: bool = False,
    retrograde_rhythms: bool = False,
    retrograde_both: bool = False,
    randomize_rhythms: bool = False,
    humanize_timing: bool = False,
    humanize_timing_amount: str = "tighter",
    humanize_timing_chaos: float = 0.4,
    add_guitar_tab_flag: bool = False,
    string_quartet_flag: bool = False,
    string_quartet_rules_flag: bool = False,
    woodwind_quartet_flag: bool = False,
    woodwind_quartet_rules_flag: bool = False,
    brass_quartet_flag: bool = False,
    brass_quartet_rules_flag: bool = False,
    piano_to_orchestra_flag: bool = False,
    piano_to_band_flag: bool = False,
    add_chord_names_flag: bool = False,
    guitar_from_chords_flag: bool = False,
    simple_beat_flag: bool = False,
    lan_four_measures_per_system_flag: bool = False,
    lan_five_systems_per_page_flag: bool = False,
    remove_long_phrase_slurs_flag: bool = False,
    remove_pedal_flag: bool = False,
    manual_time_signature: Optional[str] = None,
    transpose_semitones: int = 0,
) -> List[str]:
    score = load_score(input_path)
    # Band builds its own drums; skip a second simple-beat pass in that case.
    beat_bars = (
        _prepare_simple_beat(score)
        if simple_beat_flag and not piano_to_band_flag
        else None
    )
    ensemble_hits = sum(
        1
        for flag in (
            piano_to_band_flag,
            piano_to_orchestra_flag,
            brass_quartet_flag,
            woodwind_quartet_flag,
            string_quartet_flag,
        )
        if flag
    )
    if ensemble_hits > 1:
        print("[ensemble] Multiple arrangement boxes checked — using the first match in priority order.")
    if piano_to_band_flag:
        piano_to_band(
            score,
            add_chord_names=True,
            guitar_from_chords=bool(guitar_from_chords_flag),
            add_drums=True,
        )
    elif piano_to_orchestra_flag:
        piano_to_orchestra(score)
    elif brass_quartet_flag:
        piano_to_brass_quartet(score, apply_rules=brass_quartet_rules_flag)
    elif woodwind_quartet_flag:
        piano_to_woodwind_quartet(score, apply_rules=woodwind_quartet_rules_flag)
    elif string_quartet_flag:
        piano_to_string_quartet(score, apply_rules=string_quartet_rules_flag)
    elif add_chord_names_flag:
        add_chord_names_to_score(score)
    # Multi-voice collapse first (no guitar octave). Guitar merge_parts is separate.
    if condense_staves_flag:
        score = condense_staves_to_one(
            score,
            expected_voices=condense_source_voices,
        )
    elif merge_parts_flag:
        score = merge_parts(score)
    # After merge/condense so the written meter survives on the single staff.
    if manual_time_signature:
        apply_manual_time_signature(score, manual_time_signature)
    if highest_voice_one_flag:
        assign_highest_note_voice_one(score)
    # After merge/condense (and optional highest→v1), fold voices 3/4 into 1/2.
    # Default path for piano→guitar: 4→1 (up), 3→2 (down).
    if collapse_voices_to_two_flag or (
        (merge_parts_flag or condense_staves_flag) and highest_voice_one_flag
    ):
        collapse_voices_four_to_two(score)
    if remove_lyrics_flag:
        remove_all_lyrics(score)
    # Smart pass first (covered-by-notes), then optional per-voice wipe.
    # Piano merge: covered LH rests are usually still voice 1, so voice 2–4
    # alone often removes 0 — always strip covered rests when either box is on.
    if remove_redundant_rests_flag or remove_rest_voices:
        remove_redundant_rests(score)
    if remove_rest_voices:
        n_voice = remove_rests_by_voice(score, remove_rest_voices)
        if n_voice == 0:
            print(
                "[rests] Note: no rests tagged voice "
                f"{sorted(int(v) for v in remove_rest_voices)} "
                "(common after piano merge — those rests are usually voice 1). "
                "Covered rests were already stripped by the redundant pass."
            )
    # Chromatic transpose before guitar-range octave lifts so range applies in the new key.
    if transpose_semitones:
        transpose_score(score, transpose_semitones)
    if min_pitch is not None:
        lift_notes_below_pitch(score, min_pitch=min_pitch)
    if max_pitch is not None:
        drop_notes_above_pitch(score, max_pitch=max_pitch)
    if remove_unisons_flag:
        remove_unison_notes(score)
    if remove_redundant_pitch_classes_flag:
        remove_redundant_pitch_classes(score)
    if quantize:
        if quantize.lower() not in GRID_MAP:
            raise ValueError(f"Invalid quantize value: {quantize}. Use: {list(GRID_MAP.keys())}")
        quantize_score(score, quantize.lower())
    if humanize_timing:
        humanize_timing_score(
            score,
            amount=humanize_timing_amount,
            chaos=humanize_timing_chaos,
        )
    if remove_long_phrase_slurs_flag:
        n = remove_long_phrase_slurs(score)
        print(f"[slurs] Removed {n} phrase/slur mark(s) spanning more than 4 notes.")
    if remove_pedal_flag:
        n = remove_pedal_marks(score)
        print(f"[pedal] Removed {n} pedal mark(s).")
    apply_retrograde_and_rhythm(
        score,
        retrograde_pitches=retrograde_pitches,
        retrograde_rhythms=retrograde_rhythms,
        retrograde_both=retrograde_both,
        randomize_rhythms=randomize_rhythms,
    )
    if add_text:
        if text_pitch is not None:
            add_text_by_pitch(score, text_pitch, add_text, text_type)
        elif text_offset is not None:
            add_text_by_rhythm(score, text_offset, add_text, text_type)
        else:
            add_text_to_notes(score, text_type=text_type, text=add_text)
    if add_guitar_tab_flag:
        add_guitar_tab(score, tab_octave_lower=tab_octave_lower)
        # Tab clones notation events; strip any covered rests that landed on tab.
        if remove_redundant_rests_flag or remove_rest_voices:
            remove_redundant_rests(score)
    if auto_number:
        add_auto_number_annotations(
            score,
            mode=auto_number_mode,
            sibelius_fingering=sibelius_fingering,
            fingering_octave_lower=fingering_octave_lower,
        )
        _strip_fingering_from_tab_parts(score)
    if simple_beat_flag and beat_bars:
        timing_changed = bool(
            quantize
            or humanize_timing
            or retrograde_pitches
            or retrograde_rhythms
            or retrograde_both
            or randomize_rhythms
        )
        if timing_changed:
            add_simple_beat(score)
        else:
            _write_simple_beat(score, beat_bars)
    if lan_four_measures_per_system_flag or lan_five_systems_per_page_flag:
        apply_lan_score_layout(
            score,
            four_measures_per_system=lan_four_measures_per_system_flag,
            five_systems_per_page=lan_five_systems_per_page_flag,
        )
    # Final voice pass after tab/layout clones — keep export at voices 1–2 only.
    if collapse_voices_to_two_flag or (
        (merge_parts_flag or condense_staves_flag) and highest_voice_one_flag
    ):
        collapse_voices_four_to_two(score)
    warnings = save_score(score, output_path)
    for w in warnings:
        print(f"[!] {w}")
    return warnings


# --- Menu constants and path helpers (handle spaces and quoted paths) ---
QUANTIZE_CHOICES = ["whole", "half", "quarter", "eighth", "sixteenth", "thirtysecond"]
AUTO_NUMBER_MODES = ["string", "finger"]
TEXT_TYPES = ["lyric", "expression", "fingering", "articulation"]


def strip_path(s: str) -> str:
    """Strip whitespace and surrounding quotes so paths with spaces work when pasted."""
    s = s.strip()
    if len(s) >= 2 and s[0] == s[-1] and s[0] in "\"'":
        s = s[1:-1].strip()
    return s


def prompt(prompt_text: str, default: str = "") -> str:
    if default:
        result = input(f"{prompt_text} [{default}]: ").strip()
        return strip_path(result) if result else default
    return strip_path(input(f"{prompt_text}: ").strip())


def prompt_int(prompt_text: str, default: Optional[int] = None) -> Optional[int]:
    while True:
        raw = prompt(prompt_text, str(default) if default is not None else "")
        if not raw:
            return default
        try:
            return int(raw)
        except ValueError:
            print("  Please enter a number (e.g. 40 for E2), or leave blank for none.")


def prompt_float(prompt_text: str, default: Optional[float] = None) -> Optional[float]:
    while True:
        raw = prompt(prompt_text, str(default) if default is not None else "")
        if not raw:
            return default
        try:
            return float(raw)
        except ValueError:
            print("  Please enter a number (e.g. 0.0 for first beat), or leave blank for none.")


def main_menu() -> None:
    print()
    print("=" * 60)
    print("  MusicXML Manipulator - Menu")
    print("=" * 60)
    print()
    print("  How it works: Enter input and output MusicXML paths, then choose")
    print("  options (1–7). Option 8 runs processing; 0 quits. You can type")
    print("  several numbers at once (e.g. 1 3 5 8 or 1,3,5,8).")
    print("  Paths with spaces are fine — paste or type the full path.")
    print()

    input_path = prompt("Input MusicXML file path")
    if not input_path:
        print("No input file given. Exiting.")
        return
    if not os.path.isfile(input_path):
        print(f"File not found: {input_path}")
        return
    base, _ = os.path.splitext(input_path)
    default_out = base + "_processed.musicxml"
    output_path = strip_path(prompt("Output MusicXML file path", default_out))
    if not output_path:
        print("No output file given. Exiting.")
        return

    merge_parts = False
    min_pitch: Optional[int] = None
    remove_unisons = False
    remove_redundant_pitch_classes = False
    quantize: Optional[str] = None
    add_text: Optional[str] = None
    text_type = "expression"
    text_pitch: Optional[int] = None
    text_offset: Optional[float] = None
    auto_number = False
    auto_number_mode = "string"

    while True:
        print()
        print("-" * 60)
        print("  Current settings")
        print("-" * 60)
        print(f"  1. Merge all parts into one      : {'Yes' if merge_parts else 'No'}")
        print(f"  2. Min pitch (raise notes below) : {min_pitch if min_pitch is not None else 'Off'}")
        print(f"  3. Remove unison duplicates      : {'Yes' if remove_unisons else 'No'}")
        print(f"  4. Remove redundant pitch classes : {'Yes' if remove_redundant_pitch_classes else 'No'}")
        print(f"  5. Quantize timing               : {quantize or 'Off'}")
        print(f"  6. Add text annotations          : {add_text or 'Off'}")
        if add_text:
            print(f"     Type / pitch / offset          : {text_type} / {text_pitch} / {text_offset}")
        print(f"  7. Auto-number (guitar labels)   : {'Yes' if auto_number else 'No'}")
        if auto_number:
            print(f"     Mode                          : {auto_number_mode}")
        print("-" * 60)
        print("  8. Process MusicXML (run with above settings)")
        print("  0. Quit (no processing)")
        print("  You can enter several at once, e.g.  1 3 5 8  or  1,3,5,8")
        print()

        raw = prompt("Choose 1–8 or 0", "8").strip().lower()
        choices = [c for part in raw.replace(",", " ").split() for c in part if c in "012345678"]
        if not choices:
            choices = ["8"]

        for choice in choices:
            if choice == "0":
                print("Exiting.")
                return
            if choice == "1":
                merge_parts = not merge_parts
                print(f"  Merge parts is now: {'Yes' if merge_parts else 'No'}")
            elif choice == "2":
                print("  Min pitch: notes below this MIDI note are raised by octaves.")
                print("  Example: 40 = E2 (low E on guitar). Leave blank to turn off.")
                min_pitch = prompt_int("  Min pitch (0–127)", min_pitch)
            elif choice == "3":
                remove_unisons = not remove_unisons
                print(f"  Remove unisons is now: {'Yes' if remove_unisons else 'No'}")
            elif choice == "4":
                remove_redundant_pitch_classes = not remove_redundant_pitch_classes
                print(f"  Remove redundant pitch classes is now: {'Yes' if remove_redundant_pitch_classes else 'No'}")
            elif choice == "5":
                if quantize:
                    quantize = None
                    print("  Quantize is now: Off")
                else:
                    q = prompt("  Quantize grid (" + ", ".join(QUANTIZE_CHOICES) + ")", "sixteenth").strip().lower()
                    quantize = q if q in QUANTIZE_CHOICES else None
                    print(f"  Quantize is now: {quantize or 'Off'}")
            elif choice == "6":
                if add_text:
                    add_text = None
                    text_pitch = None
                    text_offset = None
                    print("  Add text is now: Off")
                else:
                    add_text = prompt("  Text to add (e.g. 'con fuoco', 'la', '1')", "con fuoco").strip() or "con fuoco"
                    print("  Types: " + ", ".join(TEXT_TYPES))
                    tt = prompt("  Text type", text_type).strip().lower()
                    if tt in TEXT_TYPES:
                        text_type = tt
                    text_pitch = prompt_int("  Only at MIDI pitch (blank = all notes)", None)
                    text_offset = prompt_float("  Only at offset in quarter notes (blank = all)", None)
                    print(f"  Add text is now: '{add_text}' (type={text_type})")
            elif choice == "7":
                auto_number = not auto_number
                if auto_number:
                    print("  Mode: 'string' = string numbers 6–1, 'finger' = 0=open, 1–4 fretted")
                    m = prompt("  Auto-number mode", auto_number_mode).strip().lower()
                    if m in AUTO_NUMBER_MODES:
                        auto_number_mode = m
                    print(f"  Auto-number is now: Yes (mode={auto_number_mode})")
                else:
                    print("  Auto-number is now: No")
            elif choice == "8":
                print()
                print("Processing...")
                try:
                    manipulate_musicxml(
                        input_path=os.path.abspath(input_path),
                        output_path=os.path.abspath(output_path),
                        min_pitch=min_pitch,
                        merge_parts_flag=merge_parts,
                        remove_unisons_flag=remove_unisons,
                        remove_redundant_pitch_classes_flag=remove_redundant_pitch_classes,
                        quantize=quantize,
                        add_text=add_text,
                        text_type=text_type,
                        text_pitch=text_pitch,
                        text_offset=text_offset,
                        auto_number=auto_number,
                        auto_number_mode=auto_number_mode,
                    )
                    print(f"[+] Processed MusicXML saved to: {output_path}")
                except Exception as e:
                    print(f"[!] Error: {e}")
                return


def run_cli() -> None:
    parser = argparse.ArgumentParser(
        description="MusicXML Manipulator - Merge parts, lift pitch, remove unisons, remove redundant pitch classes, quantize, add text, auto-number.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--input", "-i", required=True, help="Input MusicXML file path")
    parser.add_argument("--output", "-o", required=True, help="Output MusicXML file path")
    parser.add_argument(
        "--transpose",
        type=int,
        default=0,
        help="Chromatic transpose in half steps (−12…+12), e.g. -3 for G minor → E minor",
    )
    parser.add_argument("--min-pitch", type=int, default=None, help="Min MIDI pitch; notes below raised by octaves (e.g. 40 = E2)")
    parser.add_argument(
        "--max-pitch",
        type=int,
        default=None,
        help="Max MIDI pitch; notes above lowered by octaves (e.g. 79 = G5 acoustic cap)",
    )
    parser.add_argument("--merge-parts", action="store_true", help="Merge all parts into one")
    parser.add_argument("--remove-unisons", action="store_true", help="Remove unison duplicates")
    parser.add_argument("--remove-redundant-pitch-classes", action="store_true", help="Remove redundant note names in chords")
    parser.add_argument("--quantize", type=str, choices=list(GRID_MAP.keys()), default=None, help="Quantize to grid")
    parser.add_argument("--add-text", type=str, default=None, help="Add text to notes")
    parser.add_argument("--text-type", type=str, choices=TEXT_TYPES, default="expression", help="lyric, expression, fingering, articulation")
    parser.add_argument("--text-pitch", type=int, default=None, help="Only add text to this MIDI pitch")
    parser.add_argument("--text-offset", type=float, default=None, help="Only add text at this offset (quarter notes)")
    parser.add_argument("--auto-number", action="store_true", help="Add guitar string/finger labels")
    parser.add_argument("--auto-number-mode", type=str, choices=AUTO_NUMBER_MODES, default="string", help="string or finger")
    args = parser.parse_args()
    input_path = strip_path(os.path.abspath(args.input))
    output_path = strip_path(os.path.abspath(args.output))
    manipulate_musicxml(
        input_path=input_path,
        output_path=output_path,
        min_pitch=args.min_pitch,
        max_pitch=args.max_pitch,
        merge_parts_flag=args.merge_parts,
        remove_unisons_flag=args.remove_unisons,
        remove_redundant_pitch_classes_flag=args.remove_redundant_pitch_classes,
        quantize=args.quantize,
        add_text=args.add_text,
        text_type=args.text_type,
        text_pitch=args.text_pitch,
        text_offset=args.text_offset,
        auto_number=args.auto_number,
        auto_number_mode=args.auto_number_mode,
        transpose_semitones=max(-12, min(12, int(args.transpose or 0))),
    )
    print(f"[+] Processed MusicXML saved to: {output_path}")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        run_cli()
    else:
        main_menu()
