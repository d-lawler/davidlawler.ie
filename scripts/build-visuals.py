#!/usr/bin/env python3
"""Shrinks the source media in visuals-assets/ for the /visuals page.

    python3 scripts/build-visuals.py

Reads   visuals-assets/images/*.png|jpg|webp   (stills, e.g. exported from Figma)
        visuals-assets/videos/**/*.mp4|mov     (screen recordings)
Writes  public/visuals-media/<name>.webp             (stills, at most 1000px on the long edge)
        public/visuals-media/<name>.mp4 + .webp      (silent 8-second loops and their first frame)
        app/utils/visuals.ts                   (the list the page reads)
        visuals-assets/.built.json             (which source each output was made from)

To take something off the page, move its file out of those two folders and run
this again. A still with the same name as a video is skipped: it is a frame of
that video. A leading "012_" on a file name is only there for sorting.

An output is only kept from an earlier run if .built.json says it was made from
the very file now behind it (same path, size and date) and is still the file
that was made then (same contents); a name alone can pass from one source to
another when files are added or removed, and an output can be put back from an
older commit. Without that record, everything is made again.

visuals-assets/ is not in the repo: the sources are large. Needs ImageMagick
(magick) and ffmpeg.
"""
import hashlib
import json
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'visuals-assets'
OUT = ROOT / 'public' / 'visuals-media'
LIST = ROOT / 'app' / 'utils' / 'visuals.ts'
RECORD = SOURCE / '.built.json'

STILL_EDGE = 1000   # px, long edge
CLIP_EDGE = 720     # px, long edge
CLIP_SECONDS = 8


def run(*args):
    return subprocess.run([str(a) for a in args], check=True, capture_output=True, text=True).stdout


def slug(path):
    name = re.sub(r'^\d+_', '', path.stem).lower()
    return re.sub(r'[^a-z0-9]+', '-', name).strip('-')


def position(path):
    # Where the still sat among the layers of the Figma page. Neighbours there
    # tend to be the same project, which the page uses to keep them apart.
    found = re.match(r'(\d+)_', path.name)
    return int(found.group(1)) if found else 0


def size(path):
    width, height = run('magick', 'identify', '-format', '%w %h', f'{path}[0]').split()
    return int(width), int(height)


def stamp(source):
    # What tells one source file from another, and from an earlier version of itself.
    stat = source.stat()
    return [source.relative_to(SOURCE).as_posix(), stat.st_size, stat.st_mtime_ns]


def load():
    try:
        return json.loads(RECORD.read_text())
    except (OSError, ValueError):
        return {}


def save(record):
    RECORD.write_text(json.dumps(record, indent=1, sort_keys=True) + '\n')


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def kept(record, target, mark):
    # Already there, made from this very file, and not replaced since.
    return target.exists() and record.get(target.name) == [*mark, digest(target)]


def make(record, target, mark, *command):
    # The old output is forgotten before it is replaced, so a run that stops
    # half-way cannot leave a broken file that passes for a finished one.
    if record.pop(target.name, None):
        save(record)
    run(*command)
    record[target.name] = [*mark, digest(target)]
    save(record)


# In both of these the source is noted before it is read. If it is replaced
# while its output is being made, the record still describes the file that
# was there before, and the next run makes the output again.
def still(record, source, target):
    mark = stamp(source)
    if not kept(record, target, mark):
        make(record, target, mark,
             'magick', source, '-resize', f'{STILL_EDGE}x{STILL_EDGE}>', '-quality', '78', target)


def clip(record, source, target, poster):
    mark = stamp(source)
    fresh = not kept(record, target, mark)
    if fresh:
        scale = f"scale='if(gt(iw,ih),min({CLIP_EDGE},iw),-2)':'if(gt(iw,ih),-2,min({CLIP_EDGE},ih))'"
        make(record, target, mark,
             'ffmpeg', '-y', '-loglevel', 'error', '-i', source, '-t', CLIP_SECONDS, '-an',
             '-vf', f'{scale},fps=24', '-c:v', 'libx264', '-crf', '30', '-preset', 'slow',
             '-pix_fmt', 'yuv420p', '-movflags', '+faststart', target)
    # The poster is checked on its own: a run that stopped between the two
    # leaves a finished clip with no poster, or with the last clip's.
    if fresh or not kept(record, poster, mark):
        make(record, poster, mark,
             'ffmpeg', '-y', '-loglevel', 'error', '-i', target, '-frames:v', '1', '-quality', '78', poster)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    record = load()
    # The files each visual owns: its image, and for a clip its video as well.
    items, made, owned = [], set(), set()

    images = sorted(p for p in (SOURCE / 'images').iterdir() if p.suffix.lower() in ('.png', '.jpg', '.jpeg', '.webp'))
    videos = sorted(p for p in (SOURCE / 'videos').rglob('*') if p.suffix.lower() in ('.mp4', '.mov'))
    # With nothing to build from, everything already published would be
    # cleared away and the page left empty. That is more likely the sources
    # not being where they should be than what was meant.
    if not images and not videos:
        raise SystemExit(f'No images or videos found in {SOURCE}: nothing was changed.')
    places = {slug(p): position(p) for p in reversed(images)}

    for source in videos:
        name = slug(source)
        if name in made:
            continue
        clip(record, source, OUT / f'{name}.mp4', OUT / f'{name}.webp')
        width, height = size(OUT / f'{name}.webp')
        items.append({'src': f'/visuals-media/{name}.webp', 'video': f'/visuals-media/{name}.mp4', 'width': width, 'height': height, 'place': places.get(name, 0)})
        made.add(name)
        owned |= {f'{name}.mp4', f'{name}.webp'}

    clips = set(made)
    for source in images:
        name = slug(source)
        if name in clips:
            continue
        # Two stills can share a layer name: both are kept.
        base, count = name, 1
        while name in made:
            count += 1
            name = f'{base}-{count}'
        still(record, source, OUT / f'{name}.webp')
        width, height = size(OUT / f'{name}.webp')
        items.append({'src': f'/visuals-media/{name}.webp', 'width': width, 'height': height, 'place': position(source)})
        made.add(name)
        owned.add(f'{name}.webp')

    # Anything left in public/visuals-media from an earlier run that no visual
    # owns now: it would otherwise go on being served. That includes the video
    # of a clip whose name has passed to a still.
    for old in OUT.iterdir():
        if old.name not in owned:
            old.unlink()
    save({name: source for name, source in record.items() if name in owned})

    lines = [
        '// Generated by scripts/build-visuals.py from visuals-assets/. Do not edit by hand.',
        '',
        'export interface Visual {',
        '    // The image, or the first frame of a video.',
        '    src: string',
        '    // A short silent loop, where there is one.',
        '    video?: string',
        '    width: number',
        '    height: number',
        '    // Its position among the layers of the Figma page it came from. Close',
        '    // numbers are usually the same project.',
        '    place: number',
        '}',
        '',
        'export const visuals: Visual[] = [',
    ]
    for item in items:
        fields = ', '.join(f'{key}: {json.dumps(value)}' for key, value in item.items())
        lines.append('    { ' + fields.replace('"', "'") + ' },')
    lines += [']', '']
    LIST.write_text('\n'.join(lines))

    total = sum(f.stat().st_size for f in OUT.iterdir())
    clips = sum(1 for item in items if 'video' in item)
    print(f'{len(items)} visuals ({clips} videos), {total / 1e6:.1f} MB in public/visuals-media')


if __name__ == '__main__':
    main()
