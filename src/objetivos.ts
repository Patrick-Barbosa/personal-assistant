/**
 * Objetivos de longo prazo: tipos, rótulos e cálculos do que a tela mostra.
 * Persistência e upload ficam em `src/api.ts`; aqui não há chamada de rede.
 */
import {
  addDays,
  addWeeks,
  differenceInCalendarDays,
  differenceInMonths,
  differenceInWeeks,
  format,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
  subWeeks,
} from "date-fns";
import type { Anexo, AnexoNovo } from "./anexos";

export type ObjetivoStatus = "ativo" | "pausado" | "agendado" | "concluido";
export type FiltroObjetivo = "todos" | ObjetivoStatus;

/** Peso do objetivo na semana: alto (mais peso), pouco (manutenção), zero (fora). */
export type NivelFoco = "alto" | "pouco" | "zero";

export interface FocoSemana {
  /** Segunda-feira ISO, yyyy-mm-dd. */
  semana: string;
  nivel: NivelFoco;
}

export interface HistoricoObjetivo {
  id: string;
  tipo: "prioridade" | "status";
  resumo: string;
  /** Motivo curto digitado pelo usuário; vazio = só o registro automático. */
  nota: string;
  createdAt: string;
}

/** Ritmo com que o objetivo é acompanhado e cobrado. */
export type Granularidade = "diaria" | "semanal" | "mensal";

export const GRANULARIDADES: {
  id: Granularidade;
  label: string;
  periodo: string;
  periodoPlural: string;
}[] = [
  { id: "diaria", label: "Diária", periodo: "dia", periodoPlural: "dias" },
  { id: "semanal", label: "Semanal", periodo: "semana", periodoPlural: "semanas" },
  { id: "mensal", label: "Mensal", periodo: "mês", periodoPlural: "meses" },
];

export interface MetricaObjetivo {
  id: string;
  nome: string;
  unidade: string;
  alvo: number;
  ordem: number;
}

export interface ResultadoObjetivo {
  id: string;
  metrica_id: string;
  data: string;
  rotulo: string;
  valor: number;
  nota?: string;
  /** Evidências opcionais: foto, print, PDF, planilha… */
  anexos?: Anexo[];
}

/** Registro de fechamento do objetivo. Concluir não exige bater a meta. */
export interface ConclusaoObjetivo {
  data: string;
  nota: string;
  anexos: Anexo[];
}

export interface TarefaObjetivo {
  id: string;
  titulo: string;
  categoria: string;
  /** Dia planejado ou fallback (conclusão/atualização), yyyy-mm-dd. */
  data: string;
  /** Dia da semana na Semana (Seg…Dom), quando planejada. */
  day_label?: string | null;
  /** Semana ISO (segunda), yyyy-mm-dd. `null` = tarefa sem data, no backlog. */
  semana: string | null;
  /** Anotação da tarefa: onde o achado nasce. */
  note_md?: string;
  contribuicao: number | null;
  feito: boolean;
  done_at: string | null;
  /** Marco a que a tarefa pertence; `null` = solta no objetivo. */
  marco_id?: string | null;
}

export type TipoMarco = "essencial" | "desejavel";

/** Parte do objetivo. Conclusão é manual, com data e nota. */
export interface MarcoObjetivo {
  id: string;
  objetivoId: string;
  titulo: string;
  tipo: TipoMarco;
  status: "aberto" | "concluido";
  /** Alvo descritivo e livre: "2027-01", "até o visto", "antes do edital". */
  alvo: string;
  /** Página do marco em Markdown: o que não pode se perder. */
  notaMd: string;
  conclusaoNota: string;
  concluidoEm: string | null;
  posicao: number;
  /** Dependência é aviso ("este fica melhor depois daquele"), nunca bloqueio. */
  dependeDe: string[];
  tarefas: TarefaObjetivo[];
}

/** O que o formulário envia ao criar/editar um marco. */
export interface DadosMarco {
  titulo: string;
  tipo: TipoMarco;
  alvo: string;
  /** Só a página do marco usa; conclusão tem rota própria. */
  nota_md?: string;
  depende_de?: string[];
}


export interface Objetivo {
  id: string;
  titulo: string;
  descricao: string;
  /** Por que o objetivo importa, separado da descrição prática. */
  motivo: string;
  categoria: string;
  inicio: string;
  /** Marco opcional para se orientar. Não é prazo nem data de cobrança. */
  ancora: string | null;
  granularidade: Granularidade;
  unidadeContribuicao: string;
  metaContribuicaoPeriodo: number;
  metaContribuicaoTotal: number;
  status: ObjetivoStatus;
  /** Mês de retomada (yyyy-mm) quando o status é agendado. */
  retomarEm: string | null;
  /** Posição na fila de prioridade; 1 = primeiro. */
  prioridade: number;
  /** Preenchido quando o objetivo foi concluído; null enquanto aberto. */
  conclusao: ConclusaoObjetivo | null;
  metricas: MetricaObjetivo[];
  resultados: ResultadoObjetivo[];
  tarefas: TarefaObjetivo[];
  /** Partes do objetivo; vazio = objetivo ainda não quebrado em marcos. */
  marcos: MarcoObjetivo[];
  /** Objetivos que precisam ficar prontos antes deste. Aviso, nunca bloqueio. */
  dependeDe: string[];
  /** Todos os documentos do cofre (com ou sem marco). */
  anexos: Anexo[];
  /** Foco definido por semana (só as semanas que têm nível). */
  foco: FocoSemana[];
  /** Mudanças de prioridade/status com motivo, mais recentes primeiro. */
  historico: HistoricoObjetivo[];
  atualizadoEm: string;
}

/** O que o dialog entrega ao salvar um objetivo novo/editado. */
export interface DadosObjetivo {
  titulo: string;
  descricao: string;
  motivo: string;
  categoria: string;
  ancora: string | null;
  granularidade: Granularidade;
  unidadeContribuicao: string;
  metaContribuicaoPeriodo: number;
  metaContribuicaoTotal: number;
  metricas: MetricaObjetivo[];
  /** Ids de objetivos pré-requisito. Aviso, nunca bloqueio. */
  depende_de?: string[];
}

/** Tarefa criada dentro do objetivo. Sem data, fica no backlog. */
export interface DadosTarefaObjetivo {
  titulo: string;
  categoria: string;
  data: string | null;
  contribuicao: number | null;
  /** Marco onde a tarefa nasce; `null` deixa solta no objetivo. */
  marco_id?: string | null;
}

/** Documento novo do cofre: categoria livre e marco opcional. */
export interface DadosDocumento {
  nome: string;
  categoria: string;
  marcoId: string | null;
  anexo: AnexoNovo;
}

/** Tarefa do backlog que pode ser vinculada a um objetivo. */
export interface SugestaoTarefa {
  id: string;
  titulo: string;
  categoria: string;
}

/** Medição enviada pelo dialog; o backend atribui id e anexos. */
export interface DadosResultado {
  metrica_id: string;
  data: string;
  rotulo: string;
  valor: number;
  nota: string;
  anexos: AnexoNovo[];
}

/** Fechamento do objetivo: nota e evidências opcionais. */
export interface DadosConclusao {
  nota: string;
  anexos: AnexoNovo[];
}

const HOJE = new Date();
export const HOJE_ISO = format(HOJE, "yyyy-MM-dd");
export const MES_ATUAL = format(HOJE, "yyyy-MM");

const MESES_LONGOS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const STATUS_LABEL: Record<ObjetivoStatus, string> = {
  ativo: "Ativo",
  pausado: "Pausado",
  agendado: "Agendado",
  concluido: "Concluído",
};

export const NIVEIS_FOCO: { id: NivelFoco; label: string; descricao: string }[] = [
  { id: "alto", label: "Alto", descricao: "mais peso" },
  { id: "pouco", label: "Pouco", descricao: "manutenção" },
  { id: "zero", label: "Zero", descricao: "fora do foco" },
];

const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const compacto = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

/** Dia `offset` dias atrás, yyyy-mm-dd. */
function dataHaDias(offset: number): string {
  return format(subDays(HOJE, offset), "yyyy-MM-dd");
}

export function rotuloStatus(status: ObjetivoStatus): string {
  return STATUS_LABEL[status];
}

export function fmtNumero(valor: number): string {
  return numero.format(valor);
}

export function fmtCompacto(valor: number): string {
  return compacto.format(valor);
}

/** Formata valor + unidade, respeitando R$ e %. */
export function fmtValor(valor: number, unidade: string): string {
  const n = fmtNumero(valor);
  if (unidade === "R$") return `R$ ${n}`;
  if (unidade === "%") return `${n}%`;
  return unidade ? `${n} ${unidade}` : n;
}

/** Delta com sinal, na unidade do objetivo. */
export function fmtDelta(valor: number, unidade: string): string {
  if (unidade === "R$") {
    return `${valor > 0 ? "+" : valor < 0 ? "-" : ""}R$ ${fmtNumero(Math.abs(valor))}`;
  }
  return `${valor > 0 ? "+" : ""}${fmtValor(valor, unidade)}`;
}

export function dataCurta(iso: string): string {
  if (!iso) return "";
  const [ano, mes, dia] = iso.slice(0, 10).split("-");
  return `${dia}/${mes}${ano ? `/${ano}` : ""}`;
}

export function rotuloMes(ym: string): string {
  const [ano, mes] = ym.split("-").map(Number);
  return mes === 1 ? `${MESES_CURTOS[0]}/${String(ano).slice(2)}` : MESES_CURTOS[mes - 1];
}

export function rotuloMesLongo(ym: string): string {
  const [ano, mes] = ym.split("-").map(Number);
  return `${MESES_LONGOS[mes - 1]} de ${ano}`;
}

export function ultimosMeses(quantidade: number): string[] {
  return Array.from({ length: quantidade }, (_, i) => format(subMonths(HOJE, quantidade - 1 - i), "yyyy-MM"));
}

export function contribuicaoTotal(objetivo: Objetivo): number {
  return objetivo.tarefas
    .filter((t) => t.feito && t.contribuicao != null)
    .reduce((soma, t) => soma + (t.contribuicao ?? 0), 0);
}

export function contribuicaoMes(objetivo: Objetivo, ym: string): number {
  return objetivo.tarefas
    .filter((t) => t.feito && t.done_at?.slice(0, 7) === ym && t.contribuicao != null)
    .reduce((soma, t) => soma + (t.contribuicao ?? 0), 0);
}

/** Soma a contribuição concluída entre duas datas (inclusive), yyyy-mm-dd. */
function contribuicaoEntre(objetivo: Objetivo, inicio: string, fim: string): number {
  return objetivo.tarefas
    .filter((t) => {
      if (!t.feito || t.contribuicao == null || !t.done_at) return false;
      const dia = t.done_at.slice(0, 10);
      return dia >= inicio && dia <= fim;
    })
    .reduce((soma, t) => soma + (t.contribuicao ?? 0), 0);
}

function contribuicaoMesAte(objetivo: Objetivo, ym: string, dia: number): number {
  return objetivo.tarefas
    .filter((t) => {
      if (!t.feito || t.contribuicao == null || !t.done_at) return false;
      return t.done_at.slice(0, 7) === ym && Number(t.done_at.slice(8, 10)) <= dia;
    })
    .reduce((soma, t) => soma + (t.contribuicao ?? 0), 0);
}

/** Diferença de contribuição entre o período atual e o anterior, no mesmo recorte. */
export function variacaoPeriodoAnterior(objetivo: Objetivo): { delta: number; rotulo: string } {
  if (objetivo.granularidade === "diaria") {
    const dias = Math.min(7, periodosDeHistorico(objetivo));
    const atual = contribuicaoEntre(objetivo, dataHaDias(dias - 1), HOJE_ISO);
    const anterior = contribuicaoEntre(objetivo, dataHaDias(dias * 2 - 1), dataHaDias(dias));
    return { delta: atual - anterior, rotulo: `vs. ${dias} dias anteriores` };
  }

  if (objetivo.granularidade === "semanal") {
    const inicioAtual = startOfWeek(HOJE, { weekStartsOn: 1 });
    const dias = differenceInCalendarDays(HOJE, inicioAtual) + 1;
    const inicioAnterior = subWeeks(inicioAtual, 1);
    const atual = contribuicaoEntre(objetivo, format(inicioAtual, "yyyy-MM-dd"), HOJE_ISO);
    const anterior = contribuicaoEntre(
      objetivo,
      format(inicioAnterior, "yyyy-MM-dd"),
      format(addDays(inicioAnterior, dias - 1), "yyyy-MM-dd"),
    );
    return { delta: atual - anterior, rotulo: "vs. semana anterior" };
  }

  const anteriorYm = format(subMonths(HOJE, 1), "yyyy-MM");
  const ultimoDiaAnterior = new Date(HOJE.getFullYear(), HOJE.getMonth(), 0).getDate();
  const atual = contribuicaoMesAte(objetivo, MES_ATUAL, HOJE.getDate());
  const anterior = contribuicaoMesAte(objetivo, anteriorYm, Math.min(HOJE.getDate(), ultimoDiaAnterior));
  return { delta: atual - anterior, rotulo: "vs. mês anterior" };
}

export function contribuicaoPorMes(
  objetivo: Objetivo,
  quantidade: number,
): { mes: string; rotulo: string; valor: number }[] {
  return ultimosMeses(quantidade).map((mes) => ({
    mes,
    rotulo: rotuloMes(mes),
    valor: contribuicaoMes(objetivo, mes),
  }));
}

export function rotuloGranularidade(g: Granularidade): string {
  return GRANULARIDADES.find((x) => x.id === g)?.label ?? g;
}

export function rotuloPeriodo(g: Granularidade, plural = false): string {
  const item = GRANULARIDADES.find((x) => x.id === g);
  return (plural ? item?.periodoPlural : item?.periodo) ?? "";
}

/** Rótulo curto da âncora (ex.: nov/29). */
export function rotuloAncora(ym: string | null): string | null {
  return ym ? rotuloMes(ym) : null;
}

/** Mês com ano por extenso curto: jan/2027. */
export function rotuloMesAno(ym: string): string {
  const [ano, mes] = ym.split("-").map(Number);
  return `${MESES_CURTOS[mes - 1]}/${ano}`;
}

/** Segunda-feira da semana que contém hoje. */
export function semanaAtual(): string {
  return format(startOfWeek(HOJE, { weekStartsOn: 1 }), "yyyy-MM-dd");
}

/** Lista de segundas ISO de uma janela de semanas a partir de hoje. */
export function semanasDaJanela(deslocamento = 0, quantidade = 12): string[] {
  const inicio = startOfWeek(addWeeks(HOJE, deslocamento), { weekStartsOn: 1 });
  return Array.from({ length: quantidade }, (_, i) => format(addWeeks(inicio, i), "yyyy-MM-dd"));
}

export function focoNaSemana(objetivo: Objetivo, semana: string): NivelFoco | null {
  return objetivo.foco.find((f) => f.semana === semana)?.nivel ?? null;
}

export function rotuloFoco(nivel: NivelFoco | null): string {
  return NIVEIS_FOCO.find((n) => n.id === nivel)?.label ?? "Sem foco";
}

/** "volta em jan/2027" quando o objetivo está agendado. */
export function rotuloRetomada(objetivo: Objetivo): string | null {
  return objetivo.status === "agendado" && objetivo.retomarEm
    ? `volta em ${rotuloMesAno(objetivo.retomarEm)}`
    : null;
}

/** O mês combinado já chegou (mas retomar continua sendo decisão do usuário). */
export function retomadaVencida(objetivo: Objetivo): boolean {
  return objetivo.status === "agendado" && Boolean(objetivo.retomarEm) && objetivo.retomarEm! <= MES_ATUAL;
}

export interface CoberturaFoco {
  total: number;
  alto: number;
  pouco: number;
  zero: number;
  /** Objetivos sem nível definido naquela semana. */
  semFoco: number;
  comFoco: number;
}

export function coberturaFoco(objetivos: Objetivo[], semana: string): CoberturaFoco {
  let alto = 0;
  let pouco = 0;
  let zero = 0;
  let semFoco = 0;
  for (const objetivo of objetivos) {
    const nivel = focoNaSemana(objetivo, semana);
    if (nivel === "alto") alto += 1;
    else if (nivel === "pouco") pouco += 1;
    else if (nivel === "zero") zero += 1;
    else semFoco += 1;
  }
  return { total: objetivos.length, alto, pouco, zero, semFoco, comFoco: alto + pouco };
}

export interface ConflitoFoco {
  semana: string;
  objetivos: Objetivo[];
}

/** Aviso (não bloqueio): dois ou mais objetivos ativos com foco alto na mesma semana. */
export function conflitosDeFoco(objetivos: Objetivo[], semanas: string[]): ConflitoFoco[] {
  const ativos = objetivos.filter((o) => o.status === "ativo");
  return semanas
    .map((semana) => ({
      semana,
      objetivos: ativos.filter((o) => focoNaSemana(o, semana) === "alto"),
    }))
    .filter((conflito) => conflito.objetivos.length >= 2);
}

/** Atualiza o foco local sem esperar o backend (a tela responde na hora). */
export function focoAtualizado(
  foco: FocoSemana[],
  semana: string,
  nivel: NivelFoco | null,
): FocoSemana[] {
  return focoAtualizadoVarias(foco, [semana], nivel);
}

/** Mesma resposta imediata, para pintar um período inteiro de uma vez. */
export function focoAtualizadoVarias(
  foco: FocoSemana[],
  semanas: string[],
  nivel: NivelFoco | null,
): FocoSemana[] {
  const alvo = new Set(semanas);
  const resto = foco.filter((f) => !alvo.has(f.semana));
  if (!nivel) return resto;
  return [...resto, ...semanas.map((semana) => ({ semana, nivel }))]
    .sort((a, b) => a.semana.localeCompare(b.semana));
}

/** Dia planejado da tarefa (`semana` + `day_label`); sem dia, null. */
export function dataDaTarefa(tarefa: TarefaObjetivo): string | null {
  if (!tarefa.semana || !tarefa.day_label) return null;
  const dia = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sab", "Dom"].indexOf(tarefa.day_label);
  if (dia < 0) return null;
  return format(addDays(parseISO(tarefa.semana), dia), "yyyy-MM-dd");
}

/** Tarefas planejadas na semana (segunda ISO), na ordem dos dias. */
export function tarefasDaSemana(objetivo: Objetivo, semana: string): TarefaObjetivo[] {
  const dia = (t: TarefaObjetivo) =>
    t.day_label ? ["Seg", "Ter", "Qua", "Qui", "Sex", "Sab", "Dom"].indexOf(t.day_label) : 99;
  return objetivo.tarefas
    .filter((t) => t.semana === semana)
    .sort((a, b) => Number(a.feito) - Number(b.feito) || dia(a) - dia(b));
}

/**
 * Próximo passo: a primeira tarefa aberta no caminho dos marcos.
 * Marcos concluídos não pedem energia; tarefa solta só entra no fim.
 */
export function proximaTarefa(objetivo: Objetivo): TarefaObjetivo | null {
  const marcos = [...objetivo.marcos].sort((a, b) => a.posicao - b.posicao);
  for (const marco of marcos) {
    if (marco.status === "concluido") continue;
    const aberta = marco.tarefas
      .filter((t) => !t.feito)
      .sort((a, b) => a.titulo.localeCompare(b.titulo))[0];
    if (aberta) return aberta;
  }
  return objetivo.tarefas.find((t) => !t.feito) ?? null;
}

/** Progresso do caminho: essenciais concluídos; sem marcos, tarefas concluídas. */
export function progressoDoCaminho(objetivo: Objetivo): {
  feitos: number;
  total: number;
  pct: number;
  rotulo: string;
} {
  const essenciais = objetivo.marcos.filter((m) => m.tipo === "essencial");
  if (essenciais.length > 0) {
    const feitos = essenciais.filter((m) => m.status === "concluido").length;
    return {
      feitos,
      total: essenciais.length,
      pct: Math.round((feitos / essenciais.length) * 100),
      rotulo: `${feitos}/${essenciais.length} essenciais`,
    };
  }
  const total = objetivo.tarefas.length;
  const feitos = objetivo.tarefas.filter((t) => t.feito).length;
  return {
    feitos,
    total,
    pct: total ? Math.round((feitos / total) * 100) : 0,
    rotulo: total ? `${feitos}/${total} tarefas` : "sem tarefas",
  };
}

/** Quantos períodos (dias/semanas/meses) o objetivo já cobre, mínimo 1. */
export function periodosDeHistorico(objetivo: Objetivo): number {
  const inicio = parseISO(objetivo.inicio);
  if (objetivo.granularidade === "diaria") {
    return Math.max(1, differenceInCalendarDays(HOJE, inicio) + 1);
  }
  if (objetivo.granularidade === "semanal") {
    return Math.max(1, differenceInWeeks(HOJE, inicio) + 1);
  }
  return Math.max(1, differenceInMonths(HOJE, inicio) + 1);
}

/** Quantos pontos o gráfico mostra, adaptando a janela ao histórico. */
export function janelaDoGrafico(objetivo: Objetivo): number {
  const historico = periodosDeHistorico(objetivo);
  if (objetivo.granularidade === "diaria") return Math.min(30, Math.max(7, historico));
  if (objetivo.granularidade === "semanal") return Math.min(12, Math.max(4, historico));
  return Math.min(12, Math.max(3, historico));
}

/** Quantos dias entram na leitura atual de um objetivo diário. */
export function diasDaJanelaAtual(objetivo: Objetivo): number {
  return Math.min(7, periodosDeHistorico(objetivo));
}

export function rotuloJanelaAtual(objetivo: Objetivo): string {
  if (objetivo.granularidade === "diaria") {
    const dias = diasDaJanelaAtual(objetivo);
    return dias === 1 ? "Hoje" : `Últimos ${dias} dias`;
  }
  if (objetivo.granularidade === "semanal") return "Esta semana";
  return "Este mês";
}

export function metaDaJanelaAtual(objetivo: Objetivo): number {
  if (objetivo.granularidade === "diaria") {
    return objetivo.metaContribuicaoPeriodo * diasDaJanelaAtual(objetivo);
  }
  return objetivo.metaContribuicaoPeriodo;
}

export function contribuicaoNoPeriodoAtual(objetivo: Objetivo): number {
  if (objetivo.granularidade === "diaria") {
    return contribuicaoEntre(objetivo, dataHaDias(diasDaJanelaAtual(objetivo) - 1), HOJE_ISO);
  }
  if (objetivo.granularidade === "semanal") {
    return contribuicaoEntre(
      objetivo,
      format(startOfWeek(HOJE, { weekStartsOn: 1 }), "yyyy-MM-dd"),
      HOJE_ISO,
    );
  }
  return contribuicaoMes(objetivo, MES_ATUAL);
}

/** Quanto já era esperado até agora, proporcional ao período em curso. */
function metaEsperadaAteAgora(objetivo: Objetivo): number {
  const meta = objetivo.metaContribuicaoPeriodo;
  const inicio = parseISO(objetivo.inicio);

  if (objetivo.granularidade === "diaria") {
    return meta * diasDaJanelaAtual(objetivo);
  }

  if (objetivo.granularidade === "semanal") {
    const inicioSemana = startOfWeek(HOJE, { weekStartsOn: 1 });
    const referencia = inicioSemana > inicio ? inicioSemana : inicio;
    const dias = differenceInCalendarDays(HOJE, referencia) + 1;
    return meta * Math.min(1, dias / 7);
  }

  const inicioMes = startOfMonth(HOJE);
  const referencia = inicioMes > inicio ? inicioMes : inicio;
  const dias = differenceInCalendarDays(HOJE, referencia) + 1;
  const diasNoMes = new Date(HOJE.getFullYear(), HOJE.getMonth() + 1, 0).getDate();
  return meta * Math.min(1, dias / diasNoMes);
}

export function dadosDoGrafico(objetivo: Objetivo): { rotulo: string; valor: number }[] {
  const quantidade = janelaDoGrafico(objetivo);
  if (objetivo.granularidade === "diaria") {
    return contribuicaoPorDia(objetivo, quantidade).map(({ rotulo, valor }) => ({ rotulo, valor }));
  }
  if (objetivo.granularidade === "semanal") {
    return contribuicaoPorSemana(objetivo, quantidade).map(({ rotulo, valor }) => ({ rotulo, valor }));
  }
  return contribuicaoPorMes(objetivo, quantidade).map(({ rotulo, valor }) => ({ rotulo, valor }));
}

/** Contribuição por semana ISO (segunda a domingo). */
export function contribuicaoPorSemana(
  objetivo: Objetivo,
  quantidade: number,
): { semana: string; rotulo: string; valor: number }[] {
  const hoje = startOfDay(HOJE);
  return Array.from({ length: quantidade }, (_, i) => {
    const inicio = startOfWeek(subWeeks(hoje, quantidade - 1 - i), { weekStartsOn: 1 });
    const inicioIso = format(inicio, "yyyy-MM-dd");
    const fimIso = format(addDays(inicio, 7), "yyyy-MM-dd");
    const valor = objetivo.tarefas
      .filter((t) => {
        if (!t.feito || t.contribuicao == null || !t.done_at) return false;
        const dia = t.done_at.slice(0, 10);
        return dia >= inicioIso && dia < fimIso;
      })
      .reduce((soma, t) => soma + (t.contribuicao ?? 0), 0);
    return { semana: inicioIso, rotulo: format(inicio, "dd/MM"), valor };
  });
}

/** Contribuição por dia (yyyy-mm-dd). */
export function contribuicaoPorDia(
  objetivo: Objetivo,
  quantidade: number,
): { dia: string; rotulo: string; valor: number }[] {
  return Array.from({ length: quantidade }, (_, i) => {
    const diasAtras = quantidade - 1 - i;
    const dia = dataHaDias(diasAtras);
    return {
      dia,
      rotulo: format(subDays(HOJE, diasAtras), "dd/MM"),
      valor: contribuicaoEntre(objetivo, dia, dia),
    };
  });
}

export function tarefasConcluidas(objetivo: Objetivo): number {
  return objetivo.tarefas.filter((t) => t.feito).length;
}

export function tarefasAbertas(objetivo: Objetivo): number {
  return objetivo.tarefas.filter((t) => !t.feito).length;
}

export function ultimaAtividade(objetivo: Objetivo): string {
  const datas = objetivo.tarefas
    .map((t) => t.done_at)
    .concat(objetivo.resultados.map((r) => r.data))
    .filter((d): d is string => Boolean(d));
  if (datas.length === 0) return objetivo.atualizadoEm;
  datas.sort();
  return datas[datas.length - 1];
}

export function progressoPct(valor: number, meta: number): number {
  if (meta <= 0) return 0;
  return Math.max(0, Math.round((valor / meta) * 100));
}

/** Objetivo com meta de contribuição acompanha horas/dinheiro; sem meta, acompanha resultado. */
export function temMetaContribuicao(objetivo: Objetivo): boolean {
  return objetivo.metaContribuicaoPeriodo > 0 || objetivo.metaContribuicaoTotal > 0;
}

/** Primeira métrica é a principal: usada como resumo quando não há meta de contribuição. */
export function metricaPrincipal(objetivo: Objetivo): MetricaObjetivo | null {
  return metricasOrdenadas(objetivo)[0] ?? null;
}

export function resultadoMaisRecente(objetivo: Objetivo, metricaId: string): ResultadoObjetivo | null {
  const serie = resultadosDaMetrica(objetivo, metricaId);
  return serie.length ? serie[serie.length - 1] : null;
}

export type RitmoTone = "sage" | "ember" | "soft";

export function ritmoDoPeriodo(objetivo: Objetivo): { label: string; tone: RitmoTone } {
  if (objetivo.status === "concluido") return { label: "concluído", tone: "sage" };
  if (objetivo.status === "pausado") return { label: "pausado", tone: "soft" };
  if (objetivo.status === "agendado") return { label: "agendado", tone: "soft" };
  if (objetivo.metaContribuicaoPeriodo <= 0) {
    return objetivo.metricas.length > 0
      ? { label: "por resultado", tone: "soft" }
      : { label: "sem meta", tone: "soft" };
  }
  const temHistorico = objetivo.tarefas.some((t) => t.feito && t.contribuicao != null);
  if (!temHistorico) return { label: "começando", tone: "soft" };
  const atual = contribuicaoNoPeriodoAtual(objetivo);
  const esperado = metaEsperadaAteAgora(objetivo);
  if (atual >= esperado * 1.05) return { label: "acima do ritmo", tone: "sage" };
  if (atual < esperado * 0.85) return { label: "abaixo do ritmo", tone: "ember" };
  return { label: "no ritmo", tone: "sage" };
}

export function metricasOrdenadas(objetivo: Objetivo): MetricaObjetivo[] {
  return [...objetivo.metricas].sort((a, b) => a.ordem - b.ordem);
}

export function resultadosDaMetrica(objetivo: Objetivo, metricaId: string): ResultadoObjetivo[] {
  return objetivo.resultados
    .filter((r) => r.metrica_id === metricaId)
    .sort((a, b) => a.data.localeCompare(b.data));
}

export function deltaMetrica(objetivo: Objetivo, metricaId: string): number | null {
  const serie = resultadosDaMetrica(objetivo, metricaId);
  if (serie.length < 2) return null;
  return serie[serie.length - 1].valor - serie[0].valor;
}

/** Delta em relação à medição anterior da mesma métrica. */
export function deltaAnterior(objetivo: Objetivo, resultado: ResultadoObjetivo): number | null {
  const serie = resultadosDaMetrica(objetivo, resultado.metrica_id);
  const indice = serie.findIndex((r) => r.id === resultado.id);
  if (indice <= 0) return null;
  return resultado.valor - serie[indice - 1].valor;
}

export function ultimoResultado(objetivo: Objetivo, metricaId: string): ResultadoObjetivo | null {
  const serie = resultadosDaMetrica(objetivo, metricaId);
  return serie.length > 0 ? serie[serie.length - 1] : null;
}
