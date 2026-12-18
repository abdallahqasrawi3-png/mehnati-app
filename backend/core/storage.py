"""Uploaded files saved in the database instead of the server's disk.

Free hosting disks (Render) are wiped on every restart and deploy, so uploaded photos disappeared.
Files are shrunk before saving (core.images), about 100-250 KB per photo. Files that already exist
on disk (the demo images that ship with the code) are still found.
"""
import mimetypes

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage, Storage
from django.utils.deconstruct import deconstructible
from django.utils.encoding import filepath_to_uri


@deconstructible
class DatabaseStorage(Storage):
    @property
    def disk(self):
        return FileSystemStorage()

    def _row(self, name):
        from .models import StoredFile

        return StoredFile.objects.filter(name=name.replace("\\", "/")).first()

    def _open(self, name, mode="rb"):
        row = self._row(name)
        return ContentFile(bytes(row.content), name=name) if row else self.disk.open(name, mode)

    def _save(self, name, content):
        from .models import StoredFile

        name = name.replace("\\", "/")
        content.seek(0)
        data = content.read()
        StoredFile.objects.create(
            name=name, content=data, size=len(data),
            content_type=mimetypes.guess_type(name)[0] or "application/octet-stream",
        )
        return name

    def exists(self, name):
        from .models import StoredFile

        return StoredFile.objects.filter(name=name.replace("\\", "/")).exists() or self.disk.exists(name)

    def delete(self, name):
        from .models import StoredFile

        if not StoredFile.objects.filter(name=name.replace("\\", "/")).delete()[0]:
            self.disk.delete(name)

    def size(self, name):
        row = self._row(name)
        return row.size if row else self.disk.size(name)

    def url(self, name):
        return settings.MEDIA_URL + filepath_to_uri(name.replace("\\", "/")).lstrip("/")
