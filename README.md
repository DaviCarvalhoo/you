# Telão

Transforme qualquer TV ou computador num telão controlado pelo celular, como o "Conectar à TV" do YouTube.
O telão mostra um QR code; o celular escaneia, vira controle remoto e envia vídeos e músicas para tocar.

Site estático (HTML, CSS e JS puros), sem backend e sem build. A conexão entre os aparelhos usa o
[PeerJS](https://peerjs.com/) com o servidor público gratuito deles.

## Fontes suportadas

| Fonte | Links aceitos | Como aparece no telão |
| --- | --- | --- |
| YouTube | `youtube.com/watch?v=`, `youtu.be/`, `/shorts/`, `/live/`, `/embed/`, `m.youtube.com` | Vídeo em tela cheia |
| YouTube Music | `music.youtube.com/watch?v=` | Modo rádio (com o player do YouTube pequeno embaixo) |
| Spotify | `open.spotify.com/track/`, `/album/`, `/playlist/`, `/episode/`, `/show/` (com ou sem `intl-xx/` e `?si=`), URIs `spotify:track:...` | Modo rádio (com o player do Spotify embaixo) |

Links curtos do Spotify (`spotify.link/...` e `spotify.app.link/...`) são resolvidos quando possível. Se não der,
o controle mostra: "Abra esse link no navegador e compartilhe de lá".

No controle, a chave **Modo rádio** troca entre rádio e vídeo para o item que está tocando.

### Spotify: entre na sua conta no navegador do telão

O Spotify só toca músicas inteiras se o navegador do telão estiver logado numa conta do Spotify (gratuita ou
Premium). Sem login, o player do Spotify toca só uma prévia de 30 segundos e o telão passa para o próximo item.
Para entrar, abra `https://open.spotify.com` no mesmo navegador do telão e faça login uma vez.

O volume do Spotify não pode ser controlado pelo site: ajuste no aparelho (TV, caixa de som ou computador).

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
2. Cole um link do YouTube, YouTube Music ou Spotify e toque em **Tocar agora** ou **Adicionar à fila**.
3. Use os botões para pausar, pular, voltar 10s, avançar 10s e ajustar o volume.

**Compartilhar direto dos apps (só Android, com o controle instalado)**

No controle, use **Adicionar à tela inicial** (ou **Instalar controle**). Depois, no app do YouTube, YouTube Music
ou Spotify, toque em **Compartilhar** e escolha **Telão**. Não há perguntas:

- se nada estiver tocando, começa a tocar na hora;
- se algo estiver tocando, entra na fila e aparece um aviso "Adicionado à fila" com o botão **Tocar agora**;
- se o controle ainda não estiver pareado, o item fica guardado, a tela de parear aparece e ele é enviado assim que conectar.

O compartilhamento direto usa o Web Share Target, que só existe no Chrome/Edge para Android. No iPhone, copie o link
e cole no controle.

## Modo rádio

Itens de áudio (YouTube Music e Spotify) aparecem como um rádio boombox desenhado em HTML/CSS, com alto-falantes que
pulsam, fita girando, VU meters e o título rolando no display. O pulso é simulado (por volta de 120 bpm), porque o site
não tem acesso ao áudio dos players. O player oficial continua visível numa faixa sob o rádio, como exigem as regras
do YouTube e do Spotify. Com "reduzir movimento" ligado no sistema, as animações ficam paradas.

## Testes

```
node tests/links.test.js
```

## Observações

- Só um controle por vez: quando outro celular conecta, o anterior é desconectado.
- Se o mesmo telão for aberto em duas abas, a segunda fica parada com um aviso, para nunca tocarem juntas.
- Alguns vídeos não permitem reprodução fora do YouTube; nesses casos o telão pula para o próximo e avisa o controle.
- Em álbuns e playlists do Spotify, o próprio player segue as faixas; o botão "próximo" do controle vai para o próximo item da fila do Telão.
- O servidor público do PeerJS é gratuito e às vezes fica instável; o app reconecta sozinho.
