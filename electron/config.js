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
  },
  // Nuvem (Supabase). O endereco tem o formato https://referencia.supabase.co.
  // A chave e a publica (sb_publishable_...), protegida pelo login e pelas regras do banco.
  supabase: {
    url: '',
    chave: ''
  }
};

// O arquivo fica em resources/config.json. Em desenvolvimento, ao lado do
// código; empacotado, em process.resourcesPath (fora do app.asar).
function candidatos() {
  const lista = [path.join(__dirname, 'resources', 'config.json')];
  if (process.resourcesPath) lista.push(path.join(process.resourcesPath, 'resources', 'config.json'));
  return [...new Set(lista)];
}

function carregar() {
  for (const arquivo of candidatos()) {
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
        auditoria: { ...exemplo.auditoria, ...(local.auditoria || {}) },
        supabase: { ...exemplo.supabase, ...(local.supabase || {}) }
      };
    } catch {
      // Tenta o próximo local.
    }
  }
  return exemplo;
}

module.exports = carregar();
