/* Teste manual com rede (não roda no CI): node tests/rede.manual.js
   Confere o oembed do Spotify, o noembed do YouTube e a tentativa de resolver link curto. */
'use strict';
var L = require('../links.js');

function mostrar(nome, p) {
  return p.then(function (r) { console.log('ok   ' + nome + ' -> ' + JSON.stringify(r)); },
                function (e) { console.log('erro ' + nome + ' -> ' + e.message); });
}

mostrar('meta spotify', L.buscarMeta(L.analisar('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT').item))
  .then(function () { return mostrar('meta youtube music', L.buscarMeta(L.analisar('https://music.youtube.com/watch?v=dQw4w9WgXcQ').item)); })
  .then(function () { return mostrar('resolver link completo', L.resolver('Ouça: https://open.spotify.com/intl-pt/album/4LH4d3cOWNNsVw41Gqt2kv?si=x')); })
  .then(function () { return mostrar('resolver link curto inexistente', L.resolver('https://spotify.link/J7dqrMmMgDb')); });
