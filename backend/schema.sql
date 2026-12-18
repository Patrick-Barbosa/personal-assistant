-- Tiba schema: chat + week-scoped kanban (tasks.semana = Monday ISO; NULL = backlog, sem semana).
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    titulo TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK(role IN ('system', 'user', 'assistant', 'tool')),
    content TEXT NOT NULL,
    tool_call_id TEXT,
    tool_calls TEXT,
    created_at TEXT NOT NULL,
    tokens INTEGER DEFAULT 0,
    parent_id INTEGER REFERENCES messages(id)
);
CREATE INDEX IF NOT EXISTS idx_messages_session_id ON messages(session_id);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    titulo TEXT NOT NULL,
    task_column TEXT NOT NULL DEFAULT 'todo',
    position REAL NOT NULL DEFAULT 0,
    day_label TEXT,
    periodo TEXT, -- manha | tarde | noite; NULL = backlog ou planejada sem período
    semana TEXT, -- segunda ISO da semana planejada; NULL = backlog (sem semana)
    note_md TEXT NOT NULL DEFAULT '',
    habit_id TEXT,
    categoria TEXT NOT NULL DEFAULT '',
    urgente INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tasks_column ON tasks(task_column, position);

CREATE TABLE IF NOT EXISTS habits (
    id TEXT PRIMARY KEY,
    nome TEXT NOT NULL,
    tipo TEXT NOT NULL DEFAULT 'binary',
    unidade TEXT NOT NULL DEFAULT '',
    meta REAL NOT NULL DEFAULT 0,
    dias TEXT NOT NULL DEFAULT '',
    escudo_marco INTEGER NOT NULL DEFAULT 0,
    archived_at TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS habit_checks (
    habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    valor REAL NOT NULL DEFAULT 0,
    feito INTEGER NOT NULL DEFAULT 0,
    protegido INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (habit_id, data)
);

CREATE TABLE IF NOT EXISTS habit_tasks (
    habit_id TEXT NOT NULL,
    data TEXT NOT NULL,
    task_id TEXT NOT NULL,
    PRIMARY KEY (habit_id, data)
);

-- Celebrações: marcos de sequência (7/30/100/365) e de tempo de hábito
-- (4/12/26/52 semanas). `visto_em` marca quando o usuário dispensou o aviso.
CREATE TABLE IF NOT EXISTS habit_celebracoes (
    id TEXT PRIMARY KEY,
    habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL, -- sequencia | tempo
    valor INTEGER NOT NULL,
    rotulo TEXT NOT NULL,
    alcancado_em TEXT NOT NULL,
    visto_em TEXT,
    UNIQUE(habit_id, tipo, valor)
);
CREATE INDEX IF NOT EXISTS idx_habit_celebracoes_habit ON habit_celebracoes(habit_id);

CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    nome TEXT NOT NULL,
    cor TEXT NOT NULL DEFAULT '#141414'
);

CREATE TABLE IF NOT EXISTS daily_notes (
    data TEXT PRIMARY KEY,
    conteudo TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Tarefa em foco no Hoje; por dia, para sobreviver a recarregar a página.
CREATE TABLE IF NOT EXISTS hoje_agora (
    data TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Objetivos: algo que se conclui (não uma rotina). A meta é referência, não bloqueio.
CREATE TABLE IF NOT EXISTS objetivos (
    id TEXT PRIMARY KEY,
    titulo TEXT NOT NULL,
    descricao TEXT NOT NULL DEFAULT '',
    -- Por que o objetivo importa, separado da descrição prática.
    motivo TEXT NOT NULL DEFAULT '',
    categoria TEXT NOT NULL DEFAULT '',
    inicio TEXT NOT NULL,
    ancora TEXT,
    granularidade TEXT NOT NULL DEFAULT 'semanal',
    unidade_contribuicao TEXT NOT NULL DEFAULT '',
    meta_contribuicao_periodo REAL NOT NULL DEFAULT 0,
    meta_contribuicao_total REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ativo',
    retomar_em TEXT,
    prioridade INTEGER NOT NULL DEFAULT 0,
    concluido_em TEXT,
    conclusao_nota TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS objetivo_metricas (
    id TEXT PRIMARY KEY,
    objetivo_id TEXT NOT NULL REFERENCES objetivos(id) ON DELETE CASCADE,
    nome TEXT NOT NULL,
    unidade TEXT NOT NULL DEFAULT '',
    alvo REAL NOT NULL DEFAULT 0,
    ordem INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_objetivo_metricas_objetivo ON objetivo_metricas(objetivo_id);

CREATE TABLE IF NOT EXISTS objetivo_resultados (
    id TEXT PRIMARY KEY,
    objetivo_id TEXT NOT NULL REFERENCES objetivos(id) ON DELETE CASCADE,
    metrica_id TEXT NOT NULL,
    data TEXT NOT NULL,
    rotulo TEXT NOT NULL DEFAULT '',
    valor REAL NOT NULL DEFAULT 0,
    nota TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_objetivo_resultados_objetivo ON objetivo_resultados(objetivo_id);

-- Evidências/documentos: conclusão (resultado_id NULL), um resultado específico
-- ou um marco (marco_id). Categoria é texto livre do usuário.
CREATE TABLE IF NOT EXISTS objetivo_anexos (
    id TEXT PRIMARY KEY,
    objetivo_id TEXT NOT NULL REFERENCES objetivos(id) ON DELETE CASCADE,
    resultado_id TEXT,
    marco_id TEXT,
    nome TEXT NOT NULL,
    categoria TEXT NOT NULL DEFAULT '',
    mime TEXT NOT NULL DEFAULT '',
    tamanho INTEGER NOT NULL DEFAULT 0,
    caminho TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_objetivo_anexos_objetivo ON objetivo_anexos(objetivo_id);

-- Marcos: as partes em que um objetivo longo se quebra. Não é objetivo.
-- essencial = sem ele o objetivo não fecha; desejavel = bônus.
CREATE TABLE IF NOT EXISTS objetivo_marcos (
    id TEXT PRIMARY KEY,
    objetivo_id TEXT NOT NULL REFERENCES objetivos(id) ON DELETE CASCADE,
    titulo TEXT NOT NULL,
    tipo TEXT NOT NULL DEFAULT 'essencial',
    status TEXT NOT NULL DEFAULT 'aberto',
    alvo TEXT,
    nota_md TEXT NOT NULL DEFAULT '',
    conclusao_nota TEXT,
    concluido_em TEXT,
    posicao REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_objetivo_marcos_objetivo ON objetivo_marcos(objetivo_id);

-- Dependência é aviso, não bloqueio: o usuário ainda pode avançar.
CREATE TABLE IF NOT EXISTS marco_dependencias (
    marco_id TEXT NOT NULL REFERENCES objetivo_marcos(id) ON DELETE CASCADE,
    prerequisito_id TEXT NOT NULL REFERENCES objetivo_marcos(id) ON DELETE CASCADE,
    PRIMARY KEY (marco_id, prerequisito_id)
);

-- Objetivo inteiro como pré-requisito de outro (ex.: Mestrado China depende do
-- Mestrado). Também é aviso, não bloqueio: concluir não é impedido.
CREATE TABLE IF NOT EXISTS objetivo_dependencias (
    objetivo_id TEXT NOT NULL REFERENCES objetivos(id) ON DELETE CASCADE,
    prerequisito_id TEXT NOT NULL REFERENCES objetivos(id) ON DELETE CASCADE,
    PRIMARY KEY (objetivo_id, prerequisito_id)
);

-- Foco por semana: alto (mais peso), pouco (manutenção) ou zero (fora do foco).
-- Sem linha = ainda não definido (a UI destaca como "sem foco").
CREATE TABLE IF NOT EXISTS objetivo_foco (
    objetivo_id TEXT NOT NULL REFERENCES objetivos(id) ON DELETE CASCADE,
    semana TEXT NOT NULL,
    nivel TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (objetivo_id, semana)
);
CREATE INDEX IF NOT EXISTS idx_objetivo_foco_semana ON objetivo_foco(semana);

-- Histórico curto da fila: cada mudança de prioridade/status com motivo opcional.
CREATE TABLE IF NOT EXISTS objetivo_historico (
    id TEXT PRIMARY KEY,
    objetivo_id TEXT NOT NULL REFERENCES objetivos(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL,
    resumo TEXT NOT NULL,
    nota TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_objetivo_historico_objetivo ON objetivo_historico(objetivo_id);
