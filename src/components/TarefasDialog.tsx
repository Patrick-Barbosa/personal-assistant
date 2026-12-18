import { useEffect, useMemo, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Check, Flag, Lock, Trash2, X } from "lucide-react";
import { api } from "../api";
import type { MarcoObjetivo, Objetivo } from "../objetivos";
import { estadoDoMarco, marcosEmOrdem, nomesDosMarcos } from "../marcos";
import { DAY_LABELS, TRAY, categoryColor, categoryLabel, type Category, type Task } from "../types";
import TaskDetail from "./TaskDetail";

export type FiltroTarefas = "todas" | "disponiveis" | "ocultas";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Backlog que está na fila (inclui urgente que venceu o filtro). */
  tarefas: Task[];
  /** Tarefas fora da fila por objetivo pausado/agendado ou marco travado/concluído. */
  ocultas: Task[];
  onChanged: () => void;
  filtroInicial?: "todas" | "ocultas";
}

const STATUS_OBJETIVO = {
  ativo: "Ativo",
  pausado: "Pausado",
  agendado: "Agendado",
  concluido: "Concluído",
} as const;
const ORDEM_STATUS = { ativo: 0, agendado: 1, pausado: 2, concluido: 3 } as const;

function motivoDaTarefa(task: Task): string | null {
  if (task.motivo_oculto === "objetivo") return "objetivo pausado/agendado";
  if (task.motivo_oculto === "marco") return task.marco_travado ? "marco travado" : "marco concluído";
  return null;
}

function EstadoDoMarco({ marco, marcos }: { marco: MarcoObjetivo; marcos: MarcoObjetivo[] }) {
  if (marco.status === "concluido") {
    return <span className="rounded-full border border-sage px-1.5 py-px text-[11px] font-bold text-sage">concluído</span>;
  }
  const { estado, travadoPor } = estadoDoMarco(marco, marcos);
  if (estado === "travado") {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full border border-[#d9d9d9] px-1.5 py-px text-[11px] font-bold text-ink-soft"
        title={`Travado por ${nomesDosMarcos(travadoPor)}`}
      >
        <Lock size={10} aria-hidden="true" /> travado
      </span>
    );
  }
  return <span className="rounded-full border border-[#d9d9d9] px-1.5 py-px text-[11px] font-bold text-[#141414]">disponível</span>;
}

function LinhaTarefa({
  task,
  cats,
  onOpen,
  onChanged,
}: {
  task: Task;
  cats: Category[];
  onOpen: () => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const motivo = motivoDaTarefa(task);

  async function concluir() {
    if (busy) return;
    setBusy(true);
    try {
      await api.placeTask(task.id, "done", 999);
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function planejar(dest: string) {
    if (busy || !dest) return;
    setBusy(true);
    try {
      await api.placeTask(task.id, dest, 999);
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function excluir() {
    if (busy) return;
    if (!window.confirm(`Excluir a tarefa "${task.titulo}"? Ela some do histórico e das métricas. Não dá para desfazer.`)) return;
    setBusy(true);
    try {
      await api.deleteTask(task.id);
      onChanged();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li
      className={`flex flex-wrap items-center gap-1.5 rounded-[8px] border bg-[#ffffff] px-2 py-1.5 ${
        task.urgente && !task.motivo_oculto ? "border-[#ff8400]" : "border-[#e9e9e9]"
      }`}
    >
      <button
        onClick={() => void concluir()}
        disabled={busy}
        aria-label={`Concluir ${task.titulo}`}
        title="Concluir"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#141414]/25 text-transparent transition-colors hover:border-sage hover:bg-sage hover:text-[#ffffff] disabled:opacity-40"
      >
        <Check size={11} strokeWidth={3.5} aria-hidden="true" />
      </button>
      {task.categoria && (
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: categoryColor(task.categoria, cats) }} title={categoryLabel(task.categoria, cats)} />
      )}
      <button
        onClick={onOpen}
        className="min-w-0 flex-1 truncate text-left text-sm font-semibold text-[#141414] hover:underline underline-offset-2"
        title={`${task.titulo} — abrir detalhe`}
      >
        {task.titulo}
      </button>
      {task.urgente && (
        <span className="flim-nav shrink-0 rounded-full bg-[#ff8400] px-1.5 py-px text-[#141414]" title="Urgente">
          <Flag size={9} className="mr-0.5 inline" aria-hidden="true" />
          urgente
        </span>
      )}
      {motivo && (
        <span className="shrink-0 rounded-full border border-[#d9d9d9] px-1.5 py-px text-[11px] text-ink-soft" title={`Oculta: ${motivo}`}>
          {motivo}
        </span>
      )}
      <select
        value=""
        onChange={(e) => void planejar(e.target.value)}
        disabled={busy}
        aria-label={`Planejar ${task.titulo}`}
        title="Planejar num dia"
        className="flim-nav shrink-0 rounded-[6px] border border-[#d9d9d9] bg-[#ffffff] px-1.5 py-1 text-[11px] text-[#141414] outline-none focus:border-[#141414] disabled:opacity-40"
      >
        <option value="" disabled>Planejar…</option>
        {DAY_LABELS.map((d) => (
          <option key={d} value={d}>{d}</option>
        ))}
        <option value={TRAY}>A agendar</option>
      </select>
      <button
        onClick={() => void excluir()}
        disabled={busy}
        aria-label={`Excluir ${task.titulo}`}
        title="Excluir de vez"
        className="shrink-0 rounded-[6px] p-1 text-ink-soft transition-colors hover:text-[#ff8400] disabled:opacity-40"
      >
        <Trash2 size={13} aria-hidden="true" />
      </button>
    </li>
  );
}

export default function TarefasDialog({ open, onClose, tarefas, ocultas, onChanged, filtroInicial = "todas" }: Props) {
  const [filtro, setFiltro] = useState<FiltroTarefas>(filtroInicial);
  const [busca, setBusca] = useState("");
  const [objetivos, setObjetivos] = useState<Objetivo[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [selected, setSelected] = useState<Task | null>(null);

  useEffect(() => {
    if (!open) return;
    setFiltro(filtroInicial);
    setBusca("");
    setSelected(null);
    api.listObjetivos().then(setObjetivos).catch(() => {});
    api.listCategorias().then(setCats).catch(() => {});
  }, [open, filtroInicial]);

  const todas = useMemo(() => {
    const mapa = new Map<string, Task>();
    for (const t of [...tarefas, ...ocultas]) mapa.set(t.id, t);
    return [...mapa.values()];
  }, [tarefas, ocultas]);

  const disponiveis = todas.filter((t) => !t.motivo_oculto).length;
  const ocultasCount = todas.filter((t) => t.motivo_oculto).length;
  const urgentes = todas.filter((t) => t.urgente).length;

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return todas.filter((t) => {
      if (filtro === "disponiveis" && t.motivo_oculto) return false;
      if (filtro === "ocultas" && !t.motivo_oculto) return false;
      return !q || t.titulo.toLowerCase().includes(q);
    });
  }, [todas, filtro, busca]);

  const objetivoPorId = useMemo(() => new Map(objetivos.map((o) => [o.id, o])), [objetivos]);
  const semObjetivo = filtradas.filter((t) => !t.objetivo_id || !objetivoPorId.get(t.objetivo_id));
  const porObjetivo = new Map<string, Task[]>();
  for (const t of filtradas) {
    if (!t.objetivo_id || !objetivoPorId.get(t.objetivo_id)) continue;
    const lista = porObjetivo.get(t.objetivo_id) ?? [];
    lista.push(t);
    porObjetivo.set(t.objetivo_id, lista);
  }
  const objetivosComTarefas = objetivos
    .filter((o) => porObjetivo.has(o.id))
    .sort((a, b) => ORDEM_STATUS[a.status] - ORDEM_STATUS[b.status] || a.titulo.localeCompare(b.titulo));

  async function recarregar() {
    onChanged();
    try {
      setObjetivos(await api.listObjetivos());
    } catch {
      /* mantém a lista atual; o board já atualizou */
    }
  }

  function abrirTarefa(task: Task) {
    setSelected(task);
  }

  const pills: { id: FiltroTarefas; label: string }[] = [
    { id: "todas", label: `Todas (${todas.length})` },
    { id: "disponiveis", label: `Disponíveis (${disponiveis})` },
    { id: "ocultas", label: `Ocultas (${ocultasCount})` },
  ];

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 flex max-h-[85vh] w-[min(1100px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] outline-none">
          <div className="shrink-0 border-b border-[#e9e9e9] p-4">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <Dialog.Title className="text-base font-bold text-[#141414]">Tarefas</Dialog.Title>
                <Dialog.Description className="mt-0.5 text-sm text-ink-soft">
                  {todas.length} no total · {disponiveis} disponíveis · {ocultasCount} ocultas
                  {urgentes > 0 ? ` · ${urgentes} urgentes` : ""}
                </Dialog.Description>
              </div>
              <Dialog.Close
                aria-label="Fechar lista de tarefas"
                className="shrink-0 rounded-[8px] border border-[#d9d9d9] p-1.5 text-ink-soft transition-colors hover:border-[#141414] hover:text-[#141414]"
              >
                <X size={14} aria-hidden="true" />
              </Dialog.Close>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar tarefas">
                {pills.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setFiltro(p.id)}
                    aria-pressed={filtro === p.id}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                      filtro === p.id
                        ? "border-[#141414] bg-[#141414] text-[#ffffff]"
                        : "border-[#d9d9d9] bg-[#ffffff] text-[#141414] hover:border-[#141414]"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar tarefa…"
                aria-label="Buscar tarefa"
                autoComplete="off"
                className="ml-auto w-56 rounded-[160px] border border-[#d9d9d9] bg-[#ffffff] px-4 py-1.5 text-sm text-[#141414] outline-none transition-colors placeholder:text-ink-soft focus:border-[#141414]"
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {filtradas.length === 0 ? (
              <div className="rounded-[8px] border border-dashed border-[#d9d9d9] px-4 py-6">
                <p className="text-sm font-bold text-[#141414]">Nenhuma tarefa neste filtro.</p>
                <p className="mt-1 text-[12px] text-ink-soft">
                  {filtro === "ocultas"
                    ? "Nada está fora da fila agora — tudo disponível."
                    : filtro === "disponiveis"
                      ? "Nada disponível com essa busca. Tente limpar o filtro ou a busca."
                      : "Limpe a busca para ver o backlog inteiro."}
                </p>
              </div>
            ) : (
              <>
                {semObjetivo.length > 0 && (
                  <section className="mb-4">
                    <div className="mb-1.5 flex items-center gap-2">
                      <h3 className="text-sm font-bold text-[#141414]">Sem objetivo</h3>
                      <span className="text-[11px] text-ink-soft">{semObjetivo.length} tarefas</span>
                    </div>
                    <ul className="space-y-1">
                      {semObjetivo.map((t) => (
                        <LinhaTarefa key={t.id} task={t} cats={cats} onOpen={() => abrirTarefa(t)} onChanged={recarregar} />
                      ))}
                    </ul>
                  </section>
                )}

                {objetivosComTarefas.map((objetivo) => {
                  const doObjetivo = porObjetivo.get(objetivo.id) ?? [];
                  const marcoPorId = new Map(objetivo.marcos.map((m) => [m.id, m]));
                  const semMarco = doObjetivo.filter((t) => !t.marco_id || !marcoPorId.has(t.marco_id));
                  const marcos = marcosEmOrdem(objetivo.marcos).filter((m) =>
                    doObjetivo.some((t) => t.marco_id === m.id),
                  );
                  return (
                    <section key={objetivo.id} className="mb-4">
                      <div className="mb-1.5 flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-[#141414]">{objetivo.titulo}</h3>
                        <span className="rounded-full border border-[#d9d9d9] px-1.5 py-px text-[11px] font-bold text-ink-soft">
                          {STATUS_OBJETIVO[objetivo.status]}
                        </span>
                        <span className="text-[11px] text-ink-soft">{doObjetivo.length} tarefas</span>
                      </div>

                      {marcos.map((marco) => (
                        <div key={marco.id} className="mt-2">
                          <div className="mb-1 flex flex-wrap items-center gap-1.5">
                            <h4 className="flim-nav text-ink-soft">{marco.titulo}</h4>
                            <EstadoDoMarco marco={marco} marcos={objetivo.marcos} />
                          </div>
                          <ul className="space-y-1">
                            {doObjetivo
                              .filter((t) => t.marco_id === marco.id)
                              .map((t) => (
                                <LinhaTarefa key={t.id} task={t} cats={cats} onOpen={() => abrirTarefa(t)} onChanged={recarregar} />
                              ))}
                          </ul>
                        </div>
                      ))}

                      {semMarco.length > 0 && (
                        <div className="mt-2">
                          <h4 className="flim-nav mb-1 text-ink-soft">Sem marco</h4>
                          <ul className="space-y-1">
                            {semMarco.map((t) => (
                              <LinhaTarefa key={t.id} task={t} cats={cats} onOpen={() => abrirTarefa(t)} onChanged={recarregar} />
                            ))}
                          </ul>
                        </div>
                      )}
                    </section>
                  );
                })}
              </>
            )}
          </div>
        </Dialog.Popup>

        <TaskDetail task={selected} onClose={() => setSelected(null)} onSaved={recarregar} />
      </Dialog.Portal>
    </Dialog.Root>
  );
}
