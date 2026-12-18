/* Telão: receptor/player. Recebe comandos do controle via PeerJS e toca no YouTube IFrame API. */
(function () {
  'use strict';

  var CHAVE_ID = 'telao.id';
  var CHAVE_VOLUME = 'telao.volume';
  var CHAVE_ATIVADO = 'telao.ativado';
  var ALFABETO = 'abcdefghjkmnpqrstuvwxyz23456789';
  var ID_TELAO_RE = /^telao-[a-z0-9]{8}$/;
  var ID_VIDEO_RE = /^[A-Za-z0-9_-]{11}$/;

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

  var ativado = lerSessao(CHAVE_ATIVADO) === '1';
  var player = null;
  var playerPronto = false;
  var atual = null;             // { id, title }
  var fila = [];                // [{ id, title }]
  var tocando = false;
  var carregamentoPendente = false;
  var esperandoInicio = false;
  var timerAutoplay = null;
  var volume = parseInt(lerLocal(CHAVE_VOLUME), 10);
  if (!(volume >= 0 && volume <= 100)) volume = 80;
  var titulos = {};
  var ultimoEnvio = 0;

  // ---------- QR code e textos ----------
  function urlControle() {
    return new URL('controle.html?tv=' + encodeURIComponent(meuId), location.href).href;
  }

  function desenharQR() {
    var alvo = $('qr');
    var url = urlControle();
    if (typeof qrcode !== 'function') {
      alvo.innerHTML = '<div style="color:#111;font:500 14px Inter,system-ui,sans-serif;padding:16px;word-break:break-all">Não foi possível gerar o QR code. Abra no celular: ' + url + '</div>';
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
      $('ativar-dica').textContent = 'Um vídeo foi enviado. Clique em Ativar telão para começar a tocar.';
    } else {
      btn.classList.remove('chamando');
      $('ativar-dica').textContent = 'Clique uma vez para permitir que os vídeos toquem com som.';
    }
  }

  function mostrarTela() {
    var exibirPlayer = !!(atual && ativado && !bloqueado);
    $('player-wrap').hidden = !exibirPlayer;
    $('inicio').hidden = exibirPlayer;
    atualizarAtivacao();
    atualizarCantoVisibilidade();
  }

  // O canto some enquanto toca e reaparece ao mexer o mouse.
  var timerCanto = null;
  function atualizarCantoVisibilidade() {
    var canto = $('canto');
    canto.classList.remove('apagado');
    clearTimeout(timerCanto);
    if (!$('player-wrap').hidden && tocando) {
      timerCanto = setTimeout(function () { canto.classList.add('apagado'); }, 4000);
    }
  }

  // ---------- títulos ----------
  function tituloDe(id) { return titulos[id] || id; }

  function aplicarTitulo(id, titulo) {
    titulos[id] = titulo;
    if (atual && atual.id === id) atual.title = titulo;
    fila.forEach(function (item) { if (item.id === id) item.title = titulo; });
    enviarEstado();
  }

  var buscandoTitulo = {};
  function buscarTitulo(id) {
    if (titulos[id] || buscandoTitulo[id]) return;
    buscandoTitulo[id] = true;
    fetch('https://noembed.com/embed?url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id))
      .then(function (r) { return r.json(); })
      .then(function (dados) {
        if (dados && typeof dados.title === 'string' && dados.title) aplicarTitulo(id, dados.title);
      })
      .catch(function () { /* fica o ID como título */ })
      .then(function () { delete buscandoTitulo[id]; });
  }

  // ---------- envio de estado ----------
  function estado() {
    var posicao = 0, duracao = 0;
    if (playerPronto && atual) {
      try {
        posicao = player.getCurrentTime() || 0;
        duracao = player.getDuration() || 0;
      } catch (e) { /* player ainda carregando */ }
    }
    return {
      type: 'state',
      current: atual ? { id: atual.id, title: atual.title } : null,
      playing: tocando,
      volume: volume,
      position: Math.round(posicao * 10) / 10,
      duration: Math.round(duracao * 10) / 10,
      queue: fila.map(function (item) { return { id: item.id, title: item.title }; }),
      activated: ativado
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

  // ---------- player ----------
  function carregar() {
    if (!atual || bloqueado) return;
    if (!ativado || !playerPronto) {
      carregamentoPendente = true;
      mostrarTela();
      return;
    }
    carregamentoPendente = false;
    tocando = false;
    esperandoInicio = true;
    player.loadVideoById({ videoId: atual.id });
    try { player.setVolume(volume); if (volume > 0) player.unMute(); } catch (e) { /* ignorado */ }
    mostrarTela();
    clearTimeout(timerAutoplay);
    var idCarregado = atual.id;
    timerAutoplay = setTimeout(function () {
      // Se não começou a tocar, o navegador bloqueou o autoplay: pede um clique.
      if (esperandoInicio && atual && atual.id === idCarregado) $('overlay-ativar').hidden = false;
    }, 4000);
  }

  function tocarItem(item) {
    atual = { id: item.id, title: item.title || tituloDe(item.id) };
    buscarTitulo(item.id);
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
    if (playerPronto) { try { player.stopVideo(); } catch (e) { /* ignorado */ } }
    mostrarTela();
    enviarEstado();
  }

  function proximo() {
    if (fila.length) tocarItem(fila.shift());
    else parar();
  }

  function aoMudarEstado(ev) {
    var S = YT.PlayerState;
    if (ev.data === S.PLAYING || ev.data === S.BUFFERING) {
      esperandoInicio = false;
      $('overlay-ativar').hidden = true;
    }
    if (ev.data === S.PLAYING) {
      tocando = true;
      try {
        var dados = player.getVideoData();
        if (atual && dados && dados.title && dados.video_id === atual.id) aplicarTitulo(atual.id, dados.title);
      } catch (e) { /* ignorado */ }
    } else if (ev.data === S.PAUSED || ev.data === S.ENDED || ev.data === S.CUED) {
      tocando = false;
    }
    if (ev.data === S.ENDED) {
      proximo();
      return;
    }
    atualizarCantoVisibilidade();
    enviarEstado();
  }

  function aoErro(ev) {
    if (!atual) return;
    var codigo = ev && ev.data;
    var mensagem = (codigo === 101 || codigo === 150 || codigo === 153)
      ? 'Este vídeo não permite reprodução fora do YouTube'
      : (codigo === 2 || codigo === 100)
        ? 'Vídeo não encontrado ou indisponível'
        : 'Não foi possível tocar este vídeo';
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
          playerPronto = true;
          try { player.setVolume(volume); } catch (e) { /* ignorado */ }
          if (carregamentoPendente) carregar();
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

  // ---------- comandos ----------
  function tratar(msg) {
    if (!msg || typeof msg !== 'object' || bloqueado) return;
    var id = typeof msg.id === 'string' && ID_VIDEO_RE.test(msg.id) ? msg.id : null;

    switch (msg.type) {
      case 'play':
        if (id) tocarItem({ id: id });
        break;
      case 'queue':
        if (!id) break;
        if (!atual) { tocarItem({ id: id }); break; }
        fila.push({ id: id, title: tituloDe(id) });
        buscarTitulo(id);
        enviarEstado();
        break;
      case 'pause':
        if (playerPronto && atual) player.pauseVideo();
        break;
      case 'resume':
        if (playerPronto && atual) {
          if (carregamentoPendente) carregar(); else player.playVideo();
        }
        break;
      case 'next':
        proximo();
        break;
      case 'prev':
        if (playerPronto && atual) { player.seekTo(0, true); setTimeout(enviarEstado, 300); }
        break;
      case 'volume': {
        var v = Math.round(Number(msg.value));
        if (!(v >= 0 && v <= 100)) break;
        volume = v;
        gravarLocal(CHAVE_VOLUME, String(v));
        if (playerPronto) {
          try { player.setVolume(v); if (v > 0) player.unMute(); } catch (e) { /* ignorado */ }
        }
        enviarEstado();
        break;
      }
      case 'seek': {
        var delta = Number(msg.delta);
        if (!playerPronto || !atual || !isFinite(delta)) break;
        var pos = (player.getCurrentTime() || 0) + delta;
        var dur = player.getDuration() || 0;
        if (dur > 0) pos = Math.min(pos, Math.max(0, dur - 1));
        player.seekTo(Math.max(0, pos), true);
        setTimeout(enviarEstado, 300);
        break;
      }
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

  function iniciarPeer() {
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
        if (tentativasId <= 2) {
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
    if (playerPronto) { try { player.stopVideo(); } catch (e) { /* ignorado */ } }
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
    if (playerPronto && atual && !carregamentoPendente) {
      try { player.playVideo(); } catch (e) { /* ignorado */ }
    } else if (atual) {
      carregar();
    }
    mostrarTela();
    enviarEstado();
  }

  function alternarTelaCheia() {
    var doc = document;
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc);
    } else {
      var el = doc.documentElement;
      var fn = el.requestFullscreen || el.webkitRequestFullscreen;
      if (fn) {
        var r = fn.call(el);
        if (r && r.catch) r.catch(function () { /* recusado */ });
      }
    }
  }

  $('btn-ativar').addEventListener('click', ativar);
  $('btn-ativar-overlay').addEventListener('click', ativar);
  $('btn-novo-codigo').addEventListener('click', novoCodigo);
  $('btn-tela-cheia').addEventListener('click', alternarTelaCheia);
  $('btn-bloqueado-tentar').addEventListener('click', desbloquear);
  $('btn-bloqueado-novo').addEventListener('click', novoCodigo);

  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'f' || e.key === 'F') { e.preventDefault(); alternarTelaCheia(); }
  });
  document.addEventListener('dblclick', alternarTelaCheia);
  document.addEventListener('mousemove', atualizarCantoVisibilidade);

  // ---------- início ----------
  atualizarTextos();
  mostrarTela();
  atualizarCanto();
  if (typeof Peer !== 'function') {
    mostrarAviso('Não foi possível carregar a biblioteca de conexão. Verifique a internet e recarregue a página.');
  } else {
    iniciarPeer();
  }
})();
