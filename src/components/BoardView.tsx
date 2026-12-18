import { useEffect, useMemo, useState } from "react";
import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { Dialog } from "@base-ui/react/dialog";
import { Check, Flag, Lock, Sparkles, StickyNote } from "lucide-react";
import { getDay } from "date-fns";
import { api } from "../api";
import { SAGE } from "../theme";
import { DAY_LABELS, TRAY, WEEK_PLACES, categoryColor, categoryLabel, type Board, type Category, type Place, type Task } from "../types";
import TaskDetail from "./TaskDetail";
import TarefasDialog from "./TarefasDialog";
import PageHeader from "./PageHeader";

interface Props {
  board: Board;
  refresh: () => void;
  onPlanWithAI: () => void;
}

const PLACE_LABEL: Record<Place, string> = {
  backlog: "Backlog",
  Seg: "Seg",
  Ter: "Ter",
  Qua: "Qua",
  Qui: "Qui",
  Sex: "Sex",
  Sab: "Sáb",
  Dom: "Dom",
  done: "Feito",
  [TRAY]: "A agendar",
};

function BacklogChip({ task, onOpen, cats }: { task: Task; onOpen: () => void; cats: Category[] }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id });
  return (
    <button
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onClick={onOpen}
      title={`${task.titulo}${task.urgente ? " — urgente" : ""}${task.marco_travado ? " — marco travado" : ""} — abrir nota, arraste para o dia`}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
      className={`inline-flex shrink-0 cursor-grab touch-pan-y items-center gap-1.5 rounded-[12px] border bg-[#ffffff] px-2.5 py-1.5 text-left text-sm font-semibold text-[#141414] transition-colors active:cursor-grabbing ${task.urgente ? "border-[#ff8400]" : "border-[#d9d9d9] hover:border-[#141414]"} ${isDragging ? "opacity-25" : ""}`}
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
      <span className="max-w-[180px] truncate">{task.titulo}</span>
    </button>
  );
}

function TaskPill({ task, onChanged, onOpen, cats }: { task: Task; onChanged: () => void; onOpen: () => void; cats: Category[] }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id });
  const closed = task.column === "done" || task.column === "encerrada";
  const urgente = Boolean(task.urgente) && !closed;
  const travado = Boolean(task.marco_travado) && !closed;

  async function toggleDone(e: React.MouseEvent) {
    e.stopPropagation();
    const dest = closed
      ? (task.day_label && (DAY_LABELS as readonly string[]).includes(task.day_label) ? task.day_label : "backlog")
      : "done";
    await api.placeTask(task.id, dest, 999);
    onChanged();
  }

  async function remove(e: React.MouseEvent) {
    e.stopPropagation();
    if (!window.confirm(`Excluir a tarefa "${task.titulo}"?`)) return;
    await api.deleteTask(task.id);
    onChanged();
  }

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
      className={`inline-flex max-w-full cursor-grab touch-pan-y select-none items-center gap-1.5 rounded-[12px] border bg-[#ffffff] px-2 py-1.5 transition-colors active:cursor-grabbing ${urgente ? "border-[#ff8400]" : "border-[#d9d9d9] hover:border-[#141414]/40"} ${isDragging ? "opacity-25" : ""} ${closed ? "opacity-45" : ""}`}
      title={`${task.titulo}${urgente ? " — urgente" : ""}${travado ? " — marco travado" : ""} — arraste para mover`}
    >
      <button
        onClick={toggleDone}
        aria-label={closed ? `Reabrir ${task.titulo}` : `Concluir ${task.titulo}`}
        title={closed ? "Reabrir" : "Concluir"}
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#141414]/25 text-transparent transition-colors hover:border-[#141414] hover:bg-[#141414] hover:text-[#ffffff]"
      >
        <Check size={11} strokeWidth={3.5} aria-hidden="true" />
      </button>
      {task.categoria && (
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: categoryColor(task.categoria, cats) }} title={categoryLabel(task.categoria, cats)} />
      )}
      {urgente && <Flag size={12} className="shrink-0 text-[#ff8400]" aria-hidden="true" />}
      {travado && (
        <span className="shrink-0 text-ink-soft" title="Marco travado">
          <Lock size={11} aria-hidden="true" />
        </span>
      )}
      <button
        onClick={(e) => {
          e.stopPropagation();
          onOpen();
        }}
        title={task.titulo}
        className={`min-w-0 max-w-[220px] truncate text-left text-[13px] font-semibold ${closed ? "text-ink-soft line-through" : "text-[#141414]"}`}
      >
        {task.titulo}
      </button>
      {task.note_md && (
        <span className="shrink-0 text-ink-soft" title="Tem nota .md">
          <StickyNote size={12} aria-hidden="true" />
        </span>
      )}
      {!task.habit_id && (
        <button onClick={remove} aria-label={`Excluir tarefa ${task.titulo}`} className="shrink-0 rounded px-1 text-[12px] text-ink-soft transition-colors hover:text-[#ff8400]" title="Excluir">
          ✕
        </button>
      )}
    </div>
  );
}

function BacklogBar({
  tasks,
  hidden,
  hiddenObjetivo,
  hiddenMarco,
  onChanged,
  onOpen,
  onAbrirTarefas,
  cats,
}: {
  tasks: Task[];
  hidden: number;
  hiddenObjetivo: number;
  hiddenMarco: number;
  onChanged: () => void;
  onOpen: (t: Task) => void;
  onAbrirTarefas: (filtro: "todas" | "ocultas") => void;
  cats: Category[];
}) {
  const { setNodeRef, isOver } = useDroppable({ id: "place-backlog" });
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [cat, setCat] = useState("");

  async function quickAdd(e: React.FormEvent) {
    e.preventDefault();
    const titulo = title.trim();
    if (!titulo) return;
    setTitle("");
    setAdding(false);
    const created = await api.createTask(titulo);
    if (cat) await api.updateTask(created.id, { categoria: cat });
    onChanged();
  }

  return (
    <div ref={setNodeRef} className={`mb-3 rounded-[16px] border bg-[#ffffff] p-3 ${isOver ? "border-[#141414]" : "border-[#d9d9d9]"}`}>
      <div className="flex items-center gap-2.5">
        <span className="flex h-[30px] w-8 shrink-0 items-center justify-center rounded-[8px] bg-[#141414] text-[15px] font-bold text-[#ffffff]" title={`${tasks.length} no backlog`}>
          {tasks.length}
        </span>
        <span className="flim-nav shrink-0 font-bold text-[#141414]">Backlog</span>
        <span className="h-[30px] w-px shrink-0 bg-[#d9d9d9]" aria-hidden="true" />
        {tasks.length === 0 && !adding ? (
          <form onSubmit={quickAdd} className="flex min-w-0 flex-1 gap-2">
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="BACKLOG VAZIO — DIGITE A PRIMEIRA TAREFA…"
              aria-label="Primeira tarefa do backlog"
              autoComplete="off"
              className="flim-nav min-w-0 flex-1 rounded-[160px] border border-[#d9d9d9] bg-[#ffffff] px-5 py-2 text-[#141414] outline-none transition-colors placeholder:text-ink-soft focus:border-[#141414]"
            />
            <button type="submit" className="flim-nav shrink-0 rounded-[8px] bg-[#141414] px-4 py-2 text-[#ffffff]">Adicionar</button>
          </form>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-0.5">
            {tasks.map((t) => (
              <BacklogChip key={t.id} task={t} onOpen={() => onOpen(t)} cats={cats} />
            ))}
          </div>
        )}
        {tasks.length > 0 && !adding && (
          <>
            <button
              onClick={() => onAbrirTarefas("todas")}
              className="flim-nav shrink-0 rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-2 text-[#141414] transition-colors hover:border-[#141414]"
              title="Ver todas as tarefas, inclusive as de marcos travados"
            >
              Ver todas
            </button>
            <button onClick={() => setAdding(true)} className="flim-nav shrink-0 rounded-[8px] bg-[#141414] px-4 py-2 text-[#ffffff] transition-colors hover:bg-ink-hover">
              + Nova
            </button>
          </>
        )}
      </div>
      {hidden > 0 && (
        <button
          onClick={() => onAbrirTarefas("ocultas")}
          className="flim-nav mt-2 text-left text-ink-soft underline-offset-2 transition-colors hover:text-[#141414] hover:underline"
          title="Abrir a lista completa de tarefas ocultas"
        >
          {hidden} {hidden === 1 ? "tarefa oculta" : "tarefas ocultas"}
          {hiddenObjetivo > 0 && hiddenMarco > 0
            ? ` — ${hiddenObjetivo} de objetivo pausado/agendado, ${hiddenMarco} em marcos travados`
            : hiddenMarco > 0
              ? " — marcos ainda travados"
              : " — objetivo pausado, agendado ou concluído"}
          {" · ver todas"}
        </button>
      )}
      {adding && tasks.length > 0 && (
        <form onSubmit={quickAdd} className="mt-2 flex flex-wrap items-center gap-2">
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => { if (!title.trim()) setAdding(false); }}
            onKeyDown={(e) => { if (e.key === "Escape") setAdding(false); }}
            placeholder="Nova tarefa…"
            aria-label="Nova tarefa no backlog"
            autoComplete="off"
            className="min-w-0 flex-1 rounded-[160px] border border-[#141414] bg-[#ffffff] px-4 py-2 text-sm text-[#141414] outline-none"
          />
          <span className="flex items-center gap-1" title="Categoria da nova tarefa">
            <span className="flim-nav text-ink-soft">categoria:</span>
            {cats.slice(0, 6).map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCat(cat === c.id ? "" : c.id)}
                aria-label={`Categoria ${c.nome}`}
                title={c.nome}
                className={`h-5 w-5 rounded-full border ${cat === c.id ? "border-[#141414] ring-1 ring-[#141414]" : "border-[#d9d9d9]"}`}
                style={{ backgroundColor: c.cor }}
              />
            ))}
          </span>
          <button type="submit" className="flim-nav shrink-0 rounded-[8px] bg-[#141414] px-3 py-2 text-[#ffffff]">OK</button>
        </form>
      )}
    </div>
  );
}

function DayRow({ day, tasks, isToday, onChanged, onOpen, cats }: { day: Place; tasks: Task[]; isToday?: boolean; onChanged: () => void; onOpen: (t: Task) => void; cats: Category[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: `place-${day}` });
  const [open, setOpen] = useState(false);
  const sorted = [...tasks].sort((a, b) => {
    const ac = a.column === "done" || a.column === "encerrada" ? 1 : 0;
    const bc = b.column === "done" || b.column === "encerrada" ? 1 : 0;
    return ac - bc;
  });
  const LIM = 6;
  const visible = open ? sorted : sorted.slice(0, LIM);
  const openCount = tasks.filter((t) => t.column !== "done" && t.column !== "encerrada").length;

  return (
    <div ref={setNodeRef} className={`mb-2 flex items-start gap-3 rounded-[16px] border bg-[#ffffff] p-3 ${tasks.length === 0 ? "border-dashed" : ""} ${isOver || isToday ? "border-[#141414]" : "border-[#d9d9d9]"}`}>
      <div className="w-[132px] shrink-0">
        <h2 className="flim-nav flex items-center gap-1.5 font-bold text-[#141414]">
          {PLACE_LABEL[day]}
          {isToday && <span className="rounded-[25px] bg-[#fecc33] px-2 py-px">Hoje</span>}
        </h2>
        <p className="flim-nav mt-1 text-ink-soft">{tasks.length === 0 ? "vazio" : `${openCount}/${tasks.length} abertas`}</p>
      </div>
      {tasks.length === 0 ? (
        <p className="py-1 text-xs text-ink-soft">Vazio — arraste para cá</p>
      ) : (
        <div className="flex flex-1 flex-wrap gap-2">
          {visible.map((t) => (
            <TaskPill key={t.id} task={t} onChanged={onChanged} onOpen={() => onOpen(t)} cats={cats} />
          ))}
          {tasks.length > LIM && (
            <button onClick={() => setOpen(!open)} className="rounded-[12px] border border-dashed border-[#d9d9d9] px-3 py-1.5 text-xs font-semibold text-[#141414] transition-colors hover:border-[#141414]">
              {open ? "recolher" : `+${tasks.length - LIM} mais`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function StatsRow({ allDone, allTotal, todayDone, todayTotal, dayIndex }: { allDone: number; allTotal: number; todayDone: number; todayTotal: number; dayIndex: number }) {
  const todayComplete = todayTotal > 0 && todayDone === todayTotal;
  const green = SAGE;
  const stat = "min-w-0 flex-1";
  const label = "flim-nav text-ink-soft";
  const num = "text-[15px] font-bold tabular-nums text-[#141414]";
  const todayNum = `text-[15px] font-bold tabular-nums ${todayComplete ? "text-sage" : "text-[#141414]"}`;
  const track = "mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#e9e9e9]";
  const fill = (pct: number) => ({ width: `${pct}%` });

  return (
    <div className="mb-3 flex items-stretch gap-3.5 rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-3">
      <div className={stat}>
        <p className={label}>Tarefas da semana</p>
        <p className={num}>{allDone}/{allTotal}</p>
        <div className={track}><div className="h-full rounded-full bg-[#141414]" style={fill(allTotal ? Math.round((allDone / allTotal) * 100) : 0)} /></div>
      </div>
      <div className="w-px bg-[#d9d9d9]" aria-hidden="true" />
      <div className={stat}>
        <p className={label}>Tarefas de hoje</p>
        <p className={todayNum}>hoje {todayDone}/{todayTotal}</p>
        <div className={track}><div className="h-full rounded-full" style={{ ...fill(todayTotal ? Math.round((todayDone / todayTotal) * 100) : 0), backgroundColor: todayComplete ? green : "#141414" }} /></div>
      </div>
      <div className="w-px bg-[#d9d9d9]" aria-hidden="true" />
      <div className={stat}>
        <p className={label}>Progresso da semana</p>
        <p className={num}>dia {dayIndex} de 7</p>
        <div className={track}><div className="h-full rounded-full bg-[#141414]" style={fill(Math.round((dayIndex / 7) * 100))} /></div>
      </div>
    </div>
  );
}

function TrayStrip({ tasks, onChanged, onOpen, cats }: { tasks: Task[]; onChanged: () => void; onOpen: (t: Task) => void; cats: Category[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: `place-${TRAY}` });
  return (
    <div ref={setNodeRef} className={`mb-3 rounded-[16px] border border-dashed p-3 ${isOver ? "border-[#141414] bg-[#ffffff]" : "border-[#ff8400] bg-[#ffffff]"}`}>
      <p className="flim-nav mb-2 text-ink-soft">A agendar ({tasks.length}) — arraste para um dia</p>
      <div className="flex gap-2 overflow-x-auto">
        {tasks.map((t) => (
          <div key={t.id} className="shrink-0">
            <TaskPill task={t} onChanged={onChanged} onOpen={() => onOpen(t)} cats={cats} />
          </div>
        ))}
      </div>
    </div>
  );
}

type Triagem = { id: string; acao: "carry" | "conclude" | "encerrar" };

function semanaCurta(semana: string | null): string {
  if (!semana) return "";
  const [y, m, d] = semana.split("-");
  return y && m && d ? `${d}/${m}` : semana;
}

function FecharSemanaDialog({ open, tasks, onClose, onTriage }: {
  open: boolean;
  tasks: Task[];
  onClose: () => void;
  onTriage: (items: Triagem[]) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);

  async function run(items: Triagem[]) {
    if (items.length === 0 || busy) return;
    setBusy(true);
    try {
      await onTriage(items);
    } finally {
      setBusy(false);
    }
  }

  const btn = "flim-nav rounded-[8px] border border-[#d9d9d9] px-2.5 py-1 text-[#141414] transition-colors hover:border-[#141414] disabled:opacity-40";

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 max-h-[90vh] w-[min(560px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-5 outline-none">
          <Dialog.Title className="text-base font-bold text-[#141414]">Fechar semana</Dialog.Title>
          <Dialog.Description className="mb-4 text-sm text-ink-soft">
            {tasks.length === 0
              ? "Nada pendente de semanas passadas."
              : `${tasks.length} planejada(s) da semana passada. Decida o destino de cada uma — nada se move sozinho.`}
          </Dialog.Description>
          {tasks.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-1">
              <span className="flim-nav mr-1 text-ink-soft">Todas:</span>
              <button onClick={() => run(tasks.map((t) => ({ id: t.id, acao: "carry" as const })))} disabled={busy} className={btn} title="Todas voltam ao backlog">→ Backlog</button>
              <button onClick={() => run(tasks.map((t) => ({ id: t.id, acao: "conclude" as const })))} disabled={busy} className={btn}>Concluir</button>
              <button onClick={() => run(tasks.map((t) => ({ id: t.id, acao: "encerrar" as const })))} disabled={busy} className={btn} title="Todas fechadas sem concluir">Encerrar</button>
            </div>
          )}
          <div className="space-y-2">
            {tasks.map((t) => (
              <div key={t.id} className="flex items-center gap-2 rounded-[8px] border border-[#d9d9d9] px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[#141414]">{t.titulo}</p>
                  <p className="text-[12px] text-ink-soft">sem. {semanaCurta(t.semana)}{t.day_label ? ` · ${t.day_label}` : ""}</p>
                </div>
                <button onClick={() => run([{ id: t.id, acao: "carry" }])} disabled={busy} title="Levar ao backlog" className={btn}>Backlog</button>
                <button onClick={() => run([{ id: t.id, acao: "conclude" }])} disabled={busy} title="Marcar como concluída" className={btn}>✓</button>
                <button onClick={() => run([{ id: t.id, acao: "encerrar" }])} disabled={busy} title="Fechar sem concluir" className={btn}>✕</button>
              </div>
            ))}
          </div>
          <div className="mt-4 flex justify-end">
            <Dialog.Close className="flim-nav rounded-[8px] bg-[#141414] px-4 py-2 text-[#ffffff]">Fechar</Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default function BoardView({ board, refresh, onPlanWithAI }: Props) {
  const [selected, setSelected] = useState<Task | null>(null);
  const [filter, setFilter] = useState("");
  const [dropError, setDropError] = useState("");
  const [pending, setPending] = useState<{ activeId: string; dest: Place; destIndex: number } | null>(null);
  const [overrides, setOverrides] = useState<Record<string, Place>>({});
  const [cats, setCats] = useState<Category[]>([]);
  const [pend, setPend] = useState<Task[]>([]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [tarefasOpen, setTarefasOpen] = useState(false);
  const [tarefasFiltro, setTarefasFiltro] = useState<"todas" | "ocultas">("todas");
  const todayLabel = DAY_LABELS[(getDay(new Date()) + 6) % 7] as Place;

  function abrirTarefas(filtro: "todas" | "ocultas") {
    setTarefasFiltro(filtro);
    setTarefasOpen(true);
  }

  useEffect(() => {
    api.getPendencias().then(setPend).catch(() => {});
  }, [board]);

  useEffect(() => {
    api.listCategorias().then(setCats).catch(() => {});
  }, [board]);

  useEffect(() => {
    setOverrides({});
  }, [board]);

  const colTodo = board.todo ?? [];
  const colDoing = board.doing ?? [];
  const colDone = board.done ?? [];
  const colEnc = board.encerrada ?? [];
  const concluidasSemana = [...colDone, ...colEnc].filter(
    (t) => !t.habit_id && (!filter || (t.categoria ?? "") === filter),
  );

  const groups = useMemo(() => {
    const match = (t: Task) => !filter || (t.categoria ?? "") === filter;
    const g: Record<Place, Task[]> = { backlog: [], done: [], [TRAY]: [], Seg: [], Ter: [], Qua: [], Qui: [], Sex: [], Sab: [], Dom: [] };
    for (const t of [...colTodo, ...colDoing, ...colDone, ...colEnc]) {
      if (!match(t)) continue;
      const ov = overrides[t.id];
      if (ov) {
        g[ov].push(t);
        continue;
      }
      if (t.column === "done" || t.column === "encerrada") {
        // concluída/encerrada fica no lugar, marcada — sem coluna Feito
        if (t.day_label && (DAY_LABELS as readonly string[]).includes(t.day_label)) g[t.day_label as Place].push(t);
        else g.backlog.push(t);
      } else if (t.column === "todo") {
        g.backlog.push(t);
      } else if (t.day_label && (DAY_LABELS as readonly string[]).includes(t.day_label)) {
        g[t.day_label as Place].push(t);
      } else {
        g[TRAY].push(t);
      }
    }
    return g;
  }, [board, filter, overrides]);

  // O backend já devolve ao backlog a tarefa travada sem dia; o filtro é a
  // última barreira para uma resposta antiga/em cache não voltar a pedir data.
  const trayTasks = groups[TRAY].filter((t) => !t.marco_travado || t.urgente);

  const usedCats = useMemo(() => {
    const s = new Set<string>();
    for (const col of [...colTodo, ...colDoing, ...colDone, ...colEnc]) {
      if (col.categoria) s.add(col.categoria);
    }
    return [...s];
  }, [board]);

  const ownerOf = useMemo(() => {
    const m = new Map<string, Place>();
    for (const p of [...WEEK_PLACES, TRAY] as Place[]) {
      for (const t of groups[p]) m.set(t.id, p);
    }
    return m;
  }, [groups]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [activeTask, setActiveTask] = useState<Task | null>(null);

  function findTask(id: string): Task | null {
    for (const col of [...colTodo, ...colDoing, ...colDone, ...colEnc]) {
      if (col.id === id) return col;
    }
    return null;
  }

  function handleDragStart(e: DragStartEvent) {
    setActiveTask(findTask(String(e.active.id)));
  }

  function handleDragCancel() {
    setActiveTask(null);
  }

  async function triage(items: Triagem[]) {
    await api.fecharSemana(items);
    setPend((prev) => prev.filter((t) => !items.some((i) => i.id === t.id)));
    refresh();
  }

  async function limparConcluidas() {
    const n = concluidasSemana.length;
    if (n === 0) return;
    if (!window.confirm(`Excluir ${n} ${n === 1 ? "tarefa concluída" : "tarefas concluídas"} desta semana? Elas somem do histórico e das métricas. Não dá para desfazer.`)) return;
    setDropError("");
    try {
      for (const t of concluidasSemana) await api.deleteTask(t.id);
    } catch {
      setDropError("Não consegui excluir todas as concluídas.");
    } finally {
      refresh();
    }
  }

  async function doMove(m: { activeId: string; dest: Place; destIndex: number }) {    setDropError("");
    setOverrides((prev) => ({ ...prev, [m.activeId]: m.dest }));
    try {
      await api.placeTask(m.activeId, m.dest, m.destIndex);
      setPending(null);
      refresh();
    } catch {
      setOverrides((prev) => {
        const next = { ...prev };
        delete next[m.activeId];
        return next;
      });
      setPending(m);
      setDropError("Não consegui mover o card.");
    }
  }

  async function handleDragEnd(e: DragEndEvent) {
    const activeId = String(e.active.id);
    if (!e.over) {
      setActiveTask(null);
      return;
    }
    const overId = String(e.over.id);
    let dest: Place | null = null;
    let destIndex = 0;
    if (overId.startsWith("place-")) {
      dest = overId.slice(6) as Place;
      destIndex = groups[dest].length;
    } else {
      dest = ownerOf.get(overId) ?? null;
      if (dest) destIndex = groups[dest].findIndex((t) => t.id === overId);
    }
    if (!dest) {
      setActiveTask(null);
      return;
    }
    await doMove({ activeId, dest, destIndex });
    setActiveTask(null);
  }

  return (
    <div className="flex h-full flex-col p-4">
      <div className="mx-auto flex min-h-0 w-full max-w-[1200px] flex-1 flex-col">
      <PageHeader
        eyebrow="Planejamento semanal"
        title="Semana"
        className="mb-3"
        sub={<>A IA preenche o <strong>Backlog</strong>. Arraste o chip para os dias, clique para abrir. Concluir afunda sozinho.</>}
        aside={
          <div className="flex gap-2">
            {concluidasSemana.length > 0 && (
              <button
                onClick={() => void limparConcluidas()}
                className="flim-nav rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-2 text-ink-soft transition-colors hover:border-[#ff8400] hover:text-[#141414]"
                title="Excluir de vez as tarefas feitas/encerradas desta semana (some do histórico e das métricas)"
              >
                Limpar concluídas ({concluidasSemana.length})
              </button>
            )}
            {pend.length > 0 && (
              <button onClick={() => setReviewOpen(true)} className="flim-nav flex items-center gap-1.5 rounded-[8px] border border-[#ff8400] bg-[#ffffff] px-4 py-2 text-[#141414] transition-colors hover:border-[#141414]" title="Triar tarefas da semana passada">
                Fechar semana ({pend.length})
              </button>
            )}
            <button onClick={onPlanWithAI} className="flim-nav flex items-center gap-1.5 rounded-[8px] bg-[#141414] px-4 py-2 text-[#ffffff] transition-colors hover:bg-ink-hover" title="A IA cria tarefas no backlog">
              <Sparkles size={14} aria-hidden="true" /> Planejar com IA
            </button>
          </div>
        }
      />
      {pend.length > 0 && (
        <div className="mb-2 flex items-center gap-3 rounded-[16px] border border-[#ff8400] bg-[#ffffff] px-4 py-2.5">
          <p className="text-sm text-[#141414]">
            <strong>{pend.length}</strong> {pend.length === 1 ? "tarefa planejada" : "tarefas planejadas"} na semana passada {pend.length === 1 ? "espera" : "esperam"} sua decisão.
          </p>
          <button onClick={() => setReviewOpen(true)} className="flim-nav ml-auto shrink-0 rounded-[8px] bg-[#141414] px-3 py-1.5 text-[#ffffff]">
            Revisar
          </button>
        </div>
      )}
      {dropError && (
        <p className="mb-2 flex items-center gap-2 text-sm text-[#ff8400]">
          <span>{dropError}</span>
          {pending && (
            <button onClick={() => doMove(pending)} className="flim-nav underline underline-offset-2 transition-colors hover:text-[#141414]">
              Tentar de novo
            </button>
          )}
        </p>
      )}
      {usedCats.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1">
          <button
            onClick={() => setFilter("")}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${filter === "" ? "border-[#141414] bg-[#141414] text-[#ffffff]" : "border-[#d9d9d9] bg-[#ffffff] text-[#141414]"}`}
          >
            Todas
          </button>
          {usedCats.map((c) => (
            <button
              key={c}
              onClick={() => setFilter(filter === c ? "" : c)}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${filter === c ? "border-[#141414] bg-[#141414] text-[#ffffff]" : "border-[#d9d9d9] bg-[#ffffff] text-[#141414]"}`}
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: categoryColor(c, cats) }} />
              {categoryLabel(c, cats)}
            </button>
          ))}
        </div>
      )}
      <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd} onDragCancel={handleDragCancel}>
        {trayTasks.length > 0 && (
          <TrayStrip tasks={trayTasks} onChanged={refresh} onOpen={setSelected} cats={cats} />
        )}
        <BacklogBar
          tasks={groups.backlog}
          hidden={board.backlog_oculto ?? 0}
          hiddenObjetivo={board.backlog_oculto_objetivo ?? 0}
          hiddenMarco={board.backlog_oculto_marco ?? 0}
          onChanged={refresh}
          onOpen={setSelected}
          onAbrirTarefas={abrirTarefas}
          cats={cats}
        />
        {(() => {
          const days = DAY_LABELS as readonly string[];
          const all = days.flatMap((d) => groups[d as Place]);
          const isClosed = (t: Task) => t.column === "done" || t.column === "encerrada";
          const todayTasks = groups[todayLabel];
          return (
            <StatsRow
              allDone={all.filter(isClosed).length}
              allTotal={all.length}
              todayDone={todayTasks.filter(isClosed).length}
              todayTotal={todayTasks.length}
              dayIndex={days.indexOf(todayLabel as string) + 1}
            />
          );
        })()}
        <div className="flex-1 overflow-y-auto pb-2">
          {DAY_LABELS.map((d) => (
            <DayRow key={d} day={d as Place} tasks={groups[d as Place]} isToday={d === todayLabel} onChanged={refresh} onOpen={setSelected} cats={cats} />
          ))}
        </div>
        <DragOverlay>
          {activeTask ? (
            <div className="w-[240px] rotate-2 rounded-[16px] border-2 border-[#141414] bg-[#ffffff] p-3">
              <p className="px-1 text-sm font-bold text-[#141414]">{activeTask.titulo}</p>
              {activeTask.categoria && (
                <p className="mt-1 px-1 text-[12px] text-ink-soft">{categoryLabel(activeTask.categoria, cats)}</p>
              )}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      </div>
      <TaskDetail task={selected} onClose={() => setSelected(null)} onSaved={refresh} />
      <TarefasDialog
        open={tarefasOpen}
        onClose={() => setTarefasOpen(false)}
        tarefas={colTodo}
        ocultas={board.todo_oculto ?? []}
        onChanged={refresh}
        filtroInicial={tarefasFiltro}
      />
      <FecharSemanaDialog open={reviewOpen} tasks={pend} onClose={() => setReviewOpen(false)} onTriage={triage} />
    </div>
  );
}
