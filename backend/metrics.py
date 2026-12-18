"""Weekly metrics: habits % + streak, tasks flow, notes count. Plain functions."""
from datetime import datetime, timedelta

from . import habits

HISTORICO_SEMANAS = 8


def week_range(data: str = "") -> dict:
    base = habits._check_data(data)
    d = datetime.strptime(base, "%Y-%m-%d").date()
    start = d - timedelta(days=d.weekday())
    days = [(start + timedelta(days=i)).isoformat() for i in range(7)]
    return {"inicio": days[0], "fim": days[-1], "dias": days}


def _done_map(conn, habit_id: str, days: list[str]) -> dict[str, tuple]:
    rows = conn.execute(
        "SELECT data, valor, feito FROM habit_checks WHERE habit_id = ? AND data BETWEEN ? AND ?",
        (habit_id, days[0], days[-1]),
    ).fetchall()
    return {r["data"]: (r["valor"], r["feito"] if "feito" in r.keys() else 0) for r in rows}


def _dias_set(habit) -> set[str] | None:
    """Dias planejados do hábito. None = todo dia."""
    raw = (habit["dias"] if "dias" in habit.keys() else "") or ""
    valid = {p.strip() for p in raw.split(",") if p.strip()}
    valid = {p for p in valid if p in ("Seg", "Ter", "Qua", "Qui", "Sex", "Sab", "Dom")}
    return valid or None


def _planned_in_week(habit, days: list[str], dm: dict | None = None) -> list[str]:
    """Dias planejados da semana: dias programados desde a criação + dias com registro explícito."""
    sched = _dias_set(habit)
    nasc = ((habit["created_at"] if "created_at" in habit.keys() else "") or "")[:10]
    out = []
    for d in days:
        if sched is not None and habits.weekday_label(d) not in sched:
            continue
        if nasc and d < nasc:
            if dm is None:
                continue
            v, f = dm.get(d, (0, 0))
            if not _is_done(habit, v, f):
                continue
        out.append(d)
    return out


def _is_done(habit, valor: float, feito) -> bool:
    hmeta = habit["meta"] if "meta" in habit.keys() else 0
    return habits.cumprido(habit["tipo"], valor, hmeta, feito)


def _week_done(conn, habit, days: list[str], full: dict | None = None) -> tuple[list[str], int, list[bool]]:
    """(planejados, feitos, flags dos 7 dias) para uma semana."""
    dm = full if full is not None else _done_map(conn, habit["id"], days)
    planned = _planned_in_week(habit, days, dm)
    done_n = 0
    for d in planned:
        v, f = dm.get(d, (0, 0))
        if _is_done(habit, v, f):
            done_n += 1
    flags = []
    for d in days:
        v, f = dm.get(d, (0, 0))
        flags.append(bool(_is_done(habit, v, f)))
    return planned, done_n, flags


def _day_ratio(habit, valor: float, feito) -> float:
    """Crédito do dia: 1.0 = meta batida; acima de 1.0 só quando passa da meta (numérico).

    Dia feito vale no mínimo 1.0 para preservar a leitura antiga (feito = 100%),
    mesmo que o valor registrado fique abaixo da meta.
    """
    if not feito:
        return 0.0
    hmeta = habit["meta"] if "meta" in habit.keys() else 0
    if habit["tipo"] == "numeric" and (hmeta or 0) > 0 and (valor or 0) > 0:
        return max(1.0, valor / hmeta)
    return 1.0


def _week_pct(habit, planned: list[str], days: list[str], dm: dict) -> int:
    """% da meta semanal. Passa de 100 ao superar a meta ou fazer sessões extras.

    O denominador é o plano (dias agendados na semana). Sessões feitas fora do
    plano entram como crédito extra — é o que permite um hábito binário 3x/semana
    render 133% ao ser feito 4x.
    """
    if not planned:
        return 100
    planejados = set(planned)
    total = sum(_day_ratio(habit, *dm.get(d, (0, 0))) for d in planned)
    total += sum(
        _day_ratio(habit, *dm.get(d, (0, 0)))
        for d in days
        if d not in planejados
    )
    return round(total / len(planned) * 100)


def _apply_shields(conn, habit, week_start: str, today: str) -> None:
    """Usa escudos nas sessões perdidas da semana atual.

    Só roda para a semana corrente (nunca ao consultar uma semana passada).
    O escudo mantém a sequência viva, mas não vira sessão feita.
    """
    sched = _dias_set(habit)
    d = datetime.strptime(today, "%Y-%m-%d").date()
    for _ in range(8):  # no máximo uma semana + o dia de hoje
        key = d.isoformat()
        if key < week_start:
            break
        if sched is not None and habits.weekday_label(key) not in sched:
            d -= timedelta(days=1)
            continue
        r = conn.execute("SELECT feito, protegido FROM habit_checks WHERE habit_id = ? AND data = ?", (habit["id"], key)).fetchone()
        feito = bool(r and r["feito"]) if r else False
        prot = bool(r and r["protegido"]) if r else False
        if feito or prot or key == today:
            d -= timedelta(days=1)
            continue
        # Sem uma sessão feita anterior não há sequência para preservar.
        if not conn.execute(
            "SELECT 1 FROM habit_checks WHERE habit_id = ? AND data < ? AND feito = 1 LIMIT 1", (habit["id"], key)
        ).fetchone():
            break
        if not habits.spend_shield(conn, habit["id"], key):
            break
        d -= timedelta(days=1)


def _streak(conn, habit, anchor: str) -> tuple[int, int]:
    """Sessões feitas em sequência até anchor. Protegidas mantêm a sequência sem somar."""
    sched = _dias_set(habit)
    hoje = habits.today_str()
    streak = 0
    protegidas = 0
    d = datetime.strptime(anchor, "%Y-%m-%d").date()
    for _ in range(400):
        key = d.isoformat()
        if sched is not None and habits.weekday_label(key) not in sched:
            d -= timedelta(days=1)
            continue
        r = conn.execute("SELECT valor, feito, protegido FROM habit_checks WHERE habit_id = ? AND data = ?", (habit["id"], key)).fetchone()
        rkeys = r.keys() if r else []
        feito = r["feito"] if r and "feito" in rkeys else 0
        prot = r["protegido"] if r and "protegido" in rkeys else 0
        if feito:
            streak += 1
            d -= timedelta(days=1)
            continue
        if prot:
            protegidas += 1
            d -= timedelta(days=1)
            continue
        if key == hoje:
            d -= timedelta(days=1)
            continue
        break
    return streak, protegidas


def get_historico(conn, data: str = "", semanas: int = HISTORICO_SEMANAS) -> dict:
    """% semanal por hábito nas últimas N semanas (None = hábito ainda não existia)."""
    anchor = habits._check_data(data)
    base = datetime.strptime(anchor, "%Y-%m-%d").date()
    hoje = datetime.strptime(habits.today_str(), "%Y-%m-%d").date()
    weeks = []
    for k in range(semanas - 1, -1, -1):
        ref = (base - timedelta(days=7 * k)).isoformat()
        weeks.append(week_range(ref))
    # Arquivados ficam fora do gráfico; os checks continuam no banco e voltam ao reativar.
    hrows = conn.execute("SELECT * FROM habits WHERE archived_at IS NULL ORDER BY created_at, id").fetchall()
    span = [weeks[0]["dias"][0], weeks[-1]["dias"][-1]]
    series = []
    feitos = [0] * len(weeks)
    for h in hrows:
        full = _done_map(conn, h["id"], span)
        pts: list[int | None] = []
        for i, wk in enumerate(weeks):
            planned, done_n, flags = _week_done(conn, h, wk["dias"], full)
            pts.append(None if not planned else _week_pct(h, planned, wk["dias"], full))
            feitos[i] += sum(flags)
        series.append({"id": h["id"], "nome": h["nome"], "pct": pts})

    def rotulo(inicio: str) -> str:
        year, week, _ = datetime.strptime(inicio, "%Y-%m-%d").date().isocalendar()
        return f"{week:02d}/{year % 100:02d}"

    def media_dia(total: int, inicio: str) -> float:
        """Feitos/dia na semana; a semana atual divide só pelos dias já corridos."""
        dias = max(1, min(7, (hoje - datetime.strptime(inicio, "%Y-%m-%d").date()).days + 1))
        return round(total / dias, 1)

    semanas_out = [
        {"inicio": w["inicio"], "fim": w["fim"], "rotulo": rotulo(w["inicio"]),
         "feitos": feitos[i], "media_dia": media_dia(feitos[i], w["inicio"])}
        for i, w in enumerate(weeks)
    ]
    return {"semanas": semanas_out, "series": series}


def get_metricas(conn, data: str = "") -> dict:
    wk = week_range(data)
    days = wk["dias"]
    today = habits.today_str()
    anchor = today if days[0] <= today <= days[-1] else days[-1]
    semana_corrente = days[0] <= today <= days[-1]
    label_hoje = habits.weekday_label(today)

    # Semana atual: só hábitos ativos. Semana passada: também os que existiam então
    # e foram arquivados depois (arquivado antes da semana continua fora).
    if semana_corrente:
        hrows = conn.execute("SELECT * FROM habits WHERE archived_at IS NULL ORDER BY created_at, id").fetchall()
    else:
        hrows = conn.execute(
            "SELECT * FROM habits WHERE archived_at IS NULL OR substr(archived_at, 1, 10) > ? ORDER BY created_at, id",
            (days[-1],),
        ).fetchall()
    habitos = []
    serie = []
    for day in days:
        feitos = 0
        for h in hrows:
            hkeys = h.keys()
            r = conn.execute("SELECT valor, feito FROM habit_checks WHERE habit_id = ? AND data = ?", (h["id"], day)).fetchone()
            if r and habits.cumprido(h["tipo"], r["valor"], h["meta"] if "meta" in hkeys else 0, r["feito"] if "feito" in r.keys() else None):
                feitos += 1
        serie.append({"data": day[5:], "feitos": feitos})
    for h in hrows:
        hkeys = h.keys()
        hmeta = h["meta"] if "meta" in hkeys else 0
        planned, done_n, dias = _week_done(conn, h, days)
        pct = _week_pct(h, planned, days, _done_map(conn, h["id"], days))
        planned_set = set(planned)
        extras = [d for d, f in zip(days, dias) if f and d not in planned_set]
        if semana_corrente:
            _apply_shields(conn, h, days[0], today)
            habits.registrar_celebracoes_tempo(conn, h, today)
        streak, streak_protegidas = _streak(conn, h, anchor)
        protegidas = [r["data"] for r in conn.execute(
            "SELECT data FROM habit_checks WHERE habit_id = ? AND protegido = 1 AND data BETWEEN ? AND ?", (h["id"], days[0], days[-1])
        ).fetchall()]
        marco = streak if streak in (7, 30, 100, 365) else None
        sched = _dias_set(h)
        planejados = [(sched is None or habits.weekday_label(d) in sched) for d in days]
        criado = ((h["created_at"] if "created_at" in hkeys else "") or "")[:10]
        total_feitos = conn.execute(
            "SELECT COUNT(*) AS c FROM habit_checks WHERE habit_id = ? AND feito = 1", (h["id"],)
        ).fetchone()["c"]
        habitos.append({"id": h["id"], "nome": h["nome"], "tipo": h["tipo"], "unidade": h["unidade"], "meta": hmeta,
                        "pct": pct, "streak": streak, "streak_protegidas": streak_protegidas,
                        "done_days": done_n, "planned_days": len(planned),
                        "dias": dias, "planejados": planejados, "extras": extras, "marco": marco, "protegidas": protegidas,
                        "criado_em": criado, "total_feitos": total_feitos})

    # Média e "100%" só consideram hábitos com dias planejados nessa semana:
    # sem plano, o pct é 100 por convenção e inflaria a média.
    com_plano = [h for h in habitos if h["planned_days"] > 0]
    media = round(sum(h["pct"] for h in com_plano) / len(com_plano)) if com_plano else 0
    cheios = sum(1 for h in com_plano if h["pct"] >= 100)

    ini, fim = days[0], days[-1]
    sem_habito = "AND (habit_id IS NULL OR habit_id = '')"
    planejadas = conn.execute(
        f"SELECT COUNT(*) AS c FROM tasks WHERE semana = ? {sem_habito}", (ini,)).fetchone()["c"]
    fechadas = conn.execute(
        f"SELECT COUNT(*) AS c FROM tasks WHERE semana = ? AND task_column IN ('done', 'encerrada') {sem_habito}", (ini,)).fetchone()["c"]
    carregadas = conn.execute(f"SELECT COUNT(*) AS c FROM tasks WHERE task_column NOT IN ('done', 'encerrada') AND substr(created_at, 1, 10) < ? {sem_habito}", (ini,)).fetchone()["c"]
    pct_task = round(fechadas / planejadas * 100) if planejadas else 0

    daily = conn.execute("SELECT COUNT(*) AS c FROM daily_notes WHERE data BETWEEN ? AND ?", (ini, fim)).fetchone()["c"]
    tnotes = conn.execute("SELECT COUNT(*) AS c FROM tasks WHERE note_md IS NOT NULL AND note_md != '' AND substr(updated_at, 1, 10) BETWEEN ? AND ?", (ini, fim)).fetchone()["c"]

    pendente = []
    for h in (habitos if semana_corrente else []):
        sched = _dias_set(next(r for r in hrows if r["id"] == h["id"]))
        if sched is not None and label_hoje not in sched:
            continue
        r = conn.execute("SELECT feito FROM habit_checks WHERE habit_id = ? AND data = ?", (h["id"], today)).fetchone()
        if not r or not r["feito"]:
            pendente.append({"id": h["id"], "nome": h["nome"], "streak": h["streak"]})

    return {
        "semana": {"inicio": ini, "fim": fim},
        "habitos": habitos,
        "serie": serie,
        "historico": get_historico(conn, data),
        "geral": {"media_pct": media, "cheios": cheios},
        "tarefas": {"planejadas": planejadas, "fechadas": fechadas, "carregadas": carregadas, "pct": pct_task},
        "notas": {"total": daily + tnotes, "diarias": daily, "tarefas": tnotes},
        "resumo": None,
        "escudos": habits.get_escudos(conn),
        "hoje_pendente": pendente,
        "celebracoes": habits.list_celebracoes(conn),
    }


def summarize_week(metricas: dict, objetivos: str = "") -> str:
    from . import agent

    if not agent._deepseek_key():
        return "Configure DEEPSEEK_API_KEY no .env para gerar o resumo."
    extra = f" Objetivos em andamento: {objetivos}." if objetivos else ""
    prompt = (
        "Resuma a semana em 3 bullets curtos em português: (1) vitórias, (2) pontos perdidos, (3) foco da próxima semana. "
        f"{extra} Dados: {metricas}"
    )
    try:
        resp = agent._chat_api([{"role": "user", "content": prompt}])
        return resp["choices"][0]["message"].get("content", "(resposta vazia)")
    except Exception as e:
        return f"Erro no resumo: {e}"
