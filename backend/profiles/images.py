"""
Upload checks and optimisation for portfolio images.

Every upload is decoded with Pillow (the declared content type and extension
are not trusted), then re-encoded: this caps the size, fixes orientation and
drops all metadata, including EXIF GPS location.
"""
from io import BytesIO

from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.http import FileResponse, Http404, HttpResponse
from PIL import Image, ImageFilter, ImageOps, UnidentifiedImageError
from rest_framework.exceptions import ValidationError

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MIN_SHORT_SIDE = 400
MAX_LONG_SIDE = 2400
MAX_PIXELS = 60_000_000  # rejects decompression bombs before decoding

ALLOWED_FORMATS = {'JPEG': ('.jpg', 'image/jpeg'), 'PNG': ('.png', 'image/png'), 'WEBP': ('.webp', 'image/webp')}


def process_upload(upload) -> SimpleUploadedFile:
    if upload.size > MAX_UPLOAD_BYTES:
        raise ValidationError({'image': 'Images must be 10 MB or smaller.'})

    try:
        with Image.open(upload) as probe:
            fmt = probe.format
            if fmt not in ALLOWED_FORMATS:
                raise ValidationError({'image': 'Use a JPG, PNG or WebP image.'})
            if probe.width * probe.height > MAX_PIXELS:
                raise ValidationError({'image': 'This image is too large to process.'})
            probe.verify()
        upload.seek(0)
        with Image.open(upload) as img:
            img = ImageOps.exif_transpose(img)
            if min(img.size) < MIN_SHORT_SIDE:
                raise ValidationError(
                    {'image': f'Images must be at least {MIN_SHORT_SIDE} px on the shorter side.'}
                )
            return _encode(img, fmt)
    except ValidationError:
        raise
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise ValidationError({'image': 'This file is not a valid image.'})


def _encode(img, fmt) -> SimpleUploadedFile:
    """Caps the size and re-encodes without metadata."""
    img.thumbnail((MAX_LONG_SIDE, MAX_LONG_SIDE))
    out = BytesIO()
    if fmt == 'JPEG':
        img.convert('RGB').save(out, 'JPEG', quality=85, optimize=True, progressive=True)
    elif fmt == 'PNG':
        img.save(out, 'PNG', optimize=True)
    else:
        img.save(out, 'WEBP', quality=85)
    ext, content_type = ALLOWED_FORMATS[fmt]
    return SimpleUploadedFile(f'upload{ext}', out.getvalue(), content_type=content_type)


def crop_stored(name: str, box: dict) -> SimpleUploadedFile:
    """Crops a stored image to `box` ({x, y, width, height} as fractions 0–1 of
    the image) and returns a new file; the original is left untouched."""
    try:
        x, y = float(box['x']), float(box['y'])
        w, h = float(box['width']), float(box['height'])
    except (KeyError, TypeError, ValueError):
        raise ValidationError({'crop': 'Choose the area to keep.'})
    if not (0 <= x < 1 and 0 <= y < 1 and 0 < w <= 1 and 0 < h <= 1 and x + w <= 1.001 and y + h <= 1.001):
        raise ValidationError({'crop': 'The crop area must be inside the image.'})
    with default_storage.open(name) as stored, Image.open(stored) as img:
        fmt = img.format if img.format in ALLOWED_FORMATS else 'JPEG'
        left, top = round(x * img.width), round(y * img.height)
        right, bottom = min(img.width, round((x + w) * img.width)), min(img.height, round((y + h) * img.height))
        if min(right - left, bottom - top) < MIN_SHORT_SIDE:
            raise ValidationError(
                {'crop': f'The cropped image must be at least {MIN_SHORT_SIDE} px on the shorter side.'}
            )
        return _encode(img.crop((left, top, right, bottom)), fmt)


def serve_stored_image(name: str, *, public: bool):
    """Streams a stored image. Public (published) images may be cached by
    browsers and proxies; private ones only by the owner's browser."""
    if not name or not default_storage.exists(name):
        raise Http404
    ext = name.rsplit('.', 1)[-1].lower()
    content_type = {'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp'}.get(
        ext, 'application/octet-stream'
    )
    response = FileResponse(default_storage.open(name), content_type=content_type)
    response['Cache-Control'] = 'public, max-age=86400' if public else 'private, max-age=3600'
    response['X-Content-Type-Options'] = 'nosniff'
    return response


# Bump when the blur changes, so browsers fetch the new copy (?b= on its URL).
BLUR_VERSION = 2


def serve_blurred_image(name: str, *, public: bool):
    """A blurred, low-resolution copy of a stored image (exclusive content for
    non-premium viewers). Built from a 6 px thumbnail with flattened contrast,
    so only a wash of the main colours leaves the server."""
    if not name or not default_storage.exists(name):
        raise Http404
    with default_storage.open(name) as stored, Image.open(stored) as img:
        img = img.convert('RGB')
        ratio = img.height / img.width
        small = img.resize((6, max(1, round(6 * ratio))), Image.Resampling.BOX)
        big = small.resize((480, max(1, round(480 * ratio))), Image.Resampling.BICUBIC)
        big = big.filter(ImageFilter.GaussianBlur(40))
        # Pull everything towards the average colour: no shapes, just a tint.
        average = big.resize((1, 1), Image.Resampling.BOX).resize(big.size)
        big = Image.blend(big, average, 0.5)
        out = BytesIO()
        big.save(out, 'JPEG', quality=60)
    response = HttpResponse(out.getvalue(), content_type='image/jpeg')
    response['Cache-Control'] = 'public, max-age=86400' if public else 'private, max-age=3600'
    response['X-Content-Type-Options'] = 'nosniff'
    return response
