# Deploy — Tiba na Fly.io

Online com banco SQLite no volume persistente, frontend e API no mesmo container.
Custo esperado: **~US$ 0–4/mês**, coberto pelos US$ 5 de uso mensal do plano Free
(máquina 512 MB + volume 1 GB + auto-stop). HTTPS e domínio `*.fly.dev` inclusos.

## 1. Conta e CLI (uma vez)

```sh
curl -L https://fly.io/install.sh | sh   # instala em ~/.fly/bin
~/.fly/bin/flyctl auth signup            # ou: flyctl auth login
```

No **Windows** (PowerShell):

```powershell
iwr https://fly.io/install.ps1 -useb | iex
fly auth login
```

## 2. Criar app, volume e segredos (uma vez)

```sh
# Nome do app precisa ser único no mundo. Se falhar, troque no fly.toml também.
fly apps create tiba-patrick

# Volume do banco + anexos (1 GB). Só pode ser criado com o app parado.
fly volumes create data --region iad --size 1 -a tiba-patrick

# Chaves da IA + conta inicial (não vão para o git nem para a imagem).
# TIBA_PASSWORD semeia a conta `tiba` no primeiro boot e migra /data/cache.db.
# TIBA_SIGNUP_CODE protege o cadastro público (e suas chaves de IA) — recomendado.
fly secrets set \
  DEEPSEEK_API_KEY=... \
  GROQ_API_KEY=... \
  TIBA_PASSWORD='escolha-uma-senha-forte' \
  TIBA_SIGNUP_CODE='um-codigo-combinado' \
  -a tiba-patrick
```

> `TIBA_USER` (padrão `tiba`) e `TIBA_NOME` (padrão `Patrick`) são opcionais.
> `TIBA_PASSWORD` vale **só na criação da conta inicial**; depois, troque a senha
> dentro do app (Perfil → Trocar senha). Sem `TIBA_PASSWORD`, o app sobe sem conta
> e só o cadastro cria usuários. Sem `TIBA_SIGNUP_CODE`, o cadastro fica aberto.

## 3. Deploy

```sh
fly deploy --remote-only --ha=false -a tiba-patrick
```

`--remote-only` compila na Fly (não precisa de Docker local). `--ha=false` garante
**uma única máquina** — o padrão cria 2, o que dobra o custo e quebra o SQLite.

Teste:

```sh
curl https://tiba-patrick.fly.dev/api/health
# {"ok": true, "auth": true, "agent": true}
```

Abra `https://tiba-patrick.fly.dev`: aparece a tela de entrada. Use `tiba` e a
senha definida em `TIBA_PASSWORD`. Depois disso, a sessão dura 30 dias no navegador.

## 4. Migrar o banco local (uma vez)

O primeiro boot com `TIBA_PASSWORD` copia `/data/cache.db` para
`/data/users/<id>.db` (conta inicial) e deixa o arquivo antigo intacto como backup.
Então envie o snapshot **antes** de o app criar a conta:

```sh
# Snapshot limpo em /tmp/opencode/cache-deploy.db
python3 - <<'PY'
import sqlite3
src = sqlite3.connect("cofres/cache.db")
dst = sqlite3.connect("/tmp/opencode/cache-deploy.db")
src.backup(dst)
dst.close(); src.close()
PY

fly machine list -a tiba-patrick        # pegue o ID da máquina
fly machine stop <ID> -a tiba-patrick

fly sftp shell -a tiba-patrick
# no prompt do sftp:
put /tmp/opencode/cache-deploy.db /data/cache.db
rm /data/cache.db-wal
rm /data/cache.db-shm
exit

fly machine start <ID> -a tiba-patrick
```

Anexos (se `cofres/anexos/` existir) vão para `/data/anexos/`; a migração copia
tudo para a pasta da conta inicial (`/data/anexos/<id>/`):

```sh
tar czf /tmp/opencode/anexos.tgz -C cofres anexos
fly sftp shell -a tiba-patrick
put /tmp/opencode/anexos.tgz /data/anexos.tgz
exit
fly ssh console -a tiba-patrick -C "tar xzf /data/anexos.tgz -C /data && rm /data/anexos.tgz"
```

Se a conta já foi criada e você precisa refazer a migração, apague
`/data/users/<id>.db` (e a pasta de anexos da conta) **com a máquina parada**;
o próximo boot copia o legado de novo. Para adicionar dados depois, o caminho é
o backup/restore do banco da conta (`/data/users/<id>.db`).

## 5. Dia a dia

| Ação | Comando |
|---|---|
| Ver status | `fly status -a tiba-patrick` |
| Logs | `fly logs -a tiba-patrick` |
| Novo deploy (código mudou) | `fly deploy --remote-only --ha=false -a tiba-patrick` |
| Trocar senha | No app: avatar → Perfil → Trocar senha |
| Ver contas | `fly ssh console -a tiba-patrick -C "python3 -m backend.auth lista"` |
| Resetar senha (emergência) | `fly ssh console -a tiba-patrick -C "python3 -m backend.auth senha tiba 'nova-senha'"` |
| Backup de uma conta | `fly sftp get /data/users/<id>.db ./conta-backup.db -a tiba-patrick` |
| Custo/faturas | <https://fly.io/dashboard> |

Snapshots diários do volume (5 dias) são automáticos; os primeiros 10 GB são grátis.
Eles cobrem `/data` inteiro (auth.db, usuários e anexos).

## Contas e login

- A tela de entrada aparece antes do app. Login por usuário + senha, sessão de 30
  dias em cookie `HttpOnly`/`SameSite=Lax` (e `Secure` com `COOKIE_SECURE=1`).
- Cadastro público cria uma conta isolada: cada usuário tem um SQLite próprio em
  `/data/users/<id>.db` e anexos em `/data/anexos/<id>/`. Um bug de query não
  consegue ler dados de outra conta.
- `TIBA_SIGNUP_CODE` é o freio de custo: as chaves de IA são compartilhadas pelo
  servidor, então sem código qualquer visitante pode gastar seus créditos. Para
  abrir o cadastro de vez: `fly secrets unset TIBA_SIGNUP_CODE -a tiba-patrick`.
- Perfil: nome, @usuário (o nome de entrada) e foto (recortada para 256px no
  navegador). Trocar a senha derruba as outras sessões; a atual continua.
- Esqueceu a senha? Use o comando de emergência da tabela acima (roda dentro da
  máquina, sem passar pelo login).

## Orçamento — regra de custo zero

A Fly **não tem teto rígido**: se o uso passar de US$ 5 no mês, a organização vira
Pay As You Go e o mês inteiro é cobrado. A garantia aqui é **estrutural**:

| Regra | Valor |
|---|---|
| Plano | Free (nunca faça upgrade para Pay As You Go) |
| Máquinas | **1** (`--ha=false`; sem autoscaling) |
| RAM/CPU | 512 MB, shared-cpu-1x |
| Volume | 1 volume de 1 GB |
| Auto-stop | ligado (`min_machines_running = 0`) |
| Proibido | Postgres gerenciado, IPv4 dedicado, Sprites, extensões, outras regiões |

Pior caso possível (máquina 24/7 + volume + rootfs): **~US$ 4,0/mês**, abaixo dos
US$ 5 de franquia mensal com cartão. Uso real com auto-stop: ~US$ 0,50–1,50/mês.
Em ambos, a fatura fica em **US$ 0,00**.

- Alerta de gasto (já ativo): `fly billing alert set 5 -o patrick-barbosa` —
  e-mail em US$ 4,50 e US$ 5,00 do mês.
- Conferir uso: `fly billing -o patrick-barbosa` e
  `fly billing usage -o patrick-barbosa --by app`.
- Se o uso do mês passar de ~US$ 4: pare a máquina
  (`fly machine stop <ID> -a tiba-patrick`) e investigue antes de religar.
- Nunca adicione uma segunda máquina: o SQLite não tem replicação e o custo dobra.

## Notas

- **Auto-stop**: a primeira requisição depois de um tempo parado leva ~2 s (a máquina
  acorda). Para deixar sempre quente, mude `min_machines_running = 1` no `fly.toml`
  (custo ~US$ 3,70/mês, ainda dentro dos US$ 5).
- **Não use mais de uma máquina** com o mesmo volume SQLite (sem replicação).
- O `.env` local continua valendo para o uso offline no Linux/Windows; `start_web.sh`
  roda com `TIBA_AUTH=off`, então o login não aparece no dia a dia local.
- `cofres/obsidian/` é dado externo só-leitura e não é usado pelo backend; não precisa ir.
