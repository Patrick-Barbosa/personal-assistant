"""Runtime config. Minimal env vars with relative defaults."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _load_dotenv() -> None:
    """Minimal .env loader (stdlib): KEY=VALUE, ignores comments, never overrides real env."""
    dotenv = ROOT / ".env"
    if not dotenv.exists():
        return
    try:
        for line in dotenv.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            if line.startswith("export "):
                line = line[7:].strip()
            key, _, val = line.partition("=")
            key = key.strip()
            val = val.strip().strip("'\"")
            if key and key not in os.environ:
                os.environ[key] = val
    except OSError:
        pass


_load_dotenv()


def _resolve(val: str | None, default_rel: str) -> Path:
    if val and val.strip():
        p = Path(val.strip())
        return p if p.is_absolute() else ROOT / p
    return ROOT / default_rel


DB_PATH = _resolve(os.getenv("DB_PATH"), "cofres/cache.db")
ATTACHMENTS_DIR = _resolve(os.getenv("ANEXOS_DIR"), "cofres/anexos")

DEEPSEEK_API_KEY = (os.getenv("DEEPSEEK_API_KEY") or "").strip()
DEEPSEEK_BASE_URL = (os.getenv("DEEPSEEK_BASE_URL") or "https://api.deepseek.com").strip()
DEEPSEEK_MODEL = (os.getenv("DEEPSEEK_MODEL") or "deepseek-chat").strip()

GROQ_API_KEY = (os.getenv("GROQ_API_KEY") or "").strip()
GROQ_BASE_URL = (os.getenv("GROQ_BASE_URL") or "https://api.groq.com/openai/v1").strip()
GROQ_STT_MODEL = (os.getenv("GROQ_STT_MODEL") or "whisper-large-v3-turbo").strip()

BACKEND_PORT = int(os.getenv("BACKEND_PORT") or "8000")
# Host do bind: local = 127.0.0.1; container (Fly) = 0.0.0.0.
BACKEND_HOST = (os.getenv("BACKEND_HOST") or "127.0.0.1").strip()

# Serve o build do Vite (dist/) na mesma origem da API. Localmente fica desligado.
SERVE_STATIC = (os.getenv("SERVE_STATIC") or "").strip().lower() in ("1", "true", "yes", "on")

# Login (cookie de sessão). Com AUTH_ENABLED, o app exige conta; TIBA_PASSWORD
# semeia a conta inicial no primeiro boot (e migra o DB legado para ela).
TIBA_USER = (os.getenv("TIBA_USER") or "tiba").strip()
TIBA_PASSWORD = (os.getenv("TIBA_PASSWORD") or "").strip()

# Multiusuário. Cada conta tem seu próprio SQLite em USERS_DIR/<id>.db.
# TIBA_AUTH=off é só para uso local e testes (modo single-user legado em DB_PATH).
AUTH_ENABLED = (os.getenv("TIBA_AUTH") or "on").strip().lower() not in ("off", "0", "false", "no")
AUTH_DB_PATH = _resolve(os.getenv("AUTH_DB_PATH"), "cofres/auth.db")
USERS_DIR = _resolve(os.getenv("USERS_DIR"), "cofres/users")
COOKIE_SECURE = (os.getenv("COOKIE_SECURE") or "").strip().lower() in ("1", "true", "yes", "on")

# Conta inicial criada no primeiro boot (migra o DB legado para ela).
TIBA_NOME = (os.getenv("TIBA_NOME") or "Patrick").strip()
# Se definido, o cadastro exige este código (protege suas chaves de IA de estranhos).
SIGNUP_CODE = (os.getenv("TIBA_SIGNUP_CODE") or "").strip()
