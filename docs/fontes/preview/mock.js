// Ponte simulada usada somente para gerar as capturas de tela da documentação.
// Reproduz a API exposta por preload.js com dados fictícios de demonstração.
(function () {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const dataset = () => window.DEMO_DASHBOARD || { maquinas: [], totalRelatorios: 0, erros: [] };

  window.fpApp = {
    startAudit: async () => ({ ok: true, message: 'Auditoria iniciada (simulação para documentação).' }),
    openReports: async () => ({ ok: true }),
    openDesktop: async () => ({ ok: true }),
    generateDashboard: async () => ({ ok: true, message: 'Dashboard gerado: 13 relatório(s), 13 máquina(s) e 5 reprovação(ões) atuais.' }),
    getDashboardData: async () => ({ ok: true, data: dataset() }),
    checkOffice: async () => ({ ok: true, data: window.DEMO_OFFICE }),
    runToolCheck: async (key) => {
      await wait(120);
      const item = (window.DEMO_TOOLS || {})[key];
      return item
        ? { ok: true, items: item.items, note: 'Consulta local concluída. Os dados não foram gravados nos relatórios oficiais.' }
        : { ok: true, items: [{ label: 'Resultado', value: 'Consulta de demonstração sem itens para esta ferramenta.' }] };
    },
    openPortableFolder: async () => ({ ok: true }),
    openBitlocker: async () => ({ ok: true }),
    openGpedit: async () => ({ ok: true, message: 'As 8 políticas foram gravadas como Desabilitado e verificadas. O computador está sendo reiniciado agora. (simulação)' }),
    demoteLocalAdmins: async () => ({ ok: true, message: 'Operação cancelada pelo operador. Nenhuma conta foi alterada. (simulação)' }),
    openOtherUsers: async () => ({ ok: true }),
    openNetworkFolder: async () => ({ ok: true }),
    repairDomainTrust: async () => ({ ok: true, message: 'Canal seguro com o domínio já está íntegro. Nenhuma alteração foi necessária. (simulação)' }),
    syncReports: async () => ({ ok: true, message: 'Sincronização concluída com sucesso.\n\nCopiados: 4\nJá existiam (ignorados): 9\nFalhas: 0\nDestino: \\\\servidor\\auditoria (simulação)' }),
    onSyncProgress: () => {},
    onProgress: () => {},
    onFinished: () => {},
    getInfo: async () => ({ version: '1.11.0' })
  };
})();
