/* Testes do parser de links. Rodar com: node tests/links.test.js */
'use strict';
var assert = require('assert');
var L = require('../links.js');

var YT = 'dQw4w9WgXcQ';
var SP = '4cOdK2wGLETKBW3PvgPWqT';
var falhas = 0, total = 0;

function caso(nome, fn) {
  total++;
  try { fn(); console.log('ok   ' + nome); }
  catch (e) { falhas++; console.log('FALHA ' + nome + '\n      ' + e.message); }
}

function item(texto) {
  var r = L.analisar(texto);
  assert.ok(r && r.item, 'esperava item para: ' + texto + ' (veio ' + JSON.stringify(r) + ')');
  return r.item;
}

function yt(texto, audio) {
  var i = item(texto);
  assert.strictEqual(i.source, 'youtube');
  assert.strictEqual(i.id, YT);
  assert.strictEqual(i.kind, 'video');
  assert.strictEqual(i.audio, audio);
  assert.strictEqual(i.thumb, 'https://i.ytimg.com/vi/' + YT + '/hqdefault.jpg');
}

function sp(texto, kind) {
  var i = item(texto);
  assert.strictEqual(i.source, 'spotify');
  assert.strictEqual(i.id, SP);
  assert.strictEqual(i.kind, kind);
  assert.strictEqual(i.audio, true);
}

// ---------- YouTube ----------
caso('youtube watch', function () { yt('https://www.youtube.com/watch?v=' + YT, false); });
caso('youtube watch com parâmetros', function () { yt('https://www.youtube.com/watch?list=PL123&v=' + YT + '&t=42s', false); });
caso('youtube mobile', function () { yt('https://m.youtube.com/watch?v=' + YT, false); });
caso('youtu.be com si', function () { yt('https://youtu.be/' + YT + '?si=abcDEF123', false); });
caso('youtube shorts', function () { yt('https://youtube.com/shorts/' + YT + '?feature=share', false); });
caso('youtube live', function () { yt('https://www.youtube.com/live/' + YT, false); });
caso('youtube embed', function () { yt('https://www.youtube.com/embed/' + YT, false); });
caso('youtube sem protocolo', function () { yt('youtube.com/watch?v=' + YT, false); });
caso('youtube no meio de texto', function () { yt('Olha esse vídeo: https://youtu.be/' + YT + ' muito bom', false); });
caso('ID puro do YouTube', function () { yt(YT, false); });

// ---------- YouTube Music ----------
caso('music.youtube.com watch', function () { yt('https://music.youtube.com/watch?v=' + YT, true); });
caso('music.youtube.com com si e list', function () { yt('https://music.youtube.com/watch?v=' + YT + '&si=Xyz_123&list=RDAMVM' + YT, true); });
caso('music.youtube.com em texto compartilhado', function () { yt('Never Gonna Give You Up\nhttps://music.youtube.com/watch?v=' + YT + '&feature=share', true); });
caso('music.youtube.com playlist sem v é recusado', function () { assert.strictEqual(L.analisar('https://music.youtube.com/playlist?list=OLAK5uy_abc'), null); });

// ---------- Spotify ----------
caso('spotify track', function () { sp('https://open.spotify.com/track/' + SP, 'track'); });
caso('spotify track com si', function () { sp('https://open.spotify.com/track/' + SP + '?si=1a2b3c4d5e6f', 'track'); });
caso('spotify intl-pt', function () { sp('https://open.spotify.com/intl-pt/track/' + SP + '?si=abc', 'track'); });
caso('spotify intl-pt-br', function () { sp('https://open.spotify.com/intl-pt-br/album/' + SP, 'album'); });
caso('spotify album', function () { sp('https://open.spotify.com/album/' + SP + '?si=x', 'album'); });
caso('spotify playlist', function () { sp('https://open.spotify.com/playlist/' + SP, 'playlist'); });
caso('spotify episode', function () { sp('https://open.spotify.com/episode/' + SP, 'episode'); });
caso('spotify show', function () { sp('https://open.spotify.com/show/' + SP, 'show'); });
caso('spotify embed', function () { sp('https://open.spotify.com/embed/track/' + SP + '?utm_source=oembed', 'track'); });
caso('spotify texto do app', function () { sp('Ouça "Never Gonna Give You Up" no Spotify: https://open.spotify.com/track/' + SP + '?si=abc123', 'track'); });
caso('URI spotify:track', function () { sp('spotify:track:' + SP, 'track'); });
caso('URI spotify:album', function () { sp('spotify:album:' + SP, 'album'); });
caso('URI antiga spotify:user:x:playlist', function () { sp('spotify:user:fulano:playlist:' + SP, 'playlist'); });
caso('spotify artista não suportado', function () { assert.strictEqual(L.analisar('https://open.spotify.com/artist/' + SP), null); });
caso('spotify ID curto demais', function () { assert.strictEqual(L.analisar('https://open.spotify.com/track/abc123'), null); });

// ---------- links curtos ----------
caso('spotify.link vira curto', function () {
  assert.deepStrictEqual(L.analisar('Escuta essa https://spotify.link/AbCdEf123'), { curto: 'https://spotify.link/AbCdEf123' });
});
caso('spotify.app.link vira curto', function () {
  assert.deepStrictEqual(L.analisar('https://spotify.app.link/XyZ987abc?_p=c1'), { curto: 'https://spotify.app.link/XyZ987abc' });
});
caso('link completo tem prioridade sobre curto', function () {
  sp('https://spotify.link/AbCdEf123 https://open.spotify.com/track/' + SP, 'track');
});

// ---------- inválidos ----------
caso('texto sem link', function () { assert.strictEqual(L.analisar('oi tudo bem'), null); });
caso('vazio e nulo', function () { assert.strictEqual(L.analisar(''), null); assert.strictEqual(L.analisar(null), null); });
caso('outro site', function () { assert.strictEqual(L.analisar('https://vimeo.com/123456'), null); });
caso('domínio parecido', function () { assert.strictEqual(L.analisar('https://notyoutube.com/watch?v=' + YT), null); });

// ---------- validarItem ----------
caso('validarItem youtube', function () {
  var v = L.validarItem({ source: 'youtube', id: YT, kind: 'video', audio: true, title: ' Título\n', thumb: 'javascript:alert(1)' });
  assert.strictEqual(v.audio, true);
  assert.strictEqual(v.title, 'Título');
  assert.strictEqual(v.thumb, 'https://i.ytimg.com/vi/' + YT + '/hqdefault.jpg');
});
caso('validarItem spotify força audio', function () {
  var v = L.validarItem({ source: 'spotify', id: SP, kind: 'album', audio: false, thumb: 'https://i.scdn.co/image/ab67' });
  assert.strictEqual(v.audio, true);
  assert.strictEqual(v.thumb, 'https://i.scdn.co/image/ab67');
});
caso('validarItem recusa lixo', function () {
  assert.strictEqual(L.validarItem({ source: 'spotify', id: SP, kind: 'artist' }), null);
  assert.strictEqual(L.validarItem({ source: 'youtube', id: 'curto' }), null);
  assert.strictEqual(L.validarItem({ source: 'vimeo', id: YT }), null);
  assert.strictEqual(L.validarItem(null), null);
});
caso('thumb com aspas é recusada', function () {
  assert.strictEqual(L.limparThumb('https://x.com/a") ; background:red'), '');
});

// ---------- utilidades ----------
caso('uri e origem', function () {
  var s = item('https://open.spotify.com/track/' + SP);
  assert.strictEqual(L.uriSpotify(s), 'spotify:track:' + SP);
  assert.strictEqual(L.origem(s), 'Spotify');
  assert.strictEqual(L.origem(item('https://music.youtube.com/watch?v=' + YT)), 'YouTube Music');
  assert.strictEqual(L.origem(item('https://youtu.be/' + YT)), 'YouTube');
});

console.log('\n' + (total - falhas) + '/' + total + ' passaram');
if (falhas) process.exit(1);
