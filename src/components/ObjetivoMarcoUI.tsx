/**
 * Peças repetidas das telas de marco: barra de progresso, chip de estado e
 * linha de tarefa. A mesma linha aparece no Plano, no Fluxo e no Cofre.
 */
import { Check, BookOpen, NotebookPen } from "lucide-react";
import type { MarcoObjetivo, TarefaObjetivo } from "../objetivos";
import type { EstadoMarco } from "../marcos";

export const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]";

export function Barra({
  pct,
  tone = "ink",
  label,
}: {
  pct: number;
  tone?: "ink" | "sage";
  label: string;
}) {
  const valor = Math.max(0, Math.min(100, pct));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={valor}
      aria-label={label}
      className="h-1.5 w-full overflow-hidden rounded-full bg-[#e9e9e9]"
    >
      <div
        className={`h-full rounded-full ${tone === "sage" ? "bg-sage" : "bg-[#141414]"}`}
        style={{ width: `${valor}%` }}
      />
    </div>
  );
}

/** Estado do marco em uma pílula curta; sage = concluído, amarelo = pronto. */
export function ChipMarco({
  estado,
  pronto,
  compacto = false,
}: {
  estado: EstadoMarco;
  pronto: boolean;
  compacto?: boolean;
}) {
  const texto =
    estado === "concluido"
      ? "concluído"
      : pronto
        ? "pronto para concluir"
        : estado === "travado"
          ? "travado, mas dá para seguir"
          : "em andamento";
  const classe =
    estado === "concluido"
      ? "bg-sage/15 text-sage"
      : pronto
        ? "bg-[#fecc33]/30 text-[#141414]"
        : estado === "travado"
          ? "bg-[#ff8400]/15 text-[#141414]"
          : "border border-[#d9d9d9] bg-[#ffffff] text-[#141414]";

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
        compacto ? "text-[11px]" : "text-[12px]"
      } ${classe}`}
    >
      {estado === "concluido" && <Check size={10} strokeWidth={3} aria-hidden="true" />}
      {texto}
    </span>
  );
}

export function TarefaRow({
  tarefa,
  onToggle,
  onVerNota,
  onAbrirNoCofre,
  destaque = false,
  readOnly = false,
  etiqueta,
  marcos,
  onMover,
}: {
  tarefa: TarefaObjetivo;
  onToggle: () => void;
  onVerNota: () => void;
  onAbrirNoCofre?: () => void;
  destaque?: boolean;
  readOnly?: boolean;
  etiqueta?: string;
  /** Quando informado, a linha ganha um seletor para entrar num marco. */
  marcos?: MarcoObjetivo[];
  onMover?: (marcoId: string) => void;
}) {
  const temNota = Boolean(tarefa.note_md?.trim());
  const quando = tarefa.day_label || (tarefa.semana ? "na semana" : "sem data");

  return (
    <li
      className={`flex items-center gap-2 rounded-[8px] border px-2 py-1.5 ${
        destaque ? "border-[#141414] bg-[#fecc33]/20" : "border-[#e9e9e9] bg-[#ffffff]"
      }`}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={tarefa.feito}
        aria-label={`${tarefa.feito ? "Reabrir" : "Concluir"} ${tarefa.titulo}`}
        onClick={onToggle}
        disabled={readOnly}
        title={readOnly ? "Marco concluído — reabra para editar as tarefas" : undefined}
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border transition-colors disabled:opacity-40 ${FOCUS} ${
          tarefa.feito ? "border-[#141414] bg-[#141414] text-[#ffffff]" : "border-[#141414]/30 bg-[#ffffff]"
        }`}
      >
        {tarefa.feito && <Check size={12} strokeWidth={3} aria-hidden="true" />}
      </button>

      <button
        type="button"
        onClick={onVerNota}
        title={temNota ? "Abrir a nota desta tarefa" : "Escrever uma nota nesta tarefa"}
        className={`flex min-w-0 flex-1 items-center gap-1.5 text-left ${FOCUS} rounded-[6px]`}
      >
        {etiqueta && (
          <span className="shrink-0 rounded-[6px] bg-[#141414] px-1.5 py-px text-[11px] font-bold text-[#ffffff]">
            {etiqueta}
          </span>
        )}
        <span
          className={`min-w-0 truncate text-sm ${
            tarefa.feito ? "text-ink-soft line-through" : "text-[#141414]"
          }`}
        >
          {tarefa.titulo}
        </span>
        {temNota && <NotebookPen size={11} aria-hidden="true" className="shrink-0 text-sage" />}
      </button>

      <span className="shrink-0 text-[11px] text-ink-soft">{quando}</span>

      {onMover && marcos && marcos.length > 0 && (
        <select
          value=""
          onChange={(e) => {
            if (e.target.value) onMover(e.target.value);
          }}
          disabled={readOnly}
          aria-label={`Mover ${tarefa.titulo} para um marco`}
          title="Mover para um marco"
          className={`w-[88px] shrink-0 rounded-[6px] border border-[#d9d9d9] bg-[#ffffff] px-1 py-0.5 text-[11px] text-ink-soft outline-none transition-colors hover:border-[#141414] focus:border-[#141414] ${FOCUS}`}
        >
          <option value="">mover…</option>
          {marcos.map((m) => (
            <option key={m.id} value={m.id}>
              {m.titulo}
            </option>
          ))}
        </select>
      )}

      {onAbrirNoCofre && (
        <button
          type="button"
          onClick={onAbrirNoCofre}
          title="Abrir no cofre deste marco"
          aria-label={`Abrir ${tarefa.titulo} no cofre`}
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-ink-soft transition-colors hover:bg-[#e9e9e9] hover:text-[#141414] ${FOCUS}`}
        >
          <BookOpen size={12} aria-hidden="true" />
        </button>
      )}
    </li>
  );
}
