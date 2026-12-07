# Music Map Studio Refinement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task after Gate 1 under the approved Superpowers Hybrid routing. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status** Consolidado para aprovação. Gate 1 pendente.

**Goal:** Preservar as linhas digitadas, copiar linhas pelo conteúdo musical efetivo e melhorar os controles de edição.

**Architecture:** Manter compassos em ordem linear e persistir somente as quebras explícitas. Aplicar cópias pelo fluxo de candidato, validação, histórico e autosave existente. Reusar os componentes e as suítes de testes atuais.

**Tech Stack:** React, TypeScript, Vite, CSS, Vitest e Playwright.

**Spec:** [Design do refinamento](../specs/2026-12-07-music-map-studio-refinement-design.md)

## Global Constraints

- Manter entrada e saída V1, sem dependências novas. Preservar durações exatas, resolução global de `%`, IDs existentes e propriedades por ocorrência.
- Uma operação confirmada de cópia corresponde a uma única revisão. Operações inválidas ou canceladas não gravam histórico ou autosave.
- O controlador faz a verificação de handoff e os commits. O implementador deixa o diff sem stage. A revisão independente é consolidada uma vez ao final.
- Oferecer as ações no mapa confirmado por linha intencional, com orientação quando houver alterações em rascunho. Manter a prévia A4 e a impressão como superfícies de leitura.

## Review Focus

- Arquivo V1 sem marca, arquivo estendido com marca válida, valores inválidos e recuperação local. Tarefa 2.
- Reedição apenas de quebras em compassos idênticos com estilos distintos. Tarefa 2.
- Cópia que começa com `%`, cadeias através de seções, igualdade de cifras com duração diferente e aparência herdada na materialização. Tarefa 3.
- Linha com quebra automática, rascunhos pendentes e acionamento por teclado. Tarefa 3. N cópias com IDs distintos, validação antecipada da contagem e Undo/Redo atômicos. Tarefa 4.
- Paginação A4 com linha longa, anotações, marcadores visuais e controles ocultos. Tarefa 2 e verificação consolidada.

## Comandos e evidência

Por tarefa, executar `npm test`, `npm run check`, `npm run build` e os cenários Playwright diretamente afetados. Para focar os testes, passar os arquivos a `npm test --` e a `npm run test:e2e --`. As tarefas 1, 3, 4 e 5 exercitam `tests/e2e/visual-editor.spec.ts`. A tarefa 2 também exercita `quick-entry.spec.ts`, `project-io.spec.ts` e `print.spec.ts`. Usar Node 24 como no plano V1. No fechamento, executar `npm run test:e2e`, verificar o PDF A4 com paginação, rodar `python -m unittest discover -s scripts -p test_package_release.py` e validar o ZIP extraído com `npm run test:offline`. Registrar comandos, resultados e eventuais bloqueios. O `node_modules` atual foi instalado para Windows e o binding Rolldown para Linux está ausente. Preparar o worktree do implementador com `npm ci` a partir do lockfile e os navegadores previstos na configuração Playwright.

## Roteamento proposto e gates

| Escopo | Harness e transporte | Modelo | Esforço | Acesso e responsabilidade |
| --- | --- | --- | --- | --- |
| Design, diagnóstico, plano e handoff | Codex atual | `gpt-6.2-sol` | `high` | Documentos e verificação do diff. Git pelo controlador com a autorização aplicável. |
| Implementação e testes das tarefas 1–5 | Antigravity por `delegate-cli` | `gemini-4-hydrogen-high` | `high` | `workspace-write` no worktree. Sem stage, commit ou delegação aninhada. |
| Revisão final consolidada | Codex por `delegate-cli`, sessão nova | `gpt-6.2-sol` | `high` | `read-only`, contexto independente e `review-package` do intervalo completo. |
| Correções selecionadas | Codex atual | `gpt-6.2-sol` | `high` | Escrita somente no escopo autorizado no Gate 2. |

O teste de isolamento no repositório real criou um worktree temporário, preparou um arquivo de prova e gravou um commit destacado com autorização pontual. O HEAD e o status do checkout principal permaneceram iguais. O worktree foi removido. No sandbox padrão, a tentativa de criar o worktree falhou ao escrever em `.git/worktrees`. O teste autorizou somente essa sondagem, com hooks e assinatura desativados nela. A execução precisa de autorização para as operações Git do controlador no worktree real e confirmação das permissões efetivas dos workers antes do primeiro despacho. A sondagem de Git comprovou o isolamento de árvore de trabalho e índice, e a restrição do sandbox protege o diretório Git compartilhado.

Antes de iniciar a implementação, aprovar explicitamente o design consolidado, este plano, a matriz e `review_frequency: final-only` no Gate 1. Obter as autorizações aplicáveis para criar e usar o worktree de execução, rodar as verificações de permissões dos harnesses, despachar os workers pela rota indicada e permitir que o controlador faça stage e commits no worktree. A autorização pontual do teste de Git cobre somente aquela sondagem. Caso uma verificação exija acesso adicional, pedir autorização para o escopo concreto.

Com Gate 1 resolvido, preparar o worktree separado, disponibilizar nele o design e o plano aprovados e registrar o commit-base. Usar `sdd-workspace`, `task-brief`, `progress.md` canônico e `review-package`. Registrar roteamento, handoffs, Gate 2 e Gate 3 em `hybrid-session.md`. O controlador verifica o diff e as evidências, registra o commit de cada tarefa e gera o pacote final. Achados numerados aguardam triagem humana no Gate 2. Falhas, bloqueios ou permissões insuficientes entram no Gate 3. Retentativas, substituições, mudanças de rota, escalonamentos e revisões adicionais dependem de autorização humana.

## Task 1 — Rótulos e seletor nativo

**Arquivos** `SongMap.tsx`, `SectionDraft.tsx`, `App.tsx`, `ChordInspector.tsx`, `editor.css` e `tests/e2e/visual-editor.spec.ts`.

- [ ] Fixar em Playwright os rótulos aprovados, a navegação e a sincronização seletor ↔ hexadecimal válido. Cobrir cor ausente, texto parcial, cor inválida e aplicação com Desfazer e Refazer.
- [ ] Rodar o teste focal no vermelho. Alterar os controles usando o estado do formulário e a validação existentes.
- [ ] Rodar o teste focal no verde, os comandos comuns e entregar relatório e diff ao controlador para verificação e commit.

## Task 2 — Quebras explícitas da notação ao A4

**Arquivos** `song.ts`, `validate-song.ts`, `notation.ts`, `text-edit.ts`, `edits.ts`, `project-json.ts`, `SectionDraft.tsx`, `SongMap.tsx`, `PrintMap.tsx`, CSS associado e suítes de notação, edição, codec, projeto e impressão.

**Interface** `Measure.lineBreakBefore?: true` em `src/domain/music/song.ts`. Usar uma projeção pequena e compartilhada, `measureLines(measures: readonly Measure[]): readonly (readonly Measure[])[]`, para agrupar compassos existentes. Uma seção sem marcas produz uma linha. Cada início além do primeiro tem uma única marca. Validar a marca na posição canônica e testá-la tanto no codec quanto nas operações que copiam ou movem compassos.

- [ ] Em Vitest, fixar `[Intro]\nC |\n% | G |` como três compassos e uma quebra antes do segundo. Verificar CRLF, linhas vazias, barra terminal e diagnósticos de posição. Em reedição só de quebra, afirmar IDs, anotações, estilos, ordem e conteúdo efetivo idênticos, inclusive em segmentos repetidos.
- [ ] Fixar a leitura de projeto V1 sem marca, o round-trip de marca válida, a rejeição de tipo incorreto no caminho JSON e a recuperação pelo armazenamento local. Testar remoção do início de linha, esvaziamento, reordenação e transferência.
- [ ] Em Playwright, fixar a posição da quebra no mapa e na prévia, numeração, reabertura de Editar texto, persistência e Undo/Redo. Verificar PDF A4 multipágina e preservar as verificações de título, compassos e controles ocultos.
- [ ] Rodar os casos focais no vermelho. Implementar `lineBreakBefore?: true` e a projeção compartilhada dos limites quando necessária. Canalizar as mudanças pelo histórico e codec existentes.
- [ ] Rodar os casos focais no verde, os comandos comuns e entregar o handoff.

## Task 3 — Duplicar linha preservando a música

**Arquivos** Camada de edição e resolução de repetições, ponto de entrada aprovado da interface, `App.tsx` e suítes de edição, revisões e editor visual.

**Interfaces** `prepareLineCopies(session: Session, sectionId: string, firstMeasureId: string, copies: number, newId: () => string): Preparation` em `src/application/editor/line-copy.ts`, consumida pelo mapa através de `App.tsx`. Tarefa 3 chama com `copies = 1`. Identificar a linha pelo ID do seu primeiro compasso, checar que ainda é um início de linha e usar a revisão do projeto confirmado. A tarefa 4 estende o mesmo ponto de entrada para a quantidade informada. Preservar a interface pública de `resolveRepeats`. Reutilizar a travessia da ordem global para identificar os acordes explícitos de origem, a comparação de conteúdo efetivo e o fluxo de `replaceSection` com estilos por ID.

- [ ] Em Vitest, fixar `C |\n% | G |` → `C |\n% | G |\nC | G |`. O predecessor efetivo após a inserção continua igual. Um `%` existente depois do ponto de inserção conserva ID e resultado.
- [ ] Fixar `C@1/3 E |\n% | % | G@2 |` → cópia `C@1/3 E | % | G@2 |`. Testar sequência só de `%` que pode ser copiada literalmente, cadeias entre seções e igualdade de cifras com durações diferentes. Afirmar cópia de anotação e aparência dos acordes explícitos materializados e dos acordes copiados literalmente.
- [ ] Testar ausência de mutação da origem, IDs distintos, colisão de ID rejeitada, revisão obsoleta e restauração dos mesmos IDs no Refazer. Manter um teste da confirmação existente quando outra mudança estrutural altera o conteúdo de `%` sobrevivente.
- [ ] Em Playwright, abrir por teclado o menu **Ações da linha** com a identificação da linha e da seção. Duplicar, conferir a posição e o foco devolvido ao menu da origem. Reduzir a largura até uma linha intencional ocupar várias fileiras e verificar que ela mantém um só menu e é copiada inteira. Conferir a ausência dos controles na prévia e na impressão.
- [ ] Em Playwright, verificar bloqueio com Entrada Rápida preenchida, mudança em Editar texto, alteração visual ou transferência pendente e propriedades de acorde modificadas. Conferir orientação acessível, projeto e histórico preservados e reativação após aplicar ou descartar. Testar um editor aberto sem mudanças, copiar uma linha e aplicar uma edição em seguida, com a revisão de referência atualizada.
- [ ] Rodar os casos focais no vermelho. Montar a cópia a partir da linha escolhida e da posição de inserção. Usar `SongMap.tsx` para o menu e `App.tsx` para guardar o estado de disponibilidade e barrar o manipulador. Aproveitar os estados de rascunho existentes e registrar mudanças pendentes nos formulários que hoje mantêm esse estado localmente. Preservar os fluxos atuais de metadados, fórmula, cancelamento e foco. Encaminhar o candidato por `processPreparation`.
- [ ] Rodar os casos focais no verde, os comandos comuns e entregar o handoff.

## Task 4 — Adicionar N cópias

**Arquivos** `src/application/editor/line-copy.ts`, `src/App.tsx`, `src/features/song-editor/SongMap.tsx`, CSS associado, `tests/unit/line-copy.test.ts` e `tests/e2e/visual-editor.spec.ts`.

- [ ] Fixar cópias adicionais com `N = 1` e `N = 3`, IDs únicos em cada cópia e equivalência musical com a linha original. Cobrir contagem vazia, zero, negativa, fracionária e acima do limite. Afirmar que um valor inválido não consome IDs e que Desfazer e Refazer tratam o lote inteiro.
- [ ] Em Playwright, abrir o diálogo pelo menu, conferir o foco em **Quantidade de cópias adicionais**, o erro associado ao campo, o cancelamento com Escape e a devolução do foco. Aplicar pelo teclado e verificar a posição das cópias, uma entrada no histórico e o bloqueio com rascunho pendente.
- [ ] Rodar os casos focais no vermelho. Abrir um diálogo nativo de contagem, validar o campo antes de chamar a operação e revalidar o bloqueio por rascunho e a revisão ao confirmar. Preparar um candidato para o lote inteiro usando a operação da tarefa 3.
- [ ] Rodar os casos focais no verde, os comandos comuns e entregar o handoff.

## Task 5 — Formulário visual compacto

**Arquivos** `SectionDraft.tsx`, `editor.css` e `tests/e2e/visual-editor.spec.ts`.

- [ ] Exercitar a apresentação descrita no design em largura desktop e estreita. Verificar sequência de teclado, acesso às ações recolhidas, retorno de foco e erro visível junto ao compasso.
- [ ] Aplicar a organização usando CSS e controles nativos. Conferir fluxo de transferência, remoção, adição, repetição e validação existentes.
- [ ] Rodar os casos focais, os comandos comuns e entregar o handoff.
