<p align="center">
  <img src="public/logo.png" alt="Tiba" width="120" />
</p>

<h1 align="center">Tiba</h1>

<p align="center">Sistema pessoal semanal: tarefas, hábitos, objetivos de longo prazo, notas em Markdown, métricas e um assistente de IA — tudo em um só lugar.</p>

**Produção:** <https://tiba-patrick.fly.dev>

## O que tem

- **Hoje** — foco do dia: tarefa "Agora", fila "A alocar", blocos Manhã/Tarde/Noite, hábitos, urgentes e backlog sob demanda.
- **Semana** — planejamento por dia da semana (semanas ISO), arrasto, fila "A agendar" e fechamento semanal.
- **Objetivos** — metas de longo prazo com fila de prioridade, marcos, dependências, contribuição, resultados e anexos.
- **Notas** — notas em Markdown e notas diárias, com organização por IA.
- **Métricas** — evolução dos hábitos, sequências/escudos, conquistas, objetivos e resumo semanal por IA.
- **Chat** — agente de IA (DeepSeek) com ferramentas para tarefas, categorias, hábitos, notas e objetivos; entrada por voz (Groq Whisper).
- **Contas** — login por cookie, cadastro com código opcional, perfil com foto e isolamento por banco SQLite próprio.

## Stack

- **Backend:** Python 3.12 stdlib (`http.server`, `sqlite3`, `urllib`) — sem dependências pip.
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4.
- **Banco:** SQLite (um arquivo por conta em produção).
- **Deploy:** Fly.io (1 máquina, volume persistente, auto-stop).

## Rodando localmente

Pré-requisitos: Python 3.12+, Node.js 22+ e pnpm.

```sh
cp .env.example .env   # preencha DEEPSEEK_API_KEY e GROQ_API_KEY para IA/voz
pnpm install
sh start_web.sh        # backend em :8000 + Vite em :1420
```

Abra <http://localhost:1420>. O modo local usa `TIBA_AUTH=off` e grava em `cofres/cache.db`.

> Os dados de produção ficam na Fly.io; `cofres/` local é apenas backup/ambiente de desenvolvimento e não é sincronizado automaticamente.

## Testes e build

```sh
python3 backend/smoke_test.py   # ~250 checks; usa banco temporário
pnpm build                      # typecheck + build de produção
```

## Deploy

```sh
~/.fly/bin/flyctl deploy --remote-only --ha=false -a tiba-patrick
```

O passo a passo completo (volume, segredos, contas, backup) está em [DEPLOY.md](DEPLOY.md).

## Estrutura

- `backend/` — API HTTP, banco SQLite, agente de IA, hábitos, kanban, objetivos, métricas e autenticação.
- `src/` — app React/TypeScript (views, componentes, tipos e cliente da API em `src/api.ts`).
- `public/` — assets estáticos.
- `DESIGN.md` — contrato visual do app.
- `DEPLOY.md` — operação e deploy na Fly.io.
- `SKILLS.md` — curadoria de skills do OpenCode.
- `.specs/` — especificações de features planejadas (TinySpec).
- `to-do.md` — backlog de melhorias.

## Dados e segurança

- `.env`, bancos SQLite, `cofres/`, anexos e arquivos locais nunca vão para o git.
- Chaves de IA ficam em `.env` no desenvolvimento e em `fly secrets` em produção.
- Cada conta tem seu próprio banco em `/data/users/<id>.db`, isolado por arquivo.
- Backups: snapshots diários automáticos do volume na Fly.io + `fly sftp get` para exportar um banco (ver `DEPLOY.md`).

## Licença

[MIT](LICENSE)
