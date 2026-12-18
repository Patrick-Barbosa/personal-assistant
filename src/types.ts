export interface Session {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

/** Conta logada (auth.db). A foto é servida por /api/profile/avatar. */
export interface User {
  id: string;
  username: string;
  nome: string;
  avatar: boolean;
  avatar_at: string;
}

/** Resposta de /api/auth/me: auth=false no modo local (TIBA_AUTH=off). */
export interface AuthState {
  auth: boolean;
  user: User | null;
  signup_code: boolean;
}

export interface Message {
  id: number;
  session_id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export type Column = "todo" | "doing" | "done" | "encerrada";

export const COLUMNS: Column[] = ["todo", "doing", "done", "encerrada"];

export const COLUMN_LABELS: Record<Column, string> = {
  todo: "A fazer",
  doing: "Fazendo",
  done: "Feito",
  encerrada: "Encerrada",
};

export interface Task {
  id: string;
  titulo: string;
  column: Column;
  position: number;
  day_label: string | null;
  /** Bloco do dia no Hoje; null = ainda sem período (fica no backlog). */
  periodo?: Periodo | null;
  semana: string | null;
  note_md: string;
  habit_id: string | null;
  categoria: string;
  /** Objetivo ao qual a tarefa está vinculada (opcional). */
  objetivo_id: string | null;
  /** Quanto esta tarefa soma no objetivo quando concluída. */
  contribuicao: number | null;
  /** Marco do objetivo a que a tarefa pertence; null = solta no objetivo. */
  marco_id?: string | null;
  /** Tarefa urgente vence o filtro de disponibilidade e chama atenção. */
  urgente?: boolean;
  /** Marco concluído ou esperando pré-requisito; só informativo. */
  marco_travado?: boolean;
  /** Por que a tarefa saiu do backlog: objetivo inativo ou marco fora de hora. */
  motivo_oculto?: "objetivo" | "marco";
  /** Dia em que foi concluída, yyyy-mm-dd. */
  done_at: string | null;
  created_at: string;
  updated_at: string;
}

export type Board = Record<Column, Task[]> & {
  /** Tarefas fora da fila: objetivo pausado/concluído ou marco travado/concluído. */
  todo_oculto?: Task[];
  /** Total de tarefas ocultas do backlog (mantido para compatibilidade). */
  backlog_oculto?: number;
  backlog_oculto_objetivo?: number;
  backlog_oculto_marco?: number;
};

export const DAY_LABELS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sab", "Dom"] as const;
export type DayLabel = (typeof DAY_LABELS)[number];

/** Blocos do Hoje. A ordem é a do dia e não deve ser trocada sem migrar a UI. */
export const PERIODOS = [
  { id: "manha", rotulo: "Manhã", faixa: "06h–12h" },
  { id: "tarde", rotulo: "Tarde", faixa: "12h–18h" },
  { id: "noite", rotulo: "Noite", faixa: "18h–24h" },
] as const;
export type Periodo = (typeof PERIODOS)[number]["id"];

export function periodoAtual(data = new Date()): Periodo {
  const hora = data.getHours();
  if (hora < 12) return "manha";
  if (hora < 18) return "tarde";
  return "noite";
}

export const WEEK_PLACES = ["backlog", "Seg", "Ter", "Qua", "Qui", "Sex", "Sab", "Dom", "done"] as const;
export type WeekPlace = (typeof WEEK_PLACES)[number];
export const TRAY = "agendar";
export type Place = WeekPlace | typeof TRAY;

export interface Category {
  id: string;
  nome: string;
  cor: string;
}

export const CATEGORIES = [
  { id: "trabalho", label: "Trabalho", color: "#141414" },
  { id: "estudo", label: "Estudo", color: "#5c5c5c" },
  { id: "pessoal", label: "Pessoal", color: "#ff8400" },
  { id: "saude", label: "Saúde", color: "#8a8a8a" },
  { id: "ideia", label: "Ideia", color: "#fecc33" },
  { id: "habitos", label: "Hábitos", color: "#141414" },
] as const;

/** Presets convertidos para o formato da API; usados como fallback se /api/categorias falhar. */
export const DEFAULT_CATEGORIES: Category[] = CATEGORIES.map((c) => ({
  id: c.id,
  nome: c.label,
  cor: c.color,
}));

export function categoryColor(cat: string, cats?: Category[]): string {
  const found = cats?.find((c) => c.id === cat);
  if (found) return found.cor;
  return CATEGORIES.find((c) => c.id === cat)?.color ?? "#d9d9d9";
}

export function categoryLabel(cat: string, cats?: Category[]): string {
  const found = cats?.find((c) => c.id === cat);
  if (found) return found.nome;
  return CATEGORIES.find((c) => c.id === cat)?.label ?? cat;
}

export const CATEGORY_COLORS = ["#141414", "#5c5c5c", "#8a8a8a", "#ff8400", "#fecc33", "#d9d9d9"];

export interface CelebracaoHabito {
  id: string;
  habit_id: string;
  habit_nome: string;
  /** sequencia = sessões em ordem; tempo = semanas desde a criação. */
  tipo: "sequencia" | "tempo";
  valor: number;
  rotulo: string;
  alcancado_em: string;
  visto_em: string | null;
}

export interface Habit {
  id: string;
  nome: string;
  tipo: "binary" | "numeric";
  unidade: string;
  meta: number;
  dias: string;
  valor: number;
  feito: number;
  arquivado: boolean;
  escudo_ganho?: boolean;
  created_at: string;
  /** Marco recém-alcançado ao marcar o hábito; null quando não há. */
  celebracao?: CelebracaoHabito | null;
}

export interface DailyNote {
  data: string;
  conteudo: string;
  updated_at: string;
}

export interface Hoje {
  data: string;
  habits: Habit[];
  /** Tarefas planejadas para o dia (inclui as tarefas espelho dos hábitos). */
  doing: Task[];
  /** Tarefas concluídas hoje, para ficarem no fim de cada bloco. */
  feitas?: Task[];
  todo: Task[];
  todo_oculto?: Task[];
  backlog_oculto?: number;
  backlog_oculto_objetivo?: number;
  backlog_oculto_marco?: number;
  /** Id da tarefa em foco no "Agora". */
  agora?: string | null;
  nota: DailyNote | null;
}

export interface MetricaHabito {
  id: string;
  nome: string;
  tipo: string;
  unidade: string;
  meta: number;
  pct: number;
  streak: number;
  streak_protegidas: number;
  done_days: number;
  planned_days: number;
  dias: boolean[];
  planejados: boolean[];
  extras: string[];
  marco: number | null;
  protegidas: string[];
  /** Data de criação (yyyy-mm-dd) para calcular há quanto tempo o hábito existe. */
  criado_em: string;
  /** Sessões feitas desde a criação. */
  total_feitos: number;
}

export interface Historico {
  semanas: { inicio: string; fim: string; rotulo: string; feitos: number; media_dia: number }[];
  series: { id: string; nome: string; pct: (number | null)[] }[];
}

export interface Metricas {
  semana: { inicio: string; fim: string };
  habitos: MetricaHabito[];
  serie: { data: string; feitos: number }[];
  historico: Historico;
  geral: { media_pct: number; cheios: number };
  tarefas: { planejadas: number; fechadas: number; carregadas: number; pct: number };
  notas: { total: number; diarias: number; tarefas: number };
  resumo: string | null;
  escudos: number;
  hoje_pendente: { id: string; nome: string; streak: number }[];
  /** Marcos recentes de sequência/tempo, mais novos primeiro. */
  celebracoes: CelebracaoHabito[];
}

export interface NotaTarefa {
  id: string;
  titulo: string;
  note_md: string;
  categoria: string;
  day_label: string | null;
  column: Column;
  created_at: string;
  updated_at: string;
}

export interface NotaDiaria {
  data: string;
  conteudo: string;
  updated_at: string;
}

export interface Notas {
  tarefas: NotaTarefa[];
  diarias: NotaDiaria[];
}
