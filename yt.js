/* Extrai o ID (11 caracteres) de um vídeo do YouTube a partir de um link
   ou de um texto que contenha o link (ex.: compartilhamento do app). */
(function (root) {
  'use strict';

  var ID_RE = /^[A-Za-z0-9_-]{11}$/;
  var URL_RE = /(?:https?:\/\/)?(?:[A-Za-z0-9-]+\.)*(?:youtube\.com|youtube-nocookie\.com|youtu\.be)\/[^\s"'<>]*/gi;

  function idValido(s) {
    return typeof s === 'string' && ID_RE.test(s) ? s : null;
  }

  function idDaUrl(bruta) {
    var u;
    try {
      u = new URL(/^https?:\/\//i.test(bruta) ? bruta : 'https://' + bruta);
    } catch (e) {
      return null;
    }
    var host = u.hostname.toLowerCase().replace(/^www\./, '');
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

  function extrairIdYouTube(texto) {
    if (texto == null) return null;
    texto = String(texto).trim();
    if (!texto) return null;
    if (idValido(texto)) return texto;

    var achados = texto.match(URL_RE) || [];
    for (var i = 0; i < achados.length; i++) {
      var id = idDaUrl(achados[i]);
      if (id) return id;
    }
    return null;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { extrairIdYouTube: extrairIdYouTube, idValido: idValido };
  } else {
    root.extrairIdYouTube = extrairIdYouTube;
    root.idYouTubeValido = idValido;
  }
})(this);
