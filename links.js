/* Telão: parser único de links. Recebe qualquer texto (o app compartilha texto + link)
   e devolve um item da fila:
   { source: 'youtube'|'spotify', id, kind, audio, title, artist, thumb }
   Funciona no navegador (window.LinksTelao) e no node (module.exports). */
(function (root) {
  'use strict';

  var YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
  var SP_ID_RE = /^[A-Za-z0-9]{22}$/;
  var SP_TIPOS = ['track', 'album', 'playlist', 'episode', 'show'];
  var HOSTS_CURTOS = ['spotify.link', 'spotify.app.link'];

  // Candidatos a link dentro de um texto qualquer.
  var URL_RE = /(?:https?:\/\/)?(?:[A-Za-z0-9-]+\.)*(?:youtube\.com|youtube-nocookie\.com|youtu\.be|spotify\.com|spotify\.link|spotify\.app\.link)\/[^\s"'<>\\]*/gi;
  // URIs do Spotify: spotify:track:ID (e o formato antigo spotify:user:xxx:playlist:ID).
  var URI_SP_RE = /spotify:(?:user:[^:\s]+:)?(track|album|playlist|episode|show):([A-Za-z0-9]{22})(?![A-Za-z0-9])/i;

  var MSG_NADA = 'Não encontrei um link do YouTube, YouTube Music ou Spotify';
  var MSG_CURTO = 'Não consegui abrir esse link curto do Spotify. Abra esse link no navegador e compartilhe de lá.';

  function criarItem(source, id, kind, audio) {
    return {
      source: source,
      id: id,
      kind: kind,
      audio: !!audio,
      title: '',
      artist: '',
      thumb: source === 'youtube' ? 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' : ''
    };
  }

  function parseUrl(bruta) {
    try {
      return new URL(/^https?:\/\//i.test(bruta) ? bruta : 'https://' + bruta);
    } catch (e) {
      return null;
    }
  }

  function idYouTubeDaUrl(u) {
    var host = u.hostname.toLowerCase();
    var m;
    if (host === 'youtu.be') {
      m = u.pathname.match(/^\/([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/);
      return m ? m[1] : null;
    }
    var v = u.searchParams.get('v');
    if (v) {
      m = v.match(/^([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/);
      if (m) return m[1];
    }
    m = u.pathname.match(/^\/(?:shorts|live|embed|v|e)\/([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/);
    return m ? m[1] : null;
  }

  // Analisa uma URL isolada. Devolve { item }, { curto } ou null.
  function analisarUrl(bruta) {
    var u = parseUrl(bruta);
    if (!u) return null;
    var host = u.hostname.toLowerCase().replace(/^(www|m)\./, '');

    if (HOSTS_CURTOS.indexOf(host) >= 0) {
      if (!/^\/[A-Za-z0-9_-]{4,}/.test(u.pathname)) return null;
      return { curto: 'https://' + host + u.pathname.replace(/\/+$/, '') };
    }

    if (host === 'open.spotify.com' || host === 'play.spotify.com') {
      var m = u.pathname.match(/^\/(?:intl-[a-z]{2}(?:[-_][a-z]{2})?\/)?(?:embed\/)?(track|album|playlist|episode|show)\/([A-Za-z0-9]{22})(?![A-Za-z0-9])/i);
      if (!m) return null;
      return { item: criarItem('spotify', m[2], m[1].toLowerCase(), true) };
    }

    if (host === 'youtu.be' || host === 'youtube-nocookie.com' || host === 'youtube.com' || /\.youtube\.com$/.test(host)) {
      var id = idYouTubeDaUrl(u);
      if (!id) return null;
      return { item: criarItem('youtube', id, 'video', host === 'music.youtube.com') };
    }
    return null;
  }

  // Analisa um texto qualquer. Devolve { item }, { curto } ou null.
  // Um link completo tem prioridade sobre um link curto no mesmo texto.
  function analisar(texto) {
    if (texto == null) return null;
    texto = String(texto).trim();
    if (!texto) return null;
    if (YT_ID_RE.test(texto)) return { item: criarItem('youtube', texto, 'video', false) };

    var uri = texto.match(URI_SP_RE);
    if (uri) return { item: criarItem('spotify', uri[2], uri[1].toLowerCase(), true) };

    var curto = null, m;
    URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(texto))) {
      // Ignora quando o domínio é só o final de outro (ex.: notyoutube.com).
      var antes = m.index > 0 ? texto.charAt(m.index - 1) : '';
      if (/[A-Za-z0-9.-]/.test(antes)) continue;
      var r = analisarUrl(m[0]);
      if (!r) continue;
      if (r.item) return r;
      if (!curto) curto = r;
    }
    return curto;
  }

  function limparTexto(s, max) {
    if (typeof s !== 'string') return '';
    return s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  }

  // Só aceita imagens https sem caracteres que quebrem um url("...") no CSS.
  function limparThumb(s) {
    if (typeof s !== 'string' || s.length > 600) return '';
    if (!/^https:\/\/[A-Za-z0-9.-]+\//.test(s) || /["'()\\\s<>]/.test(s)) return '';
    return s;
  }

  // Valida/normaliza um item vindo da rede (mensagem do controle).
  function validarItem(obj) {
    if (!obj || typeof obj !== 'object') return null;
    var item;
    if (obj.source === 'youtube') {
      if (typeof obj.id !== 'string' || !YT_ID_RE.test(obj.id)) return null;
      item = criarItem('youtube', obj.id, 'video', obj.audio === true);
    } else if (obj.source === 'spotify') {
      if (typeof obj.id !== 'string' || !SP_ID_RE.test(obj.id)) return null;
      if (SP_TIPOS.indexOf(obj.kind) < 0) return null;
      item = criarItem('spotify', obj.id, obj.kind, true);
    } else {
      return null;
    }
    item.title = limparTexto(obj.title, 300);
    item.artist = limparTexto(obj.artist, 200);
    item.thumb = limparThumb(obj.thumb) || item.thumb;
    return item;
  }

  function chave(item) { return item.source + ':' + item.id; }

  function uriSpotify(item) { return 'spotify:' + item.kind + ':' + item.id; }

  function urlDoItem(item) {
    if (item.source === 'spotify') return 'https://open.spotify.com/' + item.kind + '/' + item.id;
    return (item.audio ? 'https://music.youtube.com/watch?v=' : 'https://www.youtube.com/watch?v=') + item.id;
  }

  function origem(item) {
    if (!item) return '';
    if (item.source === 'spotify') return 'Spotify';
    return item.audio ? 'YouTube Music' : 'YouTube';
  }

  // ---------- rede (só no navegador) ----------
  function buscarJson(url, ms) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 8000);
    return fetch(url, ctl ? { signal: ctl.signal } : undefined)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) { clearTimeout(timer); return d; }, function (e) { clearTimeout(timer); throw e; });
  }

  function buscarTexto(url, ms) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 8000);
    return fetch(url, ctl ? { signal: ctl.signal } : undefined)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text().then(function (t) { return { url: r.url || url, texto: t }; });
      })
      .then(function (d) { clearTimeout(timer); return d; }, function (e) { clearTimeout(timer); throw e; });
  }

  function oembedSpotify(url) {
    return buscarJson('https://open.spotify.com/oembed?url=' + encodeURIComponent(url), 8000);
  }

  function desescapar(html) {
    return String(html)
      .replace(/&#x2F;/gi, '/').replace(/&#47;/g, '/').replace(/\\u002F/gi, '/').replace(/\\\//g, '/')
      .replace(/&#x3D;/gi, '=').replace(/&#x3A;/gi, ':').replace(/&amp;/g, '&');
  }

  // Tenta descobrir o link real por trás de um spotify.link / spotify.app.link.
  // 1) oembed do Spotify com o link curto (traz iframe_url com o ID real quando funciona);
  // 2) lê o HTML da página do link curto e procura um link open.spotify.com.
  function resolverCurto(curto) {
    function doOembed(d) {
      var r = d && (analisar(d.iframe_url) || analisar(d.html));
      if (r && r.item) {
        r.item.title = limparTexto(d.title, 300);
        r.item.thumb = limparThumb(d.thumbnail_url);
        return r.item;
      }
      throw new Error('sem id');
    }
    function doHtml(resp) {
      var host = (parseUrl(resp.url) || { hostname: '' }).hostname.toLowerCase();
      if (HOSTS_CURTOS.indexOf(host) < 0) {
        // Houve redirecionamento: só vale a URL final (a home do Spotify, por exemplo, não serve).
        var final = analisarUrl(resp.url);
        if (final && final.item) return final.item;
        throw new Error('sem id');
      }
      // Ainda na página do link curto: aceita só se ela apontar para um único item.
      var html = desescapar(resp.texto);
      var achados = {}, unico = null, m;
      var re = /open\.spotify\.com\/(?:intl-[a-z]{2}(?:[-_][a-z]{2})?\/)?(track|album|playlist|episode|show)\/([A-Za-z0-9]{22})(?![A-Za-z0-9])/gi;
      while ((m = re.exec(html))) {
        achados[m[1].toLowerCase() + ':' + m[2]] = true;
        unico = criarItem('spotify', m[2], m[1].toLowerCase(), true);
      }
      if (unico && Object.keys(achados).length === 1) return unico;
      throw new Error('sem id');
    }
    return oembedSpotify(curto).then(doOembed)
      .catch(function () { return buscarTexto(curto, 8000).then(doHtml); })
      .catch(function () { throw new Error(MSG_CURTO); });
  }

  // Texto qualquer -> Promise<item>. Rejeita com Error(mensagem amigável).
  function resolver(texto) {
    var r = analisar(texto);
    if (!r) return Promise.reject(new Error(MSG_NADA));
    if (r.item) return Promise.resolve(r.item);
    return resolverCurto(r.curto);
  }

  // Título, artista e capa. Promise<{ title, artist, thumb }> (campos podem vir vazios).
  function buscarMeta(item) {
    var url = urlDoItem(item);
    if (item.source === 'spotify') {
      return oembedSpotify(url)
        .catch(function () { return buscarJson('https://noembed.com/embed?url=' + encodeURIComponent(url), 8000); })
        .then(function (d) {
          if (!d || d.error) throw new Error('sem dados');
          return {
            title: limparTexto(d.title, 300),
            artist: limparTexto(d.author_name, 200),
            thumb: limparThumb(d.thumbnail_url)
          };
        });
    }
    return buscarJson('https://noembed.com/embed?url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + item.id), 8000)
      .then(function (d) {
        if (!d || d.error) throw new Error('sem dados');
        return {
          title: limparTexto(d.title, 300),
          artist: limparTexto(d.author_name, 200).replace(/\s+-\s+Topic$/i, ''),
          thumb: ''
        };
      });
  }

  var api = {
    analisar: analisar,
    validarItem: validarItem,
    resolver: resolver,
    resolverCurto: resolverCurto,
    buscarMeta: buscarMeta,
    chave: chave,
    uriSpotify: uriSpotify,
    urlDoItem: urlDoItem,
    origem: origem,
    limparThumb: limparThumb,
    MSG_NADA: MSG_NADA,
    MSG_CURTO: MSG_CURTO
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LinksTelao = api;
})(this);
