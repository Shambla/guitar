#!/usr/bin/env python3
"""
Local static & YouTube audio-analysis proxy server for 12 Keys Interactive Guitar Studio.
Serves the static studio on port 8142 plus two local read-only endpoints:
  - GET /api/yt-resolve?q=<youtube_url_or_id_or_search>
  - GET /api/yt-stream?v=<11-char-video-id>
Uses installed yt-dlp with strict input validation and zero shell=True calls.
"""

import json
import mimetypes
import os
import re
import subprocess
import sys
import urllib.parse
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
CACHE_DIR = os.path.join(ROOT_DIR, '.cache', 'yt')
os.makedirs(CACHE_DIR, exist_ok=True)

VIDEO_ID_RE = re.compile(r'^[A-Za-z0-9_-]{11}$')
YT_URL_PATTERNS = [
    re.compile(r'(?:v=|/embed/|/shorts/|youtu\.be/)([A-Za-z0-9_-]{11})'),
]

# Ensure crisp MIME types on Windows
mimetypes.add_type('application/javascript', '.js')
mimetypes.add_type('application/javascript', '.mjs')
mimetypes.add_type('image/webp', '.webp')
mimetypes.add_type('audio/webm', '.webm')
mimetypes.add_type('audio/mp4', '.m4a')
mimetypes.add_type('audio/mpeg', '.mp3')


def extract_video_id(raw_query: str):
    q = (raw_query or '').strip()
    if VIDEO_ID_RE.match(q):
        return q
    for pat in YT_URL_PATTERNS:
        m = pat.search(q)
        if m:
            return m.group(1)
    return None


def find_cached_audio(vid: str):
    for ext in ('webm', 'm4a', 'opus', 'mp3', 'ogg'):
        p = os.path.join(CACHE_DIR, f'{vid}.{ext}')
        if os.path.isfile(p) and os.path.getsize(p) > 4096:
            return p
    return None


def resolve_and_cache_youtube(raw_query: str):
    q = (raw_query or '').strip()
    if not q or len(q) > 220:
        raise ValueError('Please enter a valid YouTube URL, video ID, or song search.')

    vid = extract_video_id(q)
    target = f'https://www.youtube.com/watch?v={vid}' if vid else f'ytsearch1:{q}'

    # Check metadata cache first when direct ID is supplied
    meta_path = os.path.join(CACHE_DIR, f'{vid}.json') if vid else None
    if vid and meta_path and os.path.isfile(meta_path) and find_cached_audio(vid):
        with open(meta_path, 'r', encoding='utf-8') as f:
            meta = json.load(f)
        meta['streamUrl'] = f'/api/yt-stream?v={vid}'
        meta['cached'] = True
        return meta

    # Fetch metadata JSON via yt-dlp (safe arg list, no shell)
    proc = subprocess.run(
        ['yt-dlp', '--no-warnings', '--no-playlist', '--dump-single-json', target],
        capture_output=True,
        text=True,
        timeout=35,
        check=False,
    )
    if proc.returncode != 0 or not proc.stdout.strip():
        err = (proc.stderr or 'yt-dlp metadata lookup failed').strip().splitlines()[-1]
        raise RuntimeError(err)

    info = json.loads(proc.stdout)
    if 'entries' in info and info['entries']:
        info = info['entries'][0]

    vid = info.get('id', '')
    if not VIDEO_ID_RE.match(vid):
        raise RuntimeError('Could not resolve a valid YouTube video ID.')

    meta = {
        'id': vid,
        'title': info.get('title') or vid,
        'uploader': info.get('uploader') or info.get('channel') or 'YouTube',
        'duration': int(info.get('duration') or 0),
        'playableInEmbed': bool(info.get('playable_in_embed', True)),
        'streamUrl': f'/api/yt-stream?v={vid}',
    }

    # Download lightweight audio-only stream if not already cached
    # Prefer WebM Opus (249/250/251) because Chromium always decodes WebM Opus natively
    if not find_cached_audio(vid):
        out_tmpl = os.path.join(CACHE_DIR, f'{vid}.%(ext)s')
        dl = subprocess.run(
            [
                'yt-dlp',
                '--no-warnings',
                '--no-playlist',
                '-f', '249/250/251/bestaudio[ext=webm]/139/140/bestaudio[ext=m4a]/bestaudio',
                '-o', out_tmpl,
                f'https://www.youtube.com/watch?v={vid}',
            ],
            capture_output=True,
            text=True,
            timeout=90,
            check=False,
        )
        if dl.returncode != 0 or not find_cached_audio(vid):
            err = (dl.stderr or 'Audio download failed').strip().splitlines()[-1]
            raise RuntimeError(err)

    with open(os.path.join(CACHE_DIR, f'{vid}.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)

    meta['cached'] = False
    return meta


class StudioRequestHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT_DIR, **kwargs)

    def log_message(self, fmt, *args):
        sys.stderr.write(f'[studio] {self.address_string()} - {fmt % args}\n')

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

        if parsed.path == '/api/yt-resolve':
            params = urllib.parse.parse_qs(parsed.query)
            q = params.get('q', [''])[0]
            try:
                meta = resolve_and_cache_youtube(q)
                self.send_json(HTTPStatus.OK, meta)
            except Exception as exc:
                self.send_json(HTTPStatus.BAD_REQUEST, {'error': str(exc)})
            return

        if parsed.path == '/api/yt-stream':
            params = urllib.parse.parse_qs(parsed.query)
            vid = params.get('v', [''])[0]
            if not VIDEO_ID_RE.match(vid):
                self.send_json(HTTPStatus.BAD_REQUEST, {'error': 'Invalid video ID'})
                return
            audio_path = find_cached_audio(vid)
            if not audio_path:
                self.send_json(HTTPStatus.NOT_FOUND, {'error': 'Audio not cached yet'})
                return
            self.serve_range_file(audio_path)
            return

        super().do_GET()

    def serve_range_file(self, file_path: str):
        file_size = os.path.getsize(file_path)
        ctype, _ = mimetypes.guess_type(file_path)
        ctype = ctype or 'application/octet-stream'

        range_header = self.headers.get('Range')
        start = 0
        end = file_size - 1
        status = HTTPStatus.OK

        if range_header and range_header.startswith('bytes='):
            parts = range_header.replace('bytes=', '').split('-')
            if parts[0]:
                start = int(parts[0])
            if len(parts) > 1 and parts[1]:
                end = min(int(parts[1]), file_size - 1)
            status = HTTPStatus.PARTIAL_CONTENT

        length = max(0, end - start + 1)
        self.send_response(status)
        self.send_header('Content-Type', ctype)
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Content-Length', str(length))
        if status == HTTPStatus.PARTIAL_CONTENT:
            self.send_header('Content-Range', f'bytes {start}-{end}/{file_size}')
        self.send_header('Cache-Control', 'public, max-age=86400')
        self.end_headers()

        with open(file_path, 'rb') as f:
            f.seek(start)
            remaining = length
            while remaining > 0:
                chunk = f.read(min(65536, remaining))
                if not chunk:
                    break
                try:
                    self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError):
                    break
                remaining -= len(chunk)


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8142
    server = ThreadingHTTPServer(('127.0.0.1', port), StudioRequestHandler)
    print(f'12 Keys Guitar Studio server running at http://localhost:{port}', flush=True)
    server.serve_forever()
