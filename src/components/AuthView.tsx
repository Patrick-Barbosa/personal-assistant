import { useEffect, useState, type FormEvent } from "react";
import { api, mensagemErro } from "../api";
import type { User } from "../types";

/** Tela de entrada: um cartão só, antes do app. Login e criação de conta. */
export default function AuthView({ signupCode, aviso, onAuthed }: {
  signupCode: boolean;
  aviso?: string;
  onAuthed: (user: User) => void;
}) {
  const [modo, setModo] = useState<"entrar" | "criar">("entrar");
  const [username, setUsername] = useState("");
  const [nome, setNome] = useState("");
  const [senha, setSenha] = useState("");
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    setErro("");
  }, [modo]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro("");
    setEnviando(true);
    try {
      const estado =
        modo === "entrar"
          ? await api.login(username, senha)
          : await api.signup(username, nome, senha, codigo);
      if (!estado.user) throw new Error("A conta foi criada, mas a sessão não abriu. Entre de novo.");
      onAuthed(estado.user);
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setEnviando(false);
    }
  }

  const campo =
    "w-full rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-2 text-[15px] text-[#141414] outline-none placeholder:text-ink-soft focus:border-[#141414] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#141414]";
  const rotulo = "flim-nav mb-1 block text-ink-soft";

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-[400px]">
        <div className="mb-5 flex items-center gap-2">
          <img src="/logo.png" alt="Tiba" width={40} height={40} className="h-10 w-10" />
          <span className="flim-nav font-bold text-[#141414]">Tiba</span>
          <span className="flim-nav ml-auto text-ink-soft">Seu sistema semanal</span>
        </div>

        <div className="rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-5 sm:p-6">
          <p className="flim-nav text-ink-soft">{modo === "entrar" ? "Bem-vindo de volta" : "Primeira vez aqui"}</p>
          <h1 className="mt-1 text-2xl font-bold leading-tight text-[#141414]">
            {modo === "entrar" ? "Entrar na sua conta" : "Criar sua conta"}
          </h1>
          <p className="mt-1 text-sm text-ink-soft">
            {modo === "entrar"
              ? "Suas tarefas, notas e objetivos ficam só na sua conta."
              : "Cada conta tem seus próprios dados, separados dos demais."}
          </p>

          {aviso && (
            <p className="mt-3 rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-3 py-2 text-sm text-[#141414]" role="status">
              {aviso}
            </p>
          )}

          <form onSubmit={enviar} className="mt-5 space-y-4">
            {modo === "criar" && (
              <label className="block">
                <span className={rotulo}>SEU NOME</span>
                <input
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  autoComplete="name"
                  maxLength={60}
                  placeholder="Como você quer ser chamado"
                  className={campo}
                />
              </label>
            )}

            <label className="block">
              <span className={rotulo}>USUÁRIO</span>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoFocus
                required
                maxLength={32}
                autoCapitalize="none"
                spellCheck={false}
                placeholder="ex: patrick"
                className={campo}
              />
              {modo === "criar" && (
                <span className="mt-1 block text-xs text-ink-soft">
                  3–32 caracteres: letras sem acento, números, ponto, hífen ou _.
                </span>
              )}
            </label>

            <label className="block">
              <span className={rotulo}>SENHA</span>
              <input
                type="password"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                autoComplete={modo === "entrar" ? "current-password" : "new-password"}
                required
                placeholder={modo === "criar" ? "Pelo menos 8 caracteres" : "Sua senha"}
                className={campo}
              />
            </label>

            {modo === "criar" && signupCode && (
              <label className="block">
                <span className={rotulo}>CÓDIGO DE CADASTRO</span>
                <input
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Código que o dono do Tiba passou"
                  className={campo}
                />
              </label>
            )}

            {erro && (
              <p className="text-sm text-red-700" role="alert">
                {erro}
              </p>
            )}

            <button
              type="submit"
              disabled={enviando}
              className="w-full rounded-[8px] bg-[#141414] px-4 py-2.5 text-sm font-bold text-[#ffffff] transition-colors hover:bg-ink-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {enviando ? "Aguarde…" : modo === "entrar" ? "Entrar" : "Criar conta"}
            </button>
          </form>

          <p className="mt-4 text-center text-sm text-ink-soft">
            {modo === "entrar" ? "Ainda não tem conta?" : "Já tem conta?"}{" "}
            <button
              type="button"
              onClick={() => setModo(modo === "entrar" ? "criar" : "entrar")}
              className="font-bold text-[#141414] underline underline-offset-2"
            >
              {modo === "entrar" ? "Criar conta" : "Entrar"}
            </button>
          </p>
        </div>

        <p className="mt-4 text-center text-xs text-ink-soft">
          Sessão de 30 dias neste navegador. Para sair, abra seu perfil.
        </p>
      </div>
    </div>
  );
}
