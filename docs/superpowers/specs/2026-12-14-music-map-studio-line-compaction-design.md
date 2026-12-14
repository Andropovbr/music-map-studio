# Compactação de linhas repetidas no Music Map Studio

**Estado** Design aprovado no Gate 1. Implementação aceita no Gate 2 com aprovação humana definitiva em 14 de dezembro de 2026. A validação integrada e a preparação do merge aguardam autorização.

**Base** `main@023712d80414427a907dcbc465434f971630bdb6`.

## Comportamento

A prévia e a impressão A4 compactam automaticamente grupos máximos de linhas musicais explícitas, equivalentes e adjacentes na mesma seção. A primeira linha representa o grupo e recebe `×N`, com N igual ao total de execuções. Quatro ocorrências de `D | A/E | G | % |` formam uma única linha com `×4` ancorado no início. Uma linha isolada aparece sem marcador. Quebras de fileira causadas pelo espaço disponível são independentes das quebras explícitas.

O mapa editável, o editor textual e a Entrada Rápida continuam trabalhando com a sequência expandida. O projeto conserva as ocorrências, os IDs, as quebras, o JSON v1 e o comportamento do histórico. Referências entre seções ficam fora do escopo.

## Alternativas

A repetição musical persistente registra uma intenção de autoria e permite editar execuções em conjunto. Exigiria definir a expansão, a identidade de cada execução e a interação com `%`, além de aprovar um contrato de persistência ou uma exportação expandida. A projeção derivada atende ao objetivo de leitura e impressão usando as ocorrências que o projeto já guarda. Esta é a alternativa aprovada.

## Contrato da projeção

`projectPrintLines(project, { showAllLines })`, em `src/features/printing/print-lines.ts`, é uma função pura. Devolve cada seção original, na ordem do documento, com uma lista ordenada de grupos. Cada grupo tem `measures` da primeira linha, com os IDs originais, `repeatCount` e o intervalo inclusivo `firstMeasureNumber` a `lastMeasureNumber` da sequência original da seção. Os números começam em 1 e incluem todas as ocorrências representadas. Em modo expandido, cada grupo contém uma linha com contagem 1.

O agrupamento usa `measureLines` e exige as duas dimensões a seguir.

### Equivalência musical (F1)

Comparar a quantidade e os limites dos compassos, a ordem e o tipo dos eventos e as cifras e durações correspondentes. Duração ausente é distinta de duração explícita. Dois compassos parciais podem agrupar quando a estrutura e as durações são equivalentes.

Resolver `%` uma vez no documento musical completo, antes do agrupamento, usando o resolvedor existente. Em cada posição com `%`, comparar também as cifras e durações efetivas. Respeitar predecessores entre linhas, entre seções e em cadeias de `%`. Restringir os grupos à própria seção. Acorde explícito e `%` conservam seus tipos quando têm som equivalente. A projeção expandida pode dispensar a resolução porque cada ocorrência será exibida.

### Equivalência de apresentação (F4)

Comparar a anotação e a aparência de cada acorde explícito correspondente, usando o estilo associado ao seu ID. Equiparar anotação ausente a texto vazio, preservar o texto restante e normalizar a caixa do hexadecimal. Ausência de cor é distinta de uma cor definida. Preservar a diferença entre negrito ausente e `bold: false` e equiparar sublinhado ausente a `false`. Aplicar essas regras independentemente da orientação, do modo monocromático ou da visibilidade das durações. O evento `%` aparece como o próprio símbolo. Sua equivalência efetiva usa cifras e durações, sem atribuir ao símbolo o estilo ou a anotação do acorde que ele repete.

### Numeração (F3)

O renderer usa a posição original de cada compasso da linha representativa. Quatro linhas de quatro compassos representam o intervalo 1 a 16, e a próxima começa no compasso 17. A contagem reinicia em 1 a cada seção. O nome ou a descrição acessível do grupo informa o número total de execuções e o intervalo representado.

## Ancoragem e paginação (F2)

Renderizar o marcador como texto selecionável junto à primeira cifra ou ao primeiro `%`, no fluxo da primeira fileira visual da linha e no seu primeiro fragmento de página. Mostrar a contagem uma única vez, mesmo quando a linha se distribui em várias fileiras ou páginas. O início do grupo tem uma descrição acessível como “Quatro execuções no total, compassos 1 a 16”.

Apenas o marcador e o início visível do primeiro evento formam a unidade indivisível. A regra de ancoragem fica no fragmento inicial do conteúdo, fora da área que pode crescer com anotações. Compassos e anotações altos continuam fragmentáveis pelo mecanismo atual. Preservar a proximidade entre título e início de seção e evitar página ou fileira com marcador isolado. A evidência em PDF verifica posição e página, além de presença textual, em retrato e paisagem, com margens normais e estreitas.

## Alternância (F5)

A prévia oferece o checkbox nativo **Mostrar todas as linhas**, desmarcado por padrão. Alternar mantém o foco no controle. Prévia, botão **Imprimir** e impressão nativa do navegador usam a mesma árvore `PrintMap` e a mesma escolha. Os controles ficam fora da folha impressa.

A preferência é estado de interface em `App.tsx`. Persiste ao fechar e reabrir a prévia e durante edições do projeto em uso. Volta ao padrão ao recarregar ou instalar um projeto novo ou importado, inclusive com o mesmo ID. Importação cancelada ou inválida preserva a escolha. A alternância fica fora do JSON, do autosave, das revisões e de Desfazer/Refazer.

## Aceitação e riscos residuais

- Quatro linhas iguais formam um grupo. Editar a segunda, com alteração que distingue a ocorrência, produz grupos de tamanhos 1, 1 e 2. Desfazer volta a 4 e Refazer restaura a divisão.
- Casos de `%` com predecessores diferentes permanecem separados. Cadeias equivalentes podem agrupar. Um `%` depois do grupo mantém sua resolução e sua numeração original.
- O modo expandido recupera todas as linhas na ordem original. A exportação, os IDs, o autosave e o histórico são idênticos antes e depois da alternância.
- Prévia e impressão mostram a mesma contagem. O PDF mantém o marcador junto do início da linha, preserva a paginação de conteúdo longo e exibe o texto selecionável. Verificar teclado e nome acessível em automação. Registrar um resultado de leitor de tela somente após executá-lo.

Um `%` no início de página ainda pode exigir consulta à página anterior. A geração de PDF automatizada em Chromium cobre esse motor. A inspeção da árvore de acessibilidade cobre nomes e estados expostos, enquanto o anúncio falado requer uma sessão real com leitor de tela.

## Implementação aceita no Gate 2

A implementação em `feature/line-compaction`, até o commit funcional `805e70d`, mantém a projeção pura por seção, a resolução de `%` no documento completo e a numeração original dos compassos. A prévia compacta e a expandida usam a mesma árvore de impressão. A escolha permanece em estado de interface e a sequência expandida continua sendo a representação persistida no JSON v1.

A ancoragem usa o primeiro grafema com conteúdo visível e preserva os caracteres e as quebras da cifra. O contêiner da cifra com marcador pode ocupar a largura disponível, e compassos altos continuam fragmentáveis. Para o grafema inicial compacto com U+20DD, a renderização usa o fallback de fontes locais e reserva `0,5em` de cada lado para o contorno do círculo. O ajuste preserva o texto Unicode original.

A revisão independente final confirmou a resolução de F6 nos PDFs do Chromium e não identificou regressões funcionais ou bloqueantes no último commit. O [registro de implementação](../plans/2026-12-14-music-map-studio-line-compaction.md#encerramento-do-gate-2) detalha os achados F1–F6, a evidência e a rastreabilidade da revisão. Os identificadores dos achados da auditoria são distintos dos identificadores de requisitos nas seções anteriores.

### Pendências não bloqueantes

- **F4, adiado.** Otimizar as comparações repetidas de sequências efetivas em cadeias de `%`.
- Validar no WebKit quando as dependências do ambiente estiverem disponíveis. O navegador falhou na inicialização.
- Validar os anúncios com um leitor de tela real. A automação cobriu teclado, nomes e estados acessíveis.
- Verificar a portabilidade do fallback de fontes locais para U+20DD em outros ambientes.
- Acrescentar ao teste de PDF uma asserção explícita de `ActualText` mesmo quando houver mapeamento `ToUnicode`.
- Acompanhar a dependência do teste geométrico em relação à representação atual do Skia, com glifos individuais em operações `Tj` e fontes TrueType incorporadas.
