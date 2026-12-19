/* Telão: controle remoto no celular. Conecta ao telão via PeerJS e envia comandos. */
(function () {
  'use strict';

  var L = window.LinksTelao;
  var CHAVE_TV = 'telao.pareado';
  var CHAVE_PENDENTE = 'telao.pendente';
  var VALIDADE_PENDENTE = 15 * 60 * 1000;
  var ID_TELAO_RE = /^telao-[a-z0-9]{8}$/;
  var TIMEOUT_CONEXAO = 12000;
  var LIMITE_SILENCIO = 25000;

  function $(id) { return document.getElementById(id); }
  function lerLocal(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function gravarLocal(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignorado */ } }
  function apagarLocal(k) { try { localStorage.removeItem(k); } catch (e) { /* ignorado */ } }

  function normalizarCodigo(s) {
    if (!s) return null;
    s = String(s).trim().toLowerCase();
    var m = s.match(/[?&]tv=([a-z0-9-]+)/);
    if (m) s = m[1];
    s = s.replace(/\s+/g, '');
    if (s.indexOf('telao-') !== 0) s = 'telao-' + s;
    return ID_TELAO_RE.test(s) ? s : null;
  }

  function thumb(item) {
    var u = item && L.limparThumb(item.thumb);
    return u ? 'url("' + u + '")' : 'none';
  }

  function gerarRef() {
    var b = new Uint32Array(2);
    crypto.getRandomValues(b);
    return b[0].toString(36) + b[1].toString(36);
  }

  function classeOrigem(item) {
    if (item.source === 'spotify') return 'tag-spotify';
    return item.audio ? 'tag-ytmusic' : 'tag-youtube';
  }

  // Tags "Áudio" e origem (YouTube, YouTube Music, Spotify).
  function preencherTags(el, item) {
    el.textContent = '';
    if (item.audio) {
      var a = document.createElement('span');
      a.className = 'tag tag-audio';
      a.textContent = 'Áudio';
      el.appendChild(a);
    }
    var o = document.createElement('span');
    o.className = 'tag ' + classeOrigem(item);
    o.textContent = L.origem(item);
    el.appendChild(o);
  }

  function formatarTempo(s) {
    s = Math.max(0, Math.floor(s || 0));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), seg = s % 60;
    var mm = h ? String(m).padStart(2, '0') : String(m);
    return (h ? h + ':' : '') + mm + ':' + String(seg).padStart(2, '0');
  }

  var timerToast = null;
  function toast(texto, erro) {
    var el = $('toast');
    el.textContent = texto;
    el.className = 'toast visivel' + (erro ? ' erro' : '');
    clearTimeout(timerToast);
    timerToast = setTimeout(function () { el.className = 'toast' + (erro ? ' erro' : ''); }, erro ? 4500 : 2200);
  }

  // ---------- parâmetros da URL (pareamento e Web Share Target) ----------
  var params = new URLSearchParams(location.search);
  var tvDaUrl = normalizarCodigo(params.get('tv'));
  if (tvDaUrl) gravarLocal(CHAVE_TV, tvDaUrl);

  // Item compartilhado esperando para ir ao telão. Fica salvo para sobreviver ao pareamento
  // (escanear o QR abre a página de novo).
  var pendente = null;
  var resolvendoCompartilhado = false;

  function salvarPendente(item) {
    try { localStorage.setItem(CHAVE_PENDENTE, JSON.stringify({ item: item, em: Date.now() })); } catch (e) { /* ignorado */ }
  }
  function apagarPendente() { apagarLocal(CHAVE_PENDENTE); }
  function lerPendente() {
    try {
      var d = JSON.parse(lerLocal(CHAVE_PENDENTE) || 'null');
      if (!d || Date.now() - d.em > VALIDADE_PENDENTE) { apagarPendente(); return null; }
      return L.validarItem(d.item);
    } catch (e) { return null; }
  }

  var compartilhouAgora = params.has('url') || params.has('text') || params.has('title');
  if (compartilhouAgora) {
    // O app pode mandar o link em qualquer um dos campos, junto com texto.
    var textoCompartilhado = ['url', 'text', 'title'].map(function (k) { return params.get(k) || ''; }).join('\n');
    var limpa = location.pathname + (params.get('tv') ? '?tv=' + encodeURIComponent(params.get('tv')) : '');
    history.replaceState(null, '', limpa);
    resolvendoCompartilhado = true;
    L.resolver(textoCompartilhado)
      .then(function (item) {
        pendente = item;
        salvarPendente(item);
      })
      .catch(function (err) {
        setTimeout(function () { toast(err.message || L.MSG_NADA, true); }, 300);
      })
      .then(function () {
        resolvendoCompartilhado = false;
        processarPendente();
      });
  } else {
    pendente = lerPendente();
  }

  // ---------- estado ----------
  var tvId = normalizarCodigo(lerLocal(CHAVE_TV));
  var peer = null;
  var conn = null;
  var conectado = false;
  var expulso = false;
  var tentativa = 0;
  var timerReconexao = null;
  var timerTimeout = null;
  var ultimoContato = 0;
  var estado = null;
  var estadoRecebidoEm = 0;
  var aguardandoPrimeiroEstado = false;

  // ---------- telas ----------
  function mostrarParear() {
    $('tela-parear').hidden = false;
    $('tela-controle').hidden = true;
    $('pilula').hidden = true;
    $('dica-parear-compartilhado').hidden = !(pendente || resolvendoCompartilhado);
    $('campo-codigo').value = '';
  }

  function mostrarControle() {
    $('tela-parear').hidden = true;
    $('tela-controle').hidden = false;
    $('pilula').hidden = false;
    $('rodape-codigo').textContent = 'Telão: ' + tvId;
  }

  function definirStatus(tipo, sub) {
    var ponto = $('pilula-ponto');
    var texto = $('pilula-texto');
    ponto.className = 'ponto';
    var cartao = $('cartao-status');
    cartao.hidden = true;
    if (tipo === 'conectado') {
      ponto.classList.add('ok');
      texto.textContent = 'Conectado';
    } else if (tipo === 'conectando') {
      texto.textContent = 'Conectando';
    } else if (tipo === 'offline') {
      ponto.classList.add('erro');
      texto.textContent = 'Telão offline';
      cartao.hidden = false;
      $('status-texto').textContent = 'Telão offline';
      $('status-sub').textContent = sub || 'Verifique se a página do telão está aberta.';
    } else if (tipo === 'expulso') {
      ponto.classList.add('erro');
      texto.textContent = 'Desconectado';
    }
    atualizarHabilitados();
  }

  function atualizarHabilitados() {
    var temLink = !!L.analisar($('campo-link').value);
    $('btn-tocar').disabled = !conectado || !temLink || enviandoLink;
    $('btn-fila').disabled = !conectado || !temLink || enviandoLink;
    var temAtual = !!(conectado && estado && estado.current);
    ['ctl-prev', 'ctl-menos10', 'ctl-play', 'ctl-mais10'].forEach(function (id) { $(id).disabled = !temAtual; });
    $('ctl-next').disabled = !temAtual;
    var semVolume = !!(estado && estado.current && estado.volumeControllable === false);
    $('volume').disabled = !conectado || semVolume;
    $('volume-valor').hidden = semVolume;
    $('volume-nota').hidden = !semVolume;
    $('modo-radio').disabled = !temAtual;
    $('btn-limpar').disabled = !conectado;
    $('btn-tela-cheia').disabled = !conectado;
  }

  // ---------- conexão ----------
  function limparTimers() {
    clearTimeout(timerReconexao); timerReconexao = null;
    clearTimeout(timerTimeout); timerTimeout = null;
  }

  function fecharConn() {
    if (conn) {
      var c = conn;
      conn = null;
      try { c.close(); } catch (e) { /* ignorado */ }
    }
    conectado = false;
  }

  function criarPeer() {
    if (peer) {
      var velho = peer;
      peer = null;
      try { velho.destroy(); } catch (e) { /* ignorado */ }
    }
    var p = new Peer({ debug: 1 });
    peer = p;
    p.on('open', function () {
      if (p !== peer) return;
      abrirConexao();
    });
    p.on('disconnected', function () {
      if (p !== peer) return;
      // A conexão de dados com o telão pode continuar viva; só religa ao servidor.
      setTimeout(function () {
        if (p === peer && !p.destroyed && p.disconnected) { try { p.reconnect(); } catch (e) { /* ignorado */ } }
      }, 1000);
    });
    p.on('error', function (err) {
      if (p !== peer) return;
      var tipo = err && err.type;
      if (tipo === 'peer-unavailable') falhou('O telão não está aberto ou está sem internet.');
      else if (tipo === 'network' || tipo === 'server-error' || tipo === 'socket-error' || tipo === 'socket-closed') falhou('Sem conexão com o servidor.');
      else if (tipo === 'browser-incompatible') falhou('Este navegador não suporta a conexão.');
      else if (!conectado) falhou();
    });
  }

  function conectar() {
    limparTimers();
    expulso = false;
    $('banner-expulso').hidden = true;
    if (!tvId) return;
    if (typeof Peer !== 'function') {
      definirStatus('offline', 'Não foi possível carregar a biblioteca de conexão.');
      return;
    }
    definirStatus('conectando');
    if (!peer || peer.destroyed) {
      criarPeer();
    } else if (peer.disconnected) {
      try { peer.reconnect(); } catch (e) { criarPeer(); }
    } else if (peer.open) {
      abrirConexao();
    }
    // Se o peer ainda está abrindo, o evento 'open' chama abrirConexao.
  }

  function abrirConexao() {
    if (!tvId || expulso) return;
    if (conn && conn.open) return;
    fecharConn();
    definirStatus('conectando');

    if (!peer || peer.destroyed || peer.disconnected) { falhou('Sem conexão com o servidor.'); return; }
    var c = peer.connect(tvId, { reliable: true });
    if (!c) { falhou('Sem conexão com o servidor.'); return; }
    conn = c;
    clearTimeout(timerTimeout);
    timerTimeout = setTimeout(function () {
      if (c === conn && !c.open) falhou('O telão não respondeu.');
    }, TIMEOUT_CONEXAO);

    c.on('open', function () {
      if (c !== conn) return;
      clearTimeout(timerTimeout);
      conectado = true;
      tentativa = 0;
      ultimoContato = Date.now();
      aguardandoPrimeiroEstado = true;
      definirStatus('conectado');
      enviar({ type: 'getState' });
    });
    c.on('data', function (msg) {
      if (c !== conn) return;
      ultimoContato = Date.now();
      receber(msg);
    });
    c.on('close', function () {
      if (c !== conn) return;
      conn = null;
      conectado = false;
      if (expulso) return;
      falhou('A conexão com o telão caiu.');
    });
    c.on('error', function () { /* o close trata */ });
  }

  function falhou(motivo) {
    if (expulso || !tvId) return;
    fecharConn();
    clearTimeout(timerTimeout);
    if (timerReconexao) return;
    var atraso = Math.min(30000, 1000 * Math.pow(2, tentativa));
    tentativa++;
    var seg = Math.round(atraso / 1000);
    definirStatus('offline', (motivo ? motivo + ' ' : '') + 'Nova tentativa em ' + seg + 's.');
    timerReconexao = setTimeout(function () { timerReconexao = null; conectar(); }, atraso);
  }

  function enviar(msg) {
    if (!conn || !conn.open) { toast('Sem conexão com o telão', true); return false; }
    try { conn.send(msg); return true; } catch (e) { toast('Falha ao enviar para o telão', true); return false; }
  }

  // Vigia: se o telão ficar mudo por muito tempo, considera a conexão perdida.
  setInterval(function () {
    if (conectado && conn && Date.now() - ultimoContato > LIMITE_SILENCIO) {
      var c = conn;
      conn = null;
      conectado = false;
      try { c.close(); } catch (e) { /* ignorado */ }
      falhou('O telão parou de responder.');
    }
  }, 5000);

  function reconectarAgora() {
    if (!tvId || expulso) return;
    if (conectado && conn && conn.open) return;
    tentativa = 0;
    limparTimers();
    conectar();
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') {
      reconectarAgora();
      if (conectado) enviar({ type: 'getState' });
    }
  });
  window.addEventListener('online', reconectarAgora);

  // ---------- mensagens do telão ----------
  function receber(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'state') {
      estado = msg;
      estadoRecebidoEm = Date.now();
      renderizar();
      if (aguardandoPrimeiroEstado) {
        aguardandoPrimeiroEstado = false;
        processarPendente();
      }
    } else if (msg.type === 'kicked') {
      expulso = true;
      conectado = false;
      limparTimers();
      $('banner-expulso').hidden = false;
      definirStatus('expulso');
    } else if (msg.type === 'error') {
      toast(msg.message || 'Erro no telão', true);
    }
  }

  // Compartilhar sem perguntar: nada tocando -> toca já; algo tocando -> entra na fila com "Tocar agora".
  // Sem telão pareado, o item fica guardado até parear.
  function processarPendente() {
    if (!pendente) return;
    if (!tvId) { mostrarParear(); return; }
    if (!conectado || !estado || aguardandoPrimeiroEstado) return; // envia quando chegar o primeiro estado
    var item = pendente;
    pendente = null;
    apagarPendente();
    if (estado.current) {
      var ref = gerarRef();
      if (enviar({ type: 'queue', item: item, ref: ref })) mostrarAvisoFila(ref);
      else { pendente = item; salvarPendente(item); }
    } else {
      if (enviar({ type: 'play', item: item })) toast('Tocando no telão');
      else { pendente = item; salvarPendente(item); }
    }
  }

  var timerAvisoFila = null;
  var refAvisoFila = null;
  function mostrarAvisoFila(ref) {
    refAvisoFila = ref;
    $('aviso-fila').classList.add('visivel');
    clearTimeout(timerAvisoFila);
    timerAvisoFila = setTimeout(esconderAvisoFila, 6000);
  }
  function esconderAvisoFila() {
    clearTimeout(timerAvisoFila);
    $('aviso-fila').classList.remove('visivel');
    refAvisoFila = null;
  }

  // ---------- renderização ----------
  var arrastandoVolume = false;

  function renderizar() {
    var e = estado || {};
    var atual = e.current;

    $('agora').hidden = !atual;
    $('agora-vazio').hidden = !!atual;
    $('progresso').hidden = !atual;
    $('linha-radio').hidden = !atual;
    if (atual) {
      $('agora-thumb').style.backgroundImage = thumb(atual);
      $('agora-thumb').classList.toggle('quadrada', atual.source === 'spotify');
      $('agora-titulo').textContent = atual.title || 'Carregando título...';
      $('agora-artista').textContent = atual.artist || '';
      $('agora-artista').hidden = !atual.artist;
      preencherTags($('agora-meta'), atual);
      $('modo-radio').checked = !!e.radio;
    }
    var cheia = !!e.fullscreen;
    $('tc-texto').textContent = cheia ? 'Sair da tela cheia' : 'Tela cheia';
    $('tc-icone-entrar').toggleAttribute('hidden', cheia);
    $('tc-icone-sair').toggleAttribute('hidden', !cheia);
    $('icone-play').toggleAttribute('hidden', !!e.playing);
    $('icone-pausa').toggleAttribute('hidden', !e.playing);
    $('ctl-play').setAttribute('aria-label', e.playing ? 'Pausar' : 'Tocar');
    $('banner-ativar').hidden = !(conectado && atual && e.activated === false);

    if (!arrastandoVolume && typeof e.volume === 'number') {
      $('volume').value = e.volume;
      $('volume-valor').textContent = e.volume;
    }

    var fila = Array.isArray(e.queue) ? e.queue : [];
    var lista = $('fila');
    lista.textContent = '';
    fila.forEach(function (item, i) {
      var li = document.createElement('li');
      var t = document.createElement('div');
      t.className = 'thumb' + (item.source === 'spotify' ? ' quadrada' : '');
      t.style.backgroundImage = thumb(item);
      var info = document.createElement('div');
      info.className = 'fila-info';
      var titulo = document.createElement('div');
      titulo.className = 'fila-titulo';
      titulo.textContent = item.title || 'Carregando título...';
      var tags = document.createElement('div');
      tags.className = 'fila-meta';
      preencherTags(tags, item);
      info.appendChild(titulo);
      info.appendChild(tags);
      var rem = document.createElement('button');
      rem.className = 'btn-remover';
      rem.type = 'button';
      rem.setAttribute('aria-label', 'Remover da fila');
      rem.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
      rem.addEventListener('click', function () { enviar({ type: 'remove', index: i }); });
      li.appendChild(t);
      li.appendChild(info);
      li.appendChild(rem);
      lista.appendChild(li);
    });
    $('fila-titulo').textContent = fila.length ? 'Fila (' + fila.length + ')' : 'Fila';
    $('fila-vazia').hidden = fila.length > 0;
    $('btn-limpar').hidden = fila.length === 0;

    atualizarProgresso();
    atualizarHabilitados();
  }

  function atualizarProgresso() {
    var e = estado;
    if (!e || !e.current) return;
    var pos = e.position || 0;
    if (e.playing && conectado) pos += (Date.now() - estadoRecebidoEm) / 1000;
    var dur = e.duration || 0;
    if (dur > 0) pos = Math.min(pos, dur);
    $('tempo-pos').textContent = formatarTempo(pos);
    $('tempo-dur').textContent = dur > 0 ? formatarTempo(dur) : '--:--';
    $('barra').style.width = dur > 0 ? (pos / dur * 100).toFixed(2) + '%' : '0';
  }
  setInterval(atualizarProgresso, 500);

  // ---------- ações ----------
  var enviandoLink = false;
  function enviarLink(tipo) {
    var texto = $('campo-link').value;
    if (!L.analisar(texto)) { toast(L.MSG_NADA, true); return; }
    enviandoLink = true;
    atualizarHabilitados();
    L.resolver(texto)
      .then(function (item) {
        if (enviar({ type: tipo, item: item })) {
          toast(tipo === 'play' ? 'Enviado para o telão' : 'Adicionado à fila');
          if ($('campo-link').value === texto) $('campo-link').value = '';
        }
      })
      .catch(function (err) { toast(err.message || L.MSG_NADA, true); })
      .then(function () { enviandoLink = false; atualizarHabilitados(); });
  }

  $('campo-link').addEventListener('input', atualizarHabilitados);
  $('campo-link').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!$('btn-tocar').disabled) enviarLink(estado && estado.current ? 'queue' : 'play');
    }
  });
  $('btn-tocar').addEventListener('click', function () { enviarLink('play'); });
  $('btn-fila').addEventListener('click', function () { enviarLink('queue'); });

  if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
    $('btn-colar').hidden = false;
    $('btn-colar').addEventListener('click', function () {
      navigator.clipboard.readText().then(function (texto) {
        $('campo-link').value = texto || '';
        atualizarHabilitados();
        if (!L.analisar(texto)) toast('A área de transferência não tem um link do YouTube, YouTube Music ou Spotify', true);
      }).catch(function () {
        toast('Não foi possível ler a área de transferência. Cole manualmente no campo.', true);
        $('campo-link').focus();
      });
    });
  }

  $('ctl-play').addEventListener('click', function () {
    enviar({ type: estado && estado.playing ? 'pause' : 'resume' });
  });
  $('btn-tela-cheia').addEventListener('click', function () { enviar({ type: 'fullscreen' }); });
  $('ctl-prev').addEventListener('click', function () { enviar({ type: 'prev' }); });
  $('ctl-next').addEventListener('click', function () { enviar({ type: 'next' }); });
  $('ctl-menos10').addEventListener('click', function () { enviar({ type: 'seek', delta: -10 }); });
  $('ctl-mais10').addEventListener('click', function () { enviar({ type: 'seek', delta: 10 }); });

  var ultimoVolume = 0, timerVolume = null;
  function mandarVolume() {
    var v = parseInt($('volume').value, 10);
    ultimoVolume = Date.now();
    enviar({ type: 'volume', value: v });
  }
  $('volume').addEventListener('input', function () {
    arrastandoVolume = true;
    $('volume-valor').textContent = $('volume').value;
    clearTimeout(timerVolume);
    if (Date.now() - ultimoVolume > 150) mandarVolume();
    else timerVolume = setTimeout(mandarVolume, 150);
  });
  $('volume').addEventListener('change', function () {
    clearTimeout(timerVolume);
    mandarVolume();
    setTimeout(function () { arrastandoVolume = false; }, 400);
  });

  $('modo-radio').addEventListener('change', function () {
    if (!enviar({ type: 'mode', audio: $('modo-radio').checked })) $('modo-radio').checked = !$('modo-radio').checked;
  });

  $('aviso-fila-tocar').addEventListener('click', function () {
    var ref = refAvisoFila;
    esconderAvisoFila();
    if (ref && enviar({ type: 'jump', ref: ref })) toast('Tocando no telão');
  });

  $('btn-limpar').addEventListener('click', function () { enviar({ type: 'clear' }); });
  $('btn-tentar').addEventListener('click', reconectarAgora);
  $('btn-retomar').addEventListener('click', function () { tentativa = 0; conectar(); });

  $('btn-trocar').addEventListener('click', function () {
    apagarLocal(CHAVE_TV);
    tvId = null;
    expulso = false;
    limparTimers();
    fecharConn();
    if (peer) { var p = peer; peer = null; try { p.destroy(); } catch (e) { /* ignorado */ } }
    estado = null;
    renderizar();
    history.replaceState(null, '', location.pathname);
    mostrarParear();
  });

  $('form-parear').addEventListener('submit', function (e) {
    e.preventDefault();
    var codigo = normalizarCodigo($('campo-codigo').value);
    if (!codigo) { toast('Código inválido. Ele tem o formato telao-xxxxxxxx.', true); return; }
    tvId = codigo;
    gravarLocal(CHAVE_TV, tvId);
    tentativa = 0;
    mostrarControle();
    conectar();
  });

  // ---------- instalação (PWA) ----------
  var eventoInstalar = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    eventoInstalar = e;
    $('btn-instalar').hidden = false;
  });
  $('btn-instalar').addEventListener('click', function () {
    if (!eventoInstalar) return;
    eventoInstalar.prompt();
    eventoInstalar.userChoice.then(function () { eventoInstalar = null; $('btn-instalar').hidden = true; });
  });
  window.addEventListener('appinstalled', function () { $('btn-instalar').hidden = true; });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* sem PWA, segue funcionando */ });
    });
  }

  // ---------- início ----------
  renderizar();
  if (tvId) {
    mostrarControle();
    conectar();
  } else {
    mostrarParear();
  }
})();
