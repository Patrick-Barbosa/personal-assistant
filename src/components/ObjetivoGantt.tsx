/**
 * Gantt de foco: linhas = objetivos, colunas = semanas ou meses.
 * Pintar é a decisão central ("onde a energia vai"), não uma métrica.
 * Arrastar pinta um período; clicar (ou Enter) pinta uma célula.
 */
import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { addWeeks, format, parseISO } from "date-fns";
import { ChevronRight } from "lucide-react";
import type { Category } from "../types";
import { categoryColor } from "../types";
import type { NivelFoco, Objetivo } from "../objetivos";
import { NIVEIS_FOCO, focoNaSemana, semanaAtual } from "../objetivos";

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]";
const TOTAL_SEMANAS = 52;
const SEMANAS_VISIVEIS = 18;
const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MESES_LONGOS = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

type Escala = "semanas" | "meses";

interface Mes {
  ym: string;
  ano: number;
  mes: number;
  semanas: number[];
}

function nivelDe(objetivo: Objetivo, semana: string): NivelFoco | null {
  return focoNaSemana(objetivo, semana);
}

function rotuloNivel(nivel: NivelFoco | null): string {
  return NIVEIS_FOCO.find((n) => n.id === nivel)?.label ?? "Sem foco";
}

export default function ObjetivoGantt({
  objetivos,
  cats,
  onFoco,
}: {
  objetivos: Objetivo[];
  cats: Category[];
  onFoco: (objetivoId: string, semanas: string[], nivel: NivelFoco) => Promise<string | null>;
}) {
  const inicio = useMemo(() => parseISO(semanaAtual()), []);
  const semanas = useMemo(
    () => Array.from({ length: TOTAL_SEMANAS }, (_, i) => format(addWeeks(inicio, i), "yyyy-MM-dd")),
    [inicio],
  );
  const meses = useMemo<Mes[]>(() => {
    const lista: Mes[] = [];
    semanas.forEach((semana, indice) => {
      const d = parseISO(semana);
      const ym = format(d, "yyyy-MM");
      const ultimo = lista[lista.length - 1];
      if (ultimo && ultimo.ym === ym) ultimo.semanas.push(indice);
      else lista.push({ ym, ano: d.getFullYear(), mes: d.getMonth(), semanas: [indice] });
    });
    return lista;
  }, [semanas]);

  const [escala, setEscala] = useState<Escala>("meses");
  const [pincel, setPincel] = useState<NivelFoco>("alto");
  const [arrasto, setArrasto] = useState<{
    objetivoId: string;
    inicio: number;
    fim: number;
    total: number;
  } | null>(null);
  const arrastoRef = useRef<typeof arrasto>(null);

  const ativos = objetivos.filter((o) => o.status === "ativo");

  function aplicar(objetivoId: string, lo: number, hi: number) {
    const semanasAlvo =
      escala === "semanas"
        ? semanas.slice(lo, hi + 1)
        : meses.slice(lo, hi + 1).flatMap((m) => m.semanas.map((i) => semanas[i]));
    if (semanasAlvo.length === 0) return;
    void onFoco(objetivoId, semanasAlvo, pincel);
  }

  function comecar(
    e: ReactPointerEvent<HTMLButtonElement>,
    objetivoId: string,
    indice: number,
    total: number,
    track: HTMLDivElement,
  ) {
    if (e.button !== 0) return;
    e.preventDefault();
    const estado = { objetivoId, inicio: indice, fim: indice, total };
    arrastoRef.current = estado;
    setArrasto(estado);

    function mover(ev: PointerEvent) {
      const atual = arrastoRef.current;
      if (!atual) return;
      const rect = track.getBoundingClientRect();
      const pos = Math.floor(((ev.clientX - rect.left) / rect.width) * atual.total);
      const fim = Math.max(0, Math.min(atual.total - 1, pos));
      if (fim === atual.fim) return;
      const proximo = { ...atual, fim };
      arrastoRef.current = proximo;
      setArrasto(proximo);
    }

    function soltar() {
      window.removeEventListener("pointermove", mover);
      const atual = arrastoRef.current;
      arrastoRef.current = null;
      setArrasto(null);
      if (!atual) return;
      aplicar(atual.objetivoId, Math.min(atual.inicio, atual.fim), Math.max(atual.inicio, atual.fim));
    }

    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar, { once: true });
  }

  function preview() {
    if (!arrasto) return null;
    const lo = Math.min(arrasto.inicio, arrasto.fim);
    const hi = Math.max(arrasto.inicio, arrasto.fim);
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-[9px] z-[4] h-[26px] rounded-[8px] border-[1.5px] border-dashed border-[#141414]"
        style={{
          left: `calc(${(lo / arrasto.total) * 100}% + 1px)`,
          width: `calc(${((hi - lo + 1) / arrasto.total) * 100}% - 2px)`,
        }}
      />
    );
  }

  if (ativos.length === 0) {
    return (
      <p className="rounded-[16px] border border-dashed border-[#d9d9d9] bg-[#ffffff] px-4 py-6 text-center text-[12px] text-ink-soft">
        Nenhum objetivo ativo para planejar. Crie um objetivo para pintar o foco.
      </p>
    );
  }

  const colunas = escala === "semanas" ? SEMANAS_VISIVEIS : meses.length;

  return (
    <details className="mt-3 overflow-hidden rounded-[16px] border border-[#d9d9d9] bg-[#ffffff]" open>
      <summary className={`flex cursor-pointer list-none flex-wrap items-center gap-2 px-4 py-3 text-[13px] text-ink-soft transition-colors hover:text-[#141414] ${FOCUS}`}>
        <ChevronRight size={12} aria-hidden="true" />
        <span>Planejar o foco</span>
        <span className="flim-nav text-ink-soft">semanas e meses</span>
        <span className="ml-auto flim-nav text-ink-soft">foco por objetivo</span>
      </summary>

      <div className="border-t border-[#d9d9d9] px-4 py-3">
        <div className="mb-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-1.5">
            <span className="flim-nav text-ink-soft">Pintar</span>
            <div className="grid grid-cols-3 overflow-hidden rounded-[8px] border border-[#d9d9d9]" role="group" aria-label="Nível de foco a pintar">
              {NIVEIS_FOCO.map((nivel, i) => (
                <button
                  key={nivel.id}
                  type="button"
                  onClick={() => setPincel(nivel.id)}
                  aria-pressed={pincel === nivel.id}
                  className={`px-2.5 py-1 flim-nav transition-colors ${FOCUS} ${
                    i > 0 ? "border-l border-[#d9d9d9]" : ""
                  } ${pincel === nivel.id ? "bg-[#141414] text-[#ffffff]" : "bg-[#ffffff] text-ink-soft hover:bg-[#e9e9e9] hover:text-[#141414]"}`}
                >
                  {nivel.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="flim-nav text-ink-soft">Ver</span>
            <div className="grid grid-cols-2 overflow-hidden rounded-[8px] border border-[#d9d9d9]" role="group" aria-label="Escala do planejamento">
              {(["semanas", "meses"] as const).map((valor, i) => (
                <button
                  key={valor}
                  type="button"
                  onClick={() => setEscala(valor)}
                  aria-pressed={escala === valor}
                  className={`px-2.5 py-1 flim-nav transition-colors ${FOCUS} ${
                    i > 0 ? "border-l border-[#d9d9d9]" : ""
                  } ${escala === valor ? "bg-[#141414] text-[#ffffff]" : "bg-[#ffffff] text-ink-soft hover:bg-[#e9e9e9] hover:text-[#141414]"}`}
                >
                  {valor === "semanas" ? "Semanas" : "Meses"}
                </button>
              ))}
            </div>
          </div>

          <span className="ml-auto text-[11px] text-ink-soft">
            Arraste na linha do objetivo para pintar um período.
          </span>
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="min-w-[960px]" role="group" aria-label="Foco por objetivo ao longo do tempo">
            <div className="grid grid-cols-[170px_minmax(0,1fr)]">
              <div className="sticky left-0 z-[6] flex items-end bg-[#ffffff] px-2 pb-1 flim-nav text-ink-soft" />
              <div
                className="grid border-l border-[#d9d9d9]"
                style={{ gridTemplateColumns: `repeat(${colunas}, minmax(0, 1fr))` }}
              >
                {escala === "semanas"
                  ? (() => {
                      const grupos: { ym: string; label: string; span: number }[] = [];
                      for (let i = 0; i < SEMANAS_VISIVEIS; i++) {
                        const d = parseISO(semanas[i]);
                        const ym = format(d, "yyyy-MM");
                        const ultimo = grupos[grupos.length - 1];
                        if (ultimo && ultimo.ym === ym) ultimo.span += 1;
                        else
                          grupos.push({
                            ym,
                            label:
                              !ultimo || parseISO(semanas[i - 1]).getFullYear() !== d.getFullYear()
                                ? `${MESES_CURTOS[d.getMonth()]} ${d.getFullYear()}`
                                : MESES_CURTOS[d.getMonth()],
                            span: 1,
                          });
                      }
                      return grupos.map((g) => (
                        <div
                          key={g.ym}
                          style={{ gridColumn: `span ${g.span}` }}
                          className="border-b border-l border-[#d9d9d9] px-1 py-1 text-center first:border-l-0 flim-nav text-ink-soft"
                        >
                          {g.label}
                        </div>
                      ));
                    })()
                  : (() => {
                      const anos: { ano: number; span: number }[] = [];
                      for (const mes of meses) {
                        const ultimo = anos[anos.length - 1];
                        if (ultimo && ultimo.ano === mes.ano) ultimo.span += 1;
                        else anos.push({ ano: mes.ano, span: 1 });
                      }
                      return anos.map((a) => (
                        <div
                          key={a.ano}
                          style={{ gridColumn: `span ${a.span}` }}
                          className="border-b border-l border-[#d9d9d9] px-1 py-1 text-center first:border-l-0 flim-nav text-[#141414]"
                        >
                          {a.ano}
                        </div>
                      ));
                    })()}
              </div>
            </div>

            <div className="grid grid-cols-[170px_minmax(0,1fr)]">
              <div className="sticky left-0 z-[6] flex items-end bg-[#ffffff] px-0 pb-1 flim-nav text-ink-soft">
                Objetivo
              </div>
              <div
                className="grid border-l border-[#d9d9d9]"
                style={{ gridTemplateColumns: `repeat(${colunas}, minmax(0, 1fr))` }}
              >
                {escala === "semanas"
                  ? semanas.slice(0, SEMANAS_VISIVEIS).map((semana, i) => (
                      <div
                        key={semana}
                        className={`border-b border-l border-[#d9d9d9] px-0.5 py-1 text-center text-[11px] first:border-l-0 ${
                          i === 0 ? "font-bold text-[#141414]" : "text-ink-soft"
                        }`}
                      >
                        {format(parseISO(semana), "dd/MM")}
                      </div>
                    ))
                  : meses.map((mes, i) => (
                      <div
                        key={mes.ym}
                        className={`border-b border-l border-[#d9d9d9] px-0.5 py-1 text-center text-[11px] uppercase first:border-l-0 ${
                          i === 0 ? "font-bold text-[#141414]" : "text-ink-soft"
                        }`}
                      >
                        {MESES_CURTOS[mes.mes]}
                      </div>
                    ))}
              </div>
            </div>

            {ativos.map((objetivo) => {
              const cor = categoryColor(objetivo.categoria, cats);
              const faixas: {
                nivel: NivelFoco;
                inicio: number;
                fim: number;
                left?: number;
                width?: number;
              }[] = (() => {
                if (escala === "semanas") {
                  const lista: { nivel: NivelFoco; inicio: number; fim: number }[] = [];
                  let i = 0;
                  while (i < SEMANAS_VISIVEIS) {
                    const nivel = nivelDe(objetivo, semanas[i]);
                    if (!nivel || nivel === "zero") {
                      i += 1;
                      continue;
                    }
                    let j = i;
                    while (j + 1 < SEMANAS_VISIVEIS && nivelDe(objetivo, semanas[j + 1]) === nivel) j += 1;
                    lista.push({ nivel, inicio: i, fim: j });
                    i = j + 1;
                  }
                  return lista;
                }

                const posicao = new Map<number, { left: number; width: number }>();
                meses.forEach((mes, mi) => {
                  mes.semanas.forEach((semana, idx) => {
                    posicao.set(semana, {
                      left: (mi + idx / mes.semanas.length) / meses.length,
                      width: 1 / (mes.semanas.length * meses.length),
                    });
                  });
                });
                const lista: { nivel: NivelFoco; inicio: number; fim: number }[] = [];
                let wi = 0;
                while (wi < TOTAL_SEMANAS) {
                  const nivel = nivelDe(objetivo, semanas[wi]);
                  if (!nivel || nivel === "zero") {
                    wi += 1;
                    continue;
                  }
                  let wj = wi;
                  while (wj + 1 < TOTAL_SEMANAS && nivelDe(objetivo, semanas[wj + 1]) === nivel) wj += 1;
                  lista.push({ nivel, inicio: wi, fim: wj });
                  wi = wj + 1;
                }
                return lista.map((faixa) => {
                  const first = posicao.get(faixa.inicio);
                  const last = posicao.get(faixa.fim);
                  return {
                    ...faixa,
                    left: first?.left ?? 0,
                    width: first && last ? last.left + last.width - first.left : 0,
                  };
                });
              })();

              return (
                <div key={objetivo.id} className="grid grid-cols-[170px_minmax(0,1fr)] border-t border-[#d9d9d9]">
                  <div className="sticky left-0 z-[6] flex min-w-0 items-center gap-1.5 bg-[#ffffff] pr-2.5 text-[12px] font-semibold text-[#141414]">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: cor }}
                    />
                    <span className="truncate">{objetivo.titulo}</span>
                  </div>

                  <div
                    className={`relative h-11 border-l border-[#d9d9d9] ${
                      arrasto?.objetivoId === objetivo.id ? "cursor-ew-resize" : "cursor-crosshair"
                    }`}
                    style={{ touchAction: "none", userSelect: "none" }}
                  >
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 z-[1] grid"
                      style={{ gridTemplateColumns: `repeat(${colunas}, minmax(0, 1fr))` }}
                    >
                      {Array.from({ length: colunas }, (_, i) => (
                        <span key={i} className="border-l border-[#d9d9d9] first:border-l-0" />
                      ))}
                    </div>

                    <div className="pointer-events-none absolute inset-0 z-[2]">
                      {faixas.map((faixa) => {
                        const semanasNaFaixa = faixa.fim - faixa.inicio + 1;
                        const esquerda =
                          escala === "semanas"
                            ? (faixa.inicio / SEMANAS_VISIVEIS) * 100
                            : (faixa.left ?? 0) * 100;
                        const largura =
                          escala === "semanas"
                            ? (semanasNaFaixa / SEMANAS_VISIVEIS) * 100
                            : (faixa.width ?? 0) * 100;
                        const mostrarRotulo =
                          escala === "semanas" ? semanasNaFaixa >= 2 : semanasNaFaixa >= 4;
                        return (
                          <div
                            key={`${faixa.inicio}-${faixa.fim}`}
                            title={`${objetivo.titulo} · ${format(parseISO(semanas[faixa.inicio]), "dd/MM")} a ${format(
                              parseISO(semanas[faixa.fim]),
                              "dd/MM",
                            )} · ${rotuloNivel(faixa.nivel)}`}
                            className={`absolute top-[10px] flex h-6 items-center justify-center overflow-hidden rounded-[8px] px-1 flim-nav ${
                              faixa.nivel === "alto"
                                ? "bg-[#141414] text-[#ffffff]"
                                : "border border-[#141414] bg-[#e9e9e9] text-[#141414]"
                            }`}
                            style={{
                              left: `calc(${esquerda}% + 1px)`,
                              width: `calc(${largura}% - 2px)`,
                            }}
                          >
                            {mostrarRotulo && (
                              <span className="truncate">{faixa.nivel === "alto" ? "Alto" : "Pouco"}</span>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div
                      className="absolute inset-0 z-[3] grid"
                      style={{ gridTemplateColumns: `repeat(${colunas}, minmax(0, 1fr))` }}
                    >
                      {Array.from({ length: colunas }, (_, i) => {
                        const semana = semanas[i];
                        const mes = meses[i];
                        const rotulo =
                          escala === "semanas"
                            ? `semana de ${format(parseISO(semana), "dd/MM")}`
                            : `${MESES_LONGOS[mes.mes]} de ${mes.ano}`;
                        return (
                          <button
                            key={i}
                            type="button"
                            onPointerDown={(e) =>
                              comecar(e, objetivo.id, i, colunas, e.currentTarget.parentElement!.parentElement as HTMLDivElement)
                            }
                            onClick={(e) => {
                              if (e.detail !== 0) return;
                              aplicar(objetivo.id, i, i);
                            }}
                            aria-label={`${objetivo.titulo}, ${rotulo}: foco ${rotuloNivel(
                              escala === "semanas" ? nivelDe(objetivo, semana) : nivelDe(objetivo, semanas[mes.semanas[0]]),
                            )}`}
                            title={`${objetivo.titulo} · ${rotulo} · ${rotuloNivel(
                              escala === "semanas" ? nivelDe(objetivo, semana) : nivelDe(objetivo, semanas[mes.semanas[0]]),
                            )}`}
                            className={`relative min-w-0 cursor-crosshair border-0 bg-transparent p-0 hover:outline hover:outline-1 hover:-outline-offset-1 hover:outline-dashed hover:outline-ink-soft ${FOCUS}`}
                          />
                        );
                      })}
                    </div>

                    {arrasto?.objetivoId === objetivo.id && preview()}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-2 border-t border-[#d9d9d9] pt-2.5 text-[11px] text-ink-soft">
          <span className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="h-2.5 w-4 rounded-[8px] bg-[#141414]" /> Alto
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="h-2.5 w-4 rounded-[8px] border border-[#141414] bg-[#e9e9e9]" /> Pouco
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="h-2.5 w-4 rounded-[8px] border border-dashed border-[#d9d9d9]" /> Zero
          </span>
          <span className="ml-auto">
            No modo Meses, pintar um mês pinta as semanas dele. Zero só tira da disputa.
          </span>
        </div>
      </div>
    </details>
  );
}
