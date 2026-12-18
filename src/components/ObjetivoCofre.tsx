/**
 * Cofre do marco: onde se trabalha. Tarefas à esquerda, página do marco no meio,
 * documentos à direita. A nota da tarefa é o rascunho; a página é a curadoria.
 */
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowRight,
  BookOpen,
  Check,
  FileText,
  Flag,
  GitBranch,
  Pencil,
  Paperclip,
  Plus,
  Search,
  X,
} from "lucide-react";
import type { Anexo, AnexoNovo } from "../anexos";
import { TIPOS_ACEITOS, anexoDeArquivo } from "../anexos";
import type { DadosDocumento, MarcoObjetivo, Objetivo, TarefaObjetivo } from "../objetivos";
import { corDaCategoria, estadoDoMarco, resumoMarco, tarefasEmOrdem } from "../marcos";
import { AnexoViewerDialog, IconeAnexo } from "./Anexos";
import { Barra, ChipMarco, FOCUS, TarefaRow } from "./ObjetivoMarcoUI";

const CARD = "rounded-[16px] border border-[#d9d9d9] bg-[#ffffff]";
const FOCUS_RING = FOCUS;
const BTN_PRIMARY = `flim-nav inline-flex items-center gap-1.5 rounded-[8px] bg-[#141414] px-3 py-1.5 text-[#ffffff] transition-colors hover:bg-ink-hover disabled:opacity-40 ${FOCUS_RING}`;
const BTN_GHOST = `flim-nav inline-flex items-center gap-1.5 rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-3 py-1.5 text-[#141414] transition-colors hover:border-[#141414] ${FOCUS_RING}`;
const BTN_LINK = `inline-flex items-center gap-1 rounded-[6px] text-[12px] font-semibold text-[#141414] underline-offset-2 hover:underline ${FOCUS_RING}`;
const INPUT =
  "w-full rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] px-2.5 py-1.5 text-sm text-[#141414] outline-none transition-colors placeholder:text-ink-soft focus:border-[#141414]";
const LABEL = "flim-nav block text-ink-soft";

function dataCurta(iso: string | null): string {
  if (!iso) return "";
  return iso.slice(0, 10).split("-").reverse().join("/");
}

export default function ObjetivoCofre({
  objetivo,
  marcoId,
  tarefaFoco,
  onMarco,
  onToggleTarefa,
  onSalvarPagina,
  onAddDocumento,
  onEditarAnexo,
  onVerNota,
  onAbrirFluxo,
}: {
  objetivo: Objetivo;
  marcoId: string | null;
  tarefaFoco: string | null;
  onMarco: (id: string) => void;
  onToggleTarefa: (marcoId: string, tarefaId: string, feito: boolean) => Promise<void>;
  onSalvarPagina: (marcoId: string, texto: string) => Promise<string | null>;
  onAddDocumento: (dados: DadosDocumento) => Promise<string | null>;
  onEditarAnexo: (anexoId: string, dados: { categoria?: string; marcoId?: string | null }) => Promise<string | null>;
  onVerNota: (tarefa: TarefaObjetivo, marco: MarcoObjetivo) => void;
  onAbrirFluxo: (marcoId: string) => void;
}) {
  const marcos = objetivo.marcos;
  const marco = marcos.find((m) => m.id === marcoId) ?? marcos[0];
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState("");
  const [salvandoPagina, setSalvandoPagina] = useState(false);
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState("Todas");
  const [soDesteMarco, setSoDesteMarco] = useState(false);
  const [anexando, setAnexando] = useState(false);
  const [arquivo, setArquivo] = useState<AnexoNovo | null>(null);
  const [categoriaDoc, setCategoriaDoc] = useState("");
  const [marcoDoc, setMarcoDoc] = useState(marco?.id ?? "");
  const [editandoDoc, setEditandoDoc] = useState<string | null>(null);
  const [catEdicao, setCatEdicao] = useState("");
  const [marcoEdicao, setMarcoEdicao] = useState("");
  const [previa, setPrevia] = useState<Anexo | null>(null);
  const [erro, setErro] = useState("");

  if (!marco) {
    return (
      <section className={`${CARD} p-4`}>
        <p className="text-sm font-bold text-[#141414]">Este objetivo ainda não tem marcos.</p>
        <p className="mt-1 text-[12px] text-ink-soft">
          O cofre vive dentro de um marco. Crie um no Plano para guardar página e documentos.
        </p>
      </section>
    );
  }

  const { feitas, total, pct, pronto } = resumoMarco(marco);
  const { estado } = estadoDoMarco(marco, marcos);
  const concluido = marco.status === "concluido";
  const achados = marco.tarefas.filter((t) => t.note_md?.trim());
  const documentosDoMarco = objetivo.anexos.filter((a) => a.marcoId === marco.id);

  const categorias = Array.from(
    new Set(objetivo.anexos.map((a) => a.categoria?.trim()).filter((c): c is string => Boolean(c))),
  ).sort((a, b) => a.localeCompare(b));
  if (objetivo.anexos.some((a) => !a.categoria?.trim())) categorias.push("Sem categoria");

  const termos = busca.trim().toLowerCase();
  const documentos = objetivo.anexos.filter((doc) => {
    if (soDesteMarco && doc.marcoId !== marco.id) return false;
    if (categoria !== "Todas" && (doc.categoria || "Sem categoria") !== categoria) return false;
    if (termos && !`${doc.nome} ${doc.categoria ?? ""}`.toLowerCase().includes(termos)) return false;
    return true;
  });

  const borda =
    concluido || pronto
      ? "border-l-sage bg-sage/10"
      : estado === "travado"
        ? "border-l-[#ff8400] bg-[#ff8400]/10"
        : "border-l-[#141414]";

  function paginaInclui(tarefa: TarefaObjetivo): boolean {
    return marco.notaMd.includes(tarefa.titulo);
  }

  async function salvarPagina() {
    setSalvandoPagina(true);
    const problema = await onSalvarPagina(marco.id, rascunho);
    setSalvandoPagina(false);
    if (!problema) setEditando(false);
  }

  async function trazerParaPagina(tarefa: TarefaObjetivo) {
    const bloco = `${marco.notaMd.trim()}\n\n### ${tarefa.titulo}\n${tarefa.note_md ?? ""}`.trim();
    const problema = await onSalvarPagina(marco.id, bloco);
    if (problema) setErro(problema);
  }

  async function enviarDocumento() {
    if (!arquivo) {
      setErro("Escolha um arquivo para anexar.");
      return;
    }
    setErro("");
    const problema = await onAddDocumento({
      nome: arquivo.nome,
      categoria: categoriaDoc.trim() || "Sem categoria",
      marcoId: marcoDoc || null,
      anexo: arquivo,
    });
    if (problema) {
      setErro(problema);
      return;
    }
    setArquivo(null);
    setCategoriaDoc("");
    setAnexando(false);
  }

  async function salvarDocumento(id: string) {
    const problema = await onEditarAnexo(id, {
      categoria: catEdicao.trim() || "Sem categoria",
      marcoId: marcoEdicao || null,
    });
    if (problema) {
      setErro(problema);
      return;
    }
    setEditandoDoc(null);
  }

  function limparFiltros() {
    setBusca("");
    setCategoria("Todas");
    setSoDesteMarco(false);
  }

  return (
    <div className="space-y-3">
      {erro && (
        <p role="alert" className="rounded-[8px] border border-red-700/30 bg-[#ffffff] px-3 py-2 text-sm text-red-700">
          {erro}
        </p>
      )}

      <section className={`border border-[#d9d9d9] border-l-[3px] rounded-[16px] p-4 ${borda}`}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <label htmlFor="cofre-marco" className={LABEL}>
              COFRE DO MARCO
            </label>
            <select
              id="cofre-marco"
              value={marco.id}
              onChange={(e) => {
                onMarco(e.target.value);
                setEditando(false);
                setAnexando(false);
                setEditandoDoc(null);
              }}
              className={`${INPUT} mt-1`}
            >
              {marcos.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.titulo}
                </option>
              ))}
            </select>
          </div>

          <ChipMarco estado={estado} pronto={pronto} />

          <div className="min-w-[150px] flex-1">
            <div className="flex items-center justify-between text-[11px] text-ink-soft">
              <span>progresso</span>
              <span className="font-bold tabular-nums text-[#141414]">{pct}%</span>
            </div>
            <div className="mt-1">
              <Barra
                pct={pct}
                tone={concluido || pronto ? "sage" : "ink"}
                label={`Progresso do marco ${marco.titulo}`}
              />
            </div>
          </div>

          <button type="button" onClick={() => onAbrirFluxo(marco.id)} className={BTN_GHOST}>
            <GitBranch size={12} aria-hidden="true" />
            Ver no fluxo
          </button>
        </div>
        <p className="mt-2 max-w-[90ch] text-[12px] text-ink-soft">
          A tarefa é onde você faz. A página do marco guarda o que você aprendeu. O cofre guarda a
          prova.
        </p>
      </section>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="flex flex-col gap-3">
          <section className={`${CARD} flex flex-col`} aria-labelledby="cofre-tarefas">
            <div className="flex flex-wrap items-center gap-2 border-b border-[#e9e9e9] px-4 py-3">
              <h2 id="cofre-tarefas" className="flim-nav font-bold text-[#141414]">
                Tarefas do marco
              </h2>
              <span className="text-[11px] text-ink-soft">
                {total - feitas} abertas · {feitas} concluídas
              </span>
              {total > 3 && (
                <span className="ml-auto text-[11px] text-ink-soft">role para ver o resto</span>
              )}
            </div>
            <div className="p-3">
              {total === 0 ? (
                <p className="rounded-[8px] border border-dashed border-[#d9d9d9] px-3 py-3 text-[12px] text-ink-soft">
                  Nenhuma tarefa neste marco ainda.
                </p>
              ) : (
                <div className="plano-scroll h-[156px] overflow-y-auto pr-1">
                  <ul className="space-y-1">
                    {tarefasEmOrdem(marco).map((tarefa) => (
                      <TarefaRow
                        key={tarefa.id}
                        tarefa={tarefa}
                        onToggle={() => void onToggleTarefa(marco.id, tarefa.id, !tarefa.feito)}
                        onVerNota={() => onVerNota(tarefa, marco)}
                        destaque={tarefa.id === tarefaFoco}
                        readOnly={concluido}
                      />
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </section>

          <section className={`${CARD} flex flex-col`} aria-labelledby="cofre-pagina">
            <div className="flex flex-wrap items-center gap-2 border-b border-[#e9e9e9] px-4 py-3">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-sage" />
              <h2 id="cofre-pagina" className="flim-nav font-bold text-[#141414]">
                Página do marco
              </h2>
              <span className="text-[11px] text-ink-soft">o que você não pode perder</span>
              {documentosDoMarco.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSoDesteMarco(true);
                    setCategoria("Todas");
                    setBusca("");
                  }}
                  className={`ml-auto ${BTN_LINK}`}
                  title="Mostrar só os documentos deste marco no cofre"
                >
                  <Paperclip size={11} aria-hidden="true" />
                  {documentosDoMarco.length}{" "}
                  {documentosDoMarco.length === 1 ? "documento" : "documentos"}
                </button>
              )}
            </div>

            <div className="p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-ink-soft">
                  {achados.length} {achados.length === 1 ? "achado" : "achados"} vindos das tarefas
                </span>
                {!editando && (
                  <button
                    type="button"
                    onClick={() => {
                      setRascunho(marco.notaMd);
                      setEditando(true);
                    }}
                    className={`ml-auto ${BTN_LINK}`}
                  >
                    <Pencil size={11} aria-hidden="true" />
                    Editar
                  </button>
                )}
              </div>

              {editando ? (
                <div className="mt-3">
                  <textarea
                    autoFocus
                    value={rascunho}
                    onChange={(e) => setRascunho(e.target.value)}
                    rows={12}
                    aria-label={`Página do marco ${marco.titulo} em Markdown`}
                    placeholder={"## Situação\n\n- o que já foi feito\n\n## Em aberto\n\n- o próximo passo"}
                    className="w-full rounded-[8px] border border-[#d9d9d9] bg-[#f5f5f5] px-3 py-2 font-mono text-sm text-[#141414] outline-none placeholder:text-ink-soft focus:border-[#141414]"
                  />
                  <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                    <button type="button" onClick={() => setEditando(false)} className={BTN_LINK}>
                      Cancelar
                    </button>
                    <button type="button" onClick={() => void salvarPagina()} disabled={salvandoPagina} className={BTN_PRIMARY}>
                      <Check size={12} strokeWidth={3} aria-hidden="true" />
                      Salvar página
                    </button>
                  </div>
                </div>
              ) : marco.notaMd.trim() ? (
                <div className="md-body mt-3 rounded-[8px] border border-[#e9e9e9] bg-[#ffffff] px-4 py-3 text-sm text-[#141414]">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{marco.notaMd}</ReactMarkdown>
                </div>
              ) : (
                <p className="mt-3 rounded-[8px] border border-dashed border-[#d9d9d9] px-3 py-4 text-[12px] text-ink-soft">
                  Este marco ainda não tem página. Escreva o que não pode se perder.
                </p>
              )}

              <div className="mt-4 border-t border-[#e9e9e9] pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="flim-nav font-bold text-[#141414]">Achados das tarefas</h3>
                  <span className="text-[11px] text-ink-soft">
                    bruto, direto da tarefa — sem curadoria
                  </span>
                </div>

                {achados.length === 0 ? (
                  <p className="mt-2 rounded-[8px] border border-dashed border-[#d9d9d9] px-3 py-3 text-[12px] text-ink-soft">
                    Nenhuma tarefa deste marco tem anotação ainda.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {achados.map((tarefa) => {
                      const salvo = paginaInclui(tarefa);
                      return (
                        <li key={tarefa.id} className="rounded-[8px] border border-[#e9e9e9] bg-[#f5f5f5] p-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onVerNota(tarefa, marco)}
                              className={`inline-flex min-w-0 items-center gap-1 text-left text-sm font-bold text-[#141414] hover:underline hover:underline-offset-2 ${FOCUS_RING}`}
                            >
                              <FileText size={12} aria-hidden="true" className="shrink-0 text-ink-soft" />
                              <span className="truncate">{tarefa.titulo}</span>
                            </button>
                            {tarefa.feito && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-sage/15 px-1.5 py-px text-[11px] font-semibold text-sage">
                                <Check size={10} strokeWidth={3} aria-hidden="true" />
                                concluída
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => void trazerParaPagina(tarefa)}
                              disabled={salvo}
                              title="Copia o achado para a página do marco; a nota da tarefa continua nela"
                              className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-[6px] border px-2 py-1 text-[11px] font-semibold transition-colors ${FOCUS_RING} ${
                                salvo
                                  ? "border-sage bg-sage/15 text-sage"
                                  : "border-[#d9d9d9] bg-[#ffffff] text-[#141414] hover:border-[#141414]"
                              }`}
                            >
                              {salvo ? (
                                <>
                                  <Check size={10} strokeWidth={3} aria-hidden="true" />
                                  na página
                                </>
                              ) : (
                                <>
                                  <ArrowRight size={10} aria-hidden="true" />
                                  Trazer para a página
                                </>
                              )}
                            </button>
                          </div>
                          <p className="mt-1.5 line-clamp-3 whitespace-pre-line text-[12px] leading-relaxed text-ink-soft">
                            {tarefa.note_md}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </section>
        </div>

        <section className={`${CARD} flex flex-col`} aria-labelledby="cofre-documentos">
          <div className="border-b border-[#e9e9e9] p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="cofre-documentos" className="flim-nav font-bold text-[#141414]">
                Cofre de documentos
              </h2>
              <span className="ml-auto text-[11px] text-ink-soft">
                {objetivo.anexos.length} arquivos · {categorias.length} categorias
              </span>
            </div>
            <p className="mt-1 text-[12px] text-ink-soft">
              Nome descritivo faz o papel de versão. Categoria e marco dizem onde achar.
            </p>

            <div className="relative mt-3">
              <Search
                size={14}
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-soft"
              />
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar por nome ou categoria"
                aria-label="Buscar documento por nome ou categoria"
                className={`${INPUT} pl-8 ${busca ? "pr-8" : ""}`}
              />
              {busca && (
                <button
                  type="button"
                  onClick={() => setBusca("")}
                  aria-label="Limpar busca"
                  className={`absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-[6px] text-ink-soft hover:text-[#141414] ${FOCUS_RING}`}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1">
              {["Todas", ...categorias].map((nome) => (
                <button
                  key={nome}
                  type="button"
                  onClick={() => setCategoria(nome)}
                  aria-pressed={categoria === nome}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${FOCUS_RING} ${
                    categoria === nome
                      ? "border-[#141414] bg-[#141414] text-[#ffffff]"
                      : "border-[#d9d9d9] bg-[#ffffff] text-[#141414] hover:border-[#141414]"
                  }`}
                >
                  {nome !== "Todas" && (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: corDaCategoria(nome) }}
                    />
                  )}
                  {nome}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSoDesteMarco((v) => !v)}
                aria-pressed={soDesteMarco}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${FOCUS_RING} ${
                  soDesteMarco
                    ? "border-[#141414] bg-[#141414] text-[#ffffff]"
                    : "border-dashed border-[#d9d9d9] bg-[#ffffff] text-ink-soft hover:border-[#141414] hover:text-[#141414]"
                }`}
              >
                <Flag size={10} aria-hidden="true" />
                só deste marco
              </button>
            </div>
          </div>

          <div className="plano-scroll min-h-[262px] flex-1 overflow-y-auto p-2">
            {documentos.length === 0 ? (
              <div className="rounded-[8px] border border-dashed border-[#d9d9d9] px-3 py-6 text-center">
                <p className="text-[12px] text-ink-soft">Nenhum documento com esses filtros.</p>
                <button type="button" onClick={limparFiltros} className={`mt-2 ${BTN_LINK}`}>
                  Limpar filtros
                </button>
              </div>
            ) : (
              <ul className="space-y-0.5">
                {documentos.map((doc) => {
                  const cat = doc.categoria?.trim() || "Sem categoria";
                  const emEdicao = editandoDoc === doc.id;
                  return (
                    <li
                      key={doc.id}
                      className="rounded-[8px] border border-transparent px-2 py-2 transition-colors hover:border-[#e9e9e9] hover:bg-[#f5f5f5]"
                    >
                      <div className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className="mt-0.5 shrink-0"
                          style={{ color: corDaCategoria(cat) }}
                        >
                          <IconeAnexo tipo={doc.tipo} size={15} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => setPrevia(doc)}
                            title={`Abrir ${doc.nome}`}
                            className={`block w-full truncate rounded-[6px] text-left text-sm font-semibold text-[#141414] hover:underline hover:underline-offset-2 ${FOCUS_RING}`}
                          >
                            {doc.nome}
                          </button>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-ink-soft">
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#d9d9d9] px-1.5 py-px">
                              <span
                                aria-hidden="true"
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: corDaCategoria(cat) }}
                              />
                              {cat}
                            </span>
                            <span className="truncate">
                              {marcos.find((m) => m.id === doc.marcoId)?.titulo ?? "sem marco"}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{doc.tamanho}</span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditandoDoc(emEdicao ? null : doc.id);
                            setCatEdicao(cat);
                            setMarcoEdicao(doc.marcoId ?? "");
                            setErro("");
                          }}
                          aria-label={`Editar categoria de ${doc.nome}`}
                          title="Editar categoria e marco"
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-ink-soft transition-colors hover:bg-[#e9e9e9] hover:text-[#141414] ${FOCUS_RING}`}
                        >
                          <Pencil size={12} aria-hidden="true" />
                        </button>
                      </div>

                      {emEdicao && (
                        <div className="mt-2 rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] p-2">
                          <div className="grid grid-cols-2 gap-2">
                            <label className="block">
                              <span className={LABEL}>CATEGORIA (LIVRE)</span>
                              <input
                                autoFocus
                                value={catEdicao}
                                onChange={(e) => setCatEdicao(e.target.value)}
                                list="categorias-documento"
                                className={`${INPUT} mt-1`}
                              />
                            </label>
                            <label className="block">
                              <span className={LABEL}>MARCO</span>
                              <select
                                value={marcoEdicao}
                                onChange={(e) => setMarcoEdicao(e.target.value)}
                                className={`${INPUT} mt-1`}
                              >
                                <option value="">sem marco</option>
                                {marcos.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.titulo}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>
                          <div className="mt-2 flex items-center justify-end gap-2">
                            <button type="button" onClick={() => setEditandoDoc(null)} className={BTN_LINK}>
                              Cancelar
                            </button>
                            <button type="button" onClick={() => void salvarDocumento(doc.id)} className={BTN_PRIMARY}>
                              <Check size={12} strokeWidth={3} aria-hidden="true" />
                              Salvar
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <datalist id="categorias-documento">
            {categorias.map((nome) => (
              <option key={nome} value={nome} />
            ))}
          </datalist>

          {anexando && (
            <div className="border-t border-[#e9e9e9] bg-[#f5f5f5] px-4 py-3">
              <label className="block">
                <span className={LABEL}>ARQUIVO</span>
                <input
                  type="file"
                  accept={TIPOS_ACEITOS}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    setArquivo(file ? anexoDeArquivo(file) : null);
                  }}
                  className="mt-1 block w-full text-[12px] text-ink-soft file:mr-2 file:rounded-[6px] file:border file:border-[#d9d9d9] file:bg-[#ffffff] file:px-2 file:py-1 file:text-[12px] file:text-[#141414]"
                  aria-label="Escolher arquivo para o cofre"
                />
              </label>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="block">
                  <span className={LABEL}>CATEGORIA (LIVRE)</span>
                  <input
                    value={categoriaDoc}
                    onChange={(e) => setCategoriaDoc(e.target.value)}
                    list="categorias-documento"
                    placeholder="Digite ou escolha"
                    className={`${INPUT} mt-1`}
                  />
                </label>
                <label className="block">
                  <span className={LABEL}>MARCO</span>
                  <select
                    value={marcoDoc}
                    onChange={(e) => setMarcoDoc(e.target.value)}
                    className={`${INPUT} mt-1`}
                  >
                    <option value="">sem marco</option>
                    {marcos.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.titulo}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="mt-1.5 text-[11px] text-ink-soft">
                Categoria é texto livre: digite uma nova e ela entra na lista. Dá para corrigir depois.
              </p>
              <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAnexando(false);
                    setArquivo(null);
                  }}
                  className={BTN_LINK}
                >
                  Cancelar
                </button>
                <button type="button" onClick={() => void enviarDocumento()} className={BTN_PRIMARY}>
                  <Plus size={12} aria-hidden="true" />
                  Anexar
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e9e9e9] px-4 py-3">
            <p className="text-[11px] text-ink-soft">
              {documentos.length} de {objetivo.anexos.length} arquivos
            </p>
            <button
              type="button"
              onClick={() => {
                setMarcoDoc(marco.id);
                setCategoriaDoc("");
                setAnexando((v) => !v);
              }}
              aria-expanded={anexando}
              className={BTN_GHOST}
            >
              <Paperclip size={12} aria-hidden="true" />
              Anexar
            </button>
          </div>
        </section>
      </div>

      <AnexoViewerDialog anexo={previa} onClose={() => setPrevia(null)} />

      <p className="flex items-center gap-1 text-[11px] text-ink-soft">
        <BookOpen size={11} aria-hidden="true" />
        documentos ficam no objetivo: sair do marco não apaga nada
      </p>
    </div>
  );
}
