/* Telão: receptor/player. Recebe comandos do controle via PeerJS e toca no
   YouTube IFrame API ou no Spotify Embed iFrame API. Itens de áudio aparecem no modo rádio. */
(function () {
  'use strict';

  var L = window.LinksTelao;
  var CHAVE_ID = 'telao.id';
  var CHAVE_VOLUME = 'telao.volume';
  var CHAVE_ATIVADO = 'telao.ativado';
  var ALFABETO = 'abcdefghjkmnpqrstuvwxyz23456789';
  var ID_TELAO_RE = /^telao-[a-z0-9]{8}$/;
  var REF_RE = /^[A-Za-z0-9_-]{1,40}$/;
  var MOVIMENTO_REDUZIDO = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- utilidades ----------
  function $(id) { return document.getElementById(id); }

  function lerLocal(chave) { try { return localStorage.getItem(chave); } catch (e) { return null; } }
  function gravarLocal(chave, valor) { try { localStorage.setItem(chave, valor); } catch (e) { /* sem armazenamento */ } }
  function lerSessao(chave) { try { return sessionStorage.getItem(chave); } catch (e) { return null; } }
  function gravarSessao(chave, valor) { try { sessionStorage.setItem(chave, valor); } catch (e) { /* sem armazenamento */ } }

  function gerarId() {
    var bytes = new Uint32Array(8);
    crypto.getRandomValues(bytes);
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += ALFABETO[bytes[i] % ALFABETO.length];
    return 'telao-' + s;
  }

  function obterId() {
    var id = lerLocal(CHAVE_ID);
    if (!id || !ID_TELAO_RE.test(id)) {
      id = gerarId();
      gravarLocal(CHAVE_ID, id);
    }
    return id;
  }

  function formatarTempo(s) {
    s = Math.max(0, Math.floor(s || 0));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), seg = s % 60;
    var mm = h ? String(m).padStart(2, '0') : String(m);
    return (h ? h + ':' : '') + mm + ':' + String(seg).padStart(2, '0');
  }

  var timerAviso = null;
  function mostrarAviso(texto) {
    var el = $('aviso');
    el.textContent = texto;
    el.classList.add('visivel');
    clearTimeout(timerAviso);
    timerAviso = setTimeout(function () { el.classList.remove('visivel'); }, 5000);
  }

  // ---------- estado ----------
  var meuId = obterId();
  var peer = null;
  var controle = null;          // conexão do controle ativo (só um por vez)
  var servidorOk = false;
  var bloqueado = false;        // mesmo ID aberto em outra aba
  var aguardandoId = false;     // esperando para tentar o ID de novo
  var tentativasId = 0;

  // ?auto=1 (atalho do Chrome com autoplay liberado): telão já ativado desde o início.
  try { if (new URLSearchParams(location.search).get('auto') === '1') gravarSessao('telao.auto', '1'); } catch (e) { /* ignorado */ }
  var modoAuto = lerSessao('telao.auto') === '1';
  if (modoAuto) document.body.classList.add('modo-auto');
  var ativado = modoAuto || lerSessao(CHAVE_ATIVADO) === '1';
  var modoCinema = false;
  var atual = null;             // item da fila + { ref, modo: null|true|false }
  var fila = [];                // itens
  var tocando = false;
  var carregamentoPendente = false;
  var esperandoInicio = false;
  var timerAutoplay = null;
  var volume = parseInt(lerLocal(CHAVE_VOLUME), 10);
  if (!(volume >= 0 && volume <= 100)) volume = 80;
  var metas = {};               // chave -> { title, artist, thumb }
  var ultimoEnvio = 0;

  // YouTube
  var player = null;
  var ytPronto = false;

  // Spotify
  var spApi = null;
  var spCtrl = null;
  var spPronto = false;
  var spScript = false;
  var spEstado = { pausado: true, pos: 0, dur: 0, em: 0 };
  var spUltimaPos = 0;
  var spIgnorarAte = 0;
  var timerFimSp = null;
  var avisoSpotifyMostrado = false;

  function modoRadio() {
    if (!atual) return false;
    return atual.modo === true || atual.modo === false ? atual.modo : !!atual.audio;
  }

  // ---------- QR code e textos ----------
  function urlControle() {
    return new URL('controle.html?tv=' + encodeURIComponent(meuId), location.href).href;
  }

  function desenharQR() {
    var alvo = $('qr');
    var url = urlControle();
    if (typeof qrcode !== 'function') {
      alvo.textContent = '';
      var aviso = document.createElement('div');
      aviso.style.cssText = 'color:#111;font:500 14px Inter,system-ui,sans-serif;padding:16px;word-break:break-all';
      aviso.textContent = 'Não foi possível gerar o QR code. Abra no celular: ' + url;
      alvo.appendChild(aviso);
      return;
    }
    var qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    var n = qr.getModuleCount();
    var margem = 2;
    var total = n + margem * 2;
    var d = '';
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (qr.isDark(r, c)) d += 'M' + (c + margem) + ' ' + (r + margem) + 'h1v1h-1z';
      }
    }
    alvo.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + ' ' + total +
      '" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="100%" height="100%" fill="#fff"/><path fill="#0b0d10" d="' + d + '"/></svg>';
  }

  function atualizarTextos() {
    $('codigo').textContent = meuId;
    $('canto-codigo').textContent = meuId;
    var base = new URL('controle.html', location.href);
    $('url-controle').textContent = base.host + base.pathname;
    desenharQR();
  }

  function atualizarCanto() {
    var ponto = $('canto-ponto');
    var texto = $('canto-status');
    ponto.className = 'ponto';
    if (bloqueado) {
      ponto.classList.add('erro');
      texto.textContent = 'Aberto em outra aba';
    } else if (!servidorOk) {
      texto.textContent = 'Conectando ao servidor';
    } else if (controle && controle.open) {
      ponto.classList.add('ok');
      texto.textContent = 'Controle conectado';
    } else {
      texto.textContent = 'Aguardando controle';
    }
  }

  function atualizarAtivacao() {
    $('bloco-ativar').hidden = ativado;
    $('ativado-ok').hidden = !ativado;
    var btn = $('btn-ativar');
    if (!ativado && atual) {
      btn.classList.add('chamando');
      $('ativar-dica').textContent = 'Algo foi enviado para tocar. Clique em Ativar telão para começar.';
    } else {
      btn.classList.remove('chamando');
      $('ativar-dica').textContent = 'Clique uma vez para permitir que os vídeos toquem com som.';
    }
  }

  function urlCss(u) { return u ? 'url("' + u + '")' : 'none'; }

  function mostrarTela() {
    var exibir = !!(atual && ativado && !bloqueado);
    var radio = exibir && modoRadio();
    var fonte = atual ? atual.source : '';
    var body = document.body;
    body.classList.toggle('modo-radio', radio);
    body.classList.toggle('fonte-spotify', exibir && fonte === 'spotify');
    body.classList.toggle('fonte-youtube', exibir && fonte === 'youtube');

    $('inicio').hidden = exibir;
    if (radio && $('radio').hidden) resetarLetreiro();
    $('radio').hidden = !radio;
    $('fundo-video').hidden = !(exibir && !radio);
    $('capa-borrada').style.backgroundImage = exibir && !radio && fonte === 'spotify' ? urlCss(atual.thumb) : 'none';
    $('yt-caixa').classList.toggle('ativo', exibir && fonte === 'youtube');
    $('sp-caixa').classList.toggle('ativo', exibir && fonte === 'spotify');

    atualizarAtivacao();
    atualizarRadio();
    atualizarCantoVisibilidade();
  }

  // O canto some enquanto toca e reaparece ao mexer o mouse.
  var timerCanto = null;
  function atualizarCantoVisibilidade() {
    var canto = $('canto');
    canto.classList.remove('apagado');
    clearTimeout(timerCanto);
    if (atual && ativado && tocando) {
      timerCanto = setTimeout(function () { canto.classList.add('apagado'); }, 4000);
    }
  }

  // ---------- metadados (título, artista, capa) ----------
  function aplicarMeta(item) {
    var m = metas[L.chave(item)];
    if (!m) return;
    if (m.title) item.title = m.title;
    if (m.artist) item.artist = m.artist;
    if (m.thumb) item.thumb = m.thumb;
  }

  function guardarMeta(chave, dados) {
    var m = metas[chave] || (metas[chave] = { title: '', artist: '', thumb: '' });
    if (dados.title) m.title = dados.title;
    if (dados.artist) m.artist = dados.artist;
    if (dados.thumb) m.thumb = dados.thumb;
    if (atual && L.chave(atual) === chave) aplicarMeta(atual);
    fila.forEach(function (item) { if (L.chave(item) === chave) aplicarMeta(item); });
    atualizarRadio();
    enviarEstado();
  }

  var buscandoMeta = {};
  function buscarMeta(item) {
    var chave = L.chave(item);
    if (item.title || item.thumb) guardarMeta(chave, item);
    var m = metas[chave];
    if ((m && m.title && (m.thumb || item.source === 'youtube')) || buscandoMeta[chave]) { aplicarMeta(item); return; }
    buscandoMeta[chave] = true;
    L.buscarMeta(item)
      .then(function (dados) { guardarMeta(chave, dados); })
      .catch(function () { /* fica sem título; o player pode informar depois */ })
      .then(function () { delete buscandoMeta[chave]; });
  }

  function publico(item) {
    return {
      source: item.source, id: item.id, kind: item.kind, audio: item.audio,
      title: item.title || '', artist: item.artist || '', thumb: item.thumb || ''
    };
  }

  // ---------- tempo ----------
  function tempos() {
    var posicao = 0, duracao = 0;
    if (!atual) return { pos: 0, dur: 0 };
    if (atual.source === 'youtube') {
      if (ytPronto) {
        try {
          posicao = player.getCurrentTime() || 0;
          duracao = player.getDuration() || 0;
        } catch (e) { /* player ainda carregando */ }
      }
    } else {
      posicao = spEstado.pos;
      duracao = spEstado.dur;
      if (!spEstado.pausado && spEstado.em) posicao += (Date.now() - spEstado.em) / 1000;
      if (duracao > 0) posicao = Math.min(posicao, duracao);
    }
    return { pos: posicao, dur: duracao };
  }

  // ---------- envio de estado ----------
  function estado() {
    var t = tempos();
    var cur = null;
    if (atual) {
      cur = publico(atual);
      cur.origin = L.origem(atual);
    }
    return {
      type: 'state',
      current: cur,
      radio: modoRadio(),
      playing: tocando,
      volume: volume,
      volumeControllable: !atual || atual.source !== 'spotify',
      position: Math.round(t.pos * 10) / 10,
      duration: Math.round(t.dur * 10) / 10,
      queue: fila.map(function (item) { var p = publico(item); p.origin = L.origem(item); return p; }),
      activated: ativado,
      fullscreen: emTelaCheia() || modoCinema
    };
  }

  function enviar(msg) {
    if (controle && controle.open) {
      try { controle.send(msg); } catch (e) { /* conexão caindo */ }
    }
  }

  function enviarEstado() {
    ultimoEnvio = Date.now();
    enviar(estado());
  }

  // A cada 2s enquanto toca; a cada ~8s parado, para o controle saber que a conexão está viva.
  setInterval(function () {
    if (!controle || !controle.open) return;
    if (tocando || Date.now() - ultimoEnvio > 8000) enviarEstado();
  }, 2000);

  function definirTocando(v) {
    if (tocando === v) return;
    tocando = v;
    atualizarRadio();
    atualizarCantoVisibilidade();
    enviarEstado();
  }

  // ---------- players: troca entre fontes ----------
  function pausarYouTube() {
    if (ytPronto) { try { player.pauseVideo(); } catch (e) { /* ignorado */ } }
  }
  function pararYouTube() {
    if (ytPronto) { try { player.stopVideo(); } catch (e) { /* ignorado */ } }
  }
  function pausarSpotify() {
    clearTimeout(timerFimSp); timerFimSp = null;
    if (spPronto && spCtrl) { try { spCtrl.pause(); } catch (e) { /* ignorado */ } }
  }

  function carregar() {
    if (!atual || bloqueado) return;
    if (!ativado) {
      carregamentoPendente = true;
      mostrarTela();
      return;
    }
    var item = atual;
    if (item.source === 'youtube') {
      pausarSpotify();
      if (!ytPronto) { carregamentoPendente = true; mostrarTela(); return; }
      carregamentoPendente = false;
      tocando = false;
      esperandoInicio = true;
      player.loadVideoById({ videoId: item.id });
      try { player.setVolume(volume); if (volume > 0) player.unMute(); } catch (e) { /* ignorado */ }
    } else {
      pausarYouTube();
      if (!spPronto) { carregamentoPendente = true; garantirSpotify(); mostrarTela(); return; }
      carregamentoPendente = false;
      tocando = false;
      esperandoInicio = true;
      spEstado = { pausado: true, pos: 0, dur: 0, em: 0 };
      spUltimaPos = 0;
      spIgnorarAte = Date.now() + 2500;
      clearTimeout(timerFimSp); timerFimSp = null;
      try {
        spCtrl.loadUri(L.uriSpotify(item));
        spCtrl.play();
      } catch (e) { /* o aviso de autoplay cobre */ }
      mostrarAvisoSpotify();
    }
    mostrarTela();
    clearTimeout(timerAutoplay);
    timerAutoplay = setTimeout(function () {
      // Se não começou a tocar, o navegador bloqueou o autoplay: pede um clique.
      if (esperandoInicio && atual === item) $('overlay-ativar').hidden = false;
    }, item.source === 'spotify' ? 7000 : 4000);
  }

  function tocarItem(item) {
    var anterior = atual;
    atual = item;
    if (anterior && anterior.source !== item.source) {
      if (anterior.source === 'youtube') pararYouTube(); else pausarSpotify();
    }
    aplicarMeta(atual);
    buscarMeta(atual);
    resetarLetreiro();
    carregar();
    enviarEstado();
  }

  function parar() {
    atual = null;
    tocando = false;
    esperandoInicio = false;
    carregamentoPendente = false;
    clearTimeout(timerAutoplay);
    $('overlay-ativar').hidden = true;
    pararYouTube();
    pausarSpotify();
    mostrarTela();
    enviarEstado();
  }

  function proximo() {
    if (fila.length) tocarItem(fila.shift());
    else parar();
  }

  function comecouATocar() {
    esperandoInicio = false;
    clearTimeout(timerAutoplay);
    $('overlay-ativar').hidden = true;
  }

  // ---------- YouTube ----------
  function aoMudarEstado(ev) {
    if (!atual || atual.source !== 'youtube') return;
    var S = YT.PlayerState;
    if (ev.data === S.PLAYING || ev.data === S.BUFFERING) comecouATocar();
    if (ev.data === S.PLAYING) {
      try {
        var dados = player.getVideoData();
        if (dados && dados.video_id === atual.id) {
          var chave = L.chave(atual);
          var m = metas[chave] || {};
          guardarMeta(chave, {
            title: m.title ? '' : (dados.title || ''),
            artist: m.artist ? '' : String(dados.author || '').replace(/\s+-\s+Topic$/i, '')
          });
        }
      } catch (e) { /* ignorado */ }
      definirTocando(true);
    } else if (ev.data === S.PAUSED || ev.data === S.ENDED || ev.data === S.CUED) {
      definirTocando(false);
    }
    if (ev.data === S.ENDED) proximo();
  }

  function aoErro(ev) {
    if (!atual || atual.source !== 'youtube') return;
    var codigo = ev && ev.data;
    var mensagem = (codigo === 101 || codigo === 150 || codigo === 153)
      ? 'Este vídeo não permite reprodução fora do YouTube'
      : (codigo === 2 || codigo === 100)
        ? 'Vídeo não encontrado ou indisponível'
        : 'Não foi possível tocar este vídeo';
    falhaItem(mensagem);
  }

  function falhaItem(mensagem) {
    mostrarAviso(mensagem + '. Pulando para o próximo.');
    enviar({ type: 'error', message: mensagem });
    esperandoInicio = false;
    clearTimeout(timerAutoplay);
    proximo();
  }

  window.onYouTubeIframeAPIReady = function () {
    var vars = { autoplay: 1, controls: 1, rel: 0, playsinline: 1, iv_load_policy: 3, fs: 0 };
    if (/^https?:$/.test(location.protocol)) vars.origin = location.origin;
    player = new YT.Player('player', {
      width: '100%',
      height: '100%',
      playerVars: vars,
      events: {
        onReady: function () {
          ytPronto = true;
          try { player.setVolume(volume); } catch (e) { /* ignorado */ }
          if (carregamentoPendente && atual && atual.source === 'youtube') carregar();
        },
        onStateChange: aoMudarEstado,
        onError: aoErro
      }
    });
  };

  (function carregarApiYouTube() {
    var s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = function () { mostrarAviso('Não foi possível carregar o player do YouTube. Verifique a internet e recarregue a página.'); };
    document.head.appendChild(s);
  })();

  // ---------- Spotify ----------
  // A API só é carregada quando aparece o primeiro item do Spotify.
  function garantirSpotify() {
    if (spApi) { criarControllerSpotify(); return; }
    if (spScript) return;
    spScript = true;
    window.onSpotifyIframeApiReady = function (IFrameAPI) {
      spApi = IFrameAPI;
      criarControllerSpotify();
    };
    var s = document.createElement('script');
    s.src = 'https://open.spotify.com/embed/iframe-api/v1';
    s.async = true;
    s.onerror = function () {
      spScript = false;
      if (atual && atual.source === 'spotify') falhaItem('Não foi possível carregar o player do Spotify');
    };
    document.head.appendChild(s);
  }

  function criarControllerSpotify() {
    if (spCtrl || !spApi || !atual || atual.source !== 'spotify') return;
    var el = $('sp-embed');
    var uriInicial = L.uriSpotify(atual);
    // O tamanho real vem do CSS da caixa (152px no rádio, 352px no modo vídeo).
    spApi.createController(el, { uri: uriInicial, width: '100%', height: 352 }, function (ctrl) {
      spCtrl = ctrl;
      function pronto() {
        if (spPronto) return;
        spPronto = true;
        if (carregamentoPendente && atual && atual.source === 'spotify') carregar();
      }
      ctrl.addListener('ready', pronto);
      setTimeout(pronto, 5000); // reserva, caso o evento 'ready' não chegue
      ctrl.addListener('playback_update', aoAtualizarSpotify);
      ctrl.addListener('playback_started', function () {
        // Álbum/playlist: começou a próxima faixa do próprio embed.
        clearTimeout(timerFimSp); timerFimSp = null;
        spIgnorarAte = Date.now() + 1500;
        if (atual && atual.source === 'spotify') comecouATocar();
      });
    });
  }

  function aoAtualizarSpotify(e) {
    var d = (e && e.data) || {};
    var pos = (Number(d.position) || 0) / 1000;
    var dur = (Number(d.duration) || 0) / 1000;
    spEstado = { pausado: !!d.isPaused, pos: pos, dur: dur, em: Date.now() };
    if (!atual || atual.source !== 'spotify') {
      // Não deveria tocar junto com o YouTube.
      if (!d.isPaused && spCtrl) { try { spCtrl.pause(); } catch (er) { /* ignorado */ } }
      return;
    }
    var rodando = !d.isPaused && !d.isBuffering;
    if (rodando) {
      comecouATocar();
      clearTimeout(timerFimSp); timerFimSp = null;
    }
    definirTocando(!d.isPaused);

    // Fim da faixa: posição chegou na duração, ou pausou no fim (ou voltou para 0 logo depois do fim).
    if (Date.now() > spIgnorarAte && dur > 0) {
      var noFim = pos >= dur - 1.2;
      var voltouDoFim = d.isPaused && pos < 1 && spUltimaPos >= dur - 2.5;
      if ((noFim && (d.isPaused || pos >= dur)) || voltouDoFim) agendarFimSpotify();
    }
    if (!d.isPaused) spUltimaPos = pos;
  }

  function agendarFimSpotify() {
    if (timerFimSp) return;
    var item = atual;
    // Álbum/playlist: espera um pouco para ver se o embed segue para a próxima faixa sozinho.
    var espera = (item.kind === 'track' || item.kind === 'episode') ? 1200 : 3500;
    timerFimSp = setTimeout(function () {
      timerFimSp = null;
      if (atual !== item) return;
      if (spEstado.pausado || (spEstado.dur > 0 && spEstado.pos >= spEstado.dur - 0.5)) proximo();
    }, espera);
  }

  function mostrarAvisoSpotify() {
    if (avisoSpotifyMostrado) return;
    avisoSpotifyMostrado = true;
    var el = $('nota-spotify');
    el.classList.add('visivel');
    setTimeout(function () { el.classList.remove('visivel'); }, 15000);
  }

  // ---------- rádio (visual) ----------
  var textoLetreiro = '';
  function resetarLetreiro() { textoLetreiro = ''; }

  function atualizarRadio() {
    var bx = $('boombox');
    if (!bx) return;
    var ativo = !!(atual && ativado && modoRadio());
    bx.classList.toggle('ligado', ativo);
    bx.classList.toggle('tocando', ativo && tocando);
    $('tecla-play').classList.toggle('apertada', ativo);
    $('tecla-pausa').classList.toggle('apertada', ativo && !tocando);
    if (!atual) { controlarAnimacao(); return; }

    var origem = L.origem(atual);
    $('lcd-fonte').textContent = origem.toUpperCase();
    $('lcd-estado').textContent = tocando ? 'PLAY' : 'PAUSE';
    $('lcd-st').className = tocando ? '' : 'apagado';
    $('moldura-legenda').textContent = 'Player oficial · ' + origem;
    if ($('radio').hidden) { controlarAnimacao(); return; }

    var titulo = atual.title || 'Carregando...';
    var texto = atual.artist ? titulo + '  -  ' + atual.artist : titulo;
    if (texto !== textoLetreiro) {
      textoLetreiro = texto;
      var caixa = $('lcd-letreiro');
      var span = $('lcd-texto');
      // Texto duplicado para o letreiro dar a volta sem emenda.
      span.textContent = texto + '   *   ';
      caixa.classList.remove('rolando');
      if (!MOVIMENTO_REDUZIDO && span.scrollWidth > caixa.clientWidth * 0.9) {
        span.textContent = texto + '   *   ' + texto + '   *   ';
        caixa.style.setProperty('--dur-letreiro', Math.max(8, texto.length * 0.32) + 's');
        caixa.classList.add('rolando');
      } else {
        span.textContent = texto;
      }
      $('etiqueta-titulo').textContent = (atual.artist || atual.title || 'Telão mix').slice(0, 40);
    }
    $('etiqueta').style.backgroundImage = urlCss(atual.thumb);
    atualizarTempoRadio();
    controlarAnimacao();
  }

  function atualizarTempoRadio() {
    if (!atual || $('radio').hidden) return;
    var t = tempos();
    $('lcd-tempo').textContent = formatarTempo(t.pos) + ' / ' + (t.dur > 0 ? formatarTempo(t.dur) : '--:--');
    var p = t.dur > 0 ? Math.min(1, Math.max(0, t.pos / t.dur)) : 0;
    $('boombox').style.setProperty('--progresso', p.toFixed(4));
  }
  setInterval(atualizarTempoRadio, 250);

  // O letreiro depende da largura: mede de novo ao redimensionar e quando a fonte pixel chegar.
  var timerResize = null;
  window.addEventListener('resize', function () {
    clearTimeout(timerResize);
    timerResize = setTimeout(function () { resetarLetreiro(); atualizarRadio(); }, 200);
  });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { resetarLetreiro(); atualizarRadio(); });
  }

  // Pulso dos alto-falantes e VU: não dá para ler o áudio de um iframe, então simula ~120bpm com variação.
  var animando = false;
  var proximaBatida = 0, ultimaBatida = 0, forca = 0, contagem = 0;
  var vuE = -48, vuD = -48;

  function controlarAnimacao() {
    var deve = !MOVIMENTO_REDUZIDO && !!atual && tocando && !$('radio').hidden;
    if (deve && !animando) {
      animando = true;
      proximaBatida = performance.now();
      requestAnimationFrame(quadro);
    } else if (!deve && animando) {
      animando = false;
    }
    if (!deve) repousar();
  }

  function repousar() {
    var bx = $('boombox');
    bx.style.setProperty('--pulso', '0');
    bx.style.setProperty('--vu-e', '-48deg');
    bx.style.setProperty('--vu-d', '-48deg');
    bx.classList.remove('pico');
    vuE = vuD = -48;
  }

  var ultimoQuadro = 0;
  function quadro(agora) {
    if (!animando) return;
    // ~30 quadros por segundo bastam e poupam TVs e aparelhos mais fracos.
    if (agora - ultimoQuadro < 32) { requestAnimationFrame(quadro); return; }
    ultimoQuadro = agora;
    if (agora >= proximaBatida) {
      contagem++;
      ultimaBatida = agora;
      var acento = contagem % 4 === 1 ? 0.25 : 0;
      forca = Math.min(1, 0.45 + Math.random() * 0.4 + acento);
      proximaBatida = agora + 500 * (0.92 + Math.random() * 0.16);
    }
    var env = forca * Math.exp(-(agora - ultimaBatida) / 150);
    var ruido = Math.random() * 0.12;
    var bx = $('boombox');
    bx.style.setProperty('--pulso', (env * 0.9 + ruido * 0.2).toFixed(3));
    var alvoE = -40 + (env * 0.8 + ruido + Math.random() * 0.15) * 75;
    var alvoD = -40 + (env * 0.75 + ruido + Math.random() * 0.18) * 75;
    vuE += (alvoE - vuE) * 0.35;
    vuD += (alvoD - vuD) * 0.35;
    bx.style.setProperty('--vu-e', vuE.toFixed(1) + 'deg');
    bx.style.setProperty('--vu-d', vuD.toFixed(1) + 'deg');
    bx.classList.toggle('pico', env > 0.72);
    requestAnimationFrame(quadro);
  }

  // ---------- comandos ----------
  function itemDaMensagem(msg) {
    var item = L.validarItem(msg.item);
    // Compatibilidade com controles antigos: { id } de vídeo do YouTube.
    if (!item && typeof msg.id === 'string') item = L.validarItem({ source: 'youtube', id: msg.id });
    if (!item) return null;
    item.ref = typeof msg.ref === 'string' && REF_RE.test(msg.ref) ? msg.ref : '';
    item.modo = null;
    return item;
  }

  function tratar(msg) {
    if (!msg || typeof msg !== 'object' || bloqueado) return;
    var item;
    var t;

    switch (msg.type) {
      case 'play':
        item = itemDaMensagem(msg);
        if (item) tocarItem(item);
        break;
      case 'queue':
        item = itemDaMensagem(msg);
        if (!item) break;
        if (!atual) { tocarItem(item); break; }
        aplicarMeta(item);
        fila.push(item);
        buscarMeta(item);
        enviarEstado();
        break;
      case 'jump': {
        // "Tocar agora" de um item que acabou de entrar na fila.
        var ref = typeof msg.ref === 'string' && REF_RE.test(msg.ref) ? msg.ref : null;
        var idx = -1;
        if (ref) fila.some(function (it, i) { if (it.ref === ref) { idx = i; return true; } return false; });
        if (idx >= 0) tocarItem(fila.splice(idx, 1)[0]);
        else enviarEstado();
        break;
      }
      case 'pause':
        if (!atual) break;
        if (atual.source === 'youtube') { if (ytPronto) player.pauseVideo(); }
        else if (spPronto) spCtrl.pause();
        break;
      case 'resume':
        if (!atual) break;
        if (carregamentoPendente) { carregar(); break; }
        if (atual.source === 'youtube') { if (ytPronto) player.playVideo(); }
        else if (spPronto) spCtrl.resume();
        break;
      case 'next':
        proximo();
        break;
      case 'prev':
        if (!atual) break;
        if (atual.source === 'youtube') { if (ytPronto) player.seekTo(0, true); }
        else if (spPronto) { spCtrl.seek(0); spUltimaPos = 0; spIgnorarAte = Date.now() + 1500; }
        setTimeout(enviarEstado, 300);
        break;
      case 'volume': {
        var v = Math.round(Number(msg.value));
        if (!(v >= 0 && v <= 100)) break;
        volume = v;
        gravarLocal(CHAVE_VOLUME, String(v));
        if (ytPronto) {
          try { player.setVolume(v); if (v > 0) player.unMute(); } catch (e) { /* ignorado */ }
        }
        enviarEstado();
        break;
      }
      case 'seek': {
        var delta = Number(msg.delta);
        if (!atual || !isFinite(delta)) break;
        t = tempos();
        var pos = t.pos + delta;
        if (t.dur > 0) pos = Math.min(pos, Math.max(0, t.dur - 1));
        pos = Math.max(0, pos);
        if (atual.source === 'youtube') { if (ytPronto) player.seekTo(pos, true); }
        else if (spPronto) {
          spCtrl.seek(Math.round(pos));
          spIgnorarAte = Date.now() + 1500;
          spEstado.pos = Math.round(pos); spEstado.em = Date.now();
        }
        setTimeout(enviarEstado, 300);
        break;
      }
      case 'mode':
        if (!atual || typeof msg.audio !== 'boolean') break;
        atual.modo = msg.audio;
        mostrarTela();
        enviarEstado();
        break;
      case 'remove': {
        var i = Number(msg.index);
        if (Number.isInteger(i) && i >= 0 && i < fila.length) fila.splice(i, 1);
        enviarEstado();
        break;
      }
      case 'clear':
        fila = [];
        enviarEstado();
        break;
      case 'fullscreen':
        alternarTelaCheia(true);
        break;
      case 'getState':
        enviarEstado();
        break;
    }
  }

  // ---------- PeerJS ----------
  function aceitarConexao(conn) {
    if (bloqueado) { try { conn.close(); } catch (e) { /* ignorado */ } return; }

    conn.on('open', function () {
      if (bloqueado) { try { conn.close(); } catch (e) { /* ignorado */ } return; }
      var antigo = controle;
      controle = conn;
      if (antigo && antigo !== conn) {
        try { antigo.send({ type: 'kicked' }); } catch (e) { /* ignorado */ }
        setTimeout(function () { try { antigo.close(); } catch (e) { /* ignorado */ } }, 600);
      }
      atualizarCanto();
      enviarEstado();
    });
    conn.on('data', function (msg) {
      if (conn === controle) tratar(msg);
    });
    conn.on('close', function () {
      if (conn === controle) { controle = null; atualizarCanto(); }
    });
    conn.on('error', function () { /* tratado no close */ });
  }

  function fecharControle() {
    if (controle) {
      var c = controle;
      controle = null;
      try { c.close(); } catch (e) { /* ignorado */ }
    }
  }

  // Várias abas do mesmo telão no mesmo navegador: a mais nova assume e as antigas param.
  var canalAbas = null;
  try { canalAbas = new BroadcastChannel('telao-abas'); } catch (e) { canalAbas = null; }
  if (canalAbas) {
    canalAbas.onmessage = function (e) {
      var d = e.data || {};
      if (d.tipo === 'assumir' && d.id === meuId && !bloqueado) bloquear();
    };
  }
  function avisarOutrasAbas() {
    if (canalAbas) { try { canalAbas.postMessage({ tipo: 'assumir', id: meuId }); } catch (e) { /* ignorado */ } }
  }

  function iniciarPeer() {
    avisarOutrasAbas();
    if (peer) {
      var velho = peer;
      peer = null;
      try { velho.destroy(); } catch (e) { /* ignorado */ }
    }
    servidorOk = false;
    atualizarCanto();

    var p = new Peer(meuId, { debug: 1 });
    peer = p;

    p.on('open', function () {
      if (p !== peer) return;
      servidorOk = true;
      tentativasId = 0;
      atualizarCanto();
    });
    p.on('connection', function (conn) {
      if (p !== peer) { try { conn.close(); } catch (e) { /* ignorado */ } return; }
      aceitarConexao(conn);
    });
    p.on('disconnected', function () {
      if (p !== peer) return;
      servidorOk = false;
      atualizarCanto();
      setTimeout(function () {
        if (p === peer && !bloqueado && !aguardandoId && !p.destroyed && p.disconnected) {
          try { p.reconnect(); } catch (e) { /* o vigia tenta de novo */ }
        }
      }, 1500);
    });
    p.on('error', function (err) {
      if (p !== peer) return;
      if (err && err.type === 'unavailable-id') {
        tentativasId++;
        servidorOk = false;
        if (tentativasId <= 5) {
          // Pode ser só a aba anterior desta mesma tela ainda sendo liberada após recarregar.
          aguardandoId = true;
          atualizarCanto();
          setTimeout(function () { aguardandoId = false; if (!bloqueado) iniciarPeer(); }, 3500);
        } else {
          bloquear();
        }
      }
      // Erros de rede/servidor: o evento 'disconnected' e o vigia cuidam da reconexão.
    });
  }

  // Vigia: garante que o telão volte ao servidor se cair.
  setInterval(function () {
    if (bloqueado || aguardandoId || !navigator.onLine) return;
    if (!peer || peer.destroyed) { iniciarPeer(); return; }
    if (peer.disconnected) { try { peer.reconnect(); } catch (e) { iniciarPeer(); } }
  }, 5000);

  window.addEventListener('online', function () {
    if (!bloqueado && peer && peer.disconnected && !peer.destroyed) {
      try { peer.reconnect(); } catch (e) { /* ignorado */ }
    }
  });

  function bloquear() {
    bloqueado = true;
    servidorOk = false;
    fecharControle();
    if (peer) { var p = peer; peer = null; try { p.destroy(); } catch (e) { /* ignorado */ } }
    fila = [];
    atual = null;
    tocando = false;
    carregamentoPendente = false;
    pararYouTube();
    pausarSpotify();
    $('overlay-ativar').hidden = true;
    $('overlay-bloqueado').hidden = false;
    mostrarTela();
    atualizarCanto();
  }

  function desbloquear() {
    bloqueado = false;
    tentativasId = 0;
    $('overlay-bloqueado').hidden = true;
    mostrarTela();
    iniciarPeer();
  }

  function novoCodigo() {
    meuId = gerarId();
    gravarLocal(CHAVE_ID, meuId);
    fecharControle();
    atualizarTextos();
    if (bloqueado) desbloquear(); else iniciarPeer();
  }

  // ---------- ativação e tela cheia ----------
  function ativar() {
    ativado = true;
    gravarSessao(CHAVE_ATIVADO, '1');
    $('overlay-ativar').hidden = true;
    try {
      var elFs = document.documentElement;
      var fnFs = elFs.requestFullscreen || elFs.webkitRequestFullscreen;
      if (fnFs && !emTelaCheia()) { var rFs = fnFs.call(elFs); if (rFs && rFs.catch) rFs.catch(function () { /* silencioso */ }); }
    } catch (e) { /* silencioso */ }
    if (atual && !carregamentoPendente) {
      if (atual.source === 'youtube' && ytPronto) { try { player.playVideo(); } catch (e) { /* ignorado */ } }
      else if (atual.source === 'spotify' && spPronto) { try { spCtrl.resume(); } catch (e) { /* ignorado */ } }
      else carregar();
    } else if (atual) {
      carregar();
    }
    mostrarTela();
    enviarEstado();
  }

  function emTelaCheia() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  var timerCentro = null;
  function esconderBotaoCentro() {
    clearTimeout(timerCentro);
    $('btn-tela-cheia-centro').hidden = true;
  }

  function atualizarBotaoTelaCheia() {
    var cheia = emTelaCheia();
    $('tc-texto').textContent = cheia ? 'Sair da tela cheia' : 'Tela cheia';
    $('tc-icone-entrar').toggleAttribute('hidden', cheia);
    $('tc-icone-sair').toggleAttribute('hidden', !cheia);
    if (cheia) {
      esconderBotaoCentro();
      if (modoCinema) { modoCinema = false; document.body.classList.remove('modo-cinema'); }
    }
    enviarEstado();
  }

  function definirCinema(ligado) {
    modoCinema = ligado;
    document.body.classList.toggle('modo-cinema', ligado);
    enviarEstado();
  }

  // doControle: pedido vindo do celular, sem clique na tela do telão; o navegador pode recusar a entrada.
  function alternarTelaCheia(doControle) {
    var doc = document;
    if (emTelaCheia()) {
      var sair = doc.exitFullscreen || doc.webkitExitFullscreen;
      if (sair) {
        var rs = sair.call(doc);
        if (rs && rs.catch) rs.catch(function () { /* ignorado */ });
      }
      return;
    }
    if (modoCinema) { definirCinema(false); return; }
    var el = doc.documentElement;
    var fn = el.requestFullscreen || el.webkitRequestFullscreen;
    var falhou = function () {
      if (doControle !== true) return;
      definirCinema(true);
      $('btn-tela-cheia-centro').hidden = false;
      clearTimeout(timerCentro);
      timerCentro = setTimeout(esconderBotaoCentro, 4000);
    };
    if (!fn) { falhou(); return; }
    try {
      var r = fn.call(el);
      if (r && r.catch) r.catch(falhou);
    } catch (e) { falhou(); }
  }

  // Botão flutuante: aparece com mouse/toque e some após 3 s parado.
  var timerBotaoTc = null;
  function mostrarBotaoTelaCheia() {
    var b = $('btn-tela-cheia');
    b.classList.add('visivel');
    clearTimeout(timerBotaoTc);
    timerBotaoTc = setTimeout(function () { b.classList.remove('visivel'); }, 3000);
  }

  $('btn-ativar').addEventListener('click', ativar);
  $('btn-ativar-overlay').addEventListener('click', ativar);
  $('btn-novo-codigo').addEventListener('click', novoCodigo);
  $('btn-tela-cheia').addEventListener('click', function () { alternarTelaCheia(); });
  $('btn-tela-cheia-centro').addEventListener('click', function () { esconderBotaoCentro(); alternarTelaCheia(); });
  document.addEventListener('fullscreenchange', atualizarBotaoTelaCheia);
  document.addEventListener('webkitfullscreenchange', atualizarBotaoTelaCheia);
  $('btn-bloqueado-tentar').addEventListener('click', desbloquear);
  $('btn-bloqueado-novo').addEventListener('click', novoCodigo);

  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'f' || e.key === 'F') { e.preventDefault(); alternarTelaCheia(); }
  });
  document.addEventListener('dblclick', function (e) {
    if (e.target.closest && e.target.closest('button')) return;
    alternarTelaCheia();
  });
  document.addEventListener('mousemove', atualizarCantoVisibilidade);
  ['mousemove', 'pointerdown', 'touchstart', 'keydown'].forEach(function (ev) {
    document.addEventListener(ev, mostrarBotaoTelaCheia, { passive: true });
  });

  // ---------- início ----------
  atualizarTextos();
  mostrarTela();
  atualizarCanto();
  if (!L) mostrarAviso('Não foi possível carregar o leitor de links. Recarregue a página.');
  if (typeof Peer !== 'function') {
    mostrarAviso('Não foi possível carregar a biblioteca de conexão. Verifique a internet e recarregue a página.');
  } else {
    iniciarPeer();
  }
})();
