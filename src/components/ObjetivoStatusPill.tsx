import type { ObjetivoStatus } from "../objetivos";
import { rotuloMesAno, rotuloStatus } from "../objetivos";

const ESTILO: Record<ObjetivoStatus, string> = {
  ativo: "border-[#141414] text-[#141414]",
  pausado: "border-[#d9d9d9] text-ink-soft",
  agendado: "border-[#d9d9d9] text-[#141414]",
  concluido: "border-sage text-sage",
};

const BOLINHA: Record<ObjetivoStatus, string> = {
  ativo: "bg-[#141414]",
  pausado: "bg-[#d9d9d9]",
  agendado: "bg-[#fecc33]",
  concluido: "bg-sage",
};

/** Etiqueta compacta de status (ativo, pausado, agendado, concluído). */
export default function ObjetivoStatusPill({
  status,
  retomarEm,
}: {
  status: ObjetivoStatus;
  retomarEm?: string | null;
}) {
  const retomada = status === "agendado" && retomarEm ? ` · ${rotuloMesAno(retomarEm)}` : "";
  return (
    <span className={`flim-nav inline-flex items-center gap-1 rounded-full border bg-[#ffffff] px-2 py-0.5 text-[11px] ${ESTILO[status]}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${BOLINHA[status]}`} />
      {rotuloStatus(status)}
      {retomada}
    </span>
  );
}
