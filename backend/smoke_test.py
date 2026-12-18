"""Smoke test: boots the server on a temp port + temp DB, exercises chat + board.

Run:  python3 backend/smoke_test.py
Stdlib only. Never touches the real cofres/cache.db.
"""
import json
import base64
import http.cookiejar
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from datetime import date as _date, timedelta as _td
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = "8479"
PORT_AUTH = "8480"


def req(method: str, path: str, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(
        f"http://127.0.0.1:{PORT}{path}", data=data,
        headers={"Content-Type": "application/json"} if data else {}, method=method,
    )
    try:
        with urllib.request.urlopen(r, timeout=30) as resp:
            return resp.status, json.loads(resp.read().decode())
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


def req_raw(path: str):
    r = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}")
    try:
        with urllib.request.urlopen(r, timeout=30) as resp:
            return resp.status, dict(resp.headers), resp.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()


def client():
    """Cliente com cookie jar: simula um navegador (sessão por conta)."""
    jar = http.cookiejar.CookieJar()
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar)), jar


def creq(opener, method: str, path: str, body=None, port: str = PORT_AUTH):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}", data=data,
        headers={"Content-Type": "application/json"} if data else {}, method=method,
    )
    try:
        with opener.open(r, timeout=30) as resp:
            raw = resp.read()
            headers = dict(resp.headers)
            status = resp.status
    except urllib.error.HTTPError as e:
        raw = e.read()
        headers = dict(e.headers)
        status = e.code
    try:
        return status, json.loads(raw.decode()), headers
    except (json.JSONDecodeError, UnicodeDecodeError):
        return status, raw, headers


PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="


def main() -> int:
    tmp = Path(tempfile.mkdtemp(prefix="tiba-smoke-"))
    # DB "antigo": só a tabela tasks original. init_db precisa migrar sem perder a linha.
    import sqlite3 as _sql
    legacy = _sql.connect(tmp / "cache.db")
    legacy.executescript(
        "CREATE TABLE tasks (id TEXT PRIMARY KEY, titulo TEXT NOT NULL, "
        "task_column TEXT NOT NULL DEFAULT 'todo', position REAL NOT NULL DEFAULT 0, "
        "created_at TEXT NOT NULL, updated_at TEXT NOT NULL);"
        "INSERT INTO tasks (id, titulo, task_column, position, created_at, updated_at) "
        "VALUES ('t_legacy', 'Tarefa antiga', 'todo', 0, '2026-01-01T00:00:00', '2026-01-01T00:00:00');"
    )
    legacy.commit()
    legacy.close()
    env = dict(os.environ, BACKEND_PORT=PORT, DB_PATH=str(tmp / "cache.db"),
               ANEXOS_DIR=str(tmp / "anexos"), TIBA_AUTH="off",
               AUTH_DB_PATH=str(tmp / "auth.db"), USERS_DIR=str(tmp / "users"))
    proc = subprocess.Popen([sys.executable, "-m", "backend.server"], cwd=ROOT, env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    failures: list[str] = []
    def check(name: str, cond: bool, detail=""):
        print(("PASS " if cond else "FAIL ") + name, detail)
        if not cond:
            failures.append(name)

    # DB antigo de objetivos (sem prioridade/retomada): init_db adiciona as colunas
    # e numera a fila na ordem visível (abertos por updated_at, concluídos no fim).
    mig = tmp / "cache_objetivos_antigo.db"
    old = _sql.connect(mig)
    old.executescript(
        "CREATE TABLE objetivos (id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'ativo', "
        "updated_at TEXT NOT NULL);"
        "INSERT INTO objetivos (id, status, updated_at) VALUES "
        "('obj_velho_ativo', 'ativo', '2026-01-02T00:00:00'),"
        "('obj_velho_pausado', 'pausado', '2026-01-03T00:00:00'),"
        "('obj_velho_concluido', 'concluido', '2026-01-04T00:00:00');"
    )
    old.commit()
    old.close()
    migracao = subprocess.run(
        [sys.executable, "-c", "from backend.db import init_db; init_db()"],
        cwd=ROOT,
        env=dict(os.environ, DB_PATH=str(mig), ANEXOS_DIR=str(tmp / "anexos-migracao")),
        capture_output=True,
        text=True,
    )
    mig_conn = _sql.connect(mig)
    mig_cols = {row[1] for row in mig_conn.execute("PRAGMA table_info(objetivos)")}
    mig_prios = mig_conn.execute(
        "SELECT id, prioridade FROM objetivos ORDER BY prioridade, id"
    ).fetchall()
    mig_conn.close()
    check(
        "legacy-objetivos-migra",
        migracao.returncode == 0
        and {"prioridade", "retomar_em", "motivo"} <= mig_cols
        and mig_prios
        == [("obj_velho_pausado", 1), ("obj_velho_ativo", 2), ("obj_velho_concluido", 3)],
        (migracao.stderr or str(mig_prios))[:160],
    )

    # Prompt do agente: a data é dinâmica (dia/mês/ano + semana ISO), nunca hardcoded.
    sys.path.insert(0, str(ROOT))
    from backend.agent import date_context
    import datetime as _dt_agent
    _hoje_agent = _dt_agent.date.today()
    _iso_agent = _hoje_agent.isocalendar()
    _data_agent = date_context()
    check(
        "agent-date-context",
        _data_agent.startswith("Hoje é ")
        and _hoje_agent.strftime("%d/%m/%Y") in _data_agent
        and _hoje_agent.strftime("%d-%m-%Y") in _data_agent
        and f"ISO {_iso_agent.year}-W{_iso_agent.week:02d}" in _data_agent,
        _data_agent,
    )
    try:
        for _ in range(50):
            try:
                s, b = req("GET", "/api/health")
                if s == 200:
                    break
            except OSError:
                time.sleep(0.2)
        check("health", s == 200 and b["ok"] is True)
        s, sess = req("POST", "/api/sessions", {"title": "Smoke"})
        check("create-session", s == 201 and sess["id"].startswith("s_"), str(sess)[:80])
        sid = sess["id"]
        s, chat = req("POST", "/api/chat", {"session_id": sid, "content": "olá"})
        check("chat", s == 200 and len(chat["assistant_message"]["content"]) > 0, str(chat)[:100])
        s, msgs = req("GET", f"/api/sessions/{sid}/messages")
        check("messages", s == 200 and len(msgs) == 2, f"n={len(msgs) if s == 200 else '?'}")
        s, board = req("GET", "/api/board")
        check("board", s == 200 and set(board) == {"todo", "doing", "done", "encerrada", "todo_oculto", "backlog_oculto", "backlog_oculto_objetivo", "backlog_oculto_marco"}, str(board)[:80])
        legacy_task = [t for t in board["todo"] if t["id"] == "t_legacy"]
        check(
            "legacy-db-migra",
            s == 200 and len(legacy_task) == 1
            and all(k in legacy_task[0] for k in ("objetivo_id", "contribuicao", "done_at", "urgente", "marco_id", "periodo"))
            and legacy_task[0]["periodo"] is None,
            str(legacy_task)[:100],
        )
        s, task = req("POST", "/api/tasks", {"titulo": "Smoke Task"})
        check("create-task", s == 201 and task["column"] == "todo", task["id"])
        tid = task["id"]
        s, moved = req("POST", f"/api/tasks/{tid}/move", {"column": "doing", "index": 0})
        check("move-task", s == 200 and moved["column"] == "doing")
        s, placed = req("POST", f"/api/tasks/{tid}/place", {"dest": "Seg", "index": 0})
        check("place-task", s == 200 and placed["column"] == "doing" and placed["day_label"] == "Seg", str(placed)[:100])
        import datetime as _dt3
        _mon3 = (_dt3.date.today() - _dt3.timedelta(days=_dt3.date.today().weekday())).isoformat()
        check("semana-stamp", s == 200 and placed.get("semana") == _mon3, str(placed.get("semana")))

        # Planejar num dia de outra semana: o destino leva a semana do dia.
        _proxima = (_dt3.date.fromisoformat(_mon3) + _dt3.timedelta(days=7)).isoformat()
        s, outra_sem = req("POST", "/api/tasks", {"titulo": "Semana que vem"})
        outra_sem_id = outra_sem["id"] if s == 201 else ""
        s, futura = req("POST", f"/api/tasks/{outra_sem_id}/place", {
            "dest": "Qua", "index": 0, "semana": _proxima,
        })
        check("place-task-outra-semana", s == 200 and futura.get("day_label") == "Qua"
              and futura.get("semana") == _proxima, str(futura)[:100])
        s, board_fut = req("GET", "/api/board")
        check("board-fora-da-semana-atual", s == 200
              and not any(t["id"] == outra_sem_id for t in board_fut["doing"]), "")
        s, _ = req("DELETE", f"/api/tasks/{outra_sem_id}")
        check("place-task-outra-semana-cleanup", s == 200)

        # Período: só nasce ao arrastar para um bloco do Hoje. Backlog fica sem período.
        s, bloco = req("POST", "/api/tasks", {"titulo": "Bloco do dia"})
        bid = bloco["id"]
        _dia_hoje = ("Seg", "Ter", "Qua", "Qui", "Sex", "Sab", "Dom")[_dt3.date.today().weekday()]
        s, colocado = req("POST", f"/api/tasks/{bid}/hoje", {"periodo": "tarde"})
        check(
            "hoje-periodo",
            s == 200 and colocado.get("column") == "doing" and colocado.get("day_label") == _dia_hoje
            and colocado.get("periodo") == "tarde" and colocado.get("semana") == _mon3,
            str(colocado)[:110],
        )
        s, bad = req("POST", f"/api/tasks/{bid}/hoje", {"periodo": "madrugada"})
        check("hoje-periodo-invalido", s == 400, str(bad)[:80])
        s, hoje_p = req("GET", "/api/hoje")
        check(
            "hoje-doing-e-feitas",
            s == 200 and any(t["id"] == bid for t in hoje_p["doing"])
            and isinstance(hoje_p.get("feitas"), list) and hoje_p.get("agora") is None,
            str(hoje_p)[:100],
        )
        # O Hoje é a pasta do dia: tarefa planejada para outro dia não aparece.
        s, outro = req("POST", "/api/tasks", {"titulo": "Outro dia"})
        outro_id = outro["id"]
        outro_dia = "Ter" if _dia_hoje != "Ter" else "Qua"
        req("POST", f"/api/tasks/{outro_id}/place", {"dest": outro_dia, "index": 0})
        s, hoje_dia = req("GET", "/api/hoje")
        check(
            "hoje-so-do-dia",
            s == 200 and any(t["id"] == bid for t in hoje_dia["doing"])
            and all(t.get("day_label") == _dia_hoje for t in hoje_dia["doing"])
            and all(t["id"] != outro_id for t in hoje_dia["doing"]),
            str([(t["id"], t.get("day_label")) for t in hoje_dia.get("doing", [])])[:120],
        )
        req("DELETE", f"/api/tasks/{outro_id}")
        s, _ = req("POST", "/api/hoje/agora", {"task_id": bid})
        s, hoje_ag = req("GET", "/api/hoje")
        check("hoje-agora", s == 200 and hoje_ag.get("agora") == bid, str(hoje_ag.get("agora")))
        req("POST", "/api/hoje/agora", {"task_id": None})
        s, _ = req("GET", "/api/hoje")
        check("hoje-agora-limpa", s == 200 and _["agora"] is None, str(_["agora"]))
        # Concluir preserva dia + período para cair em "Feitas" do bloco certo.
        s, feito = req("POST", f"/api/tasks/{bid}/place", {"dest": "done", "index": 0})
        s, hoje_f = req("GET", "/api/hoje")
        feita = next((t for t in hoje_f.get("feitas", []) if t["id"] == bid), {})
        check("hoje-feitas-bloco", s == 200 and feita.get("periodo") == "tarde", str(feita)[:100])
        # Voltar ao backlog limpa o período e a semana.
        s, de_volta = req("POST", f"/api/tasks/{bid}/place", {"dest": "backlog", "index": 0})
        check(
            "backlog-limpa-periodo",
            s == 200 and de_volta.get("periodo") is None and de_volta.get("semana") is None
            and de_volta.get("column") == "todo",
            str(de_volta)[:100],
        )
        s, _ = req("DELETE", f"/api/tasks/{bid}")
        check("hoje-periodo-cleanup", s == 200)

        # Escolher dia no detalhe (PATCH day_label) tira do backlog e planeja.
        s, do_detalhe = req("POST", "/api/tasks", {"titulo": "Dia pelo detalhe"})
        dia_id = do_detalhe["id"] if s == 201 else ""
        s, agendada = req("PATCH", f"/api/tasks/{dia_id}", {"day_label": _dia_hoje})
        check(
            "update-task-dia-planeja",
            s == 200 and agendada.get("column") == "doing"
            and agendada.get("day_label") == _dia_hoje and agendada.get("semana") == _mon3,
            str(agendada)[:140],
        )
        s, board_dia = req("GET", "/api/board")
        check(
            "update-task-dia-no-quadro",
            s == 200 and any(t["id"] == dia_id for t in board_dia["doing"]),
            "",
        )
        s, hoje_dia = req("GET", "/api/hoje")
        check(
            "update-task-dia-no-hoje",
            s == 200 and any(t["id"] == dia_id for t in hoje_dia["doing"]),
            "",
        )
        s, sem_dia = req("PATCH", f"/api/tasks/{dia_id}", {"day_label": None})
        check(
            "update-task-sem-dia-volta-backlog",
            s == 200 and sem_dia.get("column") == "todo" and sem_dia.get("day_label") is None
            and sem_dia.get("semana") is None and sem_dia.get("periodo") is None,
            str(sem_dia)[:140],
        )
        req("DELETE", f"/api/tasks/{dia_id}")

        # Resíduo do bug antigo (todo com day_label) é reparado ao abrir o quadro.
        bug_conn = _sql.connect(tmp / "cache.db")
        bug_conn.execute(
            "INSERT INTO tasks (id, titulo, task_column, position, day_label, created_at, updated_at) "
            "VALUES ('t_bug_dia', 'Backlog com dia preso', 'todo', 99, ?, '2026-01-01T00:00:00', '2026-01-01T00:00:00')",
            (_dia_hoje,),
        )
        bug_conn.commit()
        bug_conn.close()
        s, board_bug = req("GET", "/api/board")
        check(
            "backlog-com-dia-repara",
            s == 200 and any(t["id"] == "t_bug_dia" for t in board_bug.get("doing", []))
            and all(t["id"] != "t_bug_dia" for t in board_bug.get("todo", [])),
            str([(t["id"], t.get("day_label")) for t in board_bug.get("doing", [])])[:140],
        )
        req("DELETE", "/api/tasks/t_bug_dia")

        s, updated = req("PATCH", f"/api/tasks/{tid}", {"titulo": "Smoke Task 2"})
        check("update-task", s == 200 and updated["titulo"] == "Smoke Task 2")
        s, urg = req("PATCH", f"/api/tasks/{tid}", {"urgente": True})
        check("task-urgente", s == 200 and urg["urgente"] is True, str(urg)[:80])
        s, urg = req("PATCH", f"/api/tasks/{tid}", {"urgente": False})
        check("task-urgente-remove", s == 200 and urg["urgente"] is False, str(urg)[:80])
        s, noted = req("PATCH", f"/api/tasks/{tid}", {"note_md": "# Smoke nota"})
        check("note-save", s == 200 and noted["note_md"] == "# Smoke nota")
        s, notas = req("GET", "/api/notas")
        check("notas", s == 200 and len(notas["tarefas"]) == 1, f"tarefas={len(notas['tarefas']) if s == 200 else '?'}")
        s, hab = req("POST", "/api/habits", {"nome": "Ler", "tipo": "numeric", "unidade": "min", "meta": 20})
        check("create-habit", s == 201 and hab["meta"] == 20, str(hab)[:100])
        hid = hab["id"]
        s, chk = req("POST", f"/api/habits/{hid}/check", {"valor": 20})
        check("check-habit", s == 200 and chk["valor"] == 20)
        s, hoje = req("GET", "/api/hoje")
        check("hoje", s == 200 and len(hoje["habits"]) == 1, f"habits={len(hoje['habits']) if s == 200 else '?'}")
        s, nota = req("POST", "/api/hoje/nota", {"data": "2026-01-07", "conteudo": "rascunho"})
        check("nota-save", s == 200 and nota["conteudo"] == "rascunho", str(nota)[:80])
        s, deleted = req("DELETE", "/api/hoje/nota?data=2026-01-07")
        check("nota-delete", s == 200 and deleted.get("ok") is True, str(deleted)[:80])
        s, hoje2 = req("GET", "/api/hoje?data=2026-01-07")
        check("nota-gone", s == 200 and hoje2["nota"] is None, str(hoje2["nota"])[:80])
        s, met = req("GET", "/api/metricas")
        check("metricas", s == 200 and len(met["habitos"]) == 1, str(met["geral"])[:80])
        s, hsync = req("POST", "/api/habits", {"nome": "Sync", "tipo": "binary", "dias": ""})
        check("sync-habit", s == 201, hsync["id"])
        s, _ = req("GET", "/api/hoje")
        check("sync-ensure", s == 200)
        s, _ = req("POST", f"/api/habits/{hsync['id']}/check", {"feito": 1})
        s, board = req("GET", "/api/board")
        linked = [t for t in board["done"] if t.get("habit_id") == hsync["id"]]
        check("sync habit->task", s == 200 and len(linked) == 1, f"done={len(linked) if s == 200 else '?'}")
        s, back = req("POST", f"/api/tasks/{linked[0]['id']}/place", {"dest": linked[0]["day_label"] or "backlog", "index": 0})
        check("sync task->habit", s == 200)
        s, hoje = req("GET", "/api/hoje")
        feito = [h["feito"] for h in hoje["habits"] if h["id"] == hsync["id"]]
        check("sync feito-off", s == 200 and feito == [0], str(feito))
        s, _ = req("DELETE", f"/api/habits/{hsync['id']}")
        check("sync-cleanup", s == 200)
        s, cats = req("GET", "/api/categorias")
        check("categorias", s == 200 and len(cats) >= 5, f"n={len(cats) if s == 200 else '?'}")
        s, cat = req("POST", "/api/categorias", {"nome": "SmokeCat", "cor": "#8a8a8a"})
        check("create-categoria", s == 201, str(cat)[:60])
        s, _ = req("DELETE", f"/api/categorias/{cat['id']}")
        check("delete-categoria", s == 200)
        s, hn = req("POST", "/api/habits", {"nome": "Meta", "tipo": "numeric", "unidade": "min", "meta": 30})
        s, chkn = req("POST", f"/api/habits/{hn['id']}/check", {"feito": 1})
        check("check-fills-meta", s == 200 and chkn["valor"] == 30 and chkn["feito"] == 1, str(chkn)[:80])
        s, chkn = req("POST", f"/api/habits/{hn['id']}/check", {"feito": 0})
        check("uncheck-zeroes", s == 200 and chkn["valor"] == 0 and chkn["feito"] == 0, str(chkn)[:80])
        s, hs = req("POST", "/api/habits", {"nome": "Shield", "tipo": "binary", "dias": ""})
        import datetime as _dt
        _today = _dt.date.today()
        _gain = None
        for _n in (2, 1, 0):
            _d = (_today - _dt.timedelta(days=_n)).isoformat()
            s, _chk = req("POST", f"/api/habits/{hs['id']}/check", {"data": _d, "feito": 1})
            _gain = _chk.get("escudo_ganho")
        check("shield-grant", _gain is True, f"ganho={_gain}")
        s, met2 = req("GET", "/api/metricas")
        _mine = [x for x in met2["habitos"] if x["id"] == hs["id"]][0]
        check("shield-streak", s == 200 and _mine["streak"] == 3 and met2["escudos"] == 1, str((_mine["streak"], met2["escudos"])))
        # Passar da meta numérica rende >100% na semana e no histórico (não satura em 100).
        _ini = met2["semana"]["inicio"]
        _base = _date.fromisoformat(_ini)
        for _i in range(7):
            req("POST", f"/api/habits/{hid}/check", {"data": (_base + _td(days=_i)).isoformat(), "valor": 30})
        s, met_over = req("GET", "/api/metricas")
        _ler = next((h for h in met_over["habitos"] if h["id"] == hid), {}) if s == 200 else {}
        _serie = next((x for x in met_over["historico"]["series"] if x["id"] == hid), {}) if s == 200 else {}
        check(
            "metricas-acima-100",
            s == 200 and _ler.get("pct") == 150 and (_serie.get("pct") or [])[-1] == 150,
            f"pct={_ler.get('pct')} serie={(_serie.get('pct') or [None])[-1]}",
        )
        # Sessão extra fora do plano também passa de 100% (binário agendado 1x/semana).
        _wd = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sab", "Dom"][_date.today().weekday()]
        s, hx = req("POST", "/api/habits", {"nome": "Extra", "tipo": "binary", "dias": _wd})
        _hoje_iso = _date.today().isoformat()
        _outro = next(
            (_base + _td(days=_i)).isoformat()
            for _i in range(7)
            if (_base + _td(days=_i)).isoformat() != _hoje_iso
        )
        req("POST", f"/api/habits/{hx['id']}/check", {"data": _hoje_iso, "feito": 1})
        req("POST", f"/api/habits/{hx['id']}/check", {"data": _outro, "feito": 1})
        s, met_x = req("GET", "/api/metricas")
        _ex = next((h for h in met_x["habitos"] if h["id"] == hx["id"]), {}) if s == 200 else {}
        check("metricas-extra-acima-100", s == 200 and _ex.get("pct") == 200, f"pct={_ex.get('pct')}")
        s, _ = req("DELETE", f"/api/habits/{hx['id']}")
        # Escudo preserva a sequência, mas não vira sessão feita.
        s, ha = req("POST", "/api/habits", {"nome": "Audit", "tipo": "binary", "dias": "Ter,Qua"})
        _mon = _today - _dt.timedelta(days=_today.weekday() + 14)
        _tue = (_mon + _dt.timedelta(days=1)).isoformat()
        _wed = (_mon + _dt.timedelta(days=2)).isoformat()
        _prev_wed = (_mon - _dt.timedelta(days=5)).isoformat()
        import sqlite3
        _con = sqlite3.connect(tmp / "cache.db", timeout=30)
        _con.execute("INSERT INTO habit_checks (habit_id, data, valor, feito, protegido) VALUES (?, ?, 1, 1, 0)", (ha["id"], _tue))
        _con.execute("INSERT INTO habit_checks (habit_id, data, valor, feito, protegido) VALUES (?, ?, 0, 0, 1)", (ha["id"], _wed))
        _con.execute("INSERT INTO habit_checks (habit_id, data, valor, feito, protegido) VALUES (?, ?, 1, 1, 0)", (ha["id"], _prev_wed))
        _con.execute("INSERT INTO settings (key, value) VALUES ('escudos', '1') ON CONFLICT(key) DO UPDATE SET value = '1'")
        _con.commit()
        _con.close()
        s, met3 = req("GET", f"/api/metricas?data={_mon.isoformat()}")
        _au = [x for x in met3["habitos"] if x["id"] == ha["id"]][0]
        check("shield-preserve-not-count", s == 200 and _au["streak"] == 2 and _au["streak_protegidas"] == 1
              and met3["escudos"] == 1, str((_au["streak"], _au["streak_protegidas"], met3["escudos"])))
        _con = sqlite3.connect(tmp / "cache.db", timeout=30)
        _con.execute("UPDATE settings SET value = '0' WHERE key = 'escudos'")
        _con.commit()
        _con.close()
        s, _ = req("DELETE", f"/api/habits/{ha['id']}")
        s, _ = req("DELETE", f"/api/habits/{hs['id']}")
        check("shield-cleanup", s == 200)
        s, _ = req("DELETE", f"/api/habits/{hn['id']}")
        check("check-fills-meta-cleanup", s == 200)
        s, hc = req("POST", "/api/habits", {"nome": "CatHab", "tipo": "binary", "dias": ""})
        check("create-habit-fixed", s == 201 and "categoria" not in hc, str(hc)[:80])
        s, _ = req("GET", "/api/hoje")
        check("hoje-ensure", s == 200)
        s, board = req("GET", "/api/board")
        linked = [t for t in board["doing"] if t.get("habit_id") == hc["id"]]
        check("habit-task-cat", s == 200 and len(linked) >= 1 and all(t.get("categoria") == "habitos" for t in linked), f"n={len(linked) if s == 200 else '?'}")
        s, cats = req("GET", "/api/categorias")
        check("habitos-seeded", s == 200 and any(c["id"] == "habitos" for c in cats), f"n={len(cats) if s == 200 else '?'}")
        s, _ = req("DELETE", "/api/categorias/habitos")
        check("habitos-delete", s == 200)
        s, _ = req("GET", "/api/hoje")
        s, cats = req("GET", "/api/categorias")
        check("habitos-reseed", s == 200 and any(c["id"] == "habitos" for c in cats))
        for t in linked:
            req("DELETE", f"/api/tasks/{t['id']}")
        s, _ = req("DELETE", f"/api/habits/{hc['id']}")
        check("habit-cat-cleanup", s == 200)
        import datetime as _dt2
        _labels = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sab", "Dom"]
        _today2 = _dt2.date.today()
        _tl = _labels[_today2.weekday()]
        _tom = _labels[(_today2.weekday() + 1) % 7]
        s, hs2 = req("POST", "/api/habits", {"nome": "Sched2", "tipo": "binary", "dias": f"{_tl},{_tom}"})
        check("sched-create", s == 201, str(hs2.get("dias")))
        s, _ = req("POST", f"/api/habits/{hs2['id']}/check", {"feito": 1})
        s, met3 = req("GET", "/api/metricas")
        _mine = [x for x in met3["habitos"] if x["id"] == hs2["id"]][0]
        _exp_planned = 1 if _today2.weekday() == 6 else 2
        check("sched-pct", s == 200 and _mine["planned_days"] == _exp_planned and _mine["done_days"] == 1
              and _mine["pct"] == round(100 / _exp_planned), str((_mine["planned_days"], _mine["pct"])))
        check("sched-streak", s == 200 and _mine["streak"] == 1, str(_mine["streak"]))
        s, hn2 = req("POST", "/api/habits", {"nome": "NotToday", "tipo": "binary", "dias": _tom})
        s, met4 = req("GET", "/api/metricas")
        check("pendente-schedule", s == 200 and all(p["id"] != hn2["id"] for p in met4["hoje_pendente"]),
              str([p["nome"] for p in met4["hoje_pendente"]]))
        _hist = met4["historico"]
        _hs2 = [x for x in _hist["series"] if x["id"] == hs2["id"]][0]
        _sem = _hist["semanas"][-1]
        _sem_ok = (len(_sem["rotulo"]) == 5 and _sem["rotulo"][2] == "/"
                   and isinstance(_sem["feitos"], int) and isinstance(_sem["media_dia"], (int, float)))
        check("historico", s == 200 and len(_hist["semanas"]) == 8 and len(_hist["series"]) == len(met4["habitos"])
              and _hs2["pct"][-1] == _mine["pct"] and _sem_ok, str((_hs2["pct"][-2:], _sem)))
        s, _ = req("POST", f"/api/habits/{hn2['id']}/check", {"feito": 1})
        s, met5 = req("GET", "/api/metricas")
        _hn = [x for x in met5["habitos"] if x["id"] == hn2["id"]][0]
        _exp_planned2 = 0 if _today2.weekday() == 6 else 1
        _exp_pct2 = round(100 / _exp_planned2) if _exp_planned2 else 100
        check("extra-visivel", s == 200 and _hn["extras"] == [_today2.isoformat()] and _hn["pct"] == _exp_pct2,
              str((_hn["extras"], _hn["pct"])))
        _past = _today2 - _dt2.timedelta(days=7)
        _mon = _past - _dt2.timedelta(days=_past.weekday())
        _wed = (_mon + _dt2.timedelta(days=2)).isoformat()
        s, hb = req("POST", "/api/habits", {"nome": "Backfill", "tipo": "binary", "dias": "Qua"})
        s, _ = req("POST", f"/api/habits/{hb['id']}/check", {"data": _wed, "feito": 1})
        s, metb = req("GET", f"/api/metricas?data={_past.isoformat()}")
        _b = [x for x in metb["habitos"] if x["id"] == hb["id"]][0]
        check("backfill-planned", s == 200 and _b["planned_days"] == 1 and _b["done_days"] == 1
              and _b["pct"] == 100 and _b["extras"] == [], str((_b["planned_days"], _b["pct"], _b["extras"])))
        check("backfill-streak", s == 200 and _b["streak"] == 1, str(_b["streak"]))
        s, _ = req("DELETE", f"/api/habits/{hb['id']}")
        check("backfill-cleanup", s == 200)
        s, board = req("GET", "/api/board")
        for _col in ("todo", "doing", "done"):
            for t in board.get(_col, []):
                if t.get("habit_id") in (hs2["id"], hn2["id"]):
                    req("DELETE", f"/api/tasks/{t['id']}")
        s, _ = req("DELETE", f"/api/habits/{hs2['id']}")
        check("sched-cleanup", s == 200)
        s, _ = req("DELETE", f"/api/habits/{hn2['id']}")
        check("nottoday-cleanup", s == 200)
        # Celebração de sequência: 7 dias seguidos viram marco; Métricas guarda o registro.
        s, hcel = req("POST", "/api/habits", {"nome": "Celebra", "tipo": "binary", "dias": ""})
        check("celebracao-setup", s == 201, str(hcel)[:80])
        _celebr = None
        for _i in range(6, -1, -1):
            _d = (_today2 - _dt2.timedelta(days=_i)).isoformat()
            s, _chk = req("POST", f"/api/habits/{hcel['id']}/check", {"data": _d, "feito": 1})
            if isinstance(_chk, dict) and _chk.get("celebracao"):
                _celebr = _chk["celebracao"]
        check("celebracao-sequencia", bool(_celebr) and _celebr["tipo"] == "sequencia"
              and _celebr["valor"] == 7, str(_celebr)[:120])
        s, metc = req("GET", "/api/metricas")
        _cel = next((c for c in metc.get("celebracoes", []) if c["habit_id"] == hcel["id"]), {}) if s == 200 else {}
        check("celebracao-metricas", s == 200 and bool(_cel.get("rotulo")) and _cel.get("visto_em") is None,
              str(_cel)[:120])
        s, vis = req("POST", f"/api/celebracoes/{_cel.get('id')}/vista", {})
        check("celebracao-vista", s == 200 and bool(vis.get("visto_em")), str(vis)[:100])
        # Tempo de hábito: 4 semanas desde a criação também celebram.
        s, htempo = req("POST", "/api/habits", {"nome": "Tempo", "tipo": "binary", "dias": ""})
        req("POST", f"/api/habits/{htempo['id']}/check", {"data": _today2.isoformat(), "feito": 1})
        _con = sqlite3.connect(tmp / "cache.db", timeout=30)
        _con.execute("UPDATE habits SET created_at = ? WHERE id = ?",
                     ((_today2 - _dt2.timedelta(days=28)).isoformat() + "T00:00:00", htempo["id"]))
        _con.commit()
        _con.close()
        s, mett = req("GET", "/api/metricas")
        _tempo = next((c for c in mett.get("celebracoes", []) if c["habit_id"] == htempo["id"]
                       and c["tipo"] == "tempo"), {}) if s == 200 else {}
        _hcel = next((x for x in mett["habitos"] if x["id"] == hcel["id"]), {}) if s == 200 else {}
        check("celebracao-tempo", s == 200 and _tempo.get("valor") == 4, str(_tempo)[:120])
        check("habito-idade", isinstance(_hcel.get("total_feitos"), int) and _hcel["total_feitos"] >= 7
              and bool(_hcel.get("criado_em")), str(_hcel)[:120])
        req("DELETE", f"/api/habits/{hcel['id']}")
        s, _ = req("DELETE", f"/api/habits/{htempo['id']}")
        check("celebracao-cleanup", s == 200)
        # Arquivar: some do Hoje/Métricas, mantém histórico e as tarefas concluídas.
        s, harq = req("POST", "/api/habits", {"nome": "Arquivável", "tipo": "binary"})
        check("archive-setup", s == 201, str(harq)[:80])
        req("GET", "/api/hoje")
        req("POST", f"/api/habits/{harq['id']}/check", {"feito": 1})
        s, arquivado = req("POST", f"/api/habits/{harq['id']}/arquivar", {"arquivado": True})
        check("archive-habit", s == 200 and arquivado["arquivado"] is True, str(arquivado)[:100])
        s, hoje = req("GET", "/api/hoje")
        check("archive-out-of-hoje", s == 200 and all(h["id"] != harq["id"] for h in hoje["habits"]))
        s, ativos = req("GET", "/api/habits")
        check("archive-out-of-list", s == 200 and all(h["id"] != harq["id"] for h in ativos))
        s, todos = req("GET", "/api/habits?arquivados=1")
        check("archive-listed", s == 200 and any(h["id"] == harq["id"] and h["arquivado"] for h in todos))
        s, met = req("GET", "/api/metricas")
        check("archive-out-of-metricas", s == 200 and all(h["id"] != harq["id"] for h in met["habitos"]))
        check("archive-out-of-history", s == 200 and all(x["id"] != harq["id"] for x in met["historico"]["series"]))
        # Consultar uma semana passada ainda mostra o hábito: ele existia antes de ser arquivado.
        req("POST", f"/api/habits/{harq['id']}/check", {"data": _wed, "feito": 1})
        s, metp = req("GET", f"/api/metricas?data={_past.isoformat()}")
        _arq = [x for x in metp["habitos"] if x["id"] == harq["id"]]
        check("archive-in-past-metricas", s == 200 and len(_arq) == 1 and _arq[0]["done_days"] == 1
              and _arq[0]["pct"] == 100, str(_arq)[:120])

        s, board = req("GET", "/api/board")
        pend = [t for t in board.get("doing", []) if t.get("habit_id") == harq["id"]]
        check("archive-removes-pending", s == 200 and pend == [], f"pending={len(pend) if s == 200 else '?'}")
        done = [t for t in board.get("done", []) if t.get("habit_id") == harq["id"]]
        check("archive-keeps-done", s == 200 and len(done) >= 1, f"done={len(done) if s == 200 else '?'}")
        s, re = req("POST", f"/api/habits/{harq['id']}/arquivar", {"arquivado": False})
        check("unarchive-habit", s == 200 and re["arquivado"] is False, str(re)[:100])
        s, board = req("GET", "/api/board")
        recriadas = [t for t in board.get("doing", []) if t.get("habit_id") == harq["id"]]
        check("unarchive-recreates", s == 200 and len(recriadas) >= 1, f"doing={len(recriadas) if s == 200 else '?'}")
        s, met = req("GET", "/api/metricas")
        check("unarchive-back-in-history", s == 200 and any(x["id"] == harq["id"] for x in met["historico"]["series"]))
        s, _ = req("DELETE", f"/api/habits/{harq['id']}")
        check("delete-habit", s == 200)
        s, board = req("GET", "/api/board")
        restantes = [t for col in ("todo", "doing", "done", "encerrada") for t in board.get(col, []) if t.get("habit_id") == harq["id"]]
        check("delete-habit-tasks", s == 200 and restantes == [], f"rest={len(restantes) if s == 200 else '?'}")
        # Limite de 10 conta só os ativos; arquivar libera vaga.
        s, ativos = req("GET", "/api/habits")
        base_ativos = len(ativos) if s == 200 else 0
        faltam = 10 - base_ativos
        check("archive-limit-setup", s == 200 and 0 < faltam <= 10, f"ativos={base_ativos}")
        criados = []
        for i in range(faltam):
            s, hx = req("POST", "/api/habits", {"nome": f"Limite {i}"})
            criados.append(hx["id"])
        s, cheio = req("POST", "/api/habits", {"nome": "Limite 11"})
        check("max-ativos", s == 400 and "10" in str(cheio), str(cheio)[:80])
        s, _ = req("POST", f"/api/habits/{criados[0]}/arquivar", {"arquivado": True})
        s, novo = req("POST", "/api/habits", {"nome": "Limite 12"})
        check("max-archive-frees-slot", s == 201, str(novo)[:80])
        s, re = req("POST", f"/api/habits/{criados[0]}/arquivar", {"arquivado": False})
        check("max-reactivate-blocked", s == 400, str(re)[:80])
        for _id in [novo["id"], *criados]:
            req("DELETE", f"/api/habits/{_id}")
        s, ativos = req("GET", "/api/habits")
        check("max-cleanup", s == 200 and len(ativos) == base_ativos, f"n={len(ativos) if s == 200 else '?'}")
        s, pend = req("GET", "/api/semana/pendencias")
        check("pendencias-vazias", s == 200 and pend == [], f"n={len(pend) if s == 200 else '?'}")
        s, wr = req("POST", "/api/tasks", {"titulo": "Rollover"})
        s, _ = req("POST", f"/api/tasks/{wr['id']}/place", {"dest": "Ter", "index": 0})
        s, fw = req("POST", "/api/semana/fechar", {"items": [{"id": wr["id"], "acao": "carry"}]})
        check("fechar-carry", s == 200 and fw[0]["column"] == "todo" and fw[0]["semana"] is None, str(fw[0])[:100])
        s, _ = req("POST", f"/api/tasks/{wr['id']}/place", {"dest": "Qua", "index": 0})
        s, fw = req("POST", "/api/semana/fechar", {"items": [{"id": wr["id"], "acao": "conclude"}]})
        check("fechar-conclude", s == 200 and fw[0]["column"] == "done" and fw[0]["semana"] == _mon3, str(fw[0])[:100])
        s, wr2 = req("POST", "/api/tasks", {"titulo": "Rollover 2"})
        s, _ = req("POST", f"/api/tasks/{wr2['id']}/place", {"dest": "Qui", "index": 0})
        s, fw = req("POST", "/api/semana/fechar", {"items": [{"id": wr2["id"], "acao": "encerrar"}]})
        check("fechar-encerrar", s == 200 and fw[0]["column"] == "encerrada", str(fw[0])[:100])
        s, bad = req("POST", "/api/semana/fechar", {"items": [{"id": wr2["id"], "acao": "carry"}]})
        check("fechar-rejeita-fechada", s == 400, str(bad)[:80])
        s, bad = req("POST", "/api/semana/fechar", {"items": [{"id": wr2["id"], "acao": "nada"}]})
        check("fechar-acao-invalida", s == 400, str(bad)[:80])
        s, boardw = req("GET", "/api/board")
        check("board-semana", s == 200 and all((t.get("semana") or _mon3) == _mon3 for t in boardw["doing"]), f"doing={len(boardw['doing']) if s == 200 else '?'}")
        # Objetivos: CRUD, tarefa vinculada, resultado com evidência, conclusão sem meta.
        _hoje_obj = _dt2.date.today().isoformat()
        s, objs = req("GET", "/api/objetivos")
        check("objetivos-vazio", s == 200 and objs == [], str(objs)[:80])
        s, obj = req("POST", "/api/objetivos", {
            "titulo": "Certificado de inglês", "descricao": "Chegar ao B1",
            "motivo": "Conversar sem travar em reunião.",
            "categoria": "estudo", "ancora": None, "granularidade": "semanal",
            "unidade_contribuicao": "h", "meta_contribuicao_periodo": 5,
            "meta_contribuicao_total": 120,
            "metricas": [{"nome": "Nota da prova", "unidade": "pts", "alvo": 7}],
        })
        oid = obj["id"] if s == 201 else ""
        mid = obj["metricas"][0]["id"] if s == 201 else ""
        check("objetivo-create", s == 201 and oid.startswith("obj_") and obj["status"] == "ativo"
              and obj["motivo"] == "Conversar sem travar em reunião."
              and len(obj["metricas"]) == 1 and obj["conclusao"] is None, str(obj)[:100])
        # Objetivo medido só por resultado: sem unidade e sem metas de contribuição.
        s, obj_sm = req("POST", "/api/objetivos", {
            "titulo": "IELTS sem meta de horas", "categoria": "estudo",
            "granularidade": "semanal", "unidade_contribuicao": "",
            "metricas": [{"nome": "Nota do simulado", "unidade": "pts", "alvo": 7.5}],
        })
        check("objetivo-sem-meta", s == 201 and obj_sm["meta_contribuicao_total"] == 0
              and obj_sm["meta_contribuicao_periodo"] == 0 and obj_sm["unidade_contribuicao"] == ""
              and len(obj_sm["metricas"]) == 1, str(obj_sm)[:120])
        s, _ = req("DELETE", f"/api/objetivos/{obj_sm['id'] if s == 201 else ''}")
        check("objetivo-sem-meta-cleanup", s == 200)
        s, bad = req("POST", "/api/objetivos", {
            "titulo": "Meta sem unidade", "unidade_contribuicao": "",
            "meta_contribuicao_total": 10,
        })
        check("objetivo-meta-sem-unidade", s == 400, str(bad)[:100])
        s, catobj = req("POST", "/api/categorias", {"nome": "Projetos", "cor": "#52705c"})
        check("categoria-objetivo", s == 201 and catobj.get("nome") == "Projetos", str(catobj)[:60])
        s, obj = req("PATCH", f"/api/objetivos/{oid}", {"categoria": catobj["id"]})
        check("objetivo-categoria-personalizada", s == 200 and obj["categoria"] == catobj["id"],
              str(obj.get("categoria")))
        # Excluir a categoria não mexe no objetivo (fallback na UI resolve o id órfão).
        s, _ = req("DELETE", f"/api/categorias/{catobj['id']}")
        s, obj = req("GET", f"/api/objetivos/{oid}")
        check("objetivo-categoria-orfa", s == 200 and obj["categoria"] == catobj["id"],
              str(obj.get("categoria")))
        s, objs = req("GET", "/api/objetivos")
        check("objetivos-list", s == 200 and len(objs) == 1, f"n={len(objs) if s == 200 else '?'}")
        s, obj = req("PATCH", f"/api/objetivos/{oid}", {"titulo": "Certificado B1", "ancora": "2027-06"})
        check("objetivo-patch", s == 200 and obj["titulo"] == "Certificado B1" and obj["ancora"] == "2027-06",
              str(obj)[:100])
        s, bad = req("PATCH", f"/api/objetivos/{oid}", {"granularidade": "anual"})
        check("objetivo-gran-invalida", s == 400, str(bad)[:80])
        # Dependência entre objetivos inteiros: aviso, sem ciclo, some ao apagar o pré-requisito.
        s, pre = req("POST", "/api/objetivos", {"titulo": "Mestrado"})
        pre_id = pre["id"] if s == 201 else ""
        check("objetivo-pre-requisito-create", s == 201, str(pre)[:100])
        s, obj = req("PATCH", f"/api/objetivos/{oid}", {"depende_de": [pre_id]})
        check("objetivo-depende", s == 200 and obj["depende_de"] == [pre_id],
              str(obj.get("depende_de"))[:100])
        s, obj = req("PATCH", f"/api/objetivos/{oid}", {"depende_de": [oid, pre_id]})
        check("objetivo-depende-sem-auto", s == 200 and obj["depende_de"] == [pre_id],
              str(obj.get("depende_de"))[:80])
        s, bad = req("PATCH", f"/api/objetivos/{pre_id}", {"depende_de": [oid]})
        check("objetivo-dependencia-ciclo", s == 400, str(bad)[:80])
        s, bad = req("PATCH", f"/api/objetivos/{oid}", {"depende_de": ["obj_inexistente"]})
        check("objetivo-dependencia-invalida", s == 400, str(bad)[:80])
        # Fila de prioridade: ordem persistida + histórico do que foi adiado e por quê.
        s, fila = req("POST", "/api/objetivos/prioridade", {
            "ids": [pre_id, oid], "objetivo_id": oid, "nota": "Prova do inglês na sexta",
        })
        check("objetivo-prioridade", s == 200 and [o["id"] for o in fila] == [pre_id, oid]
              and [o["prioridade"] for o in fila] == [1, 2], str(fila)[:120])
        check("objetivo-prioridade-historico", s == 200 and any(
            h["tipo"] == "prioridade" and "Adiado" in h["resumo"]
            and h["nota"] == "Prova do inglês na sexta" for h in fila[1]["historico"]),
            str(fila[1].get("historico"))[:120] if s == 200 else "")
        s, bad = req("POST", "/api/objetivos/prioridade", {"ids": []})
        check("objetivo-prioridade-vazia", s == 400, str(bad)[:80])
        # Foco por semana: alto/pouco/zero, atualização e remoção.
        # A UI manda lista de semanas; a rota também aceita uma semana só.
        s, obj = req("POST", f"/api/objetivos/{oid}/foco", {"semanas": [_mon3], "nivel": "alto"})
        check("objetivo-foco", s == 200 and obj["foco"] == [{"semana": _mon3, "nivel": "alto"}],
              str(obj.get("foco"))[:100])
        s, obj = req("POST", f"/api/objetivos/{oid}/foco", {"semana": _mon3, "nivel": "pouco"})
        check("objetivo-foco-atualiza", s == 200 and obj["foco"][0]["nivel"] == "pouco",
              str(obj.get("foco"))[:100])
        s, bad = req("POST", f"/api/objetivos/{oid}/foco", {"semana": _mon3, "nivel": "urgente"})
        check("objetivo-foco-invalido", s == 400, str(bad)[:80])
        s, obj = req("POST", f"/api/objetivos/{oid}/foco", {"semana": _mon3, "nivel": None})
        check("objetivo-foco-limpa", s == 200 and obj["foco"] == [], str(obj.get("foco"))[:80])
        s, _ = req("DELETE", f"/api/objetivos/{pre_id}")
        s, obj = req("GET", f"/api/objetivos/{oid}")
        check("objetivo-dependencia-cascata", s == 200 and obj["depende_de"] == [],
              str(obj.get("depende_de"))[:80])
        s, obj = req("POST", f"/api/objetivos/{oid}/tarefas",
                     {"titulo": "Estudar 2 h", "data": _mon3, "contribuicao": 2})
        ot = obj["tarefas"][0] if s == 201 else {}
        check("objetivo-tarefa", s == 201 and ot.get("feito") is False and ot.get("contribuicao") == 2
              and ot.get("semana") == _mon3 and ot.get("data") == _mon3, str(ot)[:100])
        s, obj = req("POST", f"/api/objetivos/{oid}/tarefas/{ot['id']}/alternar", {"feito": True})
        check("objetivo-tarefa-feita", s == 200 and obj["tarefas"][0]["feito"] is True
              and obj["tarefas"][0]["done_at"] == _hoje_obj, str(obj["tarefas"][0])[:100])
        s, obj = req("POST", f"/api/objetivos/{oid}/tarefas/{ot['id']}/alternar", {"feito": False})
        check("objetivo-tarefa-reaberta", s == 200 and obj["tarefas"][0]["feito"] is False
              and obj["tarefas"][0]["done_at"] is None, str(obj["tarefas"][0])[:100])
        # Tarefa sem data: fica no backlog do objetivo, fora da semana.
        s, obj = req("POST", f"/api/objetivos/{oid}/tarefas", {"titulo": "Revisar vocabulário", "data": None})
        otsd = next((t for t in obj["tarefas"] if t["titulo"] == "Revisar vocabulário"), {}) if s == 201 else {}
        check("objetivo-tarefa-sem-data", s == 201 and otsd.get("semana") is None
              and otsd.get("feito") is False, str(otsd)[:100])
        s, obj = req("POST", f"/api/objetivos/{oid}/tarefas/{otsd['id']}/alternar", {"feito": True})
        s, obj = req("POST", f"/api/objetivos/{oid}/tarefas/{otsd['id']}/alternar", {"feito": False})
        s, board_sd = req("GET", "/api/board")
        check("objetivo-tarefa-sem-data-reabre", s == 200
              and any(t["id"] == otsd["id"] for t in board_sd["todo"]), str(otsd)[:100])
        s, obj = req("POST", f"/api/objetivos/{oid}/resultados", {
            "metrica_id": mid, "data": _hoje_obj, "rotulo": "Simulado", "valor": 6.5,
            "nota": "Faltou pouco", "anexos": [{
                "nome": "print.png", "mime": "image/png", "conteudo_base64": PNG_1PX,
            }],
        })
        res = obj["resultados"][0] if s == 201 else {}
        aid = res.get("anexos", [{}])[0].get("id", "") if res else ""
        check("objetivo-resultado-anexo", s == 201 and len(obj["resultados"]) == 1
              and res.get("anexos", [{}])[0].get("tipo") == "imagem", str(res)[:120])
        s, headers, raw = req_raw(f"/api/anexos/{aid}")
        check("anexo-abre", s == 200 and headers.get("Content-Type") == "image/png" and len(raw) > 0,
              f"{s} {headers.get('Content-Type')}")
        s, headers, raw = req_raw(f"/api/anexos/{aid}?download=1")
        check("anexo-download", s == 200 and "attachment" in headers.get("Content-Disposition", ""),
              str(headers.get("Content-Disposition"))[:80])
        s, bad = req("POST", f"/api/objetivos/{oid}/resultados",
                     {"metrica_id": "met_inexistente", "valor": 1})
        check("objetivo-resultado-metrica-invalida", s == 400, str(bad)[:80])
        # Concluir sem bater a meta (0 de 120 h) precisa funcionar.
        s, obj = req("POST", f"/api/objetivos/{oid}/concluir", {
            "nota": "Consegui o certificado", "anexos": [{
                "nome": "certificado.pdf", "mime": "application/pdf",
                "conteudo_base64": base64.b64encode(b"%PDF-1.4\n%%EOF\n").decode(),
            }],
        })
        anx_conclusao = obj["conclusao"]["anexos"][0]["id"] if s == 200 and obj.get("conclusao") else ""
        check("objetivo-concluir-sem-meta", s == 200 and obj["status"] == "concluido"
              and obj["conclusao"]["nota"] == "Consegui o certificado"
              and len(obj["conclusao"]["anexos"]) == 1, str(obj.get("conclusao"))[:120])
        s, obj = req("POST", f"/api/objetivos/{oid}/reabrir")
        check("objetivo-reabrir", s == 200 and obj["status"] == "ativo" and obj["conclusao"] is None,
              str(obj.get("conclusao"))[:80])
        s, _headers, raw = req_raw(f"/api/anexos/{anx_conclusao}")
        check("anexo-conclusao-apagado", s == 404, str(s))

        # Marcos: partes do objetivo, conclusão manual e dependência que só avisa.
        s, obj = req("POST", f"/api/objetivos/{oid}/marcos",
                     {"titulo": "Passaporte", "tipo": "essencial", "alvo": "2026-12"})
        m1 = obj["marcos"][0] if s == 201 and obj.get("marcos") else {}
        check("marco-create", s == 201 and m1.get("id", "").startswith("marco_")
              and m1.get("status") == "aberto" and m1.get("tipo") == "essencial", str(m1)[:120])
        s, obj = req("POST", f"/api/objetivos/{oid}/marcos", {"titulo": "Visto", "tipo": "desejavel"})
        s, obj = req("POST", f"/api/objetivos/{oid}/marcos", {"titulo": "Matrícula"})
        m3 = next((m for m in obj["marcos"] if m["titulo"] == "Matrícula"), {}) if s == 201 else {}
        check("marco-lista", s == 201 and len(obj["marcos"]) == 3 and m3.get("tipo") == "essencial",
              f"n={len(obj.get('marcos', [])) if s == 201 else '?'}")
        s, bad = req("POST", f"/api/objetivos/{oid}/marcos", {"titulo": "Tipo errado", "tipo": "urgente"})
        check("marco-tipo-invalido", s == 400, str(bad)[:80])
        s, obj = req("PATCH", f"/api/objetivos/{oid}/marcos/{m3['id']}",
                     {"depende_de": [m1["id"]], "nota_md": "# Matrícula\n\nLevar diploma."})
        m3 = next((m for m in obj["marcos"] if m["id"] == m3["id"]), {}) if s == 200 else {}
        check("marco-dependencia", s == 200 and m3.get("depende_de") == [m1["id"]]
              and "Levar diploma" in m3.get("nota_md", ""), str(m3)[:120])
        s, bad = req("PATCH", f"/api/objetivos/{oid}/marcos/{m1['id']}",
                     {"depende_de": [m3["id"]]})
        check("marco-ciclo-bloqueado", s == 400, str(bad)[:80])
        s, obj = req("POST", f"/api/objetivos/{oid}/tarefas",
                     {"titulo": "Tirar passaporte", "data": None, "marco_id": m1["id"]})
        tm = next((t for t in obj["tarefas"] if t["titulo"] == "Tirar passaporte"), {}) if s == 201 else {}
        marco1 = next((m for m in obj["marcos"] if m["id"] == m1["id"]), {}) if s == 201 else {}
        check("marco-tarefa", s == 201 and tm.get("marco_id") == m1["id"]
              and any(t["id"] == tm["id"] for t in marco1.get("tarefas", [])), str(tm)[:120])
        # Marco travado some do backlog; urgente vence o filtro.
        s, obj = req("POST", f"/api/objetivos/{oid}/tarefas",
                     {"titulo": "Tirar visto", "data": None, "marco_id": m3["id"]})
        tv = next((t for t in obj["tarefas"] if t["titulo"] == "Tirar visto"), {}) if s == 201 else {}
        s, board_m = req("GET", "/api/board")
        oculto_m = next((t for t in board_m.get("todo_oculto", []) if t["id"] == tv.get("id")), {}) if s == 200 else {}
        check("backlog-oculta-marco-travado", s == 200
              and all(t["id"] != tv.get("id") for t in board_m["todo"])
              and oculto_m.get("motivo_oculto") == "marco"
              and board_m.get("backlog_oculto_marco") == 1,
              f"oculto={board_m.get('backlog_oculto_marco') if s == 200 else '?'}")
        # "A agendar" (doing sem dia) não é porta dos fundos: marco travado volta ao backlog.
        s_place, agendada = req("POST", f"/api/tasks/{tv['id']}/place", {"dest": "agendar", "index": 0})
        s, board_tray = req("GET", "/api/board")
        devolvida = next((t for t in board_tray.get("todo_oculto", []) if t["id"] == tv.get("id")), {})
        check("agendar-travada-volta-backlog", s_place == 200 and s == 200
              and agendada.get("column") == "doing" and agendada.get("day_label") is None
              and all(t["id"] != tv.get("id") for t in board_tray["doing"])
              and devolvida.get("column") == "todo" and devolvida.get("semana") is None
              and devolvida.get("motivo_oculto") == "marco",
              str(devolvida)[:140])
        s, _ = req("PATCH", f"/api/tasks/{tv['id']}", {"urgente": True})
        s, board_u = req("GET", "/api/board")
        urgente_m = next((t for t in board_u["todo"] if t["id"] == tv.get("id")), {}) if s == 200 else {}
        check("urgente-vence-marco", s == 200 and urgente_m.get("urgente") is True
              and urgente_m.get("motivo_oculto") == "marco"
              and board_u.get("backlog_oculto_marco") == 0,
              f"urgente={urgente_m.get('urgente')} oculto={board_u.get('backlog_oculto_marco') if s == 200 else '?'}")
        s, _ = req("PATCH", f"/api/tasks/{tv['id']}", {"urgente": False})
        s, bad = req("POST", f"/api/objetivos/{oid}/tarefas",
                     {"titulo": "Marco de outro objetivo", "marco_id": "marco_inexistente"})
        check("marco-tarefa-invalida", s == 404, str(bad)[:80])
        s, obj = req("POST", f"/api/objetivos/{oid}/tarefas", {"titulo": "Solta no objetivo"})
        solta = next((t for t in obj["tarefas"] if t["titulo"] == "Solta no objetivo"), {}) if s == 201 else {}
        check("marco-tarefa-solta", s == 201 and solta.get("marco_id") is None, str(solta)[:100])
        s, obj = req("POST", f"/api/objetivos/{oid}/tarefas/{solta['id']}/marco", {"marco_id": m1["id"]})
        solta = next((t for t in obj["tarefas"] if t["id"] == solta["id"]), {}) if s == 200 else {}
        check("marco-tarefa-mover", s == 200 and solta.get("marco_id") == m1["id"], str(solta)[:100])
        s, bad = req("POST", f"/api/objetivos/{oid}/tarefas/{solta['id']}/marco",
                     {"marco_id": "marco_inexistente"})
        check("marco-tarefa-mover-invalido", s == 404, str(bad)[:80])
        s, obj = req("POST", f"/api/objetivos/{oid}/marcos/{m1['id']}/concluir",
                     {"nota": "Emitido em 22/10", "data": _hoje_obj})
        m1c = next((m for m in obj["marcos"] if m["id"] == m1["id"]), {}) if s == 200 else {}
        check("marco-concluir", s == 200 and m1c.get("status") == "concluido"
              and m1c.get("concluido_em") == _hoje_obj and "Emitido" in m1c.get("conclusao_nota", ""),
              str(m1c)[:140])
        # Concluir o pré-requisito libera o marco seguinte; tarefa do marco concluído sai.
        s, board_c = req("GET", "/api/board")
        check("marco-concluido-libera", s == 200
              and any(t["id"] == tv.get("id") for t in board_c["todo"])
              and all(t["id"] != tm.get("id") for t in board_c["todo"])
              and any(t["id"] == tm.get("id") and t["motivo_oculto"] == "marco"
                      for t in board_c.get("todo_oculto", [])),
              f"todo={len(board_c.get('todo', [])) if s == 200 else '?'}")
        # Concluir marco não conclui o objetivo.
        s, obj = req("GET", f"/api/objetivos/{oid}")
        check("marco-nao-conclui-objetivo", s == 200 and obj["status"] == "ativo", str(obj.get("status")))
        s, obj = req("POST", f"/api/objetivos/{oid}/marcos/{m1['id']}/reabrir")
        m1c = next((m for m in obj["marcos"] if m["id"] == m1["id"]), {}) if s == 200 else {}
        check("marco-reabrir", s == 200 and m1c.get("status") == "aberto"
              and m1c.get("concluido_em") is None, str(m1c)[:120])
        s, board_r = req("GET", "/api/board")
        check("marco-reabrir-oculta-de-novo", s == 200
              and any(t["id"] == tm.get("id") for t in board_r["todo"])
              and all(t["id"] != tv.get("id") for t in board_r["todo"]),
              f"todo={len(board_r.get('todo', [])) if s == 200 else '?'}")
        req("DELETE", f"/api/tasks/{tv['id']}")
        s, obj = req("POST", f"/api/objetivos/{oid}/marcos/{m1['id']}/anexos", {
            "nome": "historico.pdf", "categoria": "Apostilados",
            "conteudo_base64": base64.b64encode(b"%PDF-1.4\n%%EOF\n").decode(),
        })
        doc = next((a for a in obj.get("anexos", []) if a["nome"] == "historico.pdf"), {}) if s == 201 else {}
        check("marco-anexo", s == 201 and doc.get("marco_id") == m1["id"]
              and doc.get("categoria") == "Apostilados", str(doc)[:120])
        s, patch = req("PATCH", f"/api/anexos/{doc['id']}", {"categoria": "Documentos"})
        check("anexo-categoria-editavel", s == 200 and patch.get("categoria") == "Documentos",
              str(patch)[:120])
        s, patch = req("PATCH", f"/api/anexos/{doc['id']}", {"marco_id": None})
        check("anexo-desvincula-marco", s == 200 and patch.get("marco_id") is None, str(patch)[:100])
        s, obj = req("DELETE", f"/api/objetivos/{oid}/marcos/{m3['id']}")
        check("marco-delete", s == 200 and len(obj["marcos"]) == 2
              and all(m["id"] != m3["id"] for m in obj["marcos"]), str(s))

        s, bad = req("PATCH", f"/api/objetivos/{oid}", {"unidade_contribuicao": "min"})
        check("objetivo-unidade-bloqueada", s == 400, str(bad)[:100])
        s, obj = req("POST", f"/api/objetivos/{oid}/vincular", {"tarefa_id": tid, "contribuicao": 1})
        check("objetivo-vincular", s == 200 and any(t["id"] == tid for t in obj["tarefas"]),
              f"tarefas={len(obj.get('tarefas', [])) if s == 200 else '?'}")
        # Vincular tarefa do backlog não planeja sozinho (semana continua NULL).
        s, solta = req("POST", "/api/tasks", {"titulo": "Solta para objetivo"})
        s, obj = req("POST", f"/api/objetivos/{oid}/vincular", {"tarefa_id": solta["id"], "contribuicao": 2})
        vinculada = next((t for t in obj["tarefas"] if t["id"] == solta["id"]), {}) if s == 200 else {}
        check("objetivo-vincular-backlog", s == 200 and vinculada.get("semana") is None
              and vinculada.get("contribuicao") == 2, str(vinculada)[:100])
        s, bad = req("POST", f"/api/objetivos/{oid}/tarefas",
                     {"titulo": "Fora da semana", "data": "2020-01-06"})
        check("objetivo-tarefa-fora-da-semana", s == 400, str(bad)[:100])
        # TaskDetail vincula/desvincula por PATCH mantendo a semana planejada.
        s, patch = req("PATCH", f"/api/tasks/{tid}", {"objetivo_id": oid, "contribuicao": 3})
        check("task-patch-objetivo", s == 200 and patch["objetivo_id"] == oid
              and patch["contribuicao"] == 3 and patch["semana"] == _mon3, str(patch)[:110])
        s, patch = req("PATCH", f"/api/tasks/{tid}", {"objetivo_id": None, "contribuicao": None})
        check("task-patch-desvincula", s == 200 and patch["objetivo_id"] is None
              and patch["contribuicao"] is None, str(patch)[:110])
        # Objetivo pausado/concluído tira as tarefas dele do backlog (e o aviso conta).
        s, _ = req("POST", f"/api/objetivos/{oid}/status", {"status": "pausado"})
        s, board_p = req("GET", "/api/board")
        check("backlog-oculta-objetivo-pausado", s == 200
              and all(t["id"] != solta["id"] for t in board_p["todo"])
              and board_p.get("backlog_oculto", 0) >= 1,
              f"oculto={board_p.get('backlog_oculto') if s == 200 else '?'}")
        s, _ = req("POST", f"/api/objetivos/{oid}/status", {"status": "ativo"})
        s, board_a = req("GET", "/api/board")
        check("backlog-volta-objetivo-ativo", s == 200
              and any(t["id"] == solta["id"] for t in board_a["todo"])
              and board_a.get("backlog_oculto") == 0, str(board_a.get("backlog_oculto")))
        # Agendado = pausado com data de retomada; continua listado, mas some da semana.
        s, obj = req("POST", f"/api/objetivos/{oid}/status", {
            "status": "agendado", "retomar_em": "2030-01", "nota": "Depois da prova",
        })
        check("objetivo-agendado", s == 200 and obj["status"] == "agendado"
              and obj["retomar_em"] == "2030-01"
              and any(h["tipo"] == "status" and h["nota"] == "Depois da prova"
                      for h in obj["historico"]), str(obj)[:120])
        s, board_ag = req("GET", "/api/board")
        check("backlog-oculta-objetivo-agendado", s == 200
              and all(t["id"] != solta["id"] for t in board_ag["todo"])
              and board_ag.get("backlog_oculto", 0) >= 1,
              f"oculto={board_ag.get('backlog_oculto') if s == 200 else '?'}")
        s, bad = req("POST", f"/api/objetivos/{oid}/status", {"status": "agendado"})
        check("objetivo-agendado-sem-data", s == 400, str(bad)[:80])
        s, obj = req("POST", f"/api/objetivos/{oid}/status", {"status": "ativo"})
        check("objetivo-retomar-limpa-data", s == 200 and obj["status"] == "ativo"
              and obj["retomar_em"] is None, str(obj)[:100])
        s, _ = req("POST", f"/api/objetivos/{oid}/concluir", {"nota": "Cheguei do outro lado"})
        s, board_c = req("GET", "/api/board")
        check("backlog-oculta-objetivo-concluido", s == 200
              and all(t["id"] != solta["id"] for t in board_c["todo"])
              and board_c.get("backlog_oculto", 0) >= 1,
              f"oculto={board_c.get('backlog_oculto') if s == 200 else '?'}")
        s, obj = req("POST", f"/api/objetivos/{oid}/reabrir")
        s, board_r = req("GET", "/api/board")
        check("backlog-volta-objetivo-reaberto", s == 200
              and any(t["id"] == solta["id"] for t in board_r["todo"]),
              str(board_r.get("backlog_oculto")))
        s, _ = req("DELETE", f"/api/objetivos/{oid}")
        check("objetivo-delete", s == 200, str(s))
        s, board2 = req("GET", "/api/board")
        solta = [t for t in board2.get("doing", []) if t["id"] == tid]
        check("objetivo-desvincula-tarefas", s == 200 and solta
              and solta[0]["objetivo_id"] is None and solta[0]["contribuicao"] is None, str(solta)[:100])
        req("DELETE", f"/api/tasks/{wr['id']}")
        req("DELETE", f"/api/tasks/{wr2['id']}")
        # Excluir uma tarefa fechada limpa as métricas da semana (caso das tarefas da IA).
        s, lixo = req("POST", "/api/tasks", {"titulo": "Lixo da IA"})
        req("POST", f"/api/tasks/{lixo['id']}/place", {"dest": "Seg", "index": 0})
        req("POST", f"/api/tasks/{lixo['id']}/place", {"dest": "done", "index": 0})
        s, met_before = req("GET", "/api/metricas")
        s, _ = req("DELETE", f"/api/tasks/{lixo['id']}")
        s, met_after = req("GET", "/api/metricas")
        check("kpi-tarefa-excluida", s == 200
              and met_before["tarefas"]["fechadas"] - met_after["tarefas"]["fechadas"] == 1
              and met_before["tarefas"]["planejadas"] - met_after["tarefas"]["planejadas"] == 1,
              f"fechadas {met_before['tarefas']['fechadas']}->{met_after['tarefas']['fechadas']}")
        s, _ = req("DELETE", f"/api/tasks/{tid}")
        check("delete-task", s == 200)
        s, _ = req("DELETE", f"/api/sessions/{sid}")
        check("delete-session", s == 200)
        s, bad = req("POST", "/api/stt", {})
        check("stt-requires-audio", s == 400, str(bad)[:80])
        s, bad = req("POST", "/api/stt", {"audio_b64": "!!!"})
        check("stt-rejects-bad-b64", s == 400, str(bad)[:80])
        s, bad = req("POST", "/api/nota/refinar", {})
        check("refinar-requires-texto", s == 400, str(bad)[:80])
        s, bad = req("POST", "/api/nota/refinar", {"texto": "x" * 4001})
        check("refinar-rejects-long", s == 400, str(bad)[:80])
        s, bad = req("POST", "/api/nota/assist", {"texto": "alguma nota"})
        check("assist-requires-instrucao", s == 400, str(bad)[:80])
        s, bad = req("POST", "/api/nota/assist", {"texto": "x" * 6001, "instrucao": "resuma"})
        check("assist-rejects-long", s == 400, str(bad)[:80])
        s, cfg = req("GET", "/api/agent")
        check("agent-defaults", s == 200 and cfg["temperature"] == 0.7 and cfg["persona"] == "", str(cfg)[:80])
        s, cfg = req("PATCH", "/api/agent", {"persona": "Direto", "behavior": "Respostas curtas", "temperature": 0.2})
        check("agent-save", s == 200 and cfg["persona"] == "Direto" and cfg["temperature"] == 0.2, str(cfg)[:80])
        s, cfg = req("PATCH", "/api/agent", {"persona": "", "behavior": "", "temperature": 9})
        check("agent-clamp", s == 200 and cfg["temperature"] == 2.0, str(cfg)[:80])
        s, bad = req("PATCH", "/api/agent", {"temperature": "quente"})
        check("agent-bad-temp", s == 400, str(bad)[:80])

        # Ferramentas de objetivo do agente. Roda em subprocesso com o DB_PATH
        # temporário para não encostar no cofres/cache.db real.
        tool_code = r'''
import json
from backend import agent, db, kanban, objetivos

db.init_db()
conn = db.connect()

def call(name, args):
    return agent.execute_tool(conn, name, args)

out = {}
out["criar"] = call("criar_objetivo", {"titulo": "Agente Objetivo", "ancora": "2027-06", "descricao": "teste"})
row = conn.execute("SELECT id FROM objetivos WHERE titulo = 'Agente Objetivo'").fetchone()
oid = row["id"]
out["listar"] = call("listar_objetivos", {})
out["pausar"] = call("atualizar_objetivo", {"id_ou_titulo": "Agente Objetivo", "status": "pausado"})
out["concluir"] = call("atualizar_objetivo", {"id_ou_titulo": "Agente Objetivo", "status": "concluido"})
out["marco"] = call("criar_marco", {"objetivo": "Agente Objetivo", "titulo": "Marco A"})
out["marco2"] = call("criar_marco", {"objetivo": oid, "titulo": "Marco B", "depende_de": ["Marco A"]})
out["marco_edit"] = call("atualizar_marco", {"objetivo": oid, "marco": "Marco A", "alvo": "2027-01"})
out["tarefa"] = call("criar_tarefa_objetivo", {"objetivo": oid, "titulo": "Tarefa do agente", "marco": "Marco A"})
solta = kanban.create_task(conn, "Tarefa solta", "todo")
out["vincular"] = call("vincular_tarefa_objetivo", {"objetivo": oid, "tarefa": solta["id"], "marco": "Marco A"})
out["excluir_marco"] = call("excluir_marco", {"objetivo": oid, "marco": "Marco B"})
com_dia = kanban.create_task(conn, "Tarefa com dia", "todo")
kanban.place_task(conn, com_dia["id"], "Seg", 999)
out["limpar_dia"] = call("atualizar_tarefa", {"id_ou_titulo": com_dia["id"], "day_label": ""})
linha = conn.execute("SELECT task_column, day_label, semana FROM tasks WHERE id = ?", (com_dia["id"],)).fetchone()
out["limpar_dia_estado"] = dict(linha)
backlog_dia = kanban.create_task(conn, "Agendar pelo agente", "todo")
out["agendar_dia"] = call("atualizar_tarefa", {"id_ou_titulo": backlog_dia["id"], "day_label": "Sex"})
linha_dia = conn.execute("SELECT task_column, day_label, semana FROM tasks WHERE id = ?", (backlog_dia["id"],)).fetchone()
out["agendar_dia_estado"] = dict(linha_dia)
out["semana_atual"] = kanban.week_monday()
conn.execute("DELETE FROM tasks WHERE id = ?", (backlog_dia["id"],))
conn.commit()
alvo = kanban.create_task(conn, "Apagar teste", "todo")
out["excluir"] = call("excluir_tarefas", {"itens": [alvo["id"]]})
out["excluir_sumiu"] = conn.execute("SELECT 1 FROM tasks WHERE id = ?", (alvo["id"],)).fetchone() is None
out["excluir_ambiguo"] = call("excluir_tarefas", {"itens": ["Tarefa"]})
obj = objetivos.get_objetivo(conn, oid)
out["estado"] = {
    "status": obj["status"],
    "marcos": [m["titulo"] for m in obj["marcos"]],
    "tarefas": sorted(t["titulo"] for t in obj["tarefas"]),
    "alvo_a": next((m["alvo"] for m in obj["marcos"] if m["titulo"] == "Marco A"), ""),
}
objetivos.delete_objetivo(conn, oid)
out["restantes"] = len(objetivos.list_objetivos(conn))
conn.close()
print(json.dumps(out, ensure_ascii=False))
'''
        run = subprocess.run([sys.executable, "-c", tool_code], cwd=ROOT, env=env,
                             capture_output=True, text=True, timeout=120)
        try:
            tool_out = json.loads(run.stdout.strip().splitlines()[-1]) if run.stdout.strip() else {}
        except (ValueError, IndexError):
            tool_out = {}
        estado = tool_out.get("estado", {})
        check("agent-tool-criar-objetivo", "Objetivo criado" in tool_out.get("criar", ""),
              tool_out.get("criar", run.stderr[-200:]))
        check("agent-tool-listar-objetivos", "Agente Objetivo" in tool_out.get("listar", ""),
              tool_out.get("listar", "")[:120])
        check("agent-tool-pausar-objetivo", "pausado" in tool_out.get("pausar", ""),
              tool_out.get("pausar", "")[:120])
        check("agent-tool-nao-conclui", "decisão do usuário" in tool_out.get("concluir", ""),
              tool_out.get("concluir", "")[:120])
        check("agent-tool-criar-marco", "Marco A" in tool_out.get("marco", ""),
              tool_out.get("marco", "")[:120])
        check("agent-tool-marco-dependencia", "Marco B" in tool_out.get("marco2", ""),
              tool_out.get("marco2", "")[:120])
        check("agent-tool-atualizar-marco", "2027-01" in tool_out.get("marco_edit", ""),
              tool_out.get("marco_edit", "")[:120])
        check("agent-tool-tarefa-objetivo", "backlog" in tool_out.get("tarefa", ""),
              tool_out.get("tarefa", "")[:120])
        check("agent-tool-vincular-tarefa", "vinculada" in tool_out.get("vincular", ""),
              tool_out.get("vincular", "")[:120])
        check("agent-tool-excluir-marco", "excluído" in tool_out.get("excluir_marco", ""),
              tool_out.get("excluir_marco", "")[:120])
        check("agent-tool-limpar-dia-volta-backlog",
              "devolvida ao backlog" in tool_out.get("limpar_dia", "")
              and tool_out.get("limpar_dia_estado") == {"task_column": "todo", "day_label": None, "semana": None},
              str(tool_out.get("limpar_dia_estado"))[:120])
        check("agent-tool-agendar-dia",
              "Tarefa atualizada" in tool_out.get("agendar_dia", "")
              and tool_out.get("agendar_dia_estado") == {
                  "task_column": "doing",
                  "day_label": "Sex",
                  "semana": tool_out.get("semana_atual"),
              },
              str(tool_out.get("agendar_dia_estado"))[:120])
        check("agent-tool-excluir-tarefa", "Excluídas: Apagar teste" in tool_out.get("excluir", "")
              and tool_out.get("excluir_sumiu") is True, str(tool_out.get("excluir", ""))[:120])
        check("agent-tool-excluir-ambiguo", "ambíguo" in tool_out.get("excluir_ambiguo", ""),
              str(tool_out.get("excluir_ambiguo", ""))[:120])
        check("agent-tool-estado-final", estado.get("status") == "pausado"
              and estado.get("marcos") == ["Marco A"]
              and estado.get("tarefas") == ["Tarefa do agente", "Tarefa solta"]
              and estado.get("alvo_a") == "2027-01", str(estado)[:160])
        check("agent-tool-limpeza", tool_out.get("restantes") == 0, str(tool_out.get("restantes")))
    finally:
        proc.terminate()

    # --- multiusuário: servidor separado, porta e dados temporários próprios ---
    legacy_auth = tmp / "cache-auth-legado.db"
    la = _sql.connect(legacy_auth)
    la.executescript(
        "CREATE TABLE tasks (id TEXT PRIMARY KEY, titulo TEXT NOT NULL, "
        "task_column TEXT NOT NULL DEFAULT 'todo', position REAL NOT NULL DEFAULT 0, "
        "created_at TEXT NOT NULL, updated_at TEXT NOT NULL);"
        "INSERT INTO tasks (id, titulo, task_column, position, created_at, updated_at) "
        "VALUES ('t_legado_auth', 'Tarefa legada da conta inicial', 'todo', 0, "
        "'2026-01-01T00:00:00', '2026-01-01T00:00:00');"
    )
    la.commit()
    la.close()

    auth_env = dict(
        os.environ,
        BACKEND_PORT=PORT_AUTH,
        DB_PATH=str(legacy_auth),
        ANEXOS_DIR=str(tmp / "anexos-auth"),
        AUTH_DB_PATH=str(tmp / "auth.db"),
        USERS_DIR=str(tmp / "users"),
        TIBA_AUTH="on",
        TIBA_USER="tiba",
        TIBA_PASSWORD="senha-teste-123",
        TIBA_NOME="Patrick",
        TIBA_SIGNUP_CODE="segredo123",
        COOKIE_SECURE="0",
    )
    auth_proc = subprocess.Popen(
        [sys.executable, "-m", "backend.server"], cwd=ROOT, env=auth_env,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    try:
        up = False
        for _ in range(50):
            try:
                with urllib.request.urlopen(
                    f"http://127.0.0.1:{PORT_AUTH}/api/health", timeout=1
                ) as resp:
                    up = resp.status == 200
                    break
            except Exception:
                time.sleep(0.2)
        check("auth-boot", up)

        anon, _ = client()
        s, me, _ = creq(anon, "GET", "/api/auth/me")
        check(
            "auth-me-anonimo",
            s == 200 and me["auth"] is True and me["user"] is None and me["signup_code"] is True,
            str(me)[:100],
        )
        s, body, _ = creq(anon, "GET", "/api/board")
        check("auth-bloqueia-sem-cookie", s == 401, str(body)[:80])
        s, body, _ = creq(anon, "GET", "/api/profile/avatar")
        check("auth-avatar-sem-cookie", s == 401, str(body)[:80])
        s, body, _ = creq(anon, "POST", "/api/auth/login", {"username": "tiba", "password": "errada-123"})
        check("auth-login-errado", s == 401, str(body)[:80])

        dono, _ = client()
        s, body, headers = creq(
            dono, "POST", "/api/auth/login", {"username": "tiba", "password": "senha-teste-123"}
        )
        cookie = headers.get("Set-Cookie", "")
        check(
            "auth-login-migra-conta",
            s == 200 and body["user"]["nome"] == "Patrick" and body["user"]["username"] == "tiba",
            str(body)[:120],
        )
        check(
            "auth-cookie-flags",
            "HttpOnly" in cookie and "SameSite=Lax" in cookie
            and "Max-Age=" in cookie and "Secure" not in cookie,
            cookie[:140],
        )

        s, board, _ = creq(dono, "GET", "/api/board")
        titulos = [t["titulo"] for col in ("todo", "doing", "done", "encerrada") for t in board.get(col, [])]
        check(
            "auth-migrou-banco-legado",
            s == 200 and "Tarefa legada da conta inicial" in titulos,
            str(titulos)[:120],
        )
        s, body, _ = creq(dono, "POST", "/api/tasks", {"titulo": "Só do dono", "column": "todo"})
        check("auth-dono-cria-tarefa", s == 201, str(body)[:100])

        ana, _ = client()
        s, body, _ = creq(
            ana, "POST", "/api/auth/signup",
            {"username": "ana", "nome": "Ana", "password": "senha-da-ana-1"},
        )
        check("auth-signup-exige-codigo", s == 403, str(body)[:80])
        s, body, _ = creq(
            ana, "POST", "/api/auth/signup",
            {"username": "ana", "nome": "Ana", "password": "senha-da-ana-1", "code": "segredo123"},
        )
        check(
            "auth-signup",
            s == 201 and body["user"]["username"] == "ana" and body["user"]["nome"] == "Ana",
            str(body)[:100],
        )
        s, board_ana, _ = creq(ana, "GET", "/api/board")
        titulos_ana = [t["titulo"] for col in ("todo", "doing", "done", "encerrada") for t in board_ana.get(col, [])]
        check(
            "auth-isolamento-ana",
            s == 200 and "Tarefa legada da conta inicial" not in titulos_ana and "Só do dono" not in titulos_ana,
            str(titulos_ana)[:120],
        )
        s, body, _ = creq(ana, "POST", "/api/tasks", {"titulo": "Só da Ana", "column": "todo"})
        check("auth-ana-cria-tarefa", s == 201, str(body)[:100])

        outro, _ = client()
        creq(outro, "POST", "/api/auth/login", {"username": "tiba", "password": "senha-teste-123"})
        s, board_dono, _ = creq(outro, "GET", "/api/board")
        titulos_dono = [t["titulo"] for col in ("todo", "doing", "done", "encerrada") for t in board_dono.get(col, [])]
        check(
            "auth-isolamento-dono",
            "Só do dono" in titulos_dono and "Só da Ana" not in titulos_dono,
            str(titulos_dono)[:120],
        )

        s, body, _ = creq(
            anon, "POST", "/api/auth/signup",
            {"username": "ana", "nome": "Ana", "password": "outra-senha-1", "code": "segredo123"},
        )
        check("auth-signup-duplicado", s == 400, str(body)[:100])
        s, body, _ = creq(
            anon, "POST", "/api/auth/signup",
            {"username": "a", "nome": "A", "password": "12345678", "code": "segredo123"},
        )
        check("auth-signup-usuario-invalido", s == 400, str(body)[:100])
        s, body, _ = creq(
            anon, "POST", "/api/auth/signup",
            {"username": "curto", "nome": "Curto", "password": "123", "code": "segredo123"},
        )
        check("auth-signup-senha-curta", s == 400, str(body)[:100])

        s, body, _ = creq(dono, "GET", "/api/profile/avatar")
        check("auth-avatar-ausente", s == 404, str(body)[:80])
        s, body, _ = creq(dono, "POST", "/api/profile/avatar", {"conteudo_base64": PNG_1PX})
        check("auth-avatar-upload", s == 200 and body["avatar"] is True and body["avatar_at"], str(body)[:120])
        s, body, headers = creq(dono, "GET", "/api/profile/avatar")
        check(
            "auth-avatar-serve",
            s == 200 and headers.get("Content-Type") == "image/png" and bytes(body).startswith(b"\x89PNG"),
            f"{s} {headers.get('Content-Type')}",
        )
        s, body, _ = creq(dono, "POST", "/api/profile", {"nome": "Patrick O."})
        check("auth-perfil-nome", s == 200 and body["nome"] == "Patrick O.", str(body)[:100])
        s, body, _ = creq(dono, "POST", "/api/profile", {"nome": "Patrick O.", "username": "a"})
        check("auth-usuario-invalido", s == 400, str(body)[:100])
        s, body, _ = creq(dono, "POST", "/api/profile", {"nome": "Patrick O.", "username": "patrick"})
        check("auth-troca-usuario", s == 200 and body["username"] == "patrick", str(body)[:100])
        s, body, _ = creq(ana, "POST", "/api/profile", {"nome": "Ana", "username": "patrick"})
        check("auth-usuario-duplicado", s == 400, str(body)[:100])
        s, body, _ = creq(anon, "POST", "/api/auth/login", {"username": "tiba", "password": "senha-teste-123"})
        check("auth-login-usuario-antigo", s == 401, str(body)[:100])
        s, body, _ = creq(dono, "DELETE", "/api/profile/avatar")
        check("auth-avatar-remove", s == 200 and body["avatar"] is False, str(body)[:100])

        s, body, _ = creq(dono, "POST", "/api/profile/password", {"atual": "errada", "nova": "nova-senha-123"})
        check("auth-senha-atual-errada", s == 400, str(body)[:100])
        s, body, _ = creq(dono, "POST", "/api/profile/password", {"atual": "senha-teste-123", "nova": "nova-senha-123"})
        check("auth-troca-senha", s == 200 and body.get("ok") is True, str(body)[:100])
        s, body, _ = creq(dono, "POST", "/api/auth/logout", {})
        check("auth-logout-pos-troca", s == 200, str(body)[:80])
        s, body, _ = creq(dono, "POST", "/api/auth/login", {"username": "patrick", "password": "nova-senha-123"})
        check("auth-login-senha-nova", s == 200 and body["user"]["username"] == "patrick", str(body)[:100])

        db_files = sorted(p.name for p in (tmp / "users").glob("*.db"))
        check("auth-um-db-por-conta", len(db_files) == 2, str(db_files))

        for _ in range(5):
            creq(anon, "POST", "/api/auth/login", {"username": "vitima", "password": "errada"})
        s, body, _ = creq(anon, "POST", "/api/auth/login", {"username": "vitima", "password": "errada"})
        check("auth-rate-limit", s == 429, str(body)[:100])

        s, body, headers = creq(dono, "POST", "/api/auth/logout", {})
        check(
            "auth-logout",
            s == 200 and "Max-Age=0" in headers.get("Set-Cookie", ""),
            headers.get("Set-Cookie", "")[:100],
        )
        s, body, _ = creq(dono, "GET", "/api/board")
        check("auth-logout-invalida-sessao", s == 401, str(body)[:80])
    finally:
        auth_proc.terminate()
        try:
            auth_proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            auth_proc.kill()

    print(f"\n{len(failures)} falhas: {failures}" if failures else "\nSMOKE OK — tudo verde")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
