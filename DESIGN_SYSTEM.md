# Design System do Prumo

A interface organiza o painel, as transações, os cartões e os formulários
com uma linguagem visual comum. A referência do Mobills é a paleta roxa,
a hierarquia financeira e a densidade de leitura. O layout, a navegação
e a composição dos componentes têm identidade própria.

A marca **Prumo** usa um símbolo inspirado no instrumento de alinhamento.
O mesmo [ícone](public/prumo.svg) aparece no login, na sidebar e na aba
do navegador.

## Tokens e tema

[design-tokens.css](src/app/design-tokens.css) é a fonte das variáveis de cor,
tipografia, espaço, raios, níveis de elevação, tamanhos, duração e sobreposição.
[tailwind.config.ts](tailwind.config.ts) publica esses tokens como utilitários.
As classes dos componentes descrevem a função visual, como
`bg-surface`, `text-primary-ink`, `border-divider` e `.field-control`.

| Papel | Claro | Escuro |
| --- | --- | --- |
| Marca | `#7C4DFF` | `#7C4DFF` |
| Hover da marca | `#6515DD` | `#9066FF` |
| Seleção | `#F0EBFF` | `#3C3159` |
| Fundo | `#EDF3FB` | `#1C1C1E` |
| Superfície | `#FFFFFF` | `#2C2C2E` |
| Superfície secundária | `#F5F7FB` | `#3A3A3C` |
| Superfície em hover | `#F1F4F9` | `#3A3A3C` |
| Menu lateral | `#FFFFFF` | `#2C2C2E` |
| Fundo dos campos | `#FFFFFF` | `#2C2C2E` |
| Borda | `#DFE5ED` | `#38383A` |
| Divisória | `#E8EDF3` | `#38383A` |
| Texto principal | `#333333` | `#FFFFFF` |
| Texto secundário | `#616161` | `#BEBEBE` |
| Texto auxiliar | `#757575` | `#9E9E9E` |
| Texto desabilitado | `#9E9E9E` | `#636366` |
| Overlay | Preto 45% | Preto 65% |

Use `action`, `action-hover` e `action-active` para botões com texto branco.
No escuro, o botão usa `#7C4DFF` e passa a `#6E40ED` no hover para
manter o contraste do texto branco. `#9066FF` é o hover da marca.
`primary-ink`, `muted-foreground` e `input` têm variações próprias para
contraste de texto, foco e delimitação dos campos. O texto auxiliar em
superfícies interativas usa `muted-foreground` (`#A6A6A6` no escuro).
As variáveis são canais
RGB para permitir utilitários Tailwind com opacidade.

| Papel financeiro | Marcador claro | Marcador escuro |
| --- | --- | --- |
| Saldo | Roxo da marca | `#42A5F5` |
| Receita | `#66BB6A` | `#66BB6A` |
| Despesa | `#EF5350` | `#EF5350` |
| Cartão de crédito | Roxo da marca | `#26A69A` |
| Sucesso | `#009688` | `#009688` |
| Transferência e informação | `#42A5F5` | `#42A5F5` |
| Pendência | `#FFA500` | `#FFB74D` |
| Favorito | `#FFBB33` | `#FFD166` |
| Premium | `#FFC000` | `#FFD54F` |

Use o marcador com opacidade baixa no fundo e o token de texto da mesma
família no primeiro plano, por exemplo `bg-income-mark/15 text-income`.
`StatusBadge` e `Notice` já combinam texto, ícone, fundo e borda. As cores
salvas pelo usuário permanecem nos gráficos e identificadores. A paleta
complementar em `--chart-1` a `--chart-10` inclui as dez cores de categorias.
O único hexadecimal em TypeScript é o padrão de marca enviado aos controles
nativos de cor para novos registros.

**Claro, Escuro e Sistema** são gerenciados pelo `AppearanceProvider`,
usando `next-themes`. O seletor está no perfil e na tela de login. A
preferência é local ao navegador, restaurada antes da hidratação, e
Sistema acompanha `prefers-color-scheme`. Modais e menus em portais herdam
os tokens da raiz.

## Tipografia, espaço e elevação

As duas famílias variáveis são servidas pelo aplicativo com
`font-display: swap`. Noto Sans é o padrão. Maven Pro é usada nos títulos
e cabeçalhos. Valores monetários, datas e indicadores usam números tabulares.

| Utilitário | Tamanho | Aplicação |
| --- | --- | --- |
| `text-display` | 32 px | Destaque editorial em Maven Pro |
| `text-page` | 28 px | Título da página, peso 600 |
| `text-section` | 20 px | Cabeçalhos de seção e modais |
| `text-card-title` | 16 px | Rótulos de cards, peso 500 |
| `text-value-lg`, `text-value` | 28 e 20 px | Indicadores, peso 600 |
| `text-body` | 14 px | Corpo e controles |
| `text-label` | 13 px | Rótulos de formulário |
| `text-caption`, `text-small` | 12 e 11 px | Legendas e rótulos compactos |

O espaço segue múltiplos de 4 px. Use 16 px no mobile, 24–32 px no desktop,
20–24 px nos cards de leitura e 16 px entre campos. Controles comuns medem
44 px, ações pequenas 32 px e grandes 48 px.

Use `rounded-control` para 10 px, `rounded-popover` para 12 px,
`rounded-card` para 15 px, `rounded-dialog` para 20 px e `rounded-action`
para cápsulas de 30 px. Badges usam `rounded-full`. A elevação usa
`shadow-card`, `shadow-popover` e `shadow-dialog`. No tema escuro a
separação da superfície também vem do contraste de fundo e borda.

Sidebar desktop entre 248 e 72 px, com tooltip para os itens recolhidos.
A navegação compacta usa a grade superior no mobile. Os breakpoints
canônicos estão no Tailwind, com tabela compacta abaixo de 640 px.
Use os níveis `z-header`, `z-overlay`, `z-dialog`, `z-popover` e
`z-tooltip` para manter a ordem das camadas. Confirmações usam
`z-confirm-overlay` e `z-confirm-dialog` para cobrir formulários já abertos.

## Componentes e estados

| Componente | Uso |
| --- | --- |
| `Button` | Primary padrão, secondary, outline, ghost, destructive e icon. `loading` desabilita e exibe indicador. |
| `Input`, `Label`, `Select` e `FinanceSelect` | Mesma altura, borda, fundo e foco. `required` indica obrigatoriedade e `aria-invalid` estiliza erros de campo. |
| `Card`, `FinancialSummaryCard`, `FinancialValue` | Superfícies, indicadores e valores compartilhados. |
| `ApplicationSidebar`, `PageHeader`, `AppearanceMenu`, `MonthSelector` | Navegação, ações, aparência e troca de período. |
| `StatusBadge`, `Notice`, `EmptyState`, `LoadingSkeleton` | Estados financeiros e feedback. Sucesso, alerta, informação e erro têm texto explícito. |
| `Dialog`, `EntryDialogFrame`, `useConfirmation` | Modais e confirmações com foco contido, retorno de foco e descartar por Esc quando disponível. |
| `.financial-table` | Cabeçalho discreto, valores alinhados à direita e linhas que viram blocos rotulados no mobile. |
| `Donut`, `.chart-bar`, `.chart-track`, `.chart-readout` | Dados com legenda, interação por teclado e adaptação ao tema. |

Use Lucide outline, com 16 px nos campos, 18 px nas ações, 20 px na
navegação e 40 px nos estados vazios. Ícones decorativos usam
`aria-hidden`. Ações só com ícone precisam de nome acessível e dica de
contexto. Mantenha o foco visível, contraste de texto e estado identificável
por rótulos. Os tempos padrão são 160 ms para interações, 220 ms para
diálogos, 240 ms para a sidebar e 400 ms para gráficos, com redução global
quando o sistema pede menos movimento.

### Exemplo

```tsx
<FinancialSummaryCard label="Receitas" value={receitasEmCentavos} icon={ArrowUpRight} tone="income">
  <p>Realizado no período</p>
</FinancialSummaryCard>

<Button type="submit" loading={saving}>Salvar</Button>
<StatusBadge status="pending" label="Pendente" />
```

Ao criar uma área nova, reutilize os componentes atuais e acrescente um
token somente quando houver um novo papel reutilizável. Dados do usuário,
como cor de cartão e proporção de gráfico, podem determinar valores
dinâmicos de apresentação. Lógicas financeiras e formatação decimal
permanecem nos módulos de domínio.

## Visualizações financeiras

A Visão geral e Relatórios reutilizam `FinancialSummaryCard`, `Card`, `Button`, `FinanceSelect`, `LoadingSkeleton`, `Notice` e o donut SVG. `ReportCharts` padroniza barras, área, rankings, distribuições e detalhes. Os eixos usam BRL compacto. Legendas e detalhes do ponto mostram rótulos e valores completos em BRL.

Use os tokens `--viz-income`, `--viz-expense`, `--viz-investment`, `--viz-wealth`, `--viz-secondary` e `--viz-neutral` para séries. Grade, eixo zero e superfícies herdam `--viz-grid`, `--viz-zero` e `--viz-surface`. As categorias conservam suas cores cadastradas. Os mesmos tokens funcionam nos dois temas.

Barras preservam a linha de zero para séries negativas. Rankings exibem o sinal do valor ao lado da barra. Os gráficos oferecem alvos com foco visível e texto acessível por ponto. O detalhe também muda pelo toque ou pelo ponteiro. A interface evita animação de entrada nos gráficos. Em telas menores, as seções são empilhadas e os rótulos alternados do eixo podem ser omitidos visualmente, mantendo os nomes completos no foco e nos detalhes.

## Formulários de lançamento

O fluxo começa pelo tipo de movimentação e dá destaque ao valor monetário. Descrição, categoria e origem aparecem antes da configuração da operação. Parcelas, repetição e liquidação usam superfícies suaves para agrupar os campos relacionados. Observações e opções facultativas ficam em uma expansão acessível por teclado. Os campos obrigatórios aparecem junto à condição que os exige.

- `FinancialEntryFrame` usa o diálogo Radix existente, com cabeçalho compacto, rolagem interna e ações fixadas ao final da área rolável. A superfície é centralizada no desktop e abre pela base em telas estreitas, com espaço para a área segura. Título, fechamento e confirmação de descarte respeitam a ordem de foco.
- `EntrySegment` usa opções nativas de rádio. Use setas para alternar dentro do grupo e Tab para avançar. O estado marcado usa superfície, borda e os tokens semânticos de texto.
- `EntryAmount` e `CurrencyInput` exibem o prefixo discreto, números tabulares e edição decimal em teclado numérico. Ao sair do campo, valores válidos recebem formatação brasileira sem arredondamento. Entradas inválidas permanecem disponíveis para correção e os serviços recebem o decimal original validado.
- `EntryPicker` apresenta ícones e contexto de categorias, contas e cartões. A partir de nove opções, abre uma busca que ignora acentos. No formulário global, contas mostram o saldo consultado e cartões mostram a fatura quando disponível.
- `EntryDraftProvider` mantém campos compatíveis no próprio diálogo durante a troca de tipo, origem ou frequência. Contas e categorias preservam o escopo correspondente, e valor total de compra e valor por parcela têm campos distintos para evitar reinterpretar um valor preenchido.
- A prévia de parcelas aparece sob demanda. O resumo com quantidade, total e valor unitário fica na seção de parcelamento. As ações contextualizadas bloqueiam nova submissão durante o processamento.

As transições de seleção e expansão usam 180 ms e são removidas quando o sistema solicita movimento reduzido. Os estilos reutilizam os raios, superfícies, cores de texto e estados do Prumo.

Os cadastros de metas, contas, carteiras, categorias, posições, avaliações e orçamentos usam a mesma estrutura de formulário. Notas opcionais usam campos multilinha e mantêm as quebras de linha ao serem exibidas.

## Mobile e PWA

Em telas menores que `lg`, a navegação principal fica fixa no rodapé, respeita `safe-area-inset-bottom` e oferece Início, Transações, Novo, Cartões e Mais. Mais expõe os módulos restantes. A tela offline informa a falta de conexão e o service worker mantém apenas arquivos públicos/estáticos. A marca de instalação usa o violeta Prumo `#7C4DFF`.

## Configurações

O menu do perfil abre Configurações. O tema usa `next-themes`, a preferência de ocultação usa `privacy-mode` e a instalação continua no controle PWA existente. Valores ocultos recebem tratamento visual sem mudar o dado financeiro.

A busca global usa atalho Ctrl+K/Command+K, dialog acessível e resultados agrupados por entidade, limitados por consulta. Os favoritos aparecem como chips roláveis e abrem o formulário global. A seleção em lote está restrita à página atual e a categoria em lote usa uma RPC atômica.

## Etapa 13

Abaixo de 1024 px, use apenas a barra inferior para navegação principal e mantenha espaço para a área segura. As abas de Transações são locais. Configurações usa seções expansíveis. Valores de apresentação usam a máscara de privacidade na formatação. Campos de edição precisam preservar o decimal enviado.
