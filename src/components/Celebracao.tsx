/**
 * Celebração de marco de hábito. Aparece no Hoje quando a sequência ou o tempo
 * de hábito bate um marco; a confirmação grava `visto_em` e mantém o registro
 * em Métricas.
 */
import { useEffect } from "react";
import { Trophy } from "lucide-react";
import type { CelebracaoHabito } from "../types";

export default function Celebracao({
  celebracao,
  onClose,
}: {
  celebracao: CelebracaoHabito | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!celebracao) return;
    function aoTeclar(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [celebracao, onClose]);

  if (!celebracao) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141414]/30 p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="celebracao-titulo"
        onClick={(e) => e.stopPropagation()}
        className="objetivo-done-copy w-full max-w-sm rounded-[16px] border border-[#141414] bg-[#ffffff] p-6 text-center"
      >
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border-2 border-sage">
          <Trophy size={26} className="text-sage" aria-hidden="true" />
        </span>
        <p className="flim-nav mt-4 text-ink-soft">Marco alcançado</p>
        <h2 id="celebracao-titulo" className="mt-1 text-xl font-bold text-[#141414]">
          {celebracao.habit_nome}
        </h2>
        <p className="mt-1 text-sm text-[#141414]">{celebracao.rotulo}</p>
        <p className="mt-2 text-[12px] text-ink-soft">
          {celebracao.tipo === "sequencia"
            ? "Constância é o que transforma hábito em rotina."
            : "O tempo faz o trabalho que a pressa não faz."}
        </p>
        <button
          type="button"
          autoFocus
          onClick={onClose}
          className="flim-nav mt-5 w-full rounded-[8px] bg-[#141414] px-4 py-2 text-[#ffffff] transition-colors hover:bg-ink-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414] active:scale-[0.98]"
        >
          Continuar
        </button>
      </div>
    </div>
  );
}
