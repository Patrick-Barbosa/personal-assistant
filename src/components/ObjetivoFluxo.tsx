/**
 * Fluxo dos marcos: o caminho do objetivo em colunas de pré-requisito.
 * A seta sai de quem libera e aponta para quem é liberado; dependência é aviso,
 * não cadeado. Duplo clique (ou o botão do cartão) abre o cofre do marco.
 */
import { Check, Lock } from "lucide-react";
import { INK_SOFT, SAGE } from "../theme";
import type { MarcoObjetivo } from "../objetivos";
import { estadoDoMarco, nomesDosMarcos, resumoMarco } from "../marcos";
import { Barra, FOCUS } from "./ObjetivoMarcoUI";

const CARD = "rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-4";
const BTN_LINK =
  "inline-flex items-center gap-1 rounded-[6px] text-[12px] font-semibold text-[#141414] underline-offset-2 hover:underline";

const M_W = 236;
const M_H = 112;
const M_GAP_X = 56;
const M_GAP_Y = 22;

function NoDoFluxo({
  marco,
  todosMarcos,
  posicao,
  selecionado,
  onSelecionar,
  onAbrir,
}: {
  marco: MarcoObjetivo;
  todosMarcos: MarcoObjetivo[];
  posicao: { x: number; y: number };
  selecionado: boolean;
  onSelecionar: () => void;
  onAbrir: () => void;
}) {
  const { feitas, total, pct } = resumoMarco(marco);
  const { estado, travadoPor } = estadoDoMarco(marco, todosMarcos);
  const concluido = marco.status === "concluido";
  const travado = estado === "travado";

  return (
    <button
      type="button"
      onClick={onSelecionar}
      onDoubleClick={onAbrir}
      aria-pressed={selecionado}
      title={
        travado
          ? `Travado por ${nomesDosMarcos(travadoPor)} · clique duplo abre o cofre`
          : concluido
            ? `${marco.titulo} — concluído · clique duplo abre o cofre`
            : `${marco.titulo} — disponível · clique duplo abre o cofre`
      }
      className={`absolute flex h-full w-full flex-col rounded-[12px] border p-2.5 text-left transition-colors ${FOCUS} ${
        concluido
          ? "border-sage bg-[#ffffff]"
          : travado
            ? "border-dashed border-[#d9d9d9] bg-[#f5f5f5]"
            : "border-[#141414] bg-[#ffffff] hover:bg-[#f5f5f5]"
      } ${selecionado ? "outline outline-2 outline-offset-2 outline-[#141414]" : ""}`}
      style={{ left: posicao.x, top: posicao.y, width: M_W, height: M_H }}
    >
      <div className="flex items-start gap-1.5">
        <span
          aria-hidden="true"
          className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
            concluido ? "bg-sage" : travado ? "bg-[#d9d9d9]" : "bg-[#141414]"
          }`}
        />
        <p
          className={`line-clamp-2 text-[13px] font-bold leading-snug ${
            travado ? "text-ink-soft" : "text-[#141414]"
          }`}
        >
          {marco.titulo}
        </p>
      </div>
      <p className="mt-1 text-[11px] text-ink-soft">
        {marco.tipo === "essencial" ? "essencial" : "desejável"}
        {marco.alvo ? ` · ${marco.alvo}` : ""}
      </p>
      <div className="mt-auto space-y-1.5">
        <Barra pct={pct} tone={concluido ? "sage" : "ink"} label={`Progresso de ${marco.titulo}`} />
        <div className="flex items-center justify-between gap-2 text-[11px] text-ink-soft">
          <span className="tabular-nums">
            {feitas}/{total}
          </span>
          {concluido ? (
            <span className="inline-flex items-center gap-1 font-semibold text-sage">
              <Check size={11} aria-hidden="true" /> concluído
            </span>
          ) : travado ? (
            <span className="inline-flex min-w-0 items-center gap-1">
              <Lock size={10} aria-hidden="true" className="shrink-0" />
              <span className="truncate">travado por {travadoPor.length}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#141414]" /> disponível
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

/** Liga pontos com cantos arredondados — usado no roteamento ortogonal das setas. */
function caminhoComCurvas(pontos: { x: number; y: number }[], raio = 10): string {
  const limpos = pontos.filter(
    (ponto, i) => i === 0 || ponto.x !== pontos[i - 1].x || ponto.y !== pontos[i - 1].y,
  );
  if (limpos.length < 2) return "";

  let d = `M ${limpos[0].x} ${limpos[0].y}`;
  for (let i = 1; i < limpos.length - 1; i++) {
    const anterior = limpos[i - 1];
    const atual = limpos[i];
    const proximo = limpos[i + 1];
    const entrada = Math.hypot(atual.x - anterior.x, atual.y - anterior.y);
    const saida = Math.hypot(proximo.x - atual.x, proximo.y - atual.y);
    const r = Math.min(raio, entrada / 2, saida / 2);
    if (r < 0.5) {
      d += ` L ${atual.x} ${atual.y}`;
      continue;
    }
    const antes = {
      x: atual.x + ((anterior.x - atual.x) / entrada) * r,
      y: atual.y + ((anterior.y - atual.y) / entrada) * r,
    };
    const depois = {
      x: atual.x + ((proximo.x - atual.x) / saida) * r,
      y: atual.y + ((proximo.y - atual.y) / saida) * r,
    };
    d += ` L ${antes.x} ${antes.y} Q ${atual.x} ${atual.y} ${depois.x} ${depois.y}`;
  }
  const fim = limpos[limpos.length - 1];
  return `${d} L ${fim.x} ${fim.y}`;
}

export default function ObjetivoFluxo({
  marcos,
  selecionado,
  onSelecionar,
  onAbrir,
}: {
  marcos: MarcoObjetivo[];
  selecionado: string | null;
  onSelecionar: (id: string | null) => void;
  onAbrir: (id: string) => void;
}) {
  const niveis = new Map<string, number>();
  const visitando = new Set<string>();

  function nivel(marco: MarcoObjetivo): number {
    const cache = niveis.get(marco.id);
    if (cache !== undefined) return cache;
    if (visitando.has(marco.id)) return 0;
    visitando.add(marco.id);
    const prerequisitos = marco.dependeDe
      .map((id) => marcos.find((m) => m.id === id))
      .filter((m): m is MarcoObjetivo => Boolean(m));
    const valor = prerequisitos.length ? Math.max(...prerequisitos.map((m) => nivel(m) + 1)) : 0;
    visitando.delete(marco.id);
    niveis.set(marco.id, valor);
    return valor;
  }

  const colunas: MarcoObjetivo[][] = [];
  for (const marco of marcos) {
    const n = nivel(marco);
    (colunas[n] ??= []).push(marco);
  }

  const maxLinhas = Math.max(...colunas.map((coluna) => coluna.length), 1);
  const largura = colunas.length * M_W + Math.max(0, colunas.length - 1) * M_GAP_X;
  const altura = maxLinhas * M_H + Math.max(0, maxLinhas - 1) * M_GAP_Y;
  const posicoes = new Map<string, { x: number; y: number }>();

  colunas.forEach((coluna, ci) => {
    const offset = ((maxLinhas - coluna.length) * (M_H + M_GAP_Y)) / 2;
    coluna.forEach((marco, li) => {
      posicoes.set(marco.id, { x: ci * (M_W + M_GAP_X), y: offset + li * (M_H + M_GAP_Y) });
    });
  });

  const ligacoes: {
    id: string;
    origem: { x: number; y: number };
    destino: { x: number; y: number };
    distancia: number;
    concluida: boolean;
    destacada: boolean;
  }[] = [];

  for (const marco of marcos) {
    for (const prerequisitoId of marco.dependeDe) {
      const prerequisito = marcos.find((m) => m.id === prerequisitoId);
      const origem = prerequisito ? posicoes.get(prerequisito.id) : undefined;
      const destino = posicoes.get(marco.id);
      if (!prerequisito || !origem || !destino) continue;
      ligacoes.push({
        id: `${prerequisito.id}-${marco.id}`,
        origem,
        destino,
        distancia: (niveis.get(marco.id) ?? 0) - (niveis.get(prerequisito.id) ?? 0),
        concluida: prerequisito.status === "concluido",
        destacada: selecionado === prerequisito.id || selecionado === marco.id,
      });
    }
  }

  // Setas em ângulo reto, com curva nos cantos: vizinhas desviam no corredor
  // entre colunas; ligações longas contornam por uma faixa abaixo dos cartões.
  let faixas = 0;
  const arestas = ligacoes.map((ligacao) => {
    const sx = ligacao.origem.x + M_W;
    const sy = ligacao.origem.y + M_H / 2;
    const tx = ligacao.destino.x;
    const ty = ligacao.destino.y + M_H / 2;

    let pontos: { x: number; y: number }[];
    if (ligacao.distancia <= 1) {
      const corredor = sx + M_GAP_X / 2;
      pontos = [
        { x: sx, y: sy },
        { x: corredor, y: sy },
        { x: corredor, y: ty },
        { x: tx, y: ty },
      ];
    } else {
      const faixaY = altura + 20 + faixas * 12;
      faixas += 1;
      pontos = [
        { x: sx, y: sy },
        { x: sx + 14, y: sy },
        { x: sx + 14, y: faixaY },
        { x: tx - 14, y: faixaY },
        { x: tx - 14, y: ty },
        { x: tx, y: ty },
      ];
    }

    return { ...ligacao, d: caminhoComCurvas(pontos) };
  });

  const alturaFinal = altura + (faixas > 0 ? 20 + faixas * 12 + 8 : 0);

  const travados = marcos.filter((m) => estadoDoMarco(m, marcos).estado === "travado").length;
  const semLigacao = marcos.filter(
    (m) =>
      m.dependeDe.length === 0 &&
      !marcos.some((outro) => outro.dependeDe.includes(m.id)),
  ).length;

  return (
    <section className={`${CARD} p-4`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flim-nav font-bold text-[#141414]">Fluxo dos marcos</h2>
        <span className="text-[12px] text-ink-soft">
          a seta sai do pré-requisito e aponta para o que ele libera
        </span>
        {selecionado && (
          <button type="button" onClick={() => onSelecionar(null)} className={`ml-auto ${BTN_LINK}`}>
            Limpar seleção
          </button>
        )}
      </div>

      <div className="mt-3 overflow-x-auto rounded-[8px] border border-[#e9e9e9] bg-[#f5f5f5] p-3">
        <div className="relative" style={{ width: largura, height: alturaFinal }}>
          <svg className="absolute inset-0" width={largura} height={alturaFinal} aria-hidden="true">
            <defs>
              <marker
                id="seta-ok"
                viewBox="0 0 8 8"
                refX="7"
                refY="4"
                markerWidth="6"
                markerHeight="6"
                orient="auto"
              >
                <path d="M 0 0 L 8 4 L 0 8 z" fill={SAGE} />
              </marker>
              <marker
                id="seta-pendente"
                viewBox="0 0 8 8"
                refX="7"
                refY="4"
                markerWidth="6"
                markerHeight="6"
                orient="auto"
              >
                <path d="M 0 0 L 8 4 L 0 8 z" fill={INK_SOFT} />
              </marker>
            </defs>
            {arestas.map((aresta) => (
              <path
                key={aresta.id}
                d={aresta.d}
                fill="none"
                stroke={aresta.concluida ? SAGE : INK_SOFT}
                strokeWidth={aresta.destacada ? 2 : 1.5}
                strokeDasharray={aresta.concluida ? undefined : "3 3"}
                markerEnd={`url(#${aresta.concluida ? "seta-ok" : "seta-pendente"})`}
              />
            ))}
          </svg>
          {marcos.map((marco) => {
            const posicao = posicoes.get(marco.id);
            if (!posicao) return null;
            return (
              <NoDoFluxo
                key={marco.id}
                marco={marco}
                todosMarcos={marcos}
                posicao={posicao}
                selecionado={selecionado === marco.id}
                onSelecionar={() => onSelecionar(selecionado === marco.id ? null : marco.id)}
                onAbrir={() => onAbrir(marco.id)}
              />
            );
          })}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-soft">
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#141414]" /> disponível
        </span>
        <span className="inline-flex items-center gap-1">
          <Lock size={11} aria-hidden="true" /> travado
        </span>
        <span className="inline-flex items-center gap-1">
          <Check size={11} aria-hidden="true" className="text-sage" /> concluído
        </span>
        <span>{travados} travados agora</span>
        <span>{semLigacao} sem ligação</span>
      </div>

      <p className="mt-2 max-w-[70ch] text-[12px] text-ink-soft">
        Clique num marco para editar tarefas e ligações logo abaixo. O plano não exige ordem: só
        entra ligação quando uma coisa realmente destrava a outra.
      </p>
    </section>
  );
}
