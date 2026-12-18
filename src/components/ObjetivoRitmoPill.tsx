import type { Objetivo } from "../objetivos";
import { ritmoDoPeriodo } from "../objetivos";

const ESTILO = {
  sage: "border-sage bg-sage text-[#ffffff]",
  ember: "border-[#ff8400] bg-[#ff8400] text-[#141414]",
  soft: "border-[#d9d9d9] bg-[#ffffff] text-ink-soft",
};

const BOLINHA = {
  sage: "bg-[#ffffff]",
  ember: "bg-[#141414]",
  soft: "bg-[#d9d9d9]",
};

/** Ritmo do período em pílula colorida: acima/no ritmo, abaixo, pausado ou concluído. */
export default function ObjetivoRitmoPill({ objetivo }: { objetivo: Objetivo }) {
  const ritmo = ritmoDoPeriodo(objetivo);
  return (
    <span className={`flim-nav inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${ESTILO[ritmo.tone]}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${BOLINHA[ritmo.tone]}`} />
      {ritmo.label}
    </span>
  );
}
