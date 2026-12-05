# Arquitetura e planejamento do Music Map Studio V1

**Status** Em revisão

## Objetivo e escopo

O Music Map Studio permite que músicos preparem mapas de acordes para ensaios e apresentações. O fluxo principal é digitar um mapa compacto, personalizar ocorrências no editor visual, conferir a prévia em A4 e imprimir ou salvar em PDF. O projeto pode ser exportado em JSON e reaberto em outro computador com suas personalizações.

A V1 trabalha com uma música por vez. O aplicativo usa React, TypeScript, Vite e CSS convencional ou CSS Modules. A distribuição é um pacote estático multiplataforma por HTTP local. O editor e a impressão funcionam offline. O escopo musical cobre acordes, compassos, seções, repetições, durações opcionais, anotações e apresentação do mapa. Partituras, letras, áudio, MIDI, transposição, colaboração, contas, nuvem e PWA ficam fora do escopo da V1.

## Abordagens consideradas

| Abordagem | Consequência para a V1 |
| --- | --- |
| Versões completas e imutáveis | Cada operação aprovada produz um estado que pode ser restaurado por inteiro. Isso simplifica a restauração de IDs, aparência e configurações após mudanças compostas. Mantém mais dados em memória, dentro de um limite conhecido. |
| Alterações reversíveis | O histórico pode ocupar menos memória. Para reverter cada alteração composta, a aplicação precisa carregar os dados removidos e manter a lógica de reversão correspondente. |

A V1 adota **versões completas**. A música permanece na memória durante a sessão, com histórico limitado inicialmente a 50 operações. O tamanho esperado dos mapas favorece a simplicidade dessa abordagem. Compartilhamento estrutural ou cópias simples são opções de implementação.

## Modelo de dados

| Tipo | Campos e relações |
| --- | --- |
| `Project` | `schemaVersion`, `song`, `presentation` e `printSettings`. A versão do formato fica na raiz do projeto. |
| `SongDocument` | ID estável, título, artista opcional, tonalidade opcional, fórmula de compasso e lista ordenada de seções. |
| `TimeSignature` | Numerador inteiro positivo na faixa segura do JavaScript e denominador entre `1`, `2`, `4`, `8`, `16` e `32`. A fórmula vale para todo o documento na V1. |
| `Section` | ID estável, nome livre, anotação opcional e lista ordenada de compassos. |
| `Measure` | ID estável e lista ordenada de eventos musicais. |
| `ChordEvent` | ID estável, tipo acorde, símbolo, duração racional opcional e anotação opcional. |
| `Duration` | Fração positiva reduzida nas unidades da fórmula. O JSON usa dois inteiros positivos, `numerator` e `denominator`, como em `{"numerator": 1, "denominator": 2}` para meia unidade. |
| `RepeatMeasureEvent` | ID estável e tipo repetição integral do compasso imediatamente anterior. A posição no documento determina o alvo. |
| `Presentation` | Aparência por ID de ocorrência de acorde e por ID de seção. Um acorde pode ter cor, negrito e sublinhado. |
| `PrintSettings` | Papel A4, orientação retrato ou paisagem, margem normal ou estreita, tamanhos de fonte de acordes, títulos e anotações, exibição de durações e modo colorido ou monocromático. |

As posições determinam a ordem de leitura. IDs são únicos dentro de cada tipo de entidade no projeto. Eles permitem preservar identidade em reordenações, associar estilos a ocorrências e localizar diagnósticos. As referências de aparência devem apontar para entidades existentes do tipo esperado. Uma exclusão confirmada remove os estilos associados na mesma operação.

As anotações pertencem à seção ou à ocorrência de acorde à qual foram atribuídas. Viajam com esse ID ao mover o trecho e são armazenadas em `song`. Cor, negrito e sublinhado ficam em `presentation`, associados ao ID da ocorrência. O painel do acorde edita ambos os conjuntos de propriedades por meio da aplicação.

Um projeto novo começa em `4/4`, com zero seções. Uma seção ganha seu primeiro compasso antes de ser confirmada.

## Invariantes musicais

### Estrutura confirmada

- Cada seção confirmada contém pelo menos um compasso. Cada compasso confirmado contém um ou mais acordes ou um único evento de repetição.
- O editor visual pode manter seções e compassos temporários enquanto o músico prepara uma operação. Ao aplicar, a interface identifica os itens vazios, preserva o rascunho e deixa o músico continuar a edição. Histórico, exportação e salvamento automático recebem somente estados confirmados.
- Um acorde sem duração explícita conta como um evento válido. A validação de estrutura e de capacidade é a mesma para os fluxos visual, textual e de importação.
- O símbolo `%` pertence ao tipo repetição. O domínio o rejeita como símbolo de acorde e rejeita qualquer compasso que misture repetição com outros eventos. O primeiro compasso global exige acordes.

### Duração

- Uma unidade é a figura definida pelo denominador. Em `4/4` e `3/4`, é uma semínima. Em `6/8` e `12/8`, é uma colcheia. Uma semínima pontuada em `6/8` vale `3 u`. A legenda da interface explica a unidade.
- A soma dos valores explícitos deve ser menor ou igual ao numerador, inclusive quando alguns acordes tiverem duração indefinida. Uma soma parcial dentro da capacidade é válida. Durações ausentes permanecem indefinidas e o campo é omitido no JSON.
- Uma mudança apenas do numerador preserva os valores e revalida a capacidade. Ao mudar o denominador, a aplicação multiplica cada valor explícito pelo novo denominador e divide pelo anterior. A conversão preserva os valores fracionários e mantém a distribuição de acordes por compasso.
- O validador recebe o documento candidato inteiro. Se uma nova fórmula fizer algum compasso exceder a capacidade, a interface indica todos os compassos que precisam de correção e mantém a versão confirmada. O modelo guarda durações, e a interpretação de pulso fica com o músico.

#### Precisão e comparação

O domínio representa cada duração como uma fração reduzida. A leitura de um decimal parte dos seus dígitos, de modo que `0.5` vira `1/2` exatamente. Inteiros e frações explícitas seguem a mesma normalização. Assim, `0.5`, `1/2` e `2/4` representam a mesma duração, em comparações de edições e de repetições. Uma duração indefinida continua distinta de qualquer valor explícito.

Somas, comparações de capacidade e conversões de fórmula usam aritmética inteira exata com `bigint` nos cálculos intermediários. Reduzir a fração antes de armazená-la mantém o estado e o JSON em pares de inteiros seguros do JavaScript. Se o resultado reduzido ultrapassar esse limite, o domínio rejeita o valor com um diagnóstico. A política evita tolerâncias aproximadas e arredondamento silencioso. Por exemplo, `0.1 + 0.2` resulta exatamente em `3/10`, e `1/3 u` em `4/4` passa a `2/3 u` em `6/8`.

Na importação, validar os literais originais dos componentes da duração e da fórmula antes de qualquer conversão para ponto flutuante. O JSON usa inteiros decimais positivos na faixa segura. Um literal fracionário como `9007199254740990.1` é inválido ainda que a conversão usual o apresente como inteiro.

### Repetição relativa

O `%` repete o conteúdo efetivo do compasso imediatamente anterior na ordem global, inclusive na passagem entre seções. Uma leitura em ordem resolve cadeias de `%` propagando o último conteúdo efetivo de acordes.

Ao inserir, excluir, mover, reordenar ou substituir compassos ou seções, a aplicação compara as repetições existentes que permanecem no mapa, por ID. A comparação usa a ordem dos símbolos e as durações explícitas. Aparência e anotações ficam fora desse cálculo. Se `A | D | % | % |` perder o `D`, a interface informa que ambos os `%` passarão a repetir `A` em vez de `D`. Se os acordes exibidos forem iguais e só as durações efetivas mudarem, a mensagem deve incluir a diferença de duração. Uma mudança estrutural segue direto quando o conteúdo efetivo é igual. Se um `%` ficar sem compasso anterior, a operação é rejeitada com uma explicação.

## Contratos entre módulos

| Módulo | Entrada e saída | Responsabilidade |
| --- | --- | --- |
| `domain/music` | Documento musical candidato para diagnósticos e conteúdo efetivo das repetições | Centraliza o modelo e as invariantes. Os diagnósticos localizam seção, compasso e evento quando aplicável. |
| `domain/presentation` | IDs musicais, aparência e ajustes para representação validada | Mantém apresentação e impressão independentes das entidades musicais. |
| `domain/notation` | Texto para estrutura musical com durações opcionais ou erros de linha e posição. Estrutura musical e durações para texto. | Trata a sintaxe e reutiliza a política exata de durações do domínio. A aplicação fornece o contexto do trecho e atribui os IDs canônicos. |
| `application/editor` | Operação explícita e estado atual para resultado aplicado, rejeitado, sem efeito ou aguardando confirmação | Monta o candidato, usa os validadores, identifica impactos, controla sessão e histórico e aciona o salvamento do estado aplicado. |
| `infrastructure/persistence` | JSON ou cópia local para projeto validado ou diagnóstico. Projeto confirmado para JSON ou cópia local. | Implementa os contratos de armazenamento e intercâmbio usados pela aplicação. |
| `features/song-editor`, `features/chord-inspector` e `features/print-preview` | Estado da aplicação e rascunhos para interação e visualização | Encaminham ações explícitas à aplicação e exibem erros e confirmações. |
| `features/printing` | Projeto confirmado e configurações de impressão para representação A4 | Produz a projeção de impressão e aciona o diálogo nativo. |

O domínio musical depende apenas de seus próprios tipos e funções. Notação e apresentação podem usar tipos ou IDs musicais. Aplicação usa os domínios, infraestrutura fornece os adaptadores de persistência e a interface usa as operações da aplicação. A camada de aplicação opera com funções ou comandos explícitos. O modo de servir os arquivos estáticos pertence à distribuição.

### Operações e histórico

A aplicação oferece operações para criar uma música, mudar metadados e fórmula, criar, renomear, remover e mover seções, criar, remover e mover compassos, inserir, editar, remover e reordenar acordes, inserir repetições e alterar durações, anotações, aparência e configurações de impressão. Edições pontuais e compostas usam o mesmo fluxo.

1. O editor monta o rascunho, inclusive com etapas temporariamente incompletas. Ao aplicar, a operação produz um candidato a partir da versão confirmada em edição.
2. A aplicação valida o resultado final e devolve os erros localizados. Para candidatos válidos, calcula os impactos de repetição e de substituição textual que exigem confirmação.
3. Ao confirmar, a aplicação verifica que a decisão ainda se refere à versão usada para preparar o candidato. Uma confirmação obsoleta exige nova verificação.
4. A aplicação instala a nova versão por inteiro, registra uma entrada de histórico e tenta atualizar o salvamento automático. Uma falha de armazenamento é comunicada separadamente da operação aplicada. Cancelamento, rejeição e operações sem efeito preservam o estado confirmado, o histórico e a cópia local.

Desfazer restaura a versão anterior completa, inclusive IDs, durações, aparência e ajustes de impressão. Refazer restaura a versão desfeita. Uma nova alteração confirmada depois de desfazer descarta as versões de Refazer. Desfazer e Refazer aplicam a versão em memória e tentam atualizar a cópia local em seguida. O limite de 50 é uma configuração interna. Histórico e rascunhos pertencem à memória da sessão.

### Entrada rápida

`[Nome]` abre uma seção, `|` delimita compassos e espaços separam acordes no mesmo compasso. `%` ocupa sozinho o compasso de repetição. Linhas vazias são ignoradas. Um `|` no fim da linha encerra o compasso sem criar outro. A V1 trata linhas como unidades completas e sinaliza delimitadores consecutivos que representariam um compasso vazio. O analisador aceita cifras usuais como `A`, `C#m`, `Bb`, `F#7` e `D/F#` e informa erros de sintaxe sem analisar harmonia.

Uma duração opcional é escrita como `cifra@valor`, sem espaços em torno de `@`. O valor pode ser um inteiro positivo, um decimal positivo com ponto ou uma fração positiva escrita como dois inteiros separados por `/`. Um acorde sem `@` fica com duração indefinida. O sufixo é exclusivo de acordes. O parser indica a posição de valores inválidos, como `A@`, `D@0`, `F@1/0` e `%@2`.

Cifras usuais, incluindo `Cm(maj7)`, usam a forma simples. Uma cifra personalizada pode ser uma string JSON entre aspas duplas. Dentro das aspas, os escapes seguem a sintaxe JSON e espaços, `|` e `@` fazem parte do símbolo. A duração aparece fora das aspas, como em `"Pedal | A@B"@1/3`. O símbolo decodificado é preservado exatamente. Cifras vazias ou compostas apenas de espaços são inválidas, e `%` continua reservado à repetição, inclusive quando escrito entre aspas ou cercado de espaços.

Um cabeçalho pode trazer uma string JSON logo após `[`, como em `["Ponte\nFinal"]`. A aspa imediatamente após `[` identifica essa forma, e `]` encerra o cabeçalho. A forma simples preserva os caracteres entre o primeiro e o último colchete da linha. Ao gerar texto, usar cifras simples sempre que o léxico aceitar o símbolo e manter nomes de seção na forma simples quando puderem ser lidos sem ambiguidade. Citar nomes que começam com aspa dupla ou contêm caracteres de controle, incluindo quebras de linha. O parser localiza strings e escapes inválidos em linha e coluna.

```text
[Intro]
A@2 D@1/2 F | G Bb@1.5 | % |

[Verso]
D/F#@1/3 G@2 C | A D |
```

No primeiro compasso, `A` ocupa duas unidades, `D` ocupa meia unidade e a duração de `F` fica indefinida. No primeiro compasso do Verso, a barra de `D/F#` pertence à cifra e a barra após `@` pertence à fração. Ao gerar texto, usar um inteiro para durações inteiras e uma fração reduzida para as demais, preservando o valor exato.

Criar e adicionar trechos são os usos principais. Ao adicionar, a aplicação gera IDs novos. Ao revisar um trecho existente, o rascunho textual inclui os sufixos das durações já preenchidas. Editar um sufixo atualiza o valor e removê-lo deixa a duração indefinida. A aplicação preserva IDs, anotações e aparência quando a correspondência é inequívoca. A solução deve ser conservadora. Posição ou igualdade do símbolo, por si só, podem ser insuficientes em trechos repetidos.

Se `F F` virar `F` e as ocorrências forem indistinguíveis no texto, a aplicação explica quais personalizações podem ser perdidas e pede confirmação. Na V1, a resolução aceita é substituir explicitamente o trecho ambíguo, criando novos IDs e descartando as personalizações afetadas. Cancelar mantém o projeto original, e uma substituição confirmada entra no histórico como uma operação.

O parser pode aceitar um fragmento que começa com `%` e deixar a verificação do compasso anterior para o documento candidato. A conversão de ida e volta pelo texto preserva os nomes de seção, os símbolos de acorde válidos, a ordem dos eventos e compassos e as durações explícitas e indefinidas. O arquivo de projeto JSON preserva também os IDs, as anotações, a aparência e as configurações.

### Importação, exportação e recuperação

1. Interpretar o arquivo como JSON, preservando os literais da fórmula e das durações para verificar sua exatidão. Verificar `schemaVersion`, formato, tipos, IDs e referências de aparência. Validar a música com o mesmo validador usado pelo editor. Versões incompatíveis e compassos inválidos recebem diagnósticos claros.
2. Depois de validar, pedir confirmação de substituição quando houver um mapa aberto com conteúdo. O aviso explica que alterações que ainda não foram exportadas podem ser perdidas. A presença de conteúdo basta para decidir se o aviso é necessário.
3. Se houver confirmação, instalar integralmente o projeto importado com seus IDs e propriedades. Iniciar uma sessão independente, com Desfazer e Refazer vazios, e tentar atualizar o salvamento automático após a instalação. Arquivo inválido ou confirmação cancelada preservam projeto, histórico e cópia local.

A V1 lê e escreve a versão 1. O leitor concentra a seleção de versão e terá um ponto único para futuras migrações sequenciais. A recuperação no início usa as mesmas verificações de formato, IDs e domínio, incluindo a normalização das durações.

O `localStorage` guarda o último estado confirmado como auxílio de recuperação. Falhas de acesso, leitura ou gravação geram um aviso na interface, e o editor segue disponível. Se a recuperação inicial falhar, o músico pode criar ou importar um projeto. Se uma gravação falhar, a versão válida em memória e o histórico continuam disponíveis, inclusive para novas operações, Desfazer e Refazer. A falha também preserva uma importação já concluída em memória. A interface informa quando o salvamento automático falhou e mantém a exportação JSON disponível para guardar a versão atual.

A exportação guarda somente o projeto atual e é o mecanismo de backup e transferência. Os detalhes do endereço estável, perfil do navegador e execução offline ficam no [README](../../../README.md).

## Editor, impressão e distribuição

O editor combina cabeçalho de metadados, mapa compacto com barras entre compassos e painel de propriedades do acorde selecionado. O mapa ajusta a quebra de linha ao espaço disponível e mantém os acordes de um compasso juntos. O painel permite editar símbolo, duração, anotação, cor, negrito e sublinhado. O músico pode construir vários compassos de uma vez pelo modo de entrada rápida.

A prévia A4 reflete imediatamente as configurações. A impressão usa uma projeção de leitura com CSS de impressão e paginação nativa. A4 retrato e paisagem, margens normal e estreita e os tamanhos de fonte são configuráveis. O mapa impresso inclui anotações de seção e de acorde e pode exibir durações. A representação agrupa os acordes de cada compasso e mantém o título de uma seção com seu primeiro compasso. A contagem de páginas cabe ao navegador. Controles do editor ficam fora da saída. A impressão colorida preserva as cores, e o modo monocromático mantém a legibilidade e usa negrito ou sublinhado quando possível, preservando a aparência salva. A saída deve manter texto selecionável em PDF.

O desenvolvimento usa `npm run dev`. A distribuição usa `npm run build` e empacota `dist/` em um único ZIP com todos os recursos. O pacote é servido por HTTP local em Windows, Linux e macOS. O README usa Python 3 como exemplo externo ao aplicativo e `http://127.0.0.1:8765/` como endereço fixo para recuperação. Os recursos do editor, inclusive os necessários à impressão, são empacotados para uso sem internet. O aplicativo web compartilha o mesmo build para os três sistemas.

## Entregas e verificação

| Entrega | Evidência esperada |
| --- | --- |
| Domínio musical e apresentação | Vitest para criação e ordem, compassos com um ou vários acordes, compassos e seções vazios, acordes sem duração, repetição única e válida entre seções, repetição no início ou misturada com acordes, durações inválidas e somas completas, parciais, abaixo do limite e acima do limite. Testar cores por ocorrência, propriedades por ID após reordenação e remoção de aparência órfã. Verificar que o ajuste de fonte preserva a música e que o modo monocromático preserva as cores salvas. |
| Notação, operações e histórico | Vitest para seções personalizadas, múltiplos acordes, delimitador final, erro de sintaxe localizado e conversão de ida e volta do conteúdo básico. Testar substituição inequívoca e ambígua, rejeição, cancelamento, operação sem efeito, cadeias de repetição e mudanças estruturais com e sem impacto. Testar conversões entre `4/4`, `3/4`, `6/8` e `12/8`, valores fracionários, preservação de durações indefinidas e identificação dos compassos que excedem a nova capacidade. Verificar restauração de IDs e estilos, operações compostas, descarte de Refazer e limite do histórico. |
| Persistência | Vitest para exportar e reimportar todos os dados, recuperar o último trabalho e rejeitar schema, versão e documento inválidos. Cobrir importação válida, inválida, cancelada e substituição de projeto com histórico, incluindo o momento da atualização do salvamento automático. |
| Editor e impressão | Playwright para criar e editar um mapa, aplicar entrada rápida, encontrar e corrigir rascunhos inválidos e testar Undo/Redo. Testar mídia de impressão, fontes, orientação, margens, cor e monocromático. Verificar no PDF do navegador, quando viável, a ausência de controles, a integridade dos compassos, o título junto do primeiro compasso e o texto selecionável. |
| Pacote offline | Validar o build e executar o fluxo principal com HTTP local e acesso externo indisponível. Conferir que o aplicativo, incluindo prévia e impressão, usa somente os recursos empacotados. Usar o mesmo ZIP nas verificações de portabilidade. |

### Verificação dos contratos de duração, apresentação e armazenamento

- **Fórmula e precisão.** Testar o padrão `4/4`, todos os denominadores permitidos e a rejeição de denominadores fora da lista, como `3` e `64`. Testar a igualdade de `0.5`, `1/2` e `2/4`, a soma exata de `0.1` e `0.2`, três valores de `1/3` somando uma unidade e a rejeição de uma soma com excesso mesmo quando o excesso é pequeno. Cobrir a conversão `1/3 → 2/3 → 1/3` entre `4/4` e `6/8`, a rejeição de um resultado fora da faixa representável e a comparação de repetições com durações equivalentes. Na importação, rejeitar literais fora da faixa segura ou fracionários em campos inteiros, incluindo `9007199254740990.1`.
- **Entrada rápida.** Testar múltiplos acordes com inteiro, decimal, fração e ausência de duração, incluindo `D/F#@1/3`. Testar erros localizados para sufixo vazio, duração zero ou negativa, denominador zero, sufixo em `%` e strings JSON inválidas. Verificar a conversão de ida e volta com cifras personalizadas, escapes, nomes de seção com quebras de linha e a remoção intencional de uma duração ao apagar seu sufixo.
- **Propriedades por ocorrência.** Verificar que a anotação permanece na ocorrência musical e acompanha seu ID ao mover, desfazer e exportar. Verificar cor, negrito e sublinhado no mapa de apresentação, preservados também no JSON, e confirmar que ajustar a aparência preserva os dados de `song`.
- **Armazenamento indisponível.** Simular falhas de acesso, leitura e gravação. Verificar que é possível criar ou importar após falha de recuperação. Após falha de gravação, verificar operação aplicada, Desfazer, Refazer, importação confirmada, aviso visível e exportação da versão atual em memória.

## Critérios de aceitação

1. Criar a música `Always` em `4/4`, adicionar Intro, Verso e Refrão e inserir rapidamente `A | D | F | % |`. Inserir também `A@2 D@1/2 F |` e conferir as duas durações explícitas e a duração indefinida de `F`.
2. Destacar uma única ocorrência de `F` em vermelho, adicionar a anotação `Tocar tema do teclado` e reordenar o acorde. Verificar que a anotação musical e o destaque acompanham o ID e ficam nas respectivas partes do JSON.
3. Tentar aplicar um rascunho com compasso ou seção vazia e verificar a indicação do ponto a corrigir. Concluir a edição e desfazê-la em um único passo.
4. Alterar um trecho personalizado pelo texto, verificar a preservação inequívoca de propriedades e confirmar ou cancelar uma substituição ambígua. Em uma mudança que afeta uma cadeia de `%`, conferir o conteúdo anterior e o novo antes de confirmar.
5. Trocar a fórmula de `4/4` para `6/8` e voltar, preservando exatamente uma duração inicial de `1/3 u`. Aceitar uma soma igual à capacidade e rejeitar excesso, identificando o compasso e conservando a versão anterior.
6. Ajustar fonte, orientação e margens, conferir a prévia A4 e imprimir ou salvar em PDF com texto selecionável e compassos inteiros.
7. Exportar, fechar e reabrir. Recuperar o último trabalho na mesma origem e importar o JSON preservando música, IDs, aparência, anotações, durações e impressão. Uma importação confirmada inicia uma sessão com histórico vazio. Importação inválida ou cancelada preserva o projeto e seu histórico.
8. Com o armazenamento local indisponível, editar, desfazer e refazer, verificar o aviso e exportar em JSON a versão disponível em memória.
9. Repetir o fluxo principal com o pacote estático servido localmente e a internet desconectada.

## Decisões delegadas à implementação

A implementação pode escolher a geração de IDs, o uso de cópias ou compartilhamento estrutural no histórico, a disposição do painel visual e os detalhes do CSS de paginação. Os valores padrão de impressão e a apresentação dos diagnósticos devem respeitar a legibilidade do mapa e os contratos acima. O mecanismo de correspondência textual deve permanecer conservador e ser testado com cifras repetidas.
