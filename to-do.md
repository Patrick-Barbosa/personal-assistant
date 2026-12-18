# Notas — improvement backlog

Tracking for the Notas page rework. Items checkable in order; each should land behind a build (`pnpm build`) + smoke (`python3 backend/smoke_test.py`) pass.

## Hoje
- [x] Redesign do Hoje: hero "Agora" + blocos Manhã/Tarde/Noite com scroll interno + trilha Hábitos/Backlog. Tarefa sem período fica no backlog até o usuário arrastar; gestão de hábitos foi para um dialog e a nota rápida saiu da tela.
- [x] Hoje focado no dia: só tarefas planejadas para a data (+ hábitos), fila "A alocar" para as sem período e backlog atrás do filtro explícito "Não planejadas" (aberto/fechado e categoria persistem no `localStorage`). `/api/hoje` passou a devolver só o `doing` do dia.

## Contas
- [x] Tela de entrar/criar conta antes do app (sessão de 30 dias em cookie), cadastro com código opcional, perfil com nome, @usuário e foto e troca de senha. Cada conta tem um SQLite próprio em `USERS_DIR/<id>.db`; a conta inicial nasce de `TIBA_PASSWORD` e migra o banco legado.

## Objetivos
- [x] Redesign da aba: linha de estado única; Fila (porquê, progresso, próximo passo e foco da semana inline) e Mês (calendário de tarefas + Gantt de foco com barras mescladas). Detalhe em Agora / Caminho / Este mês, com "Por que isso importa" e números recolhidos.
- [x] `objetivos.motivo` separado de `descricao`; tarefas podem ser planejadas em semanas futuras via `/api/tasks/{id}/place` (`semana`).
- [x] Conclusão com animação, sem exigir bater meta.

## Métricas
- [x] Seção Objetivos com caminho, ritmo, foco da semana, contribuição e próximo passo; idade e sessões totais por hábito.
- [x] Celebrações de marco (sequência 7/30/100/365 e tempo 4/12/26/52 semanas) no Hoje e no registro "Conquistas", com `visto_em` no banco.

## Visualization
- [ ] Note list density: single-line rows with snippet + date badge (mirror Semana single-line cards).
- [ ] Reading typography: shared `.md-body` rhythm already exists — audit sizes/widths against a `65ch` measure.
- [ ] Empty states with actions ("write your first daily note in Hoje", "+ new note" inline).

## AI writing assistance
- [ ] Continue/expand selection: send selected text + persona, stream result back into the editor.
- [ ] Tone/format actions: bullets↔prose, summarize, titles — small toolbar, same `POST /api/chat` pipe.
- [ ] Local drafts: never auto-overwrite; AI output lands as suggestion first (see Diff).

## Correlations between notes
- [ ] "Related notes" panel: backend scores overlap (shared terms/tags/links) and returns top-N per note.
- [ ] Backlinks: every `[[link]]`/`@ref` renders both directions; list incoming refs under the preview.
- [ ] Graph opt-in later — list first, visualize only if the list proves useful.

## Organization by folders
- [ ] Decide model first: folders (single parent) vs tags (multi). Recommendation: tags via existing `categorias`, virtual folders as saved filters — no schema migration.
- [ ] If folders win: `pasta` column on tasks table (nullable, additive migration in `db.py`), drag-to-move in a sidebar tree.

## Preview optimization
- [ ] Render only on save/selection change (memoize `ReactMarkdown` output); large notes lag on each keystroke today.
- [ ] Sync scroll editor↔preview; highlight active block.
- [ ] Reuse one `.md-body` stylesheet everywhere (chat, Notas, task preview already share it — keep it that way).

## Diff of AI suggestions
- [ ] Side-by-side diff view for AI-proposed edits (`diff` + `@git-diff-view/*` are already deps — see TaskDetail "diff" tab pattern).
- [ ] Accept per-hunk or accept-all; rejected hunks disappear without touching the doc.

## Mermaid previews in notes
- [ ] Map ` ```mermaid ` fences to a diagram component via `ReactMarkdown` `components` prop (same pattern as a future ` ```kanban ` block).
- [ ] Render finished messages/notes only — raw source while streaming/typing (no live render).

## HTML previews in notes
- [ ] Opt-in sandboxed iframe (`sandbox=""`, no scripts) for ` ```html ` fences.
- [ ] Never `rehype-raw` inline HTML in the main markdown flow — model output stays inert; HTML lives only in the fenced sandbox.
