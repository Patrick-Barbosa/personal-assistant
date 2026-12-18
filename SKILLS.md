# Skills — curadoria do Tiba

Quais skills podem rodar neste projeto, por quê, e como reverter. O contrato de
design está em `DESIGN.md`; a operação do dia a dia, em `AGENTS.md`.

## Regra de precedência

`AGENTS.md` + `DESIGN.md` > convenções do repositório > qualquer skill.
Skill é **aconselhamento**, nunca override do contrato. Se uma skill pedir uma
paleta nova, sombra, gradiente ou "modernizar" o layout, ignore essa parte.

## Ativas

| Skill | Escopo | Uso |
|---|---|---|
| `impeccable` | direção visual | `audit`, `critique`, `polish`. Não rodar `init`/`document` sem pedido. Trate `DESIGN.md` como brief. |
| `web-design-guidelines` | a11y/keyboard | Auditoria de acessibilidade e navegação por teclado. Não é direção visual. |
| `opencode` | meta | Dúvidas de config/schema do próprio OpenCode. |
| `report` | meta | Abrir issue de bug do OpenCode. |
| `tinyspec-new` | spec | Cria um spec em `.specs/` a partir de uma descrição e refina com o usuário. |
| `tinyspec-refine` | spec | Refina Background/Proposal e monta o plano de implementação (A, A.1…). |
| `tinyspec-chat` | spec | Conversa antes de escrever o spec (sem salvar nada até o usuário pedir). |
| `tinyspec-diagram` | spec | Propõe e insere diagramas Mermaid num spec existente. |
| `tinyspec-do` | spec | Executa o plano do spec por grupos de tarefas, com commit por grupo. Só por invocação explícita (`@tinyspec-do`). |
| `tinyspec-task` | spec | Executa uma tarefa específica (`@tinyspec-task <spec> A.1`). Só por invocação explícita. |
| `tinyspec-oneshot` | spec | Executa todos os specs pendentes ou gera specs de um prompt e executa. Só por invocação explícita. |

### TinySpec

Ferramenta externa (`tinyspec` via cargo) para specs em `.specs/`. O pacote original
traz 7 skills em `.claude/skills/`; aqui elas moram em `.opencode/skills/tinyspec-*`
e foram adaptadas para OpenCode: `$ARGUMENTS` virou "o argumento passado com a skill",
`AskUserQuestion` virou a tool `question`, e `tinyspec init` não deve ser rodado
(escreveria em `.claude/skills`). As três skills de execução (`do`, `task`, `oneshot`)
têm `opencode/autoinvoke: false` porque mexem em código e fazem commit; carregue-as
explicitamente com `@tinyspec-do`, `@tinyspec-task` etc.

Specs em `.specs/` são documentos de planejamento e podem ser versionados; o binário
fica em `~/.cargo/bin/tinyspec`. Comandos úteis: `tinyspec list`, `tinyspec view <nome>`,
`tinyspec status`, `tinyspec dashboard`.

## Desativadas neste projeto

| Skill | Onde estava | Como foi desativada | Por quê |
|---|---|---|---|
| `frontend-design` | global (`~/.agents/skills`) | `deny` em `opencode.json` | genérica; competia com o `DESIGN.md` |
| `redesign-existing-projects` | global (`~/.agents/skills`) | `deny` em `opencode.json` | propõe redesenho amplo; o app tem contrato próprio |
| `ui-ux-pro-max` | local (`.opencode/skills`) | movida para `.opencode/skills-disabled/` | genérica e com docs em `${CLAUDE_PLUGIN_ROOT}`/`.claude/skills`, que não resolvem no OpenCode |

As duas globais **não foram apagadas**: o `deny` vale só para este projeto e os
outros repositórios continuam usando. A `ui-ux-pro-max` foi arquivada, não apagada.

## Reativar

1. Editar `opencode.json` e remover o `deny` correspondente em `permissions`.
2. Para a `ui-ux-pro-max`, mover a pasta de `.opencode/skills-disabled/` de volta
   para `.opencode/skills/`.
3. Antes de usar, reler `DESIGN.md` e `AGENTS.md` § Skills — a precedência não muda.

## Adicionar

- Prefira skill com escopo claro (a11y, performance, meta). Evite "design genérico".
- Toda skill nova entra na tabela "Ativas" com o escopo e o limite de uso.
- Se a skill trouxer paleta/fonte própria, ela não substitui `DESIGN.md`.
