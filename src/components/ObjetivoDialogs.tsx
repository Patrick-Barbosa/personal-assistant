import { useEffect, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import type {
  DadosConclusao,
  DadosObjetivo,
  DadosResultado,
  DadosTarefaObjetivo,
  Granularidade,
  MetricaObjetivo,
  Objetivo,
  ResultadoObjetivo,
} from "../objetivos";
import {
  GRANULARIDADES,
  HOJE_ISO,
  contribuicaoTotal,
  dataCurta,
  deltaAnterior,
  fmtDelta,
  fmtValor,
  metricaPrincipal,
  progressoPct,
  resultadoMaisRecente,
  rotuloPeriodo,
  rotuloStatus,
  tarefasConcluidas,
} from "../objetivos";
import type { AnexoNovo } from "../anexos";
import { AnexoInline, AnexosField } from "./Anexos";
import { mensagemErro } from "../api";
import { CATEGORY_COLORS, type Category } from "../types";

const INPUT =
  "w-full rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-2 text-sm text-[#141414] outline-none transition-colors placeholder:text-ink-soft focus:border-[#141414]";
const INPUT_MONO =
  "w-full rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-2 text-sm tabular-nums text-[#141414] outline-none transition-colors placeholder:text-ink-soft focus:border-[#141414]";
const BTN_PRIMARY =
  "flim-nav rounded-[8px] bg-[#141414] px-4 py-2 text-[#ffffff] transition-colors hover:bg-ink-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414] disabled:opacity-40";
const BTN_GHOST =
  "flim-nav rounded-[8px] border border-[#d9d9d9] px-4 py-2 text-[#141414] transition-colors hover:border-[#141414] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]";
const BTN_SAGE =
  "flim-nav rounded-[8px] bg-sage px-4 py-2 text-[#ffffff] transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]";
const LABEL = "flim-nav mb-1 block text-ink-soft";
const POPUP =
  "fixed left-1/2 top-1/2 max-h-[90vh] w-[min(680px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-5 outline-none";

const UNIDADES_SUGERIDAS = ["h", "R$", "clientes", "posts", "páginas", "L"];
const UNIDADES_CONTAGEM = ["clientes", "posts", "cursos", "páginas", "livros", "itens", "unidades"];

function isoLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const _hoje = new Date();
const _segunda = new Date(_hoje);
_segunda.setDate(_hoje.getDate() - ((_hoje.getDay() + 6) % 7));
const _domingo = new Date(_segunda);
_domingo.setDate(_segunda.getDate() + 6);
const SEMANA_MIN = isoLocal(_segunda);
const SEMANA_MAX = isoLocal(_domingo);

function novoId(prefixo: string): string {
  return `${prefixo}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function numeroDoCampo(valor: string): number {
  const n = Number(valor.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function CategoriaPills({
  value,
  onChange,
  cats,
}: {
  value: string;
  onChange: (id: string) => void;
  cats: Category[];
}) {
  const lista = cats.filter((c) => c.id !== "habitos");
  // Categoria órfã (excluída depois de vinculada) continua visível para não parecer troca silenciosa.
  const opcoes =
    value && !lista.some((c) => c.id === value)
      ? [...lista, { id: value, nome: value, cor: "#d9d9d9" }]
      : lista;
  return (
    <div className="flex flex-wrap gap-1">
      {opcoes.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => onChange(c.id)}
          aria-pressed={value === c.id}
          className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414] ${
            value === c.id ? "border-[#141414] bg-[#141414] text-[#ffffff]" : "border-[#d9d9d9] text-[#141414] hover:border-[#141414]"
          }`}
        >
          <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: c.cor }} />
          {c.nome}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Novo objetivo / editar objetivo                                     */
/* ------------------------------------------------------------------ */

export function ObjetivoDialog({
  open,
  objetivo,
  objetivos,
  cats,
  onCriarCategoria,
  onClose,
  onSave,
}: {
  open: boolean;
  objetivo: Objetivo | null;
  objetivos: Objetivo[];
  cats: Category[];
  onCriarCategoria: (nome: string, cor: string) => Promise<Category>;
  onClose: () => void;
  onSave: (dados: DadosObjetivo) => Promise<string | null>;
}) {
  const [titulo, setTitulo] = useState("");
  const [descricao, setDescricao] = useState("");
  const [motivo, setMotivo] = useState("");
  const [categoria, setCategoria] = useState("estudo");
  const [granularidade, setGranularidade] = useState<Granularidade>("semanal");
  const [ancora, setAncora] = useState("");
  const [unidade, setUnidade] = useState("");
  const [metaPeriodo, setMetaPeriodo] = useState("");
  const [metaTotal, setMetaTotal] = useState("");
  const [metricas, setMetricas] = useState<MetricaObjetivo[]>([]);
  const [dependeDe, setDependeDe] = useState<string[]>([]);
  const [novaCategoria, setNovaCategoria] = useState("");
  const [novaCor, setNovaCor] = useState<string>(CATEGORY_COLORS[0]);
  const [criandoCategoria, setCriandoCategoria] = useState(false);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  const outrosObjetivos = objetivos.filter((o) => o.id !== objetivo?.id);

  useEffect(() => {
    if (!open) return;
    setErro("");
    setSalvando(false);
    setNovaCategoria("");
    setCriandoCategoria(false);
    if (objetivo) {
      setTitulo(objetivo.titulo);
      setDescricao(objetivo.descricao);
      setMotivo(objetivo.motivo);
      setCategoria(objetivo.categoria);
      setGranularidade(objetivo.granularidade);
      setAncora(objetivo.ancora ?? "");
      setUnidade(objetivo.unidadeContribuicao);
      setMetaPeriodo(objetivo.metaContribuicaoPeriodo > 0 ? String(objetivo.metaContribuicaoPeriodo) : "");
      setMetaTotal(objetivo.metaContribuicaoTotal > 0 ? String(objetivo.metaContribuicaoTotal) : "");
      setMetricas(objetivo.metricas.map((m) => ({ ...m })));
      setDependeDe(objetivo.dependeDe);
      return;
    }
    setTitulo("");
    setDescricao("");
    setMotivo("");
    setCategoria("estudo");
    setGranularidade("semanal");
    setAncora("");
    setUnidade("");
    setMetaPeriodo("");
    setMetaTotal("");
    setMetricas([]);
    setDependeDe([]);
  }, [open, objetivo]);

  function adicionarMetrica() {
    setMetricas((prev) => [...prev, { id: novoId("met"), nome: "", unidade: "", alvo: 0, ordem: prev.length }]);
  }

  function alterarMetrica(id: string, patch: Partial<MetricaObjetivo>) {
    setMetricas((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }

  function removerMetrica(id: string) {
    setMetricas((prev) => prev.filter((m) => m.id !== id));
  }

  async function criarCategoria() {
    const nome = novaCategoria.trim();
    if (!nome) return;
    if (nome.length > 30) {
      setErro("O nome da categoria pode ter no máximo 30 caracteres.");
      return;
    }
    const existente = cats.find((c) => c.nome.toLowerCase() === nome.toLowerCase());
    if (existente) {
      setCategoria(existente.id);
      setNovaCategoria("");
      setErro("");
      return;
    }
    setCriandoCategoria(true);
    try {
      const nova = await onCriarCategoria(nome, novaCor);
      setCategoria(nova.id);
      setNovaCategoria("");
      setErro("");
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setCriandoCategoria(false);
    }
  }

  async function salvar() {
    const t = titulo.trim();
    if (!t) {
      setErro("Dê um título ao objetivo.");
      return;
    }
    const periodo = numeroDoCampo(metaPeriodo);
    const total = numeroDoCampo(metaTotal);
    if (periodo < 0 || total < 0) {
      setErro("As metas de contribuição não podem ser negativas.");
      return;
    }
    if ((periodo > 0 || total > 0) && !unidade.trim()) {
      setErro("Informe a unidade da contribuição ou deixe as metas vazias.");
      return;
    }
    const preenchidas = metricas.filter((m) => m.nome.trim());
    if (preenchidas.some((m) => !m.unidade.trim() || m.alvo <= 0)) {
      setErro("Cada métrica precisa de unidade e alvo maior que zero.");
      return;
    }
    setSalvando(true);
    setErro("");
    const problema = await onSave({
      titulo: t,
      descricao: descricao.trim(),
      motivo: motivo.trim(),
      categoria,
      ancora: ancora || null,
      granularidade,
      unidadeContribuicao: unidade.trim(),
      metaContribuicaoPeriodo: periodo,
      metaContribuicaoTotal: total,
      metricas: preenchidas.map((m, i) => ({
        ...m,
        nome: m.nome.trim(),
        unidade: m.unidade.trim(),
        ordem: i,
      })),
      depende_de: dependeDe,
    });
    setSalvando(false);
    if (problema) setErro(problema);
    else onClose();
  }

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
        <Dialog.Popup className={POPUP}>
          <Dialog.Title className="text-base font-bold text-[#141414]">
            {objetivo ? "Editar objetivo" : "Novo objetivo"}
          </Dialog.Title>
          <Dialog.Description className="mb-4 text-sm text-ink-soft">
            Defina a conquista, o ritmo de acompanhamento e até 4 métricas. Objetivo tem fim e pode ser
            concluído; rotina sem fim fica em Hoje, como hábito.
          </Dialog.Description>

          <div className="space-y-3">
            <label className="block">
              <span className={LABEL}>TÍTULO</span>
              <input
                autoFocus
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ex: Certificado de inglês B1"
                className={INPUT}
              />
            </label>

            <label className="block">
              <span className={LABEL}>POR QUE ISSO IMPORTA</span>
              <p className="mb-1 text-[12px] text-ink-soft">
                A razão que sustenta o esforço quando a semana fica cheia.
              </p>
              <textarea
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                rows={2}
                maxLength={600}
                placeholder="Ex: Provar que consigo operar custo de nuvem com método."
                className={`${INPUT} resize-none`}
              />
            </label>

            <label className="block">
              <span className={LABEL}>DESCRIÇÃO PRÁTICA (OPCIONAL)</span>
              <textarea
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                rows={2}
                placeholder="O que entra no dia a dia, ritmo, material…"
                className={`${INPUT} resize-none`}
              />
            </label>

            <div>
              <span className={LABEL}>DEPENDE DE (OPCIONAL)</span>
              <p className="mb-1.5 text-[12px] text-ink-soft">
                Pré-requisito é aviso, não bloqueio: dá para avançar mesmo com ele em aberto.
              </p>
              {outrosObjetivos.length === 0 ? (
                <p className="text-[12px] text-ink-soft">Crie outro objetivo para ligar os dois.</p>
              ) : (
                <ul className="space-y-1 rounded-[8px] border border-[#e9e9e9] bg-[#f5f5f5] p-2.5">
                  {outrosObjetivos.map((outro) => (
                    <li key={outro.id}>
                      <label className="flex items-center gap-2 text-[12px] text-[#141414]">
                        <input
                          type="checkbox"
                          checked={dependeDe.includes(outro.id)}
                          onChange={(e) =>
                            setDependeDe((prev) =>
                              e.target.checked
                                ? [...prev, outro.id]
                                : prev.filter((id) => id !== outro.id),
                            )
                          }
                          className="h-4 w-4 accent-[#141414]"
                        />
                        <span className="min-w-0 truncate">{outro.titulo}</span>
                        <span className="shrink-0 text-ink-soft">
                          {rotuloStatus(outro.status).toLowerCase()}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <span className={LABEL}>CATEGORIA</span>
              <CategoriaPills value={categoria} onChange={setCategoria} cats={cats} />
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <input
                  value={novaCategoria}
                  onChange={(e) => setNovaCategoria(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void criarCategoria();
                    }
                  }}
                  placeholder="Nova categoria…"
                  aria-label="Nome da nova categoria"
                  maxLength={30}
                  className="w-36 rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-2 py-1 text-xs text-[#141414] outline-none transition-colors placeholder:text-ink-soft focus:border-[#141414]"
                />
                <div className="flex gap-1">
                  {CATEGORY_COLORS.map((cor) => (
                    <button
                      key={cor}
                      type="button"
                      onClick={() => setNovaCor(cor)}
                      aria-label={`Cor ${cor}`}
                      aria-pressed={novaCor === cor}
                      className={`h-5 w-5 rounded-full border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414] ${
                        novaCor === cor ? "border-[#141414] ring-1 ring-[#141414]" : "border-[#d9d9d9]"
                      }`}
                      style={{ backgroundColor: cor }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void criarCategoria()}
                  disabled={criandoCategoria || !novaCategoria.trim()}
                  className="flim-nav rounded-[8px] border border-[#d9d9d9] px-2.5 py-1 text-[#141414] transition-colors hover:border-[#141414] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414] disabled:opacity-40"
                >
                  {criandoCategoria ? "Criando…" : "Criar"}
                </button>
              </div>
            </div>

            <div>
              <span className={LABEL}>RITMO DE ACOMPANHAMENTO</span>
              <div className="flex flex-wrap gap-1">
                {GRANULARIDADES.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setGranularidade(g.id)}
                    aria-pressed={granularidade === g.id}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414] ${
                      granularidade === g.id
                        ? "border-[#141414] bg-[#141414] text-[#ffffff]"
                        : "border-[#d9d9d9] text-[#141414] hover:border-[#141414]"
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[12px] text-ink-soft">
                O gráfico e o ritmo seguem essa escolha. Se mudar depois, revise a meta do período.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <span className={LABEL}>UNIDADE DE CONTRIBUIÇÃO (OPCIONAL)</span>
                <input
                  value={unidade}
                  onChange={(e) => setUnidade(e.target.value)}
                  placeholder="h, R$, clientes…"
                  className={INPUT}
                />
                <div className="mt-1 flex flex-wrap gap-1">
                  {UNIDADES_SUGERIDAS.map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setUnidade(u)}
                      className={`rounded-full border px-2 py-0.5 text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414] ${
                        unidade === u ? "border-[#141414] bg-[#141414] text-[#ffffff]" : "border-[#d9d9d9] text-ink-soft hover:border-[#141414]"
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
              <label className="block">
                <span className={LABEL}>META POR {rotuloPeriodo(granularidade).toUpperCase()} (OPCIONAL)</span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={metaPeriodo}
                  onChange={(e) => setMetaPeriodo(e.target.value)}
                  placeholder="Ex: 5"
                  className={INPUT_MONO}
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={LABEL}>META TOTAL (OPCIONAL)</span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={metaTotal}
                  onChange={(e) => setMetaTotal(e.target.value)}
                  placeholder="Ex: 120"
                  className={INPUT_MONO}
                />
                <p className="mt-1 text-[12px] text-ink-soft">Quanto você quer acumular até concluir.</p>
              </label>
              <label className="block">
                <span className={LABEL}>ÂNCORA (OPCIONAL)</span>
                <input
                  type="month"
                  value={ancora}
                  onChange={(e) => setAncora(e.target.value)}
                  className={INPUT}
                />
                <p className="mt-1 text-[12px] text-ink-soft">Um marco para se orientar, não um prazo.</p>
              </label>
            </div>

            <p className="text-[12px] text-ink-soft">
              Contribuição é opcional. Use quando fizer sentido medir horas, dinheiro ou quantidade. Objetivos
              medidos por resultado (ex.: nota do simulado) podem ficar sem meta de contribuição.
            </p>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className={`${LABEL} mb-0`}>MÉTRICAS DE RESULTADO</span>
                <button
                  type="button"
                  onClick={adicionarMetrica}
                  disabled={metricas.length >= 4}
                  className="flim-nav text-ink-soft transition-colors hover:text-[#141414] disabled:opacity-40"
                >
                  + adicionar métrica
                </button>
              </div>
              <p className="mb-2 text-[12px] text-ink-soft">
                Cada métrica tem sua própria unidade e alvo, até 4. São opcionais: um objetivo pode ser
                concluído sem medição (ex.: certificado).
              </p>
              {metricas.length === 0 && (
                <p className="mb-2 rounded-[8px] border border-dashed border-[#d9d9d9] px-3 py-2 text-[12px] text-ink-soft">
                  Sem métricas. O objetivo acompanha a contribuição das tarefas e pode ser concluído assim.
                </p>
              )}
              <div className="space-y-2">
                {metricas.map((m, i) => (
                  <div key={m.id} className="rounded-[8px] border border-dashed border-[#d9d9d9] bg-[#ffffff] p-2">
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="min-w-40 flex-1">
                        <span className={LABEL}>MÉTRICA {i + 1}</span>
                        <input
                          value={m.nome}
                          onChange={(e) => alterarMetrica(m.id, { nome: e.target.value })}
                          placeholder={i === 0 ? "Nota da prova" : "Outra medida"}
                          className={INPUT}
                        />
                      </label>
                      <label className="w-24">
                        <span className={LABEL}>UNIDADE</span>
                        <input
                          value={m.unidade}
                          onChange={(e) => alterarMetrica(m.id, { unidade: e.target.value })}
                          placeholder="pts"
                          className={INPUT}
                        />
                      </label>
                      <label className="w-20">
                        <span className={LABEL}>ALVO</span>
                        <input
                          type="number"
                          min={0}
                          value={m.alvo || ""}
                          onChange={(e) => alterarMetrica(m.id, { alvo: numeroDoCampo(e.target.value) })}
                          placeholder="7"
                          className={INPUT_MONO}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => removerMetrica(m.id)}
                        aria-label={`Remover métrica ${m.nome || i + 1}`}
                        className="mb-1 rounded px-1 text-sm text-ink-soft transition-colors hover:text-[#ff8400]"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {erro && <p className="mt-3 text-sm text-red-700">{erro}</p>}

          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close className={BTN_GHOST}>Cancelar</Dialog.Close>
            <button type="button" onClick={salvar} className={BTN_PRIMARY} disabled={salvando}>
              {salvando ? "Salvando…" : objetivo ? "Salvar alterações" : "Criar objetivo"}
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* ------------------------------------------------------------------ */
/* Nova tarefa vinculada                                               */
/* ------------------------------------------------------------------ */

export function TarefaDialog({
  open,
  objetivo,
  cats,
  onClose,
  onSave,
}: {
  open: boolean;
  objetivo: Objetivo;
  cats: Category[];
  onClose: () => void;
  onSave: (dados: DadosTarefaObjetivo) => Promise<string | null>;
}) {
  const [titulo, setTitulo] = useState("");
  const [categoria, setCategoria] = useState(objetivo.categoria);
  const [data, setData] = useState(HOJE_ISO);
  const [contribuicao, setContribuicao] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitulo("");
    setCategoria(objetivo.categoria);
    setData(HOJE_ISO);
    setContribuicao("");
    setErro("");
    setSalvando(false);
  }, [open, objetivo.categoria]);

  async function salvar() {
    const t = titulo.trim();
    if (!t) {
      setErro("Dê um título à tarefa.");
      return;
    }
    const valor =
      objetivo.unidadeContribuicao && contribuicao.trim() ? numeroDoCampo(contribuicao) : null;
    if (valor !== null && valor < 0) {
      setErro("A contribuição não pode ser negativa.");
      return;
    }
    setSalvando(true);
    setErro("");
    const problema = await onSave({
      titulo: t,
      categoria,
      data: data || null,
      contribuicao: valor,
    });
    setSalvando(false);
    if (problema) setErro(problema);
    else onClose();
  }

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
        <Dialog.Popup className={POPUP}>
          <Dialog.Title className="text-base font-bold text-[#141414]">Nova tarefa vinculada</Dialog.Title>
          <Dialog.Description className="mb-4 text-sm text-ink-soft">
            {objetivo.unidadeContribuicao
              ? `A tarefa só soma em ${objetivo.titulo} quando for concluída.`
              : `A tarefa entra no plano de ${objetivo.titulo} e ajuda a acompanhar o avanço.`}
          </Dialog.Description>

          <div className="space-y-3">
            <label className="block">
              <span className={LABEL}>TÍTULO</span>
              <input
                autoFocus
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ex: Fazer simulado completo"
                className={INPUT}
              />
            </label>

            <div>
              <span className={LABEL}>CATEGORIA</span>
              <CategoriaPills value={categoria} onChange={setCategoria} cats={cats} />
            </div>

            <div className={`grid gap-3 ${objetivo.unidadeContribuicao ? "sm:grid-cols-2" : ""}`}>
              <div>
                <label htmlFor="objetivo-tarefa-dia" className={LABEL}>
                  DIA (OPCIONAL)
                </label>
                <input
                  id="objetivo-tarefa-dia"
                  type="date"
                  min={SEMANA_MIN}
                  max={SEMANA_MAX}
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                  className={INPUT}
                />
                <div className="mt-1 flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setData("")}
                    aria-pressed={!data}
                    className={`rounded-full border px-2 py-0.5 text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414] ${
                      !data
                        ? "border-[#141414] bg-[#141414] text-[#ffffff]"
                        : "border-[#d9d9d9] text-ink-soft hover:border-[#141414]"
                    }`}
                  >
                    Sem data
                  </button>
                  <button
                    type="button"
                    onClick={() => setData(HOJE_ISO)}
                    aria-pressed={data === HOJE_ISO}
                    className={`rounded-full border px-2 py-0.5 text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414] ${
                      data === HOJE_ISO
                        ? "border-[#141414] bg-[#141414] text-[#ffffff]"
                        : "border-[#d9d9d9] text-ink-soft hover:border-[#141414]"
                    }`}
                  >
                    Hoje
                  </button>
                </div>
                <p className="mt-1 text-[12px] text-ink-soft">Sem data, a tarefa fica no backlog do objetivo.</p>
              </div>
              {objetivo.unidadeContribuicao && (
                <label className="block">
                  <span className={LABEL}>CONTRIBUIÇÃO ({objetivo.unidadeContribuicao})</span>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={contribuicao}
                    onChange={(e) => setContribuicao(e.target.value)}
                    placeholder="Opcional"
                    className={INPUT_MONO}
                  />
                </label>
              )}
            </div>

            {UNIDADES_CONTAGEM.includes(objetivo.unidadeContribuicao) && (
              <div className="flex items-center gap-1.5">
                <span className="text-[12px] text-ink-soft">Atalhos:</span>
                {[1, 2, 3].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setContribuicao(String(n))}
                    className={`rounded-full border px-2.5 py-0.5 text-[12px] tabular-nums transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414] ${
                      contribuicao === String(n)
                        ? "border-[#141414] bg-[#141414] text-[#ffffff]"
                        : "border-[#d9d9d9] text-ink-soft hover:border-[#141414]"
                    }`}
                  >
                    {n} {objetivo.unidadeContribuicao}
                  </button>
                ))}
              </div>
            )}

            <p className="text-[12px] text-ink-soft">
              {objetivo.unidadeContribuicao
                ? "Sem contribuição, a tarefa aparece no plano mas não soma no gráfico."
                : "Sem meta de contribuição: a tarefa marca o plano e o avanço vem dos resultados."}
            </p>
          </div>

          {erro && <p className="mt-3 text-sm text-red-700">{erro}</p>}

          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close className={BTN_GHOST}>Cancelar</Dialog.Close>
            <button type="button" onClick={salvar} className={BTN_PRIMARY} disabled={salvando}>
              {salvando ? "Adicionando…" : "Adicionar tarefa"}
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* ------------------------------------------------------------------ */
/* Registrar resultado                                                 */
/* ------------------------------------------------------------------ */

export function ResultadoDialog({
  open,
  objetivo,
  metricaInicial,
  onClose,
  onSave,
}: {
  open: boolean;
  objetivo: Objetivo;
  metricaInicial?: string;
  onClose: () => void;
  onSave: (dados: DadosResultado) => Promise<string | null>;
}) {
  const [metricaId, setMetricaId] = useState("");
  const [data, setData] = useState(HOJE_ISO);
  const [rotulo, setRotulo] = useState("");
  const [valor, setValor] = useState("");
  const [nota, setNota] = useState("");
  const [anexos, setAnexos] = useState<AnexoNovo[]>([]);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!open) return;
    const primeira = metricaInicial || objetivo.metricas[0]?.id || "";
    setMetricaId(primeira);
    setData(HOJE_ISO);
    setRotulo("");
    setValor("");
    setNota("");
    setAnexos([]);
    setErro("");
    setSalvando(false);
  }, [open, metricaInicial, objetivo.metricas]);

  const metrica = objetivo.metricas.find((m) => m.id === metricaId);

  async function salvar() {
    if (!metrica) {
      setErro("Escolha a métrica que está sendo medida.");
      return;
    }
    if (!data) {
      setErro("Escolha a data da medição.");
      return;
    }
    const numero = Number(valor.replace(",", "."));
    if (!valor.trim() || !Number.isFinite(numero)) {
      setErro("Informe o valor medido.");
      return;
    }
    setSalvando(true);
    setErro("");
    const problema = await onSave({
      metrica_id: metrica.id,
      data,
      rotulo: rotulo.trim() || "Medição",
      valor: numero,
      nota: nota.trim(),
      anexos,
    });
    setSalvando(false);
    if (problema) setErro(problema);
    else onClose();
  }

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
        <Dialog.Popup className={POPUP}>
          <Dialog.Title className="text-base font-bold text-[#141414]">Registrar resultado</Dialog.Title>
          <Dialog.Description className="mb-4 text-sm text-ink-soft">
            Uma medição entra na série da métrica escolhida. Não altera as tarefas.
          </Dialog.Description>

          <div className="space-y-3">
            <label className="block">
              <span className={LABEL}>MÉTRICA</span>
              <select value={metricaId} onChange={(e) => setMetricaId(e.target.value)} className={INPUT}>
                {objetivo.metricas.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nome} ({m.unidade})
                  </option>
                ))}
              </select>
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={LABEL}>DATA</span>
                <input type="date" value={data} onChange={(e) => setData(e.target.value)} className={INPUT} />
              </label>
              <label className="block">
                <span className={LABEL}>RÓTULO</span>
                <input
                  value={rotulo}
                  onChange={(e) => setRotulo(e.target.value)}
                  placeholder="Simulado, prova, fechamento…"
                  className={INPUT}
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={LABEL}>VALOR {metrica ? `(${metrica.unidade})` : ""}</span>
                <input
                  type="number"
                  step="any"
                  value={valor}
                  onChange={(e) => setValor(e.target.value)}
                  placeholder={metrica ? `Ex: ${metrica.alvo}` : "Ex: 7"}
                  className={INPUT_MONO}
                />
              </label>
              <label className="block">
                <span className={LABEL}>NOTA (OPCIONAL)</span>
                <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="O que mudou?" className={INPUT} />
              </label>
            </div>

            <AnexosField anexos={anexos} onChange={setAnexos} />
          </div>

          {erro && <p className="mt-3 text-sm text-red-700">{erro}</p>}

          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close className={BTN_GHOST}>Cancelar</Dialog.Close>
            <button type="button" onClick={salvar} className={BTN_PRIMARY} disabled={!metrica || salvando}>
              {salvando ? "Registrando…" : "Registrar"}
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* ------------------------------------------------------------------ */
/* Concluir objetivo                                                   */
/* ------------------------------------------------------------------ */

export function ConcluirObjetivoDialog({
  open,
  objetivo,
  onClose,
  onConfirm,
}: {
  open: boolean;
  objetivo: Objetivo;
  onClose: () => void;
  onConfirm: (dados: DadosConclusao) => Promise<string | null>;
}) {
  const [nota, setNota] = useState("");
  const [anexos, setAnexos] = useState<AnexoNovo[]>([]);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNota("");
    setAnexos([]);
    setErro("");
    setSalvando(false);
  }, [open]);

  async function confirmar() {
    setSalvando(true);
    setErro("");
    const problema = await onConfirm({ nota: nota.trim(), anexos });
    setSalvando(false);
    if (problema) setErro(problema);
    else onClose();
  }

  const total = contribuicaoTotal(objetivo);
  const pct = progressoPct(total, objetivo.metaContribuicaoTotal);
  const metrica = metricaPrincipal(objetivo);
  const ultimo = metrica ? resultadoMaisRecente(objetivo, metrica.id) : null;
  const pctResultado = metrica && ultimo ? progressoPct(ultimo.valor, metrica.alvo) : 0;
  const temMeta = objetivo.metaContribuicaoTotal > 0;
  const concluidas = tarefasConcluidas(objetivo);

  return (
    <Dialog.Root open={open} onOpenChange={(aberto) => !aberto && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
        <Dialog.Popup className={POPUP}>
          <Dialog.Title className="text-base font-bold text-[#141414]">Concluir objetivo</Dialog.Title>
          <Dialog.Description className="mb-4 text-sm text-ink-soft">
            Concluir não exige bater a meta. Registre como foi e, se quiser, guarde uma evidência —
            foto, print, PDF ou planilha.
          </Dialog.Description>

          <div className="mb-4 rounded-[8px] border border-[#e9e9e9] bg-[#f5f5f5] px-3 py-2">
            <p className="text-sm font-semibold text-[#141414]">{objetivo.titulo}</p>
            <p className="mt-0.5 text-[12px] text-ink-soft">
              {temMeta ? (
                <>
                  {fmtValor(total, objetivo.unidadeContribuicao)} de{" "}
                  {fmtValor(objetivo.metaContribuicaoTotal, objetivo.unidadeContribuicao)} ({pct}%) · meta{" "}
                  {fmtValor(objetivo.metaContribuicaoPeriodo, objetivo.unidadeContribuicao)} por{" "}
                  {rotuloPeriodo(objetivo.granularidade)}
                </>
              ) : metrica ? (
                <>
                  {metrica.nome}: {ultimo ? fmtValor(ultimo.valor, metrica.unidade) : "sem medição"} de{" "}
                  {fmtValor(metrica.alvo, metrica.unidade)}
                  {ultimo ? ` (${pctResultado}%)` : ""}
                </>
              ) : (
                <>
                  {concluidas} de {objetivo.tarefas.length} tarefas concluídas · sem meta definida
                </>
              )}
            </p>
            <p className="mt-1 text-[12px] font-semibold text-sage">
              {temMeta
                ? pct >= 100
                  ? "Meta batida."
                  : "A meta segue como referência, não como bloqueio."
                : metrica && ultimo && pctResultado >= 100
                  ? "Alvo de resultado batido."
                  : "Concluir é decisão sua."}
            </p>
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className={LABEL}>COMO FOI? (OPCIONAL)</span>
              <textarea
                autoFocus
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                rows={3}
                placeholder="O que funcionou, o que aprendeu, o que fica para a próxima."
                className={`${INPUT} resize-none`}
              />
            </label>

            <AnexosField anexos={anexos} onChange={setAnexos} label="EVIDÊNCIA DA CONCLUSÃO (OPCIONAL)" />
          </div>

          {erro && <p className="mt-3 text-sm text-red-700">{erro}</p>}

          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close className={BTN_GHOST}>Cancelar</Dialog.Close>
            <button
              type="button"
              onClick={confirmar}
              className={BTN_SAGE}
              disabled={salvando}
            >
              {salvando ? "Concluindo…" : "Concluir objetivo"}
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* ------------------------------------------------------------------ */
/* Pausa com (ou sem) data de retomada                                 */
/* ------------------------------------------------------------------ */

export interface DadosPausa {
  status: "pausado" | "agendado";
  retomar_em: string | null;
  nota: string;
}

/** Próximo mês no formato AAAA-MM. */
function mesSeguinte(): string {
  const hoje = new Date();
  hoje.setDate(1);
  hoje.setMonth(hoje.getMonth() + 1);
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}`;
}

export function PausarObjetivoDialog({
  open,
  objetivo,
  onClose,
  onConfirm,
}: {
  open: boolean;
  objetivo: Objetivo;
  onClose: () => void;
  onConfirm: (dados: DadosPausa) => Promise<string | null>;
}) {
  const [modo, setModo] = useState<"pausado" | "agendado">("pausado");
  const [retomar, setRetomar] = useState("");
  const [nota, setNota] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!open) return;
    // Ativo abre em "pausar"; pausado/agendado só abre pelo botão de retorno.
    setModo(objetivo.status === "ativo" ? "pausado" : "agendado");
    setRetomar(objetivo.retomarEm ?? mesSeguinte());
    setNota("");
    setErro("");
    setSalvando(false);
  }, [open, objetivo.status, objetivo.retomarEm]);

  async function confirmar() {
    if (modo === "agendado" && !retomar) {
      setErro("Escolha o mês de retomada ou pause sem data.");
      return;
    }
    setSalvando(true);
    setErro("");
    const problema = await onConfirm({
      status: modo,
      retomar_em: modo === "agendado" ? retomar : null,
      nota: nota.trim(),
    });
    setSalvando(false);
    if (problema) setErro(problema);
    else onClose();
  }

  const titulo =
    objetivo.status === "agendado"
      ? "Editar retorno"
      : modo === "agendado"
        ? "Agendar retorno"
        : "Pausar objetivo";

  return (
    <Dialog.Root open={open} onOpenChange={(aberto) => !aberto && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
        <Dialog.Popup className={POPUP}>
          <Dialog.Title className="text-base font-bold text-[#141414]">{titulo}</Dialog.Title>
          <Dialog.Description className="mb-4 mt-1 text-sm text-ink-soft">
            Pausado, o objetivo continua na fila em cinza e sai do foco da semana até você retomar. A
            data de retomada é um compromisso — ela não reativa o objetivo sozinha.
          </Dialog.Description>

          <p className="mb-3 rounded-[8px] border border-[#e9e9e9] bg-[#f5f5f5] px-3 py-2 text-sm font-semibold text-[#141414]">
            {objetivo.titulo}
          </p>

          <div className="space-y-3">
            <div>
              <span className={LABEL}>QUANDO RETOMAR</span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: "pausado" as const, label: "Sem data" },
                  { id: "agendado" as const, label: "Agendar retorno" },
                ].map((opcao) => (
                  <button
                    key={opcao.id}
                    type="button"
                    onClick={() => setModo(opcao.id)}
                    aria-pressed={modo === opcao.id}
                    className={`flim-nav rounded-full border px-3 py-1 transition-colors ${
                      modo === opcao.id
                        ? "border-[#141414] bg-[#141414] text-[#ffffff]"
                        : "border-[#d9d9d9] bg-[#ffffff] text-[#141414] hover:border-[#141414]"
                    }`}
                  >
                    {opcao.label}
                  </button>
                ))}
              </div>
            </div>

            {modo === "agendado" && (
              <label className="block">
                <span className={LABEL}>MÊS DE RETOMADA</span>
                <input
                  type="month"
                  value={retomar}
                  onChange={(e) => setRetomar(e.target.value)}
                  className={INPUT_MONO}
                />
                <span className="mt-1 block text-[12px] text-ink-soft">
                  Ex.: 2027-01 aparece como “volta em jan/2027”.
                </span>
              </label>
            )}

            <label className="block">
              <span className={LABEL}>POR QUÊ? (OPCIONAL)</span>
              <input
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                maxLength={280}
                placeholder="Ex.: esperando o resultado da prova"
                className={INPUT}
              />
            </label>
          </div>

          {erro && <p className="mt-3 text-sm text-red-700">{erro}</p>}

          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close className={BTN_GHOST}>Cancelar</Dialog.Close>
            <button type="button" onClick={confirmar} className={BTN_PRIMARY} disabled={salvando}>
              {salvando ? "Salvando…" : modo === "agendado" ? "Agendar pausa" : "Pausar"}
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* ------------------------------------------------------------------ */
/* Detalhe de um resultado (com anexos)                                */
/* ------------------------------------------------------------------ */

export function ResultadoDetalheDialog({
  open,
  objetivo,
  resultado,
  onClose,
}: {
  open: boolean;
  objetivo: Objetivo;
  resultado: ResultadoObjetivo | null;
  onClose: () => void;
}) {
  const metrica = resultado ? objetivo.metricas.find((m) => m.id === resultado.metrica_id) : undefined;
  const delta = resultado ? deltaAnterior(objetivo, resultado) : null;

  return (
    <Dialog.Root open={open && resultado !== null} onOpenChange={(aberto) => !aberto && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
        <Dialog.Popup className={POPUP}>
          <Dialog.Title className="text-base font-bold text-[#141414]">
            {metrica?.nome ?? "Resultado"}
          </Dialog.Title>
          <Dialog.Description className="mb-3 text-sm text-ink-soft">
            {resultado ? `${resultado.rotulo} · ${dataCurta(resultado.data)}` : ""}
          </Dialog.Description>

          {resultado && (
            <>
              <div className="flex flex-wrap items-baseline gap-2">
                <p className="text-[28px] font-bold leading-none tabular-nums text-[#141414]">
                  {fmtValor(resultado.valor, metrica?.unidade ?? "")}
                </p>
                {delta !== null && (
                  <span className={`text-[12px] font-bold ${delta >= 0 ? "text-sage" : "text-[#ff8400]"}`}>
                    {fmtDelta(delta, metrica?.unidade ?? "")} desde a medição anterior
                  </span>
                )}
              </div>

              {resultado.nota && (
                <p className="mt-2 max-w-[60ch] text-sm text-ink-soft">{resultado.nota}</p>
              )}

              <div className="mt-4">
                <p className="flim-nav mb-1 text-ink-soft">EVIDÊNCIAS</p>
                {resultado.anexos && resultado.anexos.length > 0 ? (
                  <div className="space-y-2">
                    {resultado.anexos.map((a) => (
                      <AnexoInline key={a.id} anexo={a} />
                    ))}
                  </div>
                ) : (
                  <p className="text-[12px] text-ink-soft">
                    Nenhum anexo neste resultado. Ao registrar outro, dá para guardar foto, print, PDF
                    ou planilha.
                  </p>
                )}
              </div>
            </>
          )}

          <div className="mt-5 flex justify-end">
            <Dialog.Close className={BTN_GHOST}>Fechar</Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
