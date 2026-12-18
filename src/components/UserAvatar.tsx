import { api } from "../api";
import type { User } from "../types";

/** Iniciais para quando a conta ainda não tem foto. */
export function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "?";
  return (partes[0][0] + (partes[1]?.[0] ?? "")).toUpperCase();
}

export default function UserAvatar({ user, size = 28, className = "" }: {
  user: User;
  size?: number;
  className?: string;
}) {
  const estilo = { width: size, height: size };
  if (user.avatar) {
    return (
      <img
        src={api.avatarUrl(user)}
        alt=""
        style={estilo}
        className={`shrink-0 rounded-full border border-[#d9d9d9] object-cover ${className}`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      style={{ ...estilo, fontSize: Math.max(10, Math.round(size * 0.36)) }}
      className={`flex shrink-0 items-center justify-center rounded-full bg-[#e9e9e9] font-bold text-[#141414] ${className}`}
    >
      {iniciais(user.nome || user.username)}
    </span>
  );
}
