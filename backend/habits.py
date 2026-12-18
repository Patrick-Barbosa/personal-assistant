"""Daily habits (max 10, binary + numeric) + daily quick notes. Plain functions."""
import re
import uuid
from datetime import date, datetime

from . import kanban

MAX_HABITS = 10
TIPOS = ("binary", "numeric")
DATA_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

HABIT_CATEGORY = "habitos"  # categoria fixa de todo hábito; o usuário não edita

# Marcos de sequência (sessões feitas em ordem) e de tempo (semanas desde a criação).
MARCOS_SEQUENCIA = (
    (7, "7 sessões em sequência"),
    (30, "30 sessões em sequência"),
    (100, "100 sessões em sequência"),
    (365, "365 sessões em sequência"),
)
MARCOS_TEMPO = (
    (4, "4 semanas de hábito"),
    (12, "3 meses de hábito"),
    (26, "6 meses de hábito"),
    (52, "1 ano de hábito"),
)
MARCOS_SEQUENCIA_POR_VALOR = dict(MARCOS_SEQUENCIA)


def today_str() -> str:
    return datetime.now().strftime("%Y-%m-%d")


def now_iso() -> str:
    return datetime.now().isoformat(timespec="seconds")


def _check_data(data: str) -> str:
    data = (data or "").strip() or today_str()
    if not DATA_RE.match(data):
        raise ValueError(f"data inválida: {data}. Use YYYY-MM-DD.")
    return data


def habit_to_dict(row, valor: float = 0, feito: int = 0) -> dict:
    keys = row.keys()
    return {
        "id": row["id"],
        "nome": row["nome"],
        "tipo": row["tipo"],
        "unidade": row["unidade"],
        "meta": row["meta"] if "meta" in keys else 0,
        "dias": row["dias"] if "dias" in keys else "",
        "valor": valor,
        "feito": feito,
        "arquivado": bool(row["archived_at"]) if "archived_at" in keys else False,
        "created_at": row["created_at"],
    }


def cumprido(tipo: str, valor: float, meta: float, feito=None) -> bool:
    """Dia conta como feito? Flag explícita manda; sem ela, regra antiga."""
    if feito is not None:
        return bool(feito)
    if (valor or 0) <= 0:
        return False
    if tipo == "numeric" and (meta or 0) > 0:
        return valor >= meta
    return True


def _celebracao_dict(row) -> dict:
    keys = row.keys()
    return {
        "id": row["id"],
        "habit_id": row["habit_id"],
        "habit_nome": row["habit_nome"] if "habit_nome" in keys else "",
        "tipo": row["tipo"],
        "valor": row["valor"],
        "rotulo": row["rotulo"],
        "alcancado_em": row["alcancado_em"],
        "visto_em": row["visto_em"],
    }


def registrar_celebracao(conn, habit_id: str, habit_nome: str, tipo: str, valor: int, rotulo: str, data: str) -> dict | None:
    """Grava um marco; devolve None se ele já tinha sido alcançado antes."""
    cid = f"cel_{uuid.uuid4().hex[:12]}"
    cur = conn.execute(
        "INSERT OR IGNORE INTO habit_celebracoes "
        "(id, habit_id, tipo, valor, rotulo, alcancado_em) VALUES (?, ?, ?, ?, ?, ?)",
        (cid, habit_id, tipo, valor, rotulo, data),
    )
    conn.commit()
    if cur.rowcount <= 0:
        return None
    return {
        "id": cid, "habit_id": habit_id, "habit_nome": habit_nome, "tipo": tipo,
        "valor": valor, "rotulo": rotulo, "alcancado_em": data, "visto_em": None,
    }


def registrar_celebracoes_tempo(conn, habit, ref: str = "") -> list[dict]:
    """Celebra 4/12/26/52 semanas desde a criação.

    Só dispara perto da semana exata (tolerância de 13 dias para quem não abriu
    o app naquele dia). Assim um hábito antigo não recebe vários marcos de uma vez.
    """
    criado = (habit["created_at"] if "created_at" in habit.keys() else "") or ""
    if len(criado) < 10:
        return []
    ref = ref or today_str()
    try:
        dias = (date.fromisoformat(ref) - date.fromisoformat(criado[:10])).days
    except ValueError:
        return []
    if not conn.execute(
        "SELECT 1 FROM habit_checks WHERE habit_id = ? AND feito = 1 LIMIT 1", (habit["id"],)
    ).fetchone():
        return []
    novos = []
    for semanas, rotulo in MARCOS_TEMPO:
        if semanas * 7 <= dias <= semanas * 7 + 13:
            novo = registrar_celebracao(conn, habit["id"], habit["nome"], "tempo", semanas, rotulo, ref)
            if novo:
                novos.append(novo)
    return novos


def list_celebracoes(conn, limit: int = 12) -> list[dict]:
    """Marcos recentes, com o nome do hábito; inclui os já vistos."""
    rows = conn.execute(
        "SELECT c.*, h.nome AS habit_nome FROM habit_celebracoes c "
        "JOIN habits h ON h.id = c.habit_id "
        "ORDER BY c.alcancado_em DESC, c.id DESC LIMIT ?",
        (limit,),
    ).fetchall()
    return [_celebracao_dict(r) for r in rows]


def marcar_celebracao_vista(conn, celebracao_id: str) -> dict:
    row = conn.execute(
        "SELECT c.*, h.nome AS habit_nome FROM habit_celebracoes c "
        "JOIN habits h ON h.id = c.habit_id WHERE c.id = ?",
        (celebracao_id,),
    ).fetchone()
    if not row:
        raise LookupError(f"celebração não encontrada: {celebracao_id}")
    if not row["visto_em"]:
        conn.execute(
            "UPDATE habit_celebracoes SET visto_em = ? WHERE id = ?", (now_iso(), celebracao_id)
        )
        conn.commit()
        row = conn.execute(
            "SELECT c.*, h.nome AS habit_nome FROM habit_celebracoes c "
            "JOIN habits h ON h.id = c.habit_id WHERE c.id = ?",
            (celebracao_id,),
        ).fetchone()
    return _celebracao_dict(row)


def list_habits(conn, data: str = "", incluir_arquivados: bool = False) -> list[dict]:
    """Hábitos ativos por padrão; incluir_arquivados=True devolve todos (ativos primeiro)."""
    data = _check_data(data)
    if incluir_arquivados:
        rows = conn.execute("SELECT * FROM habits ORDER BY archived_at IS NOT NULL, created_at, id").fetchall()
    else:
        rows = conn.execute("SELECT * FROM habits WHERE archived_at IS NULL ORDER BY created_at, id").fetchall()
    checks = {r["habit_id"]: (r["valor"], r["feito"] if "feito" in r.keys() else 0)
              for r in conn.execute("SELECT * FROM habit_checks WHERE data = ?", (data,)).fetchall()}
    return [habit_to_dict(r, *checks.get(r["id"], (0, 0))) for r in rows]


def _norm_dias(dias) -> str:
    if isinstance(dias, str):
        parts = [p.strip() for p in dias.split(",")]
    else:
        parts = list(dias or [])
    valid = ("Seg", "Ter", "Qua", "Qui", "Sex", "Sab", "Dom")
    return ",".join(p for p in parts if p in valid)


def create_habit(conn, nome: str, tipo: str = "binary", unidade: str = "", meta: float = 0, dias="") -> dict:
    nome = (nome or "").strip()
    if not nome:
        raise ValueError("nome vazio")
    tipo = (tipo or "binary").strip()
    if tipo not in TIPOS:
        raise ValueError(f"tipo inválido: {tipo}")
    try:
        meta = float(meta or 0)
    except (TypeError, ValueError):
        raise ValueError("meta deve ser número")
    if meta < 0:
        raise ValueError("meta não pode ser negativa")
    total = conn.execute("SELECT COUNT(*) AS c FROM habits WHERE archived_at IS NULL").fetchone()["c"]
    if total >= MAX_HABITS:
        raise ValueError("máximo de 10 hábitos ativos")
    hid = f"h_{uuid.uuid4().hex[:12]}"
    conn.execute(
        "INSERT INTO habits (id, nome, tipo, unidade, meta, dias, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (hid, nome, tipo, (unidade or "").strip(), meta, _norm_dias(dias), now_iso()),
    )
    conn.commit()
    return habit_to_dict(conn.execute("SELECT * FROM habits WHERE id = ?", (hid,)).fetchone(), 0, 0)


def delete_habit(conn, habit_id: str) -> None:
    """Exclui o hábito de vez: checks (FK cascade), tarefas-espelho e histórico somem."""
    row = conn.execute("SELECT id FROM habits WHERE id = ?", (habit_id,)).fetchone()
    if not row:
        raise LookupError(f"hábito não encontrado: {habit_id}")
    conn.execute("DELETE FROM habit_tasks WHERE habit_id = ?", (habit_id,))
    conn.execute("DELETE FROM tasks WHERE habit_id = ?", (habit_id,))
    conn.execute("DELETE FROM habits WHERE id = ?", (habit_id,))
    conn.commit()


def set_arquivado(conn, habit_id: str, arquivado: bool) -> dict:
    """Arquiva (some das telas, mantém histórico) ou reativa um hábito.

    Arquivar remove as tarefas-espelho pendentes; as concluídas ficam como histórico.
    Reativar recria as tarefas da semana atual e respeita o limite de 10 ativos.
    """
    row = conn.execute("SELECT * FROM habits WHERE id = ?", (habit_id,)).fetchone()
    if not row:
        raise LookupError(f"hábito não encontrado: {habit_id}")
    arquivado = bool(arquivado)
    if arquivado:
        conn.execute("UPDATE habits SET archived_at = ? WHERE id = ?", (now_iso(), habit_id))
        pend = conn.execute(
            "SELECT id FROM tasks WHERE habit_id = ? AND task_column NOT IN ('done', 'encerrada')",
            (habit_id,),
        ).fetchall()
        ids = [r["id"] for r in pend]
        if ids:
            marks = ", ".join("?" for _ in ids)
            conn.execute(f"DELETE FROM tasks WHERE id IN ({marks})", ids)
            conn.execute(f"DELETE FROM habit_tasks WHERE task_id IN ({marks})", ids)
    else:
        ativos = conn.execute("SELECT COUNT(*) AS c FROM habits WHERE archived_at IS NULL").fetchone()["c"]
        if ativos >= MAX_HABITS:
            raise ValueError("máximo de 10 hábitos ativos. Arquive ou exclua um antes de reativar.")
        conn.execute("UPDATE habits SET archived_at = NULL WHERE id = ?", (habit_id,))
    conn.commit()
    if not arquivado:
        ensure_habit_tasks(conn)
    data = habits_today(conn)
    return habit_to_dict(conn.execute("SELECT * FROM habits WHERE id = ?", (habit_id,)).fetchone(), data.get(habit_id, 0))


def update_habit(conn, habit_id: str, patch: dict) -> dict:
    row = conn.execute("SELECT * FROM habits WHERE id = ?", (habit_id,)).fetchone()
    if not row:
        raise LookupError(f"hábito não encontrado: {habit_id}")
    updates: dict = {}
    if "nome" in patch:
        nome = (patch.get("nome") or "").strip()
        if not nome:
            raise ValueError("nome vazio")
        updates["nome"] = nome
    if "unidade" in patch:
        updates["unidade"] = (patch.get("unidade") or "").strip()
    if "meta" in patch:
        try:
            meta = float(patch.get("meta") or 0)
        except (TypeError, ValueError):
            raise ValueError("meta deve ser número")
        if meta < 0:
            raise ValueError("meta não pode ser negativa")
        updates["meta"] = meta
    if "dias" in patch:
        updates["dias"] = _norm_dias(patch.get("dias"))
    if updates:
        sets = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(f"UPDATE habits SET {sets} WHERE id = ?", (*updates.values(), habit_id))
        conn.commit()
    data = habits_today(conn)
    return habit_to_dict(conn.execute("SELECT * FROM habits WHERE id = ?", (habit_id,)).fetchone(), data.get(habit_id, 0))


def get_escudos(conn) -> int:
    r = conn.execute("SELECT value FROM settings WHERE key = 'escudos'").fetchone()
    try:
        return max(0, min(2, int(r["value"] if r else 0)))
    except (TypeError, ValueError):
        return 0


def set_escudos(conn, n: int) -> int:
    n = max(0, min(2, int(n)))
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('escudos', ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (str(n),),
    )
    conn.commit()
    return n


def streak_of(conn, habit_id: str, ref: str = "") -> int:
    """Sessões feitas em sequência até ref/today. Protegidas mantêm a sequência sem somar."""
    from datetime import timedelta

    row = conn.execute("SELECT dias FROM habits WHERE id = ?", (habit_id,)).fetchone()
    sched: set[str] | None = None
    if row and "dias" in row.keys() and (row["dias"] or "").strip():
        valid = {p.strip() for p in row["dias"].split(",")}
        valid = {p for p in valid if p in ("Seg", "Ter", "Qua", "Qui", "Sex", "Sab", "Dom")}
        sched = valid or None
    d = datetime.strptime(_check_data(ref), "%Y-%m-%d").date()
    n = 0
    for _ in range(400):
        if sched is not None and weekday_label(d.isoformat()) not in sched:
            d -= timedelta(days=1)
            continue
        r = conn.execute("SELECT feito, protegido FROM habit_checks WHERE habit_id = ? AND data = ?", (habit_id, d.isoformat())).fetchone()
        if not r:
            break
        keys = r.keys()
        if r["feito"] or 0:
            n += 1
            d -= timedelta(days=1)
        elif "protegido" in keys and (r["protegido"] or 0):
            d -= timedelta(days=1)
        else:
            break
    return n


def spend_shield(conn, habit_id: str, data: str) -> bool:
    """Gasta 1 escudo marcando o dia como protegido. False sem estoque."""
    if get_escudos(conn) <= 0:
        return False
    conn.execute(
        "INSERT INTO habit_checks (habit_id, data, valor, feito, protegido) VALUES (?, ?, 0, 0, 1) "
        "ON CONFLICT(habit_id, data) DO UPDATE SET protegido = 1",
        (habit_id, data),
    )
    set_escudos(conn, get_escudos(conn) - 1)
    conn.commit()
    return True


def habits_today(conn) -> dict[str, float]:
    rows = conn.execute("SELECT habit_id, valor FROM habit_checks WHERE data = ?", (today_str(),)).fetchall()
    return {r["habit_id"]: r["valor"] for r in rows}


def set_check(conn, habit_id: str, data: str, patch) -> dict:
    """patch: número (legado) ou dict {valor?, feito?}. Valor>0 liga o feito, salvo ordem explícita."""
    if not isinstance(patch, dict):
        patch = {"valor": patch}
    data = _check_data(data)
    row = conn.execute("SELECT * FROM habits WHERE id = ?", (habit_id,)).fetchone()
    if not row:
        raise LookupError(f"hábito não encontrado: {habit_id}")
    cur = conn.execute("SELECT valor, feito FROM habit_checks WHERE habit_id = ? AND data = ?", (habit_id, data)).fetchone()
    valor = cur["valor"] if cur else 0
    feito = cur["feito"] if cur and "feito" in cur.keys() else 0
    if "valor" in patch:
        try:
            valor = float(patch.get("valor") or 0)
        except (TypeError, ValueError):
            raise ValueError("valor deve ser número")
        if row["tipo"] == "binary":
            valor = 1 if valor > 0 else 0
        elif valor < 0:
            raise ValueError("valor não pode ser negativo")
        if valor > 0 and "feito" not in patch:
            feito = 1
    if "feito" in patch:
        feito = 1 if patch.get("feito") else 0
        if row["tipo"] == "binary":
            valor = feito
        elif not feito:
            valor = 0
        elif "valor" not in patch:
            meta = row["meta"] if "meta" in row.keys() else 0
            if (meta or 0) > 0:
                valor = meta
    conn.execute(
        "INSERT INTO habit_checks (habit_id, data, valor, feito) VALUES (?, ?, ?, ?) "
        "ON CONFLICT(habit_id, data) DO UPDATE SET valor = excluded.valor, feito = excluded.feito",
        (habit_id, data, valor, feito),
    )
    conn.commit()
    escudo_ganho = False
    celebracao = None
    if feito:
        s = streak_of(conn, habit_id, data)
        marco = row["escudo_marco"] if "escudo_marco" in row.keys() else 0
        if s // 3 > (marco or 0) // 3:
            if get_escudos(conn) < 2:
                set_escudos(conn, get_escudos(conn) + 1)
                escudo_ganho = True
            conn.execute("UPDATE habits SET escudo_marco = ? WHERE id = ?", (s, habit_id))
            conn.commit()
        rotulo = MARCOS_SEQUENCIA_POR_VALOR.get(s)
        if rotulo:
            celebracao = registrar_celebracao(
                conn, habit_id, row["nome"], "sequencia", s, rotulo, data
            )
    if "feito" in patch:
        from . import kanban

        link = conn.execute("SELECT task_id FROM habit_tasks WHERE habit_id = ? AND data = ?", (habit_id, data)).fetchone()
        if link:
            try:
                kanban.move_task(conn, link["task_id"], "done" if feito else "doing", 999)
            except (ValueError, LookupError):
                pass
    out = habit_to_dict(row, valor, feito)
    out["escudo_ganho"] = escudo_ganho
    out["celebracao"] = celebracao
    return out


def weekday_label(data: str) -> str:
    dias = ("Seg", "Ter", "Qua", "Qui", "Sex", "Sab", "Dom")
    return dias[datetime.strptime(_check_data(data), "%Y-%m-%d").weekday()]


def week_days(data: str = "") -> list[str]:
    from datetime import timedelta

    base = datetime.strptime(_check_data(data), "%Y-%m-%d").date()
    start = base - timedelta(days=base.weekday())
    return [(start + timedelta(days=i)).isoformat() for i in range(7)]


def ensure_habit_tasks(conn, data: str = "") -> int:
    """Garante 1 tarefa por hábito ativo em cada dia da semana (via mapa habit_tasks)."""
    from . import kanban

    conn.execute("CREATE TABLE IF NOT EXISTS habit_tasks (habit_id TEXT NOT NULL, data TEXT NOT NULL, task_id TEXT NOT NULL, PRIMARY KEY (habit_id, data))")
    conn.execute("INSERT OR IGNORE INTO categories (id, nome, cor) VALUES (?, 'Hábitos', '#141414')", (HABIT_CATEGORY,))
    monday = week_days(data)[0]
    created = 0
    for day in week_days(data):
        label = weekday_label(day)
        for h in conn.execute("SELECT * FROM habits WHERE archived_at IS NULL").fetchall():
            dias = (h["dias"] if "dias" in h.keys() else "") or ""
            ativos = [d for d in dias.split(",") if d]
            if ativos and label not in ativos:
                continue
            link = conn.execute("SELECT task_id FROM habit_tasks WHERE habit_id = ? AND data = ?", (h["id"], day)).fetchone()
            if link:
                t = conn.execute("SELECT categoria FROM tasks WHERE id = ?", (link["task_id"],)).fetchone()
                if t is not None:
                    if (t["categoria"] or "") != HABIT_CATEGORY:
                        conn.execute("UPDATE tasks SET categoria = ?, updated_at = ? WHERE id = ?", (HABIT_CATEGORY, now_iso(), link["task_id"]))
                        conn.commit()
                    continue
            t = kanban.create_task(conn, h["nome"], "doing")
            conn.execute("UPDATE tasks SET day_label = ?, habit_id = ?, categoria = ?, semana = ? WHERE id = ?", (label, h["id"], HABIT_CATEGORY, monday, t["id"]))
            conn.execute("INSERT OR REPLACE INTO habit_tasks (habit_id, data, task_id) VALUES (?, ?, ?)", (h["id"], day, t["id"]))
            conn.commit()
            created += 1
    return created


def sync_task_done(conn, task_id: str, done: bool) -> None:
    """Task com habit_id concluída/reaberta espelha o feito do hábito (via mapa habit_tasks)."""
    row = conn.execute("SELECT habit_id FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if not row or not row["habit_id"]:
        return
    link = conn.execute("SELECT data FROM habit_tasks WHERE task_id = ?", (task_id,)).fetchone()
    if not link:
        return
    set_check(conn, row["habit_id"], link["data"], {"feito": 1 if done else 0})


def get_daily_note(conn, data: str) -> dict | None:
    data = _check_data(data)
    row = conn.execute("SELECT * FROM daily_notes WHERE data = ?", (data,)).fetchone()
    if not row:
        return None
    return {"data": row["data"], "conteudo": row["conteudo"], "updated_at": row["updated_at"]}


def save_daily_note(conn, data: str, conteudo: str) -> dict:
    data = _check_data(data)
    conteudo = conteudo if isinstance(conteudo, str) else ""
    now = now_iso()
    conn.execute(
        "INSERT INTO daily_notes (data, conteudo, created_at, updated_at) VALUES (?, ?, ?, ?) "
        "ON CONFLICT(data) DO UPDATE SET conteudo = excluded.conteudo, updated_at = excluded.updated_at",
        (data, conteudo, now, now),
    )
    conn.commit()
    return get_daily_note(conn, data) or {"data": data, "conteudo": conteudo, "updated_at": now}


def delete_daily_note(conn, data: str) -> None:
    data = _check_data(data)
    conn.execute("DELETE FROM daily_notes WHERE data = ?", (data,))
    conn.commit()


def get_hoje(conn, data: str = "") -> dict:
    data = _check_data(data)
    board = kanban.current_board(conn, data)
    dia = weekday_label(data)
    # O Hoje é a pasta do dia: tarefas planejadas para outra data não entram
    # na lista (o quadro da semana continua com todas em /api/board).
    doing = [t for t in board.get("doing", []) if t.get("day_label") == dia]
    return {
        "data": data,
        "habits": list_habits(conn, data),
        "doing": doing,
        "feitas": [t for t in board.get("done", []) if t.get("day_label") == dia],
        "todo": board.get("todo", []),
        "todo_oculto": board.get("todo_oculto", []),
        "backlog_oculto": board.get("backlog_oculto", 0),
        "backlog_oculto_objetivo": board.get("backlog_oculto_objetivo", 0),
        "backlog_oculto_marco": board.get("backlog_oculto_marco", 0),
        "agora": kanban.get_agora(conn, data),
        "nota": get_daily_note(conn, data),
    }
