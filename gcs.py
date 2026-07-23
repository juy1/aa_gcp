"""GCS helpers (moved verbatim) — local flat copy for the Node/Python bridge.

NOTE: this file is a copy of audit_contractors/src/audit_assistant/gcs.py,
adapted for standalone use (absolute `from config import` instead of the
package's relative `from .config import`), plus one added function
(upload_temp_to_bucket) that bridges web uploads saved to /tmp into the
existing upload_to_gcs_fsspec — not part of the original package file.
"""
from __future__ import annotations

import fsspec
from google.cloud import storage

from config import PROJECT_ID, BUCKET_NAME

def list_existing_audits() -> list[str]:
    client = storage.Client(project=PROJECT_ID)
    it = client.list_blobs(client.bucket(BUCKET_NAME), delimiter="/")
    for _ in it.pages:
        pass
    return [p.strip("/") for p in (it.prefixes or [])]


def upload_to_gcs_fsspec(uploaded_files, folder_name: str) -> list[str]:
    """Upload FileAdapter list to GCS. Returns gs:// URIs."""
    fs    = fsspec.filesystem("gs")
    uris: list[str] = []
    total = len(uploaded_files)
    print(f"📁 [GCS] Uploading {total} file(s) → '{folder_name}'")
    for i, f in enumerate(uploaded_files, 1):
        data = f.getvalue()
        uri  = f"gs://{BUCKET_NAME}/{folder_name}/{f.name}"
        print(f"   [{i}/{total}] {f.name}  ({len(data)/1024:.1f} KB)")
        try:
            with fs.open(uri, "wb") as out:
                out.write(data)
            uris.append(uri)
            print(f"   ✅ {uri}")
        except Exception as e:
            print(f"   ❌ {f.name}: {e}")
    print(f"Done: {len(uris)}/{total} uploaded.")
    return uris


def upload_temp_to_bucket(temp_path: str, original_name: str, folder_name: str) -> list[str]:
    """
    Web-upload bridge: reads a file already saved to local disk (e.g. by the
    Node server's /api/upload-temp route) and uploads it to GCS via the real
    upload_to_gcs_fsspec — same GCS-write logic ui.py's FileAdapter uses,
    just adapted for a file that came from disk instead of ipywidgets.

    temp_path:     local filesystem path (e.g. /var/tmp/1784...timestamp_test.pdf)
    original_name: the filename to use in GCS (e.g. "test.pdf" — NOT the
                    timestamp-prefixed temp filename)
    folder_name:   the GCS prefix to upload under (e.g. "bakara_test1")
    """
    class DiskFileAdapter:
        def __init__(self, path, name):
            self._path = path
            self.name = name

        def getvalue(self) -> bytes:
            with open(self._path, "rb") as f:
                return f.read()

    adapter = DiskFileAdapter(temp_path, original_name)
    return upload_to_gcs_fsspec([adapter], folder_name)