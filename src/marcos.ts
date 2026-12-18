/**
 * Marcos de um objetivo: estado, ordem e "próximo passo".
 * Aqui não há rede nem JSX — só contas que a tela usa.
 */
import type { MarcoObjetivo, TarefaObjetivo } from "./objetivos";

export type EstadoMarco = "concluido" | "travado" | "aberto";
export type EstadoTarefa = "feita" | "disponivel";

/** Progresso do marco: tarefas concluídas sobre o total. */
export function resumoMarco(marco: MarcoObjetivo) {
  const feitas = marco.tarefas.filter((t) => t.feito).length;
  const total = marco.tarefas.length;
  return {
    feitas,
    total,
    pct: total ? Math.round((feitas / total) * 100) : 0,
    /** Pronto para concluir: todas as tarefas fechadas, mas ainda não concluído. */
    pronto: total > 0 && feitas === total && marco.status !== "concluido",
  };
}

/**
 * Um marco fica "travado" enquanto algum pré-requisito não foi concluído.
 * Travado é aviso, não bloqueio: a tela deixa avançar e concluir mesmo assim.
 */
export function estadoDoMarco(
  marco: MarcoObjetivo,
  marcos: MarcoObjetivo[],
): { estado: EstadoMarco; travadoPor: MarcoObjetivo[] } {
  if (marco.status === "concluido") return { estado: "concluido", travadoPor: [] };
  const prerequisitos = marco.dependeDe
    .map((id) => marcos.find((m) => m.id === id))
    .filter((m): m is MarcoObjetivo => Boolean(m));
  const pendentes = prerequisitos.filter((m) => m.status !== "concluido");
  return pendentes.length
    ? { estado: "travado", travadoPor: pendentes }
    : { estado: "aberto", travadoPor: [] };
}

/** Nomes para o aviso "travado por …". */
export function nomesDosMarcos(marcos: MarcoObjetivo[]): string {
  return marcos.map((m) => `“${m.titulo}”`).join(", ");
}

/** A primeira tarefa em aberto é o próximo passo do marco. */
export function proximaTarefa(marco: MarcoObjetivo): TarefaObjetivo | null {
  return marco.tarefas.find((t) => !t.feito) ?? null;
}

/** Tarefas em aberto primeiro; concluídas descem para o fim da lista. */
export function tarefasEmOrdem(marco: MarcoObjetivo): TarefaObjetivo[] {
  return [
    ...marco.tarefas.filter((t) => !t.feito),
    ...marco.tarefas.filter((t) => t.feito),
  ];
}

/** Marcos concluídos ficam por último; a posição define o resto. */
export function marcosEmOrdem(marcos: MarcoObjetivo[]): MarcoObjetivo[] {
  return [...marcos].sort((a, b) => {
    if (a.status === "concluido" && b.status !== "concluido") return 1;
    if (b.status === "concluido" && a.status !== "concluido") return -1;
    return a.posicao - b.posicao || a.titulo.localeCompare(b.titulo);
  });
}

/** Próximo rumo do objetivo: a primeira tarefa aberta de um marco disponível. */
export function proximoPasso(marcos: MarcoObjetivo[]): { tarefa: TarefaObjetivo; marco: MarcoObjetivo } | null {
  for (const marco of marcosEmOrdem(marcos)) {
    if (marco.status === "concluido") continue;
    const { estado } = estadoDoMarco(marco, marcos);
    if (estado === "travado") continue;
    const tarefa = proximaTarefa(marco);
    if (tarefa) return { tarefa, marco };
  }
  return null;
}

/**
 * Cor por categoria de documento. Categoria é dado do usuário (texto livre),
 * então a cor é só um indicador estável — nunca um token de marca.
 */
const CORES_CATEGORIA = ["#33607f", "#a4552f", "#52705c", "#8a6a1f", "#6b4f7a", "#7a3b3b"];

export function corDaCategoria(nome: string): string {
  const limpo = nome.trim().toLowerCase();
  if (!limpo) return "#d9d9d9";
  let soma = 0;
  for (let i = 0; i < limpo.length; i++) soma = (soma * 31 + limpo.charCodeAt(i)) % 9973;
  return CORES_CATEGORIA[soma % CORES_CATEGORIA.length];
}
