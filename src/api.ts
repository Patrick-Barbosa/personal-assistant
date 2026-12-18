import type { Anexo, AnexoNovo, AnexoTipo } from "./anexos";
import { tamanhoLegivel } from "./anexos";
import type {
  DadosConclusao,
  DadosDocumento,
  DadosMarco,
  DadosObjetivo,
  DadosResultado,
  DadosTarefaObjetivo,
  MarcoObjetivo,
  NivelFoco,
  Objetivo,
  ObjetivoStatus,
  ResultadoObjetivo,
  TarefaObjetivo,
} from "./objetivos";
import type { Board, Category, CelebracaoHabito, Column, DailyNote, Habit, Hoje, Message, Metricas, Notas, Periodo, Session, Task, AuthState, User } from "./types";

// Produção: mesmo host que serve o build (Fly). Dev: o Vite faz proxy de /api.
const BASE = "";

async function request<T>(method: string, path: string, body?: unknown, opts?: { noAuthEvent?: boolean }): Promise<T> {
  const res = await fetch(BASE + path, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401 && !opts?.noAuthEvent) {
    // A sessão morreu (expirou ou foi revogada): o App volta para a tela de entrada.
    window.dispatchEvent(new Event("tiba:unauthorized"));
  }
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const err = await res.json();
      if (err && typeof err.error === "string") detail = err.error;
    } catch {
      /* mantém detail padrão */
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

/** Mensagem pronta para mostrar ao usuário quando uma chamada falha. */
export function mensagemErro(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  return "Não foi possível completar a ação. Tente de novo.";
}

interface AnexoRaw {
  id: string;
  nome: string;
  tipo: AnexoTipo;
  tamanho: number;
  mime?: string;
  url: string;
  categoria?: string;
  marco_id?: string | null;
}

interface TarefaObjetivoRaw {
  id: string;
  titulo: string;
  categoria: string;
  data: string;
  day_label?: string | null;
  semana: string | null;
  note_md?: string;
  contribuicao: number | null;
  feito: boolean;
  done_at: string | null;
  marco_id?: string | null;
}

interface MarcoRaw {
  id: string;
  objetivo_id: string;
  titulo: string;
  tipo: "essencial" | "desejavel";
  status: "aberto" | "concluido";
  alvo: string;
  nota_md: string;
  conclusao_nota: string;
  concluido_em: string | null;
  posicao: number;
  depende_de: string[];
  tarefas: TarefaObjetivoRaw[];
}

interface ObjetivoRaw {
  id: string;
  titulo: string;
  descricao: string;
  motivo?: string;
  categoria: string;
  inicio: string;
  ancora: string | null;
  granularidade: Objetivo["granularidade"];
  unidade_contribuicao: string;
  meta_contribuicao_periodo: number;
  meta_contribuicao_total: number;
  status: ObjetivoStatus;
  retomar_em?: string | null;
  prioridade?: number;
  conclusao: { data: string; nota: string; anexos: AnexoRaw[] } | null;
  metricas: Objetivo["metricas"];
  resultados: {
    id: string;
    metrica_id: string;
    data: string;
    rotulo: string;
    valor: number;
    nota?: string;
    anexos?: AnexoRaw[];
  }[];
  tarefas: TarefaObjetivoRaw[];
  marcos: MarcoRaw[];
  anexos: AnexoRaw[];
  foco?: { semana: string; nivel: NivelFoco }[];
  historico?: {
    id: string;
    tipo: "prioridade" | "status";
    resumo: string;
    nota: string;
    created_at: string;
  }[];
  atualizado_em: string;
  depende_de?: string[];
}

function mapAnexo(raw: AnexoRaw): Anexo {
  return {
    id: raw.id,
    nome: raw.nome,
    tipo: raw.tipo,
    tamanho: tamanhoLegivel(raw.tamanho),
    url: raw.url ? BASE + raw.url : null,
    mime: raw.mime,
    categoria: raw.categoria ?? "",
    marcoId: raw.marco_id ?? null,
  };
}

function mapTarefa(raw: TarefaObjetivoRaw): TarefaObjetivo {
  return {
    ...raw,
    note_md: raw.note_md ?? "",
    marco_id: raw.marco_id ?? null,
  };
}

function mapMarco(raw: MarcoRaw): MarcoObjetivo {
  return {
    id: raw.id,
    objetivoId: raw.objetivo_id,
    titulo: raw.titulo,
    tipo: raw.tipo,
    status: raw.status,
    alvo: raw.alvo,
    notaMd: raw.nota_md,
    conclusaoNota: raw.conclusao_nota,
    concluidoEm: raw.concluido_em,
    posicao: raw.posicao,
    dependeDe: raw.depende_de ?? [],
    tarefas: (raw.tarefas ?? []).map(mapTarefa),
  };
}

function mapObjetivo(raw: ObjetivoRaw): Objetivo {
  return {
    id: raw.id,
    titulo: raw.titulo,
    descricao: raw.descricao,
    motivo: raw.motivo ?? "",
    categoria: raw.categoria,
    inicio: raw.inicio,
    ancora: raw.ancora,
    granularidade: raw.granularidade,
    unidadeContribuicao: raw.unidade_contribuicao,
    metaContribuicaoPeriodo: raw.meta_contribuicao_periodo,
    metaContribuicaoTotal: raw.meta_contribuicao_total,
    status: raw.status,
    retomarEm: raw.retomar_em ?? null,
    prioridade: raw.prioridade ?? 0,
    conclusao: raw.conclusao
      ? {
          data: raw.conclusao.data,
          nota: raw.conclusao.nota,
          anexos: raw.conclusao.anexos.map(mapAnexo),
        }
      : null,
    metricas: raw.metricas,
    resultados: raw.resultados.map((r) => ({ ...r, anexos: (r.anexos ?? []).map(mapAnexo) })),
    tarefas: raw.tarefas.map(mapTarefa),
    marcos: (raw.marcos ?? []).map(mapMarco),
    dependeDe: raw.depende_de ?? [],
    anexos: (raw.anexos ?? []).map(mapAnexo),
    foco: raw.foco ?? [],
    historico: (raw.historico ?? []).map((h) => ({
      id: h.id,
      tipo: h.tipo,
      resumo: h.resumo,
      nota: h.nota,
      createdAt: h.created_at,
    })),
    atualizadoEm: raw.atualizado_em,
  };
}

function corpoObjetivo(dados: DadosObjetivo) {
  return {
    titulo: dados.titulo,
    descricao: dados.descricao,
    motivo: dados.motivo,
    categoria: dados.categoria,
    ancora: dados.ancora,
    granularidade: dados.granularidade,
    unidade_contribuicao: dados.unidadeContribuicao,
    meta_contribuicao_periodo: dados.metaContribuicaoPeriodo,
    meta_contribuicao_total: dados.metaContribuicaoTotal,
    metricas: dados.metricas.map((m) => ({
      id: m.id,
      nome: m.nome,
      unidade: m.unidade,
      alvo: m.alvo,
    })),
    depende_de: dados.depende_de ?? [],
  };
}

/** Lê o arquivo em base64 em blocos, sem estourar a pilha em arquivos grandes. */
async function arquivoBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const partes: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) {
    partes.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  }
  return btoa(partes.join(""));
}

async function corpoAnexos(anexos: AnexoNovo[]) {
  return Promise.all(
    anexos.map(async (a) => ({
      nome: a.nome,
      mime: a.arquivo.type || a.mime || "",
      conteudo_base64: await arquivoBase64(a.arquivo),
    })),
  );
}

export const api = {
  me: () => request<AuthState>("GET", "/api/auth/me"),
  login: (username: string, password: string) =>
    request<AuthState>("POST", "/api/auth/login", { username, password }, { noAuthEvent: true }),
  signup: (username: string, nome: string, password: string, code: string) =>
    request<AuthState>("POST", "/api/auth/signup", { username, nome, password, code }, { noAuthEvent: true }),
  logout: () => request<{ ok: boolean }>("POST", "/api/auth/logout", {}),
  updateProfile: (nome: string, username: string) =>
    request<User>("POST", "/api/profile", { nome, username }),
  uploadAvatar: (conteudoBase64: string) =>
    request<User>("POST", "/api/profile/avatar", { conteudo_base64: conteudoBase64 }),
  deleteAvatar: () => request<User>("DELETE", "/api/profile/avatar"),
  changePassword: (atual: string, nova: string) =>
    request<{ ok: boolean }>("POST", "/api/profile/password", { atual, nova }),
  avatarUrl: (user: User) => `/api/profile/avatar?v=${encodeURIComponent(user.avatar_at || "0")}`,

  listSessions: () => request<Session[]>("GET", "/api/sessions"),
  createSession: (title: string) => request<Session>("POST", "/api/sessions", { title }),
  deleteSession: (id: string) => request<{ ok: boolean }>("DELETE", `/api/sessions/${id}`),
  getMessages: (sessionId: string) => request<Message[]>("GET", `/api/sessions/${sessionId}/messages`),

  sendChat: (sessionId: string, content: string, refs?: { kind: string; id: string }[]) =>
    request<{ user_message: Message; assistant_message: Message; updated_session_title: string | null }>(
      "POST",
      "/api/chat",
      { session_id: sessionId, content, refs },
    ),

  transcribe: (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
      reader.onerror = () => reject(new Error("Falha ao ler áudio"));
      reader.readAsDataURL(blob);
    }).then((audio_b64) =>
      request<{ text: string }>("POST", "/api/stt", { audio_b64, mime: blob.type }).then((r) => r.text),
    ),

  getBoard: () => request<Board>("GET", "/api/board"),
  createTask: (titulo: string, column: Column = "todo") => request<Task>("POST", "/api/tasks", { titulo, column }),
  moveTask: (id: string, column: Column, index: number) =>
    request<Task>("POST", `/api/tasks/${id}/move`, { column, index }),
  placeTask: (id: string, dest: string, index: number, semana?: string) =>
    request<Task>("POST", `/api/tasks/${id}/place`, { dest, index, semana }),
  /** Planeja para hoje num bloco (manhã/tarde/noite); o backlog continua sem período. */
  placeToday: (id: string, periodo: Periodo, data?: string) =>
    request<Task>("POST", `/api/tasks/${id}/hoje`, { periodo, data }),
  setAgora: (taskId: string | null, data?: string) =>
    request<{ task_id: string | null }>("POST", "/api/hoje/agora", { task_id: taskId, data }),
  updateTask: (id: string, patch: { titulo?: string; day_label?: string | null; note_md?: string; habit_id?: string | null; categoria?: string; objetivo_id?: string | null; contribuicao?: number | null; urgente?: boolean }) =>
    request<Task>("PATCH", `/api/tasks/${id}`, patch),
  deleteTask: (id: string) => request<{ ok: boolean }>("DELETE", `/api/tasks/${id}`),

  listHabits: (data?: string, incluirArquivados = false) => {
    const qs = new URLSearchParams();
    if (data) qs.set("data", data);
    if (incluirArquivados) qs.set("arquivados", "1");
    const query = qs.toString();
    return request<Habit[]>("GET", query ? `/api/habits?${query}` : "/api/habits");
  },
  createHabit: (nome: string, tipo: "binary" | "numeric" = "binary", unidade = "", meta = 0, dias = "") =>
    request<Habit>("POST", "/api/habits", { nome, tipo, unidade, meta, dias }),
  deleteHabit: (id: string) => request<{ ok: boolean }>("DELETE", `/api/habits/${id}`),
  setHabitArquivado: (id: string, arquivado: boolean) =>
    request<Habit>("POST", `/api/habits/${id}/arquivar`, { arquivado }),
  checkHabit: (id: string, patch: { valor?: number; feito?: number }, data?: string) =>
    request<Habit>("POST", `/api/habits/${id}/check`, { ...patch, data }),
  marcarCelebracaoVista: (id: string) =>
    request<CelebracaoHabito>("POST", `/api/celebracoes/${id}/vista`, {}),
  updateHabit: (id: string, patch: { nome?: string; unidade?: string; meta?: number; dias?: string }) =>
    request<Habit>("PATCH", `/api/habits/${id}`, patch),
  listCategorias: () => request<Category[]>("GET", "/api/categorias"),
  createCategoria: (nome: string, cor = "#141414") =>
    request<Category>("POST", "/api/categorias", { nome, cor }),
  deleteCategoria: (id: string) => request<{ ok: boolean }>("DELETE", `/api/categorias/${id}`),
  organizarNotas: () => request<{ sugestoes: { id: string; categoria: string }[] }>("POST", "/api/notas/organizar", {}),
  getHoje: (data?: string) => request<Hoje>("GET", data ? `/api/hoje?data=${data}` : "/api/hoje"),
  getPendencias: () => request<Task[]>("GET", "/api/semana/pendencias"),
  fecharSemana: (items: { id: string; acao: "carry" | "conclude" | "encerrar" }[]) =>
    request<Task[]>("POST", "/api/semana/fechar", { items }),
  saveNota: (conteudo: string, data?: string) =>
    request<DailyNote>("POST", "/api/hoje/nota", { conteudo, data }),
  deleteNota: (data?: string) =>
    request<{ ok: boolean }>("DELETE", data ? `/api/hoje/nota?data=${data}` : "/api/hoje/nota"),
  getMetricas: (data?: string) => request<Metricas>("GET", data ? `/api/metricas?data=${data}` : "/api/metricas"),
  resumoSemana: (data?: string, objetivos?: string) => request<{ resumo: string }>("POST", "/api/metricas/resumo", { data, objetivos }),
  getNotas: () => request<Notas>("GET", "/api/notas"),
  refineNota: (texto: string) =>
    request<{ refinado: string }>("POST", "/api/nota/refinar", { texto }).then((r) => r.refinado),
  assistNota: (texto: string, instrucao: string) =>
    request<{ sugestao: string }>("POST", "/api/nota/assist", { texto, instrucao }).then((r) => r.sugestao),

  getAgent: () => request<{ persona: string; behavior: string; about_me: string; temperature: number }>("GET", "/api/agent"),
  saveAgent: (cfg: { persona: string; behavior: string; about_me: string; temperature: number }) =>
    request<{ persona: string; behavior: string; about_me: string; temperature: number }>("PATCH", "/api/agent", cfg),

  listObjetivos: () =>
    request<ObjetivoRaw[]>("GET", "/api/objetivos").then((lista) => lista.map(mapObjetivo)),
  getObjetivo: (id: string) =>
    request<ObjetivoRaw>("GET", `/api/objetivos/${id}`).then(mapObjetivo),
  createObjetivo: (dados: DadosObjetivo) =>
    request<ObjetivoRaw>("POST", "/api/objetivos", corpoObjetivo(dados)).then(mapObjetivo),
  updateObjetivo: (id: string, dados: DadosObjetivo) =>
    request<ObjetivoRaw>("PATCH", `/api/objetivos/${id}`, corpoObjetivo(dados)).then(mapObjetivo),
  deleteObjetivo: (id: string) => request<{ ok: boolean }>("DELETE", `/api/objetivos/${id}`),
  reordenarObjetivos: (ids: string[], objetivoId: string, nota: string) =>
    request<ObjetivoRaw[]>("POST", "/api/objetivos/prioridade", {
      ids,
      objetivo_id: objetivoId,
      nota,
    }).then((lista) => lista.map(mapObjetivo)),
  setObjetivoStatus: (
    id: string,
    status: Exclude<ObjetivoStatus, "concluido">,
    extras?: { retomar_em?: string | null; nota?: string },
  ) =>
    request<ObjetivoRaw>("POST", `/api/objetivos/${id}/status`, { status, ...extras }).then(mapObjetivo),
  setObjetivoFoco: (id: string, semanas: string[], nivel: NivelFoco | null) =>
    request<ObjetivoRaw>("POST", `/api/objetivos/${id}/foco`, { semanas, nivel }).then(mapObjetivo),
  concluirObjetivo: async (id: string, dados: DadosConclusao) =>
    mapObjetivo(
      await request<ObjetivoRaw>("POST", `/api/objetivos/${id}/concluir`, {
        nota: dados.nota,
        anexos: await corpoAnexos(dados.anexos),
      }),
    ),
  reabrirObjetivo: (id: string) =>
    request<ObjetivoRaw>("POST", `/api/objetivos/${id}/reabrir`, {}).then(mapObjetivo),
  addResultado: async (id: string, dados: DadosResultado): Promise<Objetivo> =>
    mapObjetivo(
      await request<ObjetivoRaw>("POST", `/api/objetivos/${id}/resultados`, {
        metrica_id: dados.metrica_id,
        data: dados.data,
        rotulo: dados.rotulo,
        valor: dados.valor,
        nota: dados.nota,
        anexos: await corpoAnexos(dados.anexos),
      }),
    ),
  deleteResultado: (id: string, resultadoId: string) =>
    request<ObjetivoRaw>("DELETE", `/api/objetivos/${id}/resultados/${resultadoId}`).then(mapObjetivo),
  addTarefaObjetivo: (id: string, dados: DadosTarefaObjetivo) =>
    request<ObjetivoRaw>("POST", `/api/objetivos/${id}/tarefas`, dados).then(mapObjetivo),
  alternarTarefaObjetivo: (id: string, tarefaId: string, feito: boolean) =>
    request<ObjetivoRaw>("POST", `/api/objetivos/${id}/tarefas/${tarefaId}/alternar`, { feito }).then(mapObjetivo),
  vincularTarefa: (id: string, tarefaId: string, contribuicao = 1) =>
    request<ObjetivoRaw>("POST", `/api/objetivos/${id}/vincular`, {
      tarefa_id: tarefaId,
      contribuicao,
    }).then(mapObjetivo),

  createMarco: (id: string, dados: DadosMarco) =>
    request<ObjetivoRaw>("POST", `/api/objetivos/${id}/marcos`, dados).then(mapObjetivo),
  /** Move uma tarefa do objetivo entre marcos; `null` deixa solta. */
  setTarefaMarco: (id: string, tarefaId: string, marcoId: string | null) =>
    request<ObjetivoRaw>("POST", `/api/objetivos/${id}/tarefas/${tarefaId}/marco`, {
      marco_id: marcoId,
    }).then(mapObjetivo),
  updateMarco: (id: string, marcoId: string, dados: Partial<DadosMarco>) =>
    request<ObjetivoRaw>("PATCH", `/api/objetivos/${id}/marcos/${marcoId}`, dados).then(mapObjetivo),
  deleteMarco: (id: string, marcoId: string) =>
    request<ObjetivoRaw>("DELETE", `/api/objetivos/${id}/marcos/${marcoId}`).then(mapObjetivo),
  concluirMarco: (id: string, marcoId: string, dados: { nota: string; data: string }) =>
    request<ObjetivoRaw>("POST", `/api/objetivos/${id}/marcos/${marcoId}/concluir`, dados).then(mapObjetivo),
  reabrirMarco: (id: string, marcoId: string) =>
    request<ObjetivoRaw>("POST", `/api/objetivos/${id}/marcos/${marcoId}/reabrir`, {}).then(mapObjetivo),

  /** Sobe um documento com categoria livre; marco é opcional. */
  addDocumento: async (id: string, dados: DadosDocumento): Promise<Objetivo> => {
    const [anexo] = await corpoAnexos([dados.anexo]);
    return mapObjetivo(
      await request<ObjetivoRaw>("POST", `/api/objetivos/${id}/anexos`, {
        categoria: dados.categoria,
        marco_id: dados.marcoId,
        ...anexo,
      }),
    );
  },
  /** Corrige a categoria (texto livre) ou o marco de um documento já enviado. */
  updateAnexo: (anexoId: string, dados: { categoria?: string; marcoId?: string | null }) =>
    request<AnexoRaw>("PATCH", `/api/anexos/${anexoId}`, {
      ...(dados.categoria !== undefined ? { categoria: dados.categoria } : {}),
      ...(dados.marcoId !== undefined ? { marco_id: dados.marcoId } : {}),
    }).then(mapAnexo),
};
