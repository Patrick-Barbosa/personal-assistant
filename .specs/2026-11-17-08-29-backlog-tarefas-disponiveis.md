---
tinySpec: v0
title: Backlog — só tarefas disponíveis
applications:
    -
---

# Background

Hoje o backlog mostra quase tudo. `kanban.current_board` (`backend/kanban.py:70`) devolve `todo` inteiro e só esconde tarefas de objetivos **pausados ou concluídos** (`_objetivos_inativos`); o resto entra na fila e é contado em `backlog_oculto`. `habits.get_hoje` (`backend/habits.py:389`) reaproveita esse mesmo quadro, então Semana (`/api/board`) e Hoje (`/api/hoje`) herdam exatamente a mesma lista.

O objetivo de longo prazo já tem a peça que falta: marcos. Cada tarefa pode apontar para um marco (`tasks.marco_id`) e cada marco pode depender de outros (`marco_dependencias`). A tela do objetivo já sabe dizer se um marco está **travado** (`src/marcos.ts:27`, `estadoDoMarco`): fica travado enquanto algum pré-requisito não foi concluído. Mas essa informação morre dentro da aba Objetivos. Fora dela, uma tarefa de um marco futuro tem o mesmo peso de uma tarefa que pode ser feita agora.

O efeito é o que o usuário descreveu: um objetivo quebrado em vários marcos sequenciais gera 19 tarefas no backlog. Nenhuma delas está errada, mas a maioria pertence a etapas que ainda não começaram. O backlog deixa de ser uma fila de ação e vira um depósito. A regra que o usuário quer é de **visibilidade**, não de bloqueio: continuar podendo abrir o marco, ler, concluir e mexer em tudo pela aba Objetivos; só o backlog (e as visões que o espelham) passa a mostrar o que está disponível agora.

Isso combina com a decisão já registrada no app: dependência é aviso, nunca bloqueio. O marco travado continua acessível e concluível; ele só não disputa atenção na fila do dia a dia. Nada de schema novo é necessário — os dados de status, marcos e vínculos já existem.

# Proposal

## Definição de tarefa disponível

Uma tarefa do backlog está **disponível** quando:

1. não pertence a nenhum objetivo (`objetivo_id` vazio) — tarefa solta é sempre do usuário; ou
1. pertence a um objetivo **ativo** e:
   - não tem marco (`marco_id` vazio) — tarefa solta no objetivo; ou
   - tem marco **aberto** e **sem pré-requisito pendente** (todos os marcos de `marco_dependencias` estão `concluido`).

Fica **indisponível** (sai do backlog) quando:

- o objetivo está `pausado` ou `concluido` (regra atual, mantida); ou
- o marco da tarefa está `concluido`; ou
- o marco está aberto mas algum pré-requisito ainda não foi concluído (travado).

A regra usa **dependência explícita** (`depende_de`), não a posição do marco. Quem não ligou um marco no outro continua com todos os marcos disponíveis; quem encadeou vê só a ponta da corrente. Isso preserva a promessa de que o plano não exige ordem.

**Urgência vence o filtro.** Tarefa marcada como urgente sempre entra em `todo`, mesmo em marco travado/concluído ou objetivo pausado: é um override explícito do usuário e não pode ser esquecida justamente por causa da regra de foco. Ela mantém o cadeado/informação de marco no chip, mas aparece.

## Onde a regra vale

O filtro acontece no backend, num ponto só: `current_board`. Assim valem juntos:

- **Semana** (`/api/board` → `board.todo` → `BacklogBar`);
- **Hoje** (`/api/hoje` → `todo` → bloco "Backlog — puxar para hoje").

O filtro atinge **só `todo`** (backlog de verdade). Tarefas já planejadas (`doing`), concluídas (`done`) e encerradas (`encerrada`) continuam aparecendo na semana normalmente: foram uma decisão explícita do usuário e sumir com elas quebraria o compromisso do dia. O que muda é a fila de onde se escolhe o que planejar. Uma tarefa planejada cujo marco está travado ganha um cadeado discreto no chip — aviso, não remoção.

A aba **Objetivos** não muda: `objetivo_to_dict` continua devolvendo todas as tarefas e marcos, com os avisos atuais. Tarefa oculta do backlog continua visível, editável e concluível no detalhe do objetivo (`ObjetivoPlano`, `ObjetivoFluxo`). Nada é apagado nem movido; só deixa de aparecer na fila.

O **contexto do agente** (`agent.build_context`) continua usando `kanban.list_board` e enxergando tudo, porque planejar objetivo exige o plano inteiro. Ele só ganha uma linha com a contagem de ocultas, para não tratar como ação imediata o que a UI escondeu.

## Contagem e copy

`current_board` passa a devolver, além de `backlog_oculto` (total, mantido para compatibilidade), um detalhamento:

- `backlog_oculto_objetivo`: tarefas de objetivo pausado/concluído;
- `backlog_oculto_marco`: tarefas em marco travado ou já concluído.

Cada item de `todo_oculto` carrega `motivo_oculto` (`"objetivo"` ou `"marco"`). `to_dict` passa a expor `marco_id`, e `current_board` marca `marco_travado: true` nas tarefas planejadas que estão em marco travado.

A linha discreta que já existe embaixo do backlog (`BoardView.tsx:164`) explica o motivo, sem culpar o usuário:

- só objetivo: `"3 tarefas ocultas — objetivo pausado ou concluído"` (copy atual);
- só marco: `"7 tarefas ocultas — marcos ainda travados"`;
- os dois: `"10 tarefas ocultas — 3 de objetivo pausado, 7 em marcos travados"`.

No **Hoje**, o bloco de puxar do backlog ganha a mesma linha quando houver tarefas ocultas; se o backlog visível estiver vazio, o texto do vazio aponta para a visão completa em vez de sugerir que não há nada.

## Visão completa: modal "Tarefas"

O caminho de volta é uma **visão completa num modal grande**, aberta pelos dois lugares:

- botão **"Ver todas"** ao lado do backlog da Semana;
- a própria **linha de contagem** ("7 tarefas ocultas…"), que abre o modal já filtrado em "Ocultas";
- link equivalente no bloco de backlog do Hoje.

O modal usa `Dialog` do `@base-ui/react`, ocupa quase a tela (`max-w-5xl`, altura ~85vh, header fixo e corpo com scroll), raio 16, borda hairline, sem sombra. Fecha com Esc, clique fora e botão fechar; foco preso enquanto aberto; `aria-labelledby` no título.

### Conteúdo e agrupamento

**Objetivo primeiro**, como pedido:

1. **Sem objetivo** — tarefas soltas, sempre disponíveis.
1. Cada objetivo **ativo**, na ordem em que já aparecem em Objetivos.
1. Objetivos **pausados/concluídos** por último, recolhidos por padrão.

Dentro de cada objetivo:

- marcos na ordem de `marcosEmOrdem` (abertos por `posicao`, concluídos no fim), cada um com selo **Disponível**, **Travado por “Marco X”** ou **Concluído**;
- bloco **Sem marco** para tarefas soltas no objetivo.

Cada linha de tarefa traz checkbox de conclusão (20px), dot de categoria, título truncado, ícone de nota quando houver, selo de disponibilidade e ações **Abrir** (TaskDetail) e **Planejar** (Seg…Dom + "a agendar").

Cabeçalho do modal: título "Tarefas", contagem `"19 no total · 4 disponíveis · 15 ocultas"` e pills de filtro **Todas** (padrão) · **Disponíveis** · **Ocultas**, no padrão de filtro do app (ativo = ink + paper). O filtro combinado com a busca livre por título. Estado vazio por filtro ("nenhuma tarefa oculta — tudo disponível").

### Interação

- **Abrir** monta o `TaskDetail` existente por cima do modal (mesmo overlay da Semana), com nota, categoria e vínculo ao objetivo.
- **Concluir** chama `api.placeTask(id, "done", 999)`; a tarefa sai da lista (não é mais backlog) e as contagens atualizam.
- **Planejar** chama `api.placeTask(id, dia, 999)`. Tarefa de marco travado também pode ser planejada: a dependência é aviso, o usuário manda. Ela sai do backlog filtrado e aparece na semana com o cadeado.
- Toda ação chama `refresh()` (recarrega `/api/board` e `/api/hoje`) e o modal recarrega `api.listObjetivos()` para manter títulos, marcos e selos em dia.
- Sem drag-and-drop dentro do modal: escolher o dia por menu evita um segundo contexto de DnD e funciona no teclado.

O corpo do modal não duplica dados no backend: recebe `board` e `hoje` já carregados, pede `api.listObjetivos()` na abertura e cruza por `objetivo_id`/`marco_id`. O componente fica em `src/components/TarefasDialog.tsx`, usado por `BoardView` e `HojeView`.

## Tarefa urgente

Um clique dentro do `TaskDetail` transforma a tarefa em urgente. Urgência é um sinal visual e uma prioridade de leitura, não um bloqueio: a tarefa continua no lugar dela, mas para de passar despercebida.

### Dado e API

- `tasks.urgente INTEGER NOT NULL DEFAULT 0`, adicionado ao `backend/schema.sql` e à migration aditiva `_migrate_tasks` via `_ensure_column` — DB antigo ganha a coluna com 0, nada é reescrito.
- `kanban.to_dict` expõe `urgente: bool`; `create_task` aceita `urgente=False`; `update_task` aceita `urgente` (booleano, `1/0` normalizado).
- `PATCH /api/tasks/{id}` já repassa o patch: nenhuma rota nova.
- As tools `criar_tarefa` e `atualizar_tarefa` do agente ganham `urgente`; `build_context` e `listar_tarefas` marcam `[urgente]` para o agente não ignorar.

### Na tela

- `TaskDetail` ganha um botão de alternância logo abaixo do título: `Flag` + **"Marcar como urgente"**; quando ativo, **"Urgente — remover"**, com `aria-pressed`. A ação é imediata (`api.updateTask(id, { urgente })`), sem depender do "Salvar" do resto do formulário; erro cai na área de erro existente. Tarefa de hábito (`habit_id`) não mostra o botão.
- **Chip do backlog e pill da Semana**: borda `Ember` (`#ff8400`) e ícone `Flag` de 12px com `title="Urgente"`/`aria-label`; tarefa concluída/encerrada ignora o destaque (não precisa mais de atenção). O título continua `Ink` para não sacrificar leitura.
- **Selo "urgente"**: pequeno, fundo `Ember` e texto `Ink` (contraste ~7,7:1). Não usar texto Ember sobre branco (reprova em contraste) nem vermelho: `red-*` é reservado a erro/gravação no `DESIGN.md`. O amarelo `#fecc33` continua sendo "Hoje"/proteção; urgência usa o token de pendência/risco.
- **Hoje e backlog**: urgentes aparecem primeiro na lista (ordem manual preservada dentro de cada grupo); a linha de contagem não conta urgentes como ocultas.
- **Modal "Tarefas"**: urgentes primeiro dentro de cada marco e um total `· N urgentes` no cabeçalho. Nada de filtro próprio de urgência na v1: o destaque já resolve a leitura.
- **Semana**: a pill urgente continua na posição em que foi planejada; só o estilo muda, para não bagunçar o dia.

O estado visual nunca depende só de cor: cadeado/ícone + texto no selo + `title`/`aria-label` garantem a leitura por quem não distingue vermelho/laranja.

## Casos de borda

- **Objetivo sem marcos**: todas as tarefas do objetivo ficam disponíveis enquanto ele estiver ativo — comportamento igual ao de hoje.
- **Marco sem tarefas**: não entra no backlog (não tem tarefa), mas segura os dependentes até ser concluído. O bloqueio é consequência, não bug.
- **Marco concluído com tarefa aberta**: a tarefa some da fila mesmo assim e aparece no bloco "Ocultas" como "Concluído". Ela não se perde: continua no detalhe do objetivo, e reabrir o marco a devolve à fila.
- **`marco_id` órfão** (marco excluído): trata como tarefa sem marco (disponível), em vez de sumir silenciosamente.
- **DB antigo sem `objetivo_marcos`/`marco_dependencias`**: a consulta guarda por `sqlite_master` (padrão já usado em `objetivos.py`) e devolve conjunto vazio; nada quebra.
- **Objetivo com tarefa em marco travado e tarefa solta**: a solta aparece, a travada vai para "Ocultas" — o objetivo não é escondido por inteiro.
- **Tarefa oculta marcada como urgente**: volta para a fila na hora (override); o cadeado do marco continua visível.
- **Tarefa urgente concluída**: perde o destaque e não é reordenada; concluída não precisa chamar atenção.
- **Tarefa oculta concluída/planejada por fora** (Objetivos, TaskDetail): some do modal no próximo refresh, sem estado fantasma.
- **Tarefa "a agendar" (doing sem dia) de marco travado/objetivo inativo**: volta ao backlog (`semana NULL`) antes de o quadro ser montado; não fica na fila pedindo data. Tarefa já planejada num dia continua na semana com o cadeado.

## Fora de escopo

- Transformar dependência em bloqueio de verdade (concluir marco travado continua permitido).
- Mudar a ordem ou o cálculo de `estadoDoMarco` na aba Objetivos.
- Filtrar tarefas planejadas/concluídas da semana.
- Esconder tarefas do contexto do agente além do que `list_board` já mostra.
- Drag-and-drop dentro do modal.
- Filtro dedicado de urgentes no modal (o destaque + ordenação resolve na v1).
- Tabela nova: a única mudança de schema é a coluna aditiva `tasks.urgente`.

# Implementation Plan

## A. Backend — classificação e filtro

- [x] A.1 Em `backend/kanban.py`, criar `_disponibilidade(conn)` que lê `objetivos.status`, `objetivo_marcos.status` e `marco_dependencias` (com guarda em `sqlite_master` para DB antigo) e devolve `inativos` e `bloqueados` (marcos concluídos + marcos com pré-requisito aberto).
- [x] A.2 `to_dict` passa a devolver `marco_id` (coluna já existe em `tasks`) e `urgente` (coluna nova).
- [x] A.3 `current_board` particiona `todo` em disponíveis (`todo`) e ocultos (`todo_oculto`, com `motivo_oculto`), mantendo `backlog_oculto` e adicionando `backlog_oculto_objetivo` / `backlog_oculto_marco`. Urgente nunca entra em `todo_oculto`.
- [x] A.4 `current_board` ordena `todo` com urgentes primeiro (estável por `position`) e marca `marco_travado: true` nas tarefas de `doing` cujo marco está travado, sem removê-las.
- [x] A.5 `habits.get_hoje` repassa `todo_oculto` e os três contadores (herdados de `current_board`, sem duplicar a regra).
- [x] A.6 `agent.build_context` adiciona uma linha curta com `backlog_oculto_*` ao bloco do quadro, mantendo `list_board` como fonte das tarefas.

## B. Frontend — fila enxuta e visão completa

- [x] B.1 `src/types.ts`: `marco_id?`, `motivo_oculto?`, `marco_travado?`, `urgente?` em `Task`; `todo_oculto?` e os contadores em `Board` e no retorno de `getHoje`.
- [x] B.2 `BoardView`/`BacklogBar`: badge conta só disponíveis; linha de contagem com copy por motivo e botão "Ver todas"; abrir pela contagem seleciona o filtro "Ocultas".
- [x] B.3 `HojeView`: linha de ocultas no bloco "Backlog — puxar para hoje", link para o mesmo modal e empty state que aponta para ele; urgentes primeiro na lista.
- [x] B.4 `TaskPill` e `BacklogChip`: cadeado (`Lock`, 11px, `aria-hidden` + `title`) quando `marco_travado`, sem alterar clique/arraste.
- [x] B.5 Criar `src/components/TarefasDialog.tsx`: Dialog base-ui, header fixo com contagem e filtros, busca, agrupamento Sem objetivo → objetivos ativos → pausados/concluídos, marcos por `marcosEmOrdem`, selos Disponível/Travado por “X”/Concluído, ações Abrir/Concluir/Planejar, empty states, teclado e foco.
- [x] B.6 Wire do `TarefasDialog` em `BoardView` e `HojeView`, passando `board`/`hoje`, `refresh` e callbacks de abrir tarefa.
- [x] B.7 Ajustar copy pt-BR e garantir que o modal usa só tokens existentes (Ink, Ink Soft, Mist, Hairline, Sage, Ember; raio 16; sem sombra).

## C. Tarefa urgente

- [x] C.1 `backend/schema.sql` + `_migrate_tasks`: coluna `urgente INTEGER NOT NULL DEFAULT 0` (aditiva, DB antigo ganha 0).
- [x] C.2 `kanban.create_task`/`update_task` aceitam `urgente`; `to_dict` devolve booleano.
- [x] C.3 `TaskDetail`: botão `Flag` "Marcar como urgente"/"Urgente — remover" com `aria-pressed`, gravação imediata via `api.updateTask`, erro na área existente; oculto em tarefa de hábito.
- [x] C.4 Estilo urgente em `BacklogChip`, `TaskPill`, linhas do Hoje e do `TarefasDialog`: borda/ícone Ember, selo "urgente" Ember com texto Ink, `title`/`aria-label`; concluídas sem destaque.
- [x] C.5 Ordenação: urgentes primeiro em `todo` (backend) e na lista do Hoje/modal (frontend), preservando a ordem manual dentro de cada grupo.
- [x] C.6 Tools do agente (`criar_tarefa`, `atualizar_tarefa`) aceitam `urgente`; contexto e `listar_tarefas` mostram `[urgente]`.

## D. Documentação e verificação

- [x] D.1 Atualizar `AGENTS.md` (layout: `TarefasDialog`, `kanban._disponibilidade`, `todo_oculto`, `tasks.urgente`) e a nota de que dependência é aviso, nunca bloqueio.
- [x] D.2 Smoke test cobre DB antigo e novo; `pnpm build` passa; revisar visual em Hoje, Semana e dialogs.

# Test Plan

- [x] T.1 **Dado** um objetivo ativo com dois marcos encadeados (B depende de A) e uma tarefa em cada, **quando** carrego `/api/board`, **então** só a tarefa de A aparece em `todo`; a de B aparece em `todo_oculto` com `motivo_oculto="marco"` e `backlog_oculto_marco=1`.
- [x] T.2 **Dado** o mesmo cenário, **quando** concluo o marco A, **então** a tarefa de B passa para `todo` e `backlog_oculto_marco` volta a zero.
- [x] T.3 **Dado** um objetivo com marco concluído e tarefa aberta, **quando** carrego o quadro, **então** a tarefa fica em `todo_oculto`, continua em `/api/objetivos/{id}` e volta a `todo` se o marco for reaberto.
- [x] T.4 **Dado** um objetivo pausado e uma tarefa solta sem objetivo, **quando** carrego `/api/hoje`, **então** a solta aparece em `todo`, a do objetivo aparece em `todo_oculto` com `motivo_oculto="objetivo"` e os contadores batem.
- [x] T.5 **Dado** uma tarefa planejada na semana cujo marco está travado, **quando** carrego `/api/board`, **então** ela continua em `doing` com `marco_travado=true` e não é contada em `backlog_oculto`.
- [ ] T.6 **Dado** o modal "Tarefas" aberto em "Todas", **quando** concluo ou planejo uma tarefa, **então** a lista e as contagens atualizam sem fechar o modal e a tarefa some do backlog (ou aparece na semana, se planejada).
- [x] T.7 **Dado** um DB criado antes de `objetivo_marcos`/`marco_dependencias`, **quando** rodo o smoke test, **então** `current_board` responde sem erro e comporta-se como antes (sem ocultas por marco).
- [x] T.8 **Dado** um DB antigo sem `tasks.urgente`, **quando** inicio o app, **então** a migration adiciona a coluna com 0 e as tarefas existentes continuam não urgentes.
- [x] T.9 **Dado** uma tarefa em marco travado, **quando** faço `PATCH /api/tasks/{id}` com `urgente: true`, **então** ela aparece em `todo` (não em `todo_oculto`), `urgente` volta `true` e as contagens de ocultas diminuem.
- [ ] T.10 **Dado** o `TaskDetail` aberto numa tarefa comum, **quando** clico em "Marcar como urgente", **então** o chip na Semana/Hoje e a linha do modal ganham o destaque Ember, a ordem coloca a tarefa primeiro e o botão vira "Urgente — remover".
