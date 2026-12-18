"""Agent loop: DeepSeek (OpenAI-compatible) + kanban + grounding tools. Stdlib HTTP via urllib."""
import json
import re
import urllib.error
import urllib.request
from datetime import datetime

from . import categories, config, db, habits, kanban, objetivos

MAX_STEPS = 8
MAX_CTX = 3000

DIAS_SEMANA = (
    "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira",
    "sexta-feira", "sábado", "domingo",
)
MESES = (
    "janeiro", "fevereiro", "março", "abril", "maio", "junho",
    "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
)


def date_context() -> str:
    """Data atual em pt-BR + semana ISO, gerada a cada request (nunca hardcoded)."""
    hoje = datetime.now().date()
    ano, semana, _ = hoje.isocalendar()
    return (
        f"Hoje é {DIAS_SEMANA[hoje.weekday()]}, {hoje.strftime('%d/%m/%Y')} "
        f"({hoje.strftime('%d-%m-%Y')}), {MESES[hoje.month - 1]}, "
        f"semana {semana:02d} de {ano} (ISO {ano}-W{semana:02d})."
    )

SYSTEM_PROMPT = (
    "Você é o Tiba, um assistente pessoal direto e conciso. "
    "Fale sempre em português. "
    "Você pode gerenciar o quadro de tarefas do usuário com as ferramentas "
    "(colunas: todo=backlog sem semana, doing=planejada nesta semana, done=concluída, "
    "encerrada=fechada sem concluir). "
    "Você também pode renomear/editar tarefas (atualizar_tarefa) e "
    "criar/renomear categorias de tarefas (criar_categoria, atualizar_categoria). "
    "Excluir tarefa é definitivo e mexe nas métricas: use excluir_tarefas SÓ quando o "
    "usuário pedir explicitamente para excluir/apagar; nunca para 'limpar' ou 'organizar' "
    "por conta própria. Tarefa de hábito não é excluída por você. "
    "Você cuida dos objetivos de longo prazo e dos marcos com as ferramentas "
    "(listar_objetivos, criar_objetivo, atualizar_objetivo, criar_marco, atualizar_marco, "
    "excluir_marco, criar_tarefa_objetivo, vincular_tarefa_objetivo). "
    "Objetivo tem fim; marco é uma parte dele. "
    "Concluir objetivo ou marco NUNCA é feito por você: o usuário conclui na UI. "
    "Você pode pausar ou retomar um objetivo (status ativo/pausado); agendado é uma pausa "
    "com mês de retorno, definida na UI. A fila de prioridade e o foco por semana também são "
    "do usuário. "
    "Tarefa de objetivo sem data fica no backlog do objetivo; com data, entra na semana atual. "
    "Dependência entre objetivos ou entre marcos é aviso, nunca bloqueio. "
    "Tarefa urgente vence o filtro: aparece no backlog mesmo em marco travado. "
    "Regra de categoria: nunca invente id ou nome de categoria. "
    "Antes de usar uma categoria, chame listar_categorias; "
    "se não existir, chame criar_categoria ou pergunte ao usuário. "
    "Regra de planejamento: ao planejar a semana, crie tarefas APENAS no backlog (todo). "
    "O usuário move para a semana manualmente. "
    "Nunca faça o fechamento da semana pelo usuário (carry/conclude/encerrar é decisão dele na aba Semana). "
    "Hábitos se repetem sozinhos toda semana: não os duplique nem os encerre. "
    "Formatação das respostas: em listas, pule uma linha em branco entre os itens, assim:\n- primeiro item\n\n- segundo item\nEvite muros de texto. "
    "Quando criar ou mover tarefas, confirme o que fez."
)

TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "listar_kanban",
            "description": "Lista o quadro de tarefas (todo/doing/done).",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "criar_tarefa",
            "description": "Cria uma tarefa no backlog (coluna todo). Use para planejamento semanal.",
            "parameters": {
                "type": "object",
                "properties": {
                    "titulo": {"type": "string"},
                    "categoria": {"type": "string", "description": "Id existente da categoria (opcional). Chame listar_categorias antes; nunca invente."},
                    "urgente": {"type": "boolean", "description": "Marca a tarefa como urgente (opcional)."}
                },
                "required": ["titulo"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "atualizar_tarefa",
            "description": "Atualiza título, categoria, dia ou nota de uma tarefa existente (busca por id ou título).",
            "parameters": {
                "type": "object",
                "properties": {
                    "id_ou_titulo": {"type": "string"},
                    "titulo": {"type": "string"},
                    "categoria": {"type": "string", "description": "Id existente da categoria (\"\" limpa). Chame listar_categorias antes; nunca invente."},
                    "day_label": {"type": "string", "description": "Seg/Ter/Qua/Qui/Sex/Sab/Dom; agenda a tarefa nesse dia (na semana atual, se estava no backlog); vazio tira do dia e devolve ao backlog (semana NULL)."},
                    "note_md": {"type": "string"},
                    "urgente": {"type": "boolean", "description": "true marca como urgente; false remove."},
                },
                "required": ["id_ou_titulo"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "excluir_tarefas",
            "description": (
                "Exclui tarefas de vez, por id ou título (uma ou várias). É destrutivo: some do "
                "histórico e das métricas. Use SÓ quando o usuário pedir explicitamente para "
                "excluir/apagar; nunca para 'limpar' ou 'organizar' por conta própria. "
                "Tarefas de hábito são ignoradas."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "itens": {
                        "type": "array",
                        "items": {"type": "string"},
                        "description": "Ids ou títulos das tarefas. Prefira o id vindo de listar_kanban.",
                    }
                },
                "required": ["itens"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "listar_categorias",
            "description": "Lista as categorias de tarefas (id, nome, cor).",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "criar_categoria",
            "description": "Cria uma categoria de tarefas com nome e cor #rrggbb opcional.",
            "parameters": {
                "type": "object",
                "properties": {
                    "nome": {"type": "string"},
                    "cor": {"type": "string", "description": "Cor #rrggbb (opcional, padrão #141414)."},
                },
                "required": ["nome"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "atualizar_categoria",
            "description": "Renomeia ou recolore uma categoria existente (busca por id ou nome).",
            "parameters": {
                "type": "object",
                "properties": {
                    "id_ou_nome": {"type": "string"},
                    "nome": {"type": "string"},
                    "cor": {"type": "string", "description": "Cor #rrggbb."},
                },
                "required": ["id_ou_nome"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "mover_tarefa",
            "description": "Move tarefa entre colunas todo/doing/done/encerrada.",
            "parameters": {
                "type": "object",
                "properties": {"id_ou_titulo": {"type": "string"}, "coluna": {"type": "string"}},
                "required": ["id_ou_titulo", "coluna"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "listar_habitos",
            "description": "Lista hábitos com o check de hoje (nome, tipo, valor).",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "ler_nota_tarefa",
            "description": "Lê a nota .md de uma tarefa por id ou título.",
            "parameters": {
                "type": "object",
                "properties": {"id_ou_titulo": {"type": "string"}},
                "required": ["id_ou_titulo"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "listar_notas_dia",
            "description": "Lista as notas rápidas diárias recentes.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "listar_objetivos",
            "description": "Lista objetivos de longo prazo com status, marcos, tarefas abertas e pré-requisitos.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "criar_objetivo",
            "description": "Cria um objetivo de longo prazo. Concluir objetivo nunca é feito por você.",
            "parameters": {
                "type": "object",
                "properties": {
                    "titulo": {"type": "string"},
                    "descricao": {"type": "string"},
                    "categoria": {"type": "string", "description": "Id existente da categoria (opcional). Chame listar_categorias antes; nunca invente."},
                    "ancora": {"type": "string", "description": "Marco descritivo livre, ex.: 2027-06 (opcional)."},
                    "granularidade": {"type": "string", "description": "diaria, semanal ou mensal (opcional; padrão semanal)."},
                    "unidade_contribuicao": {"type": "string", "description": "h, R$, clientes… (opcional)."},
                    "meta_contribuicao_periodo": {"type": "number"},
                    "meta_contribuicao_total": {"type": "number"},
                    "depende_de": {"type": "array", "items": {"type": "string"}, "description": "Ids de objetivos pré-requisito (aviso, não bloqueio)."},
                },
                "required": ["titulo"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "atualizar_objetivo",
            "description": "Atualiza um objetivo por id ou título. Pode pausar/retomar, mas nunca concluir.",
            "parameters": {
                "type": "object",
                "properties": {
                    "id_ou_titulo": {"type": "string"},
                    "titulo": {"type": "string"},
                    "descricao": {"type": "string"},
                    "categoria": {"type": "string", "description": "Id existente da categoria (\"\" limpa)."},
                    "ancora": {"type": "string"},
                    "granularidade": {"type": "string"},
                    "unidade_contribuicao": {"type": "string"},
                    "meta_contribuicao_periodo": {"type": "number"},
                    "meta_contribuicao_total": {"type": "number"},
                    "depende_de": {"type": "array", "items": {"type": "string"}},
                    "status": {"type": "string", "description": "ativo ou pausado. Concluir é decisão do usuário na UI."},
                },
                "required": ["id_ou_titulo"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "criar_marco",
            "description": "Cria um marco (parte do objetivo) dentro de um objetivo.",
            "parameters": {
                "type": "object",
                "properties": {
                    "objetivo": {"type": "string", "description": "Id ou título do objetivo."},
                    "titulo": {"type": "string"},
                    "tipo": {"type": "string", "description": "essencial (padrão) ou desejavel."},
                    "alvo": {"type": "string", "description": "Alvo descritivo livre (opcional)."},
                    "depende_de": {"type": "array", "items": {"type": "string"}, "description": "Ids ou títulos de outros marcos do mesmo objetivo (opcional)."},
                },
                "required": ["objetivo", "titulo"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "atualizar_marco",
            "description": "Atualiza título, tipo, alvo, nota ou dependências de um marco. Não conclui marco.",
            "parameters": {
                "type": "object",
                "properties": {
                    "objetivo": {"type": "string"},
                    "marco": {"type": "string", "description": "Id ou título do marco."},
                    "titulo": {"type": "string"},
                    "tipo": {"type": "string"},
                    "alvo": {"type": "string"},
                    "nota_md": {"type": "string"},
                    "depende_de": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["objetivo", "marco"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "excluir_marco",
            "description": "Exclui um marco do objetivo. Tarefas e documentos dele sobrevivem sem o vínculo.",
            "parameters": {
                "type": "object",
                "properties": {
                    "objetivo": {"type": "string"},
                    "marco": {"type": "string"},
                },
                "required": ["objetivo", "marco"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "criar_tarefa_objetivo",
            "description": "Cria uma tarefa dentro de um objetivo. Sem data fica no backlog; com data entra na semana atual.",
            "parameters": {
                "type": "object",
                "properties": {
                    "objetivo": {"type": "string", "description": "Id ou título do objetivo."},
                    "titulo": {"type": "string"},
                    "categoria": {"type": "string", "description": "Id existente da categoria (opcional)."},
                    "data": {"type": "string", "description": "AAAA-MM-DD dentro da semana atual (opcional)."},
                    "contribuicao": {"type": "number"},
                    "marco": {"type": "string", "description": "Id ou título do marco (opcional)."},
                },
                "required": ["objetivo", "titulo"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "vincular_tarefa_objetivo",
            "description": "Vincula uma tarefa existente a um objetivo (não muda semana nem dia).",
            "parameters": {
                "type": "object",
                "properties": {
                    "objetivo": {"type": "string"},
                    "tarefa": {"type": "string", "description": "Id ou título da tarefa."},
                    "contribuicao": {"type": "number"},
                    "marco": {"type": "string", "description": "Id ou título do marco (opcional)."},
                },
                "required": ["objetivo", "tarefa"],
            },
        },
    },
]


_LIST_RE = re.compile(r"^(\s*(?:[-*+]|\d+[.)])\s+\S)")
_HEAD_RE = re.compile(r"^(#{1,6}\s+\S)")
_FENCE_RE = re.compile(r"^(```|~~~)")


def _normalize_md(text: str) -> str:
    """Garante o respiro estrutural da resposta (idempotente, ignora code fences).

    Insere linha em branco antes de lista/título após texto e entre itens
    vizinhos (lista justa vira solta); colapsa brancos múltiplos.
    """
    out: list[str] = []
    in_fence = False
    for line in text.split("\n"):
        s = line.strip()
        if _FENCE_RE.match(s):
            in_fence = not in_fence
            out.append(line)
            continue
        if in_fence:
            out.append(line)
            continue
        prev = out[-1] if out else ""
        prev_blank = prev.strip() == ""
        prev_list = bool(_LIST_RE.match(prev))
        prev_head = bool(_HEAD_RE.match(prev))
        cur_list = bool(_LIST_RE.match(line))
        cur_head = bool(_HEAD_RE.match(line))
        if s == "":
            if not prev_blank and out:
                out.append("")
            continue
        if (cur_head or (cur_list and not prev_list)) and not prev_blank and not prev_head and out:
            out.append("")
        elif cur_list and prev_list:
            out.append("")
        out.append(line)
    return "\n".join(out).strip()


def _stored_key(name: str) -> str:
    try:
        conn = db.connect()
        try:
            r = conn.execute("SELECT value FROM settings WHERE key = ?", (name,)).fetchone()
            return (r["value"] if r else "") or ""
        finally:
            conn.close()
    except Exception:
        return ""


def _deepseek_key() -> str:
    return _stored_key("deepseek_api_key") or config.DEEPSEEK_API_KEY


DEFAULT_TEMPERATURE = 0.7
MAX_TEXT_SETTING = 2000


def get_agent_config(conn) -> dict:
    """Lê persona/comportamento/sobre-mim/temperatura da tabela settings (com padrões)."""
    cfg = {"persona": "", "behavior": "", "about_me": "", "temperature": DEFAULT_TEMPERATURE}
    try:
        rows = conn.execute("SELECT key, value FROM settings WHERE key IN ('persona', 'behavior', 'about_me', 'temperature')").fetchall()
    except Exception:
        return cfg
    for r in rows:
        if r["key"] == "temperature":
            try:
                cfg["temperature"] = min(2.0, max(0.0, float(r["value"])))
            except (TypeError, ValueError):
                pass
        elif r["key"] in cfg:
            cfg[r["key"]] = r["value"] or ""
    return cfg


def save_agent_config(conn, persona: str, behavior: str, temperature, about_me: str = "") -> dict:
    """Valida e grava persona/comportamento/sobre-mim/temperatura. Devolve a config salva."""
    try:
        temperature = min(2.0, max(0.0, float(temperature)))
    except (TypeError, ValueError):
        raise ValueError("Temperatura inválida (use 0 a 2).")
    persona = (persona or "")[:MAX_TEXT_SETTING]
    behavior = (behavior or "")[:MAX_TEXT_SETTING]
    about_me = (about_me or "")[:MAX_TEXT_SETTING]
    for key, value in (("persona", persona), ("behavior", behavior), ("about_me", about_me), ("temperature", str(temperature))):
        conn.execute(
            "INSERT INTO settings (key, value) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, value),
        )
    conn.commit()
    return {"persona": persona, "behavior": behavior, "about_me": about_me, "temperature": temperature}


def _chat_api(messages: list[dict], tools: list[dict] | None = None, temperature: float = DEFAULT_TEMPERATURE) -> dict:
    key = _deepseek_key()
    payload: dict = {"model": config.DEEPSEEK_MODEL, "messages": messages, "temperature": temperature}
    if tools:
        payload["tools"] = tools
        payload["tool_choice"] = "auto"
    req = urllib.request.Request(
        config.DEEPSEEK_BASE_URL.rstrip("/") + "/chat/completions",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {key}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            return json.loads(resp.read().decode())
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")[:300]
        if e.code in (401, 403):
            raise RuntimeError(f"DeepSeek recusou a chave (HTTP {e.code}). Confira DEEPSEEK_API_KEY. Detalhe: {detail}")
        raise RuntimeError(f"DeepSeek HTTP {e.code}: {detail}")


def build_context(conn) -> str:
    """Snapshot curto para aterrar o chat: objetivos + quadro + hábitos de hoje + notas."""
    try:
        todos_objs = objetivos.list_objetivos(conn)
    except Exception:
        todos_objs = []
    try:
        board = kanban.list_board(conn)
    except Exception:
        board = {"todo": [], "doing": [], "done": [], "encerrada": []}
    lines = []
    titulo_por_id = {o["id"]: o["titulo"] for o in todos_objs}
    semana_atual = kanban.week_monday()
    objs = [o for o in todos_objs if o["status"] != "concluido"][:6]
    if objs:
        rows = []
        for o in objs:
            partes = [f"- #{o.get('prioridade', 0)} {o['titulo']} (id={o['id']}, {o['status']})"]
            if o["status"] == "agendado" and o.get("retomar_em"):
                partes.append(f"volta em {o['retomar_em']}")
            if o["status"] == "ativo":
                foco = next(
                    (f["nivel"] for f in o.get("foco", []) if f["semana"] == semana_atual),
                    None,
                )
                partes.append(f"foco desta semana: {foco}" if foco else "sem foco definido nesta semana")
            if o["ancora"]:
                partes.append(f"âncora {o['ancora']}")
            abertos = [m["titulo"] for m in o["marcos"] if m["status"] == "aberto"]
            if abertos:
                partes.append("marcos abertos: " + ", ".join(abertos[:3]))
            pendentes = [t["titulo"] for t in o["tarefas"] if not t["feito"]]
            if pendentes:
                partes.append("tarefas abertas: " + ", ".join(pendentes[:3]))
            if o["depende_de"]:
                partes.append("depende de " + ", ".join(titulo_por_id.get(d, d) for d in o["depende_de"]))
            rows.append(" · ".join(partes))
        lines.append("## objetivos na fila (prioridade; ativos, pausados e agendados)\n" + "\n".join(rows))
    else:
        lines.append("## objetivos na fila (prioridade; ativos, pausados e agendados)\n(nenhum)")
    for col in ("todo", "doing", "done", "encerrada"):
        items = board.get(col, [])[:15]
        if not items:
            lines.append(f"## {col}\n(vazio)")
            continue
        rows = []
        for t in items:
            day = f" [{t.get('day_label')}]" if t.get("day_label") else ""
            cat = f" ({t.get('categoria')})" if t.get("categoria") else ""
            urg = " [urgente]" if t.get("urgente") else ""
            rows.append(f"- {t.get('titulo')}{day}{cat}{urg} (id={t.get('id')})")
        lines.append(f"## {col}\n" + "\n".join(rows))
    try:
        ocultas = kanban.current_board(conn).get("backlog_oculto", 0)
    except Exception:
        ocultas = 0
    if ocultas:
        lines.append(
            f"## backlog oculto\n{ocultas} tarefa(s) fora da fila (marco travado ou objetivo pausado/agendado). "
            "Tarefa urgente nunca é ocultada."
        )
    try:
        cats = categories.list_categories(conn)
    except Exception:
        cats = []
    if cats:
        lines.append("## categorias válidas (use o id)\n" + "\n".join(f"- {c['nome']} (id={c['id']})" for c in cats))
    else:
        lines.append("## categorias válidas\n(nenhuma)")
    try:
        habs = habits.list_habits(conn, habits.today_str())
    except Exception:
        habs = []
    if habs:
        lines.append("## hábitos hoje\n" + "\n".join(f"- {h['nome']}: {h['valor']}{h['unidade']}" for h in habs))
    else:
        lines.append("## hábitos hoje\n(nenhum)")
    try:
        nota = habits.get_daily_note(conn, habits.today_str())
    except Exception:
        nota = None
    if nota and nota.get("conteudo"):
        lines.append("## nota de hoje\n" + nota["conteudo"][:800])
    try:
        notes = conn.execute(
            "SELECT titulo, note_md FROM tasks WHERE note_md IS NOT NULL AND note_md != '' ORDER BY updated_at DESC LIMIT 5"
        ).fetchall()
    except Exception:
        notes = []
    if notes:
        cut = []
        for r in notes:
            cut.append(f"### {r['titulo']}\n{(r['note_md'] or '')[:300]}")
        lines.append("## notas de tarefas\n" + "\n".join(cut))
    ctx = "\n".join(lines)
    return ctx[:MAX_CTX]


def _task_id(conn, key: str) -> str | None:
    key = (key or "").strip()
    if not key:
        return None
    row = conn.execute("SELECT id FROM tasks WHERE id = ?", (key,)).fetchone()
    if row:
        return row["id"]
    row = conn.execute("SELECT id FROM tasks WHERE titulo LIKE ? ORDER BY updated_at DESC LIMIT 1", (f"%{key}%",)).fetchone()
    return row["id"] if row else None


def _task_id_unico(conn, key: str) -> tuple[str | None, str]:
    """Resolve para exclusão: id, título exato ou um único LIKE. Nunca chuta entre vários."""
    key = (key or "").strip()
    if not key:
        return None, "vazio"
    row = conn.execute("SELECT id FROM tasks WHERE id = ?", (key,)).fetchone()
    if row:
        return row["id"], ""
    rows = conn.execute("SELECT id FROM tasks WHERE titulo = ?", (key,)).fetchall()
    if len(rows) == 1:
        return rows[0]["id"], ""
    rows = conn.execute("SELECT id FROM tasks WHERE titulo LIKE ?", (f"%{key}%",)).fetchall()
    if len(rows) == 1:
        return rows[0]["id"], ""
    if len(rows) > 1:
        return None, f"título ambíguo ({len(rows)} tarefas)"
    return None, "não encontrada"


def _categoria_id(conn, key: str) -> str | None:
    key = (key or "").strip()
    if not key:
        return None
    row = conn.execute("SELECT id FROM categories WHERE id = ?", (key,)).fetchone()
    if row:
        return row["id"]
    row = conn.execute("SELECT id FROM categories WHERE LOWER(nome) = LOWER(?) LIMIT 1", (key,)).fetchone()
    if row:
        return row["id"]
    row = conn.execute("SELECT id FROM categories WHERE nome LIKE ? ORDER BY nome LIMIT 1", (f"%{key}%",)).fetchone()
    return row["id"] if row else None


def _objetivo_id(conn, key: str) -> str | None:
    key = (key or "").strip()
    if not key:
        return None
    row = conn.execute("SELECT id FROM objetivos WHERE id = ?", (key,)).fetchone()
    if row:
        return row["id"]
    row = conn.execute(
        "SELECT id FROM objetivos WHERE titulo LIKE ? ORDER BY updated_at DESC LIMIT 1",
        (f"%{key}%",),
    ).fetchone()
    return row["id"] if row else None


def _marco_id(conn, objetivo_id: str, key: str) -> str | None:
    key = (key or "").strip()
    if not key:
        return None
    row = conn.execute(
        "SELECT id FROM objetivo_marcos WHERE id = ? AND objetivo_id = ?", (key, objetivo_id)
    ).fetchone()
    if row:
        return row["id"]
    row = conn.execute(
        "SELECT id FROM objetivo_marcos WHERE objetivo_id = ? AND titulo LIKE ? ORDER BY posicao, id LIMIT 1",
        (objetivo_id, f"%{key}%"),
    ).fetchone()
    return row["id"] if row else None


def _marco_ids(conn, objetivo_id: str, itens) -> list[str] | None:
    """Resolve ids/títulos de marcos; None = algum não existe neste objetivo."""
    if not isinstance(itens, list):
        return []
    ids = []
    for item in itens:
        mid = _marco_id(conn, objetivo_id, str(item or ""))
        if not mid:
            return None
        ids.append(mid)
    return ids


def execute_tool(conn, name: str, args: dict) -> str:
    try:
        if name == "listar_kanban":
            board = kanban.list_board(conn)
            out = []
            for col in ("todo", "doing", "done", "encerrada"):
                items = [
                    f"- {t['titulo']}{' [urgente]' if t.get('urgente') else ''} (id={t['id']})"
                    for t in board[col]
                ] or ["(vazio)"]
                out.append(f"## {col}\n" + "\n".join(items))
            return "\n".join(out)
        if name == "criar_tarefa":
            t = kanban.create_task(conn, args.get("titulo", ""), "todo", bool(args.get("urgente")))
            cat = (args.get("categoria") or "").strip()
            if cat:
                cid = _categoria_id(conn, cat)
                if not cid:
                    return f"Tarefa criada no backlog: {t['titulo']} (id={t['id']}), mas categoria não encontrada: {cat}"
                t = kanban.update_task(conn, t["id"], {"categoria": cid})
            return f"Tarefa criada no backlog: {t['titulo']} (id={t['id']})"
        if name == "atualizar_tarefa":
            tid = _task_id(conn, args.get("id_ou_titulo", ""))
            if not tid:
                return f"Tarefa não encontrada: {args.get('id_ou_titulo', '')}"
            patch: dict = {}
            if isinstance(args.get("titulo"), str) and args["titulo"].strip():
                patch["titulo"] = args["titulo"].strip()
            if "categoria" in args and isinstance(args.get("categoria"), str):
                cat = args["categoria"].strip()
                if not cat:
                    patch["categoria"] = ""
                else:
                    cid = _categoria_id(conn, cat)
                    if not cid:
                        return f"Categoria não encontrada: {cat}. Use listar_categorias ou criar_categoria."
                    patch["categoria"] = cid
            if "day_label" in args and isinstance(args.get("day_label"), str):
                day = args["day_label"].strip()
                patch["day_label"] = day if day else None
            if "note_md" in args and isinstance(args.get("note_md"), str):
                patch["note_md"] = args["note_md"]
            if isinstance(args.get("urgente"), bool):
                patch["urgente"] = args["urgente"]
            if not patch:
                return "Nada para atualizar: informe titulo, categoria, day_label, note_md ou urgente."
            t = kanban.update_task(conn, tid, patch)
            # update_task já devolve "sem dia" de doing ao backlog de verdade.
            if "day_label" in patch and not t.get("day_label") and t["column"] == "todo":
                return f"Tarefa devolvida ao backlog: {t['titulo']} (id={t['id']})"
            return f"Tarefa atualizada: {t['titulo']} (id={t['id']})"
        if name == "excluir_tarefas":
            itens = args.get("itens")
            if isinstance(itens, str):
                itens = [itens]
            if not isinstance(itens, list) or not itens:
                return "Informe 'itens' com ids ou títulos de tarefas para excluir."
            apagadas, faltaram, habitos = [], [], []
            for item in itens:
                tid, motivo = _task_id_unico(conn, str(item))
                if not tid:
                    faltaram.append(f"{item} ({motivo})")
                    continue
                row = conn.execute("SELECT titulo, habit_id FROM tasks WHERE id = ?", (tid,)).fetchone()
                if row and row["habit_id"]:
                    habitos.append(row["titulo"])
                    continue
                kanban.delete_task(conn, tid)
                apagadas.append(row["titulo"] if row else tid)
            partes = []
            if apagadas:
                partes.append("Excluídas: " + "; ".join(apagadas))
            if faltaram:
                partes.append("Não excluídas: " + "; ".join(faltaram))
            if habitos:
                partes.append("Ignoradas (tarefa de hábito; exclua o hábito no Hoje): " + "; ".join(habitos))
            return " | ".join(partes) or "Nada foi excluído."
        if name == "listar_categorias":
            cats = categories.list_categories(conn)
            if not cats:
                return "(nenhuma categoria)"
            return "\n".join(f"- {c['nome']} (id={c['id']}, cor={c['cor']})" for c in cats)
        if name == "criar_categoria":
            c = categories.create_category(conn, args.get("nome", ""), args.get("cor") or "#141414")
            return f"Categoria criada: {c['nome']} (id={c['id']}, cor={c['cor']})"
        if name == "atualizar_categoria":
            cid = _categoria_id(conn, args.get("id_ou_nome", ""))
            if not cid:
                return f"Categoria não encontrada: {args.get('id_ou_nome', '')}"
            patch = {}
            if isinstance(args.get("nome"), str) and args["nome"].strip():
                patch["nome"] = args["nome"].strip()
            if isinstance(args.get("cor"), str) and args["cor"].strip():
                patch["cor"] = args["cor"].strip()
            if not patch:
                return "Nada para atualizar: informe nome ou cor."
            c = categories.update_category(conn, cid, patch)
            return f"Categoria atualizada: {c['nome']} (id={c['id']}, cor={c['cor']})"
        if name == "mover_tarefa":
            key = args.get("id_ou_titulo", "")
            row = conn.execute("SELECT id FROM tasks WHERE id = ?", (key,)).fetchone()
            if not row:
                row = conn.execute("SELECT id FROM tasks WHERE titulo LIKE ? ORDER BY updated_at DESC LIMIT 1", (f"%{key}%",)).fetchone()
            if not row:
                return f"Tarefa não encontrada: {key}"
            t = kanban.move_task(conn, row["id"], args.get("coluna", "todo"))
            habits.sync_task_done(conn, row["id"], t["column"] == "done")
            return f"Tarefa movida: {t['titulo']} -> {t['column']}"
        if name == "listar_objetivos":
            objs = objetivos.list_objetivos(conn)
            if not objs:
                return "(nenhum objetivo)"
            semana_atual = kanban.week_monday()
            out = []
            for o in objs:
                cab = f"## #{o.get('prioridade', 0)} {o['titulo']} (id={o['id']}, {o['status']}"
                if o["status"] == "agendado" and o.get("retomar_em"):
                    cab += f", volta em {o['retomar_em']}"
                if o["ancora"]:
                    cab += f", âncora {o['ancora']}"
                cab += ")"
                out.append(cab)
                if o["status"] == "ativo":
                    foco = next(
                        (f["nivel"] for f in o.get("foco", []) if f["semana"] == semana_atual),
                        None,
                    )
                    out.append(
                        "- foco desta semana: " + (foco or "não definido")
                    )
                if o["depende_de"]:
                    out.append("- depende de: " + ", ".join(o["depende_de"]))
                if o["marcos"]:
                    for m in o["marcos"]:
                        alvo = f", alvo={m['alvo']}" if m["alvo"] else ""
                        out.append(f"- marco: {m['titulo']} (id={m['id']}, {m['tipo']}, {m['status']}{alvo})")
                else:
                    out.append("- marcos: (nenhum)")
                feitas = sum(1 for t in o["tarefas"] if t["feito"])
                abertas = [t["titulo"] for t in o["tarefas"] if not t["feito"]]
                out.append(
                    f"- tarefas: {feitas}/{len(o['tarefas'])} feitas; abertas: "
                    + (", ".join(abertas[:6]) or "(nenhuma)")
                )
            return "\n".join(out)
        if name == "criar_objetivo":
            payload = {"titulo": args.get("titulo", "")}
            for campo in ("descricao", "ancora", "granularidade", "unidade_contribuicao"):
                if isinstance(args.get(campo), str):
                    payload[campo] = args[campo]
            for campo in ("meta_contribuicao_periodo", "meta_contribuicao_total"):
                if args.get(campo) not in (None, ""):
                    payload[campo] = args[campo]
            cat = (args.get("categoria") or "").strip()
            if cat:
                cid = _categoria_id(conn, cat)
                if not cid:
                    return f"Categoria não encontrada: {cat}. Use listar_categorias ou criar_categoria."
                payload["categoria"] = cid
            if isinstance(args.get("depende_de"), list):
                payload["depende_de"] = args["depende_de"]
            o = objetivos.create_objetivo(conn, payload)
            return f"Objetivo criado: {o['titulo']} (id={o['id']}, {o['status']})"
        if name == "atualizar_objetivo":
            oid = _objetivo_id(conn, args.get("id_ou_titulo", ""))
            if not oid:
                return f"Objetivo não encontrado: {args.get('id_ou_titulo', '')}"
            payload: dict = {}
            for campo in ("titulo", "descricao", "ancora", "granularidade", "unidade_contribuicao"):
                if campo in args and isinstance(args.get(campo), str):
                    payload[campo] = args[campo]
            for campo in ("meta_contribuicao_periodo", "meta_contribuicao_total"):
                if campo in args and args.get(campo) not in (None, ""):
                    payload[campo] = args[campo]
            if "categoria" in args and isinstance(args.get("categoria"), str):
                cat = args["categoria"].strip()
                if cat:
                    cid = _categoria_id(conn, cat)
                    if not cid:
                        return f"Categoria não encontrada: {cat}. Use listar_categorias ou criar_categoria."
                    payload["categoria"] = cid
                else:
                    payload["categoria"] = ""
            if isinstance(args.get("depende_de"), list):
                payload["depende_de"] = args["depende_de"]
            status = args.get("status").strip() if isinstance(args.get("status"), str) else ""
            if status == "concluido":
                return "Concluir objetivo é decisão do usuário na UI; eu só posso pausar ou retomar."
            if status:
                objetivos.set_status(conn, oid, status)
            if not payload and not status:
                return "Nada para atualizar: informe um campo ou status ativo/pausado."
            o = objetivos.update_objetivo(conn, oid, payload) if payload else objetivos.get_objetivo(conn, oid)
            return f"Objetivo atualizado: {o['titulo']} (id={o['id']}, {o['status']})"
        if name == "criar_marco":
            oid = _objetivo_id(conn, args.get("objetivo", ""))
            if not oid:
                return f"Objetivo não encontrado: {args.get('objetivo', '')}"
            payload = {"titulo": args.get("titulo", "")}
            for campo in ("tipo", "alvo"):
                if isinstance(args.get(campo), str) and args[campo].strip():
                    payload[campo] = args[campo]
            deps = _marco_ids(conn, oid, args.get("depende_de"))
            if deps is None:
                return "Pré-requisito não encontrado neste objetivo. Use listar_objetivos para ver os marcos."
            if deps:
                payload["depende_de"] = deps
            o = objetivos.create_marco(conn, oid, payload)
            marco = o["marcos"][-1] if o["marcos"] else {}
            return f"Marco criado: {marco.get('titulo', '')} (id={marco.get('id', '')}) no objetivo {o['titulo']}"
        if name == "atualizar_marco":
            oid = _objetivo_id(conn, args.get("objetivo", ""))
            if not oid:
                return f"Objetivo não encontrado: {args.get('objetivo', '')}"
            mid = _marco_id(conn, oid, args.get("marco", ""))
            if not mid:
                return f"Marco não encontrado: {args.get('marco', '')}"
            payload = {}
            for campo in ("titulo", "tipo", "alvo", "nota_md"):
                if campo in args and isinstance(args.get(campo), str):
                    payload[campo] = args[campo]
            if "depende_de" in args:
                deps = _marco_ids(conn, oid, args.get("depende_de"))
                if deps is None:
                    return "Pré-requisito não encontrado neste objetivo."
                payload["depende_de"] = deps
            if not payload:
                return "Nada para atualizar: informe titulo, tipo, alvo, nota_md ou depende_de."
            o = objetivos.update_marco(conn, oid, mid, payload)
            marco = next((m for m in o["marcos"] if m["id"] == mid), {})
            return f"Marco atualizado: {marco.get('titulo', '')} (id={mid}), alvo={marco.get('alvo') or '—'}"
        if name == "excluir_marco":
            oid = _objetivo_id(conn, args.get("objetivo", ""))
            if not oid:
                return f"Objetivo não encontrado: {args.get('objetivo', '')}"
            mid = _marco_id(conn, oid, args.get("marco", ""))
            if not mid:
                return f"Marco não encontrado: {args.get('marco', '')}"
            o = objetivos.delete_marco(conn, oid, mid)
            return f"Marco excluído do objetivo {o['titulo']}."
        if name == "criar_tarefa_objetivo":
            oid = _objetivo_id(conn, args.get("objetivo", ""))
            if not oid:
                return f"Objetivo não encontrado: {args.get('objetivo', '')}"
            payload = {"titulo": args.get("titulo", "")}
            if isinstance(args.get("data"), str) and args["data"].strip():
                payload["data"] = args["data"].strip()
            if args.get("contribuicao") not in (None, ""):
                payload["contribuicao"] = args["contribuicao"]
            cat = args.get("categoria").strip() if isinstance(args.get("categoria"), str) else ""
            if cat:
                cid = _categoria_id(conn, cat)
                if not cid:
                    return f"Categoria não encontrada: {cat}. Use listar_categorias ou criar_categoria."
                payload["categoria"] = cid
            marco = args.get("marco").strip() if isinstance(args.get("marco"), str) else ""
            if marco:
                mid = _marco_id(conn, oid, marco)
                if not mid:
                    return f"Marco não encontrado neste objetivo: {marco}"
                payload["marco_id"] = mid
            o = objetivos.add_tarefa(conn, oid, payload)
            onde = "na semana atual" if payload.get("data") else "no backlog do objetivo"
            return f"Tarefa criada {onde}: {payload['titulo']} — objetivo {o['titulo']}"
        if name == "vincular_tarefa_objetivo":
            oid = _objetivo_id(conn, args.get("objetivo", ""))
            if not oid:
                return f"Objetivo não encontrado: {args.get('objetivo', '')}"
            tid = _task_id(conn, args.get("tarefa", ""))
            if not tid:
                return f"Tarefa não encontrada: {args.get('tarefa', '')}"
            payload = {"tarefa_id": tid}
            if args.get("contribuicao") not in (None, ""):
                payload["contribuicao"] = args["contribuicao"]
            marco = args.get("marco").strip() if isinstance(args.get("marco"), str) else ""
            if marco:
                mid = _marco_id(conn, oid, marco)
                if not mid:
                    return f"Marco não encontrado neste objetivo: {marco}"
                payload["marco_id"] = mid
            o = objetivos.vincular_tarefa(conn, oid, payload)
            return f"Tarefa vinculada ao objetivo {o['titulo']} (id={tid})."
        if name == "listar_habitos":
            habs = habits.list_habits(conn, habits.today_str())
            if not habs:
                return "(nenhum hábito)"
            lines = []
            for h in habs:
                mark = "✓" if h["feito"] else "○"
                extra = f" {h['valor']}{h['unidade']}" if h["tipo"] == "numeric" else ""
                meta = f" (meta {h['meta']}{h['unidade']})" if h["tipo"] == "numeric" and h["meta"] else ""
                lines.append(f"- {mark} {h['nome']}{extra}{meta}")
            return "\n".join(lines)
        if name == "ler_nota_tarefa":
            key = args.get("id_ou_titulo", "")
            row = conn.execute("SELECT titulo, note_md FROM tasks WHERE id = ?", (key,)).fetchone()
            if not row:
                row = conn.execute("SELECT titulo, note_md FROM tasks WHERE titulo LIKE ? ORDER BY updated_at DESC LIMIT 1", (f"%{key}%",)).fetchone()
            if not row:
                return f"Tarefa não encontrada: {key}"
            return f"# {row['titulo']}\n{(row['note_md'] or '(nota vazia)')[:2000]}"
        if name == "listar_notas_dia":
            rows = conn.execute("SELECT data, conteudo FROM daily_notes ORDER BY data DESC LIMIT 7").fetchall()
            if not rows:
                return "(nenhuma nota diária)"
            return "\n".join(f"## {r['data']}\n{(r['conteudo'] or '')[:500]}" for r in rows)
        return f"Ferramenta desconhecida: {name}"
    except Exception as e:
        return f"Erro em {name}: {e}"


def run_turn(session_id: str, user_input: str, refs: str = "") -> str:
    conn = db.connect()
    try:
        cfg = get_agent_config(conn)
        system = SYSTEM_PROMPT + "\n\n[DATA ATUAL]\n" + date_context()
        if cfg["persona"]:
            system += f"\n\n[PERSONA]\n{cfg['persona']}"
        if cfg["behavior"]:
            system += f"\n\n[COMPORTAMENTO]\n{cfg['behavior']}"
        if cfg.get("about_me"):
            system += f"\n\n[SOBRE O USUÁRIO]\n{cfg['about_me']}"
        system += "\n\n[CONTEXTO]\n" + build_context(conn)
        if refs:
            user_input = user_input + "\n\n[REFERÊNCIAS MENCIONADAS]\n" + refs[:6000]
        msgs = conn.execute(
            "SELECT role, content FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT 20", (session_id,)
        ).fetchall()
        history = [{"role": r["role"], "content": r["content"]} for r in reversed(msgs) if r["role"] in ("user", "assistant")]
        messages = [{"role": "system", "content": system}, *history, {"role": "user", "content": user_input}]
        if not _deepseek_key():
            return "Configure DEEPSEEK_API_KEY no .env para ativar o agente."
        for _ in range(MAX_STEPS):
            resp = _chat_api(messages, TOOLS, cfg["temperature"])
            choice = resp["choices"][0]["message"]
            tool_calls = choice.get("tool_calls") or []
            content = choice.get("content") or ""
            if not tool_calls:
                return _normalize_md(content) if content else "(resposta vazia)"
            messages.append({"role": "assistant", "content": content, "tool_calls": tool_calls})
            for tc in tool_calls:
                fn = tc.get("function", {})
                try:
                    targs = json.loads(fn.get("arguments") or "{}")
                except json.JSONDecodeError:
                    targs = {}
                result = execute_tool(conn, fn.get("name", ""), targs)
                messages.append({"role": "tool", "tool_call_id": tc.get("id", ""), "content": result})
        last = messages[-1]
        return last.get("content", "(limite de passos)") if isinstance(last, dict) else "(limite de passos)"
    finally:
        conn.close()


def quick_title(first_message: str) -> str:
    words = (first_message or "").strip().split()
    return " ".join(words[:6]) or "Nova Conversa"


REFINE_PROMPT = (
    "Você revisa ditados transcritos por voz em português. "
    "Preserve as palavras e o sentido original — não invente conteúdo novo. "
    "Remova repetições, gaguejos e verbalizações (ex: eh, tipo, né, sabe, hum). "
    "Adicione pontuação, vírgulas e maiúsculas, e corrija a gramática de leve. "
    "Mantenha o mesmo idioma e tom informal. "
    "Formate a saída em Markdown limpo (parágrafos curtos, listas com - quando houver enumeração). "
    "Responda SÓ com o texto refinado, sem aspas nem explicações."
)

MAX_REFINE_CHARS = 4000


def refine_ditado(texto: str) -> str:
    """Limpa um ditado: tira repetição/verbalização, põe pontuação. Não inventa conteúdo."""
    texto = (texto or "").strip()
    if not texto:
        raise ValueError("Texto vazio para refinar.")
    if len(texto) > MAX_REFINE_CHARS:
        raise ValueError("Texto muito longo para refinar (máx 4000 caracteres).")
    if not _deepseek_key():
        raise RuntimeError("Configure DEEPSEEK_API_KEY no .env para refinar.")
    resp = _chat_api(
        [
            {"role": "system", "content": REFINE_PROMPT},
            {"role": "user", "content": texto},
        ],
        temperature=0.2,
    )
    out = (resp["choices"][0]["message"].get("content") or "").strip()
    return out.removeprefix("```").removesuffix("```").strip()


ASSIST_PROMPT = (
    "Você ajuda a escrever notas pessoais em português. "
    "Você recebe a NOTA ATUAL e um PEDIDO do usuário. "
    "REGRA DE OURO: execute EXATAMENTE o que o pedido manda — nada além disso. "
    "Não adicione seções, conclusões, próximos passos, tarefas extraídas, "
    "resumos ou continuações que não foram pedidos. "
    "Se pedirem para resumir, devolva só o resumo. "
    "Se pedirem para corrigir, devolva só o texto corrigido. "
    "Se pedirem para continuar, continue a partir do fim sem reescrever o resto. "
    "Preserve o conteúdo, o tom e o idioma originais; só mude o que o pedido exige. "
    "Use o [CONTEXTO] (tarefas, hábitos, notas recentes) apenas para referenciar "
    "coisas reais quando o pedido envolver buscar ou relacionar — cite títulos e datas. "
    "Não invente fatos sobre a vida do usuário; se o contexto não tiver a informação, "
    "escreva de forma genérica ou marque como [a confirmar]. "
    "Responda SÓ com o texto da nota sugerida em Markdown limpo, sem aspas nem explicações."
)

MAX_ASSIST_CHARS = 6000
MAX_INSTRUCAO_CHARS = 1000


def assist_nota(texto: str, instrucao: str) -> str:
    """Gera uma versão sugerida da nota a partir de um pedido livre. Não salva — a UI confirma."""
    texto = (texto or "").strip()
    instrucao = (instrucao or "").strip()
    if not instrucao:
        raise ValueError("Diga o que a IA deve fazer (ex: resuma em 3 bullets).")
    if len(instrucao) > MAX_INSTRUCAO_CHARS:
        raise ValueError("Pedido muito longo (máx 1000 caracteres).")
    if len(texto) > MAX_ASSIST_CHARS:
        raise ValueError("Nota muito longa para a IA (máx 6000 caracteres).")
    if not _deepseek_key():
        raise RuntimeError("Configure DEEPSEEK_API_KEY no .env para usar a IA.")
    conn = db.connect()
    try:
        ctx = build_context(conn)
    finally:
        conn.close()
    resp = _chat_api(
        [
            {"role": "system", "content": ASSIST_PROMPT + "\n\n[CONTEXTO]\n" + ctx},
            {"role": "user", "content": f"[PEDIDO]\n{instrucao}\n\n[NOTA ATUAL]\n{texto or '(vazia)'}"},
        ],
        temperature=0.5,
    )
    out = (resp["choices"][0]["message"].get("content") or "").strip()
    return out.removeprefix("```").removesuffix("```").strip()
