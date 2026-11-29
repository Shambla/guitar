"""
SEO pass for the Essential Beginner's Guitar Songbook Shorts (uploaded as "November 6, 2026").

Usage:
  cd /Users/olivia2/Documents/GitHub/guitar/web/WebContent
  venv_youtube/bin/python songbook_shorts_seo.py fetch --ids ID1 ID2 ...   # transcripts -> songbook_shorts_transcripts.json
  venv_youtube/bin/python songbook_shorts_seo.py apply                     # dry run of songbook_shorts_plan.json
  venv_youtube/bin/python songbook_shorts_seo.py apply --write             # write title/description/tags

Quota: fetch ~250 units/video (captions.list + captions.download), apply ~51 units/video.
Privacy status is never changed.
"""

import argparse
import json
import os
import re

import youtube_api

HERE = os.path.dirname(os.path.abspath(__file__))
TRANSCRIPTS_FILE = os.path.join(HERE, "songbook_shorts_transcripts.json")
PLAN_FILE = os.path.join(HERE, "songbook_shorts_plan.json")

BOOK_TITLE = "The Essential Beginner's Guitar Songbook - A Progressive Collection"
BOOK_URL = "https://www.sheetmusicdirect.com/se/ID_No/1921418/Product.aspx"

BASE_TAGS = [
    "electric guitar",
    "guitar shorts",
    "instrumental guitar",
    "public domain music",
    "traditional songs on guitar",
    "beginner guitar songbook",
    "guitar sheet music",
    "guitar tabs",
    "easy guitar songs",
    "Brian Streckfus",
]

HASHTAGS = "#Shorts #ElectricGuitar #GuitarShorts #InstrumentalGuitar #PublicDomain"

FOOTER = f"""
📘 From my book: {BOOK_TITLE}
{BOOK_URL}

🎼 Sheet Music Direct: https://www.sheetmusicdirect.com/en-US/Search.aspx?query=Brian%2BStreckfus
🌐 Website (catalog, sheet music, MP3 downloads): https://www.brianstreckfus.com
🖥️ Online Lessons (Trial): https://belairmusicstudios.com/faculty/brian-streckfus/
► All My Links: https://allmylinks.com/brianstreckfus

Instagram: https://www.instagram.com/brianstreckfus/
Twitter / X: https://twitter.com/BrianStreckfus
YouTube (main): https://www.youtube.com/user/woodenboxengineer
"""


def _srt_to_text(srt: str) -> str:
    lines = []
    for line in srt.splitlines():
        line = line.strip()
        if not line or line.isdigit() or "-->" in line:
            continue
        lines.append(line)
    return re.sub(r"\s+", " ", " ".join(lines)).strip()


def fetch(service, ids):
    data = {}
    if os.path.exists(TRANSCRIPTS_FILE):
        data = json.load(open(TRANSCRIPTS_FILE))
    resp = service.videos().list(part="snippet,contentDetails", id=",".join(ids)).execute()
    meta = {v["id"]: v for v in resp.get("items", [])}
    for vid in ids:
        v = meta.get(vid)
        if not v:
            print(f"✗ {vid}: not found")
            continue
        text, err = "", None
        try:
            tracks = service.captions().list(part="snippet", videoId=vid).execute().get("items", [])
            if tracks:
                body = service.captions().download(id=tracks[0]["id"], tfmt="srt").execute()
                text = _srt_to_text(body.decode("utf-8", "replace"))
        except Exception as e:
            err = str(e)
        data[vid] = {
            "published": v["snippet"]["publishedAt"],
            "title": v["snippet"]["title"],
            "duration": v["contentDetails"]["duration"],
            "transcript": text,
            "error": err,
        }
        print(f"{vid} [{data[vid]['duration']}] {text[:160] or err or '(no captions)'}")
    with open(TRANSCRIPTS_FILE, "w") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
    print(f"\nSaved {len(data)} transcripts -> {TRANSCRIPTS_FILE}")


def build_description(entry: dict) -> str:
    song = entry["song"]
    lines = [f"{song} on electric guitar 🎸", "", entry["blurb"], ""]
    if entry.get("notes"):
        lines += [entry["notes"], ""]
    hashtags = HASHTAGS
    if entry.get("pd_line"):
        lines += [entry["pd_line"], ""]
    else:
        hashtags = hashtags.replace(" #PublicDomain", "")
    lines.append(" ".join([hashtags] + entry.get("extra_hashtags", [])))
    return ("\n".join(lines) + "\n" + FOOTER).strip()


def build_tags(entry: dict) -> list:
    base = BASE_TAGS if entry.get("pd_line") else [t for t in BASE_TAGS if "public domain" not in t and "traditional" not in t]
    return youtube_api._cap_youtube_tag_list(entry.get("tags", []) + base, max_tags=25)


def apply(service, write: bool):
    plan = json.load(open(PLAN_FILE))
    for entry in plan:
        vid = entry["id"]
        title = entry["title"][:100]
        desc = build_description(entry)
        tags = build_tags(entry)
        print(f"\n=== {vid}  https://youtube.com/shorts/{vid}")
        print(f"Title: {title}")
        print(desc.split("\n📘")[0])
        print(f"Tags ({len(tags)}): {', '.join(tags)}")
        if not write:
            continue
        video = youtube_api.get_video_info(service, vid)
        snippet = video["snippet"]
        before_title = snippet.get("title", "")
        snippet.update({"title": title, "description": desc, "tags": tags})
        snippet.pop("localized", None)
        try:
            service.videos().update(part="snippet", body={"id": vid, "snippet": snippet}).execute()
            ok, err = True, None
            print("✓ updated")
        except Exception as e:
            ok, err = False, str(e)
            print(f"✗ {e}")
        youtube_api._append_change_log({
            "ok": ok,
            "action": "update_title_description_tags",
            "video_id": vid,
            "title": title,
            "before_title": before_title,
            "after_tags_count": len(tags),
            "after_desc_len": len(desc),
            "error": err,
            "quota_cost_estimate": 51,
        })
    if not write:
        print("\nDRY RUN. Re-run with --write to apply.")


def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fetch")
    f.add_argument("--ids", nargs="+", required=True)
    a = sub.add_parser("apply")
    a.add_argument("--write", action="store_true")
    args = p.parse_args()

    svc = youtube_api.get_authenticated_service()
    if args.cmd == "fetch":
        fetch(svc, args.ids)
    else:
        apply(svc, args.write)


if __name__ == "__main__":
    main()
