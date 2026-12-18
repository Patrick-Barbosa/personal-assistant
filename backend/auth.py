"""Contas e sessões web: cadastro, login, perfil e cookies.

Cada conta tem um SQLite próprio (`db.user_db_path`). Este módulo guarda só
credenciais/perfil no `auth.db`; senhas usam scrypt (stdlib) e do token de sessão
guardamos apenas o SHA-256. Nada aqui abre o banco de dados de tarefas.
"""
import base64
import binascii
import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import uuid
from datetime import datetime, timedelta

from . import config, db

SESSION_DAYS = 30
COOKIE_NAME = "tiba_session"

USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,31}$")
MIN_PASSWORD = 8
MAX_PASSWORD = 200
MAX_NOME = 60

SCRYPT_N = 2 ** 14
SCRYPT_R = 8
SCRYPT_P = 1

MAX_AVATAR_BYTES = 1024 * 1024

LOGIN_JANELA_MIN = 15
LOGIN_MAX_POR_USUARIO = 5
LOGIN_MAX_POR_IP = 10

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    nome TEXT NOT NULL DEFAULT '',
    pw_hash TEXT NOT NULL,
    avatar_mime TEXT,
    avatar_at TEXT,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS web_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_web_sessions_user ON web_sessions(user_id);
CREATE TABLE IF NOT EXISTS login_fails (
    chave TEXT NOT NULL,
    quando TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_fails_chave ON login_fails(chave, quando);
"""


class AuthError(Exception):
    """Falha esperada de cadastro/login (mensagem pode ir para a UI)."""


class RateLimited(AuthError):
    """Tentativas demais em pouco tempo; a UI mostra 429."""


def now_iso() -> str:
    return datetime.now().isoformat(timespec="seconds")


def _connect() -> sqlite3.Connection:
    config.AUTH_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(config.AUTH_DB_PATH), timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA busy_timeout = 5000;")
    return conn


def _hash_password(password: str) -> str:
    salt = os.urandom(16)
    dk = hashlib.scrypt(
        password.encode("utf-8"), salt=salt,
        n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=32,
    )
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${salt.hex()}${dk.hex()}"


def _verify_password(password: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt_hex, hash_hex = stored.split("$")
        if algo != "scrypt":
            return False
        dk = hashlib.scrypt(
            password.encode("utf-8"), salt=bytes.fromhex(salt_hex),
            n=int(n), r=int(r), p=int(p), dklen=len(bytes.fromhex(hash_hex)),
        )
        return hmac.compare_digest(dk.hex(), hash_hex)
    except (ValueError, TypeError):
        return False


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def normalize_username(value: str) -> str:
    return (value or "").strip().lower()


def _validate_username(username: str) -> None:
    if not USERNAME_RE.fullmatch(username):
        raise AuthError(
            "Usuário inválido: use 3–32 caracteres, começando por letra ou número "
            "(letras sem acento, números, ponto, hífen ou _)."
        )


def _validate_password(password: str) -> None:
    if len(password) < MIN_PASSWORD:
        raise AuthError(f"A senha precisa ter pelo menos {MIN_PASSWORD} caracteres.")
    if len(password) > MAX_PASSWORD:
        raise AuthError("Senha longa demais.")


def _validate_nome(nome: str) -> str:
    nome = (nome or "").strip()
    if len(nome) > MAX_NOME:
        raise AuthError(f"O nome pode ter no máximo {MAX_NOME} caracteres.")
    return nome


def public_user(row) -> dict:
    """Formato que o frontend consome (nunca inclui hash de senha)."""
    return {
        "id": row["id"],
        "username": row["username"],
        "nome": row["nome"],
        "avatar": bool(row["avatar_mime"]),
        "avatar_at": row["avatar_at"] or "",
    }


def get_user(user_id: str):
    conn = _connect()
    try:
        return conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    finally:
        conn.close()


def init() -> None:
    """Cria o auth.db e, no primeiro boot, a conta do dono a partir de TIBA_PASSWORD.

    A conta inicial herda o banco legado (DB_PATH) para ninguém perder dados.
    """
    conn = _connect()
    try:
        conn.executescript(SCHEMA)
        conn.commit()
        total = conn.execute("SELECT COUNT(*) AS c FROM users").fetchone()["c"]
        if total > 0:
            return
        if not config.TIBA_PASSWORD:
            return
        username = normalize_username(config.TIBA_USER) or "tiba"
        if not USERNAME_RE.fullmatch(username):
            username = "tiba"
        user_id = "u_" + uuid.uuid4().hex[:12]
        try:
            db.migrate_legacy_into(user_id)
            db.migrate_legacy_attachments(user_id)
        except Exception as e:  # banco legado corrompido não pode impedir o login
            print(f"[auth] migração do banco legado falhou: {e}")
            try:
                db.user_db_path(user_id).unlink(missing_ok=True)
            except OSError:
                pass
        db.init_db_for(user_id)
        conn.execute(
            "INSERT INTO users (id, username, nome, pw_hash, created_at) VALUES (?, ?, ?, ?, ?)",
            (user_id, username, _validate_nome(config.TIBA_NOME) or username,
             _hash_password(config.TIBA_PASSWORD), now_iso()),
        )
        conn.commit()
        print(f"[auth] conta inicial criada: {username}")
    finally:
        conn.close()


def ensure_user_db(user_id: str) -> None:
    if not db.user_db_path(user_id).exists():
        db.init_db_for(user_id)


def create_user(username: str, nome: str, password: str):
    username = normalize_username(username)
    _validate_username(username)
    _validate_password(password)
    nome = _validate_nome(nome) or username
    conn = _connect()
    try:
        if conn.execute("SELECT 1 FROM users WHERE username = ?", (username,)).fetchone():
            raise AuthError("Esse usuário já existe. Escolha outro ou entre na conta.")
        user_id = "u_" + uuid.uuid4().hex[:12]
        conn.execute(
            "INSERT INTO users (id, username, nome, pw_hash, created_at) VALUES (?, ?, ?, ?, ?)",
            (user_id, username, nome, _hash_password(password), now_iso()),
        )
        conn.commit()
    finally:
        conn.close()
    try:
        db.init_db_for(user_id)
    except Exception:
        conn = _connect()
        try:
            conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
            conn.commit()
        finally:
            conn.close()
        raise
    return get_user(user_id)


def _too_many_failures(conn, chave: str, limite: int) -> bool:
    desde = (datetime.now() - timedelta(minutes=LOGIN_JANELA_MIN)).isoformat(timespec="seconds")
    total = conn.execute(
        "SELECT COUNT(*) AS c FROM login_fails WHERE chave = ? AND quando >= ?",
        (chave, desde),
    ).fetchone()["c"]
    return total >= limite


def _registrar_falha(conn, chave: str) -> None:
    conn.execute("INSERT INTO login_fails (chave, quando) VALUES (?, ?)", (chave, now_iso()))


def authenticate(username: str, password: str, ip: str = ""):
    username = normalize_username(username)
    conn = _connect()
    try:
        if _too_many_failures(conn, f"u:{username}", LOGIN_MAX_POR_USUARIO) or (
            ip and _too_many_failures(conn, f"i:{ip}", LOGIN_MAX_POR_IP)
        ):
            raise RateLimited(
                f"Tentativas demais. Espere {LOGIN_JANELA_MIN} minutos e tente de novo."
            )
        row = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
        if not row or not _verify_password(password or "", row["pw_hash"]):
            _registrar_falha(conn, f"u:{username}")
            if ip:
                _registrar_falha(conn, f"i:{ip}")
            conn.commit()
            raise AuthError("Usuário ou senha incorretos.")
        conn.execute("DELETE FROM login_fails WHERE chave = ?", (f"u:{username}",))
        conn.commit()
        return row
    finally:
        conn.close()


def create_session(user_id: str) -> str:
    token = secrets.token_urlsafe(32)
    agora = datetime.now()
    expires = agora + timedelta(days=SESSION_DAYS)
    conn = _connect()
    try:
        # limpeza barata: sessões vencidas e falhas antigas saem no login
        conn.execute("DELETE FROM web_sessions WHERE expires_at <= ?", (agora.isoformat(timespec="seconds"),))
        conn.execute(
            "DELETE FROM login_fails WHERE quando <= ?",
            ((agora - timedelta(days=1)).isoformat(timespec="seconds"),),
        )
        conn.execute(
            "INSERT INTO web_sessions (token_hash, user_id, created_at, last_seen, expires_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (_token_hash(token), user_id, agora.isoformat(timespec="seconds"),
             agora.isoformat(timespec="seconds"), expires.isoformat(timespec="seconds")),
        )
        conn.commit()
    finally:
        conn.close()
    return token


def user_for_token(token: str | None):
    if not token:
        return None
    conn = _connect()
    try:
        row = conn.execute(
            "SELECT u.*, s.last_seen AS session_last_seen FROM web_sessions s "
            "JOIN users u ON u.id = s.user_id "
            "WHERE s.token_hash = ? AND s.expires_at > ?",
            (_token_hash(token), now_iso()),
        ).fetchone()
        if not row:
            return None
        if row["session_last_seen"] < (datetime.now() - timedelta(hours=1)).isoformat(timespec="seconds"):
            conn.execute(
                "UPDATE web_sessions SET last_seen = ? WHERE token_hash = ?",
                (now_iso(), _token_hash(token)),
            )
            conn.commit()
        return row
    finally:
        conn.close()


def revoke_session(token: str | None) -> None:
    if not token:
        return
    conn = _connect()
    try:
        conn.execute("DELETE FROM web_sessions WHERE token_hash = ?", (_token_hash(token),))
        conn.commit()
    finally:
        conn.close()


def revoke_other_sessions(user_id: str, token: str | None) -> None:
    """Ao trocar a senha, derruba os outros navegadores e mantém o atual."""
    conn = _connect()
    try:
        if token:
            conn.execute(
                "DELETE FROM web_sessions WHERE user_id = ? AND token_hash != ?",
                (user_id, _token_hash(token)),
            )
        else:
            conn.execute("DELETE FROM web_sessions WHERE user_id = ?", (user_id,))
        conn.commit()
    finally:
        conn.close()


def change_password(user_id: str, atual: str, nova: str) -> None:
    conn = _connect()
    try:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not row or not _verify_password(atual or "", row["pw_hash"]):
            raise AuthError("Senha atual incorreta.")
        _validate_password(nova or "")
        conn.execute(
            "UPDATE users SET pw_hash = ? WHERE id = ?",
            (_hash_password(nova), user_id),
        )
        conn.commit()
    finally:
        conn.close()


def update_profile(user_id: str, nome: str, username: str | None = None):
    nome = _validate_nome(nome)
    conn = _connect()
    try:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not row:
            raise AuthError("Conta não encontrada.")
        novo = normalize_username(username) if username is not None else row["username"]
        if novo != row["username"]:
            _validate_username(novo)
            if conn.execute(
                "SELECT 1 FROM users WHERE username = ? AND id != ?", (novo, user_id)
            ).fetchone():
                raise AuthError("Esse usuário já existe. Escolha outro.")
            conn.execute("UPDATE users SET username = ? WHERE id = ?", (novo, user_id))
            # Falhas antigas do login ficam para trás com o nome antigo.
            conn.execute("DELETE FROM login_fails WHERE chave = ?", (f"u:{novo}",))
        conn.execute("UPDATE users SET nome = ? WHERE id = ?", (nome, user_id))
        conn.commit()
    finally:
        conn.close()
    return get_user(user_id)


def avatar_path(user_id: str):
    return config.USERS_DIR / f"{user_id}.avatar"


def _detect_image(raw: bytes) -> str | None:
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if raw.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "image/webp"
    return None


def set_avatar(user_id: str, conteudo_base64: str):
    try:
        raw = base64.b64decode(conteudo_base64 or "", validate=True)
    except (binascii.Error, ValueError):
        raise AuthError("Imagem inválida. Envie um PNG, JPEG ou WebP.")
    if not raw:
        raise AuthError("Imagem vazia.")
    if len(raw) > MAX_AVATAR_BYTES:
        raise AuthError("Imagem grande demais (máximo 1 MB).")
    mime = _detect_image(raw)
    if not mime:
        raise AuthError("Formato não suportado. Envie PNG, JPEG ou WebP.")
    caminho = avatar_path(user_id)
    caminho.parent.mkdir(parents=True, exist_ok=True)
    caminho.write_bytes(raw)
    conn = _connect()
    try:
        conn.execute(
            "UPDATE users SET avatar_mime = ?, avatar_at = ? WHERE id = ?",
            (mime, now_iso(), user_id),
        )
        conn.commit()
    finally:
        conn.close()
    return get_user(user_id)


def delete_avatar(user_id: str):
    try:
        avatar_path(user_id).unlink(missing_ok=True)
    except OSError:
        pass
    conn = _connect()
    try:
        conn.execute(
            "UPDATE users SET avatar_mime = NULL, avatar_at = NULL WHERE id = ?",
            (user_id,),
        )
        conn.commit()
    finally:
        conn.close()
    return get_user(user_id)


def read_avatar(user_id: str) -> tuple[bytes, str] | None:
    row = get_user(user_id)
    if not row or not row["avatar_mime"]:
        return None
    caminho = avatar_path(user_id)
    if not caminho.is_file():
        return None
    return caminho.read_bytes(), row["avatar_mime"]


def cookie_header(token: str) -> tuple[str, str]:
    partes = [
        f"{COOKIE_NAME}={token}",
        "Path=/",
        "HttpOnly",
        "SameSite=Lax",
        f"Max-Age={SESSION_DAYS * 24 * 3600}",
    ]
    if config.COOKIE_SECURE:
        partes.insert(3, "Secure")
    return ("Set-Cookie", "; ".join(partes))


def clear_cookie_header() -> tuple[str, str]:
    partes = [f"{COOKIE_NAME}=", "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"]
    if config.COOKIE_SECURE:
        partes.insert(3, "Secure")
    return ("Set-Cookie", "; ".join(partes))


def token_from_cookie(cookie_header: str | None) -> str | None:
    if not cookie_header:
        return None
    for parte in cookie_header.split(";"):
        nome, _, valor = parte.strip().partition("=")
        if nome == COOKIE_NAME and valor:
            return valor
    return None


def _cli() -> None:
    """Emergência no console da Fly: listar contas e redefinir senha à mão.

    Uso: python3 -m backend.auth lista
         python3 -m backend.auth senha <usuario> <nova-senha>
    """
    import sys

    args = sys.argv[1:]
    if not args or args[0] not in ("lista", "senha"):
        print("uso: python3 -m backend.auth lista | senha <usuario> <nova-senha>")
        raise SystemExit(2)
    conn = _connect()
    try:
        conn.executescript(SCHEMA)
        conn.commit()
        if args[0] == "lista":
            for r in conn.execute("SELECT username, nome, created_at FROM users ORDER BY created_at").fetchall():
                print(f"{r['username']}\t{r['nome']}\t{r['created_at']}")
            return
        if len(args) != 3:
            print("uso: python3 -m backend.auth senha <usuario> <nova-senha>")
            raise SystemExit(2)
        username = normalize_username(args[1])
        row = conn.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone()
        if not row:
            print(f"usuário não encontrado: {username}")
            raise SystemExit(1)
        _validate_password(args[2])
        conn.execute(
            "UPDATE users SET pw_hash = ? WHERE id = ?",
            (_hash_password(args[2]), row["id"]),
        )
        conn.execute("DELETE FROM web_sessions WHERE user_id = ?", (row["id"],))
        conn.commit()
        print(f"senha de {username} redefinida; todas as sessões foram encerradas.")
    finally:
        conn.close()


if __name__ == "__main__":
    _cli()
