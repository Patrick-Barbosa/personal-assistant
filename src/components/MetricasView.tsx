import { useCallback, useEffect, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronLeft, ChevronRight, Flame, Shield, Target, Trophy } from "lucide-react";
import { addDays, format, parseISO, startOfWeek } from "date-fns";
import { api } from "../api";
import { idadeDoHabito } from "../habitos";
import { dataCurta, fmtValor, focoNaSemana, progressoDoCaminho, proximaTarefa, ritmoDoPeriodo, rotuloFoco, rotuloStatus, type Objetivo } from "../objetivos";
import { SAGE } from "../theme";
import PageHeader from "./PageHeader";
import type { Metricas } from "../types";

const DAY_SHORT = ["S", "T", "Q", "Q", "S", "S", "D"];
const LINE_COLORS = ["#141414", "#ff8400", SAGE, "#fecc33"];
const LINE_WIDTHS = [4, 4, 4, 4];
const LINE_DASHES: (string | undefined)[] = [undefined, undefined, "6 3", "2 2"];
const CARD = "rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-4";
// Mesma margem/width nos dois gráficos: as áreas de plotagem começam no mesmo X.
const CHART_MARGIN = { top: 8, right: 24, left: 0, bottom: 0 };
const Y_AXIS_WIDTH = 44;

type SemanaTickProps = {
  x?: number;
  y?: number;
  payload?: { value?: string | number };
  atual?: string;
};

/** Tick do X: a semana em foco ganha uma pílula preta em vez do rótulo solto. */
function SemanaTick({ x = 0, y = 0, payload, atual }: SemanaTickProps) {
  const label = String(payload?.value ?? "");
  if (label !== atual) {
    return (
      <text x={x} y={y + 8} textAnchor="middle" fill="#141414" fontSize={11}>
        {label}
      </text>
    );
  }
  return (
    <g>
      <title>Semana em foco</title>
      <rect x={x - 24} y={y - 1} width={48} height={16} rx={8} fill="#141414" />
      <text x={x} y={y + 7} textAnchor="middle" dominantBaseline="central" fill="#ffffff" fontSize={10} fontWeight={700}>
        {label}
      </text>
    </g>
  );
}

function dayISO(inicio: string, i: number) {
  return format(addDays(parseISO(inicio), i), "yyyy-MM-dd");
}

function freqLabel(planejados: boolean[]) {
  const n = planejados.filter(Boolean).length;
  if (n >= 7) return "todo dia";
  if (n <= 0) return "sem dias";
  return `${n}x/semana`;
}

export default function MetricasView() {
  const [m, setM] = useState<Metricas | null>(null);
  const [objetivos, setObjetivos] = useState<Objetivo[] | null>(null);
  const [resumo, setResumo] = useState("");
  const [loadingResumo, setLoadingResumo] = useState(false);
  const [error, setError] = useState("");
  // "" = semana atual; qualquer data ISO aponta a semana que a contém.
  const [semanaRef, setSemanaRef] = useState("");
  const [carregando, setCarregando] = useState(false);

  const load = useCallback(async () => {
    setCarregando(true);
    try {
      setM(await api.getMetricas(semanaRef || undefined));
    } finally {
      setCarregando(false);
    }
  }, [semanaRef]);

  useEffect(() => {
    load().catch((e) => setError(String(e.message ?? e)));
  }, [load]);

  useEffect(() => {
    api.listObjetivos().then(setObjetivos).catch(() => setObjetivos([]));
  }, []);

  async function gerarResumo() {
    setLoadingResumo(true);
    setError("");
    try {
      const resumoObjetivos = (objetivos ?? [])
        .filter((o) => o.status !== "concluido")
        .map((o) => {
          const caminho = progressoDoCaminho(o);
          const ritmo = ritmoDoPeriodo(o);
          const passo = proximaTarefa(o);
          return `${o.titulo}: caminho ${caminho.pct}% (${caminho.rotulo}), ritmo ${ritmo.label}, próximo passo ${passo?.titulo ?? "sem próximo passo"}`;
        })
        .join("; ");
      const r = await api.resumoSemana(semanaRef || undefined, resumoObjetivos);
      setResumo(r.resumo);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingResumo(false);
    }
  }

  if (!m) return <p className="p-4 text-sm text-ink-soft">Carregando métricas…</p>;

  const semanaInicio = m.semana.inicio;
  const semanaFim = m.semana.fim;
  const objetivosEmAndamento = (objetivos ?? [])
    .filter((o) => o.status !== "concluido")
    .sort((a, b) => a.prioridade - b.prioridade);
  const objetivosConcluidos = (objetivos ?? []).filter((o) => o.status === "concluido").length;
  const objetivosNoRitmo = objetivosEmAndamento.filter((o) => ritmoDoPeriodo(o).tone === "sage").length;
  const celebracoesPendentes = m.celebracoes.filter((c) => !c.visto_em).length;

  function contribuicaoSemana(o: Objetivo): number {
    return o.tarefas
      .filter((t) => t.feito && t.contribuicao != null && t.done_at && t.done_at.slice(0, 10) >= semanaInicio && t.done_at.slice(0, 10) <= semanaFim)
      .reduce((soma, t) => soma + (t.contribuicao ?? 0), 0);
  }

  function tomRitmo(tone: "sage" | "ember" | "soft"): string {
    if (tone === "sage") return "border-sage text-sage";
    if (tone === "ember") return "border-[#ff8400] text-[#141414]";
    return "border-[#d9d9d9] text-ink-soft";
  }

  async function marcarVisto(id: string) {
    try {
      const c = await api.marcarCelebracaoVista(id);
      setM((prev) => (prev ? { ...prev, celebracoes: prev.celebracoes.map((x) => (x.id === c.id ? c : x)) } : prev));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const evo = m.historico.semanas.map((s, i) => {
    const row: Record<string, number | string | null> = { semana: s.rotulo };
    for (const serie of m.historico.series) row[serie.id] = serie.pct[i];
    return row;
  });

  const ultima = m.historico.semanas[m.historico.semanas.length - 1];
  const movimento = m.historico.semanas.map((s) => ({ semana: s.rotulo, media: s.media_dia }));

  // A linha pode passar de 100%: escala o eixo e lista as semanas que superaram a meta.
  const pctMax = Math.max(0, ...m.historico.series.flatMap((s) => s.pct.map((v) => v ?? 0)));
  const yMax = Math.max(100, Math.ceil(pctMax / 10) * 10);
  const yTicks = yMax > 100 ? [0, 50, 100, yMax] : [0, 50, 100];
  const picos = m.historico.semanas
    .map((s, i) => ({
      rotulo: s.rotulo,
      itens: m.historico.series
        .map((serie) => ({ nome: serie.nome, pct: serie.pct[i] }))
        .filter((x): x is { nome: string; pct: number } => x.pct != null && x.pct > 100)
        .sort((a, b) => b.pct - a.pct),
    }))
    .filter((s) => s.itens.length > 0)
    .reverse();

  const semanaAtual = format(startOfWeek(new Date(), { weekStartsOn: 1 }), "yyyy-MM-dd");
  const isAtual = m.semana.inicio === semanaAtual;

  function irSemana(delta: number) {
    const baseISO = m?.semana.inicio ?? format(new Date(), "yyyy-MM-dd");
    setSemanaRef(format(addDays(parseISO(baseISO), delta * 7), "yyyy-MM-dd"));
    setResumo("");
    setError("");
  }

  function voltarParaHoje() {
    setSemanaRef("");
    setResumo("");
    setError("");
  }

  // Semana passada: esconde hábitos que ainda não existiam nela (nada planejado nem feito).
  const habitosVisiveis = isAtual
    ? m.habitos
    : m.habitos.filter((h) => h.planned_days > 0 || h.extras.length > 0);
  const vazio = isAtual ? "Sem hábitos. Crie no Hoje." : "Nenhum hábito nesta semana.";

  // Sessões planejadas que ficaram em falta na semana exibida (protegidas não contam).
  const faltas = m.habitos
    .map((h) => ({
      id: h.id,
      nome: h.nome,
      total: h.planejados.reduce((acc, plano, i) => {
        if (!plano || h.dias[i]) return acc;
        return h.protegidas.includes(dayISO(m.semana.inicio, i)) ? acc : acc + 1;
      }, 0),
    }))
    .filter((h) => h.total > 0);

  const navBtn =
    "rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] p-1.5 text-[#141414] transition-colors hover:bg-[#e9e9e9] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414] disabled:cursor-not-allowed disabled:opacity-30";

  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="mx-auto w-full max-w-[1200px] space-y-3">
        <PageHeader
          eyebrow="Revisão semanal"
          title="Métricas"
          aside={
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button type="button" aria-label="Semana anterior" title="Semana anterior" onClick={() => irSemana(-1)} disabled={carregando} className={navBtn}>
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <p className="text-sm tabular-nums text-[#141414]">
                {m.semana.inicio} → {m.semana.fim}
              </p>
              <button
                type="button"
                aria-label="Próxima semana"
                title={isAtual ? "Você já está na semana atual" : "Próxima semana"}
                onClick={() => irSemana(1)}
                disabled={carregando || isAtual}
                className={navBtn}
              >
                <ChevronRight size={16} aria-hidden="true" />
              </button>
              {!isAtual && (
                <button
                  type="button"
                  onClick={voltarParaHoje}
                  disabled={carregando}
                  className="flim-nav rounded-[8px] bg-[#141414] px-3 py-1.5 text-[#ffffff] transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414] active:scale-[0.98] disabled:opacity-40"
                >
                  Semana atual
                </button>
              )}
            </div>
          }
        />

        <div className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-12">
          <section className={`${CARD} lg:col-span-7`}>
            <div className="mb-2 flex items-center gap-2">
              <h2 className="flim-nav font-bold text-[#141414]">Resumo IA</h2>
              <button
                onClick={gerarResumo}
                disabled={loadingResumo}
                className="flim-nav ml-auto rounded-[8px] bg-[#141414] px-3 py-1 text-[#ffffff] transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414] active:scale-[0.98] disabled:opacity-40"
              >
                {loadingResumo ? "Gerando…" : "Gerar resumo"}
              </button>
            </div>
            {resumo ? (
              <div className="max-w-[65ch] space-y-1.5 text-sm leading-relaxed text-[#141414]">
                {resumo.split("\n").map((line, i) => {
                  const t = line.trim();
                  if (!t) return null;
                  const bullet = t.replace(/^([-*•]|\d+[.)])\s*/, "");
                  const isItem = bullet !== t;
                  return (
                    <p key={i} className="flex gap-2">
                      {isItem && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#141414]" />}
                      <span>{isItem ? bullet : t}</span>
                    </p>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-ink-soft">3 bullets: vitórias, perdidos, foco próxima semana.</p>
            )}
          </section>

          <section className="rounded-[16px] border border-[#141414] bg-[#ffffff] p-4 lg:col-span-5">
            <div className="mb-2 flex items-center gap-2">
              <Flame size={16} aria-hidden="true" className="text-[#ff8400]" fill="#ff8400" />
              <h2 className="flim-nav font-bold text-[#141414]">{isAtual ? "Hoje em risco" : "Faltas na semana"}</h2>
            </div>
            {!isAtual ? (
              faltas.length === 0 ? (
                <p className="text-sm text-[#141414]">Semana completa: nenhuma sessão planejada ficou em falta.</p>
              ) : (
                <div className="space-y-1">
                  {faltas.map((f) => (
                    <p key={f.id} className="flex items-center gap-1.5 text-sm text-[#141414]">
                      <Flame size={13} aria-hidden="true" className="shrink-0 text-[#ff8400]" fill="#ff8400" />
                      <span>
                        <strong>{f.nome}</strong>
                        <span className="text-ink-soft"> — {f.total} sessão{f.total === 1 ? "" : "ões"} em falta</span>
                      </span>
                    </p>
                  ))}
                  <p className="pt-1 text-xs text-ink-soft">Semanas passadas são só leitura: consultar não gasta escudos.</p>
                </div>
              )
            ) : m.hoje_pendente.length === 0 ? (
              <p className="text-sm text-[#141414]">Tudo feito hoje. A sequência está a salvo.</p>
            ) : (
              <div className="space-y-1">
                {m.hoje_pendente.map((h) => (
                  <p key={h.id} className="flex items-center gap-1.5 text-sm text-[#141414]">
                    <Flame size={13} aria-hidden="true" className="shrink-0 text-[#ff8400]" fill="#ff8400" />
                    <span>
                      <strong>{h.nome}</strong>
                      {h.streak > 0 && <span className="text-ink-soft"> — {h.streak} em sequência em jogo</span>}
                    </span>
                  </p>
                ))}
                <p className="pt-1 text-xs text-ink-soft">Marque no Hoje para manter as sequências acesas.</p>
              </div>
            )}
            {isAtual && (
              <div className="mt-3 flex items-center gap-2 border-t border-[#e9e9e9] pt-3">
                <span className="flex items-center gap-1" title="Cada escudo cobre 1 sessão perdida automaticamente e mantém a sequência viva — mas não conta como sessão feita">
                  {[0, 1].map((i) => (
                    <Shield key={i} size={18} aria-hidden="true" className={i < m.escudos ? "text-[#141414]" : "text-[#141414]/20"} fill={i < m.escudos ? "#141414" : "none"} />
                  ))}
                </span>
                <p className="text-xs font-semibold text-[#141414]">{m.escudos === 1 ? "1 escudo" : `${m.escudos} escudos`}</p>
                <p className="ml-auto text-[12px] text-ink-soft">3 sessões feitas = +1 (máx. 2)</p>
              </div>
            )}
          </section>

          <div className="grid grid-cols-2 gap-2 tabular-nums md:grid-cols-4 lg:col-span-12">
            <div className="rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-3">
              <p className="flim-nav text-ink-soft">Média hábitos</p>
              <p className="text-xl font-bold text-[#141414]">{m.geral.media_pct}%</p>
            </div>
            <div className="rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-3">
              <p className="flim-nav text-ink-soft">Hábitos na meta</p>
              <p className="text-xl font-bold text-[#141414]">{m.geral.cheios}</p>
            </div>
            <div className="rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-3" title="Fechadas sobre planejadas da semana (hábitos contam à parte)">
              <p className="flim-nav text-ink-soft">Tarefas</p>
              <p className="text-sm font-bold text-[#141414]">
                {m.tarefas.fechadas}/{m.tarefas.planejadas} ({m.tarefas.pct}%)
              </p>
              <p className="text-xs text-ink-soft">carregadas: {m.tarefas.carregadas}</p>
            </div>
            <div className="rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-3">
              <p className="flim-nav text-ink-soft">Notas</p>
              <p className="text-xl font-bold text-[#141414]">{m.notas.total}</p>
            </div>
          </div>

          <section className={`${CARD} lg:col-span-8`}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Target size={16} aria-hidden="true" className="text-[#141414]" />
              <h2 className="flim-nav font-bold text-[#141414]">Objetivos</h2>
              <span className="ml-auto text-[12px] text-ink-soft">
                {objetivosEmAndamento.length} em andamento · {objetivosNoRitmo} no ritmo
                {objetivosConcluidos > 0 && ` · ${objetivosConcluidos} concluído${objetivosConcluidos === 1 ? "" : "s"}`}
              </span>
            </div>
            {!isAtual && (
              <p className="mb-2 text-[12px] text-ink-soft">
                Foco e contribuição são da semana exibida; ritmo e próximo passo são do momento.
              </p>
            )}
            {objetivos === null ? (
              <p className="text-sm text-ink-soft">Carregando objetivos…</p>
            ) : objetivosEmAndamento.length === 0 ? (
              <p className="text-sm text-ink-soft">
                {objetivosConcluidos > 0
                  ? `Nenhum objetivo em andamento. ${objetivosConcluidos} concluído${objetivosConcluidos === 1 ? "" : "s"} no histórico.`
                  : "Nenhum objetivo ainda. Crie na aba Objetivos."}
              </p>
            ) : (
              <ul className="grid gap-2 md:grid-cols-2">
                {objetivosEmAndamento.map((o) => {
                  const caminho = progressoDoCaminho(o);
                  const ritmo = ritmoDoPeriodo(o);
                  const foco = focoNaSemana(o, semanaInicio);
                  const proximo = proximaTarefa(o);
                  const contrib = contribuicaoSemana(o);
                  const metaSemana = o.granularidade === "semanal" ? o.metaContribuicaoPeriodo : 0;
                  return (
                    <li key={o.id} className="rounded-[8px] border border-[#e9e9e9] p-3">
                      <div className="flex items-start gap-2">
                        <p className="min-w-0 flex-1 truncate text-sm font-bold text-[#141414]" title={o.titulo}>{o.titulo}</p>
                        <span className="shrink-0 rounded-full border border-[#d9d9d9] px-2 py-px text-[12px] text-ink-soft">{rotuloStatus(o.status)}</span>
                      </div>
                      <div className="mt-2 flex items-center gap-2" title={`${caminho.rotulo} · ${caminho.pct}%`}>
                        <span className="h-1.5 min-w-6 flex-1 overflow-hidden rounded-full bg-[#e9e9e9]">
                          <span className={`block h-full rounded-full ${caminho.pct >= 100 ? "bg-sage" : "bg-[#141414]"}`} style={{ width: `${Math.min(100, caminho.pct)}%` }} />
                        </span>
                        <span className="shrink-0 text-[12px] tabular-nums text-ink-soft">{caminho.rotulo}</span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-full border px-2 py-px text-[12px] ${tomRitmo(ritmo.tone)}`}>{ritmo.label}</span>
                        <span className="rounded-full border border-[#d9d9d9] px-2 py-px text-[12px] text-ink-soft">foco: {rotuloFoco(foco)}</span>
                        {contrib > 0 && (
                          <span className="rounded-full border border-[#d9d9d9] px-2 py-px text-[12px] text-ink-soft">
                            {fmtValor(contrib, o.unidadeContribuicao)} na semana
                          </span>
                        )}
                      </div>
                      {metaSemana > 0 && (
                        <p className="mt-1.5 text-[12px] text-ink-soft">
                          meta semanal: {fmtValor(contrib, o.unidadeContribuicao)} / {fmtValor(metaSemana, o.unidadeContribuicao)}
                        </p>
                      )}
                      <p className="mt-1.5 truncate text-[12px] text-ink-soft" title={proximo?.titulo ?? "Sem próximo passo"}>
                        Próximo: {proximo ? proximo.titulo : "sem próximo passo"}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className={`${CARD} lg:col-span-4`}>
            <div className="mb-2 flex items-center gap-2">
              <Trophy size={16} aria-hidden="true" className="text-[#141414]" />
              <h2 className="flim-nav font-bold text-[#141414]">Conquistas</h2>
              {celebracoesPendentes > 0 && (
                <span className="ml-auto rounded-full bg-[#141414] px-2 py-px text-[12px] font-bold text-[#ffffff]" title="Marcos ainda não vistos">
                  {celebracoesPendentes} nova{celebracoesPendentes === 1 ? "" : "s"}
                </span>
              )}
            </div>
            {m.celebracoes.length === 0 ? (
              <p className="text-sm text-ink-soft">Marcos de sequência e de tempo de hábito aparecem aqui.</p>
            ) : (
              <ul className="divide-y divide-[#e9e9e9]">
                {m.celebracoes.slice(0, 8).map((c) => (
                  <li key={c.id} className="flex items-center gap-2 py-1.5">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${c.visto_em ? "bg-[#d9d9d9]" : "bg-[#141414]"}`} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#141414]">{c.habit_nome}</p>
                      <p className="truncate text-[12px] text-ink-soft">{c.rotulo} · {dataCurta(c.alcancado_em)}</p>
                    </div>
                    {!c.visto_em && (
                      <button
                        type="button"
                        onClick={() => void marcarVisto(c.id)}
                        className="flim-nav shrink-0 rounded-[8px] border border-[#141414] px-2 py-0.5 text-[#141414] transition-colors hover:bg-[#141414] hover:text-[#ffffff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]"
                      >
                        Visto
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-[12px] text-ink-soft">Sequência: 7, 30, 100 e 365 sessões. Tempo: 4, 12, 26 e 52 semanas.</p>
          </section>

          <section className={`${CARD} lg:col-span-5`}>
            <div className="mb-2 flex items-center gap-2">
              <Flame size={16} aria-hidden="true" className="text-[#ff8400]" fill="#ff8400" />
              <h2 className="flim-nav font-bold text-[#141414]">Sequências</h2>
              {!isAtual && <span className="ml-auto text-[12px] text-ink-soft">no fim da semana</span>}
            </div>
            {habitosVisiveis.length === 0 ? (
              <p className="text-sm text-ink-soft">{vazio}</p>
            ) : (
              <ul className="divide-y divide-[#e9e9e9]">
                {habitosVisiveis.map((h) => (
                  <li key={h.id} className="flex items-center gap-2 py-1.5">
                    <Flame size={16} aria-hidden="true" className={h.streak > 0 ? "shrink-0 text-[#ff8400]" : "shrink-0 text-[#141414]/20"} fill={h.streak > 0 ? "#ff8400" : "none"} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#141414]">{h.nome}</p>
                      <p
                        className="truncate text-[12px] text-ink-soft"
                        title={`${h.nome} desde ${dataCurta(h.criado_em)} · ${h.total_feitos} ${h.total_feitos === 1 ? "sessão feita" : "sessões feitas"}`}
                      >
                        {idadeDoHabito(h.criado_em)} · {h.total_feitos} {h.total_feitos === 1 ? "sessão" : "sessões"}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full border border-[#d9d9d9] px-2 py-px text-[12px] text-ink-soft">{freqLabel(h.planejados)}</span>
                    <div className="shrink-0 text-right">
                      <p className={`text-sm tabular-nums ${h.streak > 0 ? "font-bold text-[#141414]" : "text-ink-soft"}`}>
                        {h.streak > 0 ? `${h.streak} em seq.` : "—"}
                      </p>
                      {h.streak > 0 && h.streak_protegidas > 0 && (
                        <p
                          className="text-[11px] text-ink-soft"
                          title={`${h.streak_protegidas} dia(s) protegido(s) por escudo — mantêm a sequência, mas não contam como sessão`}
                        >
                          {h.streak_protegidas} dia{h.streak_protegidas === 1 ? "" : "s"} protegido{h.streak_protegidas === 1 ? "" : "s"}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={`${CARD} lg:col-span-7`}>
            <h2 className="flim-nav mb-2 font-bold text-[#141414]">Semana por hábito</h2>
            {habitosVisiveis.length === 0 ? (
              <p className="text-sm text-ink-soft">{vazio}</p>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <span className="w-24 shrink-0" />
                  {DAY_SHORT.map((d, i) => (
                    <span key={i} className="flim-nav w-6 text-center text-ink-soft">{d}</span>
                  ))}
                  <span className="min-w-24 flex-1" />
                </div>
                {habitosVisiveis.map((h) => (
                  <div key={h.id}>
                    <div className="flex items-center gap-2">
                      <span
                        className="w-24 shrink-0 truncate text-sm font-semibold text-[#141414]"
                        title={`${h.nome} · ${freqLabel(h.planejados)}${h.tipo === "numeric" && h.meta > 0 ? ` · meta ${h.meta}${h.unidade ? ` ${h.unidade}` : ""}` : ""}`}
                      >
                        {h.nome}
                      </span>
                      {h.dias.map((done, i) => {
                        const iso = dayISO(m.semana.inicio, i);
                        if (!h.planejados[i]) {
                          if (done) {
                            return (
                              <span
                                key={i}
                                title={`${h.nome} · ${iso} (extra, fora do plano)`}
                                className="h-6 w-6 shrink-0 rounded-full border-2 border-sage bg-transparent"
                              />
                            );
                          }
                          return (
                            <span key={i} className="flex h-6 w-6 shrink-0 items-center justify-center" title={`${h.nome} · ${iso} (descanso)`}>
                              <span className="h-1.5 w-1.5 rounded-full bg-[#d9d9d9]" />
                            </span>
                          );
                        }
                        const prot = !done && h.protegidas.includes(iso);
                        return (
                          <span
                            key={i}
                            title={`${h.nome} · ${iso}${prot ? " (protegido)" : done ? " (feito)" : " (falta)"}`}
                            className={`h-6 w-6 shrink-0 rounded-full border ${done ? "border-sage bg-sage" : prot ? "border-[#141414] bg-[#fecc33]" : "border-[#ff8400] bg-transparent"}`}
                          />
                        );
                      })}
                      {h.streak > 0 && (
                        <span
                          className="flim-nav flex shrink-0 items-center gap-1 text-[#ff8400]"
                          title={`${h.streak} sessão(ões) feita(s) em sequência${h.streak_protegidas > 0 ? ` · ${h.streak_protegidas} protegida(s) por escudo` : ""}`}
                        >
                          <Flame size={12} aria-hidden="true" fill="#ff8400" />{h.streak}
                        </span>
                      )}
                      <span className="flex min-w-24 flex-1 items-center gap-2" title={`${h.done_days} de ${h.planned_days} sessões · ${h.pct}%${h.extras.length > 0 ? ` · +${h.extras.length} extra` : ""}`}>
                        <span className="h-1.5 min-w-6 flex-1 overflow-hidden rounded-full bg-[#e9e9e9]">
                          <span className={`block h-full rounded-full ${h.pct >= 100 ? "bg-sage" : "bg-[#141414]"}`} style={{ width: `${Math.min(100, h.pct)}%` }} />
                        </span>
                        <span className={`shrink-0 text-xs tabular-nums ${h.pct >= 100 ? "font-bold text-sage" : "text-ink-soft"}`}>
                          {h.done_days}/{h.planned_days} · {h.pct}%
                          {h.pct > 100 && (
                            <span className="ml-1 rounded-full bg-[#ff8400] px-1.5 py-px text-[11px] font-bold text-[#141414]" title="Passou da meta nesta semana">
                              acima
                            </span>
                          )}
                          {h.extras.length > 0 && <span className="font-bold text-sage"> · +{h.extras.length} extra</span>}
                        </span>
                      </span>
                    </div>
                    {h.marco && (
                      <p className="ml-24 mt-1 inline-block rounded-[25px] bg-[#fecc33] px-2 py-0.5 text-[12px] font-bold text-[#141414]">
                        Marco: {h.marco} em sequência
                      </p>
                    )}
                  </div>
                ))}
                <p className="text-[12px] text-ink-soft">Verde = feito · contorno laranja = falta · contorno verde = extra fora do plano · cinza = descanso · amarelo = escudo (mantém a sequência, não soma).</p>
              </div>
            )}
          </section>

          <section className={`${CARD} lg:col-span-7`}>
            <h2 className="flim-nav mb-2 font-bold text-[#141414]">Evolução por hábito (% da meta semanal)</h2>
            {m.historico.series.length === 0 ? (
              <p className="text-sm text-ink-soft">Sem hábitos. Crie no Hoje.</p>
            ) : (
              <>
              <p className="mb-1 text-[12px] text-ink-soft">
                Acima de 100% = você passou da meta na semana. Picos altos costumam vir antes de uma queda.
              </p>
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={evo} margin={CHART_MARGIN}>
                  <CartesianGrid stroke="#d9d9d9" strokeDasharray="3 3" />
                  <XAxis dataKey="semana" tick={<SemanaTick atual={ultima?.rotulo} />} />
                  <YAxis width={Y_AXIS_WIDTH} domain={[0, yMax]} ticks={yTicks} tickFormatter={(v: number) => `${v}%`} tick={{ fill: "#141414", fontSize: 11 }} />
                  <Tooltip formatter={(v) => (v == null ? "—" : `${v}%`)} />
                  <ReferenceLine
                    y={100}
                    stroke={SAGE}
                    strokeOpacity={0.45}
                    strokeWidth={1}
                    strokeDasharray="3 4"
                    label={{ value: "meta", position: "insideTopRight", dy: -6, fontSize: 11, fill: "#141414" }}
                  />
                  {m.historico.series.map((s, i) => (
                    <Line
                      key={s.id}
                      type="monotone"
                      dataKey={s.id}
                      name={s.nome}
                      stroke={LINE_COLORS[i % LINE_COLORS.length]}
                      strokeDasharray={LINE_DASHES[i % LINE_DASHES.length]}
                      strokeWidth={LINE_WIDTHS[i % LINE_WIDTHS.length]}
                      dot={{ r: 3 }}
                      activeDot={{ r: 4 }}
                      connectNulls={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
              </>
            )}
            {m.historico.series.length > 0 && (
              <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
                {m.historico.series.map((s, i) => (
                  <span key={s.id} className="flex items-center gap-1.5 text-[12px] text-[#141414]">
                    <svg width={18} height={6} aria-hidden="true" className="shrink-0">
                      <line
                        x1={0}
                        y1={3}
                        x2={18}
                        y2={3}
                        stroke={LINE_COLORS[i % LINE_COLORS.length]}
                        strokeWidth={LINE_WIDTHS[i % LINE_WIDTHS.length]}
                        strokeDasharray={LINE_DASHES[i % LINE_DASHES.length]}
                      />
                    </svg>
                    {s.nome}
                  </span>
                ))}
              </div>
            )}
            {picos.length > 0 && (
              <div className="mt-2 rounded-[8px] border border-[#e9e9e9] bg-[#f5f5f5] px-2.5 py-2">
                <p className="flim-nav mb-1 text-ink-soft">Semanas acima da meta</p>
                <ul className="flex flex-wrap gap-x-3 gap-y-1">
                  {picos.map((p) => (
                    <li key={p.rotulo} className="flex items-center gap-1.5 text-[12px] text-[#141414]">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#ff8400]" aria-hidden="true" />
                      <span className="tabular-nums text-ink-soft">{p.rotulo}</span>
                      <span className="font-bold tabular-nums">
                        {p.itens.map((i) => `${i.nome} ${i.pct}%`).join(" · ")}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className={`${CARD} lg:col-span-5`}>
            <h2 className="flim-nav mb-2 font-bold text-[#141414]">Feitos por dia (média da semana)</h2>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={movimento} margin={CHART_MARGIN}>
                <CartesianGrid stroke="#d9d9d9" strokeDasharray="3 3" />
                <XAxis dataKey="semana" tick={<SemanaTick atual={ultima?.rotulo} />} />
                <YAxis width={Y_AXIS_WIDTH} tick={{ fill: "#141414", fontSize: 11 }} />
                <Tooltip formatter={(v) => (v == null ? "—" : `${v} feitos/dia`)} />
                <Line type="monotone" dataKey="media" name="média/dia" stroke="#141414" strokeWidth={4} dot={{ r: 3 }} activeDot={{ r: 5 }} />
              </LineChart>
            </ResponsiveContainer>
          </section>
        </div>

        {error && <p className="text-sm text-red-700">{error}</p>}
      </div>
    </div>
  );
}
