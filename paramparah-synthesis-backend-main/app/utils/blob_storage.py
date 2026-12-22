"""Blob storage — upload a generated PPTX to Azure Blob Storage.

Configuration (see app.core.config.settings):

    AZURE_STORAGE_CONNECTION_STRING   full connection string (preferred), OR
    AZURE_STORAGE_ACCOUNT_URL         e.g. https://<acct>.blob.core.windows.net
    AZURE_STORAGE_ACCOUNT_KEY         account key (used with ACCOUNT_URL)

    AZURE_BLOB_CONTAINER              target container (default: "edipptstorage")
    AZURE_BLOB_PUBLIC                 true -> permanent public URLs; else SAS links
    AZURE_SAS_EXPIRY_HOURS            read-SAS lifetime in hours (default: 168 = 7 days)

The blob is named after the deck title. On name collision a unique suffix is
appended (never overwrites), e.g.  "My Deck-20260702-143355.pptx".

Download link modes:
    - AZURE_BLOB_PUBLIC=true  → the container is made publicly readable and the
      plain blob URL is returned. It is PERMANENT (never expires, no token) but
      anyone with the URL can read the file.
    - otherwise               → a time-limited read-only SAS URL is returned.
"""

import re
from datetime import datetime, timedelta, timezone

from app.core.config import settings


def is_configured():
    """True if enough settings are present to attempt an upload."""
    return bool(
        settings.AZURE_STORAGE_CONNECTION_STRING
        or (settings.AZURE_STORAGE_ACCOUNT_URL and settings.AZURE_STORAGE_ACCOUNT_KEY)
    )


def sanitize_blob_name(title):
    """Turn a human deck title into a safe blob name (without extension)."""
    name = (title or 'presentation').strip()
    # Collapse whitespace to single underscores, drop characters that are
    # awkward in URLs / blob paths, keep it readable.
    name = re.sub(r'\s+', '_', name)
    name = re.sub(r'[^A-Za-z0-9._-]', '', name)
    name = name.strip('._-')
    return name or 'presentation'


def _get_container_client():
    from azure.storage.blob import BlobServiceClient

    conn = settings.AZURE_STORAGE_CONNECTION_STRING
    if conn:
        service = BlobServiceClient.from_connection_string(conn)
    else:
        account_url = settings.AZURE_STORAGE_ACCOUNT_URL
        account_key = settings.AZURE_STORAGE_ACCOUNT_KEY
        if not (account_url and account_key):
            raise RuntimeError(
                'Azure Blob not configured: set AZURE_STORAGE_CONNECTION_STRING, '
                'or AZURE_STORAGE_ACCOUNT_URL + AZURE_STORAGE_ACCOUNT_KEY.'
            )
        service = BlobServiceClient(account_url=account_url, credential=account_key)

    container = service.get_container_client(settings.AZURE_BLOB_CONTAINER)
    public = 'blob' if settings.AZURE_BLOB_PUBLIC else None
    try:
        container.create_container(public_access=public)
    except Exception:
        pass  # already exists
    # Ensure an existing container has the desired public access level.
    if public:
        try:
            container.set_container_access_policy(signed_identifiers={}, public_access='blob')
        except Exception:
            pass  # account may forbid public access; caller falls back to plain URL
    return container


def _account_key():
    """Resolve the storage account key from settings (direct field or connection string)."""
    key = settings.AZURE_STORAGE_ACCOUNT_KEY
    if key:
        return key
    conn = settings.AZURE_STORAGE_CONNECTION_STRING or ''
    for part in conn.split(';'):
        if part.strip().lower().startswith('accountkey='):
            return part.split('=', 1)[1].strip()
    return None


def _sas_url(blob_client, container_name):
    """Build a time-limited read-only SAS URL for `blob_client`.

    Returns (sas_url, expires_at_iso) or (plain_url, None) if a SAS can't be
    generated (e.g. no account key available).
    """
    from azure.storage.blob import generate_blob_sas, BlobSasPermissions

    account_key = _account_key()
    if not account_key:
        return blob_client.url, None

    expiry = datetime.now(timezone.utc) + timedelta(hours=settings.AZURE_SAS_EXPIRY_HOURS)

    token = generate_blob_sas(
        account_name=blob_client.account_name,
        container_name=container_name,
        blob_name=blob_client.blob_name,
        account_key=account_key,
        permission=BlobSasPermissions(read=True),
        expiry=expiry,
    )
    return f'{blob_client.url}?{token}', expiry.isoformat()


def _unique_blob_name(container, base):
    """Return a blob name that does not yet exist in the container."""
    candidate = f'{base}.pptx'
    if not container.get_blob_client(candidate).exists():
        return candidate

    stamp = datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')
    candidate = f'{base}-{stamp}.pptx'
    n = 1
    while container.get_blob_client(candidate).exists():
        candidate = f'{base}-{stamp}-{n}.pptx'
        n += 1
    return candidate


def upload_bytes(data, title):
    """Upload raw PPTX `data` (bytes) to Azure Blob named after `title`.

    Returns a dict: {'blob_name', 'url', 'sas_url', 'expires_at', 'container'}.
    Raises RuntimeError if storage is not configured.
    """
    if not is_configured():
        raise RuntimeError(
            'Azure Blob not configured — no upload performed. '
            'Set AZURE_STORAGE_CONNECTION_STRING (or ACCOUNT_URL + ACCOUNT_KEY).'
        )

    container = _get_container_client()
    base = sanitize_blob_name(title)
    blob_name = _unique_blob_name(container, base)

    content_type = (
        'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    )
    from azure.storage.blob import ContentSettings

    blob_client = container.get_blob_client(blob_name)
    blob_client.upload_blob(
        data,
        overwrite=False,
        content_settings=ContentSettings(content_type=content_type),
        metadata={'title': (title or '')[:1024]},
    )

    if settings.AZURE_BLOB_PUBLIC:
        # Container is public → the plain URL is permanent and needs no token.
        sas_url, expires_at = blob_client.url, None
    else:
        sas_url, expires_at = _sas_url(blob_client, container.container_name)

    return {
        'blob_name':  blob_name,
        'url':        blob_client.url,   # plain URL (permanent if public mode)
        'sas_url':    sas_url,           # ready-to-use download/preview link
        'expires_at': expires_at,        # SAS expiry (ISO 8601); None if permanent
        'container':  container.container_name,
    }


def upload_pptx(local_path, title):
    """Upload the PPTX at `local_path` to Azure Blob named after `title`."""
    with open(local_path, 'rb') as f:
        return upload_bytes(f.read(), title)
