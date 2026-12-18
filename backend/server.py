"""Tiba web backend — stdlib only (http.server + sqlite3 + urllib).

Beginner version: chat sessions + flat kanban board. No vault, no voice, no search.

Run:  python3 -m backend.server
Env:  BACKEND_PORT=8000, DB_PATH, DEEPSEEK_API_KEY (see .env.example)
"""
import base64
import hmac
import json
import re
import uuid
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, urlparse

from . import agent, audio, auth, categories, config, db, habits, kanban, metrics, objetivos

# Rotas que respondem sem sessão. O resto de /api/ exige cookie (quando AUTH_ENABLED).
PUBLIC_API = {"/api/health", "/api/auth/me", "/api/auth/login", "/api/auth/signup", "/api/auth/logout"}


def now_iso() -> str:
    return datetime.now().isoformat(timespec="seconds")


def send_json(handler: BaseHTTPRequestHandler, status: int, obj, extra_headers=None) -> None:
    data = json.dumps(obj, ensure_ascii=False).encode()
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(data)))
    if not config.AUTH_ENABLED:
        # CORS aberto só no modo local; em produção o cookie SameSite já basta.
        handler.send_header("Access-Control-Allow-Origin", "*")
    for nome, valor in extra_headers or []:
        handler.send_header(nome, valor)
    handler.end_headers()
    handler.wfile.write(data)


def read_json(handler: BaseHTTPRequestHandler) -> dict:
    length = int(handler.headers.get("Content-Length") or 0)
    raw = handler.rfile.read(length) if length else b""
    if not raw:
        return {}
    try:
        return json.loads(raw.decode())
    except (json.JSONDecodeError, UnicodeDecodeError):
        return {}


def send_anexo(handler: BaseHTTPRequestHandler, anexo: dict, data: bytes, download: bool) -> None:
    """Imagem/PDF abrem no navegador; planilha/doc baixam. `?download=1` força download."""
    tipo = anexo.get("tipo")
    inline = tipo in ("imagem", "pdf") and not download
    handler.send_response(200)
    handler.send_header("Content-Type", anexo.get("mime") or "application/octet-stream")
    handler.send_header("Content-Length", str(len(data)))
    handler.send_header("Access-Control-Allow-Origin", "*")
    disposition = "inline" if inline else "attachment"
    handler.send_header(
        "Content-Disposition",
        f"{disposition}; filename*=UTF-8''{quote(anexo.get('nome') or 'anexo')}",
    )
    handler.end_headers()
    handler.wfile.write(data)


# Tipos servidos pelo build do Vite (dist/). Suficiente para o app; sem dependência nova.
STATIC_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
}


def send_static(handler: BaseHTTPRequestHandler, rel: str) -> bool:
    """Serve um arquivo de dist/ (quando SERVE_STATIC=1). Retorna False se não existir.

    A origem da API é a mesma da página; por isso só precisa de GET. Path traversal é
    barrado comparando o caminho resolvido com a raiz do build.
    """
    base = (config.ROOT / "dist").resolve()
    target = (base / rel).resolve()
    if not target.is_relative_to(base) or not target.is_file():
        return False
    data = target.read_bytes()
    handler.send_response(200)
    handler.send_header("Content-Type", STATIC_TYPES.get(target.suffix.lower(), "application/octet-stream"))
    handler.send_header("Content-Length", str(len(data)))
    handler.end_headers()
    handler.wfile.write(data)
    return True


def client_ip(handler: BaseHTTPRequestHandler) -> str:
    """IP real atrás do proxy da Fly; client_address como fallback local."""
    fly = (handler.headers.get("Fly-Client-IP") or "").strip()
    return fly or (handler.client_address[0] if handler.client_address else "")


def auth_payload(user, signup_code: bool = False) -> dict:
    return {
        "auth": True,
        "user": auth.public_user(user) if user else None,
        "signup_code": signup_code,
    }


def session_to_dict(r) -> dict:
    return {"id": r["id"], "title": r["titulo"], "created_at": r["created_at"], "updated_at": r["updated_at"]}


def message_to_dict(r) -> dict:
    return {"id": r["id"], "session_id": r["session_id"], "role": r["role"], "content": r["content"], "created_at": r["created_at"]}


def build_refs(conn, refs) -> str:
    """Expande menções @tarefa / #nota em contexto para o turno (não persiste)."""
    if not isinstance(refs, list):
        return ""
    parts = []
    for ref in refs[:8]:
        if not isinstance(ref, dict):
            continue
        kind, rid = ref.get("kind"), ref.get("id")
        if kind == "task":
            r = conn.execute("SELECT titulo, note_md, day_label, categoria FROM tasks WHERE id = ?", (rid,)).fetchone()
            if r:
                parts.append(f"[TAREFA {r['titulo']}]\n{(r['note_md'] or '(sem nota)')[:1500]}")
        elif kind == "daily":
            r = conn.execute("SELECT data, conteudo FROM daily_notes WHERE data = ?", (rid,)).fetchone()
            if r:
                parts.append(f"[NOTA {r['data']}]\n{(r['conteudo'] or '')[:1500]}")
    return "\n\n".join(parts)


def suggest_categories(conn) -> list[dict]:
    """Sugere categoria para notas sem categoria via IA. Não aplica — UI confirma."""
    from . import agent as _agent

    if not _agent._deepseek_key():
        raise RuntimeError("Configure DEEPSEEK_API_KEY no .env para organizar.")
    cats = categories.list_categories(conn)
    if not cats:
        return []
    rows = conn.execute(
        "SELECT id, titulo, substr(note_md, 1, 400) AS trecho FROM tasks "
        "WHERE note_md IS NOT NULL AND note_md != '' AND (categoria IS NULL OR categoria = '') "
        "ORDER BY updated_at DESC LIMIT 10"
    ).fetchall()
    if not rows:
        return []
    valid = ", ".join(f"{c['id']} ({c['nome']})" for c in cats)
    prompt = (
        f"Classifique cada nota em UMA categoria. Válidas: {valid}. "
        "Responda SÓ JSON: [{\"id\": \"...\", \"categoria\": \"...\"}].\n"
        + "\n".join(f"- {r['id']}: {r['titulo']} :: {r['trecho']}" for r in rows)
    )
    try:
        resp = _agent._chat_api([{"role": "user", "content": prompt}])
        text = resp["choices"][0]["message"].get("content", "").strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
        import json as _json

        out = _json.loads(text)
    except Exception as e:
        raise RuntimeError(f"IA não retornou classificação válida: {e}")
    ids = {c["id"] for c in cats}
    known = {r["id"] for r in rows}
    return [{"id": s.get("id"), "categoria": s.get("categoria")}
            for s in out if isinstance(s, dict) and s.get("id") in known and s.get("categoria") in ids]


class Handler(BaseHTTPRequestHandler):
    server_version = "TibaWeb/0.3"

    def log_message(self, *args) -> None:
        pass

    def open_request(self):
        """Resolve a sessão do cookie antes de abrir o banco.

        Devolve a URL parseada, ou None quando respondeu 401 (sessão ausente).
        A thread-local do db recebe o usuário da vez; em AUTH off, None = legado.
        """
        url = urlparse(self.path)
        self.current_user = None
        if not config.AUTH_ENABLED:
            db.set_current_user(None)
            return url
        if not url.path.startswith("/api/") or url.path in PUBLIC_API:
            db.set_current_user(None)
            return url
        token = auth.token_from_cookie(self.headers.get("Cookie"))
        user = auth.user_for_token(token)
        if not user:
            send_json(self, 401, {"error": "Sessão expirada. Entre de novo."})
            return None
        self.current_user = user
        db.set_current_user(user["id"])
        return url

    def handle_me(self) -> None:
        if not config.AUTH_ENABLED:
            return send_json(self, 200, {"auth": False, "user": None, "signup_code": False})
        token = auth.token_from_cookie(self.headers.get("Cookie"))
        user = auth.user_for_token(token)
        return send_json(self, 200, auth_payload(user, bool(config.SIGNUP_CODE)))

    def handle_login(self) -> None:
        if not config.AUTH_ENABLED:
            return send_json(self, 400, {"error": "Login desligado neste servidor (TIBA_AUTH=off)."})
        body = read_json(self)
        try:
            user = auth.authenticate(body.get("username") or "", body.get("password") or "", client_ip(self))
        except auth.RateLimited as e:
            return send_json(self, 429, {"error": str(e)})
        except auth.AuthError as e:
            return send_json(self, 401, {"error": str(e)})
        token = auth.create_session(user["id"])
        return send_json(self, 200, auth_payload(user), [auth.cookie_header(token)])

    def handle_signup(self) -> None:
        if not config.AUTH_ENABLED:
            return send_json(self, 400, {"error": "Cadastro desligado neste servidor (TIBA_AUTH=off)."})
        body = read_json(self)
        if config.SIGNUP_CODE and not hmac.compare_digest(
            str(body.get("code") or ""), config.SIGNUP_CODE
        ):
            return send_json(self, 403, {"error": "Código de cadastro incorreto."})
        try:
            user = auth.create_user(
                body.get("username") or "", body.get("nome") or "", body.get("password") or ""
            )
        except auth.AuthError as e:
            return send_json(self, 400, {"error": str(e)})
        token = auth.create_session(user["id"])
        return send_json(self, 201, auth_payload(user, bool(config.SIGNUP_CODE)), [auth.cookie_header(token)])

    def handle_logout(self) -> None:
        token = auth.token_from_cookie(self.headers.get("Cookie"))
        auth.revoke_session(token)
        return send_json(self, 200, {"ok": True}, [auth.clear_cookie_header()])

    def send_avatar(self) -> None:
        found = auth.read_avatar(self.current_user["id"])
        if not found:
            return send_json(self, 404, {"error": "Sem foto de perfil."})
        data, mime = found
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        if not config.AUTH_ENABLED:
            self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self) -> None:
        url = self.open_request()
        if url is None:
            return
        path = url.path
        if path == "/api/health":
            return send_json(self, 200, {
                "ok": True,
                "auth": config.AUTH_ENABLED,
                "agent": bool(agent._deepseek_key()),
            })
        if path == "/api/auth/me":
            return self.handle_me()
        if path == "/api/profile/avatar" and self.current_user:
            return self.send_avatar()
        if config.SERVE_STATIC and not path.startswith("/api/"):
            if send_static(self, path.lstrip("/") or "index.html"):
                return
        conn = db.connect()
        try:
            if path == "/api/sessions":
                rows = conn.execute("SELECT * FROM sessions ORDER BY updated_at DESC").fetchall()
                return send_json(self, 200, [session_to_dict(r) for r in rows])
            m = re.fullmatch(r"/api/sessions/([^/]+)/messages", path)
            if m:
                rows = conn.execute("SELECT * FROM messages WHERE session_id = ? ORDER BY id", (m.group(1),)).fetchall()
                return send_json(self, 200, [message_to_dict(r) for r in rows])
            if path == "/api/board":
                return send_json(self, 200, kanban.current_board(conn))
            if path == "/api/semana/pendencias":
                return send_json(self, 200, kanban.list_pendencias(conn))
            if path == "/api/habits":
                qs = parse_qs(url.query)
                incluir = (qs.get("arquivados") or [""])[0] in ("1", "true", "True")
                return send_json(self, 200, habits.list_habits(conn, (qs.get("data") or [""])[0], incluir))
            if path == "/api/hoje":
                qs = parse_qs(url.query)
                data = (qs.get("data") or [""])[0]
                habits.ensure_habit_tasks(conn, data)
                return send_json(self, 200, habits.get_hoje(conn, data))
            if path == "/api/agent":
                return send_json(self, 200, agent.get_agent_config(conn))
            if path == "/api/categorias":
                return send_json(self, 200, categories.list_categories(conn))
            if path == "/api/metricas":
                qs = parse_qs(url.query)
                return send_json(self, 200, metrics.get_metricas(conn, (qs.get("data") or [""])[0]))
            if path == "/api/objetivos":
                return send_json(self, 200, objetivos.list_objetivos(conn))
            m = re.fullmatch(r"/api/objetivos/([^/]+)", path)
            if m:
                try:
                    return send_json(self, 200, objetivos.get_objetivo(conn, m.group(1)))
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/anexos/([^/]+)", path)
            if m:
                try:
                    anexo, data = objetivos.get_anexo(conn, m.group(1))
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
                download = (parse_qs(url.query).get("download") or [""])[0] in ("1", "true")
                return send_anexo(self, anexo, data, download)
            if path == "/api/notas":
                trows = conn.execute(
                    "SELECT id, titulo, note_md, categoria, day_label, task_column, created_at, updated_at FROM tasks "
                    "WHERE note_md IS NOT NULL AND note_md != '' ORDER BY updated_at DESC"
                ).fetchall()
                drows = conn.execute("SELECT data, conteudo, updated_at FROM daily_notes ORDER BY data DESC LIMIT 60").fetchall()
                return send_json(self, 200, {
                    "tarefas": [
                        {"id": r["id"], "titulo": r["titulo"], "note_md": r["note_md"], "categoria": r["categoria"] or "",
                         "day_label": r["day_label"], "column": r["task_column"], "created_at": r["created_at"], "updated_at": r["updated_at"]}
                        for r in trows
                    ],
                    "diarias": [{"data": r["data"], "conteudo": r["conteudo"], "updated_at": r["updated_at"]} for r in drows],
                })
            return send_json(self, 404, {"error": f"GET desconhecido: {path}"})
        finally:
            conn.close()

    def do_POST(self) -> None:
        url = self.open_request()
        if url is None:
            return
        path = url.path
        if path == "/api/auth/login":
            return self.handle_login()
        if path == "/api/auth/signup":
            return self.handle_signup()
        if path == "/api/auth/logout":
            return self.handle_logout()
        if path == "/api/profile" and self.current_user:
            body = read_json(self)
            try:
                user = auth.update_profile(
                    self.current_user["id"],
                    body.get("nome") or "",
                    body.get("username"),
                )
            except auth.AuthError as e:
                return send_json(self, 400, {"error": str(e)})
            return send_json(self, 200, auth.public_user(user))
        if path == "/api/profile/avatar" and self.current_user:
            body = read_json(self)
            try:
                user = auth.set_avatar(self.current_user["id"], body.get("conteudo_base64") or "")
            except auth.AuthError as e:
                return send_json(self, 400, {"error": str(e)})
            return send_json(self, 200, auth.public_user(user))
        if path == "/api/profile/password" and self.current_user:
            body = read_json(self)
            try:
                auth.change_password(
                    self.current_user["id"],
                    body.get("atual") or "",
                    body.get("nova") or "",
                )
            except auth.AuthError as e:
                return send_json(self, 400, {"error": str(e)})
            token = auth.token_from_cookie(self.headers.get("Cookie"))
            auth.revoke_other_sessions(self.current_user["id"], token)
            return send_json(self, 200, {"ok": True})
        conn = db.connect()
        try:
            if path == "/api/sessions":
                body = read_json(self)
                sid = f"s_{uuid.uuid4().hex[:12]}"
                title = (body.get("title") or "Nova Conversa").strip()
                now = now_iso()
                conn.execute("INSERT INTO sessions (id, titulo, created_at, updated_at) VALUES (?, ?, ?, ?)", (sid, title, now, now))
                conn.commit()
                return send_json(self, 201, {"id": sid, "title": title, "created_at": now, "updated_at": now})
            if path == "/api/chat":
                body = read_json(self)
                sid, content = body.get("session_id", ""), (body.get("content") or "").strip()
                if not sid or not content:
                    return send_json(self, 400, {"error": "session_id e content são obrigatórios"})
                refs = build_refs(conn, body.get("refs") or [])
                if not conn.execute("SELECT 1 FROM sessions WHERE id = ?", (sid,)).fetchone():
                    conn.execute("INSERT INTO sessions (id, titulo, created_at, updated_at) VALUES (?, ?, ?, ?)", (sid, agent.quick_title(content), now_iso(), now_iso()))
                conn.execute("INSERT INTO messages (session_id, role, content, created_at) VALUES (?, 'user', ?, ?)", (sid, content, now_iso()))
                conn.commit()
                try:
                    answer = agent.run_turn(sid, content, refs)
                except Exception as e:
                    answer = f"Erro no agente: {e}"
                conn.execute("INSERT INTO messages (session_id, role, content, created_at) VALUES (?, 'assistant', ?, ?)", (sid, answer, now_iso()))
                first = conn.execute("SELECT COUNT(*) AS c FROM messages WHERE session_id = ? AND role = 'user'", (sid,)).fetchone()["c"]
                new_title = None
                if first <= 1:
                    new_title = agent.quick_title(content)
                    conn.execute("UPDATE sessions SET titulo = ? WHERE id = ?", (new_title, sid))
                conn.execute("UPDATE sessions SET updated_at = ? WHERE id = ?", (now_iso(), sid))
                conn.commit()
                um = conn.execute("SELECT * FROM messages WHERE session_id = ? AND role = 'user' ORDER BY id DESC LIMIT 1", (sid,)).fetchone()
                am = conn.execute("SELECT * FROM messages WHERE session_id = ? AND role = 'assistant' ORDER BY id DESC LIMIT 1", (sid,)).fetchone()
                return send_json(self, 200, {"user_message": message_to_dict(um), "assistant_message": message_to_dict(am), "updated_session_title": new_title})
            if path == "/api/stt":
                body = read_json(self)
                try:
                    raw = base64.b64decode(body.get("audio_b64") or "", validate=True)
                except Exception:
                    return send_json(self, 400, {"error": "audio_b64 inválido"})
                if not raw:
                    return send_json(self, 400, {"error": "audio_b64 é obrigatório"})
                try:
                    text = audio.transcribe(raw, body.get("mime") or "")
                except (ValueError, RuntimeError) as e:
                    return send_json(self, 400, {"error": str(e)})
                return send_json(self, 200, {"text": text})
            if path == "/api/tasks":
                body = read_json(self)
                try:
                    t = kanban.create_task(conn, body.get("titulo", ""), body.get("column") or "todo")
                    return send_json(self, 201, t)
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
            if path == "/api/objetivos":
                try:
                    return send_json(self, 201, objetivos.create_objetivo(conn, read_json(self)))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
            if path == "/api/objetivos/prioridade":
                try:
                    body = read_json(self)
                    return send_json(self, 200, objetivos.set_prioridade(
                        conn,
                        body.get("ids"),
                        (body.get("objetivo_id") or "").strip(),
                        body.get("nota") or "",
                    ))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/status", path)
            if m:
                try:
                    body = read_json(self)
                    return send_json(self, 200, objetivos.set_status(
                        conn,
                        m.group(1),
                        (body.get("status") or "").strip(),
                        body.get("retomar_em"),
                        body.get("nota") or "",
                    ))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/foco", path)
            if m:
                try:
                    return send_json(self, 200, objetivos.set_foco(conn, m.group(1), read_json(self)))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/concluir", path)
            if m:
                try:
                    return send_json(self, 200, objetivos.concluir(conn, m.group(1), read_json(self)))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/reabrir", path)
            if m:
                try:
                    return send_json(self, 200, objetivos.reabrir(conn, m.group(1)))
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/resultados", path)
            if m:
                try:
                    return send_json(self, 201, objetivos.add_resultado(conn, m.group(1), read_json(self)))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/tarefas", path)
            if m:
                try:
                    return send_json(self, 201, objetivos.add_tarefa(conn, m.group(1), read_json(self)))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/vincular", path)
            if m:
                try:
                    return send_json(self, 200, objetivos.vincular_tarefa(conn, m.group(1), read_json(self)))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/tarefas/([^/]+)/alternar", path)
            if m:
                try:
                    return send_json(self, 200, objetivos.alternar_tarefa(conn, m.group(1), m.group(2), bool(read_json(self).get("feito"))))
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/tarefas/([^/]+)/marco", path)
            if m:
                try:
                    return send_json(self, 200, objetivos.set_task_marco(conn, m.group(1), m.group(2), read_json(self)))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/marcos", path)
            if m:
                try:
                    return send_json(self, 201, objetivos.create_marco(conn, m.group(1), read_json(self)))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/marcos/([^/]+)/concluir", path)
            if m:
                try:
                    return send_json(self, 200, objetivos.concluir_marco(conn, m.group(1), m.group(2), read_json(self)))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/marcos/([^/]+)/reabrir", path)
            if m:
                try:
                    return send_json(self, 200, objetivos.reabrir_marco(conn, m.group(1), m.group(2)))
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/marcos/([^/]+)/anexos", path)
            if m:
                try:
                    body = read_json(self)
                    body["marco_id"] = m.group(2)
                    return send_json(self, 201, objetivos.add_anexo(conn, m.group(1), body))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/anexos", path)
            if m:
                try:
                    return send_json(self, 201, objetivos.add_anexo(conn, m.group(1), read_json(self)))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/tasks/([^/]+)/move", path)
            if m:
                body = read_json(self)
                try:
                    t = kanban.move_task(conn, m.group(1), body.get("column", "todo"), int(body.get("index") or 0))
                    habits.sync_task_done(conn, m.group(1), t["column"] == "done")
                    return send_json(self, 200, t)
                except (ValueError, LookupError) as e:
                    return send_json(self, 400, {"error": str(e)})
            m = re.fullmatch(r"/api/tasks/([^/]+)/place", path)
            if m:
                body = read_json(self)
                try:
                    t = kanban.place_task(conn, m.group(1), body.get("dest") or "backlog", int(body.get("index") or 0), body.get("semana") or "")
                    habits.sync_task_done(conn, m.group(1), t["column"] == "done")
                    return send_json(self, 200, t)
                except (ValueError, LookupError) as e:
                    return send_json(self, 400, {"error": str(e)})
            m = re.fullmatch(r"/api/tasks/([^/]+)/hoje", path)
            if m:
                body = read_json(self)
                try:
                    t = kanban.place_today(conn, m.group(1), body.get("periodo") or "", body.get("data") or "")
                    return send_json(self, 200, t)
                except (ValueError, LookupError) as e:
                    return send_json(self, 400, {"error": str(e)})
            if path == "/api/habits":
                body = read_json(self)
                try:
                    h = habits.create_habit(conn, body.get("nome", ""), body.get("tipo") or "binary", body.get("unidade") or "", body.get("meta") or 0, body.get("dias") or "")
                    return send_json(self, 201, h)
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
            if path == "/api/categorias":
                body = read_json(self)
                try:
                    return send_json(self, 201, categories.create_category(conn, body.get("nome", ""), body.get("cor") or "#141414"))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
            m = re.fullmatch(r"/api/habits/([^/]+)/arquivar", path)
            if m:
                body = read_json(self)
                try:
                    return send_json(self, 200, habits.set_arquivado(conn, m.group(1), bool(body.get("arquivado"))))
                except (ValueError, LookupError) as e:
                    return send_json(self, 400, {"error": str(e)})
            m = re.fullmatch(r"/api/habits/([^/]+)/check", path)
            if m:
                body = read_json(self)
                try:
                    return send_json(self, 200, habits.set_check(conn, m.group(1), body.get("data") or "", body))
                except (ValueError, LookupError) as e:
                    return send_json(self, 400, {"error": str(e)})
            m = re.fullmatch(r"/api/celebracoes/([^/]+)/vista", path)
            if m:
                try:
                    return send_json(self, 200, habits.marcar_celebracao_vista(conn, m.group(1)))
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            if path == "/api/hoje/nota":
                body = read_json(self)
                try:
                    return send_json(self, 200, habits.save_daily_note(conn, body.get("data") or "", body.get("conteudo") or ""))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
            if path == "/api/hoje/agora":
                body = read_json(self)
                data = body.get("data") or datetime.now().strftime("%Y-%m-%d")
                try:
                    return send_json(self, 200, {"task_id": kanban.set_agora(conn, data, body.get("task_id") or None)})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            if path == "/api/metricas/resumo":
                body = read_json(self)
                m = metrics.get_metricas(conn, body.get("data") or "")
                return send_json(self, 200, {"resumo": metrics.summarize_week(m, body.get("objetivos") or "")})
            if path == "/api/notas/organizar":
                try:
                    return send_json(self, 200, {"sugestoes": suggest_categories(conn)})
                except RuntimeError as e:
                    return send_json(self, 400, {"error": str(e)})
            if path == "/api/nota/refinar":
                body = read_json(self)
                try:
                    return send_json(self, 200, {"refinado": agent.refine_ditado(body.get("texto") or "")})
                except (ValueError, RuntimeError) as e:
                    return send_json(self, 400, {"error": str(e)})
            if path == "/api/nota/assist":
                body = read_json(self)
                try:
                    return send_json(self, 200, {"sugestao": agent.assist_nota(body.get("texto") or "", body.get("instrucao") or "")})
                except (ValueError, RuntimeError) as e:
                    return send_json(self, 400, {"error": str(e)})
            if path == "/api/semana/fechar":
                body = read_json(self)
                try:
                    return send_json(self, 200, kanban.fechar_semana(conn, body.get("items")))
                except (ValueError, LookupError) as e:
                    return send_json(self, 400, {"error": str(e)})
            return send_json(self, 404, {"error": f"POST desconhecido: {path}"})
        finally:
            conn.close()

    def do_PATCH(self) -> None:
        url = self.open_request()
        if url is None:
            return
        path = url.path
        body = read_json(self)
        conn = db.connect()
        try:
            m = re.fullmatch(r"/api/sessions/([^/]+)", path)
            if m:
                conn.execute("UPDATE sessions SET titulo = ?, updated_at = ? WHERE id = ?", (body.get("title") or "Conversa", now_iso(), m.group(1)))
                conn.commit()
                return send_json(self, 200, {"ok": True})
            m = re.fullmatch(r"/api/objetivos/([^/]+)", path)
            if m:
                try:
                    return send_json(self, 200, objetivos.update_objetivo(conn, m.group(1), body))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/marcos/([^/]+)", path)
            if m:
                try:
                    return send_json(self, 200, objetivos.update_marco(conn, m.group(1), m.group(2), body))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/anexos/([^/]+)", path)
            if m:
                try:
                    return send_json(self, 200, objetivos.update_anexo(conn, m.group(1), body))
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/tasks/([^/]+)", path)
            if m:
                try:
                    return send_json(self, 200, kanban.update_task(conn, m.group(1), body))
                except (ValueError, LookupError) as e:
                    return send_json(self, 400, {"error": str(e)})
            if path == "/api/agent":
                try:
                    cfg = agent.save_agent_config(conn, body.get("persona"), body.get("behavior"),
                                                  body.get("temperature", agent.DEFAULT_TEMPERATURE),
                                                  body.get("about_me", ""))
                    return send_json(self, 200, cfg)
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
            m = re.fullmatch(r"/api/habits/([^/]+)", path)
            if m:
                try:
                    return send_json(self, 200, habits.update_habit(conn, m.group(1), body))
                except (ValueError, LookupError) as e:
                    return send_json(self, 400, {"error": str(e)})
            m = re.fullmatch(r"/api/categorias/([^/]+)", path)
            if m:
                try:
                    return send_json(self, 200, categories.update_category(conn, m.group(1), body))
                except (ValueError, LookupError) as e:
                    return send_json(self, 400, {"error": str(e)})
            return send_json(self, 404, {"error": f"PATCH desconhecido: {path}"})
        finally:
            conn.close()

    def do_DELETE(self) -> None:
        url = self.open_request()
        if url is None:
            return
        path = url.path
        if path == "/api/profile/avatar" and self.current_user:
            return send_json(self, 200, auth.public_user(auth.delete_avatar(self.current_user["id"])))
        conn = db.connect()
        try:
            m = re.fullmatch(r"/api/sessions/([^/]+)", path)
            if m:
                conn.execute("DELETE FROM sessions WHERE id = ?", (m.group(1),))
                conn.commit()
                return send_json(self, 200, {"ok": True})
            m = re.fullmatch(r"/api/messages/([^/]+)", path)
            if m:
                conn.execute("DELETE FROM messages WHERE id = ?", (m.group(1),))
                conn.commit()
                return send_json(self, 200, {"ok": True})
            m = re.fullmatch(r"/api/tasks/([^/]+)", path)
            if m:
                try:
                    kanban.delete_task(conn, m.group(1))
                    return send_json(self, 200, {"ok": True})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/resultados/([^/]+)", path)
            if m:
                try:
                    return send_json(self, 200, objetivos.delete_resultado(conn, m.group(1), m.group(2)))
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)/marcos/([^/]+)", path)
            if m:
                try:
                    return send_json(self, 200, objetivos.delete_marco(conn, m.group(1), m.group(2)))
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/objetivos/([^/]+)", path)
            if m:
                try:
                    objetivos.delete_objetivo(conn, m.group(1))
                    return send_json(self, 200, {"ok": True})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/anexos/([^/]+)", path)
            if m:
                try:
                    objetivos.delete_anexo(conn, m.group(1))
                    return send_json(self, 200, {"ok": True})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/habits/([^/]+)", path)
            if m:
                try:
                    habits.delete_habit(conn, m.group(1))
                    return send_json(self, 200, {"ok": True})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            m = re.fullmatch(r"/api/categorias/([^/]+)", path)
            if m:
                try:
                    categories.delete_category(conn, m.group(1))
                    return send_json(self, 200, {"ok": True})
                except LookupError as e:
                    return send_json(self, 404, {"error": str(e)})
            if path == "/api/hoje/nota":
                qs = parse_qs(url.query)
                try:
                    habits.delete_daily_note(conn, (qs.get("data") or [""])[0])
                    return send_json(self, 200, {"ok": True})
                except ValueError as e:
                    return send_json(self, 400, {"error": str(e)})
            return send_json(self, 404, {"error": f"DELETE desconhecido: {path}"})
        finally:
            conn.close()


def main() -> None:
    if config.AUTH_ENABLED:
        auth.init()
    else:
        db.init_db()
    port = config.BACKEND_PORT
    srv = ThreadingHTTPServer((config.BACKEND_HOST, port), Handler)
    if config.AUTH_ENABLED:
        print(f"[backend] Tiba web em http://{config.BACKEND_HOST}:{port} (auth=on, users={config.USERS_DIR})")
    else:
        print(f"[backend] Tiba web em http://{config.BACKEND_HOST}:{port} (db={config.DB_PATH})")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
