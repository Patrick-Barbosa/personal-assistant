"""SQLite helper: stdlib only, WAL + foreign_keys, schema.sql bootstrap.

Cada usuário tem um arquivo próprio (USERS_DIR/<id>.db). O "usuário atual" vive
num thread-local definido pelo handler HTTP antes de abrir conexão. Com
TIBA_AUTH=off, tudo usa o DB_PATH legado (single-user local).
"""
import shutil
import sqlite3
import threading
from datetime import datetime
from pathlib import Path

from . import config

SCHEMA_PATH = Path(__file__).resolve().parent / "schema.sql"
_local = threading.local()


def set_current_user(user_id: str | None) -> None:
    _local.user_id = user_id


def current_user_id() -> str | None:
    return getattr(_local, "user_id", None)


def user_db_path(user_id: str) -> Path:
    return config.USERS_DIR / f"{user_id}.db"


def db_path() -> Path:
    user_id = current_user_id()
    if config.AUTH_ENABLED and user_id:
        return user_db_path(user_id)
    return config.DB_PATH


def attachments_dir() -> Path:
    """Pasta de anexos do usuário atual (ou a legada, no modo single-user)."""
    user_id = current_user_id()
    if config.AUTH_ENABLED and user_id:
        return config.ATTACHMENTS_DIR / user_id
    return config.ATTACHMENTS_DIR


def _connect_path(path: Path) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA busy_timeout = 5000;")
    return conn


def connect() -> sqlite3.Connection:
    if config.AUTH_ENABLED and not current_user_id():
        raise RuntimeError("sem usuário autenticado para abrir o banco")
    return _connect_path(db_path())


def init_db(path: Path | None = None) -> None:
    conn = _connect_path(path or db_path())
    try:
        with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
            conn.executescript(f.read())
        _migrate_tasks(conn)
        _migrate_habits_legacy(conn)
        _migrate_objetivos(conn)
        _seed_categories(conn)
        _fix_checks_fk(conn)
        conn.commit()
    finally:
        conn.close()


def init_db_for(user_id: str) -> None:
    init_db(user_db_path(user_id))


def migrate_legacy_into(user_id: str) -> None:
    """Copia o DB único antigo para o DB da conta inicial (uma vez, via backup API)."""
    target = user_db_path(user_id)
    if target.exists() or not config.DB_PATH.exists():
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    src = sqlite3.connect(str(config.DB_PATH))
    dst = sqlite3.connect(str(target))
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()


def migrate_legacy_attachments(user_id: str) -> None:
    origem = config.ATTACHMENTS_DIR
    destino = config.ATTACHMENTS_DIR / user_id
    if not origem.exists():
        return
    destino.mkdir(parents=True, exist_ok=True)
    for item in origem.iterdir():
        if item.is_file() and not (destino / item.name).exists():
            shutil.copy2(item, destino / item.name)


def _ensure_column(conn, table: str, column: str, ddl: str) -> bool:
    cols = {r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in cols:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}")
        return True
    return False


def _migrate_tasks(conn) -> None:
    """Additive migration for DBs created before newer task columns."""
    _ensure_column(conn, "tasks", "day_label", "TEXT")
    _ensure_column(conn, "tasks", "periodo", "TEXT")
    if _ensure_column(conn, "tasks", "semana", "TEXT"):
        _backfill_semana(conn)
    _ensure_column(conn, "tasks", "note_md", "TEXT NOT NULL DEFAULT ''")
    _ensure_column(conn, "tasks", "habit_id", "TEXT")
    _ensure_column(conn, "tasks", "categoria", "TEXT NOT NULL DEFAULT ''")
    _ensure_column(conn, "tasks", "objetivo_id", "TEXT")
    _ensure_column(conn, "tasks", "contribuicao", "REAL")
    _ensure_column(conn, "tasks", "done_at", "TEXT")
    _ensure_column(conn, "tasks", "urgente", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(conn, "habits", "meta", "REAL NOT NULL DEFAULT 0")
    _ensure_column(conn, "habits", "dias", "TEXT NOT NULL DEFAULT ''")
    _ensure_column(conn, "habits", "escudo_marco", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(conn, "habits", "archived_at", "TEXT")
    _ensure_column(conn, "habit_checks", "protegido", "INTEGER NOT NULL DEFAULT 0")
    if _ensure_column(conn, "habit_checks", "feito", "INTEGER NOT NULL DEFAULT 0"):
        conn.execute("UPDATE habit_checks SET feito = CASE WHEN valor > 0 THEN 1 ELSE 0 END")


def _backfill_semana(conn) -> None:
    """One-time: anchor existing planned/done tasks to a week.

    Habit tasks inherit the Monday of their habit_tasks date; the rest use
    the Monday of their last update. Backlog (todo) stays NULL = sem semana.
    """
    from datetime import timedelta

    def monday(iso: str) -> str:
        d = datetime.strptime(iso, "%Y-%m-%d").date()
        return (d - timedelta(days=d.weekday())).isoformat()

    try:
        links = conn.execute("SELECT task_id, data FROM habit_tasks").fetchall()
    except Exception:
        links = []
    for r in links:
        try:
            sem = monday(r["data"])
        except (TypeError, ValueError):
            continue
        conn.execute("UPDATE tasks SET semana = ? WHERE id = ? AND (semana IS NULL OR semana = '')", (sem, r["task_id"]))
    for r in conn.execute("SELECT id, updated_at FROM tasks WHERE task_column IN ('doing', 'done') AND (semana IS NULL OR semana = '')").fetchall():
        try:
            sem = monday((r["updated_at"] or "")[:10])
        except (TypeError, ValueError):
            sem = monday(datetime.now().strftime("%Y-%m-%d"))
        conn.execute("UPDATE tasks SET semana = ? WHERE id = ?", (sem, r["id"]))


def _migrate_objetivos(conn) -> None:
    """Additive migration: marcos, dependências e vínculo de tarefas/documentos.

    `schema.sql` já cria tudo do zero; aqui só garantimos que DBs antigos ganhem
    as colunas sem perder dado. Nada é renomeado nem apagado.
    """
    _ensure_column(conn, "tasks", "marco_id", "TEXT")
    _ensure_column(conn, "objetivo_anexos", "marco_id", "TEXT")
    _ensure_column(conn, "objetivo_anexos", "categoria", "TEXT NOT NULL DEFAULT ''")
    _ensure_column(conn, "objetivos", "retomar_em", "TEXT")
    _ensure_column(conn, "objetivos", "prioridade", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(conn, "objetivos", "motivo", "TEXT NOT NULL DEFAULT ''")
    # Backfill idempotente: prioridade 0 = ainda sem posição (DB antigo ou migração
    # interrompida). A fila começa na ordem em que a lista já aparecia, concluídos no fim.
    sem_posicao = conn.execute(
        "SELECT id FROM objetivos WHERE prioridade = 0 "
        "ORDER BY CASE WHEN status = 'concluido' THEN 1 ELSE 0 END, updated_at DESC, id"
    ).fetchall()
    if sem_posicao:
        base = conn.execute(
            "SELECT COALESCE(MAX(prioridade), 0) AS p FROM objetivos"
        ).fetchone()["p"]
        for posicao, row in enumerate(sem_posicao, 1):
            conn.execute(
                "UPDATE objetivos SET prioridade = ? WHERE id = ?", (base + posicao, row["id"])
            )


def _seed_categories(conn) -> None:
    conn.execute("CREATE TABLE IF NOT EXISTS categories (id TEXT PRIMARY KEY, nome TEXT NOT NULL, cor TEXT NOT NULL DEFAULT '#141414')")
    if conn.execute("SELECT COUNT(*) AS c FROM categories").fetchone()["c"] == 0:
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(categories)").fetchall()}
        now = datetime.now().isoformat(timespec="seconds")
        presets = [("trabalho", "Trabalho", "#141414"), ("estudo", "Estudo", "#5c5c5c"), ("pessoal", "Pessoal", "#ff8400"),
                   ("saude", "Saúde", "#8a8a8a"), ("ideia", "Ideia", "#fecc33"), ("habitos", "Hábitos", "#141414")]
        for cid, nome, cor in presets:
            if "created_at" in cols and "updated_at" in cols:
                conn.execute("INSERT OR IGNORE INTO categories (id, nome, cor, created_at, updated_at) VALUES (?, ?, ?, ?, ?)", (cid, nome, cor, now, now))
            elif "created_at" in cols:
                conn.execute("INSERT OR IGNORE INTO categories (id, nome, cor, created_at) VALUES (?, ?, ?, ?)", (cid, nome, cor, now))
            elif "updated_at" in cols:
                conn.execute("INSERT OR IGNORE INTO categories (id, nome, cor, updated_at) VALUES (?, ?, ?, ?)", (cid, nome, cor, now))
            else:
                conn.execute("INSERT OR IGNORE INTO categories (id, nome, cor) VALUES (?, ?, ?)", (cid, nome, cor))


def _migrate_habits_legacy(conn) -> None:
    """Real DBs may carry a pre-v0 habits table (titulo/cron_expr/...). Rebuild to v0, keeping rows."""
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(habits)").fetchall()}
    if "nome" in cols:
        return
    rows = conn.execute("SELECT * FROM habits").fetchall()
    conn.execute("ALTER TABLE habits RENAME TO habits_legacy")
    conn.execute(
        "CREATE TABLE habits (id TEXT PRIMARY KEY, nome TEXT NOT NULL, "
        "tipo TEXT NOT NULL DEFAULT 'binary', unidade TEXT NOT NULL DEFAULT '', "
        "meta REAL NOT NULL DEFAULT 0, dias TEXT NOT NULL DEFAULT '', "
        "escudo_marco INTEGER NOT NULL DEFAULT 0, archived_at TEXT, created_at TEXT NOT NULL)"
    )
    for r in rows:
        keys = r.keys()
        get = lambda k, d="": r[k] if k in keys and r[k] is not None else d
        tm = get("tipo_metrica")
        tipo = tm if tm in ("binary", "numeric") else "binary"
        conn.execute(
            "INSERT OR IGNORE INTO habits (id, nome, tipo, unidade, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (get("id"), get("nome", get("titulo", "Hábito")), tipo, get("unidade"), get("meta", 0) or 0, get("created_at", "")),
        )


def _fix_checks_fk(conn) -> None:
    """Legacy habit_checks may reference habits_legacy. Rebuild pointing at habits."""
    try:
        fks = conn.execute("PRAGMA foreign_key_list('habit_checks')").fetchall()
    except Exception:
        return
    if not fks or all(r["table"] == "habits" for r in fks):
        return
    conn.execute("PRAGMA foreign_keys = OFF")
    try:
        rows = conn.execute("SELECT habit_id, data, valor, feito FROM habit_checks").fetchall()
        conn.execute("ALTER TABLE habit_checks RENAME TO habit_checks_legacy")
        conn.execute(
            "CREATE TABLE habit_checks (habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE, "
            "data TEXT NOT NULL, valor REAL NOT NULL DEFAULT 0, feito INTEGER NOT NULL DEFAULT 0, "
            "PRIMARY KEY (habit_id, data))"
        )
        for r in rows:
            keys = r.keys()
            feito = r["feito"] if "feito" in keys else (1 if (r["valor"] or 0) > 0 else 0)
            conn.execute(
                "INSERT OR IGNORE INTO habit_checks (habit_id, data, valor, feito) "
                "SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM habits WHERE id = ?)",
                (r["habit_id"], r["data"], r["valor"] or 0, feito, r["habit_id"]),
            )
        conn.execute("DROP TABLE habit_checks_legacy")
    finally:
        conn.execute("PRAGMA foreign_keys = ON")


def rows_to_dicts(cursor) -> list[dict]:
    cols = [d[0] for d in cursor.description] if cursor.description else []
    return [dict(zip(cols, r)) for r in cursor.fetchall()]
