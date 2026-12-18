"""Serving uploaded files: first from the database, then from disk (demo images in the code)."""
from django.conf import settings
from django.http import Http404, HttpResponse
from django.views.static import serve

PRIVATE_PREFIXES = ("licenses/",)


def media_response(stored):
    response = HttpResponse(bytes(stored.content), content_type=stored.content_type)
    response["Content-Disposition"] = "inline"
    return response


def public_media(request, path):
    """Product and profile photos. Private files (licenses) are never served here."""
    from .models import StoredFile

    clean = path.replace("\\", "/").lstrip("/").lower()
    if ".." in clean or clean.startswith(PRIVATE_PREFIXES):
        raise Http404
    stored = StoredFile.objects.filter(name=path).first()
    response = media_response(stored) if stored else serve(request, path, document_root=settings.MEDIA_ROOT)
    # Names are random and never reused, so browsers may keep them.
    response["Cache-Control"] = "public, max-age=604800"
    response["X-Robots-Tag"] = "noindex, noimageindex"
    return response
