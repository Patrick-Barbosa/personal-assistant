/**
 * Detalhe do objetivo: por que ele importa, o agora, o caminho e o mês.
 * A tela responde três perguntas, nesta ordem: por que, o que fazer agora e
 * quando cada parte entra no calendário. Números ficam recolhidos no fim.
 */
import { useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import {
  ArrowLeft,
  BookOpen,
  CalendarClock,
  Check,
  ChevronRight,
  History,
  Link2,
  NotebookPen,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { format, parseISO, startOfWeek } from "date-fns";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api, mensagemErro } from "../api";
import type { Category, Task } from "../types";
import { categoryColor, categoryLabel } from "../types";
import type {
  DadosMarco,
  DadosResultado,
  MarcoObjetivo,
  Objetivo,
  TarefaObjetivo,
} from "../objetivos";
import {
  HOJE_ISO,
  MES_ATUAL,
  contribuicaoNoPeriodoAtual,
  contribuicaoTotal,
  dadosDoGrafico,
  dataCurta,
  dataDaTarefa,
  fmtValor,
  focoNaSemana,
  metaDaJanelaAtual,
  metricaPrincipal,
  metricasOrdenadas,
  progressoDoCaminho,
  progressoPct,
  proximaTarefa,
  resultadoMaisRecente,
  rotuloFoco,
  rotuloGranularidade,
  rotuloJanelaAtual,
  rotuloMesAno,
  rotuloPeriodo,
  rotuloStatus,
  semanaAtual,
  tarefasDaSemana,
} from "../objetivos";
import { marcosEmOrdem } from "../marcos";
import { INK_SOFT, SAGE } from "../theme";
import NoteEditor from "./NoteEditor";
import ObjetivoCalendarioMes, {
  FechamentoDoMes,
  type ItemCalendario,
} from "./ObjetivoCalendarioMes";
import ObjetivoCofre from "./ObjetivoCofre";
import ObjetivoFluxo from "./ObjetivoFluxo";
import ObjetivoPlano from "./ObjetivoPlano";
import ObjetivoRitmoPill from "./ObjetivoRitmoPill";
import ObjetivoStatusPill from "./ObjetivoStatusPill";
import { ConcluirObjetivoDialog, PausarObjetivoDialog, ResultadoDialog } from "./ObjetivoDialogs";
import { Barra, FOCUS, TarefaRow } from "./ObjetivoMarcoUI";

const CARD = "rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-4";
const BTN_PRIMARY = `flim-nav inline-flex items-center gap-1.5 rounded-[8px] bg-[#141414] px-4 py-2 text-[#ffffff] transition-colors hover:bg-ink-hover ${FOCUS}`;
const BTN_GHOST = `flim-nav inline-flex items-center gap-1.5 rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-1.5 text-[#141414] transition-colors hover:border-[#141414] ${FOCUS}`;
const BTN_SAGE = `flim-nav inline-flex items-center gap-1.5 rounded-[8px] border border-sage bg-sage px-3 py-1.5 text-[#ffffff] transition-opacity hover:opacity-90 ${FOCUS}`;
const BTN_LINK = `inline-flex items-center gap-1 rounded-[6px] text-[12px] font-semibold text-[#141414] underline-offset-2 hover:underline ${FOCUS}`;
const INPUT =
  "w-full rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-2 text-sm text-[#141414] outline-none transition-colors placeholder:text-ink-soft focus:border-[#141414]";
const LABEL = "flim-nav block text-ink-soft";
const POPUP =
  "fixed left-1/2 top-1/2 max-h-[90vh] w-[min(520px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-5 outline-none";
const POPUP_LARGE =
  "fixed left-1/2 top-1/2 max-h-[92vh] w-[min(1120px,96vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-[16px] border border-[#d9d9d9] bg-[#f5f5f5] p-4 outline-none";
const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sab"];

/** Converte a tarefa do objetivo no formato que o editor de notas entende. */
function comoTask(objetivo: Objetivo, tarefa: TarefaObjetivo): Task {
  return {
    id: tarefa.id,
    titulo: tarefa.titulo,
    column: tarefa.feito ? "done" : tarefa.semana ? "doing" : "todo",
    position: 0,
    day_label: tarefa.day_label ?? null,
    semana: tarefa.semana,
    note_md: tarefa.note_md ?? "",
    habit_id: null,
    categoria: tarefa.categoria,
    objetivo_id: objetivo.id,
    contribuicao: tarefa.contribuicao,
    done_at: tarefa.done_at,
    created_at: "",
    updated_at: "",
  };
}

function quandoDaTarefa(tarefa: TarefaObjetivo): string {
  const dia = dataDaTarefa(tarefa);
  if (dia) return `${tarefa.day_label} · ${dataCurta(dia)}`;
  if (tarefa.semana) return "na semana, sem dia";
  return "sem data";
}

function dicaDaProxima(tarefa: TarefaObjetivo): string {
  const dia = dataDaTarefa(tarefa);
  if (!dia) return "Está sem data. Alocar hoje coloca no dia de hoje; o bloco você escolhe no Hoje.";
  if (dia === HOJE_ISO) return "Já está no dia de hoje. Concluir aqui move o caminho.";
  return `Planejada para ${dataCurta(dia)}. Concluir aqui move o caminho.`;
}

function Stat({
  label,
  value,
  sub,
  tone = "ink",
}: {
  label: string;
  value: string;
  sub: string;
  tone?: "ink" | "sage" | "ember" | "soft";
}) {
  const dot =
    tone === "sage"
      ? "bg-sage"
      : tone === "ember"
        ? "bg-[#ff8400]"
        : tone === "ink"
          ? "bg-[#141414]"
          : "bg-[#d9d9d9]";
  return (
    <div className="rounded-[12px] border border-[#d9d9d9] bg-[#ffffff] p-3">
      <div className="flex items-center gap-1.5">
        <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
        <p className="flim-nav text-ink-soft">{label}</p>
      </div>
      <p className="mt-1 text-2xl font-bold leading-none tabular-nums text-[#141414]">{value}</p>
      <p className="mt-1 text-[12px] text-ink-soft">{sub}</p>
    </div>
  );
}

/** Objetivo sem marcos: cai para a lista de tarefas e convida a quebrar o plano. */
function SemMarcos({
  objetivo,
  onNovoMarco,
  onToggleTarefa,
  onAddTarefa,
  onVerNota,
}: {
  objetivo: Objetivo;
  onNovoMarco: () => void;
  onToggleTarefa: (tarefaId: string, feito: boolean) => Promise<void>;
  onAddTarefa: (titulo: string) => Promise<void>;
  onVerNota: (tarefa: TarefaObjetivo) => void;
}) {
  const [titulo, setTitulo] = useState("");
  const [adicionando, setAdicionando] = useState(false);
  const abertas = objetivo.tarefas.filter((t) => !t.feito);
  const feitas = objetivo.tarefas.filter((t) => t.feito);

  async function adicionar() {
    const t = titulo.trim();
    if (!t || adicionando) return;
    setAdicionando(true);
    await onAddTarefa(t);
    setAdicionando(false);
    setTitulo("");
  }

  return (
    <div className="space-y-3">
      <section className={`${CARD} border-l-[3px] border-l-[#fecc33]`}>
        <p className="text-sm font-bold text-[#141414]">
          Um objetivo longo precisa de partes pequenas.
        </p>
        <p className="mt-1 max-w-[70ch] text-[12px] text-ink-soft">
          Marcos são essas partes: cada um com suas tarefas e sua página. Enquanto não existirem, este
          objetivo fica como uma lista simples — funcional, mas sem caminho.
        </p>
        <button type="button" onClick={onNovoMarco} className={`${BTN_PRIMARY} mt-3`}>
          <Plus size={12} aria-hidden="true" />
          Criar o primeiro marco
        </button>
      </section>

      <section className={`${CARD} flex flex-col`} aria-labelledby="tarefas-objetivo">
        <div className="flex flex-wrap items-center gap-2 border-b border-[#e9e9e9] pb-2">
          <h2 id="tarefas-objetivo" className="flim-nav font-bold text-[#141414]">
            Tarefas do objetivo
          </h2>
          <span className="text-[11px] text-ink-soft">
            {abertas.length} em aberto · {feitas.length} concluídas
          </span>
        </div>
        {objetivo.tarefas.length === 0 ? (
          <p className="mt-2 rounded-[8px] border border-dashed border-[#d9d9d9] px-3 py-3 text-[12px] text-ink-soft">
            Nenhuma tarefa ainda. Elas entram sem data e são planejadas no mês.
          </p>
        ) : (
          <div className="plano-scroll mt-2 max-h-[260px] overflow-y-auto pr-1">
            <ul className="space-y-1">
              {[...abertas, ...feitas].map((tarefa) => (
                <TarefaRow
                  key={tarefa.id}
                  tarefa={tarefa}
                  onToggle={() => void onToggleTarefa(tarefa.id, !tarefa.feito)}
                  onVerNota={() => onVerNota(tarefa)}
                />
              ))}
            </ul>
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void adicionar();
          }}
          className="mt-2 flex gap-1.5"
        >
          <input
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            placeholder="Nova tarefa (entra sem data)"
            aria-label="Nova tarefa do objetivo"
            className={INPUT}
          />
          <button type="submit" disabled={!titulo.trim() || adicionando} className={BTN_GHOST}>
            <Plus size={12} aria-hidden="true" />
            Add
          </button>
        </form>
      </section>
    </div>
  );
}

function NovoMarcoDialog({
  open,
  onClose,
  onSalvar,
}: {
  open: boolean;
  onClose: () => void;
  onSalvar: (dados: DadosMarco) => Promise<string | null>;
}) {
  const [titulo, setTitulo] = useState("");
  const [tipo, setTipo] = useState<"essencial" | "desejavel">("essencial");
  const [alvo, setAlvo] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  function limpar() {
    setTitulo("");
    setTipo("essencial");
    setAlvo("");
    setErro("");
    setSalvando(false);
  }

  async function salvar() {
    if (!titulo.trim() || salvando) return;
    setSalvando(true);
    const problema = await onSalvar({ titulo: titulo.trim(), tipo, alvo: alvo.trim() });
    setSalvando(false);
    if (problema) setErro(problema);
    else {
      limpar();
      onClose();
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(aberto) => {
        if (!aberto) {
          limpar();
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
        <Dialog.Popup className={POPUP}>
          <Dialog.Title className="text-base font-bold text-[#141414]">Novo marco</Dialog.Title>
          <Dialog.Description className="mb-4 text-sm text-ink-soft">
            Um marco é uma parte do objetivo. Essencial fecha o objetivo; desejável é bônus.
          </Dialog.Description>

          <div className="space-y-3">
            <label className="block">
              <span className={LABEL}>TÍTULO</span>
              <input
                autoFocus
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ex: Passaporte emitido"
                className={`${INPUT} mt-1`}
              />
            </label>
            <div>
              <span className={LABEL}>TIPO</span>
              <div className="mt-1 flex gap-1.5" role="group" aria-label="Tipo do marco">
                {(["essencial", "desejavel"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTipo(t)}
                    aria-pressed={tipo === t}
                    className={`rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors ${FOCUS} ${
                      tipo === t
                        ? "border-[#141414] bg-[#141414] text-[#ffffff]"
                        : "border-[#d9d9d9] bg-[#ffffff] text-[#141414] hover:border-[#141414]"
                    }`}
                  >
                    {t === "essencial" ? "Essencial" : "Desejável"}
                  </button>
                ))}
              </div>
            </div>
            <label className="block">
              <span className={LABEL}>ALVO (LIVRE, OPCIONAL)</span>
              <input
                value={alvo}
                onChange={(e) => setAlvo(e.target.value)}
                placeholder="antes do edital, 2027-01…"
                className={`${INPUT} mt-1`}
              />
            </label>
            {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
          </div>

          <div className="mt-4 flex items-center justify-end gap-2">
            <Dialog.Close className={BTN_GHOST}>Cancelar</Dialog.Close>
            <button type="button" onClick={() => void salvar()} disabled={!titulo.trim() || salvando} className={BTN_PRIMARY}>
              <Check size={12} strokeWidth={3} aria-hidden="true" />
              Criar marco
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default function ObjetivoDetalhe({
  objetivo,
  objetivos,
  cats,
  onVoltar,
  onAbrir,
  onEditar,
  onExcluir,
  onAtualizado,
  onConcluido,
  onChanged,
}: {
  objetivo: Objetivo;
  objetivos: Objetivo[];
  cats: Category[];
  onVoltar: () => void;
  onAbrir: (id: string) => void;
  onEditar: () => void;
  onExcluir: () => void;
  onAtualizado: (objetivo: Objetivo) => void;
  onConcluido?: (objetivo: Objetivo) => void;
  onChanged?: () => void;
}) {
  const [erro, setErro] = useState("");
  const [marcoSelecionado, setMarcoSelecionado] = useState<string | null>(
    objetivo.marcos.find((m) => m.status !== "concluido")?.id ?? objetivo.marcos[0]?.id ?? null,
  );
  const [novoMarco, setNovoMarco] = useState(false);
  const [notaAberta, setNotaAberta] = useState<{
    tarefa: TarefaObjetivo;
    marco: MarcoObjetivo | null;
  } | null>(null);
  const [resultadoAberto, setResultadoAberto] = useState(false);
  const [concluindoObjetivo, setConcluindoObjetivo] = useState(false);
  const [pausando, setPausando] = useState(false);
  const [cofreAberto, setCofreAberto] = useState(false);
  const [marcoCofre, setMarcoCofre] = useState<string | null>(null);
  const [planoAberto, setPlanoAberto] = useState(false);
  const [mes, setMes] = useState(MES_ATUAL);

  const marcos = objetivo.marcos;
  const marcosOrdenados = marcosEmOrdem(marcos);
  const marcoAtivo =
    marcos.find((m) => m.id === marcoSelecionado) ?? marcosOrdenados[0] ?? null;
  const essenciais = marcos.filter((m) => m.tipo === "essencial");
  const essenciaisFeitos = essenciais.filter((m) => m.status === "concluido").length;
  const abertas = objetivo.tarefas.filter((t) => !t.feito);
  const concluidas = objetivo.tarefas.filter((t) => t.feito);
  const metrica = metricaPrincipal(objetivo);
  const semana = semanaAtual();
  const progresso = progressoDoCaminho(objetivo);
  const proxima = proximaTarefa(objetivo);
  const marcoDaProxima = proxima?.marco_id
    ? marcos.find((m) => m.id === proxima.marco_id) ?? null
    : null;
  const proximoMarco = marcosOrdenados.find((m) => m.status !== "concluido") ?? null;
  const tarefasSemana = tarefasDaSemana(objetivo, semana);
  const feitasNaSemana = tarefasSemana.filter((t) => t.feito).length;
  const semData = objetivo.tarefas.filter((t) => !t.feito && !dataDaTarefa(t)).length;
  const nivelFoco = focoNaSemana(objetivo, semana);
  const itensDoMes: ItemCalendario[] = objetivo.tarefas.map((tarefa) => ({ tarefa, objetivo }));
  const dependencias = objetivo.dependeDe
    .map((id) => objetivos.find((o) => o.id === id))
    .filter((o): o is Objetivo => Boolean(o));
  const dependentes = objetivos.filter(
    (o) => o.id !== objetivo.id && o.dependeDe.includes(objetivo.id),
  );
  const metaTexto =
    objetivo.unidadeContribuicao && objetivo.metaContribuicaoPeriodo > 0
      ? `${fmtValor(objetivo.metaContribuicaoPeriodo, objetivo.unidadeContribuicao)} por ${rotuloPeriodo(
          objetivo.granularidade,
        )}`
      : rotuloGranularidade(objetivo.granularidade);

  async function rodar(acao: () => Promise<Objetivo>, recarregarQuadro = false): Promise<string | null> {
    try {
      onAtualizado(await acao());
      setErro("");
      if (recarregarQuadro) onChanged?.();
      return null;
    } catch (e) {
      const problema = mensagemErro(e);
      setErro(problema);
      return problema;
    }
  }

  async function recarregar() {
    await rodar(() => api.getObjetivo(objetivo.id));
  }

  function abrirNoCofre(marcoId: string) {
    setMarcoCofre(marcoId);
    setMarcoSelecionado(marcoId);
    setCofreAberto(true);
  }

  function abrirNota(tarefa: TarefaObjetivo, marco: MarcoObjetivo | null = null) {
    setNotaAberta({ tarefa, marco });
  }

  async function alternarTarefa(_marcoId: string, tarefaId: string, feito: boolean) {
    await rodar(() => api.alternarTarefaObjetivo(objetivo.id, tarefaId, feito), true);
  }

  async function adicionarTarefa(marcoId: string, titulo: string) {
    await rodar(
      () =>
        api.addTarefaObjetivo(objetivo.id, {
          titulo,
          categoria: objetivo.categoria,
          data: null,
          contribuicao: null,
          marco_id: marcoId || null,
        }),
      true,
    );
  }

  async function moverTarefa(tarefaId: string, marcoId: string) {
    await rodar(() => api.setTarefaMarco(objetivo.id, tarefaId, marcoId), true);
  }

  async function salvarMarco(marcoId: string | null, dados: Partial<DadosMarco>): Promise<string | null> {
    if (marcoId) return rodar(() => api.updateMarco(objetivo.id, marcoId, dados));
    return rodar(() =>
      api.createMarco(objetivo.id, {
        titulo: dados.titulo ?? "",
        tipo: dados.tipo ?? "essencial",
        alvo: dados.alvo ?? "",
      }),
    );
  }

  async function excluirMarco(marcoId: string) {
    await rodar(() => api.deleteMarco(objetivo.id, marcoId));
    if (marcoSelecionado === marcoId) setMarcoSelecionado(null);
    if (marcoCofre === marcoId) setMarcoCofre(null);
  }

  /** Arrastar no mês define o dia e a semana daquele dia, inclusive em outro mês. */
  async function moverNoMes(item: ItemCalendario, data: string | null) {
    await rodar(async () => {
      if (!data) {
        await api.placeTask(item.tarefa.id, "backlog", 999);
      } else {
        const dia = parseISO(data);
        const segunda = startOfWeek(dia, { weekStartsOn: 1 });
        await api.placeTask(item.tarefa.id, DIAS[dia.getDay()], 999, format(segunda, "yyyy-MM-dd"));
      }
      return api.getObjetivo(objetivo.id);
    }, true);
  }

  async function alocarHoje(tarefa: TarefaObjetivo) {
    await rodar(async () => {
      await api.placeTask(tarefa.id, DIAS[new Date().getDay()], 999);
      return api.getObjetivo(objetivo.id);
    }, true);
  }

  function irParaMes() {
    const alvo = document.getElementById("mes-do-objetivo");
    if (!alvo) return;
    const reduzir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    alvo.scrollIntoView({ behavior: reduzir ? "auto" : "smooth", block: "start" });
  }

  const cofreId = marcoCofre ?? marcoAtivo?.id ?? null;

  return (
    <div className="flex h-full flex-col">
      {erro && (
        <p role="alert" className="border-b border-[#d9d9d9] bg-[#ffffff] px-4 py-2 text-sm text-red-700">
          {erro}
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto w-full max-w-[1100px] space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onVoltar}
              className={`inline-flex items-center gap-1 text-[12px] font-semibold text-ink-soft hover:text-[#141414] ${FOCUS}`}
            >
              <ArrowLeft size={13} aria-hidden="true" />
              Todos os objetivos
            </button>

            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={onEditar} className={BTN_GHOST}>
                <Pencil size={13} aria-hidden="true" />
                Editar
              </button>
              {objetivo.status === "ativo" ? (
                <button type="button" onClick={() => setPausando(true)} className={BTN_GHOST}>
                  <Pause size={13} aria-hidden="true" />
                  Pausar
                </button>
              ) : objetivo.status === "pausado" || objetivo.status === "agendado" ? (
                <>
                  <button
                    type="button"
                    onClick={() => void rodar(() => api.setObjetivoStatus(objetivo.id, "ativo"), true)}
                    className={BTN_GHOST}
                  >
                    <Play size={13} aria-hidden="true" />
                    Retomar agora
                  </button>
                  <button type="button" onClick={() => setPausando(true)} className={BTN_GHOST}>
                    <CalendarClock size={13} aria-hidden="true" />
                    {objetivo.status === "agendado" ? "Editar retorno" : "Agendar retorno"}
                  </button>
                </>
              ) : null}
              {objetivo.status === "concluido" ? (
                <button
                  type="button"
                  onClick={() => void rodar(() => api.reabrirObjetivo(objetivo.id), true)}
                  className={BTN_GHOST}
                >
                  Reabrir objetivo
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConcluindoObjetivo(true)}
                  className={BTN_SAGE}
                >
                  <Check size={13} strokeWidth={3} aria-hidden="true" />
                  Concluir
                </button>
              )}
              <button
                type="button"
                onClick={onExcluir}
                aria-label="Excluir objetivo"
                title="Excluir objetivo"
                className={`flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#d9d9d9] text-ink-soft transition-colors hover:border-red-700 hover:text-red-700 ${FOCUS}`}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          </div>

          <header className={CARD}>
            <div className="flex flex-wrap items-center gap-2">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: categoryColor(objetivo.categoria, cats) }}
              />
              <p className="flim-nav text-ink-soft">{categoryLabel(objetivo.categoria, cats)}</p>
              <ObjetivoStatusPill status={objetivo.status} retomarEm={objetivo.retomarEm} />
              <ObjetivoRitmoPill objetivo={objetivo} />
            </div>

            <h1 className="mt-1.5 text-[28px] font-bold leading-tight text-[#141414]">
              {objetivo.titulo}
            </h1>
            {objetivo.descricao && (
              <p className="mt-1 max-w-[75ch] text-sm text-ink-soft">{objetivo.descricao}</p>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-soft">
              <span className="rounded-full border border-[#d9d9d9] bg-[#f5f5f5] px-2 py-0.5">
                {metaTexto}
              </span>
              <span className="rounded-full border border-[#d9d9d9] bg-[#f5f5f5] px-2 py-0.5">
                {nivelFoco
                  ? `Foco ${rotuloFoco(nivelFoco).toLowerCase()} esta semana`
                  : "Sem foco esta semana"}
              </span>
              {essenciais.length > 0 && (
                <span className="rounded-full border border-[#d9d9d9] bg-[#f5f5f5] px-2 py-0.5">
                  {essenciais.length} {essenciais.length === 1 ? "marco essencial" : "marcos essenciais"}
                </span>
              )}
              {objetivo.ancora && (
                <span className="rounded-full border border-[#141414] bg-[#141414] px-2 py-0.5 text-[#ffffff]">
                  alvo {rotuloMesAno(objetivo.ancora)}
                </span>
              )}
              <span>atualizado em {dataCurta(objetivo.atualizadoEm)}</span>
            </div>

            {(dependencias.length > 0 || dependentes.length > 0) && (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                {dependencias.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="flim-nav inline-flex items-center gap-1 text-ink-soft">
                      <Link2 size={11} aria-hidden="true" />
                      Depende de
                    </span>
                    {dependencias.map((dep) => (
                      <button
                        key={dep.id}
                        type="button"
                        onClick={() => onAbrir(dep.id)}
                        title={
                          dep.status === "concluido"
                            ? "Pré-requisito concluído"
                            : "Pré-requisito em aberto — aviso, não bloqueio"
                        }
                        className={`inline-flex items-center gap-1 rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-2 py-0.5 text-[12px] text-[#141414] transition-colors hover:border-[#141414] ${FOCUS}`}
                      >
                        {dep.titulo}
                        <span
                          className={`font-semibold ${
                            dep.status === "concluido" ? "text-sage" : "text-[#ff8400]"
                          }`}
                        >
                          {rotuloStatus(dep.status).toLowerCase()}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {dependentes.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="flim-nav inline-flex items-center gap-1 text-ink-soft">
                      <Link2 size={11} aria-hidden="true" />
                      Pré-requisito de
                    </span>
                    {dependentes.map((dep) => (
                      <button
                        key={dep.id}
                        type="button"
                        onClick={() => onAbrir(dep.id)}
                        className={`rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-2 py-0.5 text-[12px] text-[#141414] transition-colors hover:border-[#141414] ${FOCUS}`}
                      >
                        {dep.titulo}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {objetivo.conclusao && (
              <div className="mt-3 rounded-[8px] border border-sage bg-sage/10 px-3 py-2">
                <p className="text-[12px] font-semibold text-[#141414]">
                  Concluído em {dataCurta(objetivo.conclusao.data)}
                </p>
                {objetivo.conclusao.nota && (
                  <p className="mt-0.5 text-[12px] text-ink-soft">{objetivo.conclusao.nota}</p>
                )}
              </div>
            )}
          </header>

          <section className={`${CARD} border-l-[3px] border-l-[#141414]`}>
            <p className="flim-nav text-ink-soft">Por que isso importa</p>
            {objetivo.motivo.trim() ? (
              <p className="mt-1 max-w-[82ch] text-[15px] font-semibold leading-snug text-[#141414]">
                {objetivo.motivo}
              </p>
            ) : (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <p className="text-[13px] text-ink-soft">
                  Ainda sem motivo. Escreva a razão que sustenta este objetivo quando a semana ficar
                  cheia.
                </p>
                <button type="button" onClick={onEditar} className={BTN_LINK}>
                  Escrever o porquê
                </button>
              </div>
            )}
          </section>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-soft">
            <span className="inline-flex items-center gap-2 whitespace-nowrap">
              <span aria-hidden="true" className="inline-block h-1 w-[140px] overflow-hidden rounded-full bg-[#e9e9e9]">
                <span
                  className="block h-full rounded-full bg-sage"
                  style={{ width: `${Math.max(2, Math.min(100, progresso.pct))}%` }}
                />
              </span>
              <span>
                <b className="font-bold text-[#141414]">
                  {progresso.feitos} de {progresso.total}
                </b>{" "}
                {essenciais.length > 0 ? "essenciais" : "tarefas"}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="min-w-0 truncate">
              {proximoMarco ? (
                <>
                  Próximo marco: <b className="font-semibold text-[#141414]">{proximoMarco.titulo}</b>
                </>
              ) : marcos.length > 0 ? (
                "Caminho concluído"
              ) : (
                "Sem marcos ainda"
              )}
            </span>
            {objetivo.prioridade > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>fila #{objetivo.prioridade}</span>
              </>
            )}
          </div>

          <section className="space-y-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 className="text-base font-bold text-[#141414]">Agora</h2>
              <span className="text-[12px] text-ink-soft">O que merece sua energia nesta semana.</span>
            </div>

            <div className="grid items-stretch gap-2.5 lg:grid-cols-2">
              <section className={`${CARD} flex flex-col`}>
                <p className="flim-nav text-ink-soft">Próximo passo</p>
                {proxima ? (
                  <>
                    <h3 className="mt-1 text-[17px] font-bold leading-snug text-[#141414]">
                      {proxima.titulo}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-soft">
                      <span>{quandoDaTarefa(proxima)}</span>
                      {marcoDaProxima && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="min-w-0 truncate">{marcoDaProxima.titulo}</span>
                        </>
                      )}
                      {proxima.contribuicao != null && objetivo.unidadeContribuicao && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{fmtValor(proxima.contribuicao, objetivo.unidadeContribuicao)}</span>
                        </>
                      )}
                    </div>
                    <p className="mt-2 max-w-[70ch] text-[12px] leading-snug text-ink-soft">
                      {dicaDaProxima(proxima)}
                    </p>
                    <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
                      <button type="button" onClick={() => void alocarHoje(proxima)} className={BTN_PRIMARY}>
                        <Play size={12} aria-hidden="true" />
                        Alocar hoje
                      </button>
                      <button
                        type="button"
                        onClick={() => abrirNota(proxima, marcoDaProxima)}
                        className={BTN_GHOST}
                      >
                        <NotebookPen size={12} aria-hidden="true" />
                        Ver tarefa
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-1 flex-col">
                    <p className="mt-1 text-sm font-bold text-[#141414]">Nada em aberto.</p>
                    <p className="mt-1 max-w-[65ch] text-[12px] text-ink-soft">
                      O caminho está concluído. Se o ciclo fechou, conclua o objetivo; se ainda falta
                      algo, crie uma tarefa no Caminho.
                    </p>
                    {objetivo.status !== "concluido" && (
                      <div className="mt-auto pt-3">
                        <button type="button" onClick={() => setConcluindoObjetivo(true)} className={BTN_SAGE}>
                          <Check size={12} strokeWidth={3} aria-hidden="true" />
                          Concluir objetivo
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>

              <section className={`${CARD} flex flex-col`}>
                <div className="flex flex-wrap items-baseline gap-2">
                  <p className="flim-nav text-ink-soft">
                    Esta semana · {tarefasSemana.length}{" "}
                    {tarefasSemana.length === 1 ? "tarefa" : "tarefas"}
                  </p>
                  <span className="ml-auto text-[11px] text-ink-soft">
                    {feitasNaSemana}/{tarefasSemana.length} feitas
                  </span>
                </div>
                {tarefasSemana.length === 0 ? (
                  <p className="mt-2 rounded-[8px] border border-dashed border-[#d9d9d9] px-3 py-3 text-[12px] text-ink-soft">
                    Nenhuma tarefa planejada para esta semana. O mês abaixo é onde você decide os dias.
                  </p>
                ) : (
                  <ul className="plano-scroll mt-1.5 max-h-[248px] space-y-1 overflow-y-auto pr-1">
                    {tarefasSemana.slice(0, 8).map((tarefa) => (
                      <TarefaRow
                        key={tarefa.id}
                        tarefa={tarefa}
                        onToggle={() => void alternarTarefa(tarefa.marco_id ?? "", tarefa.id, !tarefa.feito)}
                        onVerNota={() =>
                          abrirNota(
                            tarefa,
                            marcos.find((m) => m.id === tarefa.marco_id) ?? null,
                          )
                        }
                      />
                    ))}
                  </ul>
                )}
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-2 text-[11px] text-ink-soft">
                  <span>{semData} sem data</span>
                  <button type="button" onClick={irParaMes} className={`ml-auto ${BTN_LINK}`}>
                    Planejar no mês →
                  </button>
                </div>
              </section>
            </div>
          </section>

          <section className="space-y-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 className="text-base font-bold text-[#141414]">Caminho</h2>
              <span className="text-[12px] text-ink-soft">
                {marcos.length} {marcos.length === 1 ? "marco" : "marcos"} ·{" "}
                {essenciaisFeitos} de {essenciais.length} essenciais · pré-requisito é aviso, não
                bloqueio.
              </span>
              <button
                type="button"
                onClick={() => setPlanoAberto(true)}
                className={`ml-auto ${BTN_GHOST}`}
              >
                Editar plano
              </button>
            </div>

            {marcos.length === 0 ? (
              <SemMarcos
                objetivo={objetivo}
                onNovoMarco={() => setNovoMarco(true)}
                onToggleTarefa={(id, feito) => alternarTarefa("", id, feito)}
                onAddTarefa={(titulo) => adicionarTarefa("", titulo)}
                onVerNota={(tarefa) => abrirNota(tarefa)}
              />
            ) : (
              <>
                <ObjetivoFluxo
                  marcos={marcosOrdenados}
                  selecionado={marcoAtivo?.id ?? null}
                  onSelecionar={setMarcoSelecionado}
                  onAbrir={(id) => abrirNoCofre(id)}
                />

                {marcoAtivo && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="flim-nav font-bold text-[#141414]">Marco selecionado</h3>
                      <span className="text-[12px] text-ink-soft">
                        tarefas, ligações e conclusão deste marco
                      </span>
                      <button
                        type="button"
                        onClick={() => abrirNoCofre(marcoAtivo.id)}
                        className={`ml-auto ${BTN_GHOST}`}
                      >
                        <BookOpen size={12} aria-hidden="true" />
                        Página e documentos
                      </button>
                    </div>
                    <ObjetivoPlano
                      objetivo={objetivo}
                      onNovoMarco={() => setNovoMarco(true)}
                      onToggleTarefa={alternarTarefa}
                      onAddTarefa={adicionarTarefa}
                      onMoverTarefa={moverTarefa}
                      onSalvarMarco={salvarMarco}
                      onExcluirMarco={excluirMarco}
                      onConcluirMarco={(id, dados) =>
                        rodar(() => api.concluirMarco(objetivo.id, id, dados))
                      }
                      onReabrirMarco={(id) => rodar(() => api.reabrirMarco(objetivo.id, id))}
                      onVerNota={(tarefa, marco) => abrirNota(tarefa, marco)}
                      onAbrirNoCofre={abrirNoCofre}
                      somenteMarco={marcoAtivo.id}
                    />
                  </div>
                )}
              </>
            )}
          </section>

          <section id="mes-do-objetivo" className="scroll-mt-4 space-y-1">
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 className="text-base font-bold text-[#141414]">Este mês</h2>
              <span className="text-[12px] text-ink-soft">
                Arraste as tarefas para os dias. O mês-alvo é uma referência, não um prazo que bloqueia.
              </span>
              {objetivo.ancora && (
                <span className="ml-auto rounded-full border border-[#141414] bg-[#141414] px-2 py-0.5 flim-nav text-[#ffffff]">
                  alvo · {rotuloMesAno(objetivo.ancora)}
                </span>
              )}
            </div>

            <ObjetivoCalendarioMes
              mes={mes}
              onMes={setMes}
              itens={itensDoMes}
              cats={cats}
              onMover={(item, data) => void moverNoMes(item, data)}
              onAbrir={(item) =>
                abrirNota(
                  item.tarefa,
                  marcos.find((m) => m.id === item.tarefa.marco_id) ?? null,
                )
              }
              compacto
              legenda={
                <span className="inline-flex items-center gap-1">
                  <i
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: categoryColor(objetivo.categoria, cats) }}
                  />
                  Só este objetivo
                </span>
              }
            />

            <FechamentoDoMes
              ym={objetivo.ancora}
              onConcluir={() => setConcluindoObjetivo(true)}
              concluido={objetivo.status === "concluido"}
            />
          </section>

          <details className="group overflow-hidden rounded-[16px] border border-[#d9d9d9] bg-[#ffffff]">
            <summary
              className={`flex cursor-pointer list-none flex-wrap items-center gap-2 px-4 py-3 text-[13px] text-ink-soft transition-colors hover:text-[#141414] ${FOCUS}`}
            >
              <ChevronRight size={12} aria-hidden="true" className="transition-transform group-open:rotate-90" />
              <span className="font-bold text-[#141414]">Números</span>
              <span className="flim-nav text-ink-soft">acompanhamento opcional</span>
              <span className="ml-auto flim-nav text-ink-soft">
                <span className="group-open:hidden">recolhido</span>
                <span className="hidden group-open:inline">aberto</span>
              </span>
            </summary>

            <div className="space-y-3 border-t border-[#d9d9d9] p-4">
              <p className="max-w-[75ch] text-[12px] text-ink-soft">
                O plano funciona só com marcos e tarefas. Quando fizer sentido medir horas, dinheiro ou
                uma nota, os números ficam aqui — abaixo do caminho, não no lugar dele.
              </p>

              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                <Stat
                  label="Contribuição"
                  value={
                    objetivo.unidadeContribuicao
                      ? fmtValor(contribuicaoTotal(objetivo), objetivo.unidadeContribuicao)
                      : String(concluidas.length)
                  }
                  sub={
                    objetivo.metaContribuicaoTotal > 0
                      ? `de ${fmtValor(objetivo.metaContribuicaoTotal, objetivo.unidadeContribuicao)}`
                      : objetivo.unidadeContribuicao
                        ? "acumulado no objetivo"
                        : "tarefas concluídas"
                  }
                />
                <Stat
                  label={rotuloJanelaAtual(objetivo)}
                  value={
                    objetivo.unidadeContribuicao
                      ? fmtValor(contribuicaoNoPeriodoAtual(objetivo), objetivo.unidadeContribuicao)
                      : String(concluidas.length)
                  }
                  sub={
                    objetivo.metaContribuicaoPeriodo > 0
                      ? `meta ${fmtValor(metaDaJanelaAtual(objetivo), objetivo.unidadeContribuicao)}`
                      : "sem meta no período"
                  }
                  tone={objetivo.metaContribuicaoPeriodo > 0 ? "sage" : "soft"}
                />
                <Stat
                  label="Resultados"
                  value={String(objetivo.resultados.length)}
                  sub={`em ${objetivo.metricas.length} métricas`}
                />
                <Stat
                  label="Tarefas"
                  value={`${concluidas.length}/${objetivo.tarefas.length}`}
                  sub={`${abertas.length} em aberto`}
                />
              </div>

              <section className={`${CARD} p-4`}>
                <div className="mb-2 flex flex-wrap items-baseline gap-2">
                  <h3 className="flim-nav font-bold text-[#141414]">Evolução</h3>
                  <span className="text-[12px] text-ink-soft">
                    {objetivo.unidadeContribuicao
                      ? `em ${objetivo.unidadeContribuicao}`
                      : "por tarefa concluída"}
                  </span>
                </div>
                <div className="h-[200px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={dadosDoGrafico(objetivo)}
                      margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid stroke="#d9d9d9" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="rotulo" tick={{ fill: INK_SOFT, fontSize: 11 }} />
                      <YAxis width={32} tick={{ fill: INK_SOFT, fontSize: 11 }} />
                      <Tooltip />
                      <Line
                        type="monotone"
                        dataKey="valor"
                        name="contribuição"
                        stroke={SAGE}
                        strokeWidth={3}
                        dot={{ r: 3, fill: "#ffffff", stroke: SAGE, strokeWidth: 2 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <section className={`${CARD} p-4`}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="flim-nav font-bold text-[#141414]">Métricas de resultado</h3>
                  <span className="text-[12px] text-ink-soft">opcionais</span>
                  {objetivo.metricas.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setResultadoAberto(true)}
                      className={`ml-auto ${BTN_GHOST}`}
                    >
                      <Plus size={12} aria-hidden="true" />
                      Registrar resultado
                    </button>
                  )}
                </div>
                {objetivo.metricas.length === 0 ? (
                  <p className="mt-2 text-[12px] text-ink-soft">
                    Nenhuma métrica neste objetivo. Edite o objetivo para medir uma nota, um valor ou
                    uma quantidade.
                  </p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {metricasOrdenadas(objetivo).map((m) => {
                      const ultimo = resultadoMaisRecente(objetivo, m.id);
                      const pct = ultimo ? progressoPct(ultimo.valor, m.alvo) : 0;
                      return (
                        <div key={m.id}>
                          <div className="flex items-baseline justify-between gap-2 text-[12px]">
                            <span className="text-ink-soft">{m.nome}</span>
                            <span className="font-bold tabular-nums text-[#141414]">
                              {ultimo ? fmtValor(ultimo.valor, m.unidade) : "sem resultado"}
                              <span className="font-normal text-ink-soft">
                                {" "}
                                de {fmtValor(m.alvo, m.unidade)}
                              </span>
                            </span>
                          </div>
                          <div className="mt-1">
                            <Barra pct={pct} label={`${m.nome}: ${pct}% da meta`} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className={`${CARD} p-4`}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="flim-nav font-bold text-[#141414]">Últimos resultados</h3>
                  <span className="text-[12px] text-ink-soft">o que já foi medido</span>
                </div>
                {objetivo.resultados.length === 0 ? (
                  <p className="mt-2 rounded-[8px] border border-dashed border-[#d9d9d9] px-3 py-3 text-[12px] text-ink-soft">
                    Nenhum resultado registrado ainda. Registrar é opcional: o plano anda sem números.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-[#e9e9e9]">
                    {[...objetivo.resultados]
                      .sort((a, b) => b.data.localeCompare(a.data))
                      .slice(0, 8)
                      .map((r) => {
                        const metricaDoResultado = objetivo.metricas.find((m) => m.id === r.metrica_id);
                        return (
                          <li key={r.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-2">
                            <span className="text-[12px] tabular-nums text-ink-soft">
                              {dataCurta(r.data)}
                            </span>
                            <span className="text-sm font-semibold text-[#141414]">
                              {metricaDoResultado ? `${metricaDoResultado.nome}: ` : ""}
                              {fmtValor(r.valor, metricaDoResultado?.unidade ?? "")}
                            </span>
                            {r.rotulo && <span className="text-[12px] text-ink-soft">{r.rotulo}</span>}
                            {r.nota && (
                              <span className="w-full text-[12px] text-ink-soft">{r.nota}</span>
                            )}
                          </li>
                        );
                      })}
                  </ul>
                )}
              </section>

              {objetivo.historico.length > 0 && (
                <details className="rounded-[8px] border border-[#e9e9e9] bg-[#f5f5f5]">
                  <summary
                    className={`flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-[12px] font-semibold text-ink-soft transition-colors hover:text-[#141414] ${FOCUS}`}
                  >
                    <History size={11} aria-hidden="true" />
                    Histórico da fila · {objetivo.historico.length}
                  </summary>
                  <ul className="divide-y divide-[#d9d9d9] border-t border-[#d9d9d9]">
                    {objetivo.historico.map((h) => (
                      <li key={h.id} className="px-3 py-2">
                        <p className="text-[12px] text-[#141414]">
                          <span className="tabular-nums text-ink-soft">{dataCurta(h.createdAt)}</span>
                          {" · "}
                          {h.resumo}
                        </p>
                        {h.nota && <p className="mt-0.5 text-[12px] text-ink-soft">“{h.nota}”</p>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </details>

          <p className="flex items-center gap-1 text-[11px] text-ink-soft">
            <NotebookPen size={11} aria-hidden="true" />
            A nota da tarefa é o rascunho; a página do marco é o que fica.
          </p>
        </div>
      </div>

      <NovoMarcoDialog
        open={novoMarco}
        onClose={() => setNovoMarco(false)}
        onSalvar={(dados) => salvarMarco(null, dados)}
      />

      <Dialog.Root
        open={planoAberto}
        onOpenChange={(aberto) => {
          if (!aberto) setPlanoAberto(false);
        }}
      >
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
          <Dialog.Popup className={POPUP_LARGE}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Dialog.Title className="text-base font-bold text-[#141414]">
                Plano completo
              </Dialog.Title>
              <Dialog.Close className={`ml-auto ${BTN_GHOST}`}>Fechar</Dialog.Close>
            </div>
            <Dialog.Description className="mb-3 text-[12px] text-ink-soft">
              Edite marcos, tarefas e ligações. Tarefas nascem sem data; o dia entra no calendário do
              mês.
            </Dialog.Description>
            <ObjetivoPlano
              objetivo={objetivo}
              onNovoMarco={() => {
                setPlanoAberto(false);
                setNovoMarco(true);
              }}
              onToggleTarefa={alternarTarefa}
              onAddTarefa={adicionarTarefa}
              onMoverTarefa={moverTarefa}
              onSalvarMarco={salvarMarco}
              onExcluirMarco={excluirMarco}
              onConcluirMarco={(id, dados) => rodar(() => api.concluirMarco(objetivo.id, id, dados))}
              onReabrirMarco={(id) => rodar(() => api.reabrirMarco(objetivo.id, id))}
              onVerNota={(tarefa, marco) => abrirNota(tarefa, marco)}
              onAbrirNoCofre={abrirNoCofre}
            />
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root
        open={cofreAberto}
        onOpenChange={(aberto) => {
          if (!aberto) setCofreAberto(false);
        }}
      >
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
          <Dialog.Popup className={POPUP_LARGE}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Dialog.Title className="text-base font-bold text-[#141414]">
                Cofre do marco
              </Dialog.Title>
              <Dialog.Close className={`ml-auto ${BTN_GHOST}`}>Fechar</Dialog.Close>
            </div>
            <Dialog.Description className="mb-3 text-[12px] text-ink-soft">
              Página do marco, notas que viram curadoria e documentos de apoio.
            </Dialog.Description>
            <ObjetivoCofre
              objetivo={objetivo}
              marcoId={cofreId}
              tarefaFoco={null}
              onMarco={(id) => {
                setMarcoCofre(id);
                setMarcoSelecionado(id);
              }}
              onToggleTarefa={alternarTarefa}
              onSalvarPagina={(id, texto) => salvarMarco(id, { nota_md: texto })}
              onAddDocumento={(dados) => rodar(() => api.addDocumento(objetivo.id, dados))}
              onEditarAnexo={async (anexoId, dados) => {
                const problema = await rodar(async () => {
                  await api.updateAnexo(anexoId, dados);
                  return api.getObjetivo(objetivo.id);
                });
                return problema;
              }}
              onVerNota={(tarefa, marco) => {
                setCofreAberto(false);
                abrirNota(tarefa, marco);
              }}
              onAbrirFluxo={(id) => {
                setMarcoSelecionado(id);
                setCofreAberto(false);
              }}
            />
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      <ConcluirObjetivoDialog
        open={concluindoObjetivo}
        objetivo={objetivo}
        onClose={() => setConcluindoObjetivo(false)}
        onConfirm={async (dados) => {
          try {
            const atualizado = await api.concluirObjetivo(objetivo.id, dados);
            onAtualizado(atualizado);
            onChanged?.();
            setErro("");
            onConcluido?.(atualizado);
            return null;
          } catch (e) {
            const problema = mensagemErro(e);
            setErro(problema);
            return problema;
          }
        }}
      />

      <PausarObjetivoDialog
        open={pausando}
        objetivo={objetivo}
        onClose={() => setPausando(false)}
        onConfirm={(dados) =>
          rodar(
            () =>
              api.setObjetivoStatus(objetivo.id, dados.status, {
                retomar_em: dados.retomar_em,
                nota: dados.nota,
              }),
            true,
          )
        }
      />

      <ResultadoDialog
        open={resultadoAberto}
        objetivo={objetivo}
        metricaInicial={metrica?.id}
        onClose={() => setResultadoAberto(false)}
        onSave={async (dados: DadosResultado) => rodar(() => api.addResultado(objetivo.id, dados))}
      />

      <NoteEditor
        target={notaAberta ? { kind: "task", task: comoTask(objetivo, notaAberta.tarefa) } : null}
        onClose={() => setNotaAberta(null)}
        onSaved={() => void recarregar()}
      />
    </div>
  );
}
