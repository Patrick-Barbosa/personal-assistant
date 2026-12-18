"""Objetivos de longo prazo: CRUD, métricas, resultados, conclusão e evidências.

Objetivo é algo que se conclui. A meta é referência, não bloqueio: concluir não
exige bater o número. A contribuição vem de tarefas do kanban vinculadas ao
objetivo (`tasks.objetivo_id` + `tasks.contribuicao`), contada quando a tarefa
está em `done` e tem `done_at`.
"""
import base64
import mimetypes
import re
import uuid
from datetime import datetime, timedelta
from pathlib import Path

from . import db, kanban

GRANULARIDADES = ("diaria", "semanal", "mensal")
STATUSES = ("ativo", "pausado", "agendado", "concluido")
NIVEIS_FOCO = ("alto", "pouco", "zero")

DATA_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
ANCORA_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")

MAX_METRICAS = 4
MAX_ANEXOS = 20
MAX_ANEXO_BYTES = 12 * 1024 * 1024

EXTENSOES = {
    "png", "jpg", "jpeg", "gif", "webp", "svg", "heic",
    "pdf", "doc", "docx", "xls", "xlsx", "csv", "odt",
}

DAY_INDEX = {"Seg": 0, "Ter": 1, "Qua": 2, "Qui": 3, "Sex": 4, "Sab": 5, "Dom": 6}
DIAS = ("Seg", "Ter", "Qua", "Qui", "Sex", "Sab", "Dom")


def now_iso() -> str:
    return datetime.now().isoformat(timespec="seconds")


def today_str() -> str:
    return datetime.now().strftime("%Y-%m-%d")


def _check_data(data: str) -> str:
    data = (data or "").strip() or today_str()
    if not DATA_RE.match(data):
        raise ValueError(f"data inválida: {data}. Use YYYY-MM-DD.")
    return data


def _norm_ancora(ancora) -> str | None:
    if ancora in (None, ""):
        return None
    ancora = str(ancora).strip()
    if not ANCORA_RE.match(ancora):
        raise ValueError("âncora inválida: use yyyy-mm")
    return ancora


def _num(valor, campo: str, positivo: bool = False) -> float:
    try:
        n = float(valor)
    except (TypeError, ValueError):
        raise ValueError(f"{campo} deve ser número")
    if positivo and n <= 0:
        raise ValueError(f"{campo} precisa ser maior que zero")
    return n


def _meta(valor, campo: str) -> float:
    """Meta de contribuição é opcional: vazio/None vira 0 (= sem meta)."""
    n = _num(valor or 0, campo)
    if n < 0:
        raise ValueError(f"{campo} não pode ser negativa")
    return n


def _texto(valor, campo: str, obrigatorio: bool = False, limite: int = 500) -> str:
    texto = (valor or "").strip() if isinstance(valor, str) else ""
    if obrigatorio and not texto:
        raise ValueError(f"{campo} vazio")
    if len(texto) > limite:
        raise ValueError(f"{campo} muito longo (máx {limite})")
    return texto


def _extensao(nome: str) -> str:
    return nome.rsplit(".", 1)[-1].lower() if "." in nome else ""


def tipo_do_arquivo(nome: str) -> str:
    ext = _extensao(nome)
    if ext in {"png", "jpg", "jpeg", "gif", "webp", "svg", "heic"}:
        return "imagem"
    if ext == "pdf":
        return "pdf"
    if ext in {"xls", "xlsx", "csv", "ods"}:
        return "planilha"
    if ext in {"doc", "docx", "odt", "txt", "md"}:
        return "doc"
    return "outro"


def _monday(data: str) -> str:
    d = datetime.strptime(data, "%Y-%m-%d").date()
    return (d - timedelta(days=d.weekday())).isoformat()


def _task_data(row) -> str:
    """Data planejada da tarefa: semana + dia; sem dia, a própria semana."""
    keys = row.keys()
    semana = row["semana"] if "semana" in keys else None
    label = row["day_label"] if "day_label" in keys else None
    if semana and label in DAY_INDEX:
        base = datetime.strptime(semana, "%Y-%m-%d").date()
        return (base + timedelta(days=DAY_INDEX[label])).isoformat()
    if semana:
        return semana
    done = row["done_at"] if "done_at" in keys else None
    if done:
        return done[:10]
    return (row["updated_at"] or "")[:10]


def _task_to_dict(row) -> dict:
    keys = row.keys()
    contribuicao = row["contribuicao"] if "contribuicao" in keys else None
    return {
        "id": row["id"],
        "titulo": row["titulo"],
        "categoria": row["categoria"] if "categoria" in keys else "",
        "data": _task_data(row),
        "day_label": row["day_label"] if "day_label" in keys else None,
        "semana": row["semana"] if "semana" in keys else None,
        "note_md": row["note_md"] if "note_md" in keys else "",
        "contribuicao": contribuicao,
        "feito": row["task_column"] == "done",
        "done_at": row["done_at"] if "done_at" in keys else None,
        "marco_id": row["marco_id"] if "marco_id" in keys else None,
    }


def _anexo_to_dict(row) -> dict:
    keys = row.keys()
    return {
        "id": row["id"],
        "nome": row["nome"],
        "tipo": tipo_do_arquivo(row["nome"]),
        "tamanho": row["tamanho"],
        "mime": row["mime"],
        "url": f"/api/anexos/{row['id']}",
        "categoria": row["categoria"] if "categoria" in keys else "",
        "marco_id": row["marco_id"] if "marco_id" in keys else None,
        "created_at": row["created_at"] if "created_at" in keys else "",
    }


def _marco_to_dict(row, deps: list[str], tarefas: list[dict]) -> dict:
    return {
        "id": row["id"],
        "objetivo_id": row["objetivo_id"],
        "titulo": row["titulo"],
        "tipo": row["tipo"],
        "status": row["status"],
        "alvo": row["alvo"] or "",
        "nota_md": row["nota_md"] or "",
        "conclusao_nota": row["conclusao_nota"] or "",
        "concluido_em": row["concluido_em"],
        "posicao": row["posicao"],
        "depende_de": deps,
        "tarefas": tarefas,
    }


def _deps_do_objetivo(conn, objetivo_id: str) -> list[str]:
    """Ids dos objetivos que precisam ficar prontos antes deste."""
    if not conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'objetivo_dependencias'"
    ).fetchone():
        return []
    return [
        r["prerequisito_id"]
        for r in conn.execute(
            "SELECT prerequisito_id FROM objetivo_dependencias WHERE objetivo_id = ? ORDER BY prerequisito_id",
            (objetivo_id,),
        ).fetchall()
    ]


def objetivo_to_dict(conn, row) -> dict:
    keys = row.keys()
    oid = row["id"]

    metricas = [
        {"id": m["id"], "nome": m["nome"], "unidade": m["unidade"], "alvo": m["alvo"], "ordem": m["ordem"]}
        for m in conn.execute(
            "SELECT * FROM objetivo_metricas WHERE objetivo_id = ? ORDER BY ordem, id", (oid,)
        ).fetchall()
    ]

    anexos_por_resultado: dict[str, list[dict]] = {}
    concluidos: list[dict] = []
    anexos: list[dict] = []
    for a in conn.execute(
        "SELECT * FROM objetivo_anexos WHERE objetivo_id = ? ORDER BY created_at, id", (oid,)
    ).fetchall():
        item = _anexo_to_dict(a)
        anexos.append(item)
        if a["resultado_id"]:
            anexos_por_resultado.setdefault(a["resultado_id"], []).append(item)
        elif not (a["marco_id"] if "marco_id" in a.keys() else None):
            concluidos.append(item)

    resultados = []
    for r in conn.execute(
        "SELECT * FROM objetivo_resultados WHERE objetivo_id = ? ORDER BY data, created_at, id", (oid,)
    ).fetchall():
        resultados.append({
            "id": r["id"],
            "metrica_id": r["metrica_id"],
            "data": r["data"],
            "rotulo": r["rotulo"],
            "valor": r["valor"],
            "nota": r["nota"],
            "anexos": anexos_por_resultado.get(r["id"], []),
        })

    tarefas = [
        _task_to_dict(t)
        for t in conn.execute(
            "SELECT * FROM tasks WHERE objetivo_id = ? ORDER BY semana, day_label, position, id", (oid,)
        ).fetchall()
    ]

    concluido_em = row["concluido_em"] if "concluido_em" in keys else None
    conclusao = None
    if concluido_em:
        conclusao = {
            "data": concluido_em,
            "nota": (row["conclusao_nota"] if "conclusao_nota" in keys else "") or "",
            "anexos": concluidos,
        }

    marcos = []
    if conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'objetivo_marcos'"
    ).fetchone():
        for m in conn.execute(
            "SELECT * FROM objetivo_marcos WHERE objetivo_id = ? ORDER BY posicao, created_at, id",
            (oid,),
        ).fetchall():
            deps = [
                d["prerequisito_id"]
                for d in conn.execute(
                    "SELECT prerequisito_id FROM marco_dependencias WHERE marco_id = ? ORDER BY prerequisito_id",
                    (m["id"],),
                ).fetchall()
            ]
            marcos.append(
                _marco_to_dict(m, deps, [t for t in tarefas if t.get("marco_id") == m["id"]])
            )

    foco = [
        {"semana": f["semana"], "nivel": f["nivel"]}
        for f in conn.execute(
            "SELECT semana, nivel FROM objetivo_foco WHERE objetivo_id = ? ORDER BY semana", (oid,)
        ).fetchall()
    ]
    historico = [
        {
            "id": h["id"],
            "tipo": h["tipo"],
            "resumo": h["resumo"],
            "nota": h["nota"],
            "created_at": h["created_at"],
        }
        for h in conn.execute(
            "SELECT * FROM objetivo_historico WHERE objetivo_id = ? "
            "ORDER BY created_at DESC, id DESC LIMIT 30",
            (oid,),
        ).fetchall()
    ]

    return {
        "id": oid,
        "titulo": row["titulo"],
        "descricao": row["descricao"],
        "motivo": row["motivo"] if "motivo" in keys else "",
        "categoria": row["categoria"],
        "inicio": row["inicio"],
        "ancora": row["ancora"],
        "granularidade": row["granularidade"],
        "unidade_contribuicao": row["unidade_contribuicao"],
        "meta_contribuicao_periodo": row["meta_contribuicao_periodo"],
        "meta_contribuicao_total": row["meta_contribuicao_total"],
        "status": row["status"],
        "retomar_em": row["retomar_em"] if "retomar_em" in keys else None,
        "prioridade": row["prioridade"] if "prioridade" in keys else 0,
        "conclusao": conclusao,
        "metricas": metricas,
        "resultados": resultados,
        "marcos": marcos,
        "depende_de": _deps_do_objetivo(conn, oid),
        "tarefas": tarefas,
        "anexos": anexos,
        "foco": foco,
        "historico": historico,
        "atualizado_em": row["updated_at"],
    }


def list_objetivos(conn) -> list[dict]:
    rows = conn.execute("SELECT * FROM objetivos ORDER BY prioridade, updated_at DESC, id").fetchall()
    return [objetivo_to_dict(conn, r) for r in rows]


def get_objetivo(conn, objetivo_id: str) -> dict:
    row = conn.execute("SELECT * FROM objetivos WHERE id = ?", (objetivo_id,)).fetchone()
    if not row:
        raise LookupError(f"objetivo não encontrado: {objetivo_id}")
    return objetivo_to_dict(conn, row)


def _touch(conn, objetivo_id: str) -> None:
    conn.execute("UPDATE objetivos SET updated_at = ? WHERE id = ?", (now_iso(), objetivo_id))


def _registrar_historico(conn, objetivo_id: str, tipo: str, resumo: str, nota: str = "") -> None:
    """Uma linha curta por mudança da fila: o que mudou e, se o usuário quiser, por quê."""
    conn.execute(
        "INSERT INTO objetivo_historico (id, objetivo_id, tipo, resumo, nota, created_at) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        (f"h_{uuid.uuid4().hex[:12]}", objetivo_id, tipo, resumo, nota, now_iso()),
    )


def _norm_metricas(metricas) -> list[dict]:
    if metricas in (None, ""):
        return []
    if not isinstance(metricas, list):
        raise ValueError("metricas deve ser uma lista")
    if len(metricas) > MAX_METRICAS:
        raise ValueError(f"máximo de {MAX_METRICAS} métricas")
    out = []
    for i, m in enumerate(metricas):
        if not isinstance(m, dict):
            raise ValueError("métrica inválida")
        nome = _texto(m.get("nome"), "nome da métrica", obrigatorio=True, limite=80)
        unidade = _texto(m.get("unidade"), "unidade da métrica", obrigatorio=True, limite=24)
        alvo = _num(m.get("alvo"), "alvo", positivo=True)
        out.append({
            "id": (m.get("id") or "").strip() or f"m_{uuid.uuid4().hex[:12]}",
            "nome": nome,
            "unidade": unidade,
            "alvo": alvo,
            "ordem": i,
        })
    return out


def _sync_metricas(conn, objetivo_id: str, metricas: list[dict]) -> None:
    existentes = {
        r["id"] for r in conn.execute(
            "SELECT id FROM objetivo_metricas WHERE objetivo_id = ?", (objetivo_id,)
        ).fetchall()
    }
    enviados = set()
    for m in metricas:
        enviados.add(m["id"])
        if m["id"] in existentes:
            conn.execute(
                "UPDATE objetivo_metricas SET nome = ?, unidade = ?, alvo = ?, ordem = ? WHERE id = ? AND objetivo_id = ?",
                (m["nome"], m["unidade"], m["alvo"], m["ordem"], m["id"], objetivo_id),
            )
        else:
            conn.execute(
                "INSERT INTO objetivo_metricas (id, objetivo_id, nome, unidade, alvo, ordem) VALUES (?, ?, ?, ?, ?, ?)",
                (m["id"], objetivo_id, m["nome"], m["unidade"], m["alvo"], m["ordem"]),
            )
    # Métrica removida leva junto seus resultados e as evidências deles.
    for mid in existentes - enviados:
        for r in conn.execute(
            "SELECT id FROM objetivo_resultados WHERE objetivo_id = ? AND metrica_id = ?", (objetivo_id, mid)
        ).fetchall():
            _apagar_anexos(conn, "objetivo_id = ? AND resultado_id = ?", (objetivo_id, r["id"]))
            conn.execute("DELETE FROM objetivo_resultados WHERE id = ?", (r["id"],))
        conn.execute(
            "DELETE FROM objetivo_metricas WHERE id = ? AND objetivo_id = ?", (mid, objetivo_id)
        )


def _validar_deps_objetivo(conn, objetivo_id: str, ids) -> list[str]:
    """Normaliza e valida pré-requisitos: objetivo existente, sem auto, sem ciclo.

    Dependência é aviso ("Mestrado China só depois do Mestrado"), nunca bloqueio.
    """
    if ids in (None, ""):
        return []
    if not isinstance(ids, list):
        raise ValueError("depende_de deve ser uma lista")
    limpos = []
    for item in ids:
        dep = str(item or "").strip()
        if not dep or dep == objetivo_id or dep in limpos:
            continue
        if not conn.execute("SELECT 1 FROM objetivos WHERE id = ?", (dep,)).fetchone():
            raise ValueError(f"objetivo não encontrado: {dep}")
        limpos.append(dep)

    if limpos and _tem_ciclo_objetivo(conn, objetivo_id, limpos):
        raise ValueError("essa ligação cria um ciclo entre objetivos")
    return limpos


def _tem_ciclo_objetivo(conn, objetivo_id: str, novos_deps: list[str]) -> bool:
    def deps_de(oid: str) -> list[str]:
        return novos_deps if oid == objetivo_id else _deps_do_objetivo(conn, oid)

    visitando: set[str] = set()

    def visita(oid: str) -> bool:
        if oid in visitando:
            return True
        visitando.add(oid)
        for dep in deps_de(oid):
            if dep == objetivo_id or visita(dep):
                return True
        visitando.discard(oid)
        return False

    return visita(objetivo_id)


def _sync_deps_objetivo(conn, objetivo_id: str, ids: list[str]) -> None:
    conn.execute("DELETE FROM objetivo_dependencias WHERE objetivo_id = ?", (objetivo_id,))
    for dep in ids:
        conn.execute(
            "INSERT INTO objetivo_dependencias (objetivo_id, prerequisito_id) VALUES (?, ?)",
            (objetivo_id, dep),
        )


def create_objetivo(conn, payload: dict) -> dict:
    if not isinstance(payload, dict):
        raise ValueError("payload inválido")
    titulo = _texto(payload.get("titulo"), "titulo", obrigatorio=True, limite=160)
    descricao = _texto(payload.get("descricao"), "descricao", limite=2000)
    motivo = _texto(payload.get("motivo"), "motivo", limite=600)
    categoria = _texto(payload.get("categoria"), "categoria", limite=30)
    granularidade = (payload.get("granularidade") or "semanal").strip()
    if granularidade not in GRANULARIDADES:
        raise ValueError(f"granularidade inválida: {granularidade}")
    unidade = _texto(payload.get("unidade_contribuicao"), "unidade_contribuicao", limite=24)
    meta_periodo = _meta(payload.get("meta_contribuicao_periodo"), "meta do período")
    meta_total = _meta(payload.get("meta_contribuicao_total"), "meta total")
    if (meta_periodo > 0 or meta_total > 0) and not unidade:
        raise ValueError("Informe a unidade da contribuição (h, R$, clientes…) ou deixe as metas vazias.")
    inicio = _check_data(payload.get("inicio") or today_str())
    ancora = _norm_ancora(payload.get("ancora"))
    metricas = _norm_metricas(payload.get("metricas"))

    oid = f"obj_{uuid.uuid4().hex[:12]}"
    deps = _validar_deps_objetivo(conn, oid, payload.get("depende_de"))
    now = now_iso()
    prioridade = conn.execute(
        "SELECT COALESCE(MAX(prioridade), 0) + 1 AS p FROM objetivos"
    ).fetchone()["p"]
    conn.execute(
        "INSERT INTO objetivos (id, titulo, descricao, motivo, categoria, inicio, ancora, granularidade, "
        "unidade_contribuicao, meta_contribuicao_periodo, meta_contribuicao_total, status, prioridade, "
        "created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ativo', ?, ?, ?)",
        (oid, titulo, descricao, motivo, categoria, inicio, ancora, granularidade, unidade,
         meta_periodo, meta_total, prioridade, now, now),
    )
    _sync_metricas(conn, oid, metricas)
    _sync_deps_objetivo(conn, oid, deps)
    conn.commit()
    return get_objetivo(conn, oid)


def update_objetivo(conn, objetivo_id: str, payload: dict) -> dict:
    row = conn.execute("SELECT * FROM objetivos WHERE id = ?", (objetivo_id,)).fetchone()
    if not row:
        raise LookupError(f"objetivo não encontrado: {objetivo_id}")
    if not isinstance(payload, dict):
        raise ValueError("payload inválido")

    updates: dict = {}
    if "titulo" in payload:
        updates["titulo"] = _texto(payload.get("titulo"), "titulo", obrigatorio=True, limite=160)
    if "descricao" in payload:
        updates["descricao"] = _texto(payload.get("descricao"), "descricao", limite=2000)
    if "motivo" in payload:
        updates["motivo"] = _texto(payload.get("motivo"), "motivo", limite=600)
    if "categoria" in payload:
        updates["categoria"] = _texto(payload.get("categoria"), "categoria", limite=30)
    if "ancora" in payload:
        updates["ancora"] = _norm_ancora(payload.get("ancora"))
    if "granularidade" in payload:
        gran = (payload.get("granularidade") or "").strip()
        if gran not in GRANULARIDADES:
            raise ValueError(f"granularidade inválida: {gran}")
        updates["granularidade"] = gran
    if "unidade_contribuicao" in payload:
        unidade = _texto(payload.get("unidade_contribuicao"), "unidade_contribuicao", limite=24)
        if unidade != row["unidade_contribuicao"]:
            usadas = conn.execute(
                "SELECT COUNT(*) AS c FROM tasks WHERE objetivo_id = ? AND contribuicao IS NOT NULL",
                (objetivo_id,),
            ).fetchone()["c"]
            if usadas:
                raise ValueError(
                    "Não dá para trocar a unidade: já existem contribuições registradas. "
                    "Desvincule ou limpe essas tarefas antes."
                )
        updates["unidade_contribuicao"] = unidade
    if "meta_contribuicao_periodo" in payload:
        updates["meta_contribuicao_periodo"] = _meta(
            payload.get("meta_contribuicao_periodo"), "meta do período"
        )
    if "meta_contribuicao_total" in payload:
        updates["meta_contribuicao_total"] = _meta(payload.get("meta_contribuicao_total"), "meta total")

    unidade_final = updates.get("unidade_contribuicao", row["unidade_contribuicao"])
    periodo_final = updates.get("meta_contribuicao_periodo", row["meta_contribuicao_periodo"])
    total_final = updates.get("meta_contribuicao_total", row["meta_contribuicao_total"])
    if (periodo_final > 0 or total_final > 0) and not unidade_final:
        raise ValueError("Informe a unidade da contribuição (h, R$, clientes…) ou deixe as metas vazias.")

    metricas = None
    if "metricas" in payload:
        metricas = _norm_metricas(payload.get("metricas"))

    deps = None
    if "depende_de" in payload:
        deps = _validar_deps_objetivo(conn, objetivo_id, payload.get("depende_de"))

    if updates:
        sets = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(f"UPDATE objetivos SET {sets}, updated_at = ? WHERE id = ?", (*updates.values(), now_iso(), objetivo_id))
    if metricas is not None:
        _sync_metricas(conn, objetivo_id, metricas)
        _touch(conn, objetivo_id)
    if deps is not None:
        _sync_deps_objetivo(conn, objetivo_id, deps)
        _touch(conn, objetivo_id)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def delete_objetivo(conn, objetivo_id: str) -> None:
    row = conn.execute("SELECT id FROM objetivos WHERE id = ?", (objetivo_id,)).fetchone()
    if not row:
        raise LookupError(f"objetivo não encontrado: {objetivo_id}")
    _apagar_anexos(conn, "objetivo_id = ?", (objetivo_id,))
    conn.execute("UPDATE tasks SET objetivo_id = NULL, contribuicao = NULL WHERE objetivo_id = ?", (objetivo_id,))
    conn.execute("DELETE FROM objetivos WHERE id = ?", (objetivo_id,))
    conn.commit()


def set_status(
    conn,
    objetivo_id: str,
    status: str,
    retomar_em=None,
    nota: str = "",
) -> dict:
    """Ativo, pausado ou agendado (pausado com mês de retomada).

    Agendado continua visível na fila, mas some da semana até o usuário retomar:
    `retomar_em` é só um compromisso, nunca uma ativação automática.
    """
    if status not in ("ativo", "pausado", "agendado"):
        raise ValueError("status inválido: use ativo, pausado ou agendado")
    row = conn.execute("SELECT * FROM objetivos WHERE id = ?", (objetivo_id,)).fetchone()
    if not row:
        raise LookupError(f"objetivo não encontrado: {objetivo_id}")
    retomar = str(retomar_em or "").strip() or None
    if status == "agendado":
        if not retomar:
            raise ValueError("informe o mês de retomada (AAAA-MM)")
        if not ANCORA_RE.match(retomar):
            raise ValueError(f"mês de retomada inválido: {retomar}. Use AAAA-MM.")
    else:
        retomar = None
    nota = _texto(nota, "nota", limite=280)

    conn.execute(
        "UPDATE objetivos SET status = ?, retomar_em = ?, concluido_em = NULL, "
        "conclusao_nota = NULL, updated_at = ? WHERE id = ?",
        (status, retomar, now_iso(), objetivo_id),
    )
    if (
        status != row["status"]
        or retomar != (row["retomar_em"] if "retomar_em" in row.keys() else None)
        or nota
    ):
        if status == "ativo":
            resumo = "Retomado"
        elif status == "agendado":
            resumo = f"Agendado para retomar em {retomar}"
        else:
            resumo = "Pausado"
        _registrar_historico(conn, objetivo_id, "status", resumo, nota)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def set_prioridade(conn, ids, objetivo_id: str = "", nota: str = "") -> list[dict]:
    """Reordena a fila. `objetivo_id` identifica quem foi movido (é quem ganha o motivo)."""
    if not isinstance(ids, list) or not ids:
        raise ValueError("ids deve ser uma lista de objetivos")
    rows = conn.execute(
        "SELECT id, status FROM objetivos ORDER BY prioridade, updated_at DESC, id"
    ).fetchall()
    existentes = [r["id"] for r in rows]
    status_por_id = {r["id"]: r["status"] for r in rows}

    fila: list[str] = []
    for item in ids:
        oid = str(item or "").strip()
        if oid and oid in existentes and oid not in fila:
            fila.append(oid)
    if not fila:
        raise ValueError("nenhum objetivo válido em ids")
    # Quem não veio (ex.: concluído fora da tela) fica no fim, sem sumir.
    fila.extend(oid for oid in existentes if oid not in fila)

    nota = _texto(nota, "nota", limite=280)
    objetivo_id = (objetivo_id or "").strip()
    atuais = [oid for oid in existentes if status_por_id.get(oid) != "concluido"]
    depois = [oid for oid in fila if status_por_id.get(oid) != "concluido"]
    posicao_antes = {oid: i + 1 for i, oid in enumerate(atuais)}

    for posicao, oid in enumerate(fila, 1):
        conn.execute("UPDATE objetivos SET prioridade = ? WHERE id = ?", (posicao, oid))

    # Só quem foi arrastado ganha linha: os demais só deslizaram de posição.
    if objetivo_id in fila:
        antes = posicao_antes.get(objetivo_id)
        agora = depois.index(objetivo_id) + 1 if objetivo_id in depois else None
        if antes and agora and antes != agora:
            resumo = (
                f"Adiado para a posição #{agora} (antes #{antes})."
                if agora > antes
                else f"Subiu para a posição #{agora} (antes #{antes})."
            )
            _registrar_historico(conn, objetivo_id, "prioridade", resumo, nota)

    conn.commit()
    return list_objetivos(conn)


def set_foco(conn, objetivo_id: str, payload: dict) -> dict:
    """Define o foco de uma ou várias semanas (segunda ISO) para um objetivo."""
    if not conn.execute("SELECT 1 FROM objetivos WHERE id = ?", (objetivo_id,)).fetchone():
        raise LookupError(f"objetivo não encontrado: {objetivo_id}")
    if not isinstance(payload, dict):
        raise ValueError("payload inválido")

    semanas = payload.get("semanas")
    if semanas in (None, ""):
        semanas = [payload.get("semana")]
    if not isinstance(semanas, list) or not semanas:
        raise ValueError("informe a semana (ou semanas)")
    if len(semanas) > 52:
        raise ValueError("máximo de 52 semanas por ajuste")

    nivel = payload.get("nivel")
    nivel = "" if nivel is None else str(nivel).strip()
    if nivel and nivel not in NIVEIS_FOCO:
        raise ValueError(f"nível de foco inválido: {nivel}. Use alto, pouco ou zero.")

    limpas: list[str] = []
    for item in semanas:
        data = str(item or "").strip()
        if not DATA_RE.match(data):
            raise ValueError(f"semana inválida: {data}. Use AAAA-MM-DD.")
        segunda = _monday(data)
        if segunda not in limpas:
            limpas.append(segunda)

    for segunda in limpas:
        if nivel:
            conn.execute(
                "INSERT INTO objetivo_foco (objetivo_id, semana, nivel, updated_at) VALUES (?, ?, ?, ?) "
                "ON CONFLICT(objetivo_id, semana) DO UPDATE SET nivel = excluded.nivel, updated_at = excluded.updated_at",
                (objetivo_id, segunda, nivel, now_iso()),
            )
        else:
            conn.execute(
                "DELETE FROM objetivo_foco WHERE objetivo_id = ? AND semana = ?",
                (objetivo_id, segunda),
            )
    _touch(conn, objetivo_id)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def concluir(conn, objetivo_id: str, payload: dict) -> dict:
    """Concluir é ato explícito e não olha a meta. Guarda data, nota e evidências."""
    row = conn.execute("SELECT id FROM objetivos WHERE id = ?", (objetivo_id,)).fetchone()
    if not row:
        raise LookupError(f"objetivo não encontrado: {objetivo_id}")
    if not isinstance(payload, dict):
        payload = {}
    data = _check_data(payload.get("data") or today_str())
    nota = _texto(payload.get("nota"), "nota", limite=4000)
    _apagar_anexos(conn, "objetivo_id = ? AND resultado_id IS NULL", (objetivo_id,))
    _salvar_anexos(conn, objetivo_id, None, payload.get("anexos"))
    conn.execute(
        "UPDATE objetivos SET status = 'concluido', retomar_em = NULL, concluido_em = ?, "
        "conclusao_nota = ?, updated_at = ? WHERE id = ?",
        (data, nota, now_iso(), objetivo_id),
    )
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def reabrir(conn, objetivo_id: str) -> dict:
    row = conn.execute("SELECT id FROM objetivos WHERE id = ?", (objetivo_id,)).fetchone()
    if not row:
        raise LookupError(f"objetivo não encontrado: {objetivo_id}")
    _apagar_anexos(conn, "objetivo_id = ? AND resultado_id IS NULL", (objetivo_id,))
    prioridade = conn.execute(
        "SELECT COALESCE(MAX(prioridade), 0) + 1 AS p FROM objetivos"
    ).fetchone()["p"]
    conn.execute(
        "UPDATE objetivos SET status = 'ativo', retomar_em = NULL, concluido_em = NULL, "
        "conclusao_nota = NULL, prioridade = ?, updated_at = ? WHERE id = ?",
        (prioridade, now_iso(), objetivo_id),
    )
    _registrar_historico(conn, objetivo_id, "status", "Reaberto no fim da fila")
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def add_resultado(conn, objetivo_id: str, payload: dict) -> dict:
    row = conn.execute("SELECT id FROM objetivos WHERE id = ?", (objetivo_id,)).fetchone()
    if not row:
        raise LookupError(f"objetivo não encontrado: {objetivo_id}")
    if not isinstance(payload, dict):
        raise ValueError("payload inválido")
    metrica_id = (payload.get("metrica_id") or "").strip()
    if not metrica_id:
        raise ValueError("metrica_id é obrigatório")
    metrica = conn.execute(
        "SELECT id FROM objetivo_metricas WHERE id = ? AND objetivo_id = ?", (metrica_id, objetivo_id)
    ).fetchone()
    if not metrica:
        raise ValueError(f"métrica não pertence a este objetivo: {metrica_id}")
    data = _check_data(payload.get("data") or today_str())
    rotulo = _texto(payload.get("rotulo"), "rotulo", limite=120) or "Medição"
    valor = _num(payload.get("valor"), "valor")
    nota = _texto(payload.get("nota"), "nota", limite=2000)

    rid = f"r_{uuid.uuid4().hex[:12]}"
    conn.execute(
        "INSERT INTO objetivo_resultados (id, objetivo_id, metrica_id, data, rotulo, valor, nota, created_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (rid, objetivo_id, metrica_id, data, rotulo, valor, nota, now_iso()),
    )
    _salvar_anexos(conn, objetivo_id, rid, payload.get("anexos"))
    _touch(conn, objetivo_id)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def delete_resultado(conn, objetivo_id: str, resultado_id: str) -> dict:
    row = conn.execute(
        "SELECT id FROM objetivo_resultados WHERE id = ? AND objetivo_id = ?", (resultado_id, objetivo_id)
    ).fetchone()
    if not row:
        raise LookupError(f"resultado não encontrado: {resultado_id}")
    _apagar_anexos(conn, "objetivo_id = ? AND resultado_id = ?", (objetivo_id, resultado_id))
    conn.execute("DELETE FROM objetivo_resultados WHERE id = ?", (resultado_id,))
    _touch(conn, objetivo_id)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def add_tarefa(conn, objetivo_id: str, payload: dict) -> dict:
    row = conn.execute("SELECT id FROM objetivos WHERE id = ?", (objetivo_id,)).fetchone()
    if not row:
        raise LookupError(f"objetivo não encontrado: {objetivo_id}")
    if not isinstance(payload, dict):
        raise ValueError("payload inválido")
    titulo = _texto(payload.get("titulo"), "titulo", obrigatorio=True, limite=240)
    categoria = _texto(payload.get("categoria"), "categoria", limite=30)
    data = str(payload.get("data") or "").strip()
    if data:
        data = _check_data(data)
        if _monday(data) != kanban.week_monday():
            raise ValueError("Tarefa de objetivo entra na semana atual. Escolha um dia desta semana.")
    contribuicao = payload.get("contribuicao")
    if contribuicao in (None, ""):
        contribuicao = None
    else:
        contribuicao = _num(contribuicao, "contribuicao")
    marco_id = str(payload.get("marco_id") or "").strip() or None
    if marco_id:
        _get_marco_row(conn, objetivo_id, marco_id)

    # Sem data = backlog: a tarefa existe no objetivo, mas não ocupa a semana.
    tarefa = kanban.create_task(conn, titulo, "doing" if data else "todo")
    if data:
        kanban.place_task(conn, tarefa["id"], DIAS[datetime.strptime(data, "%Y-%m-%d").weekday()], 999)
    conn.execute(
        "UPDATE tasks SET categoria = ?, objetivo_id = ?, contribuicao = ?, marco_id = ?, updated_at = ? WHERE id = ?",
        (categoria, objetivo_id, contribuicao, marco_id, now_iso(), tarefa["id"]),
    )
    _touch(conn, objetivo_id)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def alternar_tarefa(conn, objetivo_id: str, task_id: str, feito: bool) -> dict:
    row = conn.execute(
        "SELECT * FROM tasks WHERE id = ? AND objetivo_id = ?", (task_id, objetivo_id)
    ).fetchone()
    if not row:
        raise LookupError(f"tarefa não encontrada neste objetivo: {task_id}")
    if feito:
        kanban.place_task(conn, task_id, "done", 999)
    elif row["semana"]:
        # Reabrir mantém semana e dia originais; só sai de done.
        conn.execute(
            "UPDATE tasks SET task_column = 'doing', done_at = NULL, updated_at = ? WHERE id = ?",
            (now_iso(), task_id),
        )
        conn.commit()
    else:
        # Sem data, volta ao backlog do objetivo.
        kanban.place_task(conn, task_id, "backlog", 999)
    _touch(conn, objetivo_id)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def vincular_tarefa(conn, objetivo_id: str, payload: dict) -> dict:
    if not conn.execute("SELECT 1 FROM objetivos WHERE id = ?", (objetivo_id,)).fetchone():
        raise LookupError(f"objetivo não encontrado: {objetivo_id}")
    task_id = (payload.get("tarefa_id") or payload.get("id") or "").strip()
    if not task_id:
        raise ValueError("tarefa_id é obrigatório")
    row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if not row:
        raise LookupError(f"tarefa não encontrada: {task_id}")
    if row["habit_id"]:
        raise ValueError("tarefa de hábito não entra em objetivo")
    contribuicao = payload.get("contribuicao", 1)
    try:
        contribuicao = float(contribuicao) if contribuicao not in (None, "") else 1
    except (TypeError, ValueError):
        raise ValueError("contribuicao deve ser número")
    # Vincular não mexe em semana/dia: quem planeja é place_task.
    marco_id = row["marco_id"] if "marco_id" in row.keys() else None
    if "marco_id" in payload:
        marco_id = str(payload.get("marco_id") or "").strip() or None
        if marco_id:
            _get_marco_row(conn, objetivo_id, marco_id)
    conn.execute(
        "UPDATE tasks SET objetivo_id = ?, contribuicao = ?, marco_id = ?, updated_at = ? WHERE id = ?",
        (objetivo_id, contribuicao, marco_id, now_iso(), task_id),
    )
    _touch(conn, objetivo_id)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def set_task_marco(conn, objetivo_id: str, task_id: str, payload: dict) -> dict:
    """Move uma tarefa do objetivo para um marco (ou deixa solta com null)."""
    if not conn.execute("SELECT 1 FROM objetivos WHERE id = ?", (objetivo_id,)).fetchone():
        raise LookupError(f"objetivo não encontrado: {objetivo_id}")
    row = conn.execute(
        "SELECT * FROM tasks WHERE id = ? AND objetivo_id = ?", (task_id, objetivo_id)
    ).fetchone()
    if not row:
        raise LookupError(f"tarefa não encontrada neste objetivo: {task_id}")
    if not isinstance(payload, dict):
        raise ValueError("payload inválido")
    marco_id = str(payload.get("marco_id") or "").strip() or None
    if marco_id:
        _get_marco_row(conn, objetivo_id, marco_id)
    conn.execute(
        "UPDATE tasks SET marco_id = ?, updated_at = ? WHERE id = ?",
        (marco_id, now_iso(), task_id),
    )
    _touch(conn, objetivo_id)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


# ----------------------------------------------------------------------------
# Marcos (as partes em que o objetivo se quebra)
# ----------------------------------------------------------------------------

TIPOS_MARCO = ("essencial", "desejavel")


def _get_marco_row(conn, objetivo_id: str, marco_id: str):
    row = conn.execute(
        "SELECT * FROM objetivo_marcos WHERE id = ? AND objetivo_id = ?", (marco_id, objetivo_id)
    ).fetchone()
    if not row:
        raise LookupError(f"marco não encontrado: {marco_id}")
    return row


def _deps_do_marco(conn, marco_id: str) -> list[str]:
    return [
        r["prerequisito_id"]
        for r in conn.execute(
            "SELECT prerequisito_id FROM marco_dependencias WHERE marco_id = ? ORDER BY prerequisito_id",
            (marco_id,),
        ).fetchall()
    ]


def _validar_deps(conn, objetivo_id: str, marco_id: str, ids) -> list[str]:
    """Normaliza e valida dependências: mesmo objetivo, sem auto, sem ciclo.

    Dependência aqui é aviso ("este marco fica melhor depois daquele"), nunca
    bloqueio: quem decide avançar é o usuário.
    """
    if ids in (None, ""):
        return []
    if not isinstance(ids, list):
        raise ValueError("depende_de deve ser uma lista")
    limpos = []
    for item in ids:
        dep = str(item or "").strip()
        if not dep or dep == marco_id or dep in limpos:
            continue
        if not conn.execute(
            "SELECT 1 FROM objetivo_marcos WHERE id = ? AND objetivo_id = ?", (dep, objetivo_id)
        ).fetchone():
            raise ValueError(f"marco de outro objetivo: {dep}")
        limpos.append(dep)

    if limpos and _tem_ciclo(conn, objetivo_id, marco_id, limpos):
        raise ValueError("essa ligação cria um ciclo entre marcos")
    return limpos


def _tem_ciclo(conn, objetivo_id: str, marco_id: str, novos_deps: list[str]) -> bool:
    def deps_de(mid: str) -> list[str]:
        if mid == marco_id:
            return novos_deps
        return _deps_do_marco(conn, mid)

    visitando: set[str] = set()

    def visita(mid: str) -> bool:
        if mid in visitando:
            return True
        visitando.add(mid)
        for dep in deps_de(mid):
            if dep == marco_id or visita(dep):
                return True
        visitando.discard(mid)
        return False

    return visita(marco_id)


def set_marco_dependencias(conn, objetivo_id: str, marco_id: str, ids) -> dict:
    _get_marco_row(conn, objetivo_id, marco_id)
    limpos = _validar_deps(conn, objetivo_id, marco_id, ids)
    conn.execute("DELETE FROM marco_dependencias WHERE marco_id = ?", (marco_id,))
    for dep in limpos:
        conn.execute(
            "INSERT OR IGNORE INTO marco_dependencias (marco_id, prerequisito_id) VALUES (?, ?)",
            (marco_id, dep),
        )
    _touch(conn, objetivo_id)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def create_marco(conn, objetivo_id: str, payload: dict) -> dict:
    if not conn.execute("SELECT 1 FROM objetivos WHERE id = ?", (objetivo_id,)).fetchone():
        raise LookupError(f"objetivo não encontrado: {objetivo_id}")
    if not isinstance(payload, dict):
        raise ValueError("payload inválido")
    titulo = _texto(payload.get("titulo"), "titulo do marco", obrigatorio=True, limite=120)
    tipo = (payload.get("tipo") or "essencial").strip()
    if tipo not in TIPOS_MARCO:
        raise ValueError(f"tipo de marco inválido: {tipo}")
    alvo = _texto(payload.get("alvo"), "alvo", limite=40)
    posicao = conn.execute(
        "SELECT COALESCE(MAX(posicao), 0) + 1 AS p FROM objetivo_marcos WHERE objetivo_id = ?",
        (objetivo_id,),
    ).fetchone()["p"]
    marco_id = f"marco_{uuid.uuid4().hex[:12]}"
    conn.execute(
        "INSERT INTO objetivo_marcos (id, objetivo_id, titulo, tipo, status, alvo, posicao, created_at) "
        "VALUES (?, ?, ?, ?, 'aberto', ?, ?, ?)",
        (marco_id, objetivo_id, titulo, tipo, alvo, posicao, now_iso()),
    )
    deps = _validar_deps(conn, objetivo_id, marco_id, payload.get("depende_de"))
    for dep in deps:
        conn.execute(
            "INSERT OR IGNORE INTO marco_dependencias (marco_id, prerequisito_id) VALUES (?, ?)",
            (marco_id, dep),
        )
    _touch(conn, objetivo_id)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def update_marco(conn, objetivo_id: str, marco_id: str, payload: dict) -> dict:
    row = _get_marco_row(conn, objetivo_id, marco_id)
    if not isinstance(payload, dict):
        raise ValueError("payload inválido")

    updates: dict = {}
    if "titulo" in payload:
        updates["titulo"] = _texto(payload.get("titulo"), "titulo do marco", obrigatorio=True, limite=120)
    if "tipo" in payload:
        tipo = (payload.get("tipo") or "").strip()
        if tipo not in TIPOS_MARCO:
            raise ValueError(f"tipo de marco inválido: {tipo}")
        updates["tipo"] = tipo
    if "alvo" in payload:
        updates["alvo"] = _texto(payload.get("alvo"), "alvo", limite=40)
    if "nota_md" in payload:
        updates["nota_md"] = str(payload.get("nota_md") or "")

    if updates:
        sets = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(f"UPDATE objetivo_marcos SET {sets} WHERE id = ?", (*updates.values(), marco_id))
    if "depende_de" in payload:
        limpos = _validar_deps(conn, objetivo_id, marco_id, payload.get("depende_de"))
        conn.execute("DELETE FROM marco_dependencias WHERE marco_id = ?", (marco_id,))
        for dep in limpos:
            conn.execute(
                "INSERT OR IGNORE INTO marco_dependencias (marco_id, prerequisito_id) VALUES (?, ?)",
                (marco_id, dep),
            )
    _touch(conn, objetivo_id)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def delete_marco(conn, objetivo_id: str, marco_id: str) -> dict:
    _get_marco_row(conn, objetivo_id, marco_id)
    # Tarefas e documentos sobrevivem: só perdem o vínculo com o marco.
    conn.execute("UPDATE tasks SET marco_id = NULL WHERE objetivo_id = ? AND marco_id = ?", (objetivo_id, marco_id))
    conn.execute(
        "UPDATE objetivo_anexos SET marco_id = NULL WHERE objetivo_id = ? AND marco_id = ?",
        (objetivo_id, marco_id),
    )
    conn.execute("DELETE FROM marco_dependencias WHERE marco_id = ? OR prerequisito_id = ?", (marco_id, marco_id))
    conn.execute("DELETE FROM objetivo_marcos WHERE id = ?", (marco_id,))
    _touch(conn, objetivo_id)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def concluir_marco(conn, objetivo_id: str, marco_id: str, payload: dict) -> dict:
    """Conclusão é decisão do usuário: aqui não existe auto-conclusão."""
    _get_marco_row(conn, objetivo_id, marco_id)
    payload = payload if isinstance(payload, dict) else {}
    data = _check_data(payload.get("data") or today_str())
    nota = _texto(payload.get("nota"), "nota de conclusão", limite=2000)
    conn.execute(
        "UPDATE objetivo_marcos SET status = 'concluido', concluido_em = ?, conclusao_nota = ? WHERE id = ?",
        (data, nota, marco_id),
    )
    _touch(conn, objetivo_id)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def reabrir_marco(conn, objetivo_id: str, marco_id: str) -> dict:
    _get_marco_row(conn, objetivo_id, marco_id)
    conn.execute(
        "UPDATE objetivo_marcos SET status = 'aberto', concluido_em = NULL, conclusao_nota = NULL WHERE id = ?",
        (marco_id,),
    )
    _touch(conn, objetivo_id)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


# ----------------------------------------------------------------------------
# Anexos (evidências e documentos)
# ----------------------------------------------------------------------------

def _salvar_anexos(
    conn,
    objetivo_id: str,
    resultado_id: str | None,
    anexos,
    marco_id: str | None = None,
    categoria: str = "",
) -> None:
    if anexos in (None, "", []):
        return
    if not isinstance(anexos, list):
        raise ValueError("anexos deve ser uma lista")
    if len(anexos) > MAX_ANEXOS:
        raise ValueError(f"máximo de {MAX_ANEXOS} anexos por vez")
    for item in anexos:
        if not isinstance(item, dict):
            raise ValueError("anexo inválido")
        nome = _texto(item.get("nome"), "nome do anexo", obrigatorio=True, limite=240)
        ext = _extensao(nome)
        if ext not in EXTENSOES:
            raise ValueError(f"tipo de arquivo não suportado: {nome}")
        try:
            raw = base64.b64decode(item.get("conteudo_base64") or "", validate=True)
        except Exception:
            raise ValueError(f"conteúdo inválido no anexo {nome}")
        if not raw:
            raise ValueError(f"anexo vazio: {nome}")
        if len(raw) > MAX_ANEXO_BYTES:
            raise ValueError(f"anexo maior que 12 MB: {nome}")

        aid = f"a_{uuid.uuid4().hex[:12]}"
        pasta = db.attachments_dir()
        pasta.mkdir(parents=True, exist_ok=True)
        caminho = pasta / f"{aid}.{ext}"
        caminho.write_bytes(raw)
        mime = (item.get("mime") or "").strip() or mimetypes.guess_type(nome)[0] or "application/octet-stream"
        conn.execute(
            "INSERT INTO objetivo_anexos (id, objetivo_id, resultado_id, marco_id, nome, categoria, mime, tamanho, caminho, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (aid, objetivo_id, resultado_id, marco_id, nome, categoria, mime, len(raw), str(caminho), now_iso()),
        )


def add_anexo(conn, objetivo_id: str, payload: dict) -> dict:
    """Sobe um documento do cofre, com categoria livre e marco opcional."""
    if not conn.execute("SELECT 1 FROM objetivos WHERE id = ?", (objetivo_id,)).fetchone():
        raise LookupError(f"objetivo não encontrado: {objetivo_id}")
    if not isinstance(payload, dict):
        raise ValueError("payload inválido")
    marco_id = str(payload.get("marco_id") or "").strip() or None
    if marco_id:
        _get_marco_row(conn, objetivo_id, marco_id)
    categoria = _texto(payload.get("categoria"), "categoria", limite=60)
    _salvar_anexos(
        conn,
        objetivo_id,
        None,
        [payload],
        marco_id=marco_id,
        categoria=categoria,
    )
    _touch(conn, objetivo_id)
    conn.commit()
    return get_objetivo(conn, objetivo_id)


def update_anexo(conn, anexo_id: str, payload: dict) -> dict:
    """Categoria é texto livre e precisa ser editável depois do upload."""
    row = conn.execute("SELECT * FROM objetivo_anexos WHERE id = ?", (anexo_id,)).fetchone()
    if not row:
        raise LookupError(f"anexo não encontrado: {anexo_id}")
    if not isinstance(payload, dict):
        raise ValueError("payload inválido")

    updates: dict = {}
    if "categoria" in payload:
        updates["categoria"] = _texto(payload.get("categoria"), "categoria", limite=60)
    if "marco_id" in payload:
        marco_id = str(payload.get("marco_id") or "").strip() or None
        if marco_id:
            _get_marco_row(conn, row["objetivo_id"], marco_id)
        updates["marco_id"] = marco_id

    if updates:
        sets = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(f"UPDATE objetivo_anexos SET {sets} WHERE id = ?", (*updates.values(), anexo_id))
        _touch(conn, row["objetivo_id"])
        conn.commit()

    atualizado = conn.execute("SELECT * FROM objetivo_anexos WHERE id = ?", (anexo_id,)).fetchone()
    return _anexo_to_dict(atualizado)


def _caminho_anexo(row) -> Path:
    """Caminho gravado no banco; se sumiu, tenta a pasta da conta atual."""
    caminho = Path(row["caminho"])
    if caminho.exists():
        return caminho
    return db.attachments_dir() / caminho.name


def _apagar_anexos(conn, where: str, params: tuple) -> None:
    rows = conn.execute(f"SELECT * FROM objetivo_anexos WHERE {where}", params).fetchall()
    for r in rows:
        try:
            _caminho_anexo(r).unlink(missing_ok=True)
        except OSError:
            pass
    conn.execute(f"DELETE FROM objetivo_anexos WHERE {where}", params)


def get_anexo(conn, anexo_id: str) -> tuple[dict, bytes]:
    row = conn.execute("SELECT * FROM objetivo_anexos WHERE id = ?", (anexo_id,)).fetchone()
    if not row:
        raise LookupError(f"anexo não encontrado: {anexo_id}")
    caminho = _caminho_anexo(row)
    if not caminho.exists():
        raise LookupError(f"arquivo do anexo sumiu: {row['nome']}")
    return _anexo_to_dict(row), caminho.read_bytes()


def delete_anexo(conn, anexo_id: str) -> None:
    row = conn.execute("SELECT * FROM objetivo_anexos WHERE id = ?", (anexo_id,)).fetchone()
    if not row:
        raise LookupError(f"anexo não encontrado: {anexo_id}")
    try:
        _caminho_anexo(row).unlink(missing_ok=True)
    except OSError:
        pass
    conn.execute("DELETE FROM objetivo_anexos WHERE id = ?", (anexo_id,))
    _touch(conn, row["objetivo_id"])
    conn.commit()
