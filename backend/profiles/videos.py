"""
Video uploads for videographers (portfolio and exclusive content).

Videos are not re-encoded: ffmpeg copies the streams into a web-friendly file
(MP4 with the index at the front, or WebM), dropping all metadata such as the
recording location, and takes a poster frame. The poster is stored as the
MediaItem's image, so focal point, blurring and the image endpoints all work
on it; the video file's storage name is kept in MediaItem.video.
"""
import re
import shutil
import subprocess
import tempfile
import uuid
from pathlib import Path

from django.core.files import File
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.http import FileResponse, Http404, HttpResponse, StreamingHttpResponse
from rest_framework.exceptions import ValidationError

MAX_VIDEO_BYTES = 200 * 1024 * 1024
# Portfolio clips are short; exclusive content has no length limit.
MAX_PORTFOLIO_SECONDS = 30
ALLOWED_EXTENSIONS = {'.mp4', '.m4v', '.mov', '.webm'}
CONTENT_TYPES = {'.mp4': 'video/mp4', '.webm': 'video/webm'}
FFMPEG_TIMEOUT = 300  # seconds; copying streams is fast, this only guards against hangs
CHUNK = 512 * 1024


def ffmpeg_available() -> bool:
    return shutil.which('ffmpeg') is not None and shutil.which('ffprobe') is not None


def duration_of(path) -> float | None:
    try:
        result = subprocess.run(
            ['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(path)],
            capture_output=True, text=True, timeout=60, check=False,
        )
        return float(result.stdout.strip())
    except (subprocess.TimeoutExpired, ValueError):
        return None


def _length(seconds: float) -> str:
    seconds = round(seconds)
    return f'{seconds // 60}:{seconds % 60:02d}'


def _run(args):
    try:
        result = subprocess.run(
            ['ffmpeg', '-v', 'error', '-y', *args], capture_output=True, timeout=FFMPEG_TIMEOUT, check=False
        )
    except subprocess.TimeoutExpired:
        return False
    return result.returncode == 0


def process_video(upload, user_id, max_seconds=None) -> tuple[str, SimpleUploadedFile]:
    """Stores a cleaned copy of an uploaded video and returns (storage name,
    poster image). Raises ValidationError for files that aren't usable videos
    or are longer than `max_seconds`."""
    ext = Path(upload.name or '').suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValidationError({'video': 'Upload an MP4, MOV or WebM video.'})
    if upload.size > MAX_VIDEO_BYTES:
        raise ValidationError({'video': f'Videos can be up to {MAX_VIDEO_BYTES // (1024 * 1024)} MB.'})
    if not ffmpeg_available():
        raise ValidationError({'video': 'Video uploads aren’t available on this server yet (ffmpeg is missing).'})

    out_ext = '.webm' if ext == '.webm' else '.mp4'
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / f'in{ext}'
        with open(source, 'wb') as fh:
            for chunk in upload.chunks():
                fh.write(chunk)
        cleaned = Path(tmp) / f'out{out_ext}'
        args = ['-i', str(source), '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy',
                '-map_metadata', '-1', '-map_chapters', '-1']
        if out_ext == '.mp4':
            args += ['-movflags', '+faststart']
        if not _run([*args, str(cleaned)]):
            raise ValidationError({'video': 'This file couldn’t be read as a video.'})
        if max_seconds is not None:
            seconds = duration_of(cleaned)
            if seconds is None:
                raise ValidationError({'video': 'This file couldn’t be read as a video.'})
            # Half a second of slack for container rounding.
            if seconds > max_seconds + 0.5:
                raise ValidationError(
                    {'video': f'Portfolio videos can be up to {max_seconds} seconds long; this one is {_length(seconds)}.'}
                )

        poster = Path(tmp) / 'poster.jpg'
        frame = ['-frames:v', '1', '-vf', "scale='min(1600,iw)':-2", '-q:v', '3', str(poster)]
        # A frame one second in avoids black fade-ins; very short clips use the first frame.
        if not (_run(['-ss', '1', '-i', str(cleaned), *frame]) and poster.exists()):
            if not _run(['-i', str(cleaned), *frame]):
                raise ValidationError({'video': 'This file couldn’t be read as a video.'})

        # Random name: the original filename (which can contain personal data) is dropped.
        with open(cleaned, 'rb') as fh:
            name = default_storage.save(f'videos/{user_id}/{uuid.uuid4().hex}{out_ext}', File(fh))
        poster_file = SimpleUploadedFile('poster.jpg', poster.read_bytes(), content_type='image/jpeg')
    return name, poster_file


def _chunks(fh, length):
    try:
        while length > 0:
            data = fh.read(min(CHUNK, length))
            if not data:
                break
            length -= len(data)
            yield data
    finally:
        fh.close()


def serve_video(request, name: str, *, public: bool):
    """Streams a stored video with HTTP range support (needed for seeking, and
    by Safari to play at all)."""
    if not name or not default_storage.exists(name):
        raise Http404
    size = default_storage.size(name)
    content_type = CONTENT_TYPES.get(Path(name).suffix.lower(), 'application/octet-stream')
    match = re.fullmatch(r'bytes=(\d*)-(\d*)', request.META.get('HTTP_RANGE', '').strip())

    if match and (match[1] or match[2]):
        if match[1]:
            start = int(match[1])
            end = min(int(match[2]) if match[2] else size - 1, size - 1)
        else:  # the last N bytes
            start, end = max(0, size - int(match[2])), size - 1
        if start > end:
            response = HttpResponse(status=416)
            response['Content-Range'] = f'bytes */{size}'
            return response
        fh = default_storage.open(name)
        fh.seek(start)
        response = StreamingHttpResponse(_chunks(fh, end - start + 1), status=206, content_type=content_type)
        response['Content-Range'] = f'bytes {start}-{end}/{size}'
        response['Content-Length'] = str(end - start + 1)
    else:
        response = FileResponse(default_storage.open(name), content_type=content_type)
        response['Content-Length'] = str(size)
    response['Accept-Ranges'] = 'bytes'
    response['Cache-Control'] = 'public, max-age=86400' if public else 'private, max-age=3600'
    response['X-Content-Type-Options'] = 'nosniff'
    return response
