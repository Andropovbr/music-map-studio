# Music Map Studio V1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar um editor web offline de mapas de acordes com entrada rápida, personalização por ocorrência, histórico, intercâmbio JSON e impressão A4.

**Architecture:** Domínios puros modelam música, apresentação e notação. A aplicação valida estados candidatos e confirma versões completas e imutáveis. Adaptadores independentes cuidam do armazenamento, da interface React, da impressão nativa e do pacote estático.

**Tech Stack:** React, TypeScript, Vite, CSS, Vitest, Playwright e Python 3 para empacotamento e execução HTTP local.

**Spec:** [Design aprovado da V1](../specs/2026-12-05-music-map-studio-v1-design.md)

**Status:** Plano para revisão. A autorização para executar as tarefas é posterior à aprovação deste plano.

## Global Constraints

- Projeto inicial em `4/4`, com zero seções. Denominadores aceitos `1`, `2`, `4`, `8`, `16` e `32`. Seções e compassos vazios são permitidos em rascunhos.
- Durações explícitas em unidades do denominador, como frações positivas reduzidas. Usar inteiros seguros para persistir, `bigint` nos cálculos exatos e omitir durações indefinidas no JSON.
- `%` ocupa sozinho o compasso, segue a ordem global e repete conteúdo musical efetivo. Confirmar alterações estruturais com impacto semântico e preservar IDs quando a identidade for inequívoca.
- Projeto JSON `schemaVersion: 1` com `song`, `presentation` e `printSettings`. Edições confirmadas são atômicas. Histórico em memória limitado a 50 operações por sessão. A importação confirmada inicia outra sessão.
- Anotações ficam nas ocorrências musicais. Cor, negrito e sublinhado ficam na apresentação. O salvamento automático é auxiliar e pode falhar sem interromper a edição.
- React, TypeScript, Vite e CSS convencional ou CSS Modules. Vitest para unidades e Playwright para integração. Manter dependências de execução restritas à interface React e seus requisitos.
- A4 nativo, retrato ou paisagem, margens normal ou estreita e texto selecionável no PDF. A paginação cabe ao navegador.
- Mesmo ZIP estático em Windows, Linux e macOS. Recursos locais, com HTTP em `http://127.0.0.1:8765/` como fluxo documentado e suporte offline após a preparação do computador.

## Review Focus

- Confirmação aberta enquanto a versão ativa muda. A confirmação antiga deve ser recusada, inclusive se Desfazer recolocar o mesmo conteúdo. Tarefa 06.
- Trecho com cifras repetidas ao lado de compassos personalizados. Uma substituição ambígua deve preservar os IDs e as personalizações fora da região afetada. Tarefa 07.
- Texto de anotação que parece um literal JSON, como `"numerator": 1.5`. A verificação dos literais deve incidir apenas nos campos estruturados. Tarefa 08.
- Acesso ao próprio `window.localStorage` lança exceção após uma importação ou edição válida. O estado em memória e Desfazer/Refazer devem continuar disponíveis. Tarefa 09.
- Título de seção perto de uma quebra de página, com o primeiro compasso e uma anotação longa. O PDF deve manter o título e o primeiro compasso juntos. Tarefa 13.

## Mapa de arquivos

| Área | Arquivos e responsabilidade |
| --- | --- |
| Ferramentas | `package.json`, `package-lock.json`, `tsconfig.json` e `.gitignore` sustentam a verificação desde o domínio. `vite.config.ts`, `index.html` e `playwright.config.ts` entram com a primeira fatia web. |
| Música | `src/domain/music/duration.ts` trata aritmética. `song.ts` contém o modelo. `validate-song.ts` concentra invariantes. `repeats.ts` resolve conteúdo efetivo. `diagnostics.ts` guarda o contrato dos resultados. |
| Apresentação e notação | `src/domain/presentation/presentation.ts` valida estilos e impressão. `src/domain/notation/notation.ts` converte rascunhos de texto. |
| Aplicação | `src/application/document/project.ts` reúne os domínios. Em `src/application/editor/`, `edits.ts` prepara os dados de uma operação, `revisions.ts` cuida da validação final, das confirmações e do histórico, `text-edit.ts` resolve a identidade dos trechos e `session-io.ts` coordena abertura e salvamento. |
| Persistência | `src/infrastructure/persistence/project-json.ts` lê e grava a versão 1. `local-autosave.ts` adapta o armazenamento do navegador. |
| Interface | `src/main.tsx` e `src/App.tsx` compõem a interface. `src/features/song-editor/` contém mapa, entrada rápida e rascunho visual. `src/features/chord-inspector/` contém o painel de ocorrência. |
| Impressão | `src/features/print-preview/PrintPreview.tsx` e `src/features/printing/` compartilham uma representação de leitura com regras A4. |
| Testes e distribuição | `tests/fixtures/`, `tests/unit/` e `tests/e2e/` cobrem os contratos. `scripts/package_release.py`, seu teste e `playwright.offline.config.ts` verificam a distribuição. Os detalhes de execução ficam no `README.md`. |

## Roteiro e comandos comuns

| Fase | Tarefas | Checkpoint |
| --- | --- | --- |
| A. Domínios | 01–03 | Frações, invariantes, repetições e isolamento de apresentação testados sem navegador. |
| B. Notação e aplicação | 04–07 | Texto, validação de operações, comparação de `%`, IDs e histórico testados juntos. |
| C. Persistência | 08–09 | JSON exato, troca de sessão e falhas de salvamento verificadas sem navegador. |
| D. Editor web | 10–12 | Fluxo `Always` no navegador, edição de ocorrência, Undo/Redo e reabertura JSON. |
| E. Saída e entrega | 13–14 | PDF A4 conferido e ZIP extraído executado por HTTP local com rede externa indisponível. |

Na execução autorizada, usar Node 24 para desenvolvimento e registrar as versões efetivamente resolvidas no lockfile. `npm test` roda `vitest run`, `npm run check` roda `tsc --noEmit` e `npm run test:e2e` roda `playwright test`. O build web passa a integrar os checkpoints na tarefa 10. Rodar o teste focal no vermelho e no verde. Antes de concluir cada tarefa, rodar também `npm test` e `npm run check`, e `npm run build` a partir da tarefa 10. Todos devem sair com código zero ao fim da tarefa.

O workspace atual tem documentação e ainda está fora de um checkout Git. As etapas de commit abaixo se aplicam ao checkout de execução quando disponível. Conferir `git status --short`, preparar apenas os caminhos da tarefa com `git add -- <arquivos da tarefa>` e usar a mensagem indicada. Os comandos podem ser executados no PowerShell ou em um shell POSIX. [Requisitos do Vite](https://vite.dev/guide/#scaffolding-your-first-vite-project)

---

## Fase A — Domínios

### Task 01: Frações exatas e base de verificação TypeScript

**Files:** Criar `.gitignore`, `package.json`, `package-lock.json`, `tsconfig.json`, `src/domain/music/duration.ts` e `tests/unit/duration.test.ts`.

**Interfaces:** Produz `Duration = Readonly<{numerator: number; denominator: number}>`, `parseDuration(text: string): Duration | undefined`, `makeDuration(numerator: bigint, denominator: bigint): Duration | undefined`, `formatDuration(value: Duration): string`, `sumExceedsCapacity(values: readonly Duration[], capacity: number): boolean` e `scaleDuration(value: Duration, fromDenominator: number, toDenominator: number): Duration | undefined`. Um retorno indefinido de parse, construção ou escala sinaliza entrada inválida ou fora da faixa. O chamador distingue campo omitido de entrada inválida.

- [ ] **Preparar o runner.** Inicializar npm e instalar TypeScript, Vitest e os tipos Node necessários, com lockfile. Configurar TypeScript estrito com alvo que suporte `bigint`, incluir código e testes e ignorar saídas geradas em Git.
- [ ] **Escrever os testes.** `normaliza_decimais_e_fracoes`, `soma_exatamente_no_limite`, `rejeita_excesso_minimo` e `rejeita_valores_invalidos_ou_fora_da_faixa`.

```ts
expect(parseDuration('0.5')).toEqual(parseDuration('2/4'))
expect(sumExceedsCapacity([third, third, third], 1)).toBe(false)
expect(sumExceedsCapacity([one, parseDuration('1/9007199254740991')!], 1)).toBe(true)
expect(scaleDuration(third, 4, 8)).toEqual({ numerator: 2, denominator: 3 })
expect(parseDuration('9007199254740992')).toBeUndefined()
```

  Fixar também `0.1 + 0.2 = 3/10` com complemento `7/10` na capacidade 1, rejeitar `0`, `-1`, `1/0` e resultado reduzido fora da faixa. Verificar volta de `2/3` para `1/3`.
- [ ] **Vermelho.** `npm test -- tests/unit/duration.test.ts` falha pela ausência do módulo.
- [ ] **Implementação mínima.** Ler decimais pelos dígitos, reduzir pelo máximo divisor comum e fazer soma, comparação e escala com inteiros. Checar o limite seguro depois da redução. Formatar como inteiro ou fração reduzida.
- [ ] **Verde e refatoração.** Repetir o comando focal e os checks comuns. A suíte confirma igualdade e limites sem ponto flutuante.
- [ ] **Commit.** `git commit -m "feat: add exact musical durations"`.

### Task 02: Modelo musical, validador e resolução de repetições

**Files:** Criar `src/domain/music/song.ts`, `src/domain/music/diagnostics.ts`, `src/domain/music/validate-song.ts`, `src/domain/music/repeats.ts`, `tests/fixtures/song.ts` e `tests/unit/song.test.ts`.

**Interfaces:** Consome `Duration` e `sumExceedsCapacity`. Produz `SongDocument` (`id`, `title`, `artist?`, `key?`, `timeSignature`, `sections`), `Section`, `Measure`, `TimeSignature`, `ChordEvent` e `RepeatMeasureEvent` do design. Listas são somente leitura e a união de eventos usa `kind: 'chord' | 'repeat'`. `createSong(id: string): SongDocument`, `validateTimeSignature(signature: TimeSignature): readonly Diagnostic[]`, `validateSong(song: SongDocument): readonly Diagnostic[]`, `resolveRepeats(song: SongDocument): ReadonlyMap<string, readonly EffectiveChord[]>` e `sameEffectiveChords(left: readonly EffectiveChord[], right: readonly EffectiveChord[]): boolean`. O mapa usa o ID da repetição e `EffectiveChord` carrega símbolo e duração opcional. `Diagnostic` tem `code`, `message` e, quando aplicáveis, `sectionId`, `measureId`, `eventId`, `path`, `line` e `column`. `Result<T>` discrimina `{ok: true, value: T}` de `{ok: false, issues: readonly Diagnostic[]}`. Fixture `makeSong(rows: readonly (readonly (readonly EventInput[])[])[], timeSignature?: TimeSignature): SongDocument` recebe seções → compassos → eventos, gera IDs determinísticos e aceita símbolos, `'%'` ou `{ symbol: string; duration?: Duration; annotation?: string }`.

- [ ] **Escrever os testes.** `valida_estrutura_e_duracoes`, `lista_compassos_invalidos` e `resolve_repeticoes_na_ordem_global`.

```ts
expect(createSong('song').timeSignature).toEqual({ numerator: 4, denominator: 4 })
expect(validateSong(makeSong([[['A', 'D'], ['%']], [['%']]]))).toEqual([])
expect(validateSong(makeSong([[['%']]])).map(x => x.code)).toContain('repeat-without-predecessor')
expect(validateSong(makeSong([[[]]])).map(x => x.code)).toContain('empty-measure')
expect(validateSong(makeSong([[]])).map(x => x.code)).toContain('empty-section')
```

  Exercitar todos os denominadores permitidos, `3`, `64`, numerador inválido, ID duplicado, acorde com símbolo reservado `%`, repetição misturada, durações indefinidas, soma parcial válida e soma parcial excedente. Resolver dois `%` em seções distintas, comparar valores equivalentes e observar diferença entre explícito e indefinido. Conferir IDs nos diagnósticos.
- [ ] **Vermelho.** `npm test -- tests/unit/song.test.ts` falha pelos contratos ausentes.
- [ ] **Implementação mínima.** Validar todas as seções, compassos e eventos, preservando a ordem. Resolver repetições válidas em uma passagem, carregando a sequência efetiva. Excluir apresentação e anotações da comparação.
- [ ] **Verde e refatoração.** Repetir o comando focal e os checks comuns. Validador e resolução continuam funções puras.
- [ ] **Commit.** `git commit -m "feat: validate song structure and repeat semantics"`.

### Task 03: Projeto versionado e apresentação por ocorrência

**Files:** Criar `src/domain/presentation/presentation.ts`, `src/application/document/project.ts`, `tests/fixtures/project.ts` e `tests/unit/project.test.ts`.

**Interfaces:** Consome `SongDocument` e `validateSong`. Produz `ChordAppearance`, `SectionAppearance`, `Presentation`, `PrintSettings`, `defaultPrintSettings(): PrintSettings`, `validatePresentation(song: SongDocument, presentation: Presentation, printSettings: PrintSettings): readonly Diagnostic[]` e `pruneAppearance(song: SongDocument, presentation: Presentation): Presentation`. Usar mapas de aparência `chords` e `sections` por ID. Em `project.ts`, `Project` tem os quatro campos do design, `createProject(songId: string): Project` e `validateProject(project: Project): readonly Diagnostic[]`.

- [ ] **Escrever os testes.** `isola_estilo_por_id` altera uma ocorrência de `F`, mantém a outra e verifica as anotações em `song`. `preserva_musica_ao_ajustar_impressao` mantém `song` igual após fonte e cor de impressão mudarem. `rejeita_referencia_invalida` verifica ID inexistente, ID de repetição usado como acorde e tamanhos inválidos. `limpa_estilos_orfaos` verifica a remoção de seção ou acorde e a preservação dos demais estilos.

```ts
expect(pruneAppearance(songWithoutFirstF, presentation).chords).toEqual({
  [secondFId]: { color: '#ff0000' },
})
expect(projectWithChangedPrint.song).toEqual(project.song)
```

- [ ] **Vermelho.** `npm test -- tests/unit/project.test.ts` falha pelos contratos ausentes.
- [ ] **Implementação mínima.** Usar `ChordAppearance = {color?: string; bold?: boolean; underline?: boolean}` e `SectionAppearance = {color?: string; bold?: boolean}`, com cor em hexadecimal `#RRGGBB`. Validar referência pelo tipo de ocorrência. Para impressão, usar `paper: 'A4'`, `orientation: 'portrait' | 'landscape'`, `margins: 'normal' | 'narrow'`, `chordFontPt`, `sectionFontPt`, `annotationFontPt`, `showDurations: boolean` e `colorMode: 'color' | 'monochrome'`. Tamanhos são números positivos finitos. Fixar padrões A4, retrato, margem normal, 14/16/10 pt, durações ocultas e modo colorido. A validação de projeto agrega música e apresentação. Limpeza de estilos é uma função separada para operações de edição.
- [ ] **Verde e refatoração.** Repetir o comando focal e os checks comuns. Criar a fixture `projectWithSong(song: SongDocument): Project` a partir do projeto padrão.
- [ ] **Commit e checkpoint A.** `git commit -m "feat: separate project music and presentation"`. Conferir domínio, aritmética e validação integral com `npm test`.

## Fase B — Notação e aplicação

### Task 04: Parser e serialização de trechos

**Files:** Criar `src/domain/notation/notation.ts` e `tests/unit/notation.test.ts`.

**Interfaces:** Consome `parseDuration`, `formatDuration` e tipos musicais. Produz `NotationSection` com `name` e `measures`, cada compasso com eventos sem ID nem anotação, e `parseNotation(text: string): Result<readonly NotationSection[]>`, `formatNotation(sections: readonly Section[]): string`. Diagnósticos textuais usam linha e coluna iniciadas em 1.

- [ ] **Escrever os testes.** `le_cifras_duracoes_e_delimitador_final`, `localiza_erros_no_texto` e `preserva_estrutura_em_ida_e_volta`.

```ts
const result = parseNotation('[Intro]\r\nA@2 D/F#@1/3 F | % |')
expect(result.ok && result.value[0].measures).toHaveLength(2)
expect(parseNotation('[Intro]\nA || D |')).toMatchObject({ ok: false, issues: [{ line: 2, column: 4 }] })
```

  Fixar estrutura projetada com durações `2/1`, `1/3` e indefinida. Cobrir decimal `1.5`, várias seções, linhas vazias, cifras pedidas, `A@`, `A@-1`, `A@0`, `F@1/0`, `%@2`, mistura com `%` e texto sem seção. Fragmento iniciado em `%` deve passar pela sintaxe para avaliação no projeto. Cobrir `Cm(maj7)` sem aspas e ida e volta de cifras personalizadas com espaços, `|`, `@`, aspas, barras invertidas e quebras de linha, além de cabeçalhos `["nome JSON"]`. Exercitar duração após a aspa de fechamento, escapes inválidos, aspas incompletas, símbolos vazios e `%` entre aspas.
- [ ] **Vermelho.** `npm test -- tests/unit/notation.test.ts` falha pela ausência de parser e serializador.
- [ ] **Implementação mínima.** Ler linhas completas e tokens com posição. Validar cifras simples pelo léxico e ler cifras entre aspas com os escapes de string JSON. Separar a duração pelo `@` que fica fora das aspas e chamar o domínio para duração. Preservar símbolos citados conforme decodificados e rejeitar símbolos em branco ou reservados. Aceitar nomes de seção com a forma simples ou como string JSON imediatamente após `[`. O serializador prefere formas simples quando preservam o valor, usa aspas onde necessário e mantém a grafia exata da duração.
- [ ] **Verde e refatoração.** Repetir o comando focal e os checks comuns. A notação mantém o contexto semântico e IDs fora de seus contratos.
- [ ] **Commit.** `git commit -m "feat: parse and render quick chord notation"`.

### Task 05: Operações explícitas e candidatos compostos

**Files:** Criar `src/application/editor/edits.ts` e `tests/unit/edits.test.ts`.

**Interfaces:** Consome `Project`, `validateTimeSignature`, `scaleDuration` e `pruneAppearance`. Produz `buildCandidate(current: Project, edit: ProjectEdit): Result<Project>`. A união `ProjectEdit` usa `kind` com casos `metadata` ({title, artist?, key?}), `timeSignature` ({timeSignature}), `insertSection` ({index, section}), `replaceSection` ({sectionId, section, chordStyles?}), `removeSection` ({sectionId}), `moveSection` ({sectionId, toIndex}), `moveMeasure` ({measureId, toSectionId, toIndex}) e `print` ({settings}). `section` é um `Section` tipado que pode conter itens temporariamente vazios. `chordStyles` fornece atualizações por ID com `null` para remover.

- [ ] **Escrever os testes.** `monta_revisao_composta_sem_mutar_origem`, `move_preservando_ids_e_estilos`, `converte_formula_sem_perder_fracao`. Montar uma revisão com ordem e duração alteradas, confirmar a igualdade da origem com fixture congelada e testar mover compassos entre seções. Em `4/4 → 6/8 → 4/4`, verificar `1/3 → 2/3 → 1/3`, durações omitidas, conversões envolvendo `3/4` e `12/8` e troca só do numerador. Testar ID ausente, exclusão de órfãos e resultado racional fora da faixa.

```ts
expect(buildCandidate(project, { kind: 'timeSignature', timeSignature: { numerator: 4, denominator: 0 } }).ok).toBe(false)
expect(convertedChord.duration).toEqual({ numerator: 2, denominator: 3 })
expect(project).toEqual(before)
```

- [ ] **Vermelho.** `npm test -- tests/unit/edits.test.ts` falha pelo construtor ausente.
- [ ] **Implementação mínima.** Copiar os ramos alterados e preservar identidades existentes. Validar a nova fórmula antes de usá-la na conversão e mapear as durações explícitas na mudança de denominador. Operações compostas entregam um candidato único. A validação final que decide se o candidato pode entrar no estado confirmado pertence à tarefa 06.
- [ ] **Verde e refatoração.** Repetir o comando focal e os checks comuns. Mudança de fórmula ou revisão do trecho mantém o documento de origem intacto.
- [ ] **Commit.** `git commit -m "feat: build atomic project edit candidates"`.

### Task 06: Validação final, impactos de repetição e histórico

**Files:** Criar `src/application/editor/revisions.ts` e `tests/unit/revisions.test.ts`.

**Interfaces:** Consome `validateProject`, `resolveRepeats` e `sameEffectiveChords`. Produz `Session` com `current: Project`, `undo: readonly Project[]`, `redo: readonly Project[]` e `revision: symbol`. `createSession(project: Project): Session`, `prepareCandidate(session: Session, candidate: Project, options?: {textReplacement?: boolean; losses?: readonly ReplacementLoss[]}): Preparation`, `applyPrepared(session: Session, change: PreparedChange, confirmed: boolean): Result<Session>`, `undo(session: Session): Session` e `redo(session: Session): Session`. `Preparation` é `{kind: 'invalid'; issues: readonly Diagnostic[]} | {kind: 'unchanged'} | {kind: 'prepared'; change: PreparedChange}`. `PreparedChange` tem `baseRevision`, `candidate`, `losses` e `repeatImpacts`. Um `RepeatImpact` carrega ID, localização, conteúdo anterior e posterior. `ReplacementLoss` descreve a região e propriedades afetadas por ID.

- [ ] **Escrever os testes.** `valida_o_resultado_final` rejeita `3 u + 2 u` em `4/4` com acorde adicional indefinido e aceita a revisão composta final com `4 u`. `propaga_impactos_de_repeticao` remove `D` em `A | D | % | % |` e compara dois impactos de `D → A`. Inserir um compasso e reordenar seções também podem mudar o conteúdo efetivo. Verificar caso equivalente sem alerta e rejeição de `%` sem predecessor.

```ts
expect(prepareCandidate(session, session.current)).toEqual({ kind: 'unchanged' })
expect(undo(applied).current).toEqual(session.current)
expect(redo(undo(applied)).current).toEqual(applied.current)
expect(applyPrepared(undo(applied), previouslyPrepared, true).ok).toBe(false)
```

  Em `limita_e_invalida_historico`, aplicar 51 edições, conferir 50 versões de Desfazer, descartar Refazer após nova edição e verificar integridade dos IDs, anotações, estilos e ajustes. Testar confirmação pendente, rejeição e cancelamento preservando a sessão e comparação sem efeito para frações normalizadas e mapas com ordens de chaves diferentes. Cobrir mudança de fórmula com `%` sem falso alerta pela conversão da unidade.
- [ ] **Vermelho.** `npm test -- tests/unit/revisions.test.ts` falha pela ausência das transições.
- [ ] **Implementação mínima.** Validar o candidato inteiro antes de comparar repetições sobreviventes por ID. Verificar impactos quando a ordem ou presença de IDs de seções e compassos mudar ou quando `textReplacement` estiver ativo. Gerar token de revisão novo em cada transição aplicada, inclusive Desfazer e Refazer. Acionar a pilha somente em transição confirmada, verificar token na confirmação e manter limite de 50. Usar igualdade de conteúdo para excluir operações sem efeito.
- [ ] **Verde e refatoração.** Repetir o comando focal e os checks comuns. Um candidato inválido, inalterado ou cancelado deixa o estado confirmado intacto.
- [ ] **Commit.** `git commit -m "feat: validate and record atomic editor revisions"`.

### Task 07: Aplicação de trechos textuais com preservação de IDs

**Files:** Criar `src/application/editor/text-edit.ts` e `tests/unit/text-edit.test.ts`.

**Interfaces:** Consome `parseNotation`, `formatNotation`, `pruneAppearance`, `buildCandidate` e `prepareCandidate`. Produz `TextTarget = {kind: 'append'} | {kind: 'section'; sectionId: string}`, `prepareTextEdit(session: Session, target: TextTarget, text: string, newId: () => string): Preparation` e `sectionToEditText(project: Project, sectionId: string): Result<string>`. O alvo explícito de revisão é uma seção, e o texto de adição pode conter várias seções.

- [ ] **Escrever os testes.** `preserva_ancoras_e_propriedades` modifica texto numa seção, conserva IDs e estilos inequívocos, altera duração explícita e remove duração ao omitir o sufixo. `avisa_sobre_duplicatas_ambiguas` reduz `F F` com propriedades distintas a `F`, exige confirmação, atribui novos IDs à região ambígua e conserva um compasso personalizado imediatamente fora dela. Conferir que cancelar preserva tudo e um Desfazer recupera a versão anterior completa. `valida_fragmento_no_contexto` aceita `%` no início do fragmento quando há predecessor válido no mapa e atribui IDs novos ao adicionar.

```ts
expect(ambiguousChange.losses).not.toHaveLength(0)
expect(applyPrepared(session, ambiguousChange, false).ok).toBe(false)
expect(newProject.presentation.chords[untouchedChordId]).toEqual(oldStyle)
```

- [ ] **Vermelho.** `npm test -- tests/unit/text-edit.test.ts` falha pelas operações ausentes.
- [ ] **Implementação mínima.** Em adição, materializar IDs sem reconciliar. Em revisão, usar a seção explicitamente selecionada e reconhecer compassos ou eventos por conteúdo e âncoras inequívocas. Fixar primeiro os trechos idênticos, depois as correspondências únicas entre âncoras. Tratar duplicatas alteradas sem prova de identidade como ambíguas. Preservar estilo e anotação por ID, adotar as durações do texto, limpar estilos órfãos e passar `{textReplacement: true, losses}` à mesma confirmação dos impactos de `%`.
- [ ] **Verde e refatoração.** Repetir o comando focal e os checks comuns. Uma ida e volta textual idêntica é operação sem efeito, e a modificação de um trecho gera no máximo uma versão.
- [ ] **Commit e checkpoint B.** `git commit -m "feat: apply quick notation as atomic edits"`. Confirmar `npm test` com casos de duração, ambiguidade, repetição e Desfazer/Refazer.

## Fase C — Persistência

### Task 08: Codec JSON com validação dos literais originais

**Files:** Criar `src/infrastructure/persistence/project-json.ts` e `tests/unit/project-json.test.ts`.

**Interfaces:** Consome `Project`, `validateProject` e `makeDuration`. Produz `decodeProject(text: string): Result<Project>` e `encodeProject(project: Project): string`. As duas funções operam com texto, independentes de arquivos e armazenamento do navegador.

- [ ] **Escrever os testes.** `round_trip_v1_preserva_projeto` compara JSON reimportado com IDs, duração `1/3`, campo de duração omitido, anotações, estilos e impressão. `rejeita_schema_e_invariantes` cobre JSON malformado, versão futura, seção vazia, compasso vazio, ID duplicado, referência inválida e excesso localizado. `valida_literal_exato_no_campo_correto` rejeita `9007199254740990.1`, inteiros fora da faixa e strings numéricas em campos inteiros, e aceita o mesmo texto dentro de uma anotação sem tentar interpretá-lo. Verificar normalização de `2/4` para `1/2`.

```ts
expect(decodeProject(encodeProject(project))).toEqual({ ok: true, value: project })
expect(decodeProject(jsonWithRoundedLookingLiteral).ok).toBe(false)
expect(decodeProject(jsonWithLiteralInAnnotation).ok).toBe(true)
```

- [ ] **Vermelho.** `npm test -- tests/unit/project-json.test.ts` falha pelo codec ausente.
- [ ] **Implementação mínima.** Capturar os números e seus literais com o reviver nativo e `context.source`, isolados nesse adaptador. Em cada campo inteiro da fórmula e duração, validar o literal decimal original e o limite seguro antes de convertê-lo. Preservar strings de anotações. Validar o formato da versão 1 por campo e reaproveitar `validateProject`. Ausência de acesso ao literal deve produzir diagnóstico explícito, preservando a garantia de precisão. Centralizar o despacho da versão e serializar somente o projeto. [ECMAScript JSON.parse](https://tc39.es/ecma262/multipage/structured-data.html#sec-json.parse)
- [ ] **Verde e refatoração.** Repetir o comando focal e os checks comuns. Os diagnósticos identificam o campo, compasso ou versão inválidos.
- [ ] **Commit.** `git commit -m "feat: encode and validate versioned project JSON"`.

### Task 09: Recuperação, importação e salvamento não bloqueante

**Files:** Criar `src/application/editor/session-io.ts`, `src/infrastructure/persistence/local-autosave.ts` e `tests/unit/session-io.test.ts`.

**Interfaces:** Define na aplicação `ProjectCodec` com `decode(text): Result<Project>` e `encode(project): string` e `Autosave` com `read(): Result<Project | undefined>` e `write(project: Project): Result<void>`. Produz `restoreSession(fallback: Project, store: Autosave): SessionUpdate`, `prepareImport(session: Session, text: string, codec: ProjectCodec): Result<PreparedImport>`, `acceptImport(session: Session, prepared: PreparedImport, confirmed: boolean, store: Autosave): Result<SessionUpdate>`, `applyAndSave(session: Session, change: PreparedChange, confirmed: boolean, store: Autosave): Result<SessionUpdate>` e `travelAndSave(session: Session, direction: 'undo' | 'redo', store: Autosave): SessionUpdate`. `SessionUpdate` tem `session` e `storageIssue?`. `PreparedImport` tem projeto validado, revisão de origem e necessidade de confirmação. Adaptador `createLocalAutosave(getStorage: () => Pick<Storage, 'getItem' | 'setItem'>, codec: ProjectCodec): Autosave`, com chave `music-map-studio.project.v1`.

- [ ] **Escrever os testes.** `recupera_ou_oferece_projeto_novo` cobre cópia válida, ausente e ilegível. `importa_em_sessao_independente` cobre JSON válido, inválido, cancelado e sessão com as duas pilhas preenchidas. A cópia local deve mudar só após a instalação aceita. `falhas_de_storage_preservam_estado` simula exceções na aquisição do storage, leitura e gravação. Verificar edição, Undo, Redo, importação, aviso e exportação em memória. Uma operação sem efeito ou rejeitada não chama `write`.

```ts
expect(imported.session).toMatchObject({ current: importedProject, undo: [], redo: [] })
expect(afterWriteFailure.session.current).toEqual(editedProject)
expect(afterWriteFailure.storageIssue).toBeDefined()
expect(travelAndSave(afterWriteFailure.session, 'undo', failingStore).session.current).toEqual(before)
```

- [ ] **Vermelho.** `npm test -- tests/unit/session-io.test.ts` falha pela ausência do adaptador e da coordenação.
- [ ] **Implementação mínima.** Ler via codec, pedir confirmação para mapa com conteúdo, conferir revisão em confirmações e criar sessão com ambos os históricos vazios ao importar. As transições operam sobre a versão em memória e tentam o salvamento em seguida. Converter exceções de armazenamento em diagnóstico e preservar o resultado da operação.
- [ ] **Verde e refatoração.** Repetir o comando focal e os checks comuns. O contrato da aplicação pode ser exercitado com storage e codec injetados, sem depender de React.
- [ ] **Commit e checkpoint C.** `git commit -m "feat: recover and persist independent editor sessions"`. Executar `npm test -- tests/unit/project-json.test.ts tests/unit/session-io.test.ts` e a suíte integral.

## Fase D — Editor web

### Task 10: Primeira fatia web com criação pela entrada rápida

**Files:** Criar `index.html`, `vite.config.ts`, `src/main.tsx`, `src/App.tsx`, `src/features/song-editor/SongMap.tsx`, `src/features/song-editor/QuickEntry.tsx`, `src/features/song-editor/editor.css`, `playwright.config.ts` e `tests/e2e/quick-entry.spec.ts`. Modificar `package.json`, `package-lock.json` e `tsconfig.json`.

**Interfaces:** Consome `createProject`, `createSession`, `prepareTextEdit`, `applyPrepared` e operações de metadados. Produz `App(): ReactElement`, `SongMap(props: SongMapProps): ReactElement` e `QuickEntry(props: QuickEntryProps): ReactElement`. `SongMapProps` recebe `project: Project` e `onSelectChord?: (chordId: string) => void`. `QuickEntryProps` recebe `initialText: string`, `onApply: (text: string) => void` e `onCancel: () => void`. `App` recebe diagnósticos e confirmações das funções de aplicação.

- [ ] **Preparar o runner web.** Instalar React, React DOM, tipos, Vite com plugin React e Playwright com lockfile. Configurar `npm run dev`, `npm run build` e `npm run test:e2e`. Servir o HTML inicial antes do teste vermelho. A configuração Playwright sobe o Vite no loopback e oferece projetos `chromium`, `firefox` e `webkit`. Provisionar com `npx playwright install chromium firefox webkit`.
- [ ] **Escrever o teste.** `cria_Always_com_entrada_rapida` preenche o título, aplica `[Intro]\nA | D | F | % |\n[Verso]\nA@2 D@1/2 F |\n[Refrão]\nD/F# |` e observa as três seções, quatro compassos da Intro e a ocorrência com duração indefinida. Ao submeter `A || D |`, verificar diagnóstico, rascunho editável e mapa confirmado intacto. Rodar também no browser uma checagem de `context.source` com literal fracionário preservado.

```ts
await expect(page.getByRole('textbox', { name: 'Título' })).toHaveValue('Always')
await expect(page.getByRole('heading', { name: 'Verso' })).toBeVisible()
await expect(intro.getByText('%', { exact: true })).toHaveCount(1)
```

  Tratar `%` como conteúdo do mapa. Conferir sua presença como texto no compasso da Intro, com nome acessível que o identifica como repetição.
- [ ] **Vermelho.** `npm run test:e2e -- tests/e2e/quick-entry.spec.ts --project=chromium` acusa ausência da tela ou dos controles. Confirmar que o servidor de teste inicia.
- [ ] **Implementação mínima.** Montar o editor compacto e compor metadados, entrada rápida, confirmação e mapa. Usar rótulos acessíveis em português, controlar foco de mensagens e manter campos incompletos locais. Renderizar o mapa com barras e quebra entre compassos. A interface prepara e confirma operações por meio da aplicação. [Servidor de testes do Playwright](https://playwright.dev/docs/test-webserver)
- [ ] **Verde e refatoração.** Repetir o comando focal para os três projetos e os checks comuns, incluindo `npm run build`. Conferir o mapa em uma viewport estreita.
- [ ] **Commit.** `git commit -m "feat: build the quick-entry editor shell"`.

### Task 11: Edição visual por ocorrência e revisão de trechos

**Files:** Criar `src/features/song-editor/SectionDraft.tsx`, `src/features/chord-inspector/ChordInspector.tsx` e `tests/e2e/visual-editor.spec.ts`. Modificar `src/App.tsx`, `src/features/song-editor/SongMap.tsx` e `src/features/song-editor/editor.css`.

**Interfaces:** Consome `ProjectEdit`, `buildCandidate`, `prepareCandidate`, `prepareTextEdit`, `sectionToEditText`, `undo` e `redo`. Produz `SectionDraft(props: SectionDraftProps): ReactElement`, com `section: Section`, `issues: readonly Diagnostic[]`, `onApply: (draft: Section) => void` e `onCancel: () => void`. Produz `ChordInspector(props: ChordInspectorProps): ReactElement`, com `chord: ChordEvent`, `appearance?: ChordAppearance` e `onApply: (chord: ChordEvent, appearance: ChordAppearance | null) => void`. A aplicação faz a edição composta com um único candidato.

- [ ] **Escrever os testes.** `personaliza_uma_ocorrencia_e_preserva_ao_mover` destaca uma das duas ocorrências de `F`, anota `Tocar tema do teclado`, altera negrito/sublinhado e verifica a associação antes e depois da reordenação, Desfazer e Refazer. `corrige_rascunho_vazio_e_muda_formula` bloqueia seção/compasso vazio, indica o item, permite concluir o rascunho e verifica `1/3 → 2/3 → 1/3`. `confirma_edicao_textual_ambigua_e_impacto_de_repeticao` cancela e confirma as duas situações com indicação do que muda.

```ts
await expect(selectedChord).toHaveCSS('color', 'rgb(255, 0, 0)')
await expect(selectedMeasure.getByText('Tocar tema do teclado')).toBeVisible()
await expect(page.getByRole('dialog')).toContainText('passará a repetir')
```

- [ ] **Vermelho.** `npm run test:e2e -- tests/e2e/visual-editor.spec.ts --project=chromium` falha pelos controles ou fluxos ausentes.
- [ ] **Implementação mínima.** Ligar seleção por ID, edição de seção e compassos, movimento, remoção, criação de repetição, painel de propriedades, fórmulas e controles de histórico. Manter rascunho inválido disponível com erros localizados. Exibir o conteúdo anterior e posterior dos `%` e a perda de personalizações na confirmação. Ajustar a seleção após remoções e ao restaurar versões.
- [ ] **Verde e refatoração.** Rodar o comando focal, `npm run test:e2e -- tests/e2e/quick-entry.spec.ts --project=chromium` e os checks comuns. Confirmar que uma operação composta de UI exige um único Desfazer.
- [ ] **Commit.** `git commit -m "feat: edit chord occurrences and section drafts"`.

### Task 12: Abrir, exportar e recuperar projetos no navegador

**Files:** Modificar `src/App.tsx` e `src/features/song-editor/editor.css`. Criar `tests/e2e/project-io.spec.ts`.

**Interfaces:** Consome `decodeProject`, `encodeProject`, `createLocalAutosave`, `restoreSession`, `prepareImport`, `acceptImport`, `applyAndSave` e `travelAndSave`. A interface de arquivo seleciona texto e entrega ao codec. O download serializa o projeto atual confirmado. `App` exibe `storageIssue` em estado acessível.

- [ ] **Escrever os testes.** `exporta_recarrega_e_reabre_projeto_personalizado` baixa JSON, compara IDs, durações, anotação e aparência antes/depois de reordenar e desfazer, recarrega na mesma origem e confirma importação, com as duas pilhas vazias. `importacao_invalida_ou_cancelada_preserva_versao` verifica mapa e histórico preservados. `edita_e_exporta_com_storage_indisponivel` usa script de inicialização para simular falha, verifica aviso, operação, Desfazer, Refazer e exportação.

```ts
expect(exportedAfterHistory.song.sections[0].id).toBe(originalSectionId)
expect(exportedAfterHistory.presentation.chords[styledChordId]).toEqual(originalStyle)
await expect(page.getByRole('button', { name: 'Desfazer' })).toBeDisabled()
```

- [ ] **Vermelho.** `npm run test:e2e -- tests/e2e/project-io.spec.ts --project=chromium` falha pelos recursos ausentes.
- [ ] **Implementação mínima.** Compor adaptadores no ponto de montagem. Recuperar ao iniciar, expor abrir e exportar, exibir confirmação só após validação e renderizar falhas de armazenamento como aviso. Atualizar o fluxo de edição e histórico para usar as funções que tentam a gravação após aplicar a versão em memória.
- [ ] **Verde e refatoração.** Repetir o comando focal nos três projetos, `npm run test:e2e -- --project=chromium` e os checks comuns. Conferir que a troca de sessão não aparece em Desfazer.
- [ ] **Commit e checkpoint D.** `git commit -m "feat: open export and recover projects in the browser"`. Preservar o JSON exportado pelo teste como evidência temporária do checkpoint.

## Fase E — Saída A4 e distribuição

### Task 13: Prévia e impressão nativa A4

**Files:** Criar `src/features/print-preview/PrintPreview.tsx`, `src/features/printing/PrintMap.tsx`, `src/features/printing/print.css` e `tests/e2e/print.spec.ts`. Modificar `src/App.tsx`.

**Interfaces:** Consome `Project`, `PrintSettings`, `formatDuration` e a operação de ajustes de impressão. Produz `PrintMap(props: {project: Project}): ReactElement` e `PrintPreview(props: PrintPreviewProps): ReactElement`, com `project: Project` e `onSettingsChange: (settings: PrintSettings) => void`. A ação Imprimir chama o diálogo nativo. O mesmo `PrintMap` serve à prévia e à saída impressa.

- [ ] **Escrever os testes.** `aplica_ajustes_A4_e_oculta_controles` alterna orientação, margens, fonte, durações e cor, verifica reflexo imediato e mídia de impressão. `gera_pdf_multipagina_com_compassos_inteiros` abre uma fixture com fim de página próximo do título e anotação longa, grava PDF no diretório de saída do Playwright e verifica a assinatura PDF. Usar Chromium para `page.pdf({preferCSSPageSize: true, printBackground: true})`. Em todos os projetos, testar a projeção sob mídia print, inclusive agrupamento e labels.

```ts
await page.emulateMedia({ media: 'print' })
await expect(page.getByRole('button', { name: 'Exportar JSON' })).toBeHidden()
expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
```

- [ ] **Vermelho.** `npm run test:e2e -- tests/e2e/print.spec.ts --project=chromium` falha pela ausência da prévia ou do layout.
- [ ] **Implementação mínima.** Definir `@page` a partir da orientação A4 e das margens validadas, aplicar CSS específico de impressão, evitar quebra dentro dos compassos e unir o título ao primeiro compasso em um bloco indivisível. Imprimir cor e destaques selecionados, aplicando o modo monocromático na projeção. Manter textos e anotações no DOM.
- [ ] **Verde e inspeção de PDF.** Repetir o comando focal nos três projetos (PDF no Chromium) e os checks comuns. Conferir o PDF multipágina gerado em retrato e paisagem. Quando Poppler estiver disponível, rodar `pdfinfo <pdf>` para dimensões A4 e `pdftotext -layout <pdf> -` para texto e quebras de página. Com leitor de PDF, conferir as mesmas propriedades por dimensões, busca e seleção de texto. Verificar os marcadores do primeiro compasso e do título na mesma página, compassos inteiros, cores e ausência de controles. Registrar as páginas e orientações conferidas. [Opções de PDF do Playwright](https://playwright.dev/docs/api/class-page#page-pdf)
- [ ] **Commit.** `git commit -m "feat: preview and print native A4 chord maps"`.

### Task 14: ZIP portátil e teste do pacote extraído offline

**Files:** Criar `scripts/package_release.py`, `scripts/test_package_release.py`, `playwright.offline.config.ts` e `tests/e2e/offline-package.spec.ts`. Modificar `README.md`, `package.json`, `playwright.config.ts` e `.gitignore`.

**Interfaces:** Consome a pasta `dist/` do Vite e o README de execução. Produz `make_zip(dist: Path, readme: Path, output: Path) -> Path`, CLI `python scripts/package_release.py` e `release/music-map-studio-v1.zip` com `dist/` e `README.md` na raiz. `npm run test:offline` usa `playwright.offline.config.ts` com `baseURL` fixo de `http://127.0.0.1:8765/` e um servidor externo já em execução.

- [ ] **Escrever os testes.** `test_contains_complete_dist_and_readme` cria uma pasta temporária com `index.html`, CSS e JS aninhados e compara entradas e bytes do ZIP. `test_missing_index_rejects_package` rejeita entrada incompleta antes de produzir o artefato. No navegador, `executa_o_zip_extraido_sem_rede_externa` bloqueia e registra requisições fora da origem local, bloqueia service workers, cria `Always`, edita um destaque, desfaz e refaz, recarrega, exporta, importa e verifica prévia e impressão. Assertar ausência de pedidos externos e de falhas de carga local.

```python
self.assertEqual(archive.read("dist/assets/editor.js"), source_js)
self.assertIn("README.md", archive.namelist())
```

  No navegador, verificar `expect(externalRequests).toEqual([])`, `expect(failedLocalRequests).toEqual([])` e o cabeçalho `%PDF-` no PDF produzido pelo Chromium. Usar um contexto limpo para iniciar e a mesma origem local para recuperar.
- [ ] **Vermelho.** `python -m unittest discover -s scripts -p test_package_release.py` falha pelo empacotador ausente. Depois de servir um ZIP candidato, `npm run test:offline` deve falhar se os recursos ou a origem não estiverem corretos.
- [ ] **Implementação mínima.** Usar `zipfile` da biblioteca padrão para copiar a árvore estática e o README. Verificar `dist/index.html`, manter caminhos relativos e ignorar saídas geradas em Git. Configurar a suíte de desenvolvimento para excluir `offline-package.spec.ts` e a suíte offline para selecionar somente esse teste. Atualizar o README com build, empacotamento, extração, execução nos três sistemas, origem estável e backup JSON.
- [ ] **Verde do artefato.** Em ambiente preparado, rodar `npm ci`, os checks comuns, as suítes web e `python -m unittest discover -s scripts -p test_package_release.py`. Executar `npm run build` e `python scripts/package_release.py`. Em uma pasta temporária, extrair com `python -m zipfile -e release/music-map-studio-v1.zip <pasta-temporária>`. Em outro terminal, servir o `dist` extraído com `python -m http.server 8765 --bind 127.0.0.1 --directory <pasta-temporária>/dist`. A partir do checkout, rodar `npm run test:offline` com os navegadores já provisionados. Usar `py -3` ou `python3` conforme o sistema. [Servidor estático do Python](https://docs.python.org/3/library/http.server.html#command-line-interface)
- [ ] **Checkpoint E e portabilidade.** Usar o mesmo ZIP em Windows, Linux e macOS com a rede externa indisponível e o loopback ativo. Registrar sistema, navegador, hash do ZIP, criação/edição, recuperação na mesma origem, exportação/importação e impressão A4. Uma plataforma que ainda precisa ser executada fica registrada como pendente. O artefato inclui todos os recursos e é servido a partir da extração, independente do checkout e do Vite de desenvolvimento.
- [ ] **Commit.** `git commit -m "build: package and validate the portable offline app"`.

## Riscos técnicos e evidências de liberação

| Risco | Evidência |
| --- | --- |
| Leitura arredondar um literal antes da validação | Testes com literais inválidos na tarefa 08 e verificação no Chromium, Firefox e WebKit na tarefa 10. |
| Reatribuição indevida de IDs ou personalizações em texto repetido | Rejeição ou confirmação explícita no teste unitário, restauração integral por Desfazer e inspeção do JSON baixado no fluxo web. |
| Commit em memória e persistência local divergirem após falha | Verificar aviso e preservar edição, histórico e exportação com armazenamento indisponível. |
| Paginação A4 variar conforme o navegador | Inspecionar PDFs multipágina e repetir impressão no teste do pacote. Conferir especificamente agrupamento, dimensões, cores e texto selecionável. |
| Build depender inadvertidamente de Vite, cache ou rede | Testar ZIP recém-extraído em perfil limpo, servidor HTTP estático e rede externa indisponível, com evidência por sistema. |

O checkpoint de liberação reúne a suíte unitária, a suíte de navegador, o PDF A4 e o teste do ZIP extraído. Vincular cada resultado aos critérios de aceitação do design antes da entrega.
