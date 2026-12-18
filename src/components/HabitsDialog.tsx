import { useEffect, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Checkbox } from "@base-ui/react/checkbox";
import { Check as CheckIcon } from "lucide-react";
import { api } from "../api";
import { isScheduledToday } from "../habitos";
import { DAY_LABELS, type Habit } from "../types";

function DayPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const active = value ? value.split(",") : [];
  function toggle(d: string) {
    const next = active.includes(d) ? active.filter((x) => x !== d) : [...active, d];
    const order: string[] = [...DAY_LABELS];
    onChange(next.sort((a, b) => order.indexOf(a) - order.indexOf(b)).join(","));
  }
  return (
    <div className="flex flex-wrap gap-1">
      {DAY_LABELS.map((d) => (
        <button
          key={d}
          type="button"
          onClick={() => toggle(d)}
          aria-pressed={active.includes(d)}
          title={active.includes(d) ? `Ativo em ${d}` : `Ativar em ${d}`}
          className={`rounded-full border px-2.5 py-1 text-[12px] font-semibold transition-colors ${active.includes(d) ? "border-[#141414] bg-[#141414] text-[#ffffff]" : "border-[#d9d9d9] text-ink-soft hover:border-[#141414]/40"}`}
        >
          {d}
        </button>
      ))}
    </div>
  );
}

function HabitRow({
  habit,
  data,
  onChanged,
  onShield,
  extra = false,
}: {
  habit: Habit;
  data: string;
  onChanged: () => void;
  onShield: () => void;
  extra?: boolean;
}) {
  const [valor, setValor] = useState(String(habit.valor ?? 0));
  const [editingDays, setEditingDays] = useState(false);
  const [editingUnit, setEditingUnit] = useState(false);
  const [outroDiaAberto, setOutroDiaAberto] = useState(false);
  const [outroDia, setOutroDia] = useState(data);
  const [outroMsg, setOutroMsg] = useState("");
  const [unitDraft, setUnitDraft] = useState(habit.unidade ?? "");
  const [metaDraft, setMetaDraft] = useState(String(habit.meta ?? 0));

  useEffect(() => {
    setValor(String(habit.valor ?? 0));
    setUnitDraft(habit.unidade ?? "");
    setMetaDraft(String(habit.meta ?? 0));
  }, [habit.valor, habit.unidade, habit.meta]);

  async function toggleFeito() {
    const r = await api.checkHabit(habit.id, { feito: habit.feito ? 0 : 1 }, data);
    if (r.escudo_ganho) onShield();
    onChanged();
  }

  async function commitValor() {
    const v = Number(valor);
    if (Number.isNaN(v) || v < 0 || v === habit.valor) return;
    const r = await api.checkHabit(habit.id, { valor: v }, data);
    if (r.escudo_ganho) onShield();
    onChanged();
  }

  async function saveUnitMeta() {
    setEditingUnit(false);
    const patch: { unidade?: string; meta?: number } = {};
    if (unitDraft.trim() !== (habit.unidade ?? "")) patch.unidade = unitDraft.trim();
    const m = Number(metaDraft) || 0;
    if (m !== (habit.meta ?? 0)) patch.meta = m;
    if (Object.keys(patch).length > 0) {
      await api.updateHabit(habit.id, patch);
      onChanged();
    }
  }

  async function marcarOutroDia() {
    if (!outroDia || outroDia > data) return;
    await api.checkHabit(habit.id, { feito: 1 }, outroDia);
    setOutroMsg(`Feito em ${outroDia} registrado`);
    setOutroDiaAberto(false);
    onChanged();
  }

  async function arquivar() {
    if (!window.confirm(`Arquivar o hábito "${habit.nome}"? Ele sai do Hoje e das métricas da semana, mas o histórico fica guardado e você pode reativar depois.`)) return;
    await api.setHabitArquivado(habit.id, true);
    onChanged();
  }

  async function remove() {
    if (!window.confirm(`Excluir o hábito "${habit.nome}"? O histórico dele some junto.`)) return;
    await api.deleteHabit(habit.id);
    onChanged();
  }

  const progress = habit.meta > 0 ? Math.min(100, Math.round((habit.valor / habit.meta) * 100)) : 0;
  const diasLabel = habit.dias ? habit.dias.split(",").join(" · ") : "todo dia";

  return (
    <div
      className={`rounded-[16px] border px-3 py-2 ${extra ? "border-dashed border-[#d9d9d9] bg-[#f5f5f5]" : "border-[#d9d9d9] bg-[#ffffff]"}`}
      title={extra ? "Fora do plano de hoje — marcar conta como extra" : undefined}
    >
      <div className="flex items-center gap-3">
        <Checkbox.Root
          checked={!!habit.feito}
          onCheckedChange={() => toggleFeito()}
          aria-label={`Marcar ${habit.nome} como feito`}
          className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border bg-[#ffffff] outline-none transition-colors duration-150 active:scale-95 data-[checked]:border-[#141414] data-[checked]:bg-[#141414] data-[checked]:text-[#ffffff] data-[unchecked]:border-[#141414]/30 data-[unchecked]:text-transparent hover:data-[unchecked]:border-[#141414] hover:data-[unchecked]:text-[#141414]/30"
        >
          <Checkbox.Indicator className="flex items-center justify-center data-[unchecked]:hidden">
            <CheckIcon size={15} strokeWidth={3.5} aria-hidden="true" />
          </Checkbox.Indicator>
        </Checkbox.Root>
        <div className="min-w-0 flex-1">
          <p className={`truncate text-sm font-semibold ${habit.feito ? "text-ink-soft line-through" : "text-[#141414]"}`}>{habit.nome}</p>
          <p className="text-[12px] text-ink-soft">
            {diasLabel}
            {habit.tipo === "numeric" && habit.meta > 0 && ` · meta ${habit.meta}${habit.unidade ? ` ${habit.unidade}` : ""}`}
          </p>
        </div>
        {habit.tipo === "numeric" && (
          <div className="flex shrink-0 items-center gap-1.5">
            <input
              type="number"
              min={0}
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              onBlur={commitValor}
              onKeyDown={(e) => e.key === "Enter" && commitValor()}
              aria-label={`Quanto de ${habit.nome} hoje (opcional)`}
              placeholder="qtd…"
              className="w-20 rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-2 py-1.5 text-center text-sm font-bold tabular-nums outline-none transition-colors placeholder:font-normal placeholder:text-ink-soft focus:border-[#141414]"
            />
            {editingUnit ? (
              <form
                className="flex items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  saveUnitMeta();
                }}
              >
                <input
                  autoFocus
                  value={unitDraft}
                  onChange={(e) => setUnitDraft(e.target.value)}
                  placeholder="páginas, km, min…"
                  aria-label="Unidade de medida"
                  className="w-24 rounded-[8px] border border-[#141414] px-2 py-1 text-xs outline-none"
                />
                <input
                  value={metaDraft}
                  onChange={(e) => setMetaDraft(e.target.value)}
                  placeholder="meta"
                  type="number"
                  min={0}
                  aria-label="Meta diária"
                  className="w-16 rounded-[8px] border border-[#141414] px-2 py-1 text-xs outline-none"
                />
                <button type="submit" className="flim-nav rounded-[6px] bg-[#141414] px-2 py-1 text-[#ffffff]">
                  OK
                </button>
              </form>
            ) : (
              <button onClick={() => setEditingUnit(true)} className="max-w-20 truncate text-xs text-ink-soft hover:text-[#141414]" title="Editar unidade e meta">
                {habit.unidade || "+ unid."}
              </button>
            )}
          </div>
        )}
      </div>
      {habit.tipo === "numeric" && habit.meta > 0 && (
        <div className="ml-9 mt-1.5 h-1.5 overflow-hidden rounded bg-[#e9e9e9]" title={`${habit.valor}/${habit.meta} (${progress}%)`}>
          <div className="h-full rounded bg-[#141414] transition-[width]" style={{ width: `${progress}%` }} />
        </div>
      )}
      <div className="ml-9 mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
        {editingDays ? (
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <DayPicker
                value={habit.dias}
                onChange={async (v) => {
                  await api.updateHabit(habit.id, { dias: v });
                  onChanged();
                }}
              />
            </div>
            <button onClick={() => setEditingDays(false)} className="flim-nav text-ink-soft hover:text-[#141414]">
              OK
            </button>
          </div>
        ) : (
          <button onClick={() => setEditingDays(true)} className="flim-nav text-ink-soft hover:text-[#141414]">
            Dias: {diasLabel} (editar)
          </button>
        )}
        {outroDiaAberto ? (
          <span className="flex items-center gap-1.5">
            <input
              type="date"
              value={outroDia}
              max={data}
              onChange={(e) => setOutroDia(e.target.value)}
              aria-label={`Dia em que ${habit.nome} foi feito`}
              className="rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-2 py-0.5 text-xs text-[#141414] outline-none focus:border-[#141414]"
            />
            <button onClick={marcarOutroDia} className="flim-nav rounded-[6px] bg-[#141414] px-2 py-0.5 text-[#ffffff]">
              Marcar
            </button>
            <button onClick={() => setOutroDiaAberto(false)} className="flim-nav text-ink-soft hover:text-[#141414]">
              X
            </button>
          </span>
        ) : (
          <button
            onClick={() => {
              setOutroDia(data);
              setOutroMsg("");
              setOutroDiaAberto(true);
            }}
            className="flim-nav text-ink-soft hover:text-[#141414]"
          >
            Outro dia…
          </button>
        )}
        {outroMsg && <span className="text-[12px] font-semibold text-sage">{outroMsg}</span>}
        <button onClick={arquivar} aria-label={`Arquivar hábito ${habit.nome}`} className="flim-nav text-ink-soft hover:text-[#141414]">
          Arquivar
        </button>
        <button onClick={remove} aria-label={`Excluir hábito ${habit.nome}`} className="flim-nav text-ink-soft hover:text-red-700">
          Excluir
        </button>
      </div>
    </div>
  );
}

function ArquivadoRow({ habit, onChanged }: { habit: Habit; onChanged: () => void }) {
  const [erro, setErro] = useState("");

  async function reativar() {
    setErro("");
    try {
      await api.setHabitArquivado(habit.id, false);
      onChanged();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  }

  async function excluir() {
    if (!window.confirm(`Excluir o hábito "${habit.nome}"? O histórico dele some junto.`)) return;
    setErro("");
    try {
      await api.deleteHabit(habit.id);
      onChanged();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-3 py-2">
      <span className="min-w-0 flex-1 truncate text-sm text-ink-soft">{habit.nome}</span>
      <button onClick={reativar} aria-label={`Reativar hábito ${habit.nome}`} className="flim-nav text-ink-soft hover:text-[#141414]">
        Reativar
      </button>
      <button onClick={excluir} aria-label={`Excluir hábito ${habit.nome}`} className="flim-nav text-ink-soft hover:text-red-700">
        Excluir
      </button>
      {erro && <span className="w-full text-[12px] text-red-700">{erro}</span>}
    </div>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
  data: string;
  habits: Habit[];
  arquivados: Habit[];
  onChanged: () => void;
  onShield: () => void;
}

export default function HabitsDialog({ open, onClose, data, habits, arquivados, onChanged, onShield }: Props) {
  const [nome, setNome] = useState("");
  const [tipo, setTipo] = useState<"binary" | "numeric">("binary");
  const [unidade, setUnidade] = useState("");
  const [meta, setMeta] = useState("");
  const [dias, setDias] = useState("");
  const [erro, setErro] = useState("");
  const [mostrarArquivados, setMostrarArquivados] = useState(false);

  async function addHabit() {
    const n = nome.trim();
    if (!n) return;
    setErro("");
    try {
      const m = tipo === "numeric" ? Number(meta) || 0 : 0;
      setNome("");
      setUnidade("");
      setMeta("");
      setDias("");
      await api.createHabit(n, tipo, unidade.trim(), m, dias);
      onChanged();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  }

  const previstos = habits.filter((h) => isScheduledToday(h, data));
  const outros = habits.filter((h) => !isScheduledToday(h, data));

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 max-h-[90vh] w-[min(720px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-5 outline-none">
          <Dialog.Title className="text-base font-bold text-[#141414]">Hábitos</Dialog.Title>
          <Dialog.Description className="mb-4 text-sm text-ink-soft">
            Até 10 ativos. Marcar um hábito fora do dia conta como extra. Arquivar guarda o histórico.
          </Dialog.Description>

          <section>
            <h3 className="flim-nav mb-2 font-bold text-[#141414]">Previstos hoje · {previstos.length}</h3>
            <div className="space-y-2">
              {previstos.map((h) => (
                <HabitRow key={h.id} habit={h} data={data} onChanged={onChanged} onShield={onShield} />
              ))}
              {previstos.length === 0 && <p className="text-sm text-ink-soft">Nenhum hábito previsto para hoje.</p>}
            </div>
          </section>

          {outros.length > 0 && (
            <section className="mt-4">
              <h3 className="flim-nav mb-2 text-ink-soft">Outro dia — marcar conta como extra</h3>
              <div className="space-y-2">
                {outros.map((h) => (
                  <HabitRow key={h.id} habit={h} data={data} onChanged={onChanged} onShield={onShield} extra />
                ))}
              </div>
            </section>
          )}

          {arquivados.length > 0 && (
            <section className="mt-4 border-t border-[#d9d9d9] pt-3">
              <button
                onClick={() => setMostrarArquivados((v) => !v)}
                aria-expanded={mostrarArquivados}
                className="flim-nav text-ink-soft hover:text-[#141414]"
              >
                {mostrarArquivados ? "▾" : "▸"} Hábitos arquivados ({arquivados.length})
              </button>
              {mostrarArquivados && (
                <div className="mt-2 space-y-2">
                  {arquivados.map((h) => (
                    <ArquivadoRow key={h.id} habit={h} onChanged={onChanged} />
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="mt-4 space-y-2 rounded-[8px] bg-[#f5f5f5] p-3">
            <h3 className="flim-nav font-bold text-[#141414]">Novo hábito</h3>
            <input
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addHabit()}
              placeholder="Nome do hábito… ex: Ler"
              aria-label="Nome do novo hábito"
              autoComplete="off"
              className="w-full rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-2 text-sm text-[#141414] outline-none transition-colors placeholder:text-ink-soft focus:border-[#141414]"
            />
            <div className="flex flex-wrap gap-2">
              <div className="flex rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] p-0.5">
                <button
                  type="button"
                  onClick={() => setTipo("binary")}
                  className={`flim-nav rounded-[6px] px-3 py-1.5 ${tipo === "binary" ? "bg-[#141414] text-[#ffffff]" : "text-ink-soft"}`}
                >
                  Fez / Não fez
                </button>
                <button
                  type="button"
                  onClick={() => setTipo("numeric")}
                  className={`flim-nav rounded-[6px] px-3 py-1.5 ${tipo === "numeric" ? "bg-[#141414] text-[#ffffff]" : "text-ink-soft"}`}
                >
                  Quantidade
                </button>
              </div>
              {tipo === "numeric" && (
                <>
                  <input
                    value={unidade}
                    onChange={(e) => setUnidade(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && addHabit()}
                    placeholder="Mede em — ex: páginas, km, min"
                    aria-label="Unidade de medida do novo hábito"
                    className="min-w-0 flex-1 rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-2 text-sm outline-none transition-colors placeholder:text-ink-soft focus:border-[#141414]"
                  />
                  <input
                    value={meta}
                    onChange={(e) => setMeta(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && addHabit()}
                    placeholder="Meta — ex: 20"
                    type="number"
                    min={0}
                    aria-label="Meta do novo hábito"
                    className="w-28 rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-2 text-sm outline-none transition-colors placeholder:text-ink-soft focus:border-[#141414]"
                  />
                </>
              )}
              <button type="button" onClick={addHabit} className="flim-nav rounded-[8px] bg-[#141414] px-4 py-2 text-[#ffffff]">
                Criar
              </button>
            </div>
            <div>
              <p className="flim-nav mb-1 text-ink-soft">Dias ativos (vazio = todo dia)</p>
              <DayPicker value={dias} onChange={setDias} />
            </div>
            {erro && <p className="text-sm text-red-700">{erro}</p>}
          </section>

          <div className="mt-4 flex justify-end">
            <button onClick={onClose} className="flim-nav rounded-[8px] border border-[#d9d9d9] px-4 py-2 text-[#141414] transition-colors hover:border-[#141414]">
              Fechar
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
