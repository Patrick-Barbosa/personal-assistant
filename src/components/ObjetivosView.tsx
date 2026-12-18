/**
 * Objetivos: uma decisão por vez. A fila mostra por que cada objetivo importa
 * e o foco desta semana; o mês mostra o calendário e o Gantt de foco.
 */
import { useEffect, useMemo, useState } from "react";
import { format, parseISO, startOfWeek } from "date-fns";
import { Dialog } from "@base-ui/react/dialog";
import { ChevronRight, Plus } from "lucide-react";
import PageHeader from "./PageHeader";
import ObjetivoDetalhe from "./ObjetivoDetalhe";
import { ObjetivoDialog } from "./ObjetivoDialogs";
import ObjetivoFila from "./ObjetivoFila";
import ObjetivoCalendarioMes, { type ItemCalendario } from "./ObjetivoCalendarioMes";
import ObjetivoGantt from "./ObjetivoGantt";
import { api, mensagemErro } from "../api";
import { DEFAULT_CATEGORIES, categoryColor, categoryLabel, type Category } from "../types";
import type { DadosObjetivo, NivelFoco, Objetivo } from "../objetivos";
import {
  MES_ATUAL,
  coberturaFoco,
  dataCurta,
  focoAtualizadoVarias,
  rotuloStatus,
  semanaAtual,
} from "../objetivos";
import { FOCUS } from "./ObjetivoMarcoUI";
import { SAGE } from "../theme";

const BTN_PRIMARY = `flim-nav inline-flex items-center gap-1.5 rounded-[8px] bg-[#141414] px-4 py-2 text-[#ffffff] transition-colors hover:bg-ink-hover ${FOCUS}`;
const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sab"];

type AbaObjetivos = "fila" | "mes";

function ConclusaoOverlay({
  objetivo,
  onClose,
}: {
  objetivo: Objetivo | null;
  onClose: () => void;
}) {
  const essenciais = objetivo?.marcos.filter((m) => m.tipo === "essencial") ?? [];
  const feitos = essenciais.filter((m) => m.status === "concluido").length;
  const pct = essenciais.length ? Math.round((feitos / essenciais.length) * 100) : 0;
  const total = essenciais.length || objetivo?.tarefas.length || 0;
  const feitosTotal = essenciais.length
    ? feitos
    : (objetivo?.tarefas.filter((t) => t.feito).length ?? 0);

  return (
    <Dialog.Root open={objetivo !== null} onOpenChange={(aberto) => !aberto && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[120] bg-[#141414]/30" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 z-[121] w-[min(440px,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] px-6 py-6 text-center outline-none">
          {objetivo && (
            <>
              <div className="mx-auto mb-3 h-[72px] w-[72px]" aria-hidden="true">
                <svg viewBox="0 0 72 72" className="h-full w-full">
                  <circle cx="36" cy="36" r="31" fill="none" stroke="#e9e9e9" strokeWidth="3" />
                  <circle
                    className="objetivo-done-ring"
                    cx="36"
                    cy="36"
                    r="31"
                    fill="none"
                    stroke={SAGE}
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeDasharray="195"
                    strokeDashoffset="195"
                    transform="rotate(-90 36 36)"
                  />
                  <path
                    className="objetivo-done-tick"
                    d="M22 37.5 L32 47 L51 27"
                    fill="none"
                    stroke={SAGE}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray="32"
                    strokeDashoffset="32"
                  />
                </svg>
              </div>
              <div className="objetivo-done-copy">
                <p className="flim-nav text-sage">Objetivo concluído</p>
                <Dialog.Title className="mt-1 text-[21px] font-bold leading-snug text-[#141414]">
                  {objetivo.titulo}
                </Dialog.Title>
                <p className="mt-1 text-[12px] text-ink-soft">
                  Concluído em {dataCurta(objetivo.conclusao?.data ?? format(new Date(), "yyyy-MM-dd"))}
                </p>
                <div className="mt-3.5 h-1.5 overflow-hidden rounded-full bg-[#e9e9e9]">
                  <div
                    className="objetivo-done-bar h-full rounded-full bg-sage"
                    style={{ width: `${Math.max(6, pct)}%` }}
                  />
                </div>
                <p className="mt-2 flim-nav text-ink-soft">
                  {total ? `${feitosTotal} de ${total} ${essenciais.length ? "essenciais" : "tarefas"}` : "ciclo encerrado"}
                </p>
              </div>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button type="button" onClick={onClose} className={BTN_PRIMARY}>
                  Voltar aos objetivos
                </button>
              </div>
            </>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default function ObjetivosView({ onChanged }: { onChanged?: () => void }) {
  const [objetivos, setObjetivos] = useState<Objetivo[]>([]);
  const [cats, setCats] = useState<Category[]>(DEFAULT_CATEGORIES);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [aba, setAba] = useState<AbaObjetivos>("fila");
  const [mes, setMes] = useState(MES_ATUAL);
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [dialogAberto, setDialogAberto] = useState(false);
  const [editando, setEditando] = useState<Objetivo | null>(null);
  const [concluidoAgora, setConcluidoAgora] = useState<Objetivo | null>(null);

  const selecionado = objetivos.find((o) => o.id === selecionadoId) ?? null;
  const semana = semanaAtual();

  useEffect(() => {
    let ativo = true;
    Promise.all([api.listObjetivos(), api.listCategorias().catch(() => DEFAULT_CATEGORIES)])
      .then(([lista, categorias]) => {
        if (!ativo) return;
        setObjetivos(lista);
        setCats(categorias.length ? categorias : DEFAULT_CATEGORIES);
        setErro("");
      })
      .catch((e) => {
        if (ativo) setErro(mensagemErro(e));
      })
      .finally(() => {
        if (ativo) setCarregando(false);
      });
    return () => {
      ativo = false;
    };
  }, []);

  const ativos = useMemo(
    () => objetivos.filter((o) => o.status === "ativo").sort((a, b) => a.prioridade - b.prioridade),
    [objetivos],
  );
  const arquivados = useMemo(
    () =>
      objetivos
        .filter((o) => o.status !== "ativo")
        .sort((a, b) => a.titulo.localeCompare(b.titulo)),
    [objetivos],
  );
  const cobertura = coberturaFoco(ativos, semana);
  const pausados = objetivos.filter((o) => o.status === "pausado" || o.status === "agendado").length;
  const itensDoMes = useMemo<ItemCalendario[]>(
    () => ativos.flatMap((objetivo) => objetivo.tarefas.map((tarefa) => ({ tarefa, objetivo }))),
    [ativos],
  );
  const categoriasDoMes = useMemo(() => {
    const vistas = new Map<string, Category>();
    for (const o of ativos) {
      if (!vistas.has(o.categoria)) {
        vistas.set(o.categoria, {
          id: o.categoria,
          nome: categoryLabel(o.categoria, cats),
          cor: categoryColor(o.categoria, cats),
        });
      }
    }
    return [...vistas.values()];
  }, [ativos, cats]);

  function atualizar(objetivo: Objetivo) {
    setObjetivos((prev) => prev.map((o) => (o.id === objetivo.id ? objetivo : o)));
  }

  function abrirNovo() {
    setEditando(null);
    setDialogAberto(true);
  }

  function abrirEdicao(objetivo: Objetivo) {
    setEditando(objetivo);
    setDialogAberto(true);
  }

  async function criarCategoria(nome: string, cor: string): Promise<Category> {
    const nova = await api.createCategoria(nome, cor);
    setCats((prev) =>
      [...prev.filter((c) => c.id !== nova.id), nova].sort((a, b) => a.nome.localeCompare(b.nome)),
    );
    return nova;
  }

  async function salvar(dados: DadosObjetivo): Promise<string | null> {
    try {
      if (editando) {
        atualizar(await api.updateObjetivo(editando.id, dados));
      } else {
        const novo = await api.createObjetivo(dados);
        setObjetivos((prev) => [...prev, novo]);
        setSelecionadoId(novo.id);
        setAba("fila");
      }
      setErro("");
      return null;
    } catch (e) {
      return mensagemErro(e);
    }
  }

  async function excluir(objetivo: Objetivo) {
    if (!window.confirm(`Excluir o objetivo "${objetivo.titulo}"?`)) return;
    try {
      await api.deleteObjetivo(objetivo.id);
      setObjetivos((prev) => prev.filter((o) => o.id !== objetivo.id));
      setSelecionadoId(null);
      setErro("");
      onChanged?.();
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }

  /** Atualiza a ordem na hora e desfaz se o backend recusar. */
  async function reordenar(ids: string[], objetivoId: string, nota: string): Promise<string | null> {
    const anterior = objetivos;
    const porId = new Map(objetivos.map((o) => [o.id, o]));
    const reordenados = ids
      .map((id, indice) => {
        const objetivo = porId.get(id);
        return objetivo ? { ...objetivo, prioridade: indice + 1 } : null;
      })
      .filter((o): o is Objetivo => Boolean(o));
    setObjetivos([...reordenados, ...objetivos.filter((o) => !ids.includes(o.id))]);

    try {
      setObjetivos(await api.reordenarObjetivos(ids, objetivoId, nota));
      setErro("");
      return null;
    } catch (e) {
      setObjetivos(anterior);
      const problema = mensagemErro(e);
      setErro(problema);
      return problema;
    }
  }

  /** Foco responde na hora; se falhar, volta para o estado anterior. */
  async function mudarFoco(
    objetivoId: string,
    semanas: string[],
    nivel: NivelFoco | null,
  ): Promise<string | null> {
    const anterior = objetivos;
    setObjetivos((prev) =>
      prev.map((o) =>
        o.id === objetivoId ? { ...o, foco: focoAtualizadoVarias(o.foco, semanas, nivel) } : o,
      ),
    );

    try {
      const atualizado = await api.setObjetivoFoco(objetivoId, semanas, nivel);
      setObjetivos((prev) => prev.map((o) => (o.id === atualizado.id ? atualizado : o)));
      setErro("");
      return null;
    } catch (e) {
      setObjetivos(anterior);
      const problema = mensagemErro(e);
      setErro(problema);
      return problema;
    }
  }

  /** Arrastar um cartão define o dia (e a semana daquele dia) ou devolve ao backlog. */
  async function moverTarefa(item: ItemCalendario, data: string | null): Promise<string | null> {
    try {
      if (!data) {
        await api.placeTask(item.tarefa.id, "backlog", 999);
      } else {
        const dia = parseISO(data);
        const segunda = startOfWeek(dia, { weekStartsOn: 1 });
        await api.placeTask(item.tarefa.id, DIAS[dia.getDay()], 999, format(segunda, "yyyy-MM-dd"));
      }
      atualizar(await api.getObjetivo(item.objetivo.id));
      setErro("");
      onChanged?.();
      return null;
    } catch (e) {
      const problema = mensagemErro(e);
      setErro(problema);
      return problema;
    }
  }

  function concluirAgora(objetivo: Objetivo) {
    atualizar(objetivo);
    setConcluidoAgora(objetivo);
    setSelecionadoId(null);
  }

  return (
    <div className="flex h-full flex-col">
      {erro && (
        <p role="alert" className="border-b border-[#d9d9d9] bg-[#ffffff] px-4 py-2 text-sm text-red-700">
          {erro}
        </p>
      )}
      <div className="min-h-0 flex-1">
        {selecionado ? (
          <ObjetivoDetalhe
            key={selecionado.id}
            objetivo={selecionado}
            objetivos={objetivos}
            cats={cats}
            onVoltar={() => setSelecionadoId(null)}
            onAbrir={(id) => setSelecionadoId(id)}
            onEditar={() => abrirEdicao(selecionado)}
            onExcluir={() => void excluir(selecionado)}
            onAtualizado={atualizar}
            onConcluido={concluirAgora}
            onChanged={onChanged}
          />
        ) : (
          <div className="h-full overflow-y-auto p-4">
            <div className="mx-auto w-full max-w-[1200px] space-y-3">
              <PageHeader
                eyebrow="Longo prazo"
                title="Objetivos"
                sub="Para onde você vai, por que isso importa e o que entra nesta semana."
                aside={
                  <button type="button" onClick={abrirNovo} className={BTN_PRIMARY}>
                    <Plus size={14} aria-hidden="true" />
                    Novo objetivo
                  </button>
                }
              />

              {objetivos.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-ink-soft">
                  <span>
                    <b className="font-bold text-[#141414]">{ativos.length}</b> ativo
                    {ativos.length === 1 ? "" : "s"}
                  </span>
                  <span aria-hidden="true" className="h-0.5 w-0.5 rounded-full bg-[#d9d9d9]" />
                  <span>
                    <b className="font-bold text-[#141414]">{cobertura.comFoco}</b> com foco esta semana
                  </span>
                  <span aria-hidden="true" className="h-0.5 w-0.5 rounded-full bg-[#d9d9d9]" />
                  <span>
                    <b className="font-bold text-[#141414]">{cobertura.semFoco}</b> sem foco
                  </span>
                  {pausados > 0 && (
                    <>
                      <span aria-hidden="true" className="h-0.5 w-0.5 rounded-full bg-[#d9d9d9]" />
                      <span>
                        {pausados} pausado{pausados === 1 ? "" : "s"}
                      </span>
                    </>
                  )}
                  <span className="ml-auto flim-nav text-ink-soft">
                    Semana de {dataCurta(semana).slice(0, 5)}
                  </span>
                </div>
              )}

              {carregando ? (
                <p className="rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] px-6 py-10 text-center text-sm text-ink-soft">
                  Carregando objetivos…
                </p>
              ) : objetivos.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] px-6 py-10 text-center">
                  <img src="/logo.png" alt="" width={40} height={40} className="h-10 w-10" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-bold text-[#141414]">Nenhum objetivo ainda.</p>
                    <p className="mt-0.5 max-w-[42ch] text-[12px] text-ink-soft">
                      Crie o primeiro objetivo de longo prazo, registre por que ele importa e pendure tarefas nele.
                    </p>
                  </div>
                  <button type="button" onClick={abrirNovo} className={BTN_PRIMARY}>
                    <Plus size={14} aria-hidden="true" />
                    Novo objetivo
                  </button>
                </div>
              ) : (
                <>
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    role="tablist"
                    aria-label="Visão dos objetivos"
                    onKeyDown={(e) => {
                      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                      e.preventDefault();
                      const proxima = aba === "fila" ? "mes" : "fila";
                      setAba(proxima);
                      requestAnimationFrame(() => document.getElementById(`tab-${proxima}`)?.focus());
                    }}
                  >
                    {([
                      { id: "fila" as const, label: "Fila" },
                      { id: "mes" as const, label: "Mês" },
                    ]).map((item) => {
                      const ativo = aba === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="tab"
                          id={`tab-${item.id}`}
                          aria-controls={`painel-${item.id}`}
                          aria-selected={ativo}
                          tabIndex={ativo ? 0 : -1}
                          onClick={() => setAba(item.id)}
                          className={`flim-nav inline-flex items-center rounded-full border px-3.5 py-1 transition-colors ${FOCUS} ${
                            ativo
                              ? "border-[#141414] bg-[#141414] text-[#ffffff]"
                              : "border-[#d9d9d9] bg-[#ffffff] text-[#141414] hover:border-[#141414]"
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>

                  {aba === "fila" ? (
                    <div role="tabpanel" id="painel-fila" aria-labelledby="tab-fila">
                      <div className="mb-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h2 className="text-base font-bold text-[#141414]">No que você está trabalhando</h2>
                        <span className="text-[12px] text-ink-soft">
                          Arraste para mudar a prioridade. O foco decide onde sua energia vai nesta semana.
                        </span>
                        <span className="ml-auto flim-nav text-ink-soft">foco desta semana</span>
                      </div>
                      <ObjetivoFila
                        objetivos={objetivos}
                        cats={cats}
                        onAbrir={(id) => setSelecionadoId(id)}
                        onReordenar={reordenar}
                        onFoco={mudarFoco}
                      />
                    </div>
                  ) : (
                    <div role="tabpanel" id="painel-mes" aria-labelledby="tab-mes">
                      <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h2 className="text-base font-bold text-[#141414]">O mês inteiro</h2>
                        <span className="text-[12px] text-ink-soft">
                          Arraste um cartão para um dia. A tarefa passa a valer para a semana daquele dia — inclusive em outro mês.
                        </span>
                      </div>
                      <ObjetivoCalendarioMes
                        mes={mes}
                        onMes={setMes}
                        itens={itensDoMes}
                        cats={cats}
                        onMover={(item, data) => void moverTarefa(item, data)}
                        onAbrir={(item) => setSelecionadoId(item.objetivo.id)}
                        legenda={
                          categoriasDoMes.length > 0
                            ? categoriasDoMes.map((c) => (
                                <span key={c.id} className="inline-flex items-center gap-1">
                                  <i
                                    aria-hidden="true"
                                    className="h-1.5 w-1.5 rounded-full"
                                    style={{ backgroundColor: c.cor }}
                                  />
                                  {c.nome}
                                </span>
                              ))
                            : null
                        }
                      />
                      <ObjetivoGantt objetivos={objetivos} cats={cats} onFoco={mudarFoco} />
                    </div>
                  )}

                  {arquivados.length > 0 && (
                    <details className="mt-4 overflow-hidden rounded-[16px] border border-[#d9d9d9] bg-[#ffffff]">
                      <summary
                        className={`flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-[13px] text-ink-soft transition-colors hover:text-[#141414] ${FOCUS}`}
                      >
                        <ChevronRight size={12} aria-hidden="true" />
                        <span>Pausados e concluídos</span>
                        <span className="flim-nav">{arquivados.length}</span>
                        <span className="ml-auto flim-nav text-ink-soft">arquivo</span>
                      </summary>
                      {arquivados.map((objetivo) => (
                        <div
                          key={objetivo.id}
                          className="flex flex-wrap items-center gap-2.5 border-t border-[#d9d9d9] px-4 py-2.5"
                        >
                          {objetivo.status === "concluido" ? (
                            <span aria-hidden="true" className="text-sage">✓</span>
                          ) : (
                            <span
                              aria-hidden="true"
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: categoryColor(objetivo.categoria, cats) }}
                            />
                          )}
                          <span className="text-sm font-bold text-[#141414]">{objetivo.titulo}</span>
                          <span
                            className={`rounded-full border px-2 py-0.5 flim-nav ${
                              objetivo.status === "concluido"
                                ? "border-sage text-sage"
                                : "border-[#d9d9d9] text-ink-soft"
                            }`}
                          >
                            {rotuloStatus(objetivo.status).toLowerCase()}
                          </span>
                          <span className="ml-auto flim-nav text-ink-soft">
                            {objetivo.status === "concluido" && objetivo.conclusao
                              ? dataCurta(objetivo.conclusao.data)
                              : objetivo.status === "agendado" && objetivo.retomarEm
                                ? `retomar ${objetivo.retomarEm.split("-").reverse().join("/")}`
                                : objetivo.atualizadoEm
                                  ? `atualizado ${dataCurta(objetivo.atualizadoEm)}`
                                  : ""}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelecionadoId(objetivo.id)}
                            className={`rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-2.5 py-1 text-[11px] font-semibold text-[#141414] transition-colors hover:border-[#141414] ${FOCUS}`}
                          >
                            Abrir
                          </button>
                        </div>
                      ))}
                    </details>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>

      <ObjetivoDialog
        open={dialogAberto}
        objetivo={editando}
        objetivos={objetivos}
        cats={cats}
        onCriarCategoria={criarCategoria}
        onClose={() => {
          setDialogAberto(false);
          setEditando(null);
        }}
        onSave={salvar}
      />

      <ConclusaoOverlay objetivo={concluidoAgora} onClose={() => setConcluidoAgora(null)} />
    </div>
  );
}
