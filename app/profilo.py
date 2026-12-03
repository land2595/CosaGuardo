"""La memoria dei gusti usata dall'AI per "Suggeriti per te".

- testo: un profilo dei gusti in punti brevi. Lo riscrive l'AI a ogni aggiornamento dei
  suggerimenti (nella stessa richiesta, senza costi in piu'), tenendo conto di giudizi, note,
  titoli visti, liste e di come hai reagito ai suggerimenti precedenti. Si puo' leggere e
  correggere dalla pagina: l'AI conserva le correzioni.
- storico: i titoli gia' suggeriti, per non riproporli e per capire quali sono piaciuti.

Salvata in /data/profilo.json.
"""

import json
import logging
import os
import threading
from datetime import UTC, datetime

from .util import atomic_write_json

log = logging.getLogger("profilo")

TEXT_MAX = 3000       # caratteri del profilo
VERSION = 2           # dalla 2 la memoria scritta dall'AI si basa solo su mi piace, stelle e note
HISTORY_MAX = 1500    # titoli suggeriti ricordati


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="microseconds")


class Profilo:
    def __init__(self, data_dir: str):
        self.file = os.path.join(data_dir, "profilo.json")
        self.data: dict = {"testo": "", "aggiornato": None, "autore": None, "storico": [], "versione": VERSION}
        self._lock = threading.Lock()
        try:
            with open(self.file, encoding="utf-8") as f:
                saved = json.load(f)
            self.data |= saved
            if saved.get("versione", 1) < VERSION and saved.get("autore") == "ai":
                # Memoria scritta con le regole vecchie (poteva citare titoli mai giudicati): si ricrea
                self.data |= {"testo": "", "aggiornato": None, "autore": None}
            self.data["versione"] = VERSION
        except (OSError, ValueError):
            pass

    @property
    def text(self) -> str:
        with self._lock:
            return self.data.get("testo") or ""

    @property
    def history(self) -> list[dict]:
        """Dal suggerimento piu' recente."""
        with self._lock:
            return list(reversed(self.data.get("storico") or []))

    @property
    def history_ids(self) -> set[str]:
        with self._lock:
            return {h["id"] for h in self.data.get("storico") or []}

    @property
    def edited_by_user(self) -> str | None:
        """Quando l'hai corretto tu l'ultima volta (None se l'ultima versione e' dell'AI)."""
        with self._lock:
            return self.data["aggiornato"] if self.data.get("autore") == "utente" else None

    def public(self) -> dict:
        with self._lock:
            return {"testo": self.data.get("testo") or "", "aggiornato": self.data.get("aggiornato"),
                    "autore": self.data.get("autore"), "suggeriti": len(self.data.get("storico") or [])}

    def set_text(self, text: str, author: str) -> None:
        text = "\n".join(line.rstrip() for line in str(text or "").strip().splitlines())
        with self._lock:
            self.data |= {"testo": text[:TEXT_MAX], "aggiornato": _now(), "autore": author if text else None}
            self._save()

    def add_history(self, items: list[dict]) -> None:
        when = _now()[:10]
        with self._lock:
            storico = self.data.setdefault("storico", [])
            known = {h["id"] for h in storico}
            for it in items:
                if it.get("id") and it["id"] not in known:
                    known.add(it["id"])
                    storico.append({"id": it["id"], "title": it.get("title"), "year": it.get("year"),
                                    "type": it.get("type"), "data": when})
            del storico[:-HISTORY_MAX]
            self._save()

    def reset_history(self) -> None:
        with self._lock:
            self.data["storico"] = []
            self._save()

    def export_data(self) -> dict:
        with self._lock:
            return {
                "testo": self.data.get("testo") or "",
                "aggiornato": self.data.get("aggiornato"),
                "autore": self.data.get("autore"),
                "storico": [dict(h) for h in self.data.get("storico") or []],
                "versione": VERSION,
            }

    def restore(self, data: dict) -> None:
        if not isinstance(data, dict):
            raise TypeError("Formato del profilo non valido.")
        text = "\n".join(line.rstrip() for line in str(data.get("testo") or "").strip().splitlines())[:TEXT_MAX]
        author = data.get("autore") if data.get("autore") in ("ai", "utente") else ("utente" if text else None)
        storico = []
        seen: set[str] = set()
        for h in data.get("storico") or []:
            if isinstance(h, dict) and isinstance(h.get("id"), str) and h["id"] not in seen:
                seen.add(h["id"])
                storico.append({
                    "id": h["id"],
                    "title": h.get("title"),
                    "year": h.get("year"),
                    "type": h.get("type"),
                    "data": h.get("data"),
                })
        with self._lock:
            self.data = {
                "testo": text,
                "aggiornato": data.get("aggiornato") if text else None,
                "autore": author if text else None,
                "storico": storico[-HISTORY_MAX:],
                "versione": VERSION,
            }
            self._save()

    def _save(self) -> None:
        try:
            atomic_write_json(self.file, self.data)
        except OSError as e:
            log.warning("Impossibile salvare il profilo: %s", e)
