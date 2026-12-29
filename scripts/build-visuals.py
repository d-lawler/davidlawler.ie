#!/usr/bin/env python3
"""Shrinks one set of source media (main, loops, new or old) for the /visuals page.

    python3 scripts/build-visuals.py main
    python3 scripts/build-visuals.py loops
    python3 scripts/build-visuals.py new
    python3 scripts/build-visuals.py old

Reads   visuals-assets/<set>/images/*.png|jpg|webp   (stills)
        visuals-assets/<set>/videos/**/*.mp4|mov|gif (screen recordings, and GIFs, which become videos)
        visuals-assets/<set>/videos/**/*.webp        (see-through moving pieces: a video would fill them in)
Writes  public/visuals-media/<set>/<name>.webp         (stills, at most 1000px on the long edge)
        public/visuals-media/<set>/<name>.mp4 + .webp  (silent loops and their first frame: 8 seconds, or whole in main)
        public/visuals-media/<set>/<name>.webp + <name>-f2.webp ... (the frames of a see-through piece, one second each)
        app/data/visuals-<set>.ts                      (the list the page reads)
        visuals-assets/<set>/suggested.txt             (read, if there: names to mark as suggested)
        visuals-assets/<set>/added.txt                 (read, if there: names of the latest pieces, to look at on their own)
        visuals-assets/<set>/trims.txt                 (read, if there: a name, the size of its source, and how many pixels to cut off its left, top, right and bottom)
        visuals-assets/<set>/projects.txt              (read, if there: a name and the project it belongs to)
        visuals-assets/<set>/replaced.txt              (read, if there: a name and the newer one that replaces it)
        visuals-assets/<set>/.built.json               (which source each output was made from)

The page shows main. The others are for trying out, and are not in the repo.

To take something off the page, move its file out of those two folders (into
unused/, say) and run this again. A still with the same name as a video is skipped: it is a frame of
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
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SETS = ('main', 'loops', 'new', 'old')
if len(sys.argv) != 2 or sys.argv[1] not in SETS:
    raise SystemExit('Say which set to build: python3 scripts/build-visuals.py main (or loops, new or old)')
SET = sys.argv[1]
SOURCE = ROOT / 'visuals-assets' / SET
OUT = ROOT / 'public' / 'visuals-media' / SET
LIST = ROOT / 'app' / 'data' / f'visuals-{SET}.ts'
RECORD = SOURCE / '.built.json'

STILL_EDGE = 1000   # px, long edge
CLIP_EDGE = 720     # px, long edge
GIF_EDGE = 1600     # px, long edge: a GIF is a few stills in turn, often with small type
CLIP_SECONDS = None if SET == 'main' else 8  # these are finished edits, so they are kept whole
AT_ONCE = 5

lock = threading.Lock()  # held while the record is changed or written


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


def read_trims():
    listed = SOURCE / 'trims.txt'
    lines = listed.read_text().splitlines() if listed.exists() else []
    return {name: (width, [int(n) for n in cut]) for name, width, *cut in (line.split() for line in lines if line and line[0] != '#')}


TRIMS = read_trims()


def trim(source):
    # Only for a source of the size the cut was measured on: a new export may
    # have been cropped already.
    wanted, cut = TRIMS.get(slug(source), (None, None))
    if not wanted:
        return None
    found = run('ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', source).strip()
    if found != wanted:
        print(f'{source.name} is now {found}, not {wanted}: not trimmed. Check it and its line in trims.txt.')
        return None
    return cut


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def kept(record, target, mark):
    # Already there, made from this very file, and not replaced since.
    return target.exists() and record.get(target.name) == [*mark, digest(target)]


def make(record, target, mark, *command):
    # The old output is forgotten before it is replaced, so a run that stops
    # half-way cannot leave a broken file that passes for a finished one.
    with lock:
        if record.pop(target.name, None):
            save(record)
    run(*command)
    made = [*mark, digest(target)]
    with lock:
        record[target.name] = made
        save(record)


# In both of these the source is noted before it is read. If it is replaced
# while its output is being made, the record still describes the file that
# was there before, and the next run makes the output again.
def still(record, source, target):
    cut = trim(source)
    mark = [*stamp(source), *([cut] if cut else [])]
    if not kept(record, target, mark):
        left, top, right, bottom = cut or (0, 0, 0, 0)
        crop = ['-gravity', 'NorthWest', '-chop', f'{left}x{top}', '-gravity', 'SouthEast', '-chop', f'{right}x{bottom}', '+repage'] if cut else []
        make(record, target, mark,
             'magick', source, *crop, '-resize', f'{STILL_EDGE}x{STILL_EDGE}>', '-quality', '78', target)


def ready(source):
    # Already the size, rate, length and format the page wants, and silent:
    # shrinking it again would only make it worse.
    probe = json.loads(run('ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', source))
    if len(probe['streams']) != 1:
        return False
    video = probe['streams'][0]
    return (video['codec_name'] == 'h264' and video['pix_fmt'] == 'yuv420p' and video['r_frame_rate'] == '24/1'
            and max(video['width'], video['height']) <= CLIP_EDGE and (not CLIP_SECONDS or float(probe['format']['duration']) <= CLIP_SECONDS))


def clip(record, source, target, poster):
    cut = trim(source)
    mark = [*stamp(source), *([cut] if cut else [])]
    fresh = not kept(record, target, mark)
    if fresh:
        if not cut and ready(source):
            how = ['-c', 'copy']
        else:
            gif = source.suffix.lower() == '.gif'
            edge = GIF_EDGE if gif else CLIP_EDGE
            crop = 'crop=iw-{}:ih-{}:{}:{},'.format(cut[0] + cut[2], cut[1] + cut[3], cut[0], cut[1]) if cut else ''
            scale = f"scale='if(gt(iw,ih),min({edge},iw),-2)':'if(gt(iw,ih),-2,min({edge},ih))'"
            how = [*(['-t', CLIP_SECONDS] if CLIP_SECONDS else []), '-an', '-vf', f'{crop}{scale},fps=24', '-c:v', 'libx264', '-crf', '20' if gif else '30',
                   '-preset', 'slow', '-pix_fmt', 'yuv420p']
        make(record, target, mark,
             'ffmpeg', '-y', '-loglevel', 'error', '-i', source, *how, '-movflags', '+faststart', target)
    # The poster is checked on its own: a run that stopped between the two
    # leaves a finished clip with no poster, or with the last clip's.
    if fresh or not kept(record, poster, mark):
        make(record, poster, mark,
             'ffmpeg', '-y', '-loglevel', 'error', '-i', target, '-frames:v', '1', '-quality', '78', poster)


def moving(record, source, targets):
    mark = stamp(source)
    for i, target in enumerate(targets):
        if not kept(record, target, mark):
            # A frame only holds what changed since the last, so they are filled out before one is taken.
            make(record, target, mark, 'magick', source, '-coalesce', '(', '-clone', i, ')', '-delete', '0--2',
                 # The faintest shadow is cleared, or its cut-off edge shows as a box on the page.
                 '-channel', 'A', '-level', '3%,100%', '+channel',
                 '-resize', f'{STILL_EDGE}x{STILL_EDGE}>', '-quality', '82', target)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    record = load()
    # The files each visual owns: its image, and for a clip its video as well.
    items, jobs, made, owned = [], [], set(), set()
    listed = SOURCE / 'suggested.txt'
    suggested = set(listed.read_text().split()) if listed.exists() else set()

    listed = SOURCE / 'added.txt'
    added = set(listed.read_text().split()) if listed.exists() else set()

    listed = SOURCE / 'replaced.txt'
    replaced = dict(line.split() for line in listed.read_text().splitlines()) if listed.exists() else {}

    listed = SOURCE / 'projects.txt'
    projects = dict(line.split() for line in listed.read_text().splitlines()) if listed.exists() else {}

    def project(name):
        # The captures are all named after their site.
        return name.split('-')[0] if SET in ('loops', 'new') else projects.get(name)

    images = sorted(p for p in (SOURCE / 'images').iterdir() if p.suffix.lower() in ('.png', '.jpg', '.jpeg', '.webp'))
    videos = sorted(p for p in (SOURCE / 'videos').rglob('*') if p.suffix.lower() in ('.mp4', '.mov', '.gif', '.webp'))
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
        if source.suffix.lower() == '.webp':
            count = len(run('magick', 'identify', '-format', '%s\n', source).split())
            targets = [OUT / (f'{name}-f{i}.webp' if i > 1 else f'{name}.webp') for i in range(1, count + 1)]
            jobs.append((moving, record, source, targets))
            items.append({'src': f'/visuals-media/{SET}/{name}.webp', 'frames': [f'/visuals-media/{SET}/{target.name}' for target in targets], 'place': position(source)})
            made.add(name)
            owned |= {target.name for target in targets}
            continue
        jobs.append((clip, record, source, OUT / f'{name}.mp4', OUT / f'{name}.webp'))
        items.append({'src': f'/visuals-media/{SET}/{name}.webp', 'video': f'/visuals-media/{SET}/{name}.mp4', 'place': places.get(name, position(source)), **({'suggested': True} if name in suggested else {}), **({'replaced': True} if name in replaced else {})})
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
        jobs.append((still, record, source, OUT / f'{name}.webp'))
        items.append({'src': f'/visuals-media/{SET}/{name}.webp', 'place': position(source)})
        made.add(name)
        owned.add(f'{name}.webp')

    def work(job):
        job[0](*job[1:])
        return size(job[-1][0] if isinstance(job[-1], list) else job[-1])

    with ThreadPoolExecutor(AT_ONCE) as pool:
        for item, (width, height) in zip(items, pool.map(work, jobs)):
            item.update(width=width, height=height)

    # Anything left in public/visuals-media/<set> from an earlier run that no visual
    # owns now: it would otherwise go on being served. That includes the video
    # of a clip whose name has passed to a still.
    for old in OUT.iterdir():
        if old.name not in owned:
            old.unlink()
    save({name: source for name, source in record.items() if name in owned})

    for item in items:
        item['project'] = project(Path(item['src']).stem)
        if Path(item['src']).stem in added:
            item['added'] = True
    unknown = [Path(item['src']).stem for item in items if projects and not item['project']]
    if unknown:
        print('Not in projects.txt, so not kept apart from their own project:', *unknown)

    lines = [
        f'// Generated by scripts/build-visuals.py from visuals-assets/{SET}/. Do not edit by hand.',
        "import type { Visual } from '~/utils/visuals'",
        '',
        'export const visuals: Visual[] = [',
    ]
    for item in items:
        fields = ', '.join(f'{key}: {json.dumps(value)}' for key in ('src', 'video', 'frames', 'width', 'height', 'place', 'project', 'added', 'suggested', 'replaced') if (value := item.get(key)) is not None)
        lines.append('    { ' + fields.replace('"', "'") + ' },')
    lines += [']', '']
    LIST.write_text('\n'.join(lines))

    total = sum(f.stat().st_size for f in OUT.iterdir())
    clips = sum(1 for item in items if 'video' in item or 'frames' in item)
    print(f'{len(items)} visuals ({clips} videos), {total / 1e6:.1f} MB in public/visuals-media/{SET}')


if __name__ == '__main__':
    main()
