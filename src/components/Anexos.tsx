import { useRef } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { FileSpreadsheet, FileText, Image as ImageIcon, Paperclip, X } from "lucide-react";
import type { Anexo, AnexoNovo, AnexoTipo } from "../anexos";
import { TIPOS_ACEITOS, anexoDeArquivo } from "../anexos";

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]";
const BTN_GHOST = `flim-nav rounded-[8px] border border-[#d9d9d9] px-4 py-2 text-[#141414] transition-colors hover:border-[#141414] ${FOCUS}`;
const BTN_LINK = `flim-nav rounded-[8px] bg-[#141414] px-4 py-2 text-[#ffffff] transition-colors hover:bg-ink-hover ${FOCUS}`;
const POPUP =
  "fixed left-1/2 top-1/2 max-h-[90vh] w-[min(760px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-[16px] border border-[#d9d9d9] bg-[#ffffff] p-5 outline-none";

/** Força download no backend; blob local (arquivo recém-escolhido) baixa direto. */
function urlDownload(url: string | null): string | undefined {
  if (!url) return undefined;
  if (!url.startsWith("http")) return url;
  return `${url}${url.includes("?") ? "&" : "?"}download=1`;
}

export function IconeAnexo({ tipo, size = 14 }: { tipo: AnexoTipo; size?: number }) {
  if (tipo === "imagem") return <ImageIcon size={size} aria-hidden="true" />;
  if (tipo === "pdf") return <FileText size={size} aria-hidden="true" />;
  if (tipo === "planilha") return <FileSpreadsheet size={size} aria-hidden="true" />;
  return <Paperclip size={size} aria-hidden="true" />;
}

/** Prévia inline de um anexo: imagem e PDF renderizam; planilha/doc baixam. */
export function AnexoInline({ anexo }: { anexo: Anexo }) {
  const podePrevia = anexo.url && (anexo.tipo === "imagem" || anexo.tipo === "pdf");

  return (
    <figure className="rounded-[8px] border border-[#d9d9d9] bg-[#ffffff] p-2">
      <figcaption className="mb-2 flex items-center gap-1.5 text-[12px] text-ink-soft">
        <IconeAnexo tipo={anexo.tipo} />
        <span className="min-w-0 truncate font-semibold text-[#141414]">{anexo.nome}</span>
        <span className="ml-auto shrink-0 tabular-nums">{anexo.tamanho}</span>
      </figcaption>

      {anexo.tipo === "imagem" && anexo.url ? (
        <img
          src={anexo.url}
          alt={`Prévia de ${anexo.nome}`}
          className="max-h-[420px] w-full rounded-[6px] border border-[#e9e9e9] object-contain"
        />
      ) : anexo.tipo === "pdf" && anexo.url ? (
        <object data={anexo.url} type="application/pdf" className="h-[420px] w-full rounded-[6px] border border-[#e9e9e9]">
          <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
            <FileText size={24} aria-hidden="true" className="text-ink-soft" />
            <p className="text-sm text-ink-soft">Este navegador não abre o PDF aqui.</p>
            <a href={urlDownload(anexo.url)} download={anexo.nome} className={BTN_LINK}>
              Baixar PDF
            </a>
          </div>
        </object>
      ) : (
        <div className="flex flex-wrap items-center gap-2 rounded-[6px] border border-dashed border-[#d9d9d9] px-3 py-3">
          <IconeAnexo tipo={anexo.tipo} size={18} />
          <p className="min-w-0 flex-1 text-[12px] text-ink-soft">
            {anexo.tipo === "planilha" || anexo.tipo === "doc"
              ? "Planilhas e documentos abrem no seu computador."
              : "Sem prévia para este arquivo."}
          </p>
          {anexo.url ? (
            <a href={urlDownload(anexo.url)} download={anexo.nome} className={`${BTN_LINK} px-3 py-1.5 text-[12px]`}>
              Baixar
            </a>
          ) : (
            <span className="text-[12px] text-ink-soft">Sem arquivo</span>
          )}
        </div>
      )}

      {podePrevia && (
        <a
          href={urlDownload(anexo.url)}
          download={anexo.nome}
          className="mt-2 inline-block text-[12px] font-semibold text-[#141414] underline underline-offset-2"
        >
          Baixar arquivo
        </a>
      )}
    </figure>
  );
}

/** Campo de anexos usado nos dialogs. O envio acontece ao salvar. */
export function AnexosField({
  anexos,
  onChange,
  label = "EVIDÊNCIA (OPCIONAL)",
}: {
  anexos: AnexoNovo[];
  onChange: (anexos: AnexoNovo[]) => void;
  label?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  function adicionar(lista: FileList | null) {
    if (!lista?.length) return;
    onChange([...anexos, ...Array.from(lista).map(anexoDeArquivo)]);
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="flim-nav text-ink-soft">{label}</span>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className={`flim-nav rounded-[6px] border border-[#d9d9d9] px-2.5 py-1 text-[#141414] transition-colors hover:border-[#141414] ${FOCUS}`}
        >
          + Anexar
        </button>
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={TIPOS_ACEITOS}
        onChange={(e) => adicionar(e.target.files)}
        className="sr-only"
        aria-label="Escolher arquivos para anexar"
      />

      {anexos.length > 0 ? (
        <ul className="mt-1 space-y-1">
          {anexos.map((a) => (
            <li
              key={a.id}
              className="flex items-center gap-1.5 rounded-[6px] border border-[#e9e9e9] px-2 py-1 text-[12px] text-[#141414]"
            >
              <IconeAnexo tipo={a.tipo} />
              <span className="min-w-0 flex-1 truncate">{a.nome}</span>
              <span className="shrink-0 tabular-nums text-ink-soft">{a.tamanho}</span>
              <button
                type="button"
                onClick={() => onChange(anexos.filter((x) => x.id !== a.id))}
                aria-label={`Remover ${a.nome}`}
                className={`rounded px-1 text-ink-soft transition-colors hover:text-red-700 ${FOCUS}`}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[12px] text-ink-soft">Fotos, PDF, DOCX e XLSX. Ficam salvas com o objetivo.</p>
      )}
    </div>
  );
}

/** Visualizador de um anexo: imagem/PDF inline, documento para download. */
export function AnexoViewerDialog({
  anexo,
  onClose,
}: {
  anexo: Anexo | null;
  onClose: () => void;
}) {
  return (
    <Dialog.Root open={anexo !== null} onOpenChange={(aberto) => !aberto && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-[#141414]/40" />
        <Dialog.Popup className={POPUP}>
          <Dialog.Title className="pr-8 text-base font-bold text-[#141414]">
            {anexo?.nome ?? "Anexo"}
          </Dialog.Title>
          <Dialog.Description className="mb-3 text-sm text-ink-soft">
            {anexo ? `${anexo.tamanho} · evidência registrada` : ""}
          </Dialog.Description>
          {anexo && <AnexoInline anexo={anexo} />}
          <div className="mt-4 flex justify-end">
            <Dialog.Close className={BTN_GHOST}>Fechar</Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
