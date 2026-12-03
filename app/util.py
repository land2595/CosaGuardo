"""Funzioni di utilita' condivise tra i moduli di CosaGuardo."""

import json
import os
import re
import tempfile
import unicodedata

# Campi URL ammessi nella scheda di un titolo salvata da richieste client
SCHEDA_URL_FIELDS = ("watch_link", "tmdb_url", "poster", "backdrop")


def atomic_write_json(path: str, data, *, mode: int | None = None, indent: int | None = None,
                      ensure_ascii: bool = False) -> None:
    """Scrive un file JSON in modo atomico usando un file temporaneo univoco nella stessa cartella."""
    directory = os.path.dirname(path) or "."
    os.makedirs(directory, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=directory, prefix=".tmp-", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=ensure_ascii, indent=indent)
        if mode is not None:
            os.chmod(tmp, mode)
        os.replace(tmp, path)
    except Exception:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def norm(text: str) -> str:
    """Normalizza una stringa in ASCII minuscolo alfanumerico per confronti flessibili."""
    text = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def safe_url(url) -> str | None:
    """Accetta solo URL http:// o https:// (scarta schemi come javascript:)."""
    if not isinstance(url, str):
        return None
    u = url.strip()
    return u if u.startswith(("http://", "https://")) else None


def sanitize_scheda(scheda: dict | None, allowed_fields: tuple[str, ...]) -> dict:
    """Filtra una scheda tenendo solo i campi consentiti e ripulendo gli URL."""
    if not isinstance(scheda, dict):
        return {}
    out = {k: v for k, v in scheda.items() if k in allowed_fields}
    for k in SCHEDA_URL_FIELDS:
        if k in out and out[k] is not None:
            out[k] = safe_url(out[k])
    voti = out.get("voti")
    if isinstance(voti, dict):
        clean_voti = dict(voti)
        for src in ("imdb", "rt"):
            if isinstance(clean_voti.get(src), dict):
                sub = dict(clean_voti[src])
                if "url" in sub and sub["url"] is not None:
                    sub["url"] = safe_url(sub["url"])
                clean_voti[src] = sub
        out["voti"] = clean_voti
    return out


def cache_put(cache: dict, key, value, limit: int = 500) -> None:
    """Inserisce in un dict mantenendo la dimensione entro `limit` (scarta i piu' vecchi)."""
    cache.pop(key, None)
    while len(cache) >= limit:
        cache.pop(next(iter(cache)))
    cache[key] = value
