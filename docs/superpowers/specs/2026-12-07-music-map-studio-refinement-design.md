# Refinamento de usabilidade do Music Map Studio

**Status** Regras musicais e fluxo de cópia no mapa aprovados. Design consolidado para aprovação final no Gate 1.

## Objetivo

Preservar a organização de compassos digitada pelo músico da edição textual ao mapa A4. Permitir copiar uma linha inteira, reduzir a densidade do formulário visual e facilitar a escolha de cor. A sequência musical da V1 e a importação de seus projetos continuam sendo contratos do editor.

## Linhas do mapa

Uma linha explícita é um grupo contíguo de compassos na seção. Cada linha não vazia da Entrada Rápida e de Editar texto determina um grupo. Linhas em branco são ignoradas. Quebras automáticas da tela ou do papel podem subdividir um grupo para acomodar a largura disponível. As ações de linha operam sobre o grupo explícito inteiro.

Foram consideradas uma lista de linhas como novo nível da estrutura musical e uma marca opcional no primeiro compasso de cada linha depois da primeira. A lista exigiria adaptar consumidores que percorrem os compassos em ordem global e mudar a estrutura serializada. A proposta usa `Measure.lineBreakBefore?: true`. O primeiro compasso da seção inicia uma linha implicitamente e o formato canônico omite a marca nesse compasso. O leitor aceita a marca ausente em qualquer compasso e `true` a partir do segundo. Um valor diferente ou a presença da marca no primeiro compasso recebe um diagnóstico no caminho JSON do compasso. A aplicação mantém os limites válidos ao editar a lista.

A notação preserva LF, CRLF e CR como separadores de entrada e emite LF no texto canônico. As regras de barras, cabeçalhos, strings entre aspas, durações e `%` continuam as da V1. Editar somente os limites de linha reutiliza os compassos e eventos existentes, inclusive quando existem linhas ou compassos idênticos. A alteração de layout entra no histórico em uma operação e o mesmo texto canônico reaplicado é uma operação sem efeito.

Para o editor visual, a proposta é preservar a distribuição em linhas ao reordenar compassos entre posições existentes. Ao excluir o primeiro compasso de uma linha, o próximo ocupa o início dela. Uma linha esvaziada desaparece. Um compasso transferido para outra seção entra no fim da última linha, seguindo a inserção já existente. Um compasso adicionado no fim da seção entra em sua última linha. A seção criada visualmente começa com uma linha implícita.

Mapa visual, prévia e impressão usam os mesmos limites, com numeração de compassos contínua por seção. No A4, a quebra força um novo início de linha e cada linha pode se distribuir por mais de uma página. A impressão preserva a regra de manter título e primeiro compasso juntos quando couberem, compassos íntegros quando couberem, texto selecionável, orientações e modo monocromático existentes.

## Cópia de linha

**Regras aprovadas.** Duplicar linha e Adicionar N cópias inserem novas ocorrências da linha com o mesmo conteúdo musical efetivo, em ordem, imediatamente após a origem. Cada cópia forma uma linha explícita. A origem conserva compassos, eventos, IDs e propriedades. A aplicação valida o candidato integral e registra a operação em um único passo de Desfazer e Refazer. Cancelamento e erro preservam a versão confirmada.

- Copiar cifras, durações explícitas e indefinidas e anotações de acordes literalmente. Gerar IDs novos para compassos e eventos. Copiar a aparência por ocorrência para os novos IDs.
- Para cada `%` copiado, comparar o conteúdo efetivo original com o conteúdo que o compasso anterior da cópia forneceria. Preservar o `%` com um novo ID quando os conteúdos forem iguais.
- Quando o conteúdo divergir, materializar a sequência de acordes efetiva original, com IDs novos, durações exatas, anotações e aparência das ocorrências explícitas de origem, inclusive quando a resolução atravessa uma cadeia ou outra seção. Um `%` preservado mantém sua representação usual.
- Validar impactos em `%` existentes por ID e pedir confirmação se seu conteúdo efetivo mudar. Com a inserção adjacente e o conteúdo preservado, o último compasso da última cópia fornece ao primeiro `%` posterior o mesmo conteúdo que ele recebia da origem. Manter a verificação geral e exercitar o caso de mudança efetiva com uma operação estrutural que altere o predecessor.
- Desfazer volta ao estado anterior. Refazer restaura as mesmas ocorrências copiadas, com os mesmos IDs e propriedades.

Exemplo de referência. Depois de uma linha `C |`, duplicar a linha `% | G |` insere `C | G |`. A primeira ocorrência da linha original continua com `%`. Com `C@1/3 E |` seguido por `% | % | G@2 |`, a cópia vira `C@1/3 E | % | G@2 |`. O primeiro compasso da cópia restabelece o conteúdo original e o segundo pode manter `%`. Para uma linha com apenas `% | % |` cujo predecessor efetivo já é o mesmo no ponto de inserção, ambos os símbolos são preservados em cada cópia.

### Ações no mapa visual

**Decisão aprovada.** Um menu contextual discreto por linha intencional oferece as duas ações no mapa visual e usa a versão confirmada. Isso fixa a referência dos `%` no momento da operação. A alternativa considerada foi colocar as ações dentro do formulário visual, onde reordenar ou transferir compassos no rascunho poderia mudar essa referência antes de aplicar. Uma seção sem marca de quebra tem uma linha implícita. Uma linha que ocupa várias fileiras na tela mantém um único menu. A prévia A4 e a impressão exibem somente o mapa de leitura.

- **Duplicar linha** insere uma cópia imediatamente após a linha selecionada.
- **Adicionar N cópias** abre um diálogo com o campo **Quantidade de cópias adicionais**. Validar um inteiro de 1 a 20 antes de gerar IDs ou aplicar. O limite de 20 é uma proposta para aprovação junto ao plano, para limitar o tamanho de uma operação quando a seção inteira forma uma linha. Valor inválido mantém o diálogo aberto com um erro no campo. Cancelar preserva o mapa.
- Com alterações pendentes em rascunho, o menu continua acessível e mostra **Aplique ou descarte o rascunho antes de copiar esta linha.** As ações ficam indisponíveis. Verificar o bloqueio também no manipulador, inclusive na confirmação do diálogo de contagem. Um rascunho aberto sem mudanças permite as ações. A cópia mantém seu conteúdo e atualiza a revisão de referência dos editores de seção ou texto que estavam sem mudanças, seguindo o mecanismo já usado ao mudar ajustes de impressão.
- Usar um controle nativo de expansão e identificar a linha e a seção no nome acessível. O diálogo de contagem recebe foco no campo ao abrir, permite envio e cancelamento pelo teclado e devolve o foco ao controle da linha ao fechar. Ao duplicar diretamente, devolver o foco ao mesmo controle e anunciar a conclusão.

## Interface

- Renomear os controles para **Editar visualmente**, **Editar texto** e, como proposta de rótulo, **Mais opções**, com nome acessível associado à seção. Alinhar títulos e ações do formulário ao novo rótulo. Manter retorno de foco.
- Acrescentar um seletor nativo de cor ao campo hexadecimal do inspetor. Quando o texto for um hexadecimal válido, refletir a cor no seletor. A escolha no seletor atualiza o texto. Texto parcial é mantido enquanto o usuário digita e segue a validação atual ao aplicar. A amostra de fallback do controle nativo fica somente na interface enquanto o campo estiver vazio ou inválido.
- Comparar o formulário atual com uma proposta compacta usando os mesmos campos, ações, validação e ordem de teclado. Agrupar os campos curtos quando houver largura e recolher ações secundárias por compasso. Em telas estreitas, voltar a empilhar os campos. Um compasso com erro mantém o diagnóstico visível.

## Compatibilidade verificada

Com a exportação local de Bon Jovi, Always, o codec atual preservou o projeto no ciclo de decodificar, codificar e decodificar. A mesma exportação com `lineBreakBefore: true` no segundo compasso foi aceita pelo leitor antigo, que ignorou a marca e a omitiu na reexportação. A sondagem executou o codec local e expandiu em memória as duas propriedades de construtor de TypeScript exigidas pelo carregador do Node. Nenhum arquivo de implementação foi modificado.

A versão refinada deve ler arquivos V1 sem marca, preservar a marca no ciclo JSON e no salvamento local e validar seu tipo quando presente. Manter `schemaVersion: 1` com a extensão aditiva. Abrir e salvar no binário antigo perde somente o novo metadado de quebra. Sem o texto original, uma exportação anterior não contém informação suficiente para recuperar quebras já descartadas pela V1.
