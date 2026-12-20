"""
Database logging handler.

Captures Python `logging` records and persists them to the `logs` table so
the admin page can display structured logs alongside the file-based logs.
"""
import logging
import queue
import re
import sys
import threading
import time
from datetime import datetime, timezone

from app.database import SessionLocal, LogEntry

# Past this many unwritten records, new ones are dropped rather than held.
_QUEUE_MAX = 5000

# Logger names we never want to persist (would create infinite loops or noise)
_EXCLUDED_LOGGERS = {
    "sqlalchemy.engine",
    "sqlalchemy.engine.Engine",
    "sqlalchemy.pool",
    "sqlalchemy.dialects",
    "sqlalchemy.orm",
}

_SENSITIVE_QUERY_RE = re.compile(
    r"([?&](?:player_token|token|password|api_key|apikey|secret)=)([^&\s\"]+)",
    re.IGNORECASE,
)


def _redact_sensitive_query_values(message: str) -> str:
    """Remove bearer tokens and other secrets from logged request URLs."""
    return _SENSITIVE_QUERY_RE.sub(r"\1[REDACTED]", message)


def _is_excluded_record(record: logging.LogRecord) -> bool:
    """Skip recursive/noisy records that are not useful in the admin log view."""
    if record.name in _EXCLUDED_LOGGERS or record.name.startswith("sqlalchemy"):
        return True

    if record.name == "uvicorn.access":
        path = getattr(record, "path", None)
        if path and str(path).startswith("/api/admin/logs"):
            return True

        # Uvicorn access records include the request path in args. Fall back to
        # the formatted message for compatibility with alternate access formats.
        args = record.args if isinstance(record.args, tuple) else ()
        if any(str(arg).startswith("/api/admin/logs") for arg in args):
            return True

        message = record.getMessage()
        if ' /api/admin/logs' in message or '"GET /api/admin/logs' in message:
            return True

    return False


class DatabaseLogHandler(logging.Handler):
    """A logging.Handler that writes records to the LogEntry table.

    Records are queued and written by one background thread. Uvicorn logs each
    request from the event loop, and a write there waits for a database
    connection that requests can't give back while the loop is waiting."""

    def __init__(self, level: int = logging.NOTSET) -> None:
        super().__init__(level)
        self._queue: queue.Queue = queue.Queue(maxsize=_QUEUE_MAX)
        self._writer: threading.Thread | None = None
        self._dropped = 0

    def emit(self, record: logging.LogRecord) -> None:
        if _is_excluded_record(record):
            return
        if getattr(record, "_db_log_persisted", False):
            return
        record._db_log_persisted = True

        try:
            entry = {
                "timestamp": datetime.fromtimestamp(record.created, timezone.utc).replace(tzinfo=None),
                "level": record.levelname,
                "logger_name": record.name,
                "message": _redact_sensitive_query_values(self.format(record)),
                "path": getattr(record, "path", None),
                "status_code": getattr(record, "status_code", None),
                "method": getattr(record, "method", None),
            }
        except Exception:
            self.handleError(record)
            return
        # Logging holds the handler's lock around emit, so one writer starts.
        if self._writer is None or not self._writer.is_alive():
            self._writer = threading.Thread(target=self._write_queued, name="db-log-writer", daemon=True)
            self._writer.start()
        try:
            self._queue.put_nowait(entry)
        except queue.Full:
            self._dropped += 1
            if self._dropped % 100 == 1:
                sys.stderr.write(f"[db-log] queue full; {self._dropped} record(s) not saved so far\n")

    def _write_queued(self) -> None:
        while True:
            entry = self._queue.get()
            try:
                session = SessionLocal()
                try:
                    session.add(LogEntry(**entry))
                    session.commit()
                finally:
                    session.close()
            except Exception as error:
                # The DB write failed (table missing, schema mismatch, locked,
                # etc.). Degrade to stderr so the message isn't lost: silently
                # swallowing it makes startup / test-env issues invisible.
                sys.stderr.write(
                    f"[db-log-fallback] {entry['level']} {entry['logger_name']}: {entry['message']} ({error!r})\n"
                )
            finally:
                self._queue.task_done()

    def drain(self, timeout: float = 5.0) -> bool:
        """Wait until everything queued has been written, or the time is up."""
        deadline = time.monotonic() + timeout
        while self._queue.unfinished_tasks:
            if time.monotonic() > deadline:
                return False
            time.sleep(0.01)
        return True


def drain_db_logging(timeout: float = 5.0) -> bool:
    """Finish writing queued logs: at shutdown, or before a test reads them."""
    handler = next((h for h in logging.getLogger().handlers if isinstance(h, DatabaseLogHandler)), None)
    return handler.drain(timeout) if handler else True


def install_db_logging(level: int = logging.INFO) -> None:
    """Attach one DB handler where app and server logs are emitted."""
    root = logging.getLogger()
    handler = next((h for h in root.handlers if isinstance(h, DatabaseLogHandler)), None)

    # Avoid attaching twice if reload occurs
    if handler is None:
        handler = DatabaseLogHandler(level=level)
        handler.setFormatter(logging.Formatter("%(message)s"))
        root.addHandler(handler)

    if root.level == logging.NOTSET or root.level > level:
        root.setLevel(level)

    for name in ("uvicorn", "uvicorn.error", "uvicorn.access", "fastapi"):
        logger = logging.getLogger(name)
        if not any(isinstance(h, DatabaseLogHandler) for h in logger.handlers):
            logger.addHandler(handler)
