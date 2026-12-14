# Plano de implementação da compactação de linhas repetidas

> As etapas abaixo preservam o roteiro aprovado no Gate 1, com `superpowers:subagent-driven-development` e Superpowers Hybrid. A seção de encerramento registra a execução e as verificações observadas.

**Estado** Gate 2 aprovado e encerrado por decisão humana em 14 de dezembro de 2026. A validação integrada e a preparação do merge aguardam autorização.

**Objetivo** Exibir execuções consecutivas da mesma linha como `×N` na prévia e na impressão A4.

**Arquitetura** Uma projeção pura produz grupos de linhas por seção. `PrintMap` renderiza os grupos e o modo expandido a partir da mesma projeção. A preferência pertence à interface.

**Tecnologias** React, TypeScript, Vite, Vitest, Playwright e PDF do Chromium.

**Design aprovado** [Compactação de linhas repetidas](../specs/2026-12-14-music-map-studio-line-compaction-design.md).

**Base** `023712d80414427a907dcbc465434f971630bdb6`.

## Escopo e preparação

- Manter JSON v1, ocorrências, IDs, quebras explícitas, histórico e autosave. Usar a sequência expandida no mapa editável, na Entrada Rápida e no editor textual. Referências entre seções ficam fora do escopo.
- Compactar grupos máximos adjacentes na mesma seção, com equivalência musical e de apresentação. O marcador textual ancorado no início comunica o total e tem descrição acessível. Linhas isoladas aparecem sem marcador.
- A proposta inicial previa uma worktree em `/tmp/music-map-studio-line-compaction`. A implementação e as revisões ocorreram em `feature/line-compaction`, na worktree `/home/andropov/projects/music-map-studio-line-compaction`, a partir da base acima.
- Antes de despachar tarefas, verificar modelo e esforço efetivos e isolamento de cada rota em sondagem descartável. Aceitar evidência estruturada do harness ou da sessão para modelo, esforço e sandbox. Um argumento repassado, a autodeclaração do agente e `observed_model: null` são insuficientes. Confirmar leitura e escrita na área de trabalho do implementador, proteção dos metadados Git e bloqueio de escrita pelo auditor. Manter evidência, logs e configuração efetiva no handoff. Interromper no Gate 3 em caso de falha ou denegação imprevista.

## Etapa 1 — Projetar grupos (F1, F3, F4)

**Arquivos** Criar `src/features/printing/print-lines.ts` e `tests/unit/print-lines.test.ts`.

**Interface** `projectPrintLines(project: Project, options: { showAllLines: boolean })` devolve uma lista ordenada de entradas com `section: Section` e `groups`. Cada grupo contém `measures: readonly Measure[]`, `repeatCount: number`, `firstMeasureNumber: number` e `lastMeasureNumber: number`, conforme o design.

- [ ] Escrever os casos RED antes da projeção. Quatro linhas `D | A/E | G | % |` formam grupo com contagem 4 e intervalo 1–16. A linha seguinte começa em 17, inclusive se começar com `%` resolvido como G. A próxima seção começa em 1. Exercitar linha isolada, grupos separados, seções com o mesmo nome, quebra visual sem quebra explícita e modo expandido.
- [ ] Cobrir o caso adversarial anterior ao agrupamento. Após `C | % |` em Intro, as duas linhas `% | % | G |` em Verso resolvem para `C, C, G` e `G, G, G` e ficam separadas. As duas linhas `% |` seguintes agrupam com contagem 2. Cobrir cifra explícita versus `%` com o mesmo som e cadeias inteiramente equivalentes.
- [ ] Cobrir duração ausente, `C@1` versus `C@2`, dois parciais iguais e `C@1 D@1 |` versus `C@1 | D@1 |`. Distinguir notas, cores, negrito e sublinhado antes de aplicar opções de impressão. Testar as normalizações do design e independência de monocromia e durações ocultas.
- [ ] Rodar `npm test -- tests/unit/print-lines.test.ts` e registrar a falha esperada. Implementar a projeção com `measureLines` e o resolvedor global de `%`. Reexecutar para GREEN. Verificar que expandir os representantes reproduz a sequência efetiva original e que a codificação JSON v1 e os IDs ficam intactos. O controlador confere a mudança contra o design.

## Etapa 2 — Renderizar e paginar os grupos (F2, F3)

**Arquivos** Modificar `src/features/printing/PrintMap.tsx`, `src/features/printing/print.css` e `tests/e2e/print.spec.ts`. Reusar `tests/e2e/pdf-text.ts` para obter posição e página do texto.

**Interface** `PrintMap` consome `projectPrintLines` e recebe `showAllLines` como booleano, com prévia compacta como padrão enquanto a etapa 3 conecta o controle.

- [ ] Escrever os casos RED para marcador selecionável `×4`, total e intervalo acessíveis, compasso 17 após o grupo, reinício por seção e ausência de `×1`. Cobrir primeira cifra e primeiro `%` como âncoras.
- [ ] No PDF, criar um caso com pouco espaço no fim da página, uma linha explícita que dobra de fileira ou atravessa páginas e um primeiro compasso com anotação maior que a folha. Conferir marcador único e adjacente ao início na mesma página, conteúdo completo na ordem, cabeçalho junto ao início quando couber e continuação sem marcador duplicado. Cobrir retrato e paisagem com margens normais e estreitas.
- [ ] Rodar `npm run test:e2e -- tests/e2e/print.spec.ts` e registrar a falha esperada. Renderizar o intervalo original e ancorar somente o marcador e o início do evento. Preservar a fragmentação do compasso alto. Reexecutar para GREEN, verificando prévia nos três projetos de navegador e PDF no Chromium.

## Etapa 3 — Integrar visualização expandida (F5)

**Arquivos** Modificar `src/App.tsx`, `src/features/print-preview/PrintPreview.tsx`, `tests/e2e/print.spec.ts` e `tests/e2e/project-io.spec.ts`.

**Interface** `PrintPreview` recebe `showAllLines: boolean` e `onShowAllLinesChange: (value: boolean) => void`, e repassa a escolha a `PrintMap`. O estado é inicializado em `App` e reiniciado no caminho de instalação de sessão.

- [ ] Escrever os casos RED para ativar **Mostrar todas as linhas** por teclado, manter foco e estado acessível e ver o mesmo modo no botão **Imprimir** e na impressão nativa. Verificar que o modo expandido remove marcadores e recupera todas as linhas na ordem. O botão pode ser observado sem abrir o diálogo do sistema, e a saída deve ser conferida em mídia de impressão e PDF.
- [ ] Testar voltar ao editor e reabrir, recarregar, criar projeto novo, reimportar o mesmo projeto e cancelar ou falhar na importação. Comparar JSON exportado, valor de autosave e comportamento de Desfazer/Refazer antes e depois de alternar.
- [ ] Editar a segunda ocorrência do exemplo de quatro linhas. A projeção vira 1 + 1 + 2. Confirmar mapa e texto expandidos, Desfazer com grupo 4 e Refazer com a divisão restaurada.
- [ ] Rodar `npm run test:e2e -- tests/e2e/print.spec.ts tests/e2e/project-io.spec.ts` e registrar a falha esperada. Conectar o checkbox e o reset por instalação de sessão. Reexecutar para GREEN e rodar `npm run check`, `npm test`, `npm run build` e `npm run test:e2e`. Registrar como pendente qualquer verificação de leitor de tela que não tenha sido executada de fato.

## Orquestração e revisão

| Papel | Rota aprovada | Entrega |
|---|---|---|
| Controlador | Sessão Codex atual | Confere a base e as permissões, emite briefs, verifica diff e evidências, e assume operações Git quando autorizadas. |
| Implementador | Codex `gpt-6.2-sol`, `high`, `workspace-write`, via `delegate-cli` | Trabalha por etapa com TDD. Entrega os arquivos modificados e o relatório com comandos, saídas esperadas e observadas e status. Deixa alterações sem stage ou commit. |
| Auditor | Codex `gpt-6.3-astra`, `high`, `read-only`, via `delegate-cli` | Revisa o intervalo completo, tenta refutar F1–F5 e devolve achados numerados por gravidade, com arquivo, linha, contraexemplo e evidência. |

**Frequência aprovada** `final-only`. O controlador verifica cada etapa antes de registrar sua conclusão. Usar `task-brief`, o relatório de tarefa e `review-package` no intervalo final autorizado. Manter `progress.md` canônico e registrar rotas verificadas, BASE, handoffs, Gate 2 e Gate 3 em `hybrid-session.md`. Antes de cada despacho, tornar visíveis escopo, harness, modelo, esforço, acesso verificado e transporte. Os prompts proíbem delegação aninhada e invocação de `delegate-cli`, `codex` ou `agy` pelo agente.

Na auditoria, priorizar perda de contexto de `%`, comparação dependente das opções de impressão, desvio de numeração, marcador órfão em compasso fragmentável e gravação indevida da preferência. Comparar também o histórico e o JSON com a base. O Gate 2 exige decisão humana sobre os achados, e qualquer falha da rota ou do worker entra no Gate 3. As limitações de PDF fora do Chromium e de leitor de tela sem ensaio real devem constar no relatório de verificação.

## Encerramento do Gate 2

A implementação seguiu três etapas. `9ca5382` acrescentou a projeção de linhas equivalentes por seção. `dd1eb48` conectou a projeção à prévia e à impressão A4. `d5f1c08` integrou **Mostrar todas as linhas** como preferência de interface. A verificação da funcionalidade cobriu equivalência musical e de apresentação, numeração original, paginação, alternância e preservação do JSON v1.

Os identificadores abaixo são os achados das auditorias, distintos dos identificadores de requisitos usados no roteiro original.

| Achado | Situação no encerramento | Resultado |
|---|---|---|
| F1 | Resolvido | A ancoragem passou a segmentar o conteúdo original e a ignorar prefixos sem conteúdo visível, inclusive U+200B e U+2800 antes de uma quebra, mantendo `×N` junto à primeira cifra visível ou ao primeiro `%`. Correções em `5ee8b30` e `a0f2523`. |
| F2 | Resolvido | O contêiner da cifra com marcador acomoda o início indivisível. As regressões de 72 pt verificam a separação da cifra adjacente em retrato e paisagem, incluindo marcador de dois dígitos. Correção em `5ee8b30`. |
| F3 | Resolvido | O cenário de PDF passou a verificar o espaço disponível após o último compasso da página anterior. Os quatro cenários de orientação e margem exercitam a ancoragem e a fragmentação junto ao limite da página. Evidência reforçada em `5ee8b30`. |
| F4 | Adiado por decisão humana | A otimização das comparações repetidas das sequências efetivas em cadeias de `%` fica para uma etapa futura. |
| F5 | Resolvido no ambiente verificado | O fallback local seleciona um glifo circular válido para U+20DD no PDF do Chromium, com preservação do texto Unicode. Correção em `a0f2523`. |
| F6 | Resolvido | O espaçamento lateral do grafema inicial compacto com U+20DD separa o contorno do dígito do marcador e da cifra adjacente. Correção em `805e70d`, com parecer independente favorável ao encerramento e sem regressão funcional ou bloqueante identificado. |

A revisão final foi incremental, de `a0f2523` a `805e70d`. No caso do auditor a 14 pt, com três linhas de `" \u20DDC"` formando um grupo `×3`, o mesmo teste geométrico falhou no RED e passou no GREEN. As folgas horizontais entre contornos passaram de −2,152 px a +7,176 px entre o `3` e o círculo, e de −6,086 px a +3,242 px entre o círculo e o `C`. O auditor recalculou as medidas nos PDFs existentes e confirmou `ActualText FEFF002020DD` em ambos.

A validação da correção passou em `npm run check`, `npm test` (265 testes) e `npm run build`. Na regressão de impressão, passaram 23 casos no Chromium e 15 no Firefox, com oito casos de PDF exclusivos do Chromium pulados no Firefox. Os 23 casos do WebKit ficaram bloqueados na inicialização por dependências do sistema. As demais [pendências não bloqueantes](../specs/2026-12-14-music-map-studio-line-compaction-design.md#pendências-não-bloqueantes) constam do design.

A revisão independente final concluiu via Superpowers Hybrid, com o adaptador `delegate-cli` e o processo Codex iniciado com `gpt-6.3-astra`, esforço `high` e sandbox `read-only`. A rota e esses parâmetros de execução foram confirmados. O adaptador retornou `observed_model: null`, de modo que o modelo efetivamente servido ficou sem confirmação independente.

A aprovação humana encerrou o Gate 2 com `feature/line-compaction` em `805e70d` e `main` em `023712d`. A etapa seguinte depende de autorização para a validação integrada e a preparação do merge.
