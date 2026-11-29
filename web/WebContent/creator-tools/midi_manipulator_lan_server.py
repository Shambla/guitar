#!/usr/bin/env python3
"""
Private LAN page for the MIDI / MusicXML manipulators.

Does not edit the manipulator scripts. It loads them and calls their functions.

MIDI files use the newest script:
  /Users/olivia2/Desktop/Music/MIDI_manipulator_MASTER.py
  (April 2026 — includes 4-bar rubato. MASTER3 is an older shorter copy.)

MusicXML uses the LAN-only copy (not the desktop script):
  /Users/olivia2/Desktop/Music/MIDI_manipulator_XML_MASTER3_lan.py
Desktop script, unchanged by the fretboard workaround:
  /Users/olivia2/Desktop/Music/MIDI_manipulator_XML_MASTER3.py
Backup from before that workaround:
  /Users/olivia2/Desktop/Music/MIDI_manipulator_XML_MASTER3_v3_backup.py

Why the first LAN test sounded sparse: MASTER3.manipulate_midi() saves only
track 0. On a multi-track .mid that drops the other staves, so you hear a few
notes with long gaps. This server applies the same operations to every track
unless you check Merge.

Run:
  /Users/olivia2/Desktop/venv/bin/python \\
    /Users/olivia2/Documents/GitHub/guitar/web/WebContent/creator-tools/midi_manipulator_lan_server.py

Open http://127.0.0.1:5012 or http://<this-laptop-LAN-IP>:5012
Port 5012. Same Wi-Fi only. Not public.
"""

import importlib.util
import io
import json
import os
import random
import re
import secrets
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import traceback
import zipfile
from datetime import datetime

from flask import Flask, request, send_file

MIDI_PATH = os.environ.get(
    "MIDI_MANIPULATOR_PATH",
    "/Users/olivia2/Desktop/Music/MIDI_manipulator_MASTER.py",
)
XML_PATH = os.environ.get(
    "MIDI_XML_MANIPULATOR_PATH",
    "/Users/olivia2/Desktop/Music/MIDI_manipulator_XML_MASTER3_lan.py",
)
HOST = os.environ.get("MIDI_LAN_HOST", "0.0.0.0")
PORT = int(os.environ.get("MIDI_LAN_PORT", "5012"))
_HERE = os.path.dirname(os.path.abspath(__file__))
BG_PATH = os.path.join(_HERE, "midi_manipulator_bg.jpg")
SAMPLES_DIR = os.path.join(_HERE, "samples")
SAMPLE_FILES = {
    "Chopin_Nocturne_B49_Csharp_minor.mid": "audio/midi",
    "Chopin_Nocturne_B49_Csharp_minor.mxl": "application/vnd.recordare.musicxml",
}
MAX_BYTES = int(os.environ.get("MIDI_LAN_MAX_BYTES", str(20 * 1024 * 1024)))
VIDEO_MAX_BYTES = int(os.environ.get("MIDI_LAN_VIDEO_MAX_BYTES", str(500 * 1024 * 1024)))
SHORT_SECONDS = 59.0
SHORT_MAX_SPEED = 16.0

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = VIDEO_MAX_BYTES
_modules = {}
_download_tokens = {}
_download_lock = threading.Lock()


def _load(key: str, path: str):
    if key in _modules:
        return _modules[key]
    if not os.path.isfile(path):
        raise FileNotFoundError(path)
    spec = importlib.util.spec_from_file_location(key, path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Could not load {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    _modules[key] = module
    return module


PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>MIDI Manipulator (LAN)</title>
  <style>
    html { min-height: 100%; }
    body {
      font-family: Georgia, serif;
      color: #f2f2f2;
      margin: 0;
      min-height: 100vh;
      background: #120c09;
    }
    body::before {
      content: "";
      position: fixed;
      inset: 0;
      z-index: -1;
      background:
        linear-gradient(180deg, rgba(10, 7, 5, 0.42) 0%, rgba(10, 7, 5, 0.58) 100%),
        url("/background.jpg") center / cover no-repeat;
    }
    main { position: relative; max-width: 42rem; margin: 2rem auto; padding: 0 1rem 3rem; }
    h1 { font-size: 1.6rem; text-shadow: 0 1px 12px rgba(0, 0, 0, 0.65); }
    p.note { color: #c8c8c8; }
    label { display: block; margin: 0.7rem 0; }
    .sub { margin-left: 1.5rem; }
    fieldset { border: 1px solid #555; margin: 1rem 0; padding: 0.6rem 1rem 1rem; }
    button {
      background: #2f6f4e;
      color: white;
      border: 0;
      padding: 0.9rem 1.2rem;
      font-size: 1.08rem;
      font-weight: 700;
      cursor: pointer;
    }
    .notice { color: #ffe6a8; white-space: pre-wrap; }
    input[type="number"], input[type="text"], select { background: #111; color: #fff; border: 1px solid #666; padding: 0.3rem; }
    .err { color: #ffb4b4; white-space: pre-wrap; }
    .ico { display: inline-block; width: 1.05rem; height: 1.05rem; vertical-align: -0.18rem; margin: 0 0.28rem 0 0.12rem; }
    .ico svg { display: block; width: 100%; height: 100%; stroke: currentColor; fill: none; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
    .ico.gold { color: #e7c36a; }
    .ico.teal { color: #7dcaa8; }
    .ico.amber { color: #f0a35e; }
    .ico.coral { color: #ff8f7a; }
    .ico.sky { color: #8ec5ff; }
    .ico.violet { color: #c9a6ff; }
    .ico.dots svg { fill: currentColor; stroke: none; }
    .emo { display: inline-block; margin: 0 0.28rem 0 0.08rem; padding: 0 0.18rem; border-radius: 0.35rem; line-height: 1.35; }
    .emo.gold { background: rgba(231, 195, 106, 0.28); }
    .emo.teal { background: rgba(125, 202, 168, 0.28); }
    .emo.amber { background: rgba(240, 163, 94, 0.28); }
    .emo.coral { background: rgba(255, 143, 122, 0.28); }
    .emo.sky { background: rgba(142, 197, 255, 0.28); }
    .emo.violet { background: rgba(201, 166, 255, 0.28); }
    .emo.rose { background: rgba(232, 160, 191, 0.32); }
    .emo.green { background: rgba(126, 196, 122, 0.28); }
    fieldset.sec {
      border-radius: 12px;
      background: rgba(14, 11, 9, 0.78);
      backdrop-filter: blur(3px);
      padding: 0.4rem 1rem 0.8rem;
    }
    fieldset.sec legend {
      padding: 0 0.4rem;
      font-size: 1.08rem;
      background: rgba(14, 11, 9, 0.88);
      border-radius: 8px;
    }
    fieldset.clean { border-color: #666; }
    fieldset.guitar { border-color: rgba(126, 196, 122, 0.7); }
    fieldset.midi { border-color: rgba(231, 195, 106, 0.85); background: rgba(26, 20, 12, 0.8); }
    fieldset.rhythm { border-color: rgba(255, 143, 122, 0.75); }
    fieldset.ensemble { border-color: rgba(232, 160, 191, 0.7); }
    fieldset.score { border-color: rgba(142, 197, 255, 0.65); }
    fieldset.short { border-color: rgba(240, 163, 94, 0.8); }
    .group-title { margin: 0.9rem 0 0.15rem; font-size: 0.98rem; }
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 0.35rem 1rem; align-items: start; }
    .pair label { margin: 0.35rem 0; }
    .arrow { margin: 0 0.2rem; color: #e7c36a; }
    button { width: 100%; border-radius: 10px; margin-top: 0.4rem; }
    fieldset.presets { border-color: rgba(126, 196, 122, 0.85); }
    .preset-row { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 0.5rem 0 0.2rem; }
    .preset-row button[type="button"] {
      width: auto;
      margin: 0;
      padding: 0.55rem 0.9rem;
      font-size: 0.95rem;
      font-weight: 700;
      border-radius: 999px;
      background: #24352c;
      border: 1px solid rgba(126, 196, 122, 0.55);
      color: #e8f6ec;
    }
    .preset-row button[type="button"].active {
      background: #2f6f4e;
      border-color: #7ec47a;
    }
    .preset-row button[type="button"].muted {
      background: #1a1612;
      border-color: #555;
      color: #c8c8c8;
      font-weight: 600;
    }
    a.ext, a.sample {
      color: #9fd4ff;
      text-decoration: underline;
      text-underline-offset: 0.15em;
    }
    a.sample {
      display: inline-block;
      margin: 0.25rem 0.75rem 0.25rem 0;
      padding: 0.35rem 0.7rem;
      border-radius: 8px;
      background: rgba(142, 197, 255, 0.14);
      border: 1px solid rgba(142, 197, 255, 0.35);
      text-decoration: none;
      color: #d7ecff;
    }
    a.sample:hover { background: rgba(142, 197, 255, 0.24); }
    .samples { margin: 0.6rem 0 1rem; }
  </style>
</head>
<body>
<main>
  <h1>MIDI Manipulator</h1>
  <p class="note">Private test on this laptop. Same Wi-Fi only. A .mid file keeps every track unless you check Merge. A .musicxml / .xml / .mxl file uses the MusicXML script. The gold box is only for .mid files.</p>
  <p class="note">XML and MIDI files can be found at <a class="ext" href="https://musescore.com" target="_blank" rel="noopener noreferrer">musescore.com</a> and <a class="ext" href="https://imslp.org" target="_blank" rel="noopener noreferrer">imslp.org</a>.</p>
  <div class="samples">
    <p class="note">New here? Try this free Chopin sample (CC0):</p>
    <a class="sample" href="/samples/Chopin_Nocturne_B49_Csharp_minor.mid">Download MIDI</a>
    <a class="sample" href="/samples/Chopin_Nocturne_B49_Csharp_minor.mxl">Download MusicXML (.mxl)</a>
  </div>
  <form action="/process" method="post" enctype="multipart/form-data" id="process-form">
    <label>File (.mid, .musicxml, .xml, .mxl)
      <input type="file" name="midi" accept=".mid,.midi,.xml,.musicxml,.mxl" required>
    </label>
    <fieldset class="sec presets">
      <legend><span class="emo green">🎸</span> Presets</legend>
      <p class="note">One click sets a group of options. You can still change individual boxes after.</p>
      <div class="preset-row">
        <button type="button" data-preset="piano_to_guitar">Piano → Guitar</button>
        <button type="button" class="muted" data-preset="clear">Clear options</button>
      </div>
      <p class="note sub" id="preset-blurb">Piano → Guitar turns on merge, unison / pitch-class cleaning, guitar range, tab, auto-number, Sibelius fingering, 4 measures / system, 5 systems / page, and strips phrase + pedal markings.</p>
    </fieldset>
    <fieldset class="sec clean">
      <legend>Cleaning</legend>
      <label><input type="checkbox" name="merge_tracks"> <span class="emo sky">🔗</span> Merge all tracks / parts into one</label>
      <label><input type="checkbox" name="remove_unisons"> <span class="emo amber">🟰</span> Remove unison duplicates</label>
      <label><input type="checkbox" name="remove_redundant_pitch_classes"> <span class="emo amber">🎼</span> Remove redundant pitch classes</label>
    </fieldset>
    <fieldset class="sec guitar">
      <legend><span class="emo green">🎸</span> Guitar</legend>
      <label><input type="checkbox" name="guitar_range"> <span class="emo green">🎹</span><span class="arrow">→</span><span class="emo green">🎸</span> Force into Guitar Range</label>
      <label><input type="checkbox" name="add_guitar_tab"> <span class="emo green">🎸</span> Add GTR TAB</label>
      <div class="pair">
        <label><input type="checkbox" name="tab_octave_lower"> <span class="emo green">⏬</span> Envision the tabs an octave lower.</label>
        <label><input type="checkbox" name="fingering_octave_lower"> <span class="emo violet">⏬</span> Envision the fingering being an octave lower.</label>
      </div>
      <p class="note">For vocal scores written an octave high without an octave-transposing clef. Tabs go with Add GTR TAB. Fingering goes with Auto-number.</p>
      <label><input type="checkbox" name="auto_number"> <span class="emo violet">🔢</span> Auto-number</label>
      <label>Auto-number mode
        <select name="auto_number_mode">
          <option value="finger">finger</option>
          <option value="string">string</option>
        </select>
      </label>
      <label><input type="checkbox" name="sibelius_fingering"> <span class="emo violet">✋</span> Try to use fingerings as Sibelius's fingering text</label>
    </fieldset>
    <fieldset class="sec midi">
      <legend><span class="emo gold">🎵</span> MIDI</legend>
      <p class="note">Tempo and controllers. These change a .mid file. A MusicXML file skips this box.</p>
      <label><input type="checkbox" name="rubato_four_bar"> <span class="emo gold">🎵</span><span class="ico gold" title="Tempo"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 14h6M8 14V3M8 3l4 9"/></svg></span> 4-bar rubato. Bars 1 and 4 drop 8 BPM on the tempo lane; bars 2 and 3 stay at the song tempo.</label>
      <label><input type="checkbox" name="humanize_cc"> <span class="emo teal">〰️</span><span class="ico teal" title="Modulation and expression"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 8c1.6-3.2 2.6-3.2 4.2 0s2.6 3.2 4.2 0 2.6-3.2 4.2 0"/></svg></span> Humanize modulation and expression. A 4-bar ebb and flow around the middle of the range, with a little chaos. Volume and velocity stay as they are.</label>
      <label><input type="checkbox" name="humanize_cc_custom"> <span class="emo amber">🎛️</span><span class="ico amber" title="Chosen controller"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5"/><path d="M8 8l3-2"/></svg></span> Humanize one other controller with that same 4-bar wave.</label>
      <label class="sub">CC number
        <input type="number" name="humanize_cc_number" min="0" max="127" step="1" placeholder="74">
      </label>
      <p class="note sub">For a specialized instrument, type the controller number from its manual. Volume is 7, so leave this blank unless you want that rewritten too.</p>
    </fieldset>
    <fieldset class="sec rhythm">
      <legend><span class="emo coral">🥁</span> Rhythm</legend>
      <p class="note">How the notes sit in time. Leave Quantize on Off unless you want them snapped to a grid.</p>
      <label><span class="emo sky">📏</span> Quantize
        <select name="quantize">
          <option value="">Off</option>
          <option>whole</option>
          <option>half</option>
          <option>quarter</option>
          <option>eighth</option>
          <option>sixteenth</option>
          <option>thirtysecond</option>
        </select>
      </label>
      <label><input type="checkbox" name="simple_beat"> <span class="emo coral">🥁</span><span class="ico coral dots" title="Beat"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3" cy="11" r="1.5"/><circle cx="7" cy="6" r="1.5"/><circle cx="11" cy="11" r="1.5"/><circle cx="14" cy="6" r="1.3"/></svg></span> Add a simple 4/4 beat?</label>
      <p class="note">Kick on 1 and 3, snare on 2 and 4, eighth-note hi-hats. Only runs in 4/4. Written as F4, B4, and F5, so the notes can be dragged onto a drum sound.</p>
      <label><input type="checkbox" name="retrograde_pitches"> <span class="emo sky">🔄</span><span class="ico sky" title="Pitches backward"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 5H4M7 2L4 5l3 3M4 11h8"/></svg></span> Retrograde pitches</label>
      <label><input type="checkbox" name="retrograde_rhythms"> <span class="emo sky">🔁</span><span class="ico sky" title="Rhythm backward"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 8H3M6 5L3 8l3 3"/></svg></span> Retrograde rhythms</label>
      <label><input type="checkbox" name="retrograde_both"> <span class="emo sky">↩️</span><span class="ico sky" title="Both backward"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 4H4M6 2L4 4l2 2M13 12H4M6 10l-2 2 2 2"/></svg></span> Retrograde both</label>
      <label><input type="checkbox" name="randomize_rhythms"> <span class="emo violet">🎲</span><span class="ico violet" title="Rhythm lengths"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 13V8M7 13V4M11 13V9M14 13V6"/></svg></span> Randomize rhythm lengths (16th note through 4 beats, one tie, one dot)</label>
    </fieldset>
    <fieldset class="sec ensemble">
      <legend>Ensembles</legend>
      <p class="group-title"><span class="emo rose">🎻</span> String quartet</p>
      <label><input type="checkbox" name="string_quartet"> <span class="emo rose">🎻</span> Turn piano into string quartet?</label>
      <label class="sub"><input type="checkbox" name="string_quartet_rules"> <span class="emo rose">🎻</span> apply string quartet rules:</label>
      <p class="note sub">Rule 1: Cello only gets two notes, from beat 1 and beat 3 (simplified cello).</p>
      <p class="note sub">Rule 2: Violin II spells out the chord name with 8th-note arpeggios when the score has chord names.</p>
      <p class="group-title"><span class="emo teal">🎷</span> Woodwind quartet</p>
      <label><input type="checkbox" name="woodwind_quartet"> <span class="emo teal">🎷</span> Turn piano into woodwind quartet?</label>
      <label class="sub"><input type="checkbox" name="woodwind_quartet_rules"> <span class="emo teal">🎷</span> apply woodwind quartet rules:</label>
      <p class="note sub">Rule 1: Bassoon only gets two notes, from beat 1 and beat 3 (simplified bassoon).</p>
      <p class="note sub">Rule 2: Oboe spells out the chord name with 8th-note arpeggios when the score has chord names.</p>
    </fieldset>
    <fieldset class="sec score">
      <legend><span class="emo sky">📄</span> Score</legend>
      <p class="note">Layout and words. These apply to MusicXML. A .mid file ignores this box.</p>
      <label><input type="checkbox" name="lan_four_measures_per_system"> <span class="emo sky">📄</span> Four measures per system</label>
      <label><input type="checkbox" name="lan_five_systems_per_page"> <span class="emo sky">📚</span> Five systems per page</label>
      <label><input type="checkbox" name="remove_long_phrase_slurs"> <span class="emo sky">〰️</span> Remove phrase markings (slurs longer than 4 notes)</label>
      <label><input type="checkbox" name="remove_pedal"> <span class="emo sky">🎹</span> Remove pedal markings</label>
      <p class="note">Hints for Sibelius. Best with both checked. Sibelius may still reflow on import.</p>
      <label><span class="emo gold">✏️</span> Add text
        <input type="text" name="add_text" placeholder="optional">
      </label>
      <label>Text type
        <select name="text_type">
          <option>expression</option>
          <option>lyric</option>
          <option>fingering</option>
          <option>articulation</option>
        </select>
      </label>
      <label>Only this MIDI pitch (blank = all notes)
        <input type="number" name="text_pitch" min="0" max="127" step="1">
      </label>
      <label>Only this beat offset in quarter notes (blank = all)
        <input type="text" name="text_offset" placeholder="optional, e.g. 0 or 1.5">
      </label>
    </fieldset>
    <button type="submit">Process and download XML/MIDI</button>
  </form>
  <form action="/short-video" method="post" enctype="multipart/form-data">
    <fieldset class="sec short">
      <legend><span class="emo amber">📱</span> Short video</legend>
      <p class="note">Experimental. A wide video becomes a vertical 9:16 clip. Anything past 60 seconds is left off. The picture sweeps from left to right so the sides are not simply cut off.</p>
      <label>Video (.mp4, .mov, .mkv, .webm)
        <input type="file" name="video" accept="video/*,.mp4,.mov,.m4v,.mkv,.webm" required>
      </label>
      <label>Best parts
        <input type="text" name="timestamps" placeholder="0:12-0:28, 1:05-1:20">
      </label>
      <p class="note sub">Optional. Watch the video first, then type the parts to keep. Leave this blank to start at the beginning. Skip silence is used only when this box is blank.</p>
      <label><input type="checkbox" name="ken_burns" checked> <span class="emo amber">↔️</span> Sweep left to right</label>
      <label><input type="checkbox" name="skip_silence" checked> <span class="emo sky">🔇</span> Skip silence</label>
      <label><input type="checkbox" name="speed_up"> <span class="emo coral">⏩</span> Speed up to fit under 60 seconds</label>
      <label><input type="checkbox" name="add_title"> <span class="emo gold">✏️</span> Add a title</label>
      <label class="sub">Title
        <input type="text" name="title_text" maxlength="80" placeholder="Shown across the top">
      </label>
      <button type="submit">Make a short video</button>
    </fieldset>
  </form>
  <p class="notice">__NOTICE__</p>
  <p class="err">__ERROR__</p>
</main>
<script>
(function () {
  const form = document.getElementById("process-form");
  if (!form) return;

  const PRESETS = {
    piano_to_guitar: {
      // Conversion toggles + score layout / marking cleanup
      on: [
        "merge_tracks",
        "remove_unisons",
        "remove_redundant_pitch_classes",
        "guitar_range",
        "add_guitar_tab",
        "auto_number",
        "sibelius_fingering",
        "lan_four_measures_per_system",
        "lan_five_systems_per_page",
        "remove_long_phrase_slurs",
        "remove_pedal",
      ],
      off: [
        "tab_octave_lower",
        "fingering_octave_lower",
        "rubato_four_bar",
        "humanize_cc",
        "humanize_cc_custom",
        "simple_beat",
        "retrograde_pitches",
        "retrograde_rhythms",
        "retrograde_both",
        "randomize_rhythms",
        "string_quartet",
        "string_quartet_rules",
        "woodwind_quartet",
        "woodwind_quartet_rules",
      ],
      selects: { auto_number_mode: "finger", quantize: "" },
      blurb:
        "Piano → Guitar: merge, clean unisons / pitch classes, guitar range, tab, auto-number + Sibelius fingering, 4 measures / system, 5 systems / page, remove phrase markings, remove pedal markings.",
    },
    clear: {
      on: [],
      off: [
        "merge_tracks",
        "remove_unisons",
        "remove_redundant_pitch_classes",
        "guitar_range",
        "add_guitar_tab",
        "tab_octave_lower",
        "fingering_octave_lower",
        "auto_number",
        "sibelius_fingering",
        "rubato_four_bar",
        "humanize_cc",
        "humanize_cc_custom",
        "simple_beat",
        "retrograde_pitches",
        "retrograde_rhythms",
        "retrograde_both",
        "randomize_rhythms",
        "string_quartet",
        "string_quartet_rules",
        "woodwind_quartet",
        "woodwind_quartet_rules",
        "lan_four_measures_per_system",
        "lan_five_systems_per_page",
        "remove_long_phrase_slurs",
        "remove_pedal",
        "add_title",
        "ken_burns",
        "skip_silence",
        "speed_up",
      ],
      selects: { auto_number_mode: "finger", quantize: "" },
      blurb: "All process options cleared. Short-video defaults are left alone.",
    },
  };

  // Keep skip_silence / ken_burns checked after clear — those are short-video defaults.
  PRESETS.clear.off = PRESETS.clear.off.filter(
    (name) => name !== "ken_burns" && name !== "skip_silence" && name !== "add_title" && name !== "speed_up"
  );

  function setCheckbox(name, checked) {
    const el = form.querySelector('input[type="checkbox"][name="' + name + '"]');
    if (el) el.checked = !!checked;
  }

  function setSelect(name, value) {
    const el = form.querySelector('select[name="' + name + '"]');
    if (el) el.value = value;
  }

  function applyPreset(id) {
    const preset = PRESETS[id];
    if (!preset) return;
    (preset.off || []).forEach((name) => setCheckbox(name, false));
    (preset.on || []).forEach((name) => setCheckbox(name, true));
    Object.entries(preset.selects || {}).forEach(([name, value]) => setSelect(name, value));
    const blurb = document.getElementById("preset-blurb");
    if (blurb && preset.blurb) blurb.textContent = preset.blurb;
    form.querySelectorAll(".preset-row button[data-preset]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-preset") === id && id !== "clear");
    });
  }

  form.querySelectorAll(".preset-row button[data-preset]").forEach((btn) => {
    btn.addEventListener("click", function () {
      applyPreset(btn.getAttribute("data-preset"));
    });
  });
})();
</script>
</body>
</html>
"""


def _lan_ips():
    ips = []
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if ip and not ip.startswith("127."):
                ips.append(ip)
    except OSError:
        pass
    if not ips:
        try:
            probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            probe.connect(("192.168.1.1", 80))
            ips.append(probe.getsockname()[0])
            probe.close()
        except OSError:
            pass
    return sorted(set(ips))


def _checked(name: str) -> bool:
    return request.form.get(name) == "on"


def _optional_int(name: str):
    raw = (request.form.get(name) or "").strip()
    if not raw:
        return None
    value = int(raw)
    if value < 0 or value > 127:
        raise ValueError(f"{name} must be from 0 to 127.")
    return value


def _optional_float(name: str):
    raw = (request.form.get(name) or "").strip()
    if not raw:
        return None
    return float(raw)


def _apply_midi_track(
    mod,
    track,
    ticks_per_beat,
    min_pitch,
    remove_unisons,
    remove_redundant,
    quantize,
    auto_number,
    auto_mode,
    fingering_octave_lower,
):
    if min_pitch is not None:
        track = mod.lift_notes_below_pitch(track, min_pitch=min_pitch)
    if remove_unisons:
        track = mod.remove_unison_notes(track)
    if remove_redundant:
        track = mod.remove_redundant_pitch_classes(track)
    if quantize:
        quantize_map = {
            "whole": ticks_per_beat * 4,
            "half": ticks_per_beat * 2,
            "quarter": ticks_per_beat,
            "eighth": ticks_per_beat // 2,
            "sixteenth": ticks_per_beat // 4,
            "thirtysecond": ticks_per_beat // 8,
        }
        if quantize not in quantize_map:
            raise ValueError(f"Invalid quantize value: {quantize}")
        track = mod.quantize_track(track, ticks_per_beat, quantize_map[quantize])
    if auto_number:
        track = mod.add_auto_number_annotations(
            track,
            mode=auto_mode,
            fingering_octave_lower=fingering_octave_lower,
        )
    return track


def _midi_groups(track):
    abs_t = 0
    pending = {}
    notes = []
    for msg in track:
        abs_t += msg.time
        if msg.type == "note_on" and msg.velocity > 0:
            pending.setdefault((msg.channel, msg.note), []).append((abs_t, msg.velocity))
        elif msg.type == "note_off" or (msg.type == "note_on" and msg.velocity == 0):
            stack = pending.get((msg.channel, msg.note))
            if stack:
                start, vel = stack.pop(0)
                notes.append((start, abs_t, msg.note, vel, msg.channel))
    notes.sort()
    groups = []
    for item in notes:
        if groups and groups[-1][0][0] == item[0]:
            groups[-1].append(item)
        else:
            groups.append([item])
    return groups


def _rebuild_midi_notes(mod, track, groups):
    abs_t = 0
    prelude = []
    for msg in track:
        abs_t += msg.time
        if msg.type in ("note_on", "note_off"):
            continue
        if abs_t == 0:
            prelude.append(msg.copy(time=0))
    events = [(0, msg) for msg in prelude]
    for group in groups:
        for start, end, pitch, vel, ch in group:
            events.append((start, mod.Message("note_on", channel=ch, note=pitch, velocity=vel, time=0)))
            events.append((end, mod.Message("note_off", channel=ch, note=pitch, velocity=0, time=0)))
    events.sort(key=lambda item: (item[0], 0 if item[1].type == "note_off" else 1))
    new_track = mod.MidiTrack()
    prev = 0
    for when, msg in events:
        delta = max(0, int(when) - prev)
        prev = int(when)
        new_track.append(msg.copy(time=delta))
    return new_track


def _midi_bar_beats(track):
    for msg in track:
        if msg.type == "time_signature":
            return msg.numerator * (4.0 / msg.denominator)
    return 4.0


def _apply_midi_retrograde(mod, track, ticks_per_beat, opts):
    do_pitches = opts["retrograde_pitches"] or opts["retrograde_both"]
    do_rhythms = opts["retrograde_rhythms"] or opts["retrograde_both"]
    do_random = opts["randomize_rhythms"]
    if not (do_pitches or do_rhythms or do_random):
        return track
    groups = _midi_groups(track)
    if not groups:
        return track
    if do_pitches and do_rhythms:
        groups = list(reversed(groups))
    elif do_pitches:
        pitch_sets = [[item[2] for item in group] for group in groups]
        rewritten = []
        for group, pitches in zip(groups, reversed(pitch_sets)):
            start, end, _, vel, ch = group[0]
            rewritten.append([(start, end, pitch, vel, ch) for pitch in pitches])
        groups = rewritten
    if do_rhythms or do_random:
        if do_random:
            xml = _load("xml_master3", XML_PATH)
            bar = _midi_bar_beats(track)
            when_tick = 0
            durations = []
            for _ in groups:
                beat = when_tick / ticks_per_beat
                chosen = max(1, int(round(xml._random_rhythm_length(beat, bar) * ticks_per_beat)))
                durations.append(chosen)
                when_tick += chosen
        elif do_pitches and do_rhythms:
            durations = [max(1, group[0][1] - group[0][0]) for group in groups]
        else:
            durations = list(reversed([max(1, group[0][1] - group[0][0]) for group in groups]))
        when = min(group[0][0] for group in groups)
        packed = []
        for group, dur in zip(groups, durations):
            packed.append([(when, when + dur, pitch, vel, ch) for _, _, pitch, vel, ch in group])
            when += dur
        groups = packed
    return _rebuild_midi_notes(mod, track, groups)


def _add_midi_beat(mod, mid):
    """Channel 10 metronome. Same pitches as the MusicXML part: F4, B4, F5.

    The pattern starts at the beginning of the file and fills only complete
    groups of 4 beats. A MusicXML file follows the written bars instead.
    """
    signatures = []
    for track in mid.tracks:
        for msg in track:
            if msg.type == "time_signature":
                signatures.append((msg.numerator, msg.denominator))
    if not signatures:
        print("[beat] No time signature in the MIDI file. The beat only runs in 4/4.")
        return
    others = sorted({f"{num}/{den}" for num, den in signatures if not (num == 4 and den == 4)})
    if others:
        print(f"[beat] Time signature is {others[0]}. The beat only runs in 4/4.")
        return
    ticks = int(mid.ticks_per_beat)
    if ticks < 2:
        print("[beat] The MIDI file has no beat length to divide into eighths. Skipping the beat.")
        return
    end = 0
    for track in mid.tracks:
        abs_t = 0
        for msg in track:
            abs_t += msg.time
            if msg.type in ("note_on", "note_off"):
                end = max(end, abs_t)
    bar = ticks * 4
    full_bars = end // bar
    if full_bars < 1:
        print("[beat] The MIDI file is shorter than one 4/4 bar. Skipping the beat.")
        return
    if end - full_bars * bar > ticks // 4:
        print("[beat] The last incomplete bar is left without a beat.")
    kick, snare, hat = 65, 71, 77
    eighth = ticks // 2
    events = []
    for bar_index in range(full_bars):
        start = bar_index * bar
        for beat, pitch in ((0, kick), (1, snare), (2, kick), (3, snare)):
            when = start + beat * ticks
            events.append((when, "on", pitch))
            events.append((when + ticks, "off", pitch))
        for step in range(8):
            when = start + step * eighth
            events.append((when, "on", hat))
            events.append((when + eighth, "off", hat))
    events.sort(key=lambda item: (item[0], 0 if item[1] == "off" else 1, item[2]))
    beat = mod.MidiTrack()
    beat.append(mod.MetaMessage("track_name", name="Beat", time=0))
    beat.append(mod.MetaMessage(
        "time_signature",
        numerator=4,
        denominator=4,
        clocks_per_click=24,
        notated_32nd_notes_per_beat=8,
        time=0,
    ))
    prev = 0
    for when, kind, pitch in events:
        delta = int(when) - prev
        prev = int(when)
        if kind == "on":
            beat.append(mod.Message("note_on", channel=9, note=pitch, velocity=100, time=delta))
        else:
            beat.append(mod.Message("note_off", channel=9, note=pitch, velocity=0, time=delta))
    beat.append(mod.MetaMessage("end_of_track", time=0))
    mid.tracks.append(beat)
    print(
        f"[beat] Added a 4/4 beat for {full_bars} bar(s) on MIDI channel 10. "
        "Kick is F4, snare is B4, hi-hat is F5."
    )


def _process_midi(in_path, out_path, **opts):
    mod = _load("midi_master", MIDI_PATH)
    mid = mod.MidiFile(in_path)
    track_count = len(mid.tracks)
    if opts["merge"] and track_count > 1:
        mid = mod.merge_all_tracks(mid)
    new_mid = mod.MidiFile(ticks_per_beat=mid.ticks_per_beat)
    for track in mid.tracks:
        new_mid.tracks.append(
            _apply_midi_track(
                mod,
                track,
                mid.ticks_per_beat,
                opts["min_pitch"],
                opts["remove_unisons"],
                opts["remove_redundant"],
                opts["quantize"],
                opts["auto_number"],
                opts["auto_mode"],
                opts["fingering_octave_lower"],
            )
        )
        new_mid.tracks[-1] = _apply_midi_retrograde(mod, new_mid.tracks[-1], mid.ticks_per_beat, opts)
    if opts.get("simple_beat") and not opts.get("add_guitar_tab"):
        _add_midi_beat(mod, new_mid)
    if opts["rubato"]:
        mod.four_bar_rubato_midi(new_mid)
    chosen_cc = []
    if opts["humanize_cc"]:
        chosen_cc.extend([11, 1])
    if opts["humanize_cc_number"] is not None:
        chosen_cc.append(opts["humanize_cc_number"])
    if chosen_cc:
        mod.humanize_performance_cc(new_mid, controls=chosen_cc)
    new_mid.save(out_path)
    print(f"  MIDI tracks in={track_count} out={len(new_mid.tracks)} merge={opts['merge']} script={MIDI_PATH}")


def _process_xml(in_path, out_path, **opts):
    mod = _load("xml_master3", XML_PATH)
    warnings = mod.manipulate_musicxml(
        input_path=in_path,
        output_path=out_path,
        min_pitch=opts["min_pitch"],
        merge_parts_flag=opts["merge"],
        remove_unisons_flag=opts["remove_unisons"],
        remove_redundant_pitch_classes_flag=opts["remove_redundant"],
        quantize=opts["quantize"],
        add_text=opts["add_text"],
        text_type=opts["text_type"],
        text_pitch=opts["text_pitch"],
        text_offset=opts["text_offset"],
        auto_number=opts["auto_number"],
        auto_number_mode=opts["auto_mode"],
        sibelius_fingering=opts["sibelius_fingering"],
        fingering_octave_lower=opts["fingering_octave_lower"],
        retrograde_pitches=opts["retrograde_pitches"],
        retrograde_rhythms=opts["retrograde_rhythms"],
        retrograde_both=opts["retrograde_both"],
        randomize_rhythms=opts["randomize_rhythms"],
        add_guitar_tab_flag=opts["add_guitar_tab"],
        tab_octave_lower=opts["tab_octave_lower"],
        string_quartet_flag=opts["string_quartet"],
        string_quartet_rules_flag=opts["string_quartet_rules"],
        woodwind_quartet_flag=opts["woodwind_quartet"],
        woodwind_quartet_rules_flag=opts["woodwind_quartet_rules"],
        simple_beat_flag=opts["simple_beat"],
        lan_four_measures_per_system_flag=opts["lan_four_measures_per_system"],
        lan_five_systems_per_page_flag=opts["lan_five_systems_per_page"],
        remove_long_phrase_slurs_flag=opts["remove_long_phrase_slurs"],
        remove_pedal_flag=opts["remove_pedal"],
    )
    print(f"  MusicXML script={XML_PATH}")
    return warnings or []


def _store_download(payload: bytes, download_name: str, mimetype: str) -> str:
    token = secrets.token_urlsafe(12)
    with _download_lock:
        now = time.time()
        stale = [k for k, v in _download_tokens.items() if v[3] < now]
        for k in stale:
            _download_tokens.pop(k, None)
        _download_tokens[token] = (payload, download_name, mimetype, now + 600)
    return token


def _zip_with_warnings(payload: bytes, music_name: str, warnings: list) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(music_name, payload)
        zf.writestr(
            "EXPORT_WARNINGS.txt",
            "Warning: MusicXML exported with best-effort rhythm fixes.\n"
            "These measures had rhythms that could not be written exactly "
            "(common in free / Chopin-style writing). "
            "Durations there were approximated:\n\n"
            + "\n".join(f"- {w}" for w in warnings)
            + "\n",
        )
    return buf.getvalue()


def _ffmpeg(cmd, timeout):
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    if proc.returncode != 0:
        tail = (proc.stderr or proc.stdout or "ffmpeg failed").strip().splitlines()
        raise RuntimeError(tail[-1] if tail else "ffmpeg failed")
    return proc


def _kbps(value):
    try:
        return f"{int(value) / 1000:.0f} kb/s"
    except (TypeError, ValueError):
        return ""


def _print_video_details(path, data):
    fmt = data.get("format") or {}
    size = int(float(fmt.get("size") or 0))
    print("[video] ---- source ----")
    print(f"[video] file: {os.path.basename(path)}")
    print(f"[video] container: {fmt.get('format_long_name') or fmt.get('format_name')}")
    print(f"[video] duration: {float(fmt.get('duration') or 0):.3f} s")
    print(f"[video] size: {size} bytes ({size / 1048576:.2f} MB)")
    overall = _kbps(fmt.get("bit_rate"))
    if overall:
        print(f"[video] overall bitrate: {overall}")
    for key, value in (fmt.get("tags") or {}).items():
        print(f"[video] tag {key}: {value}")
    for stream in data.get("streams") or []:
        kind = stream.get("codec_type") or "data"
        codec = stream.get("codec_long_name") or stream.get("codec_name")
        print(f"[video] stream {stream.get('index')} {kind}: {codec}")
        if kind == "video":
            fps = stream.get("avg_frame_rate") or stream.get("r_frame_rate") or ""
            print(
                f"[video]   {stream.get('width')}x{stream.get('height')}"
                f"  fps {fps}  pix_fmt {stream.get('pix_fmt')}"
                f"  profile {stream.get('profile')}"
            )
            rate = _kbps(stream.get("bit_rate"))
            if rate:
                print(f"[video]   bitrate {rate}")
            if stream.get("nb_frames"):
                print(f"[video]   frames {stream.get('nb_frames')}")
        elif kind == "audio":
            print(
                f"[video]   {stream.get('sample_rate')} Hz"
                f"  channels {stream.get('channels')}"
                f"  layout {stream.get('channel_layout')}"
                f"  sample_fmt {stream.get('sample_fmt')}"
            )
            rate = _kbps(stream.get("bit_rate"))
            if rate:
                print(f"[video]   bitrate {rate}")
        for side in stream.get("side_data_list") or []:
            if side.get("rotation") is not None:
                print(f"[video]   rotation {side.get('rotation')}")


def _probe_video(path):
    proc = _ffmpeg(
        [
            "ffprobe", "-v", "error", "-print_format", "json",
            "-show_format", "-show_streams", path,
        ],
        60,
    )
    data = json.loads(proc.stdout or "{}")
    _print_video_details(path, data)
    duration = float((data.get("format") or {}).get("duration") or 0)
    width = height = 0
    has_audio = False
    for stream in data.get("streams") or []:
        if stream.get("codec_type") == "audio":
            has_audio = True
        elif stream.get("codec_type") == "video" and not width:
            width = int(stream.get("width") or 0)
            height = int(stream.get("height") or 0)
    if duration <= 0 or width <= 0 or height <= 0:
        raise RuntimeError("That file does not look like a video with a picture.")
    return duration, width, height, has_audio


def _drawtext_escape(text):
    return (
        text.replace("\\", "\\\\")
        .replace(":", "\\:")
        .replace("'", "\\'")
        .replace("%", "\\%")
        .replace("\n", " ")
    )


def _title_fontfile():
    """Avenir is on this Mac. It is not copied into the download."""
    candidates = [
        "/System/Library/Fonts/Avenir.ttc",
        "/Library/Fonts/Avenir.ttc",
        "C:\\Windows\\Fonts\\arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    for path in candidates:
        if os.path.isfile(path):
            return path
    return ""


def _font_name(path):
    name = os.path.basename(path).lower()
    if "avenir" in name:
        return "Avenir"
    if "arial" in name:
        return "Arial"
    if "dejavu" in name:
        return "DejaVu Sans"
    return "the default font"


def _title_filter(title):
    words = " ".join(title.split())
    font = _title_fontfile()
    font_opt = f"fontfile='{_drawtext_escape(font)}':" if font else ""
    size = 64
    if len(words) > 28:
        size = 42
    if len(words) > 48:
        size = 32
    return (
        "drawtext="
        f"{font_opt}"
        f"text='{_drawtext_escape(words)}':"
        f"fontsize={size}:fontcolor=white:"
        "borderw=3:bordercolor=black@0.75:"
        "shadowx=0:shadowy=2:shadowcolor=black@0.45:"
        "x=(w-text_w)/2:y=96:"
        "expansion=none:fix_bounds=1"
    )


def _silence_ranges(path, duration):
    proc = subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-i", path,
            "-af", "silencedetect=noise=-36dB:d=0.5",
            "-f", "null", "-",
        ],
        capture_output=True, text=True, timeout=max(90, int(duration) + 30),
    )
    starts = [float(item) for item in re.findall(r"silence_start: ([0-9.]+)", proc.stderr or "")]
    ends = [float(item) for item in re.findall(r"silence_end: ([0-9.]+)", proc.stderr or "")]
    ranges = []
    end_at = 0
    for start in starts:
        end = duration
        if end_at < len(ends) and ends[end_at] >= start - 0.05:
            end = ends[end_at]
            end_at += 1
        if end > start:
            ranges.append((max(0.0, start), min(duration, end)))
    return ranges


def _kept_after_silence(duration, silences, pad=0.15):
    if not silences:
        return [(0.0, duration)]
    kept = []
    cursor = 0.0
    for start, end in silences:
        if start - cursor >= 0.08:
            kept.append((cursor, start))
        cursor = max(cursor, end)
    if duration - cursor >= 0.08:
        kept.append((cursor, duration))
    padded = []
    for start, end in kept:
        start = max(0.0, start - pad)
        end = min(duration, end + pad)
        if end - start < 0.08:
            continue
        if padded and start <= padded[-1][1] + 0.05:
            padded[-1] = (padded[-1][0], max(padded[-1][1], end))
        else:
            padded.append((start, end))
    total = sum(end - start for start, end in padded)
    if total < 1.0:
        return [(0.0, duration)]
    return padded


def _parse_clock(token):
    parts = token.strip().split(":")
    if len(parts) == 1:
        return float(parts[0])
    if len(parts) == 2:
        return int(parts[0]) * 60 + float(parts[1])
    if len(parts) == 3:
        return int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])
    raise ValueError(token)


def _parse_timestamps(raw, duration):
    """Parts to keep, such as 0:12-0:28, 1:05-1:20. Blank means the whole video."""
    text = (raw or "").strip()
    if not text:
        return None
    ranges = []
    for chunk in re.split(r"[,;\n]+", text):
        chunk = chunk.strip()
        if not chunk:
            continue
        match = re.match(r"^([0-9:.]+)\s*(?:-|–|—|to)\s*([0-9:.]+)$", chunk, flags=re.I)
        if not match:
            raise ValueError("Write each part as start-end, like 0:12-0:28, 1:05-1:20.")
        start = _parse_clock(match.group(1))
        end = _parse_clock(match.group(2))
        if end <= start:
            raise ValueError(f"{chunk} ends before it starts.")
        if start >= duration:
            raise ValueError(f"{chunk} starts after the video ends ({duration:.1f}s).")
        ranges.append((start, min(end, duration)))
    if not ranges:
        raise ValueError("Write each part as start-end, like 0:12-0:28, 1:05-1:20.")
    return ranges


def _fit_under_a_minute(ranges, speed_up):
    """Keep at most 59 seconds. Speed up only when that box is checked."""
    total = sum(end - start for start, end in ranges)
    if total <= SHORT_SECONDS:
        return ranges, 1.0
    if not speed_up:
        fitted = []
        left = SHORT_SECONDS
        for start, end in ranges:
            if left <= 0.05:
                break
            take = min(end - start, left)
            fitted.append((start, start + take))
            left -= take
        return fitted, 1.0
    speed = min(SHORT_MAX_SPEED, total / SHORT_SECONDS)
    budget = SHORT_SECONDS * speed
    fitted = []
    left = budget
    for start, end in ranges:
        if left <= 0.05:
            break
        take = min(end - start, left)
        fitted.append((start, start + take))
        left -= take
    kept = sum(end - start for start, end in fitted)
    speed = kept / SHORT_SECONDS if kept > SHORT_SECONDS else 1.0
    return fitted, speed


def _atempo_chain(speed):
    if abs(speed - 1.0) < 0.01:
        return "anull"
    parts = []
    remaining = float(speed)
    while remaining > 2.0:
        parts.append("atempo=2.0")
        remaining /= 2.0
    while remaining < 0.5:
        parts.append("atempo=0.5")
        remaining /= 0.5
    parts.append(f"atempo={remaining:.5f}")
    return ",".join(parts)


def make_short_video(in_path, out_path, ken_burns=True, skip_silence=True, title="", speed_up=False, timestamps=""):
    """Wide video to a vertical clip under 60 seconds.

    2026-11-02: scale to cover 1080x1920. A left-to-right crop sweep keeps the
    sides in the shot instead of a hard center cut. Chosen timestamps are
    kept in order. Anything still over 59 seconds is cut off the end.
    Speed-up is optional. A title, when asked for, is drawn on the finished
    vertical frame. Source details print before the encode.
    """
    duration, width, height, has_audio = _probe_video(in_path)
    chosen = _parse_timestamps(timestamps, duration)
    if chosen:
        ranges = chosen
        skip_silence = False
    elif skip_silence and has_audio:
        ranges = _kept_after_silence(duration, _silence_ranges(in_path, duration))
    else:
        ranges = [(0.0, duration)]
    ranges, speed = _fit_under_a_minute(ranges, speed_up)
    kept = sum(end - start for start, end in ranges)
    out_duration = max(0.2, kept / speed)
    parts = []
    vlabels = []
    alabels = []
    for index, (start, end) in enumerate(ranges):
        parts.append(
            f"[0:v]trim=start={start:.3f}:end={end:.3f},setpts=PTS-STARTPTS[v{index}]"
        )
        vlabels.append(f"[v{index}]")
        if has_audio:
            parts.append(
                f"[0:a]atrim=start={start:.3f}:end={end:.3f},asetpts=PTS-STARTPTS[a{index}]"
            )
            alabels.append(f"[a{index}]")
    if has_audio:
        concat_inputs = "".join(vlabels[i] + alabels[i] for i in range(len(ranges)))
        parts.append(f"{concat_inputs}concat=n={len(ranges)}:v=1:a=1[vc][ac]")
        parts.append(f"[ac]{_atempo_chain(speed)}[aout]")
    else:
        parts.append(f"{''.join(vlabels)}concat=n={len(ranges)}:v=1:a=0[vc]")
    parts.append(f"[vc]setpts=PTS/{speed:.5f}[vs]")
    if ken_burns:
        x_expr = f"(in_w-out_w)*min(1\\,t/{out_duration:.3f})"
    else:
        x_expr = "(in_w-out_w)/2"
    picture = (
        "[vs]scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,"
        f"crop=1080:1920:x='max(0\\,{x_expr})':y='(in_h-out_h)/2',format=yuv420p"
    )
    if title and title.strip():
        picture += "," + _title_filter(title)
    parts.append(picture + "[vout]")
    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-i", in_path,
        "-filter_complex", ";".join(parts),
        "-map", "[vout]",
    ]
    if has_audio:
        cmd.extend(["-map", "[aout]", "-c:a", "aac", "-b:a", "160k"])
    cmd.extend([
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-movflags", "+faststart", out_path,
    ])
    _ffmpeg(cmd, timeout=max(180, int(duration * 3) + 60))
    removed = skip_silence and has_audio and kept + 0.4 < duration
    title_note = ""
    if title and title.strip():
        title_note = f" Title {title.strip()!r} in {_font_name(_title_fontfile())}."
    pace = f"sped up {speed:.2f}" if speed > 1.01 else "original speed, the rest left off"
    print(
        f"[short] {width}x{height}, {duration:.1f}s -> 1080x1920, "
        f"{out_duration:.1f}s, {pace}. "
        f"parts {', '.join(f'{start:.1f}-{end:.1f}' for start, end in ranges)}. "
        f"silence {'removed' if removed else 'kept'}. "
        f"{'left-to-right sweep' if ken_burns else 'center crop'}."
        f"{title_note}"
    )
    return out_duration


def _render_page(error: str = "", notice: str = "", status: int = 200):
    def _safe(text: str) -> str:
        return (
            text.replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
        )

    html = PAGE.replace("__ERROR__", _safe(error)).replace("__NOTICE__", _safe(notice))
    return html, status


def index_with_error(message: str):
    return _render_page(error=message, status=400)


def index_with_notice(message: str):
    return _render_page(notice=message)


@app.get("/")
def index():
    return _render_page(
        error=request.args.get("error") or "",
        notice=request.args.get("notice") or "",
    )


@app.get("/background.jpg")
def background():
    return send_file(BG_PATH, mimetype="image/jpeg")


@app.get("/samples/<path:name>")
def sample_file(name: str):
    safe = os.path.basename(name)
    if safe not in SAMPLE_FILES:
        return index_with_error("Sample not found.")
    path = os.path.join(SAMPLES_DIR, safe)
    if not os.path.isfile(path):
        return index_with_error("Sample file is missing on this computer.")
    return send_file(
        path,
        as_attachment=True,
        download_name=safe,
        mimetype=SAMPLE_FILES[safe],
    )


@app.get("/download/<token>")
def download_token(token: str):
    with _download_lock:
        item = _download_tokens.get(token)
        if item is not None and item[3] < time.time():
            _download_tokens.pop(token, None)
            item = None
    if item is None:
        return index_with_error("That download link expired. Process the file again.")
    payload, download_name, mimetype, _expires = item
    return send_file(
        io.BytesIO(payload),
        as_attachment=True,
        download_name=download_name,
        mimetype=mimetype,
    )


@app.post("/short-video")
def short_video():
    upload = request.files.get("video")
    if upload is None or not upload.filename:
        return index_with_error("Choose a video file.")
    name = os.path.basename(upload.filename)
    lower = name.lower()
    if not lower.endswith((".mp4", ".mov", ".m4v", ".mkv", ".webm")):
        return index_with_error("Use .mp4, .mov, .m4v, .mkv, or .webm.")
    tmp_dir = tempfile.mkdtemp(prefix="midi_short_")
    in_path = os.path.join(tmp_dir, "input" + os.path.splitext(lower)[1])
    out_path = os.path.join(tmp_dir, "short.mp4")
    try:
        upload.save(in_path)
        if os.path.getsize(in_path) > VIDEO_MAX_BYTES:
            return index_with_error("Video is larger than the 500 MB limit.")
        title = (request.form.get("title_text") or "").strip()
        if _checked("add_title") and not title:
            return index_with_error("Type the title, or leave Add a title unchecked.")
        if not _checked("add_title"):
            title = ""
        make_short_video(
            in_path,
            out_path,
            ken_burns=_checked("ken_burns"),
            skip_silence=_checked("skip_silence"),
            title=title,
            speed_up=_checked("speed_up"),
            timestamps=request.form.get("timestamps") or "",
        )
        with open(out_path, "rb") as handle:
            payload = handle.read()
        stem = os.path.splitext(name)[0]
        return send_file(
            io.BytesIO(payload),
            as_attachment=True,
            download_name=f"{stem}_short.mp4",
            mimetype="video/mp4",
        )
    except Exception as exc:
        print(f"[{datetime.now().isoformat(timespec='seconds')}] short video failed: {exc}")
        traceback.print_exc()
        return index_with_error(f"Could not make that short: {exc}.")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


@app.post("/process")
def process():
    upload = request.files.get("midi")
    if upload is None or not upload.filename:
        return index_with_error("Choose a .mid or MusicXML file.")
    name = os.path.basename(upload.filename)
    lower = name.lower()
    if lower.endswith((".mid", ".midi")):
        kind = "midi"
    elif lower.endswith((".musicxml", ".xml", ".mxl")):
        kind = "xml"
    else:
        return index_with_error("Use .mid, .midi, .musicxml, .xml, or .mxl.")

    try:
        text_pitch = _optional_int("text_pitch")
        text_offset = _optional_float("text_offset")
        custom_cc = _optional_int("humanize_cc_number") if _checked("humanize_cc_custom") else None
    except ValueError as exc:
        return index_with_error(str(exc))
    if _checked("humanize_cc_custom") and custom_cc is None:
        return index_with_error("Type a MIDI CC number from 0 to 127 for the extra controller.")

    quantize = (request.form.get("quantize") or "").strip().lower() or None
    auto_mode = (request.form.get("auto_number_mode") or "finger").strip().lower()
    if auto_mode not in ("string", "finger"):
        auto_mode = "finger"
    text_type = (request.form.get("text_type") or "expression").strip().lower()
    if text_type not in ("lyric", "expression", "fingering", "articulation"):
        text_type = "expression"
    add_text = (request.form.get("add_text") or "").strip() or None
    opts = {
        "merge": _checked("merge_tracks"),
        "remove_unisons": _checked("remove_unisons"),
        "remove_redundant": _checked("remove_redundant_pitch_classes"),
        "min_pitch": 40 if _checked("guitar_range") else None,
        "quantize": quantize,
        "auto_number": _checked("auto_number"),
        "auto_mode": auto_mode,
        "sibelius_fingering": _checked("sibelius_fingering"),
        "fingering_octave_lower": _checked("fingering_octave_lower"),
        "rubato": _checked("rubato_four_bar"),
        "humanize_cc": _checked("humanize_cc"),
        "humanize_cc_number": custom_cc,
        "retrograde_pitches": _checked("retrograde_pitches"),
        "retrograde_rhythms": _checked("retrograde_rhythms"),
        "retrograde_both": _checked("retrograde_both"),
        "randomize_rhythms": _checked("randomize_rhythms"),
        "add_guitar_tab": _checked("add_guitar_tab"),
        "tab_octave_lower": _checked("tab_octave_lower"),
        "string_quartet": _checked("string_quartet"),
        "string_quartet_rules": _checked("string_quartet_rules"),
        "woodwind_quartet": _checked("woodwind_quartet"),
        "woodwind_quartet_rules": _checked("woodwind_quartet_rules"),
        "simple_beat": _checked("simple_beat"),
        "lan_four_measures_per_system": _checked("lan_four_measures_per_system"),
        "lan_five_systems_per_page": _checked("lan_five_systems_per_page"),
        "remove_long_phrase_slurs": _checked("remove_long_phrase_slurs"),
        "remove_pedal": _checked("remove_pedal"),
        "add_text": add_text,
        "text_type": text_type,
        "text_pitch": text_pitch,
        "text_offset": text_offset,
    }
    print(f"[{datetime.now().isoformat(timespec='seconds')}] {kind} {name} {opts}")

    tmp_dir = tempfile.mkdtemp(prefix="midi_lan_")
    suffix = ".mid" if kind == "midi" else os.path.splitext(name)[1]
    in_path = os.path.join(tmp_dir, "input" + suffix)
    out_path = os.path.join(tmp_dir, "output" + suffix)
    export_warnings = []
    try:
        upload.save(in_path)
        if os.path.getsize(in_path) > MAX_BYTES:
            return index_with_error("File is larger than the 20 MB limit.")
        if kind == "midi":
            _process_midi(in_path, out_path, **opts)
            if opts["add_guitar_tab"]:
                xml_out = os.path.join(tmp_dir, "output.musicxml")
                xml = _load("xml_master3", XML_PATH)
                score = xml.load_score(out_path)
                xml.add_guitar_tab(score, tab_octave_lower=opts["tab_octave_lower"])
                if opts["simple_beat"]:
                    xml.add_simple_beat(score)
                if opts["lan_four_measures_per_system"] or opts["lan_five_systems_per_page"]:
                    xml.apply_lan_score_layout(
                        score,
                        four_measures_per_system=opts["lan_four_measures_per_system"],
                        five_systems_per_page=opts["lan_five_systems_per_page"],
                    )
                export_warnings = xml.save_score(score, xml_out) or []
                out_path = xml_out
                kind = "xml"
                name = os.path.splitext(name)[0] + ".musicxml"
        else:
            export_warnings = _process_xml(in_path, out_path, **opts) or []
        with open(out_path, "rb") as handle:
            payload = handle.read()
        stem, ext = os.path.splitext(name)
        download_name = f"{stem}_processed{ext}"
        mimetype = (
            "audio/midi" if kind == "midi" else "application/vnd.recordare.musicxml+xml"
        )
        if export_warnings and kind == "xml":
            for w in export_warnings:
                print(f"[!] {w}")
            zip_name = f"{stem}_processed_WITH_WARNINGS.zip"
            payload = _zip_with_warnings(payload, download_name, export_warnings)
            download_name = zip_name
            mimetype = "application/zip"
            token = _store_download(payload, download_name, mimetype)
            notice = (
                "Warning: some rhythms could not be written exactly. "
                "The file still downloaded; check these measures:\n"
                + "\n".join(f"• {w}" for w in export_warnings)
                + f"\n\nIf the download did not start: http://127.0.0.1:{PORT}/download/{token}"
            )
            html, status = index_with_notice(notice)
            html = html.replace(
                "</body>",
                f'<script>setTimeout(function(){{ window.location="/download/{token}"; }}, 200);</script></body>',
            )
            return html, status
        return send_file(
            io.BytesIO(payload),
            as_attachment=True,
            download_name=download_name,
            mimetype=mimetype,
        )
    except Exception as exc:
        print(f"[{datetime.now().isoformat(timespec='seconds')}] process failed: {exc}")
        traceback.print_exc()
        hint = ""
        if kind == "xml" and "music21" in str(exc).lower():
            hint = " Install music21 in the laptop venv: pip install music21"
        return index_with_error(f"Could not process that file: {exc}.{hint}")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def main() -> None:
    _load("midi_master", MIDI_PATH)
    print("MIDI / MusicXML manipulator LAN page")
    print(f"  This computer: http://127.0.0.1:{PORT}/")
    for ip in _lan_ips():
        print(f"  Other computer on this Wi-Fi: http://{ip}:{PORT}/")
    print("  MIDI script:", MIDI_PATH)
    print("  MusicXML script:", XML_PATH)
    app.run(host=HOST, port=PORT, debug=False, threaded=True)


if __name__ == "__main__":
    main()
