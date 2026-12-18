"""Prepare uploaded photos before saving them."""
import io
import uuid

from django.core.files.base import ContentFile
from PIL import Image, ImageDraw, ImageFont, ImageOps

MAX_SIDE = 1600


def prepare_image(upload, *, watermark=False):
    """Re-encode a validated upload as JPEG and give it a random name.

    Re-encoding removes hidden data (phone photos carry the GPS position of the home), shrinks the
    file, and product photos get a small «Mehnaty» mark so copied photos stay recognisable."""
    upload.seek(0)
    img = ImageOps.exif_transpose(Image.open(upload))
    if img.mode in ("RGBA", "LA", "P"):
        img = img.convert("RGBA")
        flat = Image.new("RGB", img.size, (255, 255, 255))
        flat.paste(img, mask=img.split()[-1])
        img = flat
    else:
        img = img.convert("RGB")
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    if watermark and min(img.size) >= 200:
        img = _mark(img)
    out = io.BytesIO()
    img.save(out, "JPEG", quality=82, optimize=True)
    return ContentFile(out.getvalue(), name=f"{uuid.uuid4().hex}.jpg")


def _mark(img, text="Mehnaty"):
    size = max(14, min(img.size) // 22)
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    font = ImageFont.load_default(size)
    left, top, right, bottom = draw.textbbox((0, 0), text, font=font)
    pos = (img.width - (right - left) - size, img.height - (bottom - top) - size)
    draw.text((pos[0] + 1, pos[1] + 1), text, font=font, fill=(0, 0, 0, 110))
    draw.text(pos, text, font=font, fill=(255, 255, 255, 170))
    return Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB")
