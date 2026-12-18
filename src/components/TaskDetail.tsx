import { useEffect, useMemo, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { diffLines } from "diff";
import { Flag, Trash2 } from "lucide-react";
import { api } from "../api";
import type { Objetivo } from "../objetivos";
import { CATEGORY_COLORS, DAY_LABELS, type Category, type Task } from "../types";

interface Props {
  task: Task | null;
  onClose: () => void;
  onSaved: () => void;
}

type Mode = "editar" | "previa" | "diff";

export default function TaskDetail({ task, onClose, onSaved }: Props) {
  const [titulo, setTitulo] = useState("");
  const [dayLabel, setDayLabel] = useState("");
  const [categoria, setCategoria] = useState("");
  const [note, setNote] = useState("");
  const [savedNote, setSavedNote] = useState("");
  const [mode, setMode] = useState<Mode>("editar");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [cats, setCats] = useState<Category[]>([]);
  const [newCat, setNewCat] = useState("");
  const [newColor, setNewColor] = useState(CATEGORY_COLORS[0]);
  const [objetivos, setObjetivos] = useState<Objetivo[]>([]);
  const [objetivoId, setObjetivoId] = useState("");
  const [contribuicao, setContribuicao] = useState("");
  const [urgente, setUrgente] = useState(false);
  const [savingUrgente, setSavingUrgente] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (task) {
      setTitulo(task.titulo);
      setDayLabel(task.day_label ?? "");
      setCategoria(task.categoria ?? "");
      setNote(task.note_md ?? "");
      setSavedNote(task.note_md ?? "");
      setMode("editar");
      setError("");
      setNewCat("");
      setObjetivoId(task.objetivo_id ?? "");
      setContribuicao(task.contribuicao != null ? String(task.contribuicao) : "");
      setUrgente(Boolean(task.urgente));
      setSavingUrgente(false);
      setDeleting(false);
      api.listCategorias().then(setCats).catch(() => {});
      api.listObjetivos().then(setObjetivos).catch(() => {});
    }
  }, [task]);

  const diffParts = useMemo(() => {
    if (mode !== "diff") return [];
    return diffLines(savedNote || "", note || "");
  }, [mode, savedNote, note]);

  const objetivoSelecionado = objetivos.find((o) => o.id === objetivoId);

  const dirty = task
    ? titulo.trim() !== task.titulo ||
      dayLabel !== (task.day_label ?? "") ||
      categoria !== (task.categoria ?? "") ||
      note !== (task.note_md ?? "") ||
      objetivoId !== (task.objetivo_id ?? "") ||
      contribuicao.trim() !== (task.contribuicao != null ? String(task.contribuicao) : "")
    : false;

  async function save() {
    if (!task || saving) return;
    const t = titulo.trim();
    if (!t) {
      setError("Título não pode ficar vazio.");
      return;
    }
    let valorContribuicao: number | null = null;
    if (contribuicao.trim()) {
      valorContribuicao = Number(contribuicao.replace(",", "."));
      if (!Number.isFinite(valorContribuicao)) {
        setError("A contribuição precisa ser um número.");
        return;
      }
    }
    setSaving(true);
    setError("");
    try {
      await api.updateTask(task.id, {
        titulo: t,
        day_label: dayLabel || null,
        categoria,
        note_md: note,
        ...(task.habit_id
          ? {}
          : {
              objetivo_id: objetivoId || null,
              contribuicao: objetivoId ? valorContribuicao : null,
            }),
      });
      setSavedNote(note);
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function toggleUrgente() {
    if (!task || savingUrgente) return;
    setSavingUrgente(true);
    setError("");
    try {
      const atualizada = await api.updateTask(task.id, { urgente: !urgente });
      setUrgente(Boolean(atualizada.urgente));
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSavingUrgente(false);
    }
  }

  async function remove() {
    if (!task || deleting) return;
    if (!window.confirm(`Excluir a tarefa "${task.titulo}"? Ela some do histórico e das métricas. Não dá para desfazer.`)) return;
    setDeleting(true);
    setError("");
    try {
      await api.deleteTask(task.id);
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Dialog.Root open={task !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 max-h-[90vh] w-[min(640px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-5 outline-none">
          {task && (
            <>
              <Dialog.Title className="text-base font-bold text-[#141414]">Detalhe da tarefa</Dialog.Title>
              <Dialog.Description className="mb-4 text-sm text-ink-soft">
                Título + etiqueta do dia + nota .md
              </Dialog.Description>

              <label className="flim-nav mb-1 block text-ink-soft">Título</label>
              <input
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                aria-label="Título da tarefa"
                className="mb-3 w-full rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-3 py-2 text-sm text-[#141414] outline-none transition-colors focus:border-[#141414]"
              />

              {!task.habit_id && (
                <button
                  type="button"
                  onClick={() => void toggleUrgente()}
                  disabled={savingUrgente}
                  aria-pressed={urgente}
                  title={urgente ? "Remover urgência" : "Marcar como urgente"}
                  className={`mb-3 inline-flex items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-xs font-bold transition-colors disabled:opacity-50 ${
                    urgente
                      ? "border-[#ff8400] bg-[#ff8400]/10 text-[#141414]"
                      : "border-[#d9d9d9] bg-[#ffffff] text-[#141414] hover:border-[#ff8400]"
                  }`}
                >
                  <Flag size={13} aria-hidden="true" />
                  {urgente ? "Urgente — remover" : "Marcar como urgente"}
                </button>
              )}

              <label className="flim-nav mb-1 block text-ink-soft">Dia da semana</label>
              <div className="mb-4 flex flex-wrap gap-1">
                <button
                  onClick={() => setDayLabel("")}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${dayLabel === "" ? "border-[#141414] bg-[#141414] text-[#ffffff]" : "border-[#d9d9d9] text-[#141414]"}`}
                >
                  Sem dia
                </button>
                {DAY_LABELS.map((d) => (
                  <button
                    key={d}
                    onClick={() => setDayLabel(d)}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold ${dayLabel === d ? "border-[#141414] bg-[#141414] text-[#ffffff]" : "border-[#d9d9d9] text-[#141414]"}`}
                  >
                    {d}
                  </button>
                ))}
              </div>

              <label className="flim-nav mb-1 block text-ink-soft">Categoria</label>
              <div className="mb-2 flex flex-wrap gap-1">
                <button
                  onClick={() => setCategoria("")}
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${categoria === "" ? "border-[#141414] bg-[#141414] text-[#ffffff]" : "border-[#d9d9d9] text-[#141414] hover:border-[#141414]/40"}`}
                >
                  Sem categoria
                </button>
                {cats.map((c) => (
                  <span
                    key={c.id}
                    className={`flex items-center gap-1.5 rounded-full border py-1 pl-3 pr-1.5 text-xs font-semibold ${categoria === c.id ? "border-[#141414] bg-[#141414] text-[#ffffff]" : "border-[#d9d9d9] text-[#141414]"}`}
                  >
                    <button onClick={() => setCategoria(c.id)} className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.cor }} />
                      {c.nome}
                    </button>
                    <button
                      onClick={async () => {
                        await api.deleteCategoria(c.id);
                        if (categoria === c.id) setCategoria("");
                        setCats(await api.listCategorias());
                        onSaved();
                      }}
                      aria-label={`Excluir categoria ${c.nome}`}
                      className="rounded-full px-1 opacity-40 hover:opacity-100 hover:text-red-700"
                      title="Excluir categoria"
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
              <div className="mb-4 flex items-center gap-1.5">
                <input
                  value={newCat}
                  onChange={(e) => setNewCat(e.target.value)}
                  onKeyDown={async (e) => {
                    if (e.key === "Enter" && newCat.trim()) {
                      const c = await api.createCategoria(newCat.trim(), newColor);
                      setCats(await api.listCategorias());
                      setCategoria(c.id);
                      setNewCat("");
                    }
                  }}
                  placeholder="Nova categoria…"
                  aria-label="Nome da nova categoria"
                  className="w-36 rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-2 py-1 text-xs outline-none focus:border-[#141414]"
                />
                <div className="flex gap-1">
                  {CATEGORY_COLORS.map((cor) => (
                    <button
                      key={cor}
                      onClick={() => setNewColor(cor)}
                      aria-label={`Cor ${cor}`}
                      className={`h-5 w-5 rounded-full border ${newColor === cor ? "border-[#141414] ring-1 ring-[#141414]" : "border-[#d9d9d9]"}`}
                      style={{ backgroundColor: cor }}
                    />
                  ))}
                </div>
              </div>

              {!task.habit_id && (
                <div className="mb-4">
                  <label htmlFor="task-objetivo" className="flim-nav mb-1 block text-ink-soft">
                    Objetivo
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      id="task-objetivo"
                      value={objetivoId}
                      onChange={(e) => {
                        setObjetivoId(e.target.value);
                        if (!e.target.value) setContribuicao("");
                      }}
                      className="min-w-0 flex-1 rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-3 py-2 text-sm text-[#141414] outline-none transition-colors focus:border-[#141414]"
                    >
                      <option value="">Sem objetivo</option>
                      {objetivos
                        .filter((o) => o.status !== "concluido" || o.id === objetivoId)
                        .map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.titulo}
                            {o.status === "concluido" ? " (concluído)" : ""}
                          </option>
                        ))}
                    </select>
                    {objetivoId && (
                      <label className="flex items-center gap-1.5 text-[12px] text-ink-soft">
                        Contribuição
                        <input
                          type="number"
                          step="any"
                          value={contribuicao}
                          onChange={(e) => setContribuicao(e.target.value)}
                          placeholder="Opcional"
                          aria-label="Contribuição da tarefa no objetivo"
                          className="w-24 rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-2 py-1.5 text-sm tabular-nums text-[#141414] outline-none focus:border-[#141414]"
                        />
                        {objetivoSelecionado ? objetivoSelecionado.unidadeContribuicao : ""}
                      </label>
                    )}
                  </div>
                  <p className="mt-1 text-[12px] text-ink-soft">
                    Soma no objetivo quando a tarefa for concluída. Vincular não muda a semana da tarefa.
                  </p>
                </div>
              )}

              <div className="mb-2 flex gap-1">
                {(["editar", "previa", "diff"] as Mode[]).map((m) => (
                  <button
                    key={m}
                    onClick={() => setMode(m)}
                    className={`flim-nav rounded-[8px] px-3 py-1 ${mode === m ? "bg-[#141414] text-[#ffffff]" : "text-ink-soft hover:text-[#141414]"}`}
                  >
                    {m === "editar" ? "Editar" : m === "previa" ? "Prévia" : "Diff"}
                  </button>
                ))}
              </div>

              {mode === "editar" && (
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={10}
                  placeholder="Nota em Markdown… ex: ## Objetivo&#10;- [ ] passo 1"
                  aria-label="Nota da tarefa em Markdown"
                  className="w-full rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-3 py-2 font-mono text-sm text-[#141414] outline-none transition-colors placeholder:text-ink-soft focus:border-[#141414]"
                />
              )}

              {mode === "previa" && (
                <div className="md-body min-h-40 rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-4 py-3 text-[#141414]">
                  {note.trim() ? (
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{note}</ReactMarkdown>
                  ) : (
                    <p className="text-ink-soft">Nada para pré-visualizar.</p>
                  )}
                </div>
              )}

              {mode === "diff" && (
                <div className="min-h-40 whitespace-pre-wrap rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-4 py-3 font-mono text-xs">
                  {note === savedNote ? (
                    <p className="font-sans text-sm text-ink-soft">Sem alterações desde o último save.</p>
                  ) : (
                    diffParts.map((p, i) => (
                      <span
                        key={i}
                        className={p.added ? "bg-[#fecc33]/50 text-[#141414]" : p.removed ? "bg-[#ff8400]/20 text-[#141414]" : "text-ink-soft"}
                      >
                        {p.value}
                      </span>
                    ))
                  )}
                </div>
              )}

              {error && <p className="mt-2 text-sm text-red-700">{error}</p>}

              <div className="mt-4 flex justify-end gap-2">
                {!task.habit_id && (
                  <button
                    onClick={remove}
                    disabled={deleting || saving}
                    className="flim-nav mr-auto flex items-center gap-1.5 rounded-[8px] border border-[#d9d9d9] px-3 py-2 text-ink-soft transition-colors hover:border-[#ff8400] hover:text-[#141414] disabled:opacity-40"
                    title="Excluir a tarefa de vez"
                  >
                    <Trash2 size={13} aria-hidden="true" />
                    {deleting ? "Excluindo…" : "Excluir"}
                  </button>
                )}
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
            </>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
