#!/usr/bin/env python3
"""
Local static preview server for 12 Keys Interactive Guitar Studio.
Serves the static studio (default port 8142) plus:
  - POST /api/chord-timeline  (saves chord timestamps, names, and key JSON only; zero YouTube audio)
Legacy GET /api/yt-resolve and GET /api/yt-stream permanently return 410 GONE for YouTube ToS compliance.
"""

import json
import math
import mimetypes
import os
import re
import sys
import urllib.parse
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
TIMELINES_DIR = os.path.join(ROOT_DIR, 'timelines')
os.makedirs(TIMELINES_DIR, exist_ok=True)

VIDEO_ID_RE = re.compile(r'^[A-Za-z0-9_-]{11}$')

# Ensure crisp MIME types on Windows
mimetypes.add_type('application/javascript', '.js')
mimetypes.add_type('application/javascript', '.mjs')
mimetypes.add_type('image/webp', '.webp')
mimetypes.add_type('audio/webm', '.webm')
mimetypes.add_type('audio/mp4', '.m4a')
mimetypes.add_type('audio/mpeg', '.mp3')


class StudioRequestHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT_DIR, **kwargs)

    def log_message(self, fmt, *args):
        sys.stderr.write(f'[studio] {self.address_string()} - {fmt % args}\n')

    def end_headers(self):
        path = urllib.parse.urlparse(self.path).path.lower()
        if path.endswith(('.html', '.js', '.mjs', '.css')) or path == '/':
            self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
        super().end_headers()

    def send_json(self, status_code: int, payload: dict):
        raw = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status_code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)

        if parsed.path == '/favicon.ico':
            self.send_response(HTTPStatus.NO_CONTENT)
            self.send_header('Content-Length', '0')
            self.end_headers()
            return

        # Legacy YouTube audio endpoints are permanently removed for YouTube ToS compliance.
        # Use the official YouTube embed + timelines/{id}.json + Local Audio / Live Tab Audio.
        if parsed.path == '/api/yt-resolve':
            self.send_json(
                HTTPStatus.GONE,
                {
                    'error': (
                        'YouTube audio downloading/resolving is permanently removed for ToS compliance. '
                        'Load the official embed, then use a saved timeline, Local Audio, or Live Tab Audio.'
                    ),
                },
            )
            return

        if parsed.path == '/api/yt-stream':
            self.send_json(
                HTTPStatus.GONE,
                {
                    'error': (
                        'YouTube audio streaming is permanently removed for ToS compliance. '
                        'Use a saved timeline, Local Audio, or Live Tab Audio.'
                    ),
                },
            )
            return

        super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path != '/api/chord-timeline':
            self.send_json(HTTPStatus.NOT_FOUND, {'error': 'Unknown endpoint'})
            return
        length = int(self.headers.get('Content-Length') or 0)
        if length <= 0 or length > 1_500_000:
            self.send_json(HTTPStatus.BAD_REQUEST, {'error': 'Timeline body is empty or too large.'})
            return
        try:
            payload = json.loads(self.rfile.read(length).decode('utf-8'))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.send_json(HTTPStatus.BAD_REQUEST, {'error': 'Timeline must be JSON.'})
            return
        vid = str(payload.get('id') or '')
        segments = payload.get('segments')
        if not VIDEO_ID_RE.match(vid) or not isinstance(segments, list) or not segments:
            self.send_json(HTTPStatus.BAD_REQUEST, {'error': 'Timeline needs a video id and chord segments.'})
            return
        # Keep only the fields a static/S3 page needs. No audio is stored.
        slim_segments = []
        for seg in segments[:4000]:
            if not isinstance(seg, dict):
                continue
            try:
                start = float(seg.get('start', 0))
                end = float(seg.get('end', start))
            except (TypeError, ValueError):
                continue
            if not (math.isfinite(start) and math.isfinite(end)):
                continue
            seg_doc = {
                'start': round(start, 3),
                'end': round(end, 3),
                'symbol': str(seg.get('symbol') or '?')[:24],
                'roman': str(seg.get('roman') or '')[:16],
                'func': str(seg.get('func') or 'tonic')[:16],
                'id': str(seg.get('id') or '')[:32],
                'chordToneNames': [
                    str(name)[:8] for name in (seg.get('chordToneNames') or [])[:8]
                ],
            }
            raw_root_pc = seg.get('rootPc')
            if raw_root_pc is not None and not isinstance(raw_root_pc, bool):
                try:
                    parsed_pc = int(raw_root_pc)
                    is_exact_int = (
                        not isinstance(raw_root_pc, float) or raw_root_pc == parsed_pc
                    )
                    if is_exact_int and 0 <= parsed_pc <= 11:
                        seg_doc['rootPc'] = parsed_pc
                except (TypeError, ValueError):
                    pass
            raw_quality = seg.get('quality')
            if raw_quality is not None:
                quality_str = str(raw_quality).strip()[:16]
                if quality_str:
                    seg_doc['quality'] = quality_str
            slim_segments.append(seg_doc)
        if not slim_segments:
            self.send_json(HTTPStatus.BAD_REQUEST, {'error': 'No usable chord segments.'})
            return
        try:
            duration = float(payload.get('duration') or slim_segments[-1]['end'])
            key_confidence = float(payload.get('keyConfidence') or 0)
        except (TypeError, ValueError):
            self.send_json(HTTPStatus.BAD_REQUEST, {'error': 'Invalid numeric metadata.'})
            return
        if not math.isfinite(duration):
            duration = slim_segments[-1]['end']
        if not math.isfinite(key_confidence):
            key_confidence = 0.0
        doc = {
            'id': vid,
            'title': str(payload.get('title') or vid)[:180],
            'uploader': str(payload.get('uploader') or '')[:120],
            'duration': duration,
            'keyId': str(payload.get('keyId') or '')[:16],
            'focusMode': str(payload.get('focusMode') or 'major')[:16],
            'keyLabel': str(payload.get('keyLabel') or '')[:80],
            'keyConfidence': key_confidence,
            'segments': slim_segments,
        }
        raw_key_changes = payload.get('keyChanges')
        if isinstance(raw_key_changes, list):
            key_changes = []
            for kc in raw_key_changes[:100]:
                if not isinstance(kc, dict):
                    continue
                try:
                    kc_time = float(kc.get('time', 0))
                    kc_conf = float(kc.get('confidence', 0))
                except (TypeError, ValueError):
                    continue
                if not (math.isfinite(kc_time) and math.isfinite(kc_conf)):
                    continue
                kc_key_id = str(kc.get('keyId') or '').strip()[:16]
                if not kc_key_id:
                    continue
                key_changes.append({
                    'time': round(max(0.0, kc_time), 3),
                    'keyId': kc_key_id,
                    'focusMode': str(kc.get('focusMode') or 'major').strip()[:16],
                    'keyLabel': str(kc.get('keyLabel') or '').strip()[:80],
                    'confidence': round(max(0.0, min(1.0, kc_conf)), 4),
                })
            if key_changes:
                doc['keyChanges'] = key_changes
        timelines_root = os.path.realpath(TIMELINES_DIR)
        path = os.path.realpath(os.path.join(TIMELINES_DIR, f'{vid}.json'))
        if not path.startswith(timelines_root + os.sep):
            self.send_json(HTTPStatus.BAD_REQUEST, {'error': 'Invalid timeline path.'})
            return
        with open(path, 'w', encoding='utf-8') as handle:
            json.dump(doc, handle, ensure_ascii=False, indent=2)
            handle.write('\n')
        self.send_json(HTTPStatus.OK, {'saved': f'timelines/{vid}.json', 'segments': len(slim_segments)})


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8142
    # Default to localhost-only so POST /api/chord-timeline is not exposed on the LAN by default.
    # Pass --lan explicitly to bind all interfaces for testing from other devices.
    host = '0.0.0.0' if '--lan' in sys.argv[2:] else '127.0.0.1'
    server = ThreadingHTTPServer((host, port), StudioRequestHandler)
    print(f'12 Keys Guitar Studio server running at http://localhost:{port}', flush=True)
    if host == '0.0.0.0':
        print(f'LAN access enabled — open http://<your-lan-ip>:{port} from other devices', flush=True)
    server.serve_forever()
