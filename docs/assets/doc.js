// Navegação lateral da versão em tela.
// Constrói o sumário a partir dos títulos do documento e destaca a seção visível.
(function () {
  const nav = document.getElementById('nav');
  const doc = document.getElementById('documento');
  if (!nav || !doc) return;

  const alvo = [...doc.querySelectorAll('.capitulo > h1, .capitulo h2, .consideracoes > h1, .referencias > h1, .apendice > h1')]
    .filter((h) => !h.closest('.capa, .pretextual'));

  const links = new Map();
  let indice = 0;

  const inicio = document.createElement('a');
  inicio.href = '#documento';
  inicio.className = 'lvl1';
  inicio.textContent = 'Apresentação';
  nav.appendChild(inicio);

  for (const h of alvo) {
    if (!h.id) h.id = 'sec-' + (++indice);
    const a = document.createElement('a');
    a.href = '#' + h.id;
    a.textContent = h.textContent.replace(/\s+/g, ' ').trim();
    a.className = h.tagName === 'H2' ? 'lvl2' : 'lvl1';
    a.addEventListener('click', () => {
      links.forEach((v) => v.classList.remove('active'));
      a.classList.add('active');
    });
    nav.appendChild(a);
    links.set(h.id, a);
  }

  const observar = new IntersectionObserver((entradas) => {
    for (const e of entradas) {
      if (!e.isIntersecting) continue;
      links.forEach((v) => v.classList.remove('active'));
      const ativo = links.get(e.target.id);
      if (ativo) {
        ativo.classList.add('active');
        ativo.scrollIntoView({ block: 'nearest' });
      }
    }
  }, { rootMargin: '-84px 0px -70% 0px' });

  for (const h of alvo) observar.observe(h);

  // Botão "voltar ao topo".
  const topo = document.createElement('button');
  topo.type = 'button';
  topo.className = 'to-top';
  topo.textContent = '↑ Topo';
  topo.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  document.body.appendChild(topo);

  window.addEventListener('scroll', () => {
    topo.classList.toggle('show', window.scrollY > 700);
  }, { passive: true });
})();
