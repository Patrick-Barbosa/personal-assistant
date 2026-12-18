# Design — Tiba

Contrato visual do app. **Fonte da verdade.** Se este arquivo e uma skill divergirem,
o DESIGN.md ganha. O resumo operacional fica em `AGENTS.md` § "Design — Tiba";
este documento guarda o racional, as exceções e o checklist de revisão.

> Base monocromática + acentos funcionais. Flim é inspiração, não uma landing page.
> A referência histórica da landing Flim (`docs/design-flim.md`, local-only) não é o contrato.

## Paleta

| Token | Hex | Uso |
|---|---|---|
| Ink | `#141414` | Texto principal, ícones, bordas fortes, fill de botão |
| Ink Soft | `#696969` | Texto secundário: metadados, hints, labels, rodapés, placeholders |
| Ink Hover | `#2a2a2a` | Fundo de botão ink no hover (não usar como texto) |
| Canvas | `#f5f5f5` | Fundo da página + grid |
| Paper | `#ffffff` | Cards, dialogs, superfícies |
| Mist | `#e9e9e9` | Superfície secundária, track de progresso |
| Hairline | `#d9d9d9` | Bordas, divisores, grid |
| Sage | `#52705c` | Conclusão, progresso, dias protegidos; nunca marca |
| Highlight Yellow | `#fecc33` | Proteção/atenção; superfície pequena, não decoração |
| Ember | `#ff8400` | Pendência/risco |
| Danger | `red-700` texto / `red-600` gravação | Só erro/gravação; nunca decoração |

### Contraste (WCAG AA, alvo 4,5:1 para texto)

| Combinação | Contraste |
|---|---|
| Ink `#141414` sobre Canvas `#f5f5f5` | 16,6:1 |
| Ink Soft `#696969` sobre Paper `#ffffff` | 5,49:1 |
| Ink Soft `#696969` sobre Canvas `#f5f5f5` | 5,04:1 |
| Ink Soft `#696969` sobre Mist `#e9e9e9` | 4,52:1 |
| Branco sobre Sage `#52705c` | 5,48:1 |
| Sage `#52705c` sobre Canvas `#f5f5f5` | 5,03:1 |

Consequências práticas:

- **Texto secundário = `text-ink-soft`.** Não use `text-[#141414]/40`, `/50` ou `/60`
  para texto: todos ficam abaixo de 4,5:1. Opacidades sobre Ink só valem para
  ícone decorativo (`/20`, `/30`) ou estado desabilitado.
- Texto sobre Highlight Yellow usa Ink sólido. Ink Soft sobre amarelo dá 3,58:1 e reprova.
- Texto sobre Sage usa branco (ou Ink, se o elemento for grande). Nunca Ink Soft.
- Placeholders usam Ink Soft; o label do campo continua obrigatório (o placeholder
  nunca é o único rótulo).

### Implementação dos tokens

- `src/styles.css` (`@theme`) define `--color-sage: #52705c`, `--color-ink-soft: #696969` e
  `--color-ink-hover: #2a2a2a`. Classes: `text-sage`, `bg-sage`, `border-sage`,
  `text-ink-soft`, `hover:bg-ink-hover`.
- `src/theme.ts` exporta `SAGE` para uso em JS/SVG (Recharts, estilos inline).
  Se um token novo precisar de JS, exporte a constante lá — não repita hex no componente.
- Ao trocar um token, rode `grep` pelo hex antigo e atualize AGENTS.md + este arquivo.
- Cores de categoria (`src/types.ts` e backend) são **dado do usuário**, não tokens de
  marca. Elas podem ter qualquer hex; não as replique em botões, bordas ou fundos.
- Não crie paleta alternativa, gradiente, sombra ou cor decorativa.

## Tipografia

- Corpo: Arial/system sans, 15–16px (`text-sm`/`text-[15px]`); headings em bold.
- Labels: mono 12px, uppercase, letter-spacing `.06em` — classe `.flim-nav`.
- Metadados (timestamps, contadores, hints): 11–12px. Use 12px por padrão;
  11px só em badges muito compactos.
- Título de chip de tarefa na Semana: 13px (exceção documentada; o chip precisa
  caber na coluna).
- Código: mono; bloco `pre` ink/paper.
- Swizzy não existe no app; é só da referência Flim.

## Forma

- Raios: **8** botões/inputs; **16** cards/dialogs; **160** pills (ou `rounded-full`).
- Exceções existentes (não criar novas): **6** código/ações inline, **12** chips
  compactos da Semana, **25** highlight amarelo.
- Grid de fundo: 36px, `#d9d9d9` sobre `#f5f5f5`.
- Sem sombras: elevação por borda + contraste de superfície.
- Espaço: base 4px; use 8/12/16/24/32.

## Componentes

- Tarefa: linha única, checkbox 20px, dot de categoria 8px, título truncado.
- Filtros: pills; ativo = ink + paper.
- Dialog: raio 16, borda hairline, sem sombra.
- Progresso: track mist; fill ink ou sage.
- Empty state: logo 40px + ação direta.
- Logo: 28px no nav, 40px em empty state; sem recolorir.
- Checkbox: 20px; marcado = ink; desmarcado = borda `/30` (estado, não texto).

### Hoje (foco do dia)

- Estrutura: hero **Agora** em largura total; coluna esquerda com a fila **A alocar**
  (tarefas de hoje sem período) acima de **Manhã → Tarde → Noite**; trilha direita com
  **Hábitos**, **Fora do plano** (urgentes fora do dia) e o filtro **Não planejadas**.
- **Padrão é o dia:** só aparecem tarefas planejadas para hoje e os hábitos do dia.
  O backlog (tarefa sem data) fica atrás do filtro explícito **Não planejadas**, recolhido
  por padrão. O estado do filtro (aberto/fechado e categoria) persiste no `localStorage`.
- Superfícies dos blocos: Manhã = Paper, Tarde = Canvas, Noite = Ink com texto branco
  e divisórias em Ink Hover `#2a2a2a`. O bloco Noite é a única superfície grande em Ink do app.
- Bloco do período atual: borda Ink + filete superior Highlight Yellow (4px). O filete
  é proteção/atenção, não decoração; um por tela.
- Faixa do período discreta (`06h–12h`, `12h–18h`, `18h–24h`) em mono 11px.
- Tarefa planejada para hoje sem período aparece na fila **A alocar**, não num quarto
  bloco. Ela muda para manhã/tarde/noite por arrasto ou pelos botões de período.
  Tarefa sem data (backlog) só aparece no filtro **Não planejadas**.
- Concluídas ficam no fim do bloco, atenuadas e riscadas, sob "Feitas · N"; as sem
  período ficam no fim da fila **A alocar**.
- Urgente fora do dia ganha a seção **Fora do plano**, com borda Ember, sem entrar na
  alocação do dia até o usuário puxar.
- A página não rola: overflow rola dentro de cada bloco, da fila, do backlog e dos hábitos.

## Copy e a11y

- pt-BR, sentence case; verbo direto; erro diz o que aconteceu e como corrigir; sem "Ops!".
- `focus-visible` 2px ink; navegação completa por teclado; labels/aria em todo controle.
- `prefers-reduced-motion` respeitado (animações de digitação/pulso).
- Contraste ≥ 4,5:1 para texto (ver tabela acima).
- Ícone puramente decorativo leva `aria-hidden="true"`.

## Do / Don't

- **Do:** usar os tokens acima; manter a base monocromática; usar Sage só para
  sucesso/progresso; usar Ink Soft para hierarquia secundária; validar contraste.
  Urgência usa Ember como borda/flag + badge Ember com texto Ink — nunca `red-*`
  (vermelho é só erro/gravação). Semanas acima da meta usam Ember só no marcador
  (ponto/selo); o número permanece Ink.
- **Don't:** criar paleta/fonte nova; usar verde como cor de marca; adicionar
  sombra/gradiente; trocar raio por moda; usar amarelo como fundo grande;
  centralizar corpo de texto; usar opacidade de Ink como texto; usar Ink como
  fundo grande fora do bloco Noite do Hoje.

## Checklist de revisão

1. `grep -rn "#[0-9a-fA-F]\{6\}" src` — todo hex deve ser um valor da paleta acima
   (ou cor de categoria em `types.ts`). Nenhum tom novo.
2. `grep -rn "text-\[#141414\]/" src` — só ícones/decorativo (`/20`, `/30`).
3. `grep -rn "text-\[1[0-9]px\]" src` — 11/12 são metadados; 13 só no chip.
4. `grep -rn "rounded-\[" src` — só 6/8/12/16/25/160.
5. `pnpm build` passa e o visual não regrediu em Hoje, Semana, Métricas e dialogs.
