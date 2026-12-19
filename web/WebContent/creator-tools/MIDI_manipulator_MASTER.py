import argparse
import math
import os
import random
from typing import Dict, List, Tuple, Set, Optional

from mido import MidiFile, MidiTrack, Message, MetaMessage, merge_tracks


def _ticks_per_measure(ticks_per_beat: int, numerator: int, denominator: int) -> int:
    """MIDI quarter = ticks_per_beat; notated time sig nn/dd → length of one bar in ticks."""
    if denominator <= 0:
        denominator = 4
    return max(1, int(round(ticks_per_beat * numerator * 4 / denominator)))


def _collect_time_signatures(abs_events: List[Tuple[int, Message]]) -> List[Tuple[int, int, int]]:
    """Sorted (tick, numerator, denominator) from time_signature meta; default 4/4 at 0."""
    sigs: List[Tuple[int, int, int]] = []
    for t, m in abs_events:
        if m.type == "time_signature":
            sigs.append((t, int(m.numerator), int(m.denominator)))
    sigs.sort(key=lambda x: x[0])
    if not sigs or sigs[0][0] > 0:
        sigs.insert(0, (0, 4, 4))
    return sigs


def _time_sig_at(sigs: List[Tuple[int, int, int]], tick: int) -> Tuple[int, int]:
    cur = (4, 4)
    for t, nn, dd in sigs:
        if t <= tick:
            cur = (nn, dd)
    return cur


def _build_measure_ranges(
    ticks_per_beat: int,
    end_tick: int,
    sigs: List[Tuple[int, int, int]],
) -> List[Tuple[int, int]]:
    """List of [start, end) measure boundaries in original tick space, through end_tick."""
    ranges: List[Tuple[int, int]] = []
    cur = 0
    guard = 0
    max_measures = max(1, end_tick + 1) * 4  # avoid infinite loop if ml broken
    while cur < end_tick and guard < max_measures:
        nn, dd = _time_sig_at(sigs, cur)
        ml = _ticks_per_measure(ticks_per_beat, nn, dd)
        nxt = cur + ml
        ranges.append((cur, nxt))
        cur = nxt
        guard += 1
    return ranges


def _four_bar_rubato_map_tick_float(
    old_tick: float,
    measure_ranges: List[Tuple[int, int]],
    slow_factor: float,
) -> float:
    """
    Piecewise linear map: measures with index ≡ 0 or 3 (mod 4) stretch by slow_factor;
    others keep factor 1. Bar 1,4,5,8,9,… slower; bars 2–3, 6–7,… nominal.
    """
    if not measure_ranges:
        return old_tick

    prefix: List[float] = [0.0]
    for i, (start, end) in enumerate(measure_ranges):
        length = end - start
        s = slow_factor if (i % 4) in (0, 3) else 1.0
        prefix.append(prefix[-1] + length * s)

    for i, (start, end) in enumerate(measure_ranges):
        if old_tick < end:
            s = slow_factor if (i % 4) in (0, 3) else 1.0
            return prefix[i] + (old_tick - start) * s

    i = len(measure_ranges) - 1
    start, end = measure_ranges[i]
    s = slow_factor if (i % 4) in (0, 3) else 1.0
    return prefix[i] + (old_tick - start) * s


def _bpm_to_tempo(bpm: float) -> int:
    """Microseconds per quarter note, which is what a MIDI set_tempo event stores."""
    return int(round(60_000_000 / float(bpm)))


def _tempo_to_bpm(tempo: int) -> float:
    if not tempo:
        return 120.0
    return 60_000_000 / float(tempo)


def _first_file_bpm(mid: MidiFile) -> Optional[float]:
    for track in mid.tracks:
        for msg in track:
            if msg.type == "set_tempo":
                return _tempo_to_bpm(int(msg.tempo))
    return None


def _abs_events(track: MidiTrack) -> List[Tuple[int, Message]]:
    events: List[Tuple[int, Message]] = []
    current = 0
    for msg in track:
        current += msg.time
        events.append((current, msg))
    return events


def _events_to_track(events: List[Tuple[int, Message]]) -> MidiTrack:
    """Tempo events at a shared tick go before notes, so the new BPM is already in force."""
    def _rank(msg: Message) -> int:
        if msg.type == "set_tempo":
            return 0
        if msg.type == "control_change":
            return 1
        return 2

    ordered = sorted(events, key=lambda item: (item[0], _rank(item[1]), id(item[1])))
    track = MidiTrack()
    prev = 0
    for tick, msg in ordered:
        when = int(tick)
        if when < prev:
            when = prev
        track.append(msg.copy(time=when - prev))
        prev = when
    return track


def four_bar_rubato_midi(
    mid: MidiFile,
    slow_bpm_delta: float = 8.0,
    reference_bpm: Optional[float] = None,
) -> MidiFile:
    """Write a repeating tempo map. Bars 1 and 4 of each group are slower.

    2026-11-01: the first version only stretched ticks and left the tempo lane
    alone, so a 100 BPM file stayed a flat 100 in the DAW. This writes real
    set_tempo events. Note positions stay on the bar grid. One tempo map for
    the whole file. ``reference_bpm`` overrides the song; otherwise the first
    tempo already in the file is the nominal BPM.
    """
    if slow_bpm_delta <= 0:
        raise ValueError("slow_bpm_delta must be > 0")
    nominal = float(reference_bpm) if reference_bpm else (_first_file_bpm(mid) or 120.0)
    if slow_bpm_delta >= nominal - 1:
        raise ValueError("slow_bpm_delta must be less than the song tempo minus 1")
    slow = nominal - float(slow_bpm_delta)

    all_events: List[Tuple[int, Message]] = []
    for track in mid.tracks:
        all_events.extend(_abs_events(track))
    if not all_events:
        return mid
    max_tick = max(tick for tick, _ in all_events)
    sigs = _collect_time_signatures(all_events)
    measures = _build_measure_ranges(mid.ticks_per_beat, max_tick + 1, sigs)
    if not measures:
        return mid

    tempo_events = []
    for index, (start, _end) in enumerate(measures):
        bpm = slow if (index % 4) in (0, 3) else nominal
        tempo_events.append((start, MetaMessage("set_tempo", tempo=_bpm_to_tempo(bpm), time=0)))

    # The map belongs on one track. Every old set_tempo is removed so a second
    # track cannot hold the file at the original flat BPM.
    home = 0
    for index, track in enumerate(mid.tracks):
        if any(msg.type == "set_tempo" for msg in track):
            home = index
            break
    for index, track in enumerate(mid.tracks):
        kept = [(tick, msg) for tick, msg in _abs_events(track) if msg.type != "set_tempo"]
        if index == home:
            kept.extend(tempo_events)
        mid.tracks[index] = _events_to_track(kept)
    print(
        f"[rubato] Tempo lane written from the song tempo {nominal:.1f} BPM. "
        f"Bars 1 and 4 of each group are {slow:.1f} BPM. "
        f"Bars 2 and 3 stay {nominal:.1f}. {len(measures)} bars."
    )
    return mid


def four_bar_rubato_track(
    track: MidiTrack,
    ticks_per_beat: int,
    slow_bpm_delta: float = 8.0,
    reference_bpm: Optional[float] = None,
) -> MidiTrack:
    """Same tempo-lane rubato for a caller that still passes one track."""
    holder = MidiFile(ticks_per_beat=ticks_per_beat)
    holder.tracks.append(track)
    four_bar_rubato_midi(holder, slow_bpm_delta=slow_bpm_delta, reference_bpm=reference_bpm)
    return holder.tracks[0]


def set_constant_bpm_midi(mid: MidiFile, bpm: float) -> MidiFile:
    """Replace the tempo lane with one flat BPM for the whole file."""
    target = float(bpm)
    if target < 20.0 or target > 400.0:
        raise ValueError("BPM must be between 20 and 400")
    home = 0
    for index, track in enumerate(mid.tracks):
        if any(msg.type == "set_tempo" for msg in track):
            home = index
            break
    tempo_msg = MetaMessage("set_tempo", tempo=_bpm_to_tempo(target), time=0)
    for index, track in enumerate(mid.tracks):
        kept = [(tick, msg) for tick, msg in _abs_events(track) if msg.type != "set_tempo"]
        if index == home:
            kept.append((0, tempo_msg))
        mid.tracks[index] = _events_to_track(kept)
    print(f"[tempo] Constant tempo lane set to {target:.1f} BPM.")
    return mid


# Max BPM swing around the current tempo lane (audible but still gentle).
HUMANIZE_TEMPO_BPM = {
    "tighter": 1.25,
    "hundredtwentyeighth": 2.0,
    "sixtyfourth": 3.0,
    "thirtysecond": 4.5,
}


def _tempo_points(mid: MidiFile) -> List[Tuple[int, float]]:
    points: List[Tuple[int, float]] = []
    for track in mid.tracks:
        for tick, msg in _abs_events(track):
            if msg.type == "set_tempo":
                points.append((tick, _tempo_to_bpm(int(msg.tempo))))
    points.sort(key=lambda item: item[0])
    if not points:
        return [(0, _first_file_bpm(mid) or 120.0)]
    if points[0][0] > 0:
        points.insert(0, (0, points[0][1]))
    return points


def _bpm_at_tick(points: List[Tuple[int, float]], tick: int) -> float:
    cur = points[0][1]
    for when, bpm in points:
        if when <= tick:
            cur = bpm
        else:
            break
    return cur


def humanize_tempo_midi(
    mid: MidiFile,
    amount: str = "tighter",
    chaos: float = 0.55,
    seed: int = 1,
) -> MidiFile:
    """Write a subtle wandering BPM lane with real set_tempo events.

    Notes stay on the grid; playback speed breathes. Works on top of an existing
    tempo map (including 4-bar rubato). MIDI players and DAWs remember these
    tempo changes for the whole file.
    """
    key = (amount or "tighter").strip().lower()
    if key not in HUMANIZE_TEMPO_BPM:
        raise ValueError(f"Invalid humanize tempo amount: {amount}. Use: {list(HUMANIZE_TEMPO_BPM)}")
    strength = max(0.0, float(chaos))
    if strength <= 0:
        return mid
    amp = float(HUMANIZE_TEMPO_BPM[key]) * strength
    if amp <= 0:
        return mid

    all_events: List[Tuple[int, Message]] = []
    for track in mid.tracks:
        all_events.extend(_abs_events(track))
    if not all_events:
        return mid
    max_tick = max(tick for tick, _ in all_events)
    sigs = _collect_time_signatures(all_events)
    measures = _build_measure_ranges(mid.ticks_per_beat, max_tick + 1, sigs)
    if not measures:
        return mid

    base_points = _tempo_points(mid)
    rng = random.Random(seed)
    step = max(1, mid.ticks_per_beat // 2)  # every eighth note of time
    sample_ticks = list(range(measures[0][0], measures[-1][1], step))
    if not sample_ticks or sample_ticks[-1] < measures[-1][1] - 1:
        sample_ticks.append(measures[-1][1] - 1)

    tempo_events: List[Tuple[int, Message]] = []
    previous = None
    seen_low = 1e9
    seen_high = 0.0
    for tick in sample_ticks:
        base = _bpm_at_tick(base_points, tick)
        wave = math.sin(2 * math.pi * _four_bar_position(tick, measures))
        jitter = rng.triangular(-1.0, 1.0, 0.0)
        bpm = base + amp * (0.65 * wave + 0.35 * jitter)
        bpm = max(20.0, min(400.0, bpm))
        rounded = round(bpm, 2)
        if previous is not None and abs(rounded - previous) < 0.05:
            continue
        previous = rounded
        seen_low = min(seen_low, rounded)
        seen_high = max(seen_high, rounded)
        tempo_events.append((tick, MetaMessage("set_tempo", tempo=_bpm_to_tempo(rounded), time=0)))

    if not tempo_events:
        return mid

    home = 0
    for index, track in enumerate(mid.tracks):
        if any(msg.type == "set_tempo" for msg in track):
            home = index
            break
    for index, track in enumerate(mid.tracks):
        kept = [(tick, msg) for tick, msg in _abs_events(track) if msg.type != "set_tempo"]
        if index == home:
            kept.extend(tempo_events)
        mid.tracks[index] = _events_to_track(kept)
    print(
        f"[tempo-humanize] BPM lane {seen_low:.2f}–{seen_high:.2f} "
        f"(±{amp:.2f} around the song tempo, chaos {strength:.2f}). "
        f"{len(tempo_events)} set_tempo events."
    )
    return mid


# Performance controllers only. Volume is CC 7 and is left to Sibelius.
# Note velocity is not a controller and is not touched.
CC_MODULATION = 1
CC_EXPRESSION = 11
CC_CENTER = 64
CC_CLAMP_LOW = 48
CC_CLAMP_HIGH = 80


def _clamp_cc(value: float) -> int:
    return max(CC_CLAMP_LOW, min(CC_CLAMP_HIGH, int(round(value))))


def _four_bar_position(tick: int, measures: List[Tuple[int, int]]) -> float:
    """0 at the start of a 4-bar group, 1 at the start of the next group."""
    index = 0
    for i, (start, end) in enumerate(measures):
        if tick < end:
            index = i
            break
    else:
        index = len(measures) - 1
    group = index // 4
    origin = measures[group * 4][0]
    period = 0
    for k in range(4):
        idx = group * 4 + k
        if idx < len(measures):
            period += measures[idx][1] - measures[idx][0]
        else:
            last_start, last_end = measures[-1]
            period += last_end - last_start
    if period <= 0:
        return 0.0
    return (tick - origin) / float(period)


def _cc_jobs(controls: Optional[List[int]], amplitude: float) -> List[Tuple[int, float]]:
    """Default is expression plus a slightly smaller modulation. Any other list uses one amplitude."""
    if controls is None:
        chosen = [CC_EXPRESSION, CC_MODULATION]
    else:
        chosen = []
        for control in controls:
            number = int(control)
            if number < 0 or number > 127:
                raise ValueError(f"MIDI CC must be from 0 to 127, got {number}.")
            if number not in chosen:
                chosen.append(number)
    jobs = []
    for number in chosen:
        amp = amplitude * 0.8 if number == CC_MODULATION and CC_EXPRESSION in chosen else amplitude
        jobs.append((number, amp))
    return jobs


def _cc_name(control: int) -> str:
    names = {CC_MODULATION: "modulation", CC_EXPRESSION: "expression", 7: "volume"}
    if control in names:
        return f"{names[control]} (CC {control})"
    return f"CC {control}"


def humanize_performance_cc(
    mid: MidiFile,
    amplitude: float = 10.0,
    chaos: float = 0.35,
    seed: int = 1,
    controls: Optional[List[int]] = None,
) -> MidiFile:
    """Write a mild 4-bar wave around the middle of the chosen controllers.

    2026-11-01: one rise and one fall every four bars, centered on 64. Chaos
    multiplies that rise and fall by a random amount near 1, so the shape
    stays and the exact number wobbles. Values are held inside 48–80.
    With no list, this writes expression (CC 11) and modulation (CC 1).
    Note velocity is never changed. Drum channel 10 is skipped.
    The same file and seed produce the same lane.
    """
    if amplitude <= 0:
        raise ValueError("amplitude must be > 0")
    if chaos < 0:
        raise ValueError("chaos must be >= 0")
    jobs = _cc_jobs(controls, amplitude)
    if not jobs:
        return mid

    all_events: List[Tuple[int, Message]] = []
    for track in mid.tracks:
        all_events.extend(_abs_events(track))
    if not all_events:
        return mid
    max_tick = max(tick for tick, _ in all_events)
    sigs = _collect_time_signatures(all_events)
    measures = _build_measure_ranges(mid.ticks_per_beat, max_tick + 1, sigs)
    if not measures:
        return mid

    channels: List[int] = []
    home_track = {}
    for index, track in enumerate(mid.tracks):
        for msg in track:
            if msg.type == "note_on" and msg.velocity > 0:
                channel = int(getattr(msg, "channel", 0))
                if channel == 9 or channel in home_track:
                    continue
                home_track[channel] = index
                channels.append(channel)
    if not channels:
        print("[cc] No melodic notes, so the chosen controllers were left alone.")
        return mid

    step = max(1, mid.ticks_per_beat // 2)
    end_tick = measures[-1][1]
    sample_ticks = list(range(measures[0][0], end_tick, step))
    rng = random.Random(seed)
    written = []
    seen_low = 127
    seen_high = 0
    for channel in channels:
        for control, amp in jobs:
            previous = None
            for tick in sample_ticks:
                wave = math.sin(2 * math.pi * _four_bar_position(tick, measures))
                multiplier = 1.0 + chaos * (rng.random() * 2.0 - 1.0)
                value = _clamp_cc(CC_CENTER + amp * wave * multiplier)
                if value == previous:
                    continue
                previous = value
                seen_low = min(seen_low, value)
                seen_high = max(seen_high, value)
                written.append((
                    channel,
                    tick,
                    Message("control_change", channel=channel, control=control, value=value, time=0),
                ))

    targets = set(channels)
    managed = {control for control, _amp in jobs}
    for index, track in enumerate(mid.tracks):
        kept = []
        for tick, msg in _abs_events(track):
            if (
                msg.type == "control_change"
                and msg.control in managed
                and int(getattr(msg, "channel", 0)) in targets
            ):
                continue
            kept.append((tick, msg))
        for channel, tick, msg in written:
            if home_track[channel] == index:
                kept.append((tick, msg))
        mid.tracks[index] = _events_to_track(kept)

    names = ", ".join(_cc_name(control) for control, _amp in jobs)
    untouched = "Note velocity was not changed."
    if 7 not in managed:
        untouched = "Volume and note velocity were not changed."
    print(
        f"[cc] {names} on {len(channels)} channel(s). "
        f"4-bar wave around {CC_CENTER}, chaos {chaos:.2f}, values {seen_low}–{seen_high}. "
        f"{untouched}"
    )
    return mid


# Standard six-string guitar tuning (string number, open-string MIDI pitch)
GUITAR_STRINGS: List[Tuple[int, int]] = [
    (6, 40),  # E2
    (5, 45),  # A2
    (4, 50),  # D3
    (3, 55),  # G3
    (2, 59),  # B3
    (1, 64),  # E4
]


def merge_all_tracks(mid: MidiFile) -> MidiFile:
    """
    Merge all tracks in a MIDI file into a single track.
    Meta events (tempo, time signature, etc.) are preserved in order.
    """
    merged = MidiFile(ticks_per_beat=mid.ticks_per_beat)
    merged_track = merge_tracks(mid.tracks)
    merged.tracks.append(merged_track)
    return merged


def lift_notes_below_pitch(track: MidiTrack, min_pitch: int) -> MidiTrack:
    """
    Raise any note_on/note_off note numbers below min_pitch by octaves (12 semitones)
    until they are >= min_pitch.
    """
    new_track = MidiTrack()
    for msg in track:
        if msg.type in ("note_on", "note_off"):
            note = msg.note
            while note < min_pitch:
                note += 12
                if note > 127:
                    note = 127
                    break
            new_msg = msg.copy(note=note)
            new_track.append(new_msg)
        else:
            new_track.append(msg.copy())
    return new_track


# G5 = MIDI 79. Above that is past ~fret 15 on high E for acoustic writing.
G5_MIDI = 79


def drop_notes_above_pitch(track: MidiTrack, max_pitch: int = G5_MIDI) -> MidiTrack:
    """
    Lower any note_on/note_off note numbers above max_pitch by octaves until
    they are <= max_pitch. Default max_pitch is G5 (79).
    """
    new_track = MidiTrack()
    for msg in track:
        if msg.type in ("note_on", "note_off"):
            note = msg.note
            while note > max_pitch:
                note -= 12
                if note < 0:
                    note = 0
                    break
            new_track.append(msg.copy(note=note))
        else:
            new_track.append(msg.copy())
    return new_track


def remove_unison_notes(track: MidiTrack) -> MidiTrack:
    """
    Remove duplicate unison note_on events (same abs_time, channel, note).
    We keep the first note_on and drop subsequent duplicates; note_off messages
    are left as-is, which is harmless when they coincide in time.
    """
    # Convert to absolute time events
    abs_events: List[Tuple[int, Message]] = []
    current_time = 0
    for msg in track:
        current_time += msg.time
        abs_events.append((current_time, msg))

    seen_note_ons: Set[Tuple[int, int, int]] = set()  # (abs_time_ticks, channel, note)
    kept_events: List[Tuple[int, Message]] = []

    for abs_time, msg in abs_events:
        if msg.type == "note_on" and msg.velocity > 0:
            chan = getattr(msg, "channel", 0)
            key = (abs_time, chan, msg.note)
            if key in seen_note_ons:
                # Skip duplicate unison note
                continue
            seen_note_ons.add(key)
            kept_events.append((abs_time, msg))
        else:
            kept_events.append((abs_time, msg))

    # Rebuild track with delta times
    new_track = MidiTrack()
    prev_time = 0
    for abs_time, msg in kept_events:
        delta = abs_time - prev_time
        prev_time = abs_time
        new_msg = msg.copy(time=delta)
        new_track.append(new_msg)

    return new_track


def remove_redundant_pitch_classes(track: MidiTrack, time_window_ticks: int = 10) -> MidiTrack:
    """
    Remove redundant note names in chords (same pitch class in different octaves).
    For example, if a chord has Bb3 and Bb4 at the same time, keep only one.
    Also removes corresponding note_off events for removed notes.
    
    time_window_ticks: Notes within this many ticks are considered simultaneous (default 10)
    """
    # Convert to absolute time events
    abs_events: List[Tuple[int, Message]] = []
    current_time = 0
    for msg in track:
        current_time += msg.time
        abs_events.append((current_time, msg))
    
    # Track which notes to remove (by MIDI note number)
    notes_to_remove: Set[int] = set()
    
    # First pass: identify redundant pitch classes in simultaneous chords
    i = 0
    while i < len(abs_events):
        abs_time, msg = abs_events[i]
        
        # If it's a note_on event, check for simultaneous notes
        if msg.type == "note_on" and msg.velocity > 0:
            # Find all notes in the same time window
            simultaneous_notes: List[Tuple[int, Message]] = [(abs_time, msg)]
            j = i + 1
            
            # Collect all notes within the time window
            while j < len(abs_events):
                next_time, next_msg = abs_events[j]
                if next_msg.type == "note_on" and next_msg.velocity > 0:
                    if next_time - abs_time <= time_window_ticks:
                        simultaneous_notes.append((next_time, next_msg))
                        j += 1
                    else:
                        break
                else:
                    j += 1
            
            # Group by pitch class (note name modulo 12)
            # Keep only one note per pitch class (prefer the first one encountered)
            seen_pitch_classes: Set[int] = set()
            for note_time, note_msg in simultaneous_notes:
                pitch_class = note_msg.note % 12  # 0-11 (C, C#, D, D#, E, F, F#, G, G#, A, A#, B)
                
                if pitch_class not in seen_pitch_classes:
                    # First occurrence of this pitch class - keep it
                    seen_pitch_classes.add(pitch_class)
                else:
                    # Duplicate pitch class - mark for removal
                    notes_to_remove.add(note_msg.note)
            
            # Move past all simultaneous notes we just processed
            i = j
        else:
            i += 1
    
    # Second pass: filter out removed notes (both note_on and note_off)
    kept_events: List[Tuple[int, Message]] = []
    for abs_time, msg in abs_events:
        if msg.type in ("note_on", "note_off"):
            # Check if this note should be removed
            if msg.note not in notes_to_remove:
                kept_events.append((abs_time, msg))
            # Otherwise, skip it (removed)
        else:
            # Non-note event - keep as-is
            kept_events.append((abs_time, msg))
    
    # Rebuild track with delta times (sort so delta is never negative)
    kept_events.sort(key=lambda x: (x[0], id(x[1])))
    new_track = MidiTrack()
    prev_time = 0
    for abs_time, msg in kept_events:
        delta = abs_time - prev_time
        if delta < 0:
            delta = 0
        prev_time = abs_time
        new_msg = msg.copy(time=delta)
        new_track.append(new_msg)
    
    return new_track


def compute_guitar_string_and_finger(midi_pitch: int) -> Optional[Tuple[int, int]]:
    """
    Map a MIDI pitch to (string_number, finger_number) for first-position guitar fingering.
    Finger numbers: 0=open, 1=index, 2=middle, 3=ring, 4=pinky.
    Only handles notes within four semitones of each open string.
    When more than one string fits, prefer the lowest fret (open string first).
    """
    best: Optional[Tuple[int, int]] = None
    for string_num, open_pitch in GUITAR_STRINGS:
        delta = midi_pitch - open_pitch
        if 0 <= delta <= 4:
            if best is None or delta < best[1] or (delta == best[1] and string_num < best[0]):
                best = (string_num, delta)
    return best


def annotate_finger_numbers(track: MidiTrack) -> MidiTrack:
    """
    Insert lyric meta events containing guitar finger numbers next to note_on events.
    """
    new_track = MidiTrack()
    for msg in track:
        if msg.type == "note_on" and msg.velocity > 0:
            result = compute_guitar_string_and_finger(msg.note)
            if result is not None:
                _, finger = result
                lyric_msg = MetaMessage("lyrics", text=str(finger), time=msg.time)
                new_track.append(lyric_msg)
                new_track.append(msg.copy(time=0))
                continue
        new_track.append(msg.copy())
    return new_track


# Max onset slip as a fraction of a quarter note. "tighter" is a bit faster than a 128th.
HUMANIZE_TIMING_DIVISORS = {
    "tighter": 128,                # ~1/128 beat — micro slip
    "hundredtwentyeighth": 96,     # between a 128th and a bit looser
    "sixtyfourth": 64,             # ~half a 64th in practice
    "thirtysecond": 32,            # up toward a 128th–64th feel, not a full 32nd
}


def humanize_timing_track(
    track: MidiTrack,
    ticks_per_beat: int,
    amount: str = "tighter",
    chaos: float = 0.4,
    seed: int = 1,
) -> MidiTrack:
    """Opposite of quantize: slip each attack early/late by a small random amount.

    Note lengths stay the same (start and end move together). Notes that share an
    onset on the same channel (chords) get the same slip so they stay together.
    `amount` sets the max window; `chaos` scales how much of that window is used
    (0 = off, 1 = full window, up to ~1.5 for a wilder feel). Slips use a
    triangular distribution centered on 0 so most notes barely move.
    """
    key = (amount or "tighter").strip().lower()
    if key not in HUMANIZE_TIMING_DIVISORS:
        raise ValueError(
            f"Invalid humanize timing amount: {amount}. Use: {list(HUMANIZE_TIMING_DIVISORS)}"
        )
    strength = max(0.0, float(chaos))
    if strength <= 0:
        return track
    base = max(1, int(ticks_per_beat) // HUMANIZE_TIMING_DIVISORS[key])
    max_offset = max(1, int(round(base * strength)))
    rng = random.Random(seed)

    abs_events: List[Tuple[int, Message]] = []
    t = 0
    for msg in track:
        t += msg.time
        abs_events.append((t, msg))

    pending: Dict[Tuple[int, int], List[Tuple[int, int]]] = {}
    notes: List[Tuple[int, int, int, int, int]] = []  # start, end, note, vel, ch
    for abs_time, msg in abs_events:
        if msg.type == "note_on" and msg.velocity > 0:
            ch = int(getattr(msg, "channel", 0))
            pending.setdefault((ch, msg.note), []).append((abs_time, int(msg.velocity)))
        elif msg.type == "note_off" or (msg.type == "note_on" and msg.velocity == 0):
            ch = int(getattr(msg, "channel", 0))
            stack = pending.get((ch, msg.note))
            if stack:
                start, vel = stack.pop(0)
                notes.append((start, abs_time, int(msg.note), vel, ch))

    if not notes:
        return track

    notes.sort(key=lambda n: (n[0], n[4], n[2]))
    # One random slip per (channel, original onset).
    onset_shift: Dict[Tuple[int, int], int] = {}
    shifted: List[Tuple[int, int, int, int, int]] = []
    for start, end, pitch, vel, ch in notes:
        key_onset = (ch, start)
        if key_onset not in onset_shift:
            onset_shift[key_onset] = int(round(rng.triangular(-max_offset, max_offset, 0)))
        slip = onset_shift[key_onset]
        dur = max(1, end - start)
        new_start = max(0, start + slip)
        new_end = new_start + dur
        shifted.append((new_start, new_end, pitch, vel, ch))

    other_events = [
        (abs_time, msg)
        for abs_time, msg in abs_events
        if msg.type not in ("note_on", "note_off")
    ]
    rebuilt: List[Tuple[int, Message]] = list(other_events)
    for start, end, pitch, vel, ch in shifted:
        rebuilt.append((start, Message("note_on", channel=ch, note=pitch, velocity=vel, time=0)))
        rebuilt.append((end, Message("note_off", channel=ch, note=pitch, velocity=0, time=0)))
    rebuilt.sort(key=lambda item: (item[0], 0 if item[1].type == "note_off" else 1, id(item[1])))

    new_track = MidiTrack()
    prev = 0
    for abs_time, msg in rebuilt:
        delta = max(0, int(abs_time) - prev)
        prev = int(abs_time)
        new_track.append(msg.copy(time=delta))
    return new_track


# Spacing between notes in a rolled chord, as a fraction of a quarter note.
ROLL_CHORD_DIVISORS = {
    "sixtyfourth": 16,       # fairly quick roll
    "thirtysecond": 8,       # default — classic piano roll feel
    "sixteenth": 4,          # slower / more dramatic
}


def roll_chords_track(
    track: MidiTrack,
    ticks_per_beat: int,
    spacing: str = "thirtysecond",
    direction: str = "up",
    min_notes: int = 2,
    chaos: float = 0.55,
    probability: float = 0.55,
    seed: int = 1,
) -> MidiTrack:
    """Spread simultaneous chord attacks into a roll that finishes on the beat.

    The last note of the roll keeps the original onset (the target beat). Earlier
    notes start sooner so the roll anticipates that beat. Note-offs stay put, so
    early notes ring through the arrival. Drum channel 10 is skipped.

    ``probability`` scales overall how often rolls happen (0–1). Larger stacks
    get a higher dice chance than dyads. ``chaos`` varies roll speed and adds
    tiny per-note timing wobble.
    """
    key = (spacing or "thirtysecond").strip().lower()
    if key not in ROLL_CHORD_DIVISORS:
        raise ValueError(f"Invalid roll spacing: {spacing}. Use: {list(ROLL_CHORD_DIVISORS)}")
    base_step = max(1, int(ticks_per_beat) // ROLL_CHORD_DIVISORS[key])
    go_up = (direction or "up").strip().lower() != "down"
    rng = random.Random(seed)
    strength = max(0.0, min(1.5, float(chaos)))
    base_chance = max(0.0, min(1.0, float(probability)))

    def _chance_for_size(n_notes: int) -> float:
        # Small harmonies rarely roll; big ones usually do.
        if n_notes <= 1:
            return 0.0
        if n_notes == 2:
            weight = 0.4
        elif n_notes == 3:
            weight = 0.75
        elif n_notes == 4:
            weight = 1.1
        else:
            weight = min(1.7, 1.25 + 0.1 * (n_notes - 5))
        return max(0.0, min(0.98, base_chance * weight))

    abs_events: List[Tuple[int, Message]] = []
    t = 0
    for msg in track:
        t += msg.time
        abs_events.append((t, msg))

    pending: Dict[Tuple[int, int], List[Tuple[int, int]]] = {}
    notes: List[Tuple[int, int, int, int, int]] = []  # start, end, pitch, vel, ch
    for abs_time, msg in abs_events:
        if msg.type == "note_on" and msg.velocity > 0:
            ch = int(getattr(msg, "channel", 0))
            pending.setdefault((ch, msg.note), []).append((abs_time, int(msg.velocity)))
        elif msg.type == "note_off" or (msg.type == "note_on" and msg.velocity == 0):
            ch = int(getattr(msg, "channel", 0))
            stack = pending.get((ch, msg.note))
            if stack:
                start, vel = stack.pop(0)
                notes.append((start, abs_time, int(msg.note), vel, ch))

    if not notes:
        return track

    # Group by (channel, onset). Skip drums / singles.
    groups: Dict[Tuple[int, int], List[Tuple[int, int, int, int, int]]] = {}
    for note in notes:
        start, _end, _pitch, _vel, ch = note
        if ch == 9:
            continue
        groups.setdefault((ch, start), []).append(note)

    rolled: List[Tuple[int, int, int, int, int]] = []
    rolled_keys = set()
    candidates = 0
    rolled_count = 0
    skipped = 0
    for (ch, onset), group in groups.items():
        if len(group) < min_notes:
            continue
        candidates += 1
        n = len(group)
        chord_chance = _chance_for_size(n)
        # Dice roll: dyads often stay solid; big stacks usually roll.
        if rng.random() > chord_chance:
            skipped += 1
            continue

        ordered = sorted(group, key=lambda n: n[2], reverse=not go_up)
        # Per-chord speed: chaos stretches/squashes the gap between notes.
        speed_mul = 1.0
        if strength > 0:
            # ~0.7x–1.4x around the chosen spacing; more chaos → wider range.
            lo = max(0.55, 1.0 - 0.45 * strength)
            hi = 1.0 + 0.55 * strength
            speed_mul = rng.triangular(lo, hi, 1.0)
        step = max(1, int(round(base_step * speed_mul)))
        needed = (n - 1) * step
        use_step = step
        # Prefer anticipating the beat (last note on the original onset).
        # Shrink the step if runway is short; only fall forward when onset is 0.
        if onset >= needed:
            anticipate = True
        elif onset > 0 and n > 1:
            use_step = max(1, onset // (n - 1))
            anticipate = True
        else:
            anticipate = False
        for i, (start, end, pitch, vel, channel) in enumerate(ordered):
            jitter = 0
            if strength > 0 and n > 1:
                # Last note stays closer to the beat; earlier notes wobble more.
                slots_before_end = n - 1 - i if anticipate else i
                wobble = use_step * (0.15 + 0.35 * strength) * (0.35 + 0.65 * (slots_before_end / max(1, n - 1)))
                jitter = int(round(rng.triangular(-wobble, wobble, 0)))
            if anticipate:
                # Last note lands on the beat; earlier notes lead into it.
                slots_before_end = n - 1 - i
                new_start = max(0, onset - slots_before_end * use_step + jitter)
                if i == n - 1:
                    new_start = onset  # keep the target beat honest
            else:
                # Forward roll: first note on the beat, the rest trail after.
                new_start = max(0, onset + i * use_step + jitter)
                if i == 0:
                    new_start = onset
            # Keep the original release so early notes ring into / through the beat.
            new_end = max(new_start + 1, end)
            rolled.append((new_start, new_end, pitch, vel, channel))
            rolled_keys.add((channel, start, pitch, end))
        rolled_count += 1

    if not rolled:
        print(
            f"[roll] No chords rolled "
            f"(candidates={candidates}, base={base_chance:.2f}, chaos={strength:.2f}; "
            f"size-weighted dice)."
        )
        return track

    kept = [
        note for note in notes
        if (note[4], note[0], note[2], note[1]) not in rolled_keys
    ]
    shifted = kept + rolled

    other_events = [
        (abs_time, msg)
        for abs_time, msg in abs_events
        if msg.type not in ("note_on", "note_off")
    ]
    rebuilt: List[Tuple[int, Message]] = list(other_events)
    for start, end, pitch, vel, ch in shifted:
        rebuilt.append((start, Message("note_on", channel=ch, note=pitch, velocity=vel, time=0)))
        rebuilt.append((end, Message("note_off", channel=ch, note=pitch, velocity=0, time=0)))
    rebuilt.sort(key=lambda item: (item[0], 0 if item[1].type == "note_off" else 1, id(item[1])))

    new_track = MidiTrack()
    prev = 0
    for abs_time, msg in rebuilt:
        delta = max(0, int(abs_time) - prev)
        prev = int(abs_time)
        new_track.append(msg.copy(time=delta))
    print(
        f"[roll] Rolled {rolled_count}/{candidates} chord(s) "
        f"(skipped {skipped}; base {base_chance:.2f} size-weighted, chaos {strength:.2f}, "
        f"{key} spacing, {'low→high' if go_up else 'high→low'})."
    )
    return new_track


def quantize_track(track: MidiTrack, ticks_per_beat: int, quantize_ticks: int) -> MidiTrack:
    """
    Quantize note start times to the nearest grid position.
    Uses a 32nd note grid as the finest resolution to ensure 32nd notes and faster
    notes/rests are quantized to their nearest neighbor accurately.
    
    quantize_ticks: number of ticks per quantization step (e.g., ticks_per_beat // 4 for 16th notes)
    """
    # Always use 32nd note grid as finest resolution for accurate quantization
    # This ensures 32nd notes and faster notes/rests snap to nearest neighbor
    finest_grid = ticks_per_beat // 8  # 32nd note grid
    
    # Convert to absolute time events
    abs_events: List[Tuple[int, Message]] = []
    current_time = 0
    for msg in track:
        current_time += msg.time
        abs_events.append((current_time, msg))
    
    # First pass: quantize all note events to finest grid (32nd notes)
    # This ensures fast notes and rests are quantized to nearest neighbor
    fine_quantized: List[Tuple[int, Message]] = []
    for abs_time, msg in abs_events:
        if msg.type in ("note_on", "note_off"):
            # Quantize to nearest 32nd note grid position
            quantized_time = round(abs_time / finest_grid) * finest_grid
            fine_quantized.append((quantized_time, msg))
        else:
            # Keep non-note events at original time
            fine_quantized.append((abs_time, msg))
    
    # Second pass: if requested grid is coarser than 32nd notes, snap to that grid
    quantized_events: List[Tuple[int, Message]] = []
    for abs_time, msg in fine_quantized:
        if msg.type in ("note_on", "note_off") and quantize_ticks > finest_grid:
            # Snap to coarser grid if requested
            quantized_time = round(abs_time / quantize_ticks) * quantize_ticks
            quantized_events.append((quantized_time, msg))
        else:
            # Use fine-quantized time (or original for non-notes)
            quantized_events.append((abs_time, msg))
    
    # Sort by time so deltas are never negative (quantization can reorder events)
    quantized_events.sort(key=lambda x: (x[0], id(x[1])))
    
    # Rebuild track with delta times
    new_track = MidiTrack()
    prev_time = 0
    for abs_time, msg in quantized_events:
        delta = abs_time - prev_time
        if delta < 0:
            delta = 0
        prev_time = abs_time
        new_msg = msg.copy(time=delta)
        new_track.append(new_msg)
    
    return new_track


def compute_basic_guitar_string(midi_pitch: int) -> int:
    """
    Basic heuristic: choose the highest string whose open pitch is <= midi_pitch.
    """
    for string_num, open_pitch in sorted(GUITAR_STRINGS, key=lambda x: x[1], reverse=True):
        if midi_pitch >= open_pitch:
            return string_num
    return GUITAR_STRINGS[-1][0]


def add_auto_number_annotations(
    track: MidiTrack,
    mode: str = "string",
    fingering_octave_lower: bool = False,
) -> MidiTrack:
    """
    Insert MetaMessage text events alongside note_on messages to represent guitar string or finger numbers.
    """
    valid_modes = {"string", "finger"}
    if mode not in valid_modes:
        raise ValueError(f"Unsupported auto number mode '{mode}'. Available modes: {sorted(valid_modes)}")

    new_track = MidiTrack()

    for msg in track:
        if msg.type == "note_on" and msg.velocity > 0:
            pitch = msg.note - 12 if fingering_octave_lower else msg.note
            annotation_text: Optional[str] = None
            if mode == "string":
                annotation_text = str(compute_basic_guitar_string(pitch))
            elif mode == "finger":
                result = compute_guitar_string_and_finger(pitch)
                if result is not None:
                    _, finger = result
                    annotation_text = str(finger)

            if annotation_text is not None:
                text_msg = MetaMessage("text", text=annotation_text, time=msg.time)
                new_track.append(text_msg)
                new_track.append(msg.copy(time=0))
                continue

        new_track.append(msg.copy())

    return new_track


def manipulate_midi(
    input_path: str,
    output_path: str,
    min_pitch: Optional[int] = None,
    merge_tracks_flag: bool = False,
    remove_unisons_flag: bool = False,
    remove_redundant_pitch_classes_flag: bool = False,
    quantize: Optional[str] = None,
    auto_number: bool = False,
    auto_number_mode: str = "string",
    rubato_four_bar: bool = False,
    rubato_slow_bpm_delta: float = 8.0,
    rubato_reference_bpm: Optional[float] = None,
    humanize_cc: bool = False,
    humanize_cc_number: Optional[int] = None,
    humanize_cc_numbers: Optional[List[int]] = None,
    humanize_timing: bool = False,
    humanize_timing_amount: str = "tighter",
    humanize_timing_chaos: float = 0.4,
    roll_chords: bool = False,
    roll_chords_spacing: str = "thirtysecond",
    roll_chords_direction: str = "up",
    roll_chords_chaos: float = 0.55,
    roll_chords_probability: float = 0.55,
) -> None:
    """
    General MIDI manipulation function that can apply multiple operations:
    - Merge tracks
    - Lift notes below min_pitch by octaves
    - Remove unison duplicate notes
    - Remove redundant pitch classes (same note name in different octaves in chords)
    - Quantize note timing
    - Add guitar string/fingering annotations as MetaMessage text events
    - Optional --rubato-four-bar: bars 1 and 4 of each group get a slower set_tempo
    - Optional --humanize-cc: modulation and expression ebb and flow around the middle
    - Optional --humanize-cc-number: the same wave on one or more controllers (repeatable)
    - Optional --humanize-timing: subtle BPM-lane wobble via set_tempo events
    - Optional --roll-chords: spread chord attacks so the roll ends on the beat

    quantize: 'whole', 'half', 'quarter', 'eighth', 'sixteenth', 'thirtysecond'
              or None to skip quantization
    """
    mid = MidiFile(input_path)
    
    # Merge tracks if requested
    if merge_tracks_flag and len(mid.tracks) > 1:
        mid = merge_all_tracks(mid)
    
    if not mid.tracks:
        raise RuntimeError("No tracks found in input MIDI.")
    
    track = mid.tracks[0]
    
    # Apply operations in order
    if min_pitch is not None:
        track = lift_notes_below_pitch(track, min_pitch=min_pitch)
    
    if remove_unisons_flag:
        track = remove_unison_notes(track)
    
    if remove_redundant_pitch_classes_flag:
        track = remove_redundant_pitch_classes(track)
    
    if quantize:
        # Map quantize string to ticks
        quantize_map = {
            'whole': mid.ticks_per_beat * 4,
            'half': mid.ticks_per_beat * 2,
            'quarter': mid.ticks_per_beat,
            'eighth': mid.ticks_per_beat // 2,
            'sixteenth': mid.ticks_per_beat // 4,
            'thirtysecond': mid.ticks_per_beat // 8,
        }
        if quantize.lower() not in quantize_map:
            raise ValueError(f"Invalid quantize value: {quantize}. Use: {list(quantize_map.keys())}")
        quantize_ticks = quantize_map[quantize.lower()]
        track = quantize_track(track, mid.ticks_per_beat, quantize_ticks)

    if roll_chords:
        track = roll_chords_track(
            track,
            mid.ticks_per_beat,
            spacing=roll_chords_spacing,
            direction=roll_chords_direction,
            chaos=roll_chords_chaos,
            probability=roll_chords_probability,
        )

    if auto_number:
        track = add_auto_number_annotations(track, mode=auto_number_mode)

    if rubato_four_bar:
        track = four_bar_rubato_track(
            track,
            ticks_per_beat=mid.ticks_per_beat,
            slow_bpm_delta=rubato_slow_bpm_delta,
            reference_bpm=rubato_reference_bpm,
        )

    # Save result
    new_mid = MidiFile(ticks_per_beat=mid.ticks_per_beat)
    new_mid.tracks.append(track)
    if humanize_timing:
        # BPM-lane humanize (notes stay on the grid; DAWs remember set_tempo).
        humanize_tempo_midi(
            new_mid,
            amount=humanize_timing_amount,
            chaos=humanize_timing_chaos,
        )
    chosen_cc = []
    if humanize_cc:
        chosen_cc.extend([CC_EXPRESSION, CC_MODULATION])
    extras: List[int] = list(humanize_cc_numbers or [])
    if humanize_cc_number is not None:
        extras.append(humanize_cc_number)
    for n in extras:
        if n is None:
            continue
        n = int(n)
        if 0 <= n <= 127 and n not in chosen_cc:
            chosen_cc.append(n)
    if chosen_cc:
        humanize_performance_cc(new_mid, controls=chosen_cc)
    new_mid.save(output_path)


def piano_to_guitar(
    input_path: str,
    output_path: str,
    min_pitch: int = 40,
    merge_tracks_flag: bool = True,
    remove_unisons_flag: bool = True,
) -> None:
    """
    Convert 2-staff piano MIDI to 1-staff guitar-style MIDI:
      - optionally merge all tracks,
      - raise any notes below min_pitch (default E2=40) by octaves,
      - optionally remove unison duplicate notes.
    """
    mid = MidiFile(input_path)

    if merge_tracks_flag and len(mid.tracks) > 1:
        mid = merge_all_tracks(mid)

    # Process the single main track (index 0)
    if not mid.tracks:
        raise RuntimeError("No tracks found in input MIDI.")

    track = mid.tracks[0]

    # Lift bass notes into guitar range
    track = lift_notes_below_pitch(track, min_pitch=min_pitch)

    # Remove unison notes if requested
    if remove_unisons_flag:
        track = remove_unison_notes(track)

    # Replace track and save
    new_mid = MidiFile(ticks_per_beat=mid.ticks_per_beat)
    new_mid.tracks.append(track)
    new_mid.save(output_path)


def main():
    parser = argparse.ArgumentParser(
        description=(
            "MIDI Manipulator - Apply various operations to MIDI files:\n"
            "- Merge multiple tracks into one\n"
            "- Raise notes below a minimum pitch by octaves\n"
            "- Remove unison duplicate notes (same pitch, channel, time)\n"
            "- Remove redundant pitch classes (same note name in different octaves, e.g., Bb3 and Bb4)\n"
            "- Quantize note timing to a grid (whole, half, quarter, eighth, sixteenth, thirtysecond)\n"
            "- Optional 4-bar rubato pattern (--rubato-four-bar) for subtle humanization"
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
  # Remove unisons only:
  %(prog)s -i input.mid -o output.mid --remove-unisons

  # Remove redundant pitch classes (e.g., Bb3 and Bb4 in same chord):
  %(prog)s -i input.mid -o output.mid --remove-redundant-pitch-classes

  # Quantize to 16th notes:
  %(prog)s -i input.mid -o output.mid --quantize sixteenth

  # Piano to guitar (merge, lift notes, remove unisons):
  %(prog)s -i piano.mid -o guitar.mid --merge-tracks --min-pitch 40 --remove-unisons

  # All operations:
  %(prog)s -i input.mid -o output.mid --merge-tracks --min-pitch 40 --remove-unisons --remove-redundant-pitch-classes --quantize eighth

  # Auto-label guitar string numbers or finger numbers:
  %(prog)s -i input.mid -o output.mid --auto-number --auto-number-mode finger

  # Mild 4-bar rubato (optional; run last — lengthens bar 1 & 4 of each group):
  %(prog)s -i input.mid -o output.mid --rubato-four-bar
  %(prog)s -i input.mid -o output.mid --rubato-four-bar --rubato-slow-bpm-delta 2 --rubato-reference-bpm 120
        """
    )
    parser.add_argument("--input", "-i", required=True, help="Input MIDI file path")
    parser.add_argument("--output", "-o", required=True, help="Output MIDI file path")
    parser.add_argument(
        "--min-pitch",
        type=int,
        default=None,
        help="Minimum MIDI note; notes below this are raised by octaves (e.g., 40 = E2). Default: None (no pitch lifting)",
    )
    parser.add_argument(
        "--merge-tracks",
        action="store_true",
        help="Merge all tracks into a single track",
    )
    parser.add_argument(
        "--remove-unisons",
        action="store_true",
        help="Remove unison duplicate notes (same pitch, channel, start time)",
    )
    parser.add_argument(
        "--remove-redundant-pitch-classes",
        action="store_true",
        help="Remove redundant note names in chords (e.g., if chord has Bb3 and Bb4, keep only one)",
    )
    parser.add_argument(
        "--quantize",
        type=str,
        choices=['whole', 'half', 'quarter', 'eighth', 'sixteenth', 'thirtysecond'],
        default=None,
        help="Quantize note timing to grid (whole, half, quarter, eighth, sixteenth, thirtysecond)",
    )
    parser.add_argument(
        "--auto-number",
        action="store_true",
        help="Automatically annotate note_on events with guitar string numbers (MetaMessage text events)",
    )
    parser.add_argument(
        "--auto-number-mode",
        type=str,
        choices=["string", "finger"],
        default="string",
        help="Mode for automatic numbering: 'string' (6→1) or 'finger' (0=open, 1–4 fretted)",
    )
    parser.add_argument(
        "--rubato-four-bar",
        action="store_true",
        help=(
            "Write a tempo map: bars 1 and 4 of each group are slower, bars 2 and 3 stay "
            "at the song tempo. The change is real set_tempo events, so the BPM lane moves."
        ),
    )
    parser.add_argument(
        "--rubato-slow-bpm-delta",
        type=float,
        default=8.0,
        help=(
            "With --rubato-four-bar: slow bars are this many BPM under the song tempo "
            "(default 8, so 100 BPM becomes 92 on bars 1 and 4)."
        ),
    )
    parser.add_argument(
        "--rubato-reference-bpm",
        type=float,
        default=None,
        help=(
            "With --rubato-four-bar: nominal BPM. Leave this off to use the tempo already "
            "in the file (a 100 BPM song stays centered on 100)."
        ),
    )
    parser.add_argument(
        "--humanize-cc",
        action="store_true",
        help=(
            "Rewrite modulation (CC 1) and expression (CC 11) as a 4-bar wave around "
            "64, with a small random multiplier. Volume and note velocity stay as they are."
        ),
    )
    parser.add_argument(
        "--humanize-cc-number",
        type=int,
        action="append",
        default=None,
        metavar="N",
        help=(
            "Also run that 4-bar wave on this controller number (0–127). "
            "Repeat the flag to humanize several at once, e.g. "
            "--humanize-cc-number 1 --humanize-cc-number 7 --humanize-cc-number 22."
        ),
    )
    parser.add_argument(
        "--humanize-timing",
        action="store_true",
        help=(
            "Write a subtle wandering BPM lane with real set_tempo events. "
            "Notes stay on the grid; playback speed breathes."
        ),
    )
    parser.add_argument(
        "--humanize-timing-amount",
        type=str,
        choices=list(HUMANIZE_TEMPO_BPM.keys()),
        default="tighter",
        help="How far the BPM may wander: tighter, hundredtwentyeighth, sixtyfourth, thirtysecond.",
    )
    parser.add_argument(
        "--humanize-timing-chaos",
        type=float,
        default=0.55,
        help="How hard to use the BPM swing (0 = off, 1 = full, default 0.55).",
    )
    parser.add_argument(
        "--roll-chords",
        action="store_true",
        help=(
            "Spread simultaneous chord notes into a roll that finishes on the beat "
            "(earlier notes start sooner and ring through)."
        ),
    )
    parser.add_argument(
        "--roll-chords-spacing",
        type=str,
        choices=list(ROLL_CHORD_DIVISORS.keys()),
        default="thirtysecond",
        help="Gap between rolled notes: sixtyfourth, thirtysecond (default), sixteenth.",
    )
    parser.add_argument(
        "--roll-chords-direction",
        type=str,
        choices=["up", "down"],
        default="up",
        help="Roll direction: up = low→high (default), down = high→low.",
    )
    parser.add_argument(
        "--roll-chords-chaos",
        type=float,
        default=0.55,
        help="Vary roll speed and per-note timing (0–1.5, default 0.55).",
    )
    parser.add_argument(
        "--roll-chords-probability",
        type=float,
        default=0.55,
        help=(
            "Base chance scale for rolling (0–1, default 0.55). "
            "Larger chords are more likely; dyads are less likely."
        ),
    )
    args = parser.parse_args()

    input_path = os.path.abspath(args.input)
    output_path = os.path.abspath(args.output)

    # Use general manipulation function
    manipulate_midi(
        input_path=input_path,
        output_path=output_path,
        min_pitch=args.min_pitch,
        merge_tracks_flag=args.merge_tracks,
        remove_unisons_flag=args.remove_unisons,
        remove_redundant_pitch_classes_flag=args.remove_redundant_pitch_classes,
        quantize=args.quantize,
        auto_number=args.auto_number,
        auto_number_mode=args.auto_number_mode,
        rubato_four_bar=args.rubato_four_bar,
        rubato_slow_bpm_delta=args.rubato_slow_bpm_delta,
        rubato_reference_bpm=args.rubato_reference_bpm,
        humanize_cc=args.humanize_cc,
        humanize_cc_numbers=args.humanize_cc_number,
        humanize_timing=args.humanize_timing,
        humanize_timing_amount=args.humanize_timing_amount,
        humanize_timing_chaos=args.humanize_timing_chaos,
        roll_chords=args.roll_chords,
        roll_chords_spacing=args.roll_chords_spacing,
        roll_chords_direction=args.roll_chords_direction,
        roll_chords_chaos=args.roll_chords_chaos,
        roll_chords_probability=args.roll_chords_probability,
    )
    
    print(f"[+] Processed MIDI saved to: {output_path}")


if __name__ == "__main__":
    main()


