import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Checkbox } from "@base-ui/react/checkbox";
import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { ArrowLeftRight, ArrowRight, Check, ChevronDown, ChevronUp, Flag, Lock, Settings2 } from "lucide-react";
import { format, getDay, parseISO } from "date-fns";
import { api, mensagemErro } from "../api";
import { isScheduledToday } from "../habitos";
import HabitsDialog from "./HabitsDialog";
import Celebracao from "./Celebracao";
import TaskDetail from "./TaskDetail";
import TarefasDialog from "./TarefasDialog";
import { DAY_LABELS, PERIODOS, categoryColor, categoryLabel, periodoAtual, type Category, type CelebracaoHabito, type Habit, type Hoje, type Periodo, type Task } from "../types";

type Tom = Periodo;

function periodoDe(task: Task): Periodo | null {
  return task.periodo === "manha" || task.periodo === "tarde" || task.periodo === "noite" ? task.periodo : null;
}

function rotuloPeriodo(periodo: Periodo | null): string {
  return PERIODOS.find((p) => p.id === periodo)?.rotulo ?? "Sem período";
}

function estaAberta(task: Task): boolean {
  return task.column !== "done" && task.column !== "encerrada";
}

function ordemAberta(a: Task, b: Task): number {
  return Number(Boolean(b.urgente)) - Number(Boolean(a.urgente)) || a.position - b.position || a.id.localeCompare(b.id);
}

function ordemFeita(a: Task, b: Task): number {
  return a.position - b.position || a.id.localeCompare(b.id);
}

const TOM: Record<
  Tom,
  {
    row: string;
    titulo: string;
    tituloFeito: string;
    nota: string;
    agora: string;
    check: string;
    checkFeito: string;
    meta: string;
    vazio: string;
    separador: string;
    dot: string;
  }
> = {
  manha: {
    row: "hover:bg-[#f5f5f5]",
    titulo: "text-[#141414]",
    tituloFeito: "text-ink-soft line-through",
    nota: "text-ink-soft",
    agora: "text-ink-soft hover:border-[#d9d9d9] hover:text-[#141414]",
    check: "border-[#141414]/30 hover:border-[#141414] hover:bg-[#141414] hover:text-[#ffffff]",
    checkFeito: "border-sage bg-sage text-[#ffffff]",
    meta: "text-ink-soft",
    vazio: "text-ink-soft",
    separador: "border-[#d9d9d9] text-ink-soft",
    dot: "",
  },
  tarde: {
    row: "hover:bg-[#ffffff]",
    titulo: "text-[#141414]",
    tituloFeito: "text-ink-soft line-through",
    nota: "text-ink-soft",
    agora: "text-ink-soft hover:border-[#141414]/25 hover:text-[#141414]",
    check: "border-[#141414]/30 hover:border-[#141414] hover:bg-[#141414] hover:text-[#ffffff]",
    checkFeito: "border-sage bg-sage text-[#ffffff]",
    meta: "text-ink-soft",
    vazio: "text-ink-soft",
    separador: "border-[#d9d9d9] text-ink-soft",
    dot: "",
  },
  noite: {
    row: "hover:bg-[#2a2a2a]",
    titulo: "text-[#ffffff]",
    tituloFeito: "text-[#d9d9d9] line-through",
    nota: "text-[#d9d9d9]",
    agora: "text-[#d9d9d9] hover:border-[#2a2a2a] hover:bg-[#2a2a2a] hover:text-[#ffffff]",
    check: "border-[#ffffff]/50 hover:border-[#ffffff] hover:bg-[#ffffff] hover:text-[#141414]",
    checkFeito: "border-[#ffffff] bg-[#ffffff] text-[#141414]",
    meta: "text-[#d9d9d9]",
    vazio: "text-[#d9d9d9]",
    separador: "border-[#2a2a2a] text-[#d9d9d9]",
    dot: "outline outline-1 outline-offset-1 outline-[#ffffff]/40",
  },
};

const PREF_BACKLOG = "tiba.hoje.backlogAberto";
const PREF_FILTRO = "tiba.hoje.filtroCategoria";

function lerPreferencia(chave: string, padrao: string): string {
  try {
    return window.localStorage.getItem(chave) ?? padrao;
  } catch {
    return padrao;
  }
}

function salvarPreferencia(chave: string, valor: string): void {
  try {
    window.localStorage.setItem(chave, valor);
  } catch {
    /* navegação privada pode bloquear o localStorage */
  }
}

function HabitCompacto({
  habit,
  data,
  onChanged,
  onShield,
  onCelebrar,
  onGerenciar,
  onError,
}: {
  habit: Habit;
  data: string;
  onChanged: () => void;
  onShield: () => void;
  onCelebrar: (celebracao: CelebracaoHabito) => void;
  onGerenciar: () => void;
  onError: (msg: string) => void;
}) {
  const [salvando, setSalvando] = useState(false);
  const feito = Boolean(habit.feito);

  async function alternar() {
    if (salvando) return;
    setSalvando(true);
    try {
      const r = await api.checkHabit(habit.id, { feito: feito ? 0 : 1 }, data);
      if (r.escudo_ganho) onShield();
      if (r.celebracao) onCelebrar(r.celebracao);
      onChanged();
    } catch (e) {
      onError(mensagemErro(e));
    } finally {
      setSalvando(false);
    }
  }

  async function ajustar(delta: number) {
    if (salvando) return;
    const proximo = Math.max(0, (habit.valor ?? 0) + delta);
    setSalvando(true);
    try {
      const r = await api.checkHabit(habit.id, { valor: proximo }, data);
      if (r.escudo_ganho) onShield();
      if (r.celebracao) onCelebrar(r.celebracao);
      onChanged();
    } catch (e) {
      onError(mensagemErro(e));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="flex min-h-[38px] items-center gap-2 py-1">
      {habit.tipo === "binary" ? (
        <Checkbox.Root
          checked={feito}
          onCheckedChange={() => alternar()}
          disabled={salvando}
          aria-label={`Marcar ${habit.nome} como feito`}
          className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border bg-[#ffffff] text-transparent outline-none transition-colors data-[checked]:border-[#141414] data-[checked]:bg-[#141414] data-[checked]:text-[#ffffff] data-[unchecked]:border-[#141414]/30 hover:data-[unchecked]:border-[#141414] disabled:opacity-40"
        >
          <Checkbox.Indicator className="flex items-center justify-center data-[unchecked]:hidden">
            <Check size={12} strokeWidth={3.5} aria-hidden="true" />
          </Checkbox.Indicator>
        </Checkbox.Root>
      ) : (
        <span className="h-5 w-5 shrink-0" aria-hidden="true" />
      )}

      <button
        onClick={onGerenciar}
        title={`Editar ${habit.nome}`}
        className={`min-w-0 flex-1 truncate text-left text-[13px] font-semibold ${feito ? "text-ink-soft line-through" : "text-[#141414]"}`}
      >
        {habit.nome}
      </button>

      {habit.tipo === "numeric" && (
        <span className="flex shrink-0 items-center gap-1">
          <button
            onClick={() => ajustar(-1)}
            disabled={salvando}
            aria-label={`Diminuir ${habit.nome}`}
            className="flex h-6 w-6 items-center justify-center rounded-[6px] border border-[#d9d9d9] bg-[#f5f5f5] text-[13px] leading-none text-[#141414] hover:border-[#141414] disabled:opacity-40"
          >
            −
          </button>
          <span className="min-w-[48px] text-center font-mono text-[11px] font-semibold tabular-nums text-[#141414]" title={`${habit.valor}/${habit.meta || "—"}${habit.unidade ? ` ${habit.unidade}` : ""}`}>
            {habit.meta > 0 ? `${habit.valor}/${habit.meta}` : habit.valor}
            {habit.unidade && <span className="font-medium text-ink-soft"> {habit.unidade}</span>}
          </span>
          <button
            onClick={() => ajustar(1)}
            disabled={salvando}
            aria-label={`Aumentar ${habit.nome}`}
            className="flex h-6 w-6 items-center justify-center rounded-[6px] border border-[#d9d9d9] bg-[#f5f5f5] text-[13px] leading-none text-[#141414] hover:border-[#141414] disabled:opacity-40"
          >
            +
          </button>
        </span>
      )}

    </div>
  );
}

function TaskRow({
  task,
  tom,
  cats,
  onOpen,
  onComplete,
  onReopen,
  onAgora,
}: {
  task: Task;
  tom: Tom;
  cats: Category[];
  onOpen: (t: Task) => void;
  onComplete: (t: Task) => void;
  onReopen: (t: Task) => void;
  onAgora: (t: Task) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id, disabled: !estaAberta(task) });
  const feito = !estaAberta(task);
  const t = TOM[tom];

  return (
    <div
      ref={setNodeRef}
      {...(!feito ? { ...listeners, ...attributes } : {})}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
      className={`group flex min-h-[32px] select-none items-center gap-2 rounded-[8px] px-1.5 py-0.5 transition-colors ${t.row} ${feito ? "" : "cursor-grab touch-pan-y active:cursor-grabbing"} ${isDragging ? "opacity-30" : ""}`}
    >
      <button
        onClick={() => (feito ? onReopen(task) : onComplete(task))}
        aria-label={feito ? `Reabrir ${task.titulo}` : `Concluir ${task.titulo}`}
        title={feito ? "Reabrir" : "Concluir"}
        className={`flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414] ${feito ? t.checkFeito : `text-transparent ${t.check}`}`}
      >
        <Check size={12} strokeWidth={3.5} aria-hidden="true" />
      </button>

      {task.categoria && (
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${t.dot}`}
          style={{ backgroundColor: categoryColor(task.categoria, cats) }}
          title={categoryLabel(task.categoria, cats)}
        />
      )}
      {task.urgente && <Flag size={12} className="shrink-0 text-[#ff8400]" aria-hidden="true" />}
      {task.marco_travado && (
        <span className={`shrink-0 ${t.meta}`} title="Marco travado">
          <Lock size={11} aria-hidden="true" />
        </span>
      )}

      <button
        onClick={() => onOpen(task)}
        title={`${task.titulo} — abrir nota`}
        className={`min-w-0 flex-1 truncate text-left text-[13px] font-semibold underline-offset-2 hover:underline ${feito ? t.tituloFeito : t.titulo}`}
      >
        {task.titulo}
      </button>

      {task.note_md && (
        <span className={`shrink-0 text-[11px] font-bold ${t.nota}`} title="Tem nota">
          ···
        </span>
      )}

      {!feito && (
        <button
          onClick={() => onAgora(task)}
          title={`Mover ${task.titulo} para o Agora`}
          className={`flim-nav shrink-0 rounded-[6px] border border-transparent px-1.5 py-0.5 text-[11px] transition-colors ${t.agora}`}
        >
          → agora
        </button>
      )}
    </div>
  );
}

function PeriodoBloco({
  periodo,
  rotulo,
  faixa,
  abertas,
  feitas,
  atual,
  cats,
  onOpen,
  onComplete,
  onReopen,
  onAgora,
}: {
  periodo: Periodo;
  rotulo: string;
  faixa: string;
  abertas: Task[];
  feitas: Task[];
  atual: boolean;
  cats: Category[];
  onOpen: (t: Task) => void;
  onComplete: (t: Task) => void;
  onReopen: (t: Task) => void;
  onAgora: (t: Task) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `periodo-${periodo}` });
  const escuro = periodo === "noite";
  const fundo = periodo === "manha" ? "bg-[#ffffff]" : periodo === "tarde" ? "bg-[#f5f5f5]" : "bg-[#141414]";
  const borda = escuro ? "border-[#2a2a2a]" : atual ? "border-[#141414]" : "border-[#d9d9d9]";
  const tom = TOM[periodo];

  return (
    <section
      ref={setNodeRef}
      aria-label={`${rotulo}, ${faixa}`}
      className={`relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[16px] border transition-colors ${fundo} ${borda} ${isOver ? (escuro ? "outline outline-2 -outline-offset-2 outline-[#fecc33]" : "outline outline-2 -outline-offset-2 outline-[#141414]") : ""}`}
    >
      {atual && <span className="absolute inset-x-0 top-0 h-1 bg-[#fecc33]" aria-hidden="true" />}
      <header className={`flex flex-none items-center justify-between gap-3 border-b px-3.5 py-2 ${escuro ? "border-[#2a2a2a]" : "border-[#d9d9d9]"}`}>
        <div className="flex min-w-0 items-baseline gap-2">
          <h2 className={`flim-nav font-bold ${escuro ? "text-[#ffffff]" : "text-[#141414]"}`}>{rotulo}</h2>
          <span className={`font-mono text-[11px] ${tom.meta}`}>{faixa}</span>
        </div>
        <div className="flex flex-none items-center gap-2">
          {atual && <span className={`flim-nav text-[11px] font-bold ${escuro ? "text-[#ffffff]" : "text-sage"}`}>agora</span>}
          <span className={`font-mono text-[11px] tabular-nums ${tom.meta}`} title={`${abertas.length} em aberto`}>
            {abertas.length}
          </span>
        </div>
      </header>

      <ul className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 py-1 [scrollbar-width:thin]">
        {abertas.map((t) => (
          <li key={t.id}>
            <TaskRow task={t} tom={periodo} cats={cats} onOpen={onOpen} onComplete={onComplete} onReopen={onReopen} onAgora={onAgora} />
          </li>
        ))}

        {abertas.length === 0 && feitas.length === 0 && (
          <li className="flex flex-1 items-center justify-center px-3 py-2 text-center">
            <p className={`text-[12px] ${tom.vazio}`}>Arraste uma tarefa de hoje para cá.</p>
          </li>
        )}

        {feitas.length > 0 && (
          <li className={`mx-1 my-1 flex items-center gap-2 border-t pt-1.5 flim-nav text-[11px] ${tom.separador}`}>
            Feitas · {feitas.length}
          </li>
        )}

        {feitas.map((t) => (
          <li key={t.id}>
            <TaskRow task={t} tom={periodo} cats={cats} onOpen={onOpen} onComplete={onComplete} onReopen={onReopen} onAgora={onAgora} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function FilaDoDia({
  abertas,
  feitas,
  cats,
  onOpen,
  onComplete,
  onReopen,
  onPlace,
  onAgora,
}: {
  abertas: Task[];
  feitas: Task[];
  cats: Category[];
  onOpen: (t: Task) => void;
  onComplete: (t: Task) => void;
  onReopen: (t: Task) => void;
  onPlace: (t: Task, periodo: Periodo) => void;
  onAgora: (t: Task) => void;
}) {
  if (abertas.length === 0 && feitas.length === 0) return null;

  return (
    <section
      aria-label="Tarefas de hoje ainda sem período"
      className="flex flex-none flex-col overflow-hidden rounded-[16px] border border-[#d9d9d9] bg-[#ffffff]"
    >
      <header className="flex flex-none items-center justify-between gap-3 border-b border-[#d9d9d9] px-3.5 py-2">
        <div className="flex min-w-0 items-baseline gap-2">
          <h2 className="flim-nav font-bold text-[#141414]">{abertas.length > 0 ? "A alocar" : "Sem período"}</h2>
          <span className="font-mono text-[11px] text-ink-soft">
            {abertas.length > 0 ? `${abertas.length} sem período` : `${feitas.length} feitas`}
          </span>
        </div>
        {abertas.length > 0 && (
          <span className="flim-nav flex-none text-[11px] text-ink-soft">arraste para um bloco</span>
        )}
      </header>

      <ul className="max-h-[156px] overflow-y-auto px-2 py-1 [scrollbar-width:thin]">
        {abertas.map((t) => (
          <li key={t.id} className="flex items-center gap-1.5">
            <div className="min-w-0 flex-1">
              <TaskRow task={t} tom="manha" cats={cats} onOpen={onOpen} onComplete={onComplete} onReopen={onReopen} onAgora={onAgora} />
            </div>
            <span className="flex flex-none items-center gap-0.5" role="group" aria-label={`Mover ${t.titulo} para um período`}>
              {PERIODOS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => onPlace(t, p.id)}
                  title={`Mover ${t.titulo} para ${p.rotulo.toLowerCase()}`}
                  aria-label={`Mover ${t.titulo} para ${p.rotulo.toLowerCase()}`}
                  className="flim-nav rounded-[6px] border border-[#d9d9d9] px-1.5 py-0.5 text-[11px] text-[#141414] transition-colors hover:border-[#141414]"
                >
                  {p.rotulo}
                </button>
              ))}
            </span>
          </li>
        ))}

        {feitas.length > 0 && (
          <li className="mx-1 my-1 flex items-center gap-2 border-t border-[#d9d9d9] pt-1.5 flim-nav text-[11px] text-ink-soft">
            Feitas · {feitas.length}
          </li>
        )}

        {feitas.map((t) => (
          <li key={t.id}>
            <TaskRow task={t} tom="manha" cats={cats} onOpen={onOpen} onComplete={onComplete} onReopen={onReopen} onAgora={onAgora} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function ForaDoPlano({
  tasks,
  cats,
  periodo,
  onOpen,
  onPull,
}: {
  tasks: Task[];
  cats: Category[];
  periodo: Periodo;
  onOpen: (t: Task) => void;
  onPull: (t: Task) => void;
}) {
  if (tasks.length === 0) return null;

  return (
    <section
      aria-label="Tarefas urgentes fora do plano de hoje"
      className="flex flex-none flex-col overflow-hidden rounded-[16px] border border-[#ff8400] bg-[#ffffff]"
    >
      <header className="flex flex-none items-baseline justify-between gap-2 border-b border-[#e9e9e9] px-3 py-2">
        <h2 className="flim-nav font-bold text-[#141414]">Fora do plano · {tasks.length}</h2>
        <span className="font-mono text-[11px] text-ink-soft">urgentes</span>
      </header>
      <p className="flex-none px-3 pt-1.5 text-[11px] text-ink-soft">
        Não estão no dia. Arraste para um bloco ou puxe para o período atual.
      </p>
      <ul className="max-h-[150px] overflow-y-auto px-2 pb-1 [scrollbar-width:thin]">
        {tasks.map((t) => (
          <li key={t.id}>
            <BacklogRow task={t} cats={cats} periodo={periodo} onOpen={onOpen} onPull={onPull} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function BacklogRow({
  task,
  cats,
  periodo,
  onOpen,
  onPull,
}: {
  task: Task;
  cats: Category[];
  periodo: Periodo;
  onOpen: (t: Task) => void;
  onPull: (t: Task) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id });
  const rotulo = rotuloPeriodo(periodo).toLowerCase();
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
      className={`flex min-h-[36px] cursor-grab touch-pan-y items-center gap-2 rounded-[8px] px-1.5 py-1 transition-colors hover:bg-[#f5f5f5] active:cursor-grabbing ${isDragging ? "opacity-30" : ""}`}
    >
      {task.categoria && (
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: categoryColor(task.categoria, cats) }} title={categoryLabel(task.categoria, cats)} />
      )}
      {task.urgente && <Flag size={12} className="shrink-0 text-[#ff8400]" aria-hidden="true" />}
      {task.marco_travado && (
        <span className="shrink-0 text-ink-soft" title="Marco travado — aparece por urgência">
          <Lock size={11} aria-hidden="true" />
        </span>
      )}
      <button onClick={() => onOpen(task)} title={`${task.titulo} — abrir nota`} className="min-w-0 flex-1 truncate text-left text-[13px] font-semibold text-[#141414] underline-offset-2 hover:underline">
        {task.titulo}
      </button>
      <button
        onClick={() => onPull(task)}
        title={`Mover "${task.titulo}" para ${rotulo}`}
        className="flim-nav flex shrink-0 items-center gap-1 rounded-[6px] border border-[#d9d9d9] px-1.5 py-0.5 text-[11px] text-[#141414] transition-colors hover:border-[#141414]"
      >
        <ArrowRight size={11} aria-hidden="true" /> {rotulo}
      </button>
    </div>
  );
}

function BacklogCard({
  tasks,
  total,
  filtro,
  onFiltro,
  usadas,
  cats,
  periodo,
  ocultas,
  ocultasObjetivo,
  ocultasMarco,
  novaTarefa,
  setNovaTarefa,
  criando,
  onCriar,
  onOpen,
  onPull,
  onVerTodas,
  onVerOcultas,
}: {
  tasks: Task[];
  total: number;
  filtro: string;
  onFiltro: (v: string) => void;
  usadas: string[];
  cats: Category[];
  periodo: Periodo;
  ocultas: number;
  ocultasObjetivo: number;
  ocultasMarco: number;
  novaTarefa: string;
  setNovaTarefa: (v: string) => void;
  criando: boolean;
  onCriar: () => void;
  onOpen: (t: Task) => void;
  onPull: (t: Task) => void;
  onVerTodas: () => void;
  onVerOcultas: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: "backlog" });
  const rotulo = rotuloPeriodo(periodo).toLowerCase();

  return (
    <section
      ref={setNodeRef}
      aria-label="Tarefas não planejadas"
      className={`flex min-h-0 flex-1 flex-col overflow-hidden rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] ${isOver ? "outline outline-2 -outline-offset-2 outline-[#141414]" : ""}`}
    >
      <div className="flex flex-none items-baseline justify-between gap-2 px-3 pt-3">
        <h2 className="flim-nav font-bold text-[#141414]">Não planejadas</h2>
        <button onClick={onVerTodas} className="flim-nav shrink-0 text-ink-soft underline-offset-2 transition-colors hover:text-[#141414] hover:underline" title="Ver todas as tarefas, inclusive as ocultas">
          Ver todas
        </button>
      </div>

      {usadas.length > 0 && (
        <div className="flex flex-none gap-1 overflow-x-auto px-3 pb-1 pt-2 [scrollbar-width:none]" role="group" aria-label="Filtrar backlog por categoria">
          <button
            onClick={() => onFiltro("")}
            aria-pressed={filtro === ""}
            className={`flim-nav shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${filtro === "" ? "border-[#141414] bg-[#141414] text-[#ffffff]" : "border-[#d9d9d9] bg-[#ffffff] text-[#141414] hover:border-[#141414]"}`}
          >
            Todas
          </button>
          {usadas.map((c) => (
            <button
              key={c}
              onClick={() => onFiltro(filtro === c ? "" : c)}
              aria-pressed={filtro === c}
              className={`flim-nav flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${filtro === c ? "border-[#141414] bg-[#141414] text-[#ffffff]" : "border-[#d9d9d9] bg-[#ffffff] text-[#141414] hover:border-[#141414]"}`}
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${filtro === c ? "outline outline-1 outline-offset-1 outline-[#ffffff]" : ""}`} style={{ backgroundColor: categoryColor(c, cats) }} />
              {categoryLabel(c, cats)}
            </button>
          ))}
        </div>
      )}

      <p className="flex-none px-3 pb-1 pt-1.5 font-mono text-[11px] text-ink-soft">
        {tasks.length} {tasks.length === 1 ? "disponível" : "disponíveis"} · arraste para um bloco
      </p>

      <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-1 [scrollbar-width:thin]">
        {tasks.map((t) => (
          <li key={t.id}>
            <BacklogRow task={t} cats={cats} periodo={periodo} onOpen={onOpen} onPull={onPull} />
          </li>
        ))}
        {tasks.length === 0 && (
          <li className="px-2 py-3 text-[12px] text-ink-soft">
            {total === 0 ? "Nada fora do plano. Crie uma tarefa abaixo." : "Nada nesta categoria."}
          </li>
        )}
      </ul>

      {ocultas > 0 && (
        <button
          onClick={onVerOcultas}
          className="flex-none border-t border-[#e9e9e9] px-3 py-1.5 text-left text-[11px] text-ink-soft underline-offset-2 transition-colors hover:text-[#141414] hover:underline"
          title="Abrir a lista completa de tarefas ocultas"
        >
          {ocultas} {ocultas === 1 ? "tarefa oculta" : "tarefas ocultas"}
          {ocultasObjetivo > 0 && ocultasMarco > 0
            ? ` — ${ocultasObjetivo} de objetivo pausado/agendado, ${ocultasMarco} em marcos travados`
            : ocultasMarco > 0
              ? " — marcos ainda travados"
              : " — objetivo pausado, agendado ou concluído"}
        </button>
      )}

      <form
        className="flex flex-none gap-1.5 border-t border-[#d9d9d9] p-2"
        onSubmit={(e) => {
          e.preventDefault();
          onCriar();
        }}
      >
        <input
          value={novaTarefa}
          onChange={(e) => setNovaTarefa(e.target.value)}
          placeholder="Nova tarefa não planejada…"
          aria-label="Nova tarefa não planejada"
          autoComplete="off"
          className="min-w-0 flex-1 rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-2 py-1.5 text-[13px] text-[#141414] outline-none transition-colors placeholder:text-ink-soft focus:border-[#141414]"
        />
        <button type="submit" disabled={!novaTarefa.trim() || criando} className="flim-nav shrink-0 rounded-[8px] bg-[#141414] px-3 py-1.5 text-[#ffffff] disabled:opacity-40">
          {criando ? "…" : "Criar"}
        </button>
      </form>
    </section>
  );
}

function AgoraCard({
  task,
  periodo,
  abertas,
  cats,
  onOpen,
  onComplete,
  onSwap,
}: {
  task: Task | null;
  periodo: Periodo | null;
  abertas: number;
  cats: Category[];
  onOpen: (t: Task) => void;
  onComplete: (t: Task) => void;
  onSwap: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: "agora" });
  const rotulo = PERIODOS.find((p) => p.id === periodo);

  return (
    <section
      ref={setNodeRef}
      aria-label="Tarefa de agora"
      className={`flex flex-none items-center gap-6 rounded-[16px] border bg-[#ffffff] px-4 py-3 transition-colors ${isOver ? "border-[#141414] bg-[#f5f5f5]" : "border-[#141414]"}`}
    >
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-2">
          <span className="flim-nav inline-flex items-center rounded-full bg-[#141414] px-2.5 py-0.5 text-[11px] font-bold text-[#ffffff]">Agora</span>
          <span className="flim-nav truncate text-[11px] text-ink-soft">
            {rotulo ? `${rotulo.rotulo} · ${rotulo.faixa}` : "Sem período"} · {abertas} em aberto
          </span>
        </div>

        {task ? (
          <button
            onClick={() => onOpen(task)}
            title={`${task.titulo} — abrir nota`}
            className="block max-w-full truncate text-left text-[22px] font-bold leading-tight text-[#141414] underline-offset-2 hover:underline"
          >
            {task.titulo}
          </button>
        ) : (
          <p className="truncate text-[22px] font-bold leading-tight text-ink-soft">Nada em aberto agora</p>
        )}

        <p className="mt-0.5 flex items-center gap-2 text-[12px] text-ink-soft">
          {task ? (
            <>
              {task.categoria && (
                <>
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: categoryColor(task.categoria, cats) }} aria-hidden="true" />
                  <span>{categoryLabel(task.categoria, cats)}</span>
                </>
              )}
              {task.urgente && (
                <>
                  <Flag size={12} className="shrink-0 text-[#ff8400]" aria-hidden="true" />
                  <span>urgente</span>
                </>
              )}
              {task.note_md && <span>· tem nota</span>}
            </>
          ) : (
            <span>Nenhuma tarefa planejada para hoje. Puxe uma do filtro Não planejadas.</span>
          )}
        </p>
      </div>

      <div className="flex flex-none items-center gap-2">
        {task && (
          <button
            onClick={() => onComplete(task)}
            className="flim-nav flex items-center gap-1.5 rounded-[8px] border border-[#141414] bg-[#141414] px-3 py-2 text-[#ffffff] transition-colors hover:bg-ink-hover"
            title="Concluir a tarefa de agora"
          >
            <Check size={13} aria-hidden="true" /> Feito
          </button>
        )}
        <button
          onClick={onSwap}
          disabled={!task}
          className="flim-nav flex items-center gap-1.5 rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-2 text-[#141414] transition-colors hover:border-[#141414] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#d9d9d9]"
          aria-haspopup="dialog"
          aria-label="Trocar a tarefa de agora"
          title="Escolher outra tarefa para o Agora"
        >
          <ArrowLeftRight size={13} aria-hidden="true" /> Trocar
        </button>
      </div>
    </section>
  );
}

function OpcaoAgora({
  task,
  agoraId,
  cats,
  onEscolher,
}: {
  task: Task;
  agoraId: string | null;
  cats: Category[];
  onEscolher: (t: Task) => void;
}) {
  return (
    <li>
      <button
        onClick={() => onEscolher(task)}
        className={`flex w-full items-center gap-2 rounded-[8px] px-2 py-2 text-left text-sm text-[#141414] transition-colors hover:bg-[#f5f5f5] ${task.id === agoraId ? "bg-[#f5f5f5]" : ""}`}
      >
        {task.categoria && (
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: categoryColor(task.categoria, cats) }} aria-hidden="true" />
        )}
        {task.urgente && <Flag size={12} className="shrink-0 text-[#ff8400]" aria-hidden="true" />}
        <span className="min-w-0 flex-1 truncate font-semibold">{task.titulo}</span>
        {task.id === agoraId && <span className="flim-nav shrink-0 text-[11px] text-ink-soft">agora</span>}
      </button>
    </li>
  );
}

function TrocarDialog({
  open,
  onClose,
  abertas,
  agoraId,
  cats,
  onEscolher,
}: {
  open: boolean;
  onClose: () => void;
  abertas: Task[];
  agoraId: string | null;
  cats: Category[];
  onEscolher: (t: Task) => void;
}) {
  const semPeriodo = abertas.filter((t) => periodoDe(t) === null);

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 max-h-[80vh] w-[min(480px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-4 outline-none">
          <Dialog.Title className="text-base font-bold text-[#141414]">Trocar o Agora</Dialog.Title>
          <Dialog.Description className="mb-3 text-sm text-ink-soft">
            Escolha outra tarefa para o foco. As demais continuam no bloco delas; tarefa sem período vai para o bloco atual.
          </Dialog.Description>

          {abertas.length === 0 ? (
            <p className="py-4 text-sm text-ink-soft">Nada em aberto hoje. Planeje uma tarefa na Semana ou no filtro Não planejadas.</p>
          ) : (
            <div className="space-y-3">
              {PERIODOS.map((p) => {
                const ts = abertas.filter((t) => periodoDe(t) === p.id);
                if (ts.length === 0) return null;
                return (
                  <section key={p.id}>
                    <p className="flim-nav mb-1 text-ink-soft">
                      {p.rotulo} · {p.faixa}
                    </p>
                    <ul>
                      {ts.map((t) => (
                        <OpcaoAgora key={t.id} task={t} agoraId={agoraId} cats={cats} onEscolher={onEscolher} />
                      ))}
                    </ul>
                  </section>
                );
              })}

              {semPeriodo.length > 0 && (
                <section>
                  <p className="flim-nav mb-1 text-ink-soft">Sem período</p>
                  <ul>
                    {semPeriodo.map((t) => (
                      <OpcaoAgora key={t.id} task={t} agoraId={agoraId} cats={cats} onEscolher={onEscolher} />
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}

          <div className="mt-4 flex justify-end">
            <button onClick={onClose} className="flim-nav rounded-[8px] border border-[#d9d9d9] px-4 py-2 text-[#141414] transition-colors hover:border-[#141414]">
              Fechar
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default function HojeView({ onTasksChanged }: { onTasksChanged?: () => void }) {
  const today = format(new Date(), "yyyy-MM-dd");
  const [now, setNow] = useState(() => new Date());
  const [hoje, setHoje] = useState<Hoje | null>(null);
  const [arquivados, setArquivados] = useState<Habit[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [agoraId, setAgoraId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Task | null>(null);
  const [habitosOpen, setHabitosOpen] = useState(false);
  const [trocarOpen, setTrocarOpen] = useState(false);
  const [tarefasOpen, setTarefasOpen] = useState(false);
  const [tarefasFiltro, setTarefasFiltro] = useState<"todas" | "ocultas">("todas");
  const [backlogAberto, setBacklogAberto] = useState(() => lerPreferencia(PREF_BACKLOG, "0") === "1");
  const [filtroCategoria, setFiltroCategoria] = useState(() => lerPreferencia(PREF_FILTRO, ""));
  const [novaTarefa, setNovaTarefa] = useState("");
  const [criando, setCriando] = useState(false);
  const [error, setError] = useState("");
  const [dropError, setDropError] = useState("");
  const [risco, setRisco] = useState<{ pendente: number; escudos: number } | null>(null);
  const [shieldMsg, setShieldMsg] = useState(false);
  const [celebracao, setCelebracao] = useState<CelebracaoHabito | null>(null);
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const shieldTimer = useRef<number | null>(null);

  const periodoAgora = periodoAtual(now);

  function notifyShield() {
    setShieldMsg(true);
    if (shieldTimer.current) window.clearTimeout(shieldTimer.current);
    shieldTimer.current = window.setTimeout(() => setShieldMsg(false), 4000);
  }

  function fecharCelebracao() {
    const atual = celebracao;
    setCelebracao(null);
    if (atual) api.marcarCelebracaoVista(atual.id).catch(() => {});
  }

  const load = useCallback(async () => {
    const h = await api.getHoje(today);
    setHoje(h);
    setAgoraId(h.agora ?? null);
    api
      .listHabits(today, true)
      .then((hs) => setArquivados(hs.filter((x) => x.arquivado)))
      .catch(() => {});
    api.listCategorias().then(setCats).catch(() => {});
    api
      .getMetricas(today)
      .then((mm) => {
        setRisco({ pendente: mm.hoje_pendente.length, escudos: mm.escudos });
        const pendente = mm.celebracoes?.find((c) => !c.visto_em);
        if (pendente) setCelebracao((atual) => atual ?? pendente);
      })
      .catch(() => {});
  }, [today]);

  const reloadAll = useCallback(() => {
    load().catch((e) => setError(mensagemErro(e)));
    onTasksChanged?.();
  }, [load, onTasksChanged]);

  useEffect(() => {
    load().catch((e) => setError(mensagemErro(e)));
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    salvarPreferencia(PREF_BACKLOG, backlogAberto ? "1" : "0");
  }, [backlogAberto]);

  useEffect(() => {
    salvarPreferencia(PREF_FILTRO, filtroCategoria);
  }, [filtroCategoria]);

  useEffect(() => {
    return () => {
      if (shieldTimer.current) window.clearTimeout(shieldTimer.current);
    };
  }, []);

  const todayLabel = DAY_LABELS[(getDay(parseISO(today)) + 6) % 7];
  const previstos = (hoje?.habits ?? []).filter((h) => isScheduledToday(h, today));
  const feitos = previstos.filter((h) => h.feito).length;

  const tasksHoje = (hoje?.doing ?? []).filter((t) => t.day_label === todayLabel && !t.habit_id && estaAberta(t));
  const feitasHoje = (hoje?.feitas ?? []).filter((t) => !t.habit_id && !estaAberta(t));
  const abertas = [...tasksHoje].sort(ordemAberta);
  const backlog = (hoje?.todo ?? []).filter((t) => !t.habit_id);
  const ocultas = hoje?.backlog_oculto ?? 0;
  const ocultasObjetivo = hoje?.backlog_oculto_objetivo ?? 0;
  const ocultasMarco = hoje?.backlog_oculto_marco ?? 0;

  // Tarefa planejada para hoje sem bloco fica na fila "A alocar" até o
  // usuário arrastar para manhã/tarde/noite. O backlog (sem data) só aparece
  // na aba explícita "Não planejadas".
  const semPeriodo = abertas.filter((t) => periodoDe(t) === null);
  const feitasSemPeriodo = feitasHoje.filter((t) => periodoDe(t) === null).sort(ordemFeita);

  const usadas = Array.from(new Set(backlog.map((t) => t.categoria).filter(Boolean))).sort((a, b) =>
    categoryLabel(a, cats).localeCompare(categoryLabel(b, cats)),
  );
  const filtroAtivo = filtroCategoria && usadas.includes(filtroCategoria) ? filtroCategoria : "";
  const backlogFiltrado = filtroAtivo ? backlog.filter((t) => t.categoria === filtroAtivo) : backlog;

  const blocos = PERIODOS.map((p) => ({
    ...p,
    abertas: abertas.filter((t) => periodoDe(t) === p.id),
    feitas: feitasHoje.filter((t) => periodoDe(t) === p.id).sort(ordemFeita),
  }));

  const planejadas = abertas.filter((t) => periodoDe(t) !== null);
  const urgentesFora = backlog.filter((t) => t.urgente);
  const hero = (() => {
    const escolhida = agoraId ? abertas.find((t) => t.id === agoraId) : null;
    if (escolhida) return escolhida;
    const noPeriodo = planejadas.filter((t) => periodoDe(t) === periodoAgora);
    if (noPeriodo.length > 0) return noPeriodo[0];
    const ordem = PERIODOS.map((p) => p.id);
    const inicio = ordem.indexOf(periodoAgora);
    for (let i = 1; i <= ordem.length; i += 1) {
      const p = ordem[(inicio + i) % ordem.length];
      const ts = planejadas.filter((t) => periodoDe(t) === p);
      if (ts.length > 0) return ts[0];
    }
    return planejadas[0] ?? abertas[0] ?? null;
  })();
  const heroPeriodo = hero ? periodoDe(hero) : periodoAgora;

  const display = now.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" });
  const hora = now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }).replace(":", "h");

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  function abrirTarefas(filtro: "todas" | "ocultas") {
    setTarefasFiltro(filtro);
    setTarefasOpen(true);
  }

  async function escolherAgora(task: Task): Promise<boolean> {
    setError("");
    try {
      if (task.column === "todo" || periodoDe(task) === null) {
        await api.placeToday(task.id, periodoAgora, today);
      }
      await api.setAgora(task.id, today);
      await load();
      onTasksChanged?.();
      return true;
    } catch (e) {
      setError(mensagemErro(e));
      return false;
    }
  }

  async function moverParaPeriodo(task: Task, periodo: Periodo) {
    setError("");
    try {
      await api.placeToday(task.id, periodo, today);
      await load();
      onTasksChanged?.();
    } catch (e) {
      setError(mensagemErro(e));
    }
  }

  async function puxarParaPeriodo(task: Task) {
    await moverParaPeriodo(task, periodoAgora);
  }

  async function completar(task: Task) {
    setError("");
    try {
      await api.moveTask(task.id, "done", 0);
      // Concluir o Agora promove o próximo do mesmo bloco; se não houver,
      // pega o primeiro em aberto do dia.
      if (hero?.id === task.id) {
        const h = await api.getHoje(today);
        const restantes = [...(h.doing ?? [])]
          .filter((t) => t.day_label === todayLabel && !t.habit_id && estaAberta(t))
          .sort(ordemAberta);
        const mesmoBloco = restantes.filter((t) => periodoDe(t) === periodoDe(task));
        const proxima = mesmoBloco[0] ?? restantes.find((t) => periodoDe(t) !== null) ?? restantes[0] ?? null;
        await api.setAgora(proxima?.id ?? null, today);
      }
      await load();
      onTasksChanged?.();
    } catch (e) {
      setError(mensagemErro(e));
    }
  }

  async function reabrir(task: Task) {
    setError("");
    try {
      await api.placeTask(task.id, todayLabel, 0);
      await load();
      onTasksChanged?.();
    } catch (e) {
      setError(mensagemErro(e));
    }
  }

  async function criarTarefa() {
    const titulo = novaTarefa.trim();
    if (!titulo || criando) return;
    setCriando(true);
    setError("");
    try {
      setNovaTarefa("");
      await api.createTask(titulo);
      await load();
      onTasksChanged?.();
    } catch (e) {
      setError(mensagemErro(e));
    } finally {
      setCriando(false);
    }
  }

  function handleDragStart(e: DragStartEvent) {
    const id = String(e.active.id);
    setActiveTask([...abertas, ...backlog].find((t) => t.id === id) ?? null);
  }

  function handleDragCancel() {
    setActiveTask(null);
  }

  async function handleDragEnd(e: DragEndEvent) {
    const id = String(e.active.id);
    const over = e.over ? String(e.over.id) : "";
    setActiveTask(null);
    if (!over) return;
    const task = [...abertas, ...backlog].find((t) => t.id === id);
    if (!task) return;
    setDropError("");
    try {
      if (over === "agora") {
        await escolherAgora(task);
        return;
      }
      if (over === "backlog") {
        if (task.column === "todo") return;
        await api.placeTask(task.id, "backlog", 0);
        await load();
        onTasksChanged?.();
        return;
      }
      const destino = PERIODOS.find((p) => `periodo-${p.id}` === over)?.id;
      if (!destino) return;
      await api.placeToday(task.id, destino, today);
      await load();
      onTasksChanged?.();
    } catch (err) {
      setDropError(mensagemErro(err));
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <header className="flex flex-none items-center justify-between gap-4">
        <h1 className="text-2xl font-bold leading-none text-[#141414]">
          <span className="inline-block rounded-[25px] bg-[#fecc33] px-3 py-0.5">Hoje</span>
        </h1>
        <p className="min-w-0 truncate text-right text-[12px] text-ink-soft">
          <span className="capitalize">{display}</span> · {hora}
          {risco && risco.pendente > 0 && ` · ${risco.pendente} em risco`}
          {risco && risco.escudos > 0 && ` · ${risco.escudos === 1 ? "1 escudo" : `${risco.escudos} escudos`}`}
        </p>
      </header>

      {(error || dropError) && (
        <p className="flex-none text-sm text-red-700" role="alert">
          {error || dropError}
        </p>
      )}

      <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd} onDragCancel={handleDragCancel}>
        <AgoraCard task={hero} periodo={heroPeriodo} abertas={abertas.length} cats={cats} onOpen={setSelected} onComplete={completar} onSwap={() => setTrocarOpen(true)} />

        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_300px] gap-3">
          <div className="flex min-h-0 flex-col gap-3">
            <FilaDoDia
              abertas={semPeriodo}
              feitas={feitasSemPeriodo}
              cats={cats}
              onOpen={setSelected}
              onComplete={completar}
              onReopen={reabrir}
              onPlace={(t, p) => void moverParaPeriodo(t, p)}
              onAgora={escolherAgora}
            />

            {blocos.map((b) => (
              <PeriodoBloco
                key={b.id}
                periodo={b.id}
                rotulo={b.rotulo}
                faixa={b.faixa}
                abertas={b.abertas}
                feitas={b.feitas}
                atual={b.id === periodoAgora}
                cats={cats}
                onOpen={setSelected}
                onComplete={completar}
                onReopen={reabrir}
                onAgora={escolherAgora}
              />
            ))}
          </div>

          <aside className="flex min-h-0 flex-col gap-3" aria-label="Apoio do dia">
            <section className="flex-none rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-3" aria-label="Hábitos de hoje">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <h2 className="flim-nav font-bold text-[#141414]">
                  Hábitos · {feitos}/{previstos.length}
                </h2>
                <button onClick={() => setHabitosOpen(true)} className="flim-nav flex items-center gap-1 text-ink-soft underline-offset-2 transition-colors hover:text-[#141414] hover:underline">
                  <Settings2 size={12} aria-hidden="true" /> Gerenciar
                </button>
              </div>
              <div className="max-h-[180px] overflow-y-auto [scrollbar-width:thin]">
                <div className="divide-y divide-[#e9e9e9]">
                  {previstos.map((h) => (
                    <HabitCompacto key={h.id} habit={h} data={today} onChanged={reloadAll} onShield={notifyShield} onCelebrar={setCelebracao} onGerenciar={() => setHabitosOpen(true)} onError={setError} />
                  ))}
                </div>
                {previstos.length === 0 && (
                  <p className="py-2 text-[12px] text-ink-soft">
                    Nenhum hábito para hoje.{" "}
                    <button onClick={() => setHabitosOpen(true)} className="underline underline-offset-2 hover:text-[#141414]">
                      Criar
                    </button>
                  </p>
                )}
              </div>
            </section>

            {!backlogAberto && (
              <ForaDoPlano tasks={urgentesFora} cats={cats} periodo={periodoAgora} onOpen={setSelected} onPull={puxarParaPeriodo} />
            )}

            <button
              onClick={() => setBacklogAberto((v) => !v)}
              aria-expanded={backlogAberto}
              aria-controls={backlogAberto ? "hoje-nao-planejadas" : undefined}
              className={`flim-nav flex flex-none items-center justify-between gap-2 rounded-[8px] border px-3 py-2 text-[11px] font-semibold transition-colors ${
                backlogAberto
                  ? "border-[#141414] bg-[#141414] text-[#ffffff]"
                  : "border-[#d9d9d9] bg-[#ffffff] text-[#141414] hover:border-[#141414]"
              }`}
            >
              <span>Não planejadas · {backlog.length}</span>
              {backlogAberto ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
            </button>

            {backlogAberto && (
              <div id="hoje-nao-planejadas" className="flex min-h-0 flex-1 flex-col">
                <BacklogCard
                  tasks={backlogFiltrado}
                  total={backlog.length}
                  filtro={filtroAtivo}
                  onFiltro={setFiltroCategoria}
                  usadas={usadas}
                  cats={cats}
                  periodo={periodoAgora}
                  ocultas={ocultas}
                  ocultasObjetivo={ocultasObjetivo}
                  ocultasMarco={ocultasMarco}
                  novaTarefa={novaTarefa}
                  setNovaTarefa={setNovaTarefa}
                  criando={criando}
                  onCriar={criarTarefa}
                  onOpen={setSelected}
                  onPull={puxarParaPeriodo}
                  onVerTodas={() => abrirTarefas("todas")}
                  onVerOcultas={() => abrirTarefas("ocultas")}
                />
              </div>
            )}
          </aside>
        </div>

        <DragOverlay>
          {activeTask ? (
            <div className="w-[240px] rotate-2 rounded-[16px] border-2 border-[#141414] bg-[#ffffff] p-3">
              <p className="truncate px-1 text-sm font-bold text-[#141414]">{activeTask.titulo}</p>
              {activeTask.categoria && <p className="mt-1 px-1 text-[12px] text-ink-soft">{categoryLabel(activeTask.categoria, cats)}</p>}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {shieldMsg && (
        <p className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-[16px] border border-[#141414] bg-[#fecc33] px-4 py-2 text-sm font-bold text-[#141414]" role="status">
          Escudo ganho! Ele protege sozinho seu próximo dia vazio (máx. 2 guardados).
        </p>
      )}

      <Celebracao celebracao={celebracao} onClose={fecharCelebracao} />

      <HabitsDialog open={habitosOpen} onClose={() => setHabitosOpen(false)} data={today} habits={hoje?.habits ?? []} arquivados={arquivados} onChanged={reloadAll} onShield={notifyShield} />

      <TrocarDialog open={trocarOpen} onClose={() => setTrocarOpen(false)} abertas={abertas} agoraId={agoraId} cats={cats} onEscolher={(t) => { void escolherAgora(t).then((ok) => ok && setTrocarOpen(false)); }} />

      <TaskDetail
        task={selected}
        onClose={() => setSelected(null)}
        onSaved={() => {
          load().catch(() => {});
          onTasksChanged?.();
        }}
      />

      <TarefasDialog open={tarefasOpen} onClose={() => setTarefasOpen(false)} tarefas={hoje?.todo ?? []} ocultas={hoje?.todo_oculto ?? []} onChanged={reloadAll} filtroInicial={tarefasFiltro} />
    </div>
  );
}
