'use client';

import SenhaForm from './SenhaForm';
import { getFpApp, type Conta } from '@/lib/fpApp';

type Props = {
  conta: Conta;
  onConcluir: (conta: Conta) => void;
  onSair: () => void;
};

export default function TrocarSenhaScreen({ conta, onConcluir, onSair }: Props) {
  async function salvar(_senhaAtual: string, novaSenha: string): Promise<string | null> {
    const resposta = await getFpApp().authAlterarSenha({ novaSenha });
    if (!resposta.ok) return resposta.message || 'Não foi possível alterar a senha.';
    onConcluir(resposta);
    return null;
  }

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="login-brand">
          <img src="/logo-farma-ponte.png" alt="Farma Ponte" />
          <div>
            <strong>Auditoria TI</strong>
            <span>FARMA PONTE</span>
          </div>
        </div>

        <h1>Defina sua senha</h1>
        <p className="sub">
          Primeiro acesso de {conta.nome || conta.email}. Escolha uma senha só sua para continuar.
        </p>

        <p className="login-info">
          A senha atual foi definida pelo administrador e deve ser substituída antes de usar o
          aplicativo.
        </p>

        <SenhaForm exigirAtual={false} rotulo="Salvar e continuar" onSalvar={salvar} />

        <p className="login-foot">
          <button className="text-button" onClick={onSair}>
            Sair e entrar com outro usuário
          </button>
        </p>
      </div>
    </div>
  );
}
