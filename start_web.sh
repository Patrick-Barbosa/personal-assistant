#!/bin/sh
# Uso diário (navegador): backend Python + frontend Vite, sem Tauri/Rust.
set -e
cd "$(dirname "$0")"
[ -f .env ] || cp .env.example .env
if [ -x .venv/bin/python ]; then
  PY=.venv/bin/python
else
  PY=python3
fi
# Um backend antigo segurando :8000 faria o novo morrer em silêncio.
if curl -sf -o /dev/null http://127.0.0.1:8000/api/health 2>/dev/null; then
  echo "Já existe um backend rodando em http://127.0.0.1:8000." >&2
  echo 'Mate-o com: pkill -f "[b]ackend.server"' >&2
  echo "Depois rode este script de novo." >&2
  exit 1
fi
# Local é single-user: sem tela de login. Produção (Docker) usa TIBA_AUTH=on.
TIBA_AUTH=off $PY -m backend.server &
BACK_PID=$!
# Job em background ignora Ctrl+C; por isso limpamos nos sinais, não só no EXIT.
cleanup() {
  kill "$BACK_PID" 2>/dev/null || true
}
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM
trap 'cleanup; exit 129' HUP
sleep 1
if ! kill -0 $BACK_PID 2>/dev/null; then
  echo "O backend não subiu (porta 8000 ocupada?)." >&2
  exit 1
fi
pnpm dev --port 1420 --strictPort
