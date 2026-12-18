/**
 * Plano: o modo de construção. Cartões sempre abertos em duas colunas, cada um
 * com suas tarefas, ligações e o botão de concluir. O plano é a etapa inicial;
 * depois dele, o Fluxo é a visão principal.
 */
import { useState } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  Link2,
  Lock,
  NotebookPen,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { DadosMarco, MarcoObjetivo, Objetivo, TarefaObjetivo } from "../objetivos";
import { HOJE_ISO } from "../objetivos";
import {
  estadoDoMarco,
  marcosEmOrdem,
  nomesDosMarcos,
  proximoPasso,
  resumoMarco,
  tarefasEmOrdem,
} from "../marcos";
import { Barra, ChipMarco, FOCUS, TarefaRow } from "./ObjetivoMarcoUI";

const CARD = "rounded-[16px] border border-[#d9d9d9] bg-[#ffffff]";
const BTN_PRIMARY = `flim-nav inline-flex items-center gap-1.5 rounded-[8px] bg-[#141414] px-3 py-1.5 text-[#ffffff] transition-colors hover:bg-ink-hover disabled:opacity-40 ${FOCUS}`;
const BTN_GHOST = `flim-nav inline-flex items-center gap-1.5 rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-1.5 text-[#141414] transition-colors hover:border-[#141414] ${FOCUS}`;
const BTN_SAGE = `flim-nav inline-flex items-center gap-1.5 rounded-[8px] border border-sage bg-sage px-3 py-1.5 text-[#ffffff] transition-opacity hover:opacity-90 disabled:opacity-40 ${FOCUS}`;
const BTN_LINK = `inline-flex items-center gap-1 rounded-[6px] text-[12px] font-semibold text-[#141414] underline-offset-2 hover:underline ${FOCUS}`;
const INPUT =
  "w-full rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-2.5 py-1.5 text-sm text-[#141414] outline-none transition-colors placeholder:text-ink-soft focus:border-[#141414]";
const LABEL = "flim-nav block text-ink-soft";

function hojeIso(): string {
  return HOJE_ISO;
}

function MarcoCard({
  objetivo,
  marco,
  todosMarcos,
  focado = false,
  onToggleTarefa,
  onAddTarefa,
  onSalvarMarco,
  onExcluirMarco,
  onConcluirMarco,
  onReabrirMarco,
  onVerNota,
  onAbrirNoCofre,
}: {
  objetivo: Objetivo;
  marco: MarcoObjetivo;
  todosMarcos: MarcoObjetivo[];
  /** Um marco só (Caminho): a lista encolhe com o conteúdo em vez de fixar altura. */
  focado?: boolean;
  onToggleTarefa: (marcoId: string, tarefaId: string, feito: boolean) => Promise<void>;
  onAddTarefa: (marcoId: string, titulo: string) => Promise<void>;
  onSalvarMarco: (marcoId: string, dados: Partial<DadosMarco>) => Promise<string | null>;
  onExcluirMarco: (marcoId: string) => Promise<void>;
  onConcluirMarco: (marcoId: string, dados: { nota: string; data: string }) => Promise<string | null>;
  onReabrirMarco: (marcoId: string) => Promise<string | null>;
  onVerNota: (tarefa: TarefaObjetivo, marco: MarcoObjetivo | null) => void;
  onAbrirNoCofre: (marcoId: string, tarefaId?: string) => void;
}) {
  const [editando, setEditando] = useState(false);
  const [titulo, setTitulo] = useState(marco.titulo);
  const [tipo, setTipo] = useState(marco.tipo);
  const [alvo, setAlvo] = useState(marco.alvo);
  const [salvando, setSalvando] = useState(false);
  const [ligacoes, setLigacoes] = useState(false);
  const [concluindo, setConcluindo] = useState(false);
  const [notaConclusao, setNotaConclusao] = useState("");
  const [dataConclusao, setDataConclusao] = useState(hojeIso());
  const [novaTarefa, setNovaTarefa] = useState("");
  const [adicionando, setAdicionando] = useState(false);

  const { feitas, total, pct, pronto } = resumoMarco(marco);
  const { estado, travadoPor } = estadoDoMarco(marco, todosMarcos);
  const concluido = marco.status === "concluido";
  const ordem = tarefasEmOrdem(marco);
  const proxima = ordem.find((t) => !t.feito)?.id;

  async function salvarEdicao() {
    if (!titulo.trim() || salvando) return;
    setSalvando(true);
    const problema = await onSalvarMarco(marco.id, { titulo, tipo, alvo });
    setSalvando(false);
    if (!problema) setEditando(false);
  }

  async function adicionarTarefa() {
    const t = novaTarefa.trim();
    if (!t || adicionando) return;
    setAdicionando(true);
    await onAddTarefa(marco.id, t);
    setAdicionando(false);
    setNovaTarefa("");
  }

  async function confirmarConclusao() {
    setSalvando(true);
    const problema = await onConcluirMarco(marco.id, { nota: notaConclusao, data: dataConclusao });
    setSalvando(false);
    if (!problema) {
      setConcluindo(false);
      setNotaConclusao("");
    }
  }

  async function alternarDependencia(outroId: string, marcado: boolean) {
    const atuais = marco.dependeDe;
    const proximos = marcado ? [...atuais, outroId] : atuais.filter((id) => id !== outroId);
    await onSalvarMarco(marco.id, { depende_de: proximos });
  }

  return (
    <section
      className={`${CARD} flex flex-col border-l-[3px] ${
        concluido
          ? "border-l-sage bg-sage/10"
          : estado === "travado"
            ? "border-l-[#ff8400] bg-[#ff8400]/10"
            : "border-l-[#141414]"
      }`}
      aria-labelledby={`marco-${marco.id}`}
    >
      <div className="border-b border-[#e9e9e9] p-3">
        {editando ? (
          <div className="space-y-2">
            <label className="block">
              <span className={LABEL}>TÍTULO DO MARCO</span>
              <input
                autoFocus
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                className={`${INPUT} mt-1`}
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className={LABEL}>TIPO</span>
                <div className="mt-1 flex gap-1" role="group" aria-label="Tipo do marco">
                  {(["essencial", "desejavel"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTipo(t)}
                      aria-pressed={tipo === t}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${FOCUS} ${
                        tipo === t
                          ? "border-[#141414] bg-[#141414] text-[#ffffff]"
                          : "border-[#d9d9d9] bg-[#ffffff] text-[#141414] hover:border-[#141414]"
                      }`}
                    >
                      {t === "essencial" ? "Essencial" : "Desejável"}
                    </button>
                  ))}
                </div>
              </div>
              <label className="block">
                <span className={LABEL}>ALVO (LIVRE)</span>
                <input
                  value={alvo}
                  onChange={(e) => setAlvo(e.target.value)}
                  placeholder="antes do edital"
                  className={`${INPUT} mt-1`}
                />
              </label>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={() => setEditando(false)} className={BTN_LINK}>
                Cancelar
              </button>
              <button type="button" onClick={() => void salvarEdicao()} disabled={salvando} className={BTN_PRIMARY}>
                <Check size={12} strokeWidth={3} aria-hidden="true" />
                Salvar
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                  concluido ? "bg-sage" : estado === "travado" ? "bg-[#d9d9d9]" : "bg-[#141414]"
                }`}
              />
              <h3 id={`marco-${marco.id}`} className="min-w-0 flex-1 text-sm font-bold text-[#141414]">
                {marco.titulo}
              </h3>
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setEditando(true)}
                  aria-label={`Editar marco ${marco.titulo}`}
                  title="Editar marco"
                  className={`flex h-6 w-6 items-center justify-center rounded-[6px] text-ink-soft hover:bg-[#e9e9e9] hover:text-[#141414] ${FOCUS}`}
                >
                  <Pencil size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onAbrirNoCofre(marco.id)}
                  aria-label={`Abrir o cofre de ${marco.titulo}`}
                  title="Abrir no cofre"
                  className={`flex h-6 w-6 items-center justify-center rounded-[6px] text-ink-soft hover:bg-[#e9e9e9] hover:text-[#141414] ${FOCUS}`}
                >
                  <BookOpen size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Excluir o marco "${marco.titulo}"? As tarefas e documentos continuam no objetivo.`)) {
                      void onExcluirMarco(marco.id);
                    }
                  }}
                  aria-label={`Excluir marco ${marco.titulo}`}
                  title="Excluir marco"
                  className={`flex h-6 w-6 items-center justify-center rounded-[6px] text-ink-soft hover:bg-[#e9e9e9] hover:text-red-700 ${FOCUS}`}
                >
                  <Trash2 size={12} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-ink-soft">
              <span>{marco.tipo === "essencial" ? "essencial" : "desejável"}</span>
              {marco.alvo && <span>· alvo: {marco.alvo}</span>}
              {marco.notaMd.trim() && (
                <span className="inline-flex items-center gap-1 text-sage">
                  <NotebookPen size={10} aria-hidden="true" /> tem página
                </span>
              )}
              <ChipMarco estado={estado} pronto={pronto} compacto />
            </div>

            {estado === "travado" && (
              <p className="mt-1.5 inline-flex items-start gap-1 text-[11px] text-ink-soft">
                <Lock size={10} aria-hidden="true" className="mt-0.5 shrink-0" />
                <span>travado por {nomesDosMarcos(travadoPor)} — aviso, não bloqueio</span>
              </p>
            )}

            <div className="mt-2 flex items-center gap-2">
              <div className="flex-1">
                <Barra pct={pct} tone={concluido ? "sage" : "ink"} label={`Progresso de ${marco.titulo}`} />
              </div>
              <span className="shrink-0 text-[11px] font-bold tabular-nums text-[#141414]">
                {feitas}/{total}
              </span>
            </div>
          </>
        )}
      </div>

      <div className="p-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="flim-nav font-bold text-[#141414]">Tarefas</h4>
          {total > 3 && <span className="text-[11px] text-ink-soft">role para ver o resto</span>}
        </div>

        {total === 0 ? (
          <p className="mt-2 rounded-[8px] border border-dashed border-[#d9d9d9] px-3 py-2 text-[12px] text-ink-soft">
            Nenhuma tarefa neste marco ainda.
          </p>
        ) : (
          <div className={`plano-scroll mt-2 overflow-y-auto pr-1 ${focado ? "max-h-[156px]" : "h-[156px]"}`}>
            <ul className="space-y-1">
              {ordem.map((tarefa) => (
                <TarefaRow
                  key={tarefa.id}
                  tarefa={tarefa}
                  etiqueta={tarefa.id === proxima ? "próxima" : undefined}
                  onToggle={() => void onToggleTarefa(marco.id, tarefa.id, !tarefa.feito)}
                  onVerNota={() => onVerNota(tarefa, marco)}
                  onAbrirNoCofre={() => onAbrirNoCofre(marco.id, tarefa.id)}
                  readOnly={concluido}
                />
              ))}
            </ul>
          </div>
        )}

        {!concluido && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void adicionarTarefa();
            }}
            className="mt-2 flex gap-1.5"
          >
            <input
              value={novaTarefa}
              onChange={(e) => setNovaTarefa(e.target.value)}
              placeholder="Nova tarefa (entra sem data)"
              aria-label={`Nova tarefa em ${marco.titulo}`}
              className={INPUT}
            />
            <button type="submit" disabled={!novaTarefa.trim() || adicionando} className={BTN_GHOST}>
              <Plus size={12} aria-hidden="true" />
              Add
            </button>
          </form>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#e9e9e9] pt-2">
          <button
            type="button"
            onClick={() => setLigacoes((v) => !v)}
            aria-expanded={ligacoes}
            className={BTN_LINK}
            title="Dependência é aviso; não impede avançar"
          >
            <Link2 size={11} aria-hidden="true" />
            Ligações
            <ChevronDown
              size={11}
              aria-hidden="true"
              className={`transition-transform ${ligacoes ? "rotate-180" : ""}`}
            />
          </button>

          <span className="ml-auto" />

          {concluido ? (
            <button type="button" onClick={() => void onReabrirMarco(marco.id)} className={BTN_GHOST}>
              Reabrir marco
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConcluindo((v) => !v)}
              aria-expanded={concluindo}
              className={pronto ? BTN_SAGE : BTN_GHOST}
            >
              <Check size={12} strokeWidth={3} aria-hidden="true" />
              Concluir marco
            </button>
          )}
        </div>

        {ligacoes && (
          <div className="mt-2 rounded-[8px] border border-[#e9e9e9] bg-[#f5f5f5] p-2.5">
            <p className="text-[11px] text-ink-soft">
              Este marco fica pronto depois de: (aviso, não bloqueio)
            </p>
            {todosMarcos.filter((m) => m.id !== marco.id).length === 0 ? (
              <p className="mt-1 text-[12px] text-ink-soft">Crie outro marco para ligar os dois.</p>
            ) : (
              <ul className="mt-1.5 space-y-1">
                {todosMarcos
                  .filter((m) => m.id !== marco.id)
                  .map((outro) => (
                    <li key={outro.id}>
                      <label className="flex items-center gap-2 text-[12px] text-[#141414]">
                        <input
                          type="checkbox"
                          checked={marco.dependeDe.includes(outro.id)}
                          onChange={(e) => void alternarDependencia(outro.id, e.target.checked)}
                          className="h-4 w-4 accent-[#141414]"
                        />
                        <span className="min-w-0 truncate">{outro.titulo}</span>
                        {outro.status === "concluido" && (
                          <Check size={11} aria-hidden="true" className="shrink-0 text-sage" />
                        )}
                      </label>
                    </li>
                  ))}
              </ul>
            )}
          </div>
        )}

        {concluindo && !concluido && (
          <div className="mt-2 rounded-[8px] border border-sage bg-sage/10 p-2.5">
            <p className="text-[12px] text-[#141414]">
              Conclusão é sua decisão. O app só avisa quando parece cedo.
            </p>
            {estado === "travado" && (
              <p className="mt-1 text-[11px] text-[#141414]">
                Este marco ainda espera {nomesDosMarcos(travadoPor)}. Dá para concluir mesmo assim.
              </p>
            )}
            {!pronto && total > 0 && (
              <p className="mt-1 text-[11px] text-ink-soft">
                Ainda há {total - feitas} tarefa{total - feitas === 1 ? "" : "s"} em aberto.
              </p>
            )}
            <label className="mt-2 block">
              <span className={LABEL}>DATA</span>
              <input
                type="date"
                value={dataConclusao}
                onChange={(e) => setDataConclusao(e.target.value)}
                className={`${INPUT} mt-1 max-w-[180px]`}
              />
            </label>
            <label className="mt-2 block">
              <span className={LABEL}>NOTA DA CONCLUSÃO (OPCIONAL)</span>
              <textarea
                value={notaConclusao}
                onChange={(e) => setNotaConclusao(e.target.value)}
                rows={2}
                placeholder="O que ficou combinado, número do protocolo…"
                className={`${INPUT} mt-1 resize-none`}
              />
            </label>
            <div className="mt-2 flex items-center justify-end gap-2">
              <button type="button" onClick={() => setConcluindo(false)} className={BTN_LINK}>
                <X size={11} aria-hidden="true" />
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void confirmarConclusao()}
                disabled={salvando || !dataConclusao}
                className={BTN_SAGE}
              >
                <Check size={12} strokeWidth={3} aria-hidden="true" />
                Concluir
              </button>
            </div>
          </div>
        )}

        {concluido && marco.conclusaoNota && (
          <p className="mt-2 rounded-[8px] bg-sage/10 px-2.5 py-2 text-[11px] text-[#141414]">
            concluído em {marco.concluidoEm?.split("-").reverse().join("/")}: {marco.conclusaoNota}
          </p>
        )}

        <p className="mt-2 text-[11px] text-ink-soft">
          As tarefas entram sem data e são planejadas no calendário do mês.
          {objetivo.unidadeContribuicao ? ` Contribuição em ${objetivo.unidadeContribuicao}.` : ""}
        </p>
      </div>
    </section>
  );
}

export default function ObjetivoPlano({
  objetivo,
  onNovoMarco,
  somenteMarco = null,
  onMoverTarefa,
  ...acoes
}: {
  objetivo: Objetivo;
  onNovoMarco: () => void;
  /** Foca um marco só: usado pelo Fluxo, que já mostra o panorama acima. */
  somenteMarco?: string | null;
  onToggleTarefa: (marcoId: string, tarefaId: string, feito: boolean) => Promise<void>;
  onAddTarefa: (marcoId: string, titulo: string) => Promise<void>;
  onMoverTarefa: (tarefaId: string, marcoId: string) => Promise<void>;
  onSalvarMarco: (marcoId: string, dados: Partial<DadosMarco>) => Promise<string | null>;
  onExcluirMarco: (marcoId: string) => Promise<void>;
  onConcluirMarco: (marcoId: string, dados: { nota: string; data: string }) => Promise<string | null>;
  onReabrirMarco: (marcoId: string) => Promise<string | null>;
  onVerNota: (tarefa: TarefaObjetivo, marco: MarcoObjetivo | null) => void;
  onAbrirNoCofre: (marcoId: string, tarefaId?: string) => void;
}) {
  const todosMarcos = objetivo.marcos;
  const focando = Boolean(somenteMarco && todosMarcos.some((m) => m.id === somenteMarco));
  const marcos = focando ? todosMarcos.filter((m) => m.id === somenteMarco) : todosMarcos;
  const essenciais = todosMarcos.filter((m) => m.tipo === "essencial");
  const desejaveis = todosMarcos.filter((m) => m.tipo === "desejavel");
  const essenciaisFeitos = essenciais.filter((m) => m.status === "concluido").length;
  const pct = essenciais.length ? Math.round((essenciaisFeitos / essenciais.length) * 100) : 0;
  const abertas = objetivo.tarefas.filter((t) => !t.feito).length;
  const travados = todosMarcos.filter(
    (m) => estadoDoMarco(m, todosMarcos).estado === "travado",
  ).length;
  const passo = proximoPasso(todosMarcos);

  return (
    <div className="space-y-3">
      {todosMarcos.length === 0 ? (
        <section className={`${CARD} p-4`}>
          <p className="text-sm font-bold text-[#141414]">Um objetivo longo não se ataca de uma vez.</p>
          <p className="mt-1 max-w-[70ch] text-[12px] text-ink-soft">
            Quebre em marcos: as pequenas partes que, juntas, fecham o objetivo. Sem marcos, o app
            trata este objetivo como uma lista de tarefas simples.
          </p>
          <button type="button" onClick={onNovoMarco} className={`${BTN_PRIMARY} mt-3`}>
            <Plus size={12} aria-hidden="true" />
            Criar o primeiro marco
          </button>
        </section>
      ) : (
        <>
          {!focando && (
            <section className={`${CARD} p-4`}>
              <div className="flex flex-wrap items-end gap-4">
                <div className="min-w-0 flex-1">
                  <p className="flim-nav text-ink-soft">Progresso do plano</p>
                  <p className="mt-1 text-2xl font-bold leading-none text-[#141414]">
                    {essenciaisFeitos} de {essenciais.length} marcos essenciais
                  </p>
                  <div className="mt-2 max-w-[420px]">
                    <Barra pct={pct} tone="sage" label="Marcos essenciais concluídos" />
                  </div>
                  <p className="mt-1 text-[12px] text-ink-soft">
                    {pct}% do caminho · {desejaveis.length} desejáveis fora da conta
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <div className="rounded-[12px] border border-[#d9d9d9] px-3 py-2">
                    <p className="flim-nav text-ink-soft">Próximo passo</p>
                    <p className="mt-0.5 max-w-[22ch] truncate text-sm font-bold text-[#141414]">
                      {passo?.tarefa.titulo ?? "nada em aberto"}
                    </p>
                    <p className="max-w-[22ch] truncate text-[11px] text-ink-soft">
                      {passo?.marco.titulo ?? "conclua uma tarefa para liberar"}
                    </p>
                  </div>
                  <div className="rounded-[12px] border border-[#d9d9d9] px-3 py-2">
                    <p className="flim-nav text-ink-soft">Tarefas abertas</p>
                    <p className="mt-0.5 text-sm font-bold tabular-nums text-[#141414]">{abertas}</p>
                  </div>
                  <div className="rounded-[12px] border border-[#d9d9d9] px-3 py-2">
                    <p className="flim-nav text-ink-soft">Marcos travados</p>
                    <p className="mt-0.5 text-sm font-bold tabular-nums text-[#141414]">
                      {travados} de {todosMarcos.length}
                    </p>
                    <p className="text-[11px] text-ink-soft">esperando pré-requisito</p>
                  </div>
                </div>
              </div>
              <button type="button" onClick={onNovoMarco} className={`${BTN_GHOST} mt-3`}>
                <Plus size={12} aria-hidden="true" />
                Novo marco
              </button>
            </section>
          )}

          <div className={`grid grid-cols-1 gap-3 ${focando ? "" : "lg:grid-cols-2"}`}>
            {marcosEmOrdem(marcos).map((marco) => (
              <MarcoCard
                key={marco.id}
                objetivo={objetivo}
                marco={marco}
                todosMarcos={todosMarcos}
                focado={focando}
                {...acoes}
              />
            ))}
          </div>

          {!focando && (
            <SemMarco
              objetivo={objetivo}
              onToggleTarefa={(tarefaId, feito) => acoes.onToggleTarefa("", tarefaId, feito)}
              onAddTarefa={(titulo) => acoes.onAddTarefa("", titulo)}
              onMover={onMoverTarefa}
              onVerNota={(tarefa) => acoes.onVerNota(tarefa, null)}
              onAbrirNoCofre={acoes.onAbrirNoCofre}
            />
          )}
        </>
      )}
    </div>
  );
}

/** Tarefas que ainda não pertencem a um marco — comuns antes de planejar. */
function SemMarco({
  objetivo,
  onToggleTarefa,
  onAddTarefa,
  onMover,
  onVerNota,
  onAbrirNoCofre,
}: {
  objetivo: Objetivo;
  onToggleTarefa: (tarefaId: string, feito: boolean) => Promise<void>;
  onAddTarefa: (titulo: string) => Promise<void>;
  onMover: (tarefaId: string, marcoId: string) => Promise<void>;
  onVerNota: (tarefa: TarefaObjetivo) => void;
  onAbrirNoCofre: (marcoId: string, tarefaId?: string) => void;
}) {
  const [titulo, setTitulo] = useState("");
  const [adicionando, setAdicionando] = useState(false);
  const soltas = objetivo.tarefas.filter((t) => !t.marco_id);

  async function adicionar() {
    const t = titulo.trim();
    if (!t || adicionando) return;
    setAdicionando(true);
    await onAddTarefa(t);
    setAdicionando(false);
    setTitulo("");
  }

  return (
    <section className={`${CARD} p-3`} aria-labelledby="tarefas-sem-marco">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="tarefas-sem-marco" className="flim-nav font-bold text-[#141414]">
          Tarefas sem marco
        </h3>
        <span className="text-[11px] text-ink-soft">
          soltas no objetivo; dê um marco a elas quando o plano amadurecer
        </span>
        <span className="ml-auto text-[11px] tabular-nums text-ink-soft">{soltas.length}</span>
      </div>

      {soltas.length > 0 ? (
        <div className="plano-scroll mt-2 max-h-[156px] overflow-y-auto pr-1">
          <ul className="space-y-1">
            {[...soltas.filter((t) => !t.feito), ...soltas.filter((t) => t.feito)].map((tarefa) => (
              <TarefaRow
                key={tarefa.id}
                tarefa={tarefa}
                onToggle={() => void onToggleTarefa(tarefa.id, !tarefa.feito)}
                onVerNota={() => onVerNota(tarefa)}
                marcos={objetivo.marcos}
                onMover={(marcoId) => void onMover(tarefa.id, marcoId)}
                onAbrirNoCofre={
                  objetivo.marcos[0]
                    ? () => onAbrirNoCofre(objetivo.marcos[0].id, tarefa.id)
                    : undefined
                }
              />
            ))}
          </ul>
        </div>
      ) : (
        <p className="mt-2 rounded-[8px] border border-dashed border-[#d9d9d9] px-3 py-2 text-[12px] text-ink-soft">
          Nenhuma tarefa solta. Tudo já está dentro de um marco.
        </p>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void adicionar();
        }}
        className="mt-2 flex gap-1.5"
      >
        <input
          value={titulo}
          onChange={(e) => setTitulo(e.target.value)}
          placeholder="Tarefa solta (entra sem data)"
          aria-label="Nova tarefa sem marco"
          className={INPUT}
        />
        <button type="submit" disabled={!titulo.trim() || adicionando} className={BTN_GHOST}>
          <Plus size={12} aria-hidden="true" />
          Add
        </button>
      </form>
    </section>
  );
}
