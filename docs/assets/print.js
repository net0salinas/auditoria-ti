// Configuração do Paged.js para a versão de impressão.
// Aguarda o carregamento das imagens antes de iniciar a paginação, evitando
// que figuras sejam medidas com altura zero e gerem páginas em branco.
window.PagedConfig = {
  auto: true,
  before: function () {
    const imagens = [...document.images];
    return Promise.all(imagens.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise((resolve) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
      });
    }));
  },
  after: function () {
    window.__pagedDone = true;
    var pages = Array.prototype.slice.call(document.querySelectorAll('.pagedjs_page'));
    window.__pagedPages = pages.length;

    // Oculta o número de página na capa e nos elementos pré-textuais.
    // A numeração (NBR 14724) começa a ser exibida a partir da parte textual.
    var firstTextual = -1;
    for (var i = 0; i < pages.length; i++) {
      if (pages[i].querySelector('#cap-1')) { firstTextual = i; break; }
    }
    if (firstTextual === -1) firstTextual = pages.length;
    for (var j = 0; j < firstTextual; j++) {
      pages[j].classList.add('pgn-pre');
    }
  }
};
