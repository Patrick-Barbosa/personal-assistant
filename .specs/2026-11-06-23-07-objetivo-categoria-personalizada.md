---
tinySpec: v0
title: Objetivo Categoria Personalizada
applications:
    -
---

# Background

O objetivo já tem categoria: `objetivos.categoria` guarda o id da categoria (texto, até 30 caracteres) e o dialog de criar/editar objetivo mostra pills de categoria. O problema é a origem dessa lista. `ObjetivoDialogs.tsx` importa `CATEGORIES` de `src/types.ts`, uma lista fixa com os seis presets (`trabalho`, `estudo`, `pessoal`, `saude`, `ideia`, `habitos`). Categorias personalizadas criadas pelo usuário vivem em outro lugar: na tabela `categories`, expostas por `GET/POST/DELETE /api/categorias` e hoje criadas dentro do `TaskDetail` ("Nova categoria…" com nome + cor).

Isso gera três desencontros:

1. **Criar objetivo não aceita categoria personalizada.** Quem já criou "Faculdade", "Casa" ou "Finanças" para tarefas não vê essas opções no dialog de objetivo; só restam os presets fixos.
1. **Não dá para criar uma categoria ali.** Para usar uma categoria nova no objetivo, o usuário precisa sair de Objetivos, abrir uma tarefa qualquer, criar a categoria e voltar. É um fluxo escondido e sem relação com o que ele estava fazendo.
1. **A exibição não resolve ids personalizados.** `ObjetivosView` e `ObjetivoDetail` chamam `categoryColor`/`categoryLabel` sem passar a lista de categorias. Categoria criada pelo usuário cai no fallback: dot cinza (`#d9d9d9`) e o id cru no lugar do nome.

O banco e a API já suportam tudo que é necessário: `objetivos.categoria` é texto livre e `/api/categorias` já cria a categoria global. A correção é de UI e de fluxo, sem schema novo.

# Proposal

## Princípio

Categoria é **global**, compartilhada por tarefas, notas e objetivos, como já acontece hoje. O objetivo não ganha categoria própria nem tabela nova: o dialog passa a listar as categorias reais do usuário (presets + personalizadas) e permite criar uma nova ali mesmo, reutilizando `POST /api/categorias`. Cores de categoria continuam sendo **dado do usuário**, não token de marca; nenhuma paleta nova é criada.

## Carregar categorias uma vez na aba

`ObjetivosView` passa a carregar `api.listCategorias()` junto de `api.listObjetivos()` e `api.getBoard()` no `useEffect` inicial. A lista fica em estado (`cats: Category[]`) e é repassada para:

- `ObjetivoCard` (dot do card na lista);
- `ObjetivoDetail` (cabeçalho e tarefas vinculadas — resultado e tarefas também mostram categoria);
- `ObjetivoDialog` (pills de criar/editar);
- `TarefaDialog` (pills de nova tarefa vinculada, que hoje também usam a lista fixa).

Enquanto a lista não chegou, ou se a chamada falhar, o dialog usa os seis presets estáticos como fallback — os ids coincidem com os presets semeados em `db._seed_categories`, então nada muda para quem só usa o padrão.

## Novo objetivo / editar objetivo

- As pills de categoria passam a vir de `cats` (menos `habitos`, que é categoria fixa de hábito e não se aplica a objetivo).
- Abaixo das pills, um controle discreto de **nova categoria**, no mesmo padrão do `TaskDetail`:
  - input curto com placeholder "Nova categoria…" e `aria-label`;
  - seis swatches de cor, reaproveitando `CATEGORY_COLORS` de `src/types.ts`;
  - `Enter` ou botão "Criar" chama `api.createCategoria(nome, cor)`;
  - a categoria criada entra na lista e já fica selecionada no objetivo em edição;
  - nome vazio não cria; nome com mais de 30 caracteres é barrado antes (ou aparado) com mensagem clara;
  - se já existir categoria com o mesmo nome (comparação trim + case-insensitive), seleciona a existente em vez de duplicar;
  - erro da API aparece em texto `red-700` dentro do dialog, sem fechar o formulário.
- O dialog continua sem salvar o objetivo sozinho: criar categoria é imediato (é uma entidade global), mas o objetivo só persiste ao clicar em "Criar objetivo"/"Salvar".
- Editar um objetivo existente mostra a categoria atual selecionada, inclusive personalizada; trocar a categoria não mexe em tarefas já vinculadas.

## Exibição

- `ObjetivoCard` usa `categoryColor(objetivo.categoria, cats)`.
- `ObjetivoDetail` usa `categoryLabel(objetivo.categoria, cats)` e `categoryColor(..., cats)` no cabeçalho; a lista de tarefas vinculadas (dot + `categoryLabel`) também recebe `cats`.
- Categoria vazia continua como "Sem categoria"; categoria removida depois de vinculada não quebra a tela (fallback atual devolve o id).
- `TarefaDialog` usa a mesma lista dinâmica para a categoria da tarefa criada.

## Categoria removida

`categories.delete_category` continua como está: limpa `tasks.categoria`, mas não mexe em objetivos. Se uma categoria usada por um objetivo for excluída, o objetivo mantém o id antigo e a tela cai no fallback atual (dot cinza e id no lugar do nome). Nada quebra, e o usuário resolve editando o objetivo e escolhendo outra categoria. Não é criada tela de gestão de categorias.

## Fora de escopo

- Categoria privada por objetivo ou hierarquia de categorias.
- Tela dedicada de gerenciar categorias (renomear, trocar cor, excluir) fora do fluxo de tarefa/objetivo.
- Mudança de schema, nova rota ou migração: `objetivos.categoria` e `/api/categorias` já bastam.
- Alterar as cores padrão ou introduzir tokens visuais novos.

## Riscos e decisões

- **Categoria global cria acoplamento visível:** criar "Faculdade" no objetivo a deixa disponível em tarefas e notas. É o comportamento desejado e o mesmo que já ocorre ao criar pelo `TaskDetail`.
- **Categoria órfã continua possível:** excluir uma categoria usada por objetivo deixa o id antigo no objetivo (comportamento atual, fora do escopo). O fallback cinza/id mantém a tela estável; reatribuir é uma edição do objetivo.
- **Lista fixa como fallback** evita dialog vazio se `/api/categorias` falhar; o erro de carregamento não bloqueia criar objetivo com preset.
- **Sem alteração de DESIGN.md:** a feature não cria token, fonte, raio ou componente visual novo; os swatches já existem no `TaskDetail`.

# Implementation Plan

- [x] A: Estado de categorias na aba Objetivos
  - [x] A.1: Em `ObjetivosView.tsx`, carregar `api.listCategorias()` junto de objetivos e board; guardar `cats` e atualizar depois de criar categoria.
  - [x] A.2: Passar `cats` para `ObjetivoCard`, `ObjetivoDetail`, `ObjetivoDialog` e `TarefaDialog`.
- [x] B: Dialog de objetivo
  - [x] B.1: Generalizar `CategoriaPills` para receber `cats: Category[]` e manter o filtro de `habitos`.
  - [x] B.2: Adicionar criação inline de categoria (input + swatches de `CATEGORY_COLORS` + Enter/botão), com validações e seleção automática.
  - [x] B.3: Usar fallback estático de `CATEGORIES` quando a lista real ainda não carregou ou falhou.
- [x] C: Exibição e dialog de tarefa
  - [x] C.1: Usar `categoryColor`/`categoryLabel` com `cats` no card e no detalhe (cabeçalho + tarefas vinculadas).
  - [x] C.2: Trocar as pills do `TarefaDialog` pela lista dinâmica.
- [ ] D: Verificação
  - [x] D.1: Estender `backend/smoke_test.py` com objetivo usando categoria personalizada (contrato já existente; sem mudança de rota).
  - [x] D.2: Rodar `python3 backend/smoke_test.py` e `pnpm build`.
  - [ ] D.3: Conferir visualmente criar objetivo com categoria nova, reabrir, editar e remover a categoria.

# Test Plan

- [ ] T.1: Dado um objetivo novo com categoria personalizada criada no próprio dialog, quando salvo, então o card e o detalhe mostram o nome e a cor corretos.
- [ ] T.2: Dado um objetivo com categoria personalizada, quando aberto para edição, então a pill correspondente aparece selecionada.
- [ ] T.3: Dado o campo de nova categoria vazio, quando o usuário confirma, então nada é criado e o dialog permanece aberto.
- [ ] T.4: Dado um nome já existente, quando o usuário tenta criar, então a categoria existente é selecionada sem duplicar.
- [ ] T.5: Dada uma categoria usada por um objetivo, quando ela é excluída, então o objetivo continua existindo com o id antigo, a tela cai no fallback sem quebrar e o usuário consegue reatribuir ao editar.
