# Music Map Studio

Editor web local de mapas de acordes para ensaios e apresentações, com exportação de projetos em JSON e impressão em A4 pelo navegador.

## Desenvolvimento

Com Node.js 24 e npm, execute `npm ci` para instalar as dependências e `npm run dev` para iniciar o Vite.

Execute `npm test` para rodar os testes unitários e `npm run check` para verificar os tipos. Para os testes de navegador, instale Chromium, Firefox e WebKit com `npx playwright install` e execute `npm run test:e2e`.

## Distribuição offline

### Gerar o ZIP

No repositório, execute `npm ci` e `npm run build`. Depois, execute `python scripts/package_release.py` para gerar `release/music-map-studio-v1.1.0.zip` com `dist/` e este README na raiz. Use `py -3` no Windows ou `python3` no Linux e no macOS, conforme o comando disponível para Python 3.

### Executar o pacote extraído

O mesmo ZIP atende Windows, Linux e macOS. Prepare um navegador atualizado e o Python 3 antes de desconectar a internet. O servidor HTTP escuta apenas no próprio computador.

1. Extraia o ZIP e abra um terminal na pasta `dist`, onde está `index.html`.
2. No Windows, execute `py -3 -m http.server 8765 --bind 127.0.0.1`. Se a instalação disponibilizar o comando `python`, use `python -m http.server 8765 --bind 127.0.0.1`. Em Linux e macOS, execute `python3 -m http.server 8765 --bind 127.0.0.1`.
3. Abra [Music Map Studio](http://127.0.0.1:8765/) no navegador. Mantenha o terminal aberto durante o uso. Para encerrar o servidor, pressione `Ctrl+C`.

O fluxo suportado é via HTTP local. O editor, os recursos visuais e a impressão funcionam com a internet desconectada. Para gerar um PDF, selecione a opção de salvar como PDF no diálogo de impressão do navegador.

### Verificar o pacote

Execute `python -m unittest discover -s scripts -p test_package_release.py` para testar o empacotador. Sirva a pasta `dist/` extraída do ZIP conforme as instruções acima. Com os navegadores do Playwright instalados, execute `npm run test:offline` no repositório para verificar o fluxo do editor e a impressão com as requisições externas bloqueadas.

## Salvamento automático e backup

Use sempre `http://127.0.0.1:8765/` no mesmo perfil do navegador para recuperar o último trabalho salvo automaticamente. O navegador separa o armazenamento por protocolo, endereço e porta. Por exemplo, abrir o aplicativo em `http://localhost:8765/` ou em outra porta mostra outro armazenamento. Se o último trabalho parecer ausente, volte ao endereço e ao perfil usados antes.

Exporte o projeto em JSON versionado para manter uma cópia ou transferi-lo para outro computador. Se precisar mudar o endereço ou a porta, exporte o JSON no endereço anterior e importe-o na nova origem.
