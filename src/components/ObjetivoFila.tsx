/**
 * Fila de prioridade: cada objetivo ativo é uma linha com porquê, progresso,
 * próximo passo e o foco desta semana. Arrastar pela alça muda a ordem.
 */
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import type { Category } from "../types";
import { categoryColor, categoryLabel } from "../types";
import type { NivelFoco, Objetivo } from "../objetivos";
import {
  NIVEIS_FOCO,
  focoNaSemana,
  progressoDoCaminho,
  proximaTarefa,
  rotuloMesAno,
  rotuloStatus,
  semanaAtual,
} from "../objetivos";

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]";

function dicaDoFoco(nivel: NivelFoco | null): string {
  if (nivel === "alto") return "Mais peso nesta semana.";
  if (nivel === "pouco") return "Manutenção: não deixar esfriar.";
  if (nivel === "zero") return "Fora da disputa nesta semana.";
  return "Sem foco definido para esta semana.";
}

function LinhaObjetivo({
  objetivo,
  cats,
  semana,
  onAbrir,
  onFoco,
}: {
  objetivo: Objetivo;
  cats: Category[];
  semana: string;
  onAbrir: (id: string) => void;
  onFoco: (objetivoId: string, semanas: string[], nivel: NivelFoco) => Promise<string | null>;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: objetivo.id,
  });
  const nivel = focoNaSemana(objetivo, semana);
  const progresso = progressoDoCaminho(objetivo);
  const proxima = proximaTarefa(objetivo);
  const porque = objetivo.motivo.trim() || objetivo.descricao.trim();

  return (
    <article
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`relative grid overflow-hidden rounded-[16px] border bg-[#ffffff] transition-colors md:grid-cols-[minmax(0,1fr)_226px] ${
        isDragging ? "border-[#141414] opacity-70" : "border-[#d9d9d9] hover:border-[#141414]"
      }`}
      aria-labelledby={`objetivo-${objetivo.id}`}
    >
      <div className="min-w-0 p-3.5 text-left">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-ink-soft">
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={`Mover ${objetivo.titulo} na fila`}
            title="Arraste para mudar a prioridade"
            className={`relative z-10 -ml-0.5 flex h-5 w-4 shrink-0 cursor-grab items-center justify-center rounded-[8px] text-ink-soft hover:text-[#141414] active:cursor-grabbing ${FOCUS}`}
          >
            <GripVertical size={12} aria-hidden="true" />
          </button>
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: categoryColor(objetivo.categoria, cats) }}
          />
          <span className="flim-nav">{categoryLabel(objetivo.categoria, cats)}</span>
          <span aria-hidden="true" className="text-[#d9d9d9]">·</span>
          <span>{rotuloStatus(objetivo.status).toLowerCase()}</span>
          <span aria-hidden="true" className="text-[#d9d9d9]">·</span>
          <span className="flim-nav">
            {objetivo.ancora ? `alvo ${rotuloMesAno(objetivo.ancora)}` : "sem alvo"}
          </span>
        </div>

        <h2 id={`objetivo-${objetivo.id}`} className="mt-1 text-[17px] font-bold leading-tight text-[#141414]">
          <button
            type="button"
            onClick={() => onAbrir(objetivo.id)}
            className={`text-left after:absolute after:inset-0 after:cursor-pointer after:content-[''] ${FOCUS}`}
          >
            {objetivo.titulo}
          </button>
        </h2>
        {porque && (
          <p className="mt-1 line-clamp-2 max-w-[82ch] text-[13.5px] leading-snug text-ink-soft">{porque}</p>
        )}

        <div className="mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12px] text-ink-soft">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span aria-hidden="true" className="inline-block h-1 w-[104px] overflow-hidden rounded-full bg-[#e9e9e9]">
              <span
                className="block h-full rounded-full bg-[#141414]"
                style={{ width: `${Math.max(2, Math.min(100, progresso.pct))}%` }}
              />
            </span>
            <span className="tabular-nums">{progresso.rotulo}</span>
          </span>
          <span className="min-w-0 truncate">
            {proxima ? (
              <>
                <b className="font-semibold text-[#141414]">Próximo</b> {proxima.titulo}
              </>
            ) : (
              "Nenhuma tarefa em aberto"
            )}
          </span>
        </div>
      </div>

      <div className="relative z-10 flex flex-col justify-center gap-1.5 border-t border-[#d9d9d9] px-3.5 py-2.5 md:border-l md:border-t-0">
        <div
          className="grid grid-cols-3 overflow-hidden rounded-[8px] border border-[#d9d9d9]"
          role="group"
          aria-label={`Foco desta semana para ${objetivo.titulo}`}
        >
          {NIVEIS_FOCO.map((item, i) => (
            <button
              key={item.id}
              type="button"
              onClick={() => void onFoco(objetivo.id, [semana], item.id)}
              aria-pressed={nivel === item.id}
              title={item.descricao}
              className={`px-1 py-1.5 flim-nav transition-colors ${FOCUS} ${
                i > 0 ? "border-l border-[#d9d9d9]" : ""
              } ${
                nivel === item.id
                  ? "bg-[#141414] text-[#ffffff]"
                  : "bg-[#ffffff] text-ink-soft hover:bg-[#e9e9e9] hover:text-[#141414]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="text-[11px] leading-tight text-ink-soft">{dicaDoFoco(nivel)}</span>
      </div>
    </article>
  );
}

export default function ObjetivoFila({
  objetivos,
  cats,
  onAbrir,
  onReordenar,
  onFoco,
}: {
  objetivos: Objetivo[];
  cats: Category[];
  onAbrir: (id: string) => void;
  onReordenar: (ids: string[], objetivoId: string, nota: string) => Promise<string | null>;
  onFoco: (objetivoId: string, semanas: string[], nivel: NivelFoco) => Promise<string | null>;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const semana = semanaAtual();
  const ativos = objetivos
    .filter((o) => o.status === "ativo")
    .sort((a, b) => a.prioridade - b.prioridade);

  function fimDoArrasto(evento: DragEndEvent) {
    const { active, over } = evento;
    if (!over || active.id === over.id) return;
    const ids = ativos.map((o) => o.id);
    const de = ids.indexOf(String(active.id));
    const para = ids.indexOf(String(over.id));
    if (de < 0 || para < 0) return;
    void onReordenar(arrayMove(ids, de, para), String(active.id), "Fila reordenada arrastando.");
  }

  if (ativos.length === 0) {
    return (
      <p className="rounded-[16px] border border-dashed border-[#d9d9d9] bg-[#ffffff] px-4 py-6 text-center text-[12px] text-ink-soft">
        Nenhum objetivo ativo. Crie um novo objetivo ou retome um pausado no arquivo abaixo.
      </p>
    );
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={fimDoArrasto}>
      <SortableContext items={ativos.map((o) => o.id)} strategy={verticalListSortingStrategy}>
        <div className="grid gap-2.5">
          {ativos.map((objetivo) => (
            <LinhaObjetivo
              key={objetivo.id}
              objetivo={objetivo}
              cats={cats}
              semana={semana}
              onAbrir={onAbrir}
              onFoco={onFoco}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
