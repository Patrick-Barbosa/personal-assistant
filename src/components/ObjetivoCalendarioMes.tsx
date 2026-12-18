/**
 * Calendário do mês: planeja tarefas arrastando para um dia.
 * Um mesmo componente serve ao objetivo (só as tarefas dele) e à visão geral
 * (tarefas de todos os objetivos ativos). "Sem data" é a bandeja de entrada.
 */
import { useMemo, useState, type DragEvent, type ReactNode } from "react";
import {
  addDays,
  addMonths,
  format,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  endOfMonth,
  endOfWeek,
} from "date-fns";
import { ChevronLeft, ChevronRight, GripVertical } from "lucide-react";
import type { Category } from "../types";
import { categoryColor } from "../types";
import type { Objetivo, TarefaObjetivo } from "../objetivos";
import { HOJE_ISO, MES_ATUAL, dataDaTarefa, rotuloMesLongo } from "../objetivos";

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]";
const BTN_NAV = `inline-flex h-7 w-7 items-center justify-center rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] text-[#141414] transition-colors hover:border-[#141414] ${FOCUS}`;
const BTN_HOJE = `flim-nav inline-flex h-7 items-center rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-2 text-[11px] text-[#141414] transition-colors hover:border-[#141414] ${FOCUS}`;
const SEMANA = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const MIME = "application/x-tiba-task";

export interface ItemCalendario {
  tarefa: TarefaObjetivo;
  objetivo: Objetivo;
}

function mesDe(iso: string): string {
  return iso.slice(0, 7);
}

function somarDia(iso: string, dias: number): string {
  return format(addDays(parseISO(iso), dias), "yyyy-MM-dd");
}

function Chip({
  item,
  cats,
  onAbrir,
  onMover,
  compacto,
  concluida,
  onArrastarInicio,
  onArrastarFim,
}: {
  item: ItemCalendario;
  cats: Category[];
  onAbrir?: (item: ItemCalendario) => void;
  onMover: (item: ItemCalendario, data: string | null) => void;
  compacto?: boolean;
  concluida?: boolean;
  onArrastarInicio?: () => void;
  onArrastarFim?: () => void;
}) {
  const { tarefa, objetivo } = item;

  function iniciarArrasto(e: DragEvent<HTMLButtonElement>) {
    if (tarefa.feito) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData(MIME, tarefa.id);
    e.dataTransfer.setData("text/plain", tarefa.id);
    e.dataTransfer.effectAllowed = "move";
    onArrastarInicio?.();
  }

  return (
    <button
      type="button"
      draggable={!tarefa.feito}
      onDragStart={iniciarArrasto}
      onDragEnd={onArrastarFim}
      onClick={() => onAbrir?.(item)}
      onKeyDown={(e) => {
        if (tarefa.feito || !e.altKey) return;
        const passo =
          e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" ? -7 : e.key === "ArrowDown" ? 7 : 0;
        const dia = dataDaTarefa(tarefa);
        if (!passo || !dia) return;
        e.preventDefault();
        onMover(item, somarDia(dia, passo));
      }}
      title={`${objetivo.titulo} · ${tarefa.titulo}${tarefa.feito ? " · concluída" : " · arraste para outro dia"}`}
      aria-label={`${tarefa.titulo}, de ${objetivo.titulo}${tarefa.feito ? ", concluída" : ", arraste para planejar; use Alt e as setas para mudar de dia"}`}
      className={`group flex w-full min-w-0 items-center gap-1 rounded-[12px] border border-transparent bg-[#e9e9e9] px-1.5 py-0.5 text-left text-[11px] leading-tight text-[#141414] transition-colors hover:border-[#141414] ${
        compacto ? "py-0.5" : "py-1"
      } ${tarefa.feito || concluida ? "text-ink-soft line-through" : "cursor-grab active:cursor-grabbing"} ${FOCUS}`}
    >
      {!tarefa.feito && (
        <GripVertical
          size={9}
          aria-hidden="true"
          className="hidden shrink-0 text-ink-soft group-hover:block"
        />
      )}
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: categoryColor(objetivo.categoria, cats) }}
      />
      <span className="min-w-0 truncate">{tarefa.titulo}</span>
    </button>
  );
}

export default function ObjetivoCalendarioMes({
  mes,
  onMes,
  itens,
  cats,
  onMover,
  onAbrir,
  compacto = false,
  legenda,
  mostrarBandeja = true,
  dicaBandeja = "Arraste para um dia — o dia define a semana da tarefa.",
  className = "",
}: {
  mes: string;
  onMes: (mes: string) => void;
  itens: ItemCalendario[];
  cats: Category[];
  onMover: (item: ItemCalendario, data: string | null) => void;
  onAbrir?: (item: ItemCalendario) => void;
  compacto?: boolean;
  legenda?: ReactNode;
  mostrarBandeja?: boolean;
  dicaBandeja?: string;
  className?: string;
}) {
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);

  const porDia = useMemo(() => {
    const mapa = new Map<string, ItemCalendario[]>();
    for (const item of itens) {
      const dia = dataDaTarefa(item.tarefa);
      if (!dia) continue;
      const lista = mapa.get(dia) ?? [];
      lista.push(item);
      mapa.set(dia, lista);
    }
    for (const lista of mapa.values()) {
      lista.sort((a, b) => Number(a.tarefa.feito) - Number(b.tarefa.feito) || a.tarefa.titulo.localeCompare(b.tarefa.titulo));
    }
    return mapa;
  }, [itens]);

  const semData = useMemo(
    () =>
      itens
        .filter((i) => !i.tarefa.feito && !dataDaTarefa(i.tarefa))
        .sort((a, b) => a.objetivo.titulo.localeCompare(b.objetivo.titulo) || a.tarefa.titulo.localeCompare(b.tarefa.titulo)),
    [itens],
  );

  const dias = useMemo(() => {
    const inicio = startOfWeek(startOfMonth(parseISO(`${mes}-01`)), { weekStartsOn: 1 });
    const fim = endOfWeek(endOfMonth(parseISO(`${mes}-01`)), { weekStartsOn: 1 });
    const lista: string[] = [];
    for (let d = inicio; d <= fim; d = addDays(d, 1)) lista.push(format(d, "yyyy-MM-dd"));
    return lista;
  }, [mes]);

  const semanas = useMemo(() => {
    const lista: string[][] = [];
    for (let i = 0; i < dias.length; i += 7) lista.push(dias.slice(i, i + 7));
    return lista;
  }, [dias]);

  const objetivosNaLegenda = useMemo(() => {
    const vistos = new Map<string, Category>();
    for (const item of itens) {
      if (!vistos.has(item.objetivo.id)) {
        vistos.set(item.objetivo.id, {
          id: item.objetivo.categoria,
          nome: item.objetivo.titulo,
          cor: categoryColor(item.objetivo.categoria, cats),
        });
      }
    }
    return [...vistos.values()];
  }, [itens, cats]);

  function pegar(e: DragEvent<HTMLDivElement>): ItemCalendario | null {
    const id = e.dataTransfer.getData(MIME) || e.dataTransfer.getData("text/plain");
    return itens.find((i) => i.tarefa.id === id) ?? null;
  }

  function soltar(e: DragEvent<HTMLDivElement>, dia: string | null) {
    e.preventDefault();
    setSobre(null);
    setArrastando(null);
    const item = pegar(e);
    if (item) onMover(item, dia);
  }

  function limiteDia() {
    return compacto ? 3 : 3;
  }

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className={`font-bold text-[#141414] ${compacto ? "text-[15px]" : "text-lg"}`}>
          {rotuloMesLongo(mes)}
        </h3>
        <div className="flex items-center gap-1" aria-label="Navegação do mês">
          <button
            type="button"
            onClick={() => onMes(format(addMonths(parseISO(`${mes}-01`), -1), "yyyy-MM"))}
            aria-label="Mês anterior"
            className={BTN_NAV}
          >
            <ChevronLeft size={14} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => onMes(MES_ATUAL)} className={BTN_HOJE}>
            Hoje
          </button>
          <button
            type="button"
            onClick={() => onMes(format(addMonths(parseISO(`${mes}-01`), 1), "yyyy-MM"))}
            aria-label="Próximo mês"
            className={BTN_NAV}
          >
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-soft">
          {legenda}
          {!legenda &&
            objetivosNaLegenda.slice(0, 5).map((c) => (
              <span key={c.id + c.nome} className="inline-flex items-center gap-1">
                <i aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: c.cor }} />
                {c.nome}
              </span>
            ))}
        </div>
      </div>

      <div
        className={`mt-2 overflow-hidden rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] ${
          arrastando ? "border-[#141414]" : ""
        }`}
        role="grid"
        aria-label={`Calendário de ${rotuloMesLongo(mes)}`}
      >
        <div className="grid grid-cols-7 border-b border-[#d9d9d9]" role="row">
          {SEMANA.map((dia) => (
            <span
              key={dia}
              role="columnheader"
              className="border-l border-[#d9d9d9] px-2 py-1.5 first:border-l-0 flim-nav text-ink-soft"
            >
              {dia}
            </span>
          ))}
        </div>
        <div>
          {semanas.map((semanaDias, si) => (
            <div key={si} className="grid grid-cols-7" role="row">
              {semanaDias.map((dia, di) => {
                const noMes = isSameMonth(parseISO(dia), parseISO(`${mes}-01`));
                const hoje = dia === HOJE_ISO;
                const tarefas = porDia.get(dia) ?? [];
                const visiveis = tarefas.slice(0, limiteDia());
                const resto = tarefas.length - visiveis.length;
                const ativo = sobre === dia && arrastando !== null;
                return (
                  <div
                    key={dia}
                    role="gridcell"
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      setSobre(dia);
                    }}
                    onDragLeave={() => setSobre((atual) => (atual === dia ? null : atual))}
                    onDrop={(e) => soltar(e, dia)}
                    className={`flex flex-col gap-0.5 border-t border-l border-[#d9d9d9] ${
                      compacto ? "min-h-[64px] px-1 py-1" : "min-h-[96px] px-1.5 py-1.5"
                    } ${di === 0 ? "border-l-0" : ""} ${noMes ? "bg-[#ffffff]" : "bg-[#f5f5f5]"} ${
                      ativo ? "bg-[#e9e9e9] outline outline-2 -outline-offset-2 outline-[#141414]" : ""
                    } ${hoje ? "outline outline-2 -outline-offset-2 outline-[#141414]" : ""}`}
                  >
                    <span
                      className={`mb-0.5 inline-flex items-center text-[11px] tabular-nums ${
                        noMes ? "text-ink-soft" : "text-ink-soft/70"
                      } ${hoje ? "w-fit rounded-full bg-[#141414] px-1.5 py-px text-[#ffffff]" : ""}`}
                    >
                      {Number(dia.slice(8, 10))}
                    </span>
                    {visiveis.map((item) => (
                      <Chip
                        key={item.tarefa.id}
                        item={item}
                        cats={cats}
                        onAbrir={onAbrir}
                        onMover={onMover}
                        compacto={compacto}
                        concluida={!noMes}
                        onArrastarInicio={() => setArrastando(item.tarefa.id)}
                        onArrastarFim={() => {
                          setArrastando(null);
                          setSobre(null);
                        }}
                      />
                    ))}
                    {resto > 0 && (
                      <span className="px-1 text-[11px] text-ink-soft">mais {resto}</span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {mostrarBandeja && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            setSobre("bandeja");
          }}
          onDragLeave={() => setSobre((atual) => (atual === "bandeja" ? null : atual))}
          onDrop={(e) => soltar(e, null)}
          className={`mt-2 rounded-[16px] border bg-[#ffffff] px-3.5 py-2.5 transition-colors ${
            sobre === "bandeja" && arrastando ? "border-[#141414] bg-[#e9e9e9]" : "border-[#d9d9d9]"
          }`}
        >
          <div className="flex flex-wrap items-baseline gap-2">
            <h4 className="text-[13px] font-bold text-[#141414]">Sem data</h4>
            <span className="flim-nav text-ink-soft">{semData.length}</span>
            <span className="ml-auto text-[11px] text-ink-soft">
              {semData.length === 0 ? "Tudo planejado." : dicaBandeja}
            </span>
          </div>
          <div className="mt-1.5 flex min-h-[26px] flex-wrap content-start gap-1.5">
            {semData.length === 0 ? (
              <span className="text-[11.5px] text-ink-soft">Nenhuma tarefa esperando dia.</span>
            ) : (
              semData.map((item) => (
                <div key={item.tarefa.id} className="max-w-[240px]">
                  <Chip
                    item={item}
                    cats={cats}
                    onAbrir={onAbrir}
                    onMover={onMover}
                    compacto
                    onArrastarInicio={() => setArrastando(item.tarefa.id)}
                    onArrastarFim={() => {
                      setArrastando(null);
                      setSobre(null);
                    }}
                  />
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Aviso de fechamento no mês-alvo; a decisão de concluir continua sendo do usuário. */
export function FechamentoDoMes({
  ym,
  onConcluir,
  concluido,
}: {
  ym: string | null;
  onConcluir: () => void;
  concluido: boolean;
}) {
  if (!ym || ym !== MES_ATUAL) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-3 rounded-[16px] border border-[#d9d9d9] border-l-4 border-l-sage bg-[#ffffff] px-4 py-3">
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-bold text-[#141414]">Fechamento do alvo · {rotuloMesLongo(ym)}</h3>
        <p className="mt-0.5 max-w-[70ch] text-[12px] text-ink-soft">
          {concluido
            ? "Este objetivo já foi concluído. O ciclo está encerrado."
            : "O mês-alvo chegou. Revise o que ficou e decida se é hora de concluir — não é obrigatório bater a meta."}
        </p>
      </div>
      {!concluido && (
        <button
          type="button"
          onClick={onConcluir}
          className={`flim-nav inline-flex items-center rounded-[8px] border border-sage bg-sage px-3 py-1.5 text-[#ffffff] transition-opacity hover:opacity-90 ${FOCUS}`}
        >
          Concluir objetivo
        </button>
      )}
    </div>
  );
}
