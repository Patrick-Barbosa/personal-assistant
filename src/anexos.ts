/**
 * Anexos de evidência: imagens, PDF, planilhas e documentos.
 * O arquivo fica em `cofres/anexos/` no backend; aqui só trafegam metadados.
 */

export type AnexoTipo = "imagem" | "pdf" | "planilha" | "doc" | "outro";

export interface Anexo {
  id: string;
  nome: string;
  tipo: AnexoTipo;
  /** Tamanho legível, ex.: "1,2 MB". */
  tamanho: string;
  /** URL para prévia/download. `null` = só metadados. */
  url: string | null;
  mime?: string;
  /** Categoria livre do documento no cofre, ex.: "Apostilados". */
  categoria?: string;
  /** Marco a que o documento pertence; `null` = solto no objetivo. */
  marcoId?: string | null;
}

/** Arquivo recém-escolhido no dialog, ainda não enviado ao backend. */
export interface AnexoNovo extends Anexo {
  arquivo: File;
}

/** Deduz o tipo pelo nome do arquivo. */
export function tipoDoArquivo(nome: string): AnexoTipo {
  const ext = nome.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "heic"].includes(ext)) return "imagem";
  if (ext === "pdf") return "pdf";
  if (["xls", "xlsx", "csv", "ods"].includes(ext)) return "planilha";
  if (["doc", "docx", "odt", "txt", "md"].includes(ext)) return "doc";
  return "outro";
}

/** Tamanho legível para exibir no anexo. */
export function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

let contador = 0;

/** Converte um arquivo escolhido no dialog em anexo pendente (blob local). */
export function anexoDeArquivo(file: File): AnexoNovo {
  contador += 1;
  return {
    id: `novo-${Date.now().toString(36)}-${contador}`,
    nome: file.name,
    tipo: tipoDoArquivo(file.name),
    tamanho: tamanhoLegivel(file.size),
    url: URL.createObjectURL(file),
    mime: file.type,
    arquivo: file,
  };
}

export const TIPOS_ACEITOS = "image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv";
