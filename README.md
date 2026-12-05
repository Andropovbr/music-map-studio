# Music Map Studio

Editor web local de mapas de acordes para ensaios e apresentações, com exportação de projetos em JSON e impressão em A4 pelo navegador.

## Desenvolvimento

Fluxo previsto para a V1. Com Node.js e npm, instale as dependências do repositório e inicie o Vite com `npm run dev`.

## Distribuição offline

`npm run build` vai gerar `dist/`. O pacote de distribuição será um ZIP com essa pasta completa, incluindo `index.html` e todos os recursos que o aplicativo usa. O mesmo pacote será usado em Windows, Linux e macOS. Para executar o pacote, tenha um navegador moderno e um servidor HTTP estático local. O exemplo abaixo usa o Python 3 já instalado no computador. O servidor serve os arquivos compilados e escuta apenas no próprio computador.

1. Extraia o ZIP e abra um terminal na pasta `dist`, onde está `index.html`.
2. No Windows, execute `py -3 -m http.server 8765 --bind 127.0.0.1`. Se a instalação disponibilizar o comando `python`, use `python -m http.server 8765 --bind 127.0.0.1`. Em Linux e macOS, execute `python3 -m http.server 8765 --bind 127.0.0.1`.
3. Abra [Music Map Studio](http://127.0.0.1:8765/) no navegador. Mantenha o terminal aberto durante o uso. Para encerrar o servidor, pressione `Ctrl+C`.

O fluxo suportado é via HTTP local. O editor, os recursos visuais e a impressão funcionam com a internet desconectada. Para gerar um PDF, selecione a opção de salvar como PDF no diálogo de impressão do navegador.

## Salvamento automático e backup

Use sempre `http://127.0.0.1:8765/` no mesmo perfil do navegador para recuperar o último trabalho salvo automaticamente. O navegador separa o armazenamento por protocolo, endereço e porta. Por exemplo, abrir o aplicativo em `http://localhost:8765/` ou em outra porta mostra outro armazenamento. Se o último trabalho parecer ausente, volte ao endereço e ao perfil usados antes.

Exporte o projeto em JSON versionado para manter uma cópia ou transferi-lo para outro computador. Se precisar mudar o endereço ou a porta, exporte o JSON no endereço anterior e importe-o na nova origem.
