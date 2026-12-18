import { useEffect, useMemo, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { diffLines } from "diff";
import { api } from "../api";
import type { NotaDiaria, Task } from "../types";

export type EditorTarget =
  | { kind: "task"; task: Task }
  | { kind: "daily"; daily: NotaDiaria };

interface Props {
  target: EditorTarget | null;
  onClose: () => void;
  onSaved: () => void;
}

function tituloAlvo(t: EditorTarget): string {
  return t.kind === "task" ? t.task.titulo : t.daily.data;
}

export default function NoteEditor({ target, onClose, onSaved }: Props) {
  const [titulo, setTitulo] = useState("");
  const [draft, setDraft] = useState("");
  const [baseline, setBaseline] = useState("");
  const [instrucao, setInstrucao] = useState("");
  const [sugestao, setSugestao] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (target) {
      const texto = target.kind === "task" ? (target.task.note_md ?? "") : (target.daily.conteudo ?? "");
      setTitulo(tituloAlvo(target));
      setDraft(texto);
      setBaseline(texto);
      setInstrucao("");
      setSugestao(null);
      setError("");
    }
  }, [target]);

  const diffParts = useMemo(() => {
    if (sugestao === null) return [];
    return diffLines(draft || "", sugestao || "");
  }, [draft, sugestao]);

  const tituloOriginal = target ? tituloAlvo(target) : "";
  const dirty = target
    ? target.kind === "task"
      ? titulo.trim() !== tituloOriginal || draft !== baseline
      : draft !== baseline
    : false;

  async function gerar() {
    if (!instrucao.trim() || gerando) return;
    setGerando(true);
    setError("");
    try {
      setSugestao(await api.assistNota(draft, instrucao.trim()));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setGerando(false);
    }
  }

  function aprovar() {
    if (sugestao === null) return;
    setDraft(sugestao);
    setSugestao(null);
  }

  async function save() {
    if (!target || saving) return;
    if (target.kind === "task" && !titulo.trim()) {
      setError("Título não pode ficar vazio.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (target.kind === "task") {
        await api.updateTask(target.task.id, { titulo: titulo.trim(), note_md: draft });
      } else {
        await api.saveNota(draft, target.daily.data);
      }
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog.Root open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 flex max-h-[92vh] w-[min(1100px,96vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] outline-none">
          {target && (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b border-[#d9d9d9] p-4">
                <div className="min-w-0 flex-1">
                  <Dialog.Title className="flim-nav text-ink-soft">
                    {target.kind === "task" ? "Editando nota da tarefa" : "Editando nota diária"}
                  </Dialog.Title>
                  {target.kind === "task" ? (
                    <input
                      value={titulo}
                      onChange={(e) => setTitulo(e.target.value)}
                      aria-label="Título da nota"
                      className="mt-1 w-full rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-3 py-2 text-lg font-bold text-[#141414] outline-none focus:border-[#141414]"
                    />
                  ) : (
                    <Dialog.Description className="mt-1 text-lg font-bold text-[#141414]">
                      {new Date(target.daily.data + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" })}
                    </Dialog.Description>
                  )}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Dialog.Close className="flim-nav rounded-[8px] border border-[#d9d9d9] px-4 py-2 text-[#141414]">
                    Fechar
                  </Dialog.Close>
                  <button
                    onClick={save}
                    disabled={saving || !dirty}
                    className="flim-nav rounded-[8px] bg-[#141414] px-4 py-2 text-[#ffffff] disabled:opacity-40"
                  >
                    {saving ? "Salvando…" : "Salvar"}
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-2 border-b border-[#d9d9d9] bg-[#f5f5f5] p-4">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    value={instrucao}
                    onChange={(e) => setInstrucao(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && gerar()}
                    placeholder="PEDIR À IA… ex: resuma em 3 bullets, continue o texto, ache tarefas relacionadas"
                    aria-label="Pedido para a IA"
                    autoComplete="off"
                    className="flim-nav min-w-0 flex-1 rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-4 py-2 text-[#141414] outline-none placeholder:text-ink-soft focus:border-[#141414]"
                  />
                  <button
                    onClick={gerar}
                    disabled={gerando || !instrucao.trim()}
                    className="flim-nav shrink-0 rounded-[8px] bg-[#141414] px-4 py-2 text-[#ffffff] disabled:opacity-40"
                  >
                    {gerando ? "Gerando…" : "Gerar sugestão"}
                  </button>
                </div>
                <p className="text-xs text-ink-soft">
                  A IA lê suas tarefas e notas recentes para buscar contexto. A sugestão aparece no painel da direita — nada muda sem você aprovar.
                </p>
                {sugestao !== null && (
                  <div className="flex flex-wrap items-center gap-2 rounded-[8px] border border-[#141414] bg-[#ffffff] p-3">
                    <p className="flim-nav min-w-0 flex-1 text-[#141414]">
                      Sugestão da IA — o diff abaixo mostra o que muda
                    </p>
                    <button onClick={aprovar} className="flim-nav rounded-[8px] bg-[#141414] px-4 py-1.5 text-[#ffffff]">
                      Aprovar
                    </button>
                    <button onClick={() => setSugestao(null)} className="flim-nav rounded-[8px] border border-[#d9d9d9] px-4 py-1.5 text-[#141414]">
                      Recusar
                    </button>
                  </div>
                )}
              </div>

              <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-4 md:grid-cols-2 md:overflow-hidden">
                <section className="flex min-h-0 flex-col">
                  <h3 className="flim-nav mb-1 text-ink-soft">Texto</h3>
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    rows={18}
                    placeholder="Escreva em Markdown…"
                    aria-label="Texto da nota em Markdown"
                    className="min-h-60 w-full flex-1 rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-3 py-2 font-mono text-sm text-[#141414] outline-none placeholder:text-ink-soft focus:border-[#141414] md:min-h-0"
                  />
                </section>
                <section className="flex min-h-0 flex-col">
                  <h3 className="flim-nav mb-1 text-ink-soft">
                    {sugestao !== null ? "Diff — o que a IA propõe" : "Prévia"}
                  </h3>
                  {sugestao !== null ? (
                    <div className="min-h-60 flex-1 overflow-y-auto whitespace-pre-wrap rounded-[8px] border border-[#141414] bg-[#f5f5f5] px-4 py-3 font-mono text-xs md:min-h-0">
                      {diffParts.map((p, i) => (
                        <span
                          key={i}
                          className={p.added ? "bg-[#fecc33]/60 text-[#141414]" : p.removed ? "bg-[#ff8400]/25 text-[#141414]/70 line-through" : "text-ink-soft"}
                        >
                          {p.value}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="md-body min-h-60 flex-1 overflow-y-auto rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-4 py-3 text-sm text-[#141414] md:min-h-0">
                      {draft.trim() ? (
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{draft}</ReactMarkdown>
                      ) : (
                        <p className="text-ink-soft">Nada para pré-visualizar.</p>
                      )}
                    </div>
                  )}
                </section>
              </div>

              {error && <p className="border-t border-[#d9d9d9] px-4 py-2 text-sm text-red-700">{error}</p>}
            </>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
