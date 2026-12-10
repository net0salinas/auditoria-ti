'use client';

import { useState } from 'react';
import SenhaForm from './SenhaForm';
import { getFpApp, type Conta } from '@/lib/fpApp';

const NOMES_PAPEL: Record<string, string> = {
  tecnico: 'Técnico',
  admin: 'Administrador',
  total: 'Acesso total'
};

type Props = { conta: Conta };

export default function MinhaContaView({ conta }: Props) {
  const [aviso, setAviso] = useState('');

  async function salvar(senhaAtual: string, novaSenha: string): Promise<string | null> {
    setAviso('');
    const resposta = await getFpApp().authAlterarSenha({ senhaAtual, novaSenha });
    if (!resposta.ok) return resposta.message || 'Não foi possível alterar a senha.';
    setAviso('Senha alterada com sucesso.');
    return null;
  }

  return (
    <section id="conta-page" className="page">
      <div className="page-intro">
        <span className="intro-icon">♙</span>
        <div>
          <h2>Minha conta</h2>
          <p>Confira seus dados de acesso e altere a sua senha quando quiser.</p>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Dados de acesso</h2>
            <p>Estes dados identificam você nas auditorias enviadas para a nuvem.</p>
          </div>
          <span className="status-pill">CONECTADO</span>
        </div>

        <div className="office-table">
          <div>
            <span>Nome</span>
            <b>{conta.nome || '—'}</b>
          </div>
          <div>
            <span>Usuário / e-mail</span>
            <b>{conta.login || conta.email}</b>
          </div>
          <div>
            <span>Papel</span>
            <b>{NOMES_PAPEL[String(conta.papel)] || 'Técnico'}</b>
          </div>
          <div>
            <span>Sessão</span>
            <b>{conta.offline ? 'Lembrada neste computador (sem conexão)' : 'Conectada à nuvem'}</b>
          </div>
        </div>
      </div>

      <div className="panel" style={{ marginTop: '18px' }}>
        <div className="panel-head">
          <div>
            <h2>Alterar senha</h2>
            <p>Informe a senha atual e defina uma nova, com pelo menos 8 caracteres.</p>
          </div>
        </div>

        <SenhaForm exigirAtual rotulo="Alterar senha" onSalvar={salvar} />

        {aviso ? (
          <p className="inline-status" aria-live="polite">
            {aviso}
          </p>
        ) : null}
      </div>
    </section>
  );
}
