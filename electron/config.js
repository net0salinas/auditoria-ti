'use strict';
// Configuracao do aplicativo.
//
// Os valores reais ficam em resources/config.json, que NAO e enviado ao GitHub.
// Sem esse arquivo, valem os exemplos ficticios abaixo, iguais aos de
// resources/config.example.json.
const fs = require('fs');
const path = require('path');

const exemplo = {
  appId: 'br.com.exemplo.tihardware.auditoria',
  dominio: 'exemplo.local',
  rede: {
    pastaAuditoria: '\\\\servidor-arquivos\\compartilhamento\\AUDITORIA',
    pastasCompartilhadas: {
      'glpi-bitdefender': '\\\\servidor-arquivos\\compartilhamento\\Instaladores',
      'audit-network': '\\\\servidor-arquivos\\compartilhamento\\AUDITORIA'
    }
  },
  auditoria: {
    ipPattern: '^10\\.0\\.(4|5)\\.(?!0$|255$)\\d{1,3}$',
    ipFaixas: '10.0.4.0/23|24 ou 10.0.5.0/23|24',
    gateway: '10.0.5.253',
    dnsPrimario: '10.0.5.14',
    dnsSecundario: '8.8.8.8'
  }
};

function carregar() {
  const arquivo = path.join(__dirname, 'resources', 'config.json');
  try {
    const local = JSON.parse(fs.readFileSync(arquivo, 'utf8').replace(/^\uFEFF/, ''));
    return {
      ...exemplo,
      ...local,
      rede: {
        ...exemplo.rede,
        ...(local.rede || {}),
        pastasCompartilhadas: {
          ...exemplo.rede.pastasCompartilhadas,
          ...((local.rede || {}).pastasCompartilhadas || {})
        }
      },
      auditoria: { ...exemplo.auditoria, ...(local.auditoria || {}) }
    };
  } catch {
    return exemplo;
  }
}

module.exports = carregar();
