# Telão

Transforme qualquer TV ou computador num telão controlado pelo celular, como o "Conectar à TV" do YouTube.
O telão mostra um QR code; o celular escaneia, vira controle remoto e envia vídeos do YouTube para tocar.

Site estático (HTML, CSS e JS puros), sem backend e sem build. A conexão entre os aparelhos usa o
[PeerJS](https://peerjs.com/) com o servidor público gratuito deles.

## Publicar no GitHub Pages

1. Crie um repositório no GitHub (por exemplo, `telao`) e envie todos os arquivos desta pasta para a raiz dele.
2. No repositório, abra **Settings > Pages**.
3. Em **Build and deployment**, escolha **Deploy from a branch**, selecione a branch `main` e a pasta `/ (root)`. Salve.
4. Em um ou dois minutos o site fica disponível em `https://SEU-USUARIO.github.io/telao/`.

Todos os caminhos são relativos, então funciona em qualquer subpasta. É preciso HTTPS (o GitHub Pages já usa) para
o QR code, a área de transferência e a instalação do controle funcionarem.

## Usar

**No PC ou na TV (o telão)**

1. Abra `https://SEU-USUARIO.github.io/telao/`.
2. Clique em **Ativar telão** (o navegador exige um clique para liberar o som).
3. Opcional: aperte **F** ou dê um duplo clique para tela cheia.

O código do telão fica salvo no navegador, então o celular só precisa parear uma vez.
Use **Gerar novo código** para trocar.

**No celular (o controle)**

1. Escaneie o QR code com a câmera (ou abra `controle.html` e digite o código).
2. Cole um link do YouTube e toque em **Tocar agora** ou **Adicionar à fila**.
3. Use os botões para pausar, pular, voltar 10s, avançar 10s e ajustar o volume.

**Compartilhar direto do app do YouTube (Android)**

No controle, use **Adicionar à tela inicial** (ou **Instalar controle**). Depois, no app do YouTube,
toque em **Compartilhar** e escolha **Telão**. O vídeo vai direto para o telão pareado.

## Observações

- Só um controle por vez: quando outro celular conecta, o anterior é desconectado.
- Se o mesmo telão for aberto em duas abas, a segunda fica parada com um aviso, para nunca tocarem juntas.
- Alguns vídeos não permitem reprodução fora do YouTube; nesses casos o telão pula para o próximo e avisa o controle.
- O servidor público do PeerJS é gratuito e às vezes fica instável; o app reconecta sozinho.
