"""Week-scoped kanban: todo = backlog (sem semana), doing = planejada na semana.

tasks.semana guarda a segunda ISO da semana planejada. A Semana mostra só a
semana atual; sobras de semanas passadas (sem hábitos) vão ao Fechar semana,
onde o usuário decide: carry (backlog), conclude (done) ou encerrar.
"""
import uuid
from datetime import datetime, timedelta

COLUMNS = ("todo", "doing", "done", "encerrada")

DAY_LABELS = ("Seg", "Ter", "Qua", "Qui", "Sex", "Sab", "Dom")

PLACES = ("backlog", "Seg", "Ter", "Qua", "Qui", "Sex", "Sab", "Dom", "done")
EXTRA_DESTS = ("encerrada",)  # só via Fechar semana / agente: fecha sem concluir, sem coluna própria
TRAY = "agendar"  # doing sem day_label: espera o usuário escolher o dia

PERIODOS = ("manha", "tarde", "noite")  # partes do dia no Hoje; NULL = sem período

FECHAR_ACTIONS = ("carry", "conclude", "encerrar")


def now_iso() -> str:
    return datetime.now().isoformat(timespec="seconds")


def to_dict(row) -> dict:
    keys = row.keys()
    return {
        "id": row["id"],
        "titulo": row["titulo"],
        "column": row["task_column"],
        "position": row["position"],
        "day_label": row["day_label"] if "day_label" in keys else None,
        "periodo": row["periodo"] if "periodo" in keys else None,
        "note_md": row["note_md"] if "note_md" in keys else "",
        "habit_id": row["habit_id"] if "habit_id" in keys else None,
        "categoria": row["categoria"] if "categoria" in keys else "",
        "semana": row["semana"] if "semana" in keys else None,
        "objetivo_id": row["objetivo_id"] if "objetivo_id" in keys else None,
        "contribuicao": row["contribuicao"] if "contribuicao" in keys else None,
        "marco_id": row["marco_id"] if "marco_id" in keys else None,
        "urgente": bool(row["urgente"]) if "urgente" in keys else False,
        "done_at": row["done_at"] if "done_at" in keys else None,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def list_board(conn) -> dict[str, list[dict]]:
    _reparar_backlog_com_dia(conn)
    rows = conn.execute("SELECT * FROM tasks ORDER BY task_column, position, id").fetchall()
    board: dict[str, list[dict]] = {c: [] for c in COLUMNS}
    for r in rows:
        board.setdefault(r["task_column"], board["todo"]).append(to_dict(r))
    return board


def week_monday(ref: str = "") -> str:
    """Segunda-feira ISO da semana de ref (ou de hoje). É o id da semana."""
    base = datetime.strptime(ref, "%Y-%m-%d").date() if ref else datetime.now().date()
    return (base - timedelta(days=base.weekday())).isoformat()


def _semana_valida(semana) -> bool:
    if not semana:
        return False
    try:
        return datetime.strptime(semana, "%Y-%m-%d").date().weekday() == 0
    except (TypeError, ValueError):
        return False


def _reparar_backlog_com_dia(conn) -> None:
    """Planeja a tarefa que ficou em `todo` com `day_label` (bug do PATCH antigo).

    Backlog é `todo` com semana/dia/período vazios. Se o dia foi preenchido mas
    a coluna não mudou, a tarefa sumia da Semana e do Hoje. Coloca na semana
    atual, que é a semana visível no quadro.
    """
    rows = conn.execute(
        "SELECT id, day_label FROM tasks WHERE task_column = 'todo' "
        "AND day_label IS NOT NULL AND day_label != ''"
    ).fetchall()
    for row in rows:
        if row["day_label"] not in DAY_LABELS:
            continue
        atual = conn.execute(
            "SELECT task_column, day_label FROM tasks WHERE id = ?", (row["id"],)
        ).fetchone()
        if not atual or atual["task_column"] != "todo" or atual["day_label"] != row["day_label"]:
            continue
        conn.execute("UPDATE tasks SET periodo = NULL WHERE id = ?", (row["id"],))
        conn.commit()
        place_task(conn, row["id"], row["day_label"], 999)


def in_week(semana, monday: str) -> bool:
    """NULL/vazio = legado: trata como semana atual para nada sumir."""
    return not semana or semana == monday


def _objetivos_inativos(conn) -> set[str]:
    """Objetivos pausados, agendados ou concluídos: as tarefas de backlog deles saem da fila."""
    rows = conn.execute(
        "SELECT id FROM objetivos WHERE status IN ('pausado', 'agendado', 'concluido')"
    ).fetchall()
    return {row["id"] for row in rows}


def _tabela_existe(conn, nome: str) -> bool:
    return conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (nome,)
    ).fetchone() is not None


def _marcos_bloqueados(conn) -> set[str]:
    """Marcos fora de hora: concluídos ou esperando um pré-requisito aberto.

    Guardado por `sqlite_master`: DB antigo sem as tabelas de marco devolve vazio.
    """
    if not _tabela_existe(conn, "objetivo_marcos"):
        return set()
    marcos = conn.execute("SELECT id, status FROM objetivo_marcos").fetchall()
    bloqueados = {m["id"] for m in marcos if m["status"] == "concluido"}
    if not _tabela_existe(conn, "marco_dependencias"):
        return bloqueados
    status = {m["id"]: m["status"] for m in marcos}
    for dep in conn.execute("SELECT marco_id, prerequisito_id FROM marco_dependencias").fetchall():
        if status.get(dep["prerequisito_id"]) != "concluido":
            bloqueados.add(dep["marco_id"])
    return bloqueados


def _motivo_oculto(task: dict, inativos: set[str], bloqueados: set[str]) -> str | None:
    if task.get("objetivo_id") in inativos:
        return "objetivo"
    if task.get("marco_id") and task["marco_id"] in bloqueados:
        return "marco"
    return None


def _marcar_marco(task: dict, bloqueados: set[str]) -> None:
    task["marco_travado"] = bool(task.get("marco_id") and task["marco_id"] in bloqueados)


def _reparar_agendar_oculto(conn, monday: str, inativos: set[str], bloqueados: set[str]) -> None:
    """Devolve ao backlog a tarefa "a agendar" que não pode ser agendada.

    `doing` sem `day_label` é a fila "A agendar" da Semana. Se o objetivo está
    inativo ou o marco está travado, essa tarefa não pode ocupar a semana: volta
    ao backlog (semana NULL), onde a fila de disponibilidade a esconde até liberar.
    Não toca em tarefa urgente (override explícito) nem em semana passada (triagem).
    """
    rows = conn.execute(
        "SELECT * FROM tasks WHERE task_column = 'doing' AND day_label IS NULL"
    ).fetchall()
    for row in rows:
        task = to_dict(row)
        if not in_week(task.get("semana"), monday) or task.get("urgente"):
            continue
        if not _motivo_oculto(task, inativos, bloqueados):
            continue
        # Outra requisição pode ter corrigido entre o SELECT e o UPDATE.
        atual = conn.execute(
            "SELECT task_column, day_label FROM tasks WHERE id = ?", (task["id"],)
        ).fetchone()
        if atual and atual["task_column"] == "doing" and atual["day_label"] is None:
            place_task(conn, task["id"], "backlog", 999)


def current_board(conn, ref: str = "") -> dict:
    """Quadro da semana: backlog disponível + planejadas e fechadas desta semana.

    Tarefa de objetivo pausado/agendado/concluído, ou de marco travado/concluído,
    sai do backlog e vai para `todo_oculto` (o objetivo continua com ela). Urgente vence
    o filtro: é um override explícito do usuário. Reativar o objetivo, reabrir o
    marco ou concluir o pré-requisito devolve a tarefa à fila.
    """
    monday = week_monday(ref)
    inativos = _objetivos_inativos(conn)
    bloqueados = _marcos_bloqueados(conn)
    _reparar_agendar_oculto(conn, monday, inativos, bloqueados)
    board = list_board(conn)
    todo: list[dict] = []
    oculto: list[dict] = []
    for task in board["todo"]:
        _marcar_marco(task, bloqueados)
        motivo = _motivo_oculto(task, inativos, bloqueados)
        if motivo:
            task["motivo_oculto"] = motivo
        if motivo and not task.get("urgente"):
            oculto.append(task)
        else:
            todo.append(task)
    # Urgente primeiro; dentro de cada grupo, a ordem manual (position/id) manda.
    todo.sort(key=lambda t: (0 if t.get("urgente") else 1, t["position"], t["id"]))
    doing = [t for t in board["doing"] if in_week(t.get("semana"), monday)]
    for task in doing:
        _marcar_marco(task, bloqueados)
    return {
        "todo": todo,
        "doing": doing,
        "done": [t for t in board["done"] if in_week(t.get("semana"), monday)],
        "encerrada": [t for t in board["encerrada"] if in_week(t.get("semana"), monday)],
        "todo_oculto": oculto,
        "backlog_oculto": len(oculto),
        "backlog_oculto_objetivo": sum(1 for t in oculto if t["motivo_oculto"] == "objetivo"),
        "backlog_oculto_marco": sum(1 for t in oculto if t["motivo_oculto"] == "marco"),
    }


def list_pendencias(conn, ref: str = "") -> list[dict]:
    """Planejadas de semanas passadas, sem hábitos: a triagem do Fechar semana."""
    monday = week_monday(ref)
    rows = conn.execute(
        "SELECT * FROM tasks WHERE task_column = 'doing' AND (habit_id IS NULL OR habit_id = '') "
        "AND semana IS NOT NULL AND semana != '' AND semana < ? "
        "ORDER BY semana, position, id",
        (monday,),
    ).fetchall()
    return [to_dict(r) for r in rows]


def fechar_semana(conn, items) -> list[dict]:
    """Triagem manual: carry (volta ao backlog) | conclude (feito) | encerrar (sem concluir)."""
    if not isinstance(items, list):
        raise ValueError("items deve ser uma lista de {id, acao}")
    dest = {"carry": "backlog", "conclude": "done", "encerrar": "encerrada"}
    out = []
    for it in items:
        if not isinstance(it, dict) or it.get("acao") not in dest:
            raise ValueError(f"ação inválida: {(it or {}).get('acao')}. Use carry/conclude/encerrar.")
        row = conn.execute("SELECT task_column, habit_id FROM tasks WHERE id = ?", (it.get("id"),)).fetchone()
        if not row:
            raise LookupError(f"tarefa não encontrada: {it.get('id')}")
        if row["task_column"] != "doing":
            raise ValueError("só tarefas planejadas (doing) entram no fechamento")
        if row["habit_id"]:
            raise ValueError("hábitos se repetem sozinhos: fora do fechamento")
        out.append(place_task(conn, it["id"], dest[it["acao"]], 999))
    return out


def create_task(conn, titulo: str, column: str = "todo", urgente: bool = False) -> dict:
    titulo = (titulo or "").strip()
    if not titulo:
        raise ValueError("titulo vazio")
    if column not in COLUMNS:
        raise ValueError(f"coluna inválida: {column}")
    top = conn.execute("SELECT COALESCE(MAX(position), -1) AS m FROM tasks WHERE task_column = ?", (column,)).fetchone()["m"]
    tid = f"t_{uuid.uuid4().hex[:12]}"
    now = now_iso()
    conn.execute(
        "INSERT INTO tasks (id, titulo, task_column, position, urgente, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (tid, titulo, column, top + 1, 1 if urgente else 0, now, now),
    )
    conn.commit()
    return to_dict(conn.execute("SELECT * FROM tasks WHERE id = ?", (tid,)).fetchone())


def move_task(conn, task_id: str, column: str = "todo", index: int = 0) -> dict:
    if column not in COLUMNS:
        raise ValueError(f"coluna inválida: {column}")
    row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if not row:
        raise LookupError(f"tarefa não encontrada: {task_id}")
    ids = [r["id"] for r in conn.execute("SELECT id FROM tasks WHERE task_column = ? AND id != ? ORDER BY position, id", (column, task_id)).fetchall()]
    index = max(0, min(int(index or 0), len(ids)))
    ids.insert(index, task_id)
    for i, tid in enumerate(ids):
        if tid != task_id:
            conn.execute("UPDATE tasks SET position = ? WHERE id = ?", (i, tid))
        elif column == "todo":
            # Backlog de verdade: dia, semana e período não sobrevivem à volta.
            conn.execute(
                "UPDATE tasks SET position = ?, task_column = ?, day_label = NULL, periodo = NULL, semana = NULL, updated_at = ? WHERE id = ?",
                (i, column, now_iso(), tid),
            )
        elif column == "doing":
            # "doing" sem dia é a fila A agendar; precisa de uma semana válida.
            conn.execute(
                "UPDATE tasks SET position = ?, task_column = ?, semana = COALESCE(NULLIF(semana, ''), ?), updated_at = ? WHERE id = ?",
                (i, column, week_monday(), now_iso(), tid),
            )
        else:
            conn.execute(
                "UPDATE tasks SET position = ?, task_column = ?, updated_at = ? WHERE id = ?",
                (i, column, now_iso(), tid),
            )
    _sync_done_at(conn, task_id, column)
    conn.commit()
    return to_dict(conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone())


def update_task(conn, task_id: str, patch: dict) -> dict:
    row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if not row:
        raise LookupError(f"tarefa não encontrada: {task_id}")
    keys = row.keys()
    updates: dict = {}
    if "titulo" in patch:
        titulo = (patch.get("titulo") or "").strip()
        if not titulo:
            raise ValueError("titulo vazio")
        updates["titulo"] = titulo
    if "day_label" in patch:
        day = patch.get("day_label")
        if day in (None, ""):
            updates["day_label"] = None
        elif day in DAY_LABELS:
            updates["day_label"] = day
        else:
            raise ValueError(f"day_label inválido: {day}. Use Seg/Ter/Qua/Qui/Sex/Sab/Dom ou vazio.")
    if "note_md" in patch:
        note = patch.get("note_md")
        if note is None:
            updates["note_md"] = ""
        elif isinstance(note, str):
            updates["note_md"] = note
        else:
            raise ValueError("note_md deve ser texto")
    if "habit_id" in patch:
        hab = patch.get("habit_id")
        updates["habit_id"] = hab if hab else None
    if "categoria" in patch:
        cat = (patch.get("categoria") or "").strip()
        if len(cat) > 30:
            raise ValueError("categoria muito longa (máx 30)")
        updates["categoria"] = cat
    if "objetivo_id" in patch:
        alvo = patch.get("objetivo_id")
        if alvo:
            if not conn.execute("SELECT 1 FROM objetivos WHERE id = ?", (alvo,)).fetchone():
                raise ValueError(f"objetivo não encontrado: {alvo}")
            updates["objetivo_id"] = alvo
        else:
            updates["objetivo_id"] = None
            updates["contribuicao"] = None
    if "contribuicao" in patch:
        valor = patch.get("contribuicao")
        if valor in (None, ""):
            updates["contribuicao"] = None
        else:
            try:
                updates["contribuicao"] = float(valor)
            except (TypeError, ValueError):
                raise ValueError("contribuicao deve ser número")
    if "urgente" in patch:
        valor = patch.get("urgente")
        if not isinstance(valor, bool) and valor not in (0, 1):
            raise ValueError("urgente deve ser booleano")
        updates["urgente"] = 1 if valor else 0
    if updates:
        sets = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(f"UPDATE tasks SET {sets}, updated_at = ? WHERE id = ?", (*updates.values(), now_iso(), task_id))
        conn.commit()
    if "day_label" in patch:
        day = updates["day_label"]
        coluna = row["task_column"]
        if day:
            if coluna == "todo":
                # Escolher um dia tira do backlog e planeja na semana atual.
                conn.execute("UPDATE tasks SET periodo = NULL WHERE id = ?", (task_id,))
                conn.commit()
                place_task(conn, task_id, day, 999)
            elif coluna == "doing":
                semana = row["semana"] if "semana" in keys and _semana_valida(row["semana"]) else ""
                place_task(conn, task_id, day, 999, semana)
            elif coluna in ("done", "encerrada") and not (row["semana"] if "semana" in keys else None):
                conn.execute(
                    "UPDATE tasks SET semana = ?, updated_at = ? WHERE id = ?",
                    (week_monday(), now_iso(), task_id),
                )
                conn.commit()
        elif coluna == "doing":
            # "Sem dia" devolve ao backlog de verdade (semana/dia/período vazios).
            place_task(conn, task_id, "backlog", 999)
    return to_dict(conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone())


def _sync_done_at(conn, task_id: str, column: str) -> None:
    """Concluída ganha data; sair de done limpa. Encerrada não é concluída."""
    if column == "done":
        conn.execute("UPDATE tasks SET done_at = COALESCE(done_at, ?) WHERE id = ?", (datetime.now().strftime("%Y-%m-%d"), task_id))
    else:
        conn.execute("UPDATE tasks SET done_at = NULL WHERE id = ?", (task_id,))


def delete_task(conn, task_id: str) -> None:
    cur = conn.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
    if cur.rowcount == 0:
        raise LookupError(f"tarefa não encontrada: {task_id}")
    conn.execute("DELETE FROM hoje_agora WHERE task_id = ?", (task_id,))
    conn.commit()


def _group_ids(conn, dest: str, exclude: str, semana: str | None = None) -> list[str]:
    if dest == "backlog":
        rows = conn.execute("SELECT id FROM tasks WHERE task_column = 'todo' AND id != ? ORDER BY position, id", (exclude,)).fetchall()
    elif dest in DAY_LABELS:
        if semana:
            rows = conn.execute(
                "SELECT id FROM tasks WHERE task_column = 'doing' AND day_label = ? AND semana = ? AND id != ? ORDER BY position, id",
                (dest, semana, exclude),
            ).fetchall()
        else:
            rows = conn.execute("SELECT id FROM tasks WHERE task_column = 'doing' AND day_label = ? AND id != ? ORDER BY position, id", (dest, exclude)).fetchall()
    elif dest in ("done", "encerrada"):
        rows = conn.execute("SELECT id FROM tasks WHERE task_column = ? AND id != ? ORDER BY position, id", (dest, exclude)).fetchall()
    else:  # agendar: doing sem dia
        rows = conn.execute("SELECT id FROM tasks WHERE task_column = 'doing' AND day_label IS NULL AND id != ? ORDER BY position, id", (exclude,)).fetchall()
    return [r["id"] for r in rows]


def place_task(conn, task_id: str, dest: str, index: int = 0, semana: str = "") -> dict:
    """Move visual: backlog | Seg..Dom | done | encerrada | agendar. Define coluna + dia + semana juntos.

    `semana` (segunda ISO) permite planejar num dia de outra semana; sem ela, o
    destino é a semana atual. O dia é sempre um rótulo da semana escolhida.
    """
    if dest not in (*PLACES, TRAY, *EXTRA_DESTS):
        raise ValueError(f"destino inválido: {dest}")
    semana_alvo = (semana or "").strip()
    if semana_alvo:
        try:
            base = datetime.strptime(semana_alvo, "%Y-%m-%d").date()
        except ValueError:
            raise ValueError(f"semana inválida: {semana_alvo}. Use YYYY-MM-DD.")
        if base.weekday() != 0:
            raise ValueError("semana precisa ser uma segunda-feira")
    row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if not row:
        raise LookupError(f"tarefa não encontrada: {task_id}")
    keys = row.keys()
    atual_periodo = row["periodo"] if "periodo" in keys else None
    if dest == "backlog":
        column, day, semana, periodo = "todo", None, None, None
    elif dest in DAY_LABELS:
        # O período é parte do dia: mover para outro dia preserva o bloco,
        # mas voltar ao backlog ou "a agendar" limpa.
        column, day, semana, periodo = "doing", dest, semana_alvo or week_monday(), atual_periodo
    elif dest in ("done", "encerrada"):
        column = dest
        day = row["day_label"] if "day_label" in keys else None
        semana = row["semana"] if "semana" in keys else None
        periodo = atual_periodo
    else:
        column, day, semana, periodo = "doing", None, week_monday(), None
    ids = _group_ids(conn, dest, task_id, semana if dest in DAY_LABELS else None)
    index = max(0, min(int(index or 0), len(ids)))
    ids.insert(index, task_id)
    for i, tid in enumerate(ids):
        if tid == task_id:
            conn.execute(
                "UPDATE tasks SET position = ?, task_column = ?, day_label = ?, periodo = ?, semana = ?, updated_at = ? WHERE id = ?",
                (i, column, day, periodo, semana, now_iso(), tid),
            )
        else:
            conn.execute("UPDATE tasks SET position = ? WHERE id = ?", (i, tid))
    _sync_done_at(conn, task_id, column)
    conn.commit()
    return to_dict(conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone())


def place_today(conn, task_id: str, periodo: str, ref: str = "") -> dict:
    """Planeja para hoje num bloco (manhã/tarde/noite) e põe no fim do bloco.

    É o destino do arrasto do backlog para o Hoje. Tarefa sem período fica no
    backlog até o usuário arrastar — não existe período automático.
    """
    if periodo not in PERIODOS:
        raise ValueError(f"período inválido: {periodo}. Use manha/tarde/noite.")
    base = datetime.strptime(ref, "%Y-%m-%d").date() if ref else datetime.now().date()
    day = DAY_LABELS[base.weekday()]
    semana = week_monday(ref)
    rank = PERIODOS.index(periodo)
    rows = conn.execute(
        "SELECT periodo FROM tasks WHERE task_column = 'doing' AND day_label = ? AND semana = ? AND id != ?",
        (day, semana, task_id),
    ).fetchall()
    # Entra depois do que já está no bloco (e antes dos blocos seguintes).
    # Tarefa sem período conta como "antes": ela vive na fila do backlog.
    index = sum(
        1
        for r in rows
        if r["periodo"] not in PERIODOS or PERIODOS.index(r["periodo"]) <= rank
    )
    place_task(conn, task_id, day, index, semana)
    conn.execute(
        "UPDATE tasks SET periodo = ?, semana = ?, updated_at = ? WHERE id = ?",
        (periodo, semana, now_iso(), task_id),
    )
    conn.commit()
    return to_dict(conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone())


def get_agora(conn, data: str) -> str | None:
    """Tarefa em foco no Hoje naquele dia, se ainda existir."""
    row = conn.execute("SELECT task_id FROM hoje_agora WHERE data = ?", (data,)).fetchone()
    return row["task_id"] if row else None


def set_agora(conn, data: str, task_id: str | None) -> str | None:
    """Guarda (ou limpa) a tarefa em foco do dia."""
    if task_id:
        if not conn.execute("SELECT 1 FROM tasks WHERE id = ?", (task_id,)).fetchone():
            raise LookupError(f"tarefa não encontrada: {task_id}")
        conn.execute(
            "INSERT INTO hoje_agora (data, task_id, updated_at) VALUES (?, ?, ?) "
            "ON CONFLICT(data) DO UPDATE SET task_id = excluded.task_id, updated_at = excluded.updated_at",
            (data, task_id, now_iso()),
        )
    else:
        conn.execute("DELETE FROM hoje_agora WHERE data = ?", (data,))
    conn.commit()
    return get_agora(conn, data)


def group_board(conn) -> dict[str, list[dict]]:
    """Quadro agrupado para a Semana: backlog + dias + agendar + feito."""
    board = list_board(conn)
    groups: dict[str, list[dict]] = {"backlog": board["todo"], "done": board["done"], "encerrada": board["encerrada"], TRAY: []}
    for d in DAY_LABELS:
        groups[d] = []
    for t in board["doing"]:
        if t.get("day_label") in DAY_LABELS:
            groups[t["day_label"]].append(t)
        else:
            groups[TRAY].append(t)
    return groups
