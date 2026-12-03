"""Le liste personali: la watchlist (cose che vorrei vedere) e i titoli ignorati.

- watchlist: titoli da vedere prima o poi, senza richiederli subito a Radarr/Sonarr.
- ignorati: film e serie che sicuramente non guarderai. Spariscono da tutte le sezioni e
  non vengono piu' suggeriti; si possono ripristinare dalla sezione "Le mie liste".

Sono salvate in /data/liste.json con una copia della scheda, come i gusti.
"""

import json
import logging
import os
import threading
from datetime import UTC, datetime

from .gusti import ID_RE, SCHEDA
from .util import atomic_write_json, sanitize_scheda

log = logging.getLogger("liste")

LISTE = ("watchlist", "ignorati")


class ListeError(ValueError):
    pass


class Liste:
    def __init__(self, data_dir: str):
        self.file = os.path.join(data_dir, "liste.json")
        self.data: dict = {nome: {} for nome in LISTE}
        self._lock = threading.Lock()
        try:
            with open(self.file, encoding="utf-8") as f:
                saved = json.load(f)
            for nome in LISTE:
                if isinstance(saved.get(nome), dict):
                    self.data[nome] = saved[nome]
        except (OSError, ValueError, AttributeError):
            pass

    def items(self, nome: str) -> list[dict]:
        """Dal piu' recente."""
        with self._lock:
            return sorted(self.data[nome].values(), key=lambda e: e.get("aggiunto_il") or "", reverse=True)

    def ids(self, nome: str) -> set[str]:
        with self._lock:
            return set(self.data[nome])

    def get(self, item_id: str) -> dict | None:
        with self._lock:
            return next((self.data[n][item_id] for n in LISTE if item_id in self.data[n]), None)

    def add(self, nome: str, item_id: str, scheda: dict | None) -> dict:
        """Aggiunge un titolo a una lista (e lo toglie dall'altra: o lo vuoi vedere o no)."""
        if nome not in LISTE:
            raise ListeError("Lista non valida.")
        if not ID_RE.match(item_id):
            raise ListeError("Titolo non valido.")
        with self._lock:
            current = next((self.data[n][item_id] for n in LISTE if item_id in self.data[n]), None) or {}
            entry = {**sanitize_scheda(current, SCHEDA), **sanitize_scheda(scheda, SCHEDA)}
            kind, _, tmdb = item_id.partition("-")
            entry |= {"id": item_id, "type": kind, "tmdb_id": int(tmdb)}
            if not entry.get("title"):
                raise ListeError("Manca il titolo.")
            entry["aggiunto_il"] = self.data[nome].get(item_id, {}).get("aggiunto_il") or \
                datetime.now(UTC).isoformat(timespec="seconds")
            for other in LISTE:
                if other != nome:
                    self.data[other].pop(item_id, None)
            self.data[nome][item_id] = entry
            self._save()
            return entry

    def remove(self, nome: str, item_id: str) -> bool:
        if nome not in LISTE:
            raise ListeError("Lista non valida.")
        with self._lock:
            if self.data[nome].pop(item_id, None) is None:
                return False
            self._save()
            return True

    def export_data(self) -> dict:
        with self._lock:
            return {nome: {k: dict(v) for k, v in self.data[nome].items()} for nome in LISTE}

    def restore(self, data: dict) -> dict[str, int]:
        if not isinstance(data, dict):
            raise ListeError("Formato delle liste non valido.")
        now = datetime.now(UTC).isoformat(timespec="seconds")
        restored: dict[str, dict] = {nome: {} for nome in LISTE}
        seen: set[str] = set()
        for nome in LISTE:
            raw = data.get(nome)
            if isinstance(raw, list):
                pairs = [(e.get("id"), e) for e in raw if isinstance(e, dict)]
            elif isinstance(raw, dict):
                pairs = list(raw.items())
            else:
                continue
            for item_id, val in pairs:
                if not isinstance(item_id, str) or not ID_RE.match(item_id) or not isinstance(val, dict):
                    continue
                if item_id in seen:
                    continue
                entry = sanitize_scheda(val, SCHEDA)
                kind, _, tmdb = item_id.partition("-")
                entry |= {"id": item_id, "type": kind, "tmdb_id": int(tmdb)}
                if not entry.get("title"):
                    continue
                entry["aggiunto_il"] = str(val.get("aggiunto_il") or now)
                restored[nome][item_id] = entry
                seen.add(item_id)
        with self._lock:
            self.data = restored
            self._save()
            return {nome: len(restored[nome]) for nome in LISTE}

    def _save(self) -> None:
        try:
            atomic_write_json(self.file, self.data)
        except OSError as e:
            log.warning("Impossibile salvare le liste: %s", e)
