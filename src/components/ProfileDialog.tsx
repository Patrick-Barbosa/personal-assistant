import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { ImagePlus, Trash2 } from "lucide-react";
import { api, mensagemErro } from "../api";
import type { User } from "../types";
import UserAvatar from "./UserAvatar";

const MAX_ARQUIVO = 10 * 1024 * 1024;

/** Recorta no centro e reduz para 256px JPEG antes de subir. */
async function quadradoJpeg(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const lado = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Não foi possível processar a imagem.");
    ctx.drawImage(
      bitmap,
      (bitmap.width - lado) / 2,
      (bitmap.height - lado) / 2,
      lado,
      lado,
      0,
      0,
      256,
      256,
    );
    return canvas.toDataURL("image/jpeg", 0.9).split(",")[1] ?? "";
  } finally {
    bitmap.close();
  }
}

export default function ProfileDialog({ open, onClose, user, onUpdated, onLogout }: {
  open: boolean;
  onClose: () => void;
  user: User;
  onUpdated: (user: User) => void;
  onLogout: () => void;
}) {
  const [nome, setNome] = useState(user.nome);
  const [usuario, setUsuario] = useState(user.username);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [foto, setFoto] = useState(false);
  const inputFoto = useRef<HTMLInputElement>(null);
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [senhaErro, setSenhaErro] = useState("");
  const [senhaOk, setSenhaOk] = useState("");
  const [trocando, setTrocando] = useState(false);

  useEffect(() => {
    if (open) {
      setNome(user.nome);
      setUsuario(user.username);
      setErro("");
      setAtual("");
      setNova("");
      setSenhaErro("");
      setSenhaOk("");
    }
  }, [open, user.nome, user.username]);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro("");
    setSalvando(true);
    try {
      onUpdated(await api.updateProfile(nome.trim(), usuario.trim()));
      onClose();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setSalvando(false);
    }
  }

  async function escolherFoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setErro("");
    if (file.size > MAX_ARQUIVO) {
      setErro("A imagem tem mais de 10 MB. Escolha uma menor.");
      return;
    }
    setFoto(true);
    try {
      onUpdated(await api.uploadAvatar(await quadradoJpeg(file)));
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setFoto(false);
    }
  }

  async function removerFoto() {
    setErro("");
    setFoto(true);
    try {
      onUpdated(await api.deleteAvatar());
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setFoto(false);
    }
  }

  async function trocarSenha(e: FormEvent) {
    e.preventDefault();
    setSenhaErro("");
    setSenhaOk("");
    setTrocando(true);
    try {
      await api.changePassword(atual, nova);
      setAtual("");
      setNova("");
      setSenhaOk("Senha alterada. Os outros navegadores foram desconectados.");
    } catch (e) {
      setSenhaErro(mensagemErro(e));
    } finally {
      setTrocando(false);
    }
  }

  const botaoSecundario =
    "inline-flex items-center gap-1.5 rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-2.5 py-1.5 text-xs font-bold text-[#141414] transition-colors hover:bg-[#f5f5f5] disabled:opacity-60";

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 max-h-[90vh] w-[min(440px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-5 outline-none">
          <Dialog.Title className="text-base font-bold text-[#141414]">Perfil</Dialog.Title>
          <Dialog.Description className="mb-4 text-sm text-ink-soft">
            Seu nome e sua foto aparecem no app. Os dados continuam privados na sua conta.
          </Dialog.Description>

          <div className="flex items-center gap-4">
            <UserAvatar user={user} size={64} />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-[#141414]">{user.nome || user.username}</p>
              <p className="truncate text-xs text-ink-soft">@{user.username}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => inputFoto.current?.click()}
                  disabled={foto}
                  className={botaoSecundario}
                >
                  <ImagePlus size={14} aria-hidden="true" />
                  {foto ? "Enviando…" : "Trocar foto"}
                </button>
                {user.avatar && (
                  <button
                    type="button"
                    onClick={removerFoto}
                    disabled={foto}
                    className={botaoSecundario}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    Remover
                  </button>
                )}
              </div>
              <input
                ref={inputFoto}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={escolherFoto}
                className="sr-only"
                aria-label="Escolher foto de perfil"
              />
            </div>
          </div>

          <form onSubmit={salvar} className="mt-5 space-y-3">
            <label className="block">
              <span className="flim-nav mb-1 block text-ink-soft">NOME</span>
              <input
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                maxLength={60}
                autoComplete="name"
                className="w-full rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-2 text-sm text-[#141414] outline-none placeholder:text-ink-soft focus:border-[#141414]"
              />
            </label>

            <label className="block">
              <span className="flim-nav mb-1 block text-ink-soft">USUÁRIO (@)</span>
              <input
                value={usuario}
                onChange={(e) => setUsuario(e.target.value)}
                maxLength={32}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                className="w-full rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-2 text-sm text-[#141414] outline-none placeholder:text-ink-soft focus:border-[#141414]"
              />
              <span className="mt-1 block text-xs text-ink-soft">
                É o nome usado para entrar. Letras sem acento, números, ponto, hífen ou _.
              </span>
            </label>

            {erro && (
              <p className="text-sm text-red-700" role="alert">
                {erro}
              </p>
            )}

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={salvando || !nome.trim() || !usuario.trim()}
                className="rounded-[8px] bg-[#141414] px-3 py-2 text-sm font-bold text-[#ffffff] transition-colors hover:bg-ink-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                {salvando ? "Salvando…" : "Salvar nome"}
              </button>
              <Dialog.Close className="rounded-[8px] border border-[#d9d9d9] px-3 py-2 text-sm text-[#141414] transition-colors hover:bg-[#f5f5f5]">
                Fechar
              </Dialog.Close>
            </div>
          </form>

          <form onSubmit={trocarSenha} className="mt-5 space-y-3 border-t border-[#d9d9d9] pt-4">
            <p className="flim-nav text-ink-soft">TROCAR SENHA</p>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs text-ink-soft">Senha atual</span>
                <input
                  type="password"
                  value={atual}
                  onChange={(e) => setAtual(e.target.value)}
                  autoComplete="current-password"
                  className="w-full rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-2 text-sm text-[#141414] outline-none placeholder:text-ink-soft focus:border-[#141414]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-ink-soft">Nova senha</span>
                <input
                  type="password"
                  value={nova}
                  onChange={(e) => setNova(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Mínimo 8"
                  className="w-full rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-2 text-sm text-[#141414] outline-none placeholder:text-ink-soft focus:border-[#141414]"
                />
              </label>
            </div>
            {senhaErro && (
              <p className="text-sm text-red-700" role="alert">
                {senhaErro}
              </p>
            )}
            {senhaOk && (
              <p className="text-sm text-sage" role="status">
                {senhaOk}
              </p>
            )}
            <button
              type="submit"
              disabled={trocando || !atual || nova.length < 8}
              className="rounded-[8px] border border-[#d9d9d9] px-3 py-2 text-sm font-bold text-[#141414] transition-colors hover:bg-[#f5f5f5] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {trocando ? "Trocando…" : "Trocar senha"}
            </button>
          </form>

          <div className="mt-5 border-t border-[#d9d9d9] pt-4">
            <button
              type="button"
              onClick={onLogout}
              className="text-sm font-bold text-ink-soft underline underline-offset-2 transition-colors hover:text-[#141414]"
            >
              Sair da conta
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
