'use client';

import { useState, type FormEvent } from 'react';

type Props = {
  exigirAtual: boolean;
  rotulo: string;
  onSalvar: (senhaAtual: string, novaSenha: string) => Promise<string | null>;
};

export default function SenhaForm({ exigirAtual, rotulo, onSalvar }: Props) {
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErro('');
    if (nova.length < 8) {
      setErro('A nova senha deve ter ao menos 8 caracteres.');
      return;
    }
    if (nova !== confirmacao) {
      setErro('A confirmação não confere com a nova senha.');
      return;
    }
    setSalvando(true);
    try {
      const mensagem = await onSalvar(atual, nova);
      if (mensagem) setErro(mensagem);
      else {
        setAtual('');
        setNova('');
        setConfirmacao('');
      }
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form className="cloud-form" onSubmit={enviar}>
      {exigirAtual ? (
        <>
          <label htmlFor="senha-atual">Senha atual</label>
          <input
            id="senha-atual"
            type="password"
            autoComplete="current-password"
            value={atual}
            onChange={(evento) => setAtual(evento.target.value)}
            placeholder="Sua senha atual"
            required
            disabled={salvando}
          />
        </>
      ) : null}

      <label htmlFor="senha-nova">Nova senha</label>
      <input
        id="senha-nova"
        type="password"
        autoComplete="new-password"
        value={nova}
        onChange={(evento) => setNova(evento.target.value)}
        placeholder="Mínimo de 8 caracteres"
        minLength={8}
        required
        disabled={salvando}
      />

      <label htmlFor="senha-confirmacao">Confirmar nova senha</label>
      <input
        id="senha-confirmacao"
        type="password"
        autoComplete="new-password"
        value={confirmacao}
        onChange={(evento) => setConfirmacao(evento.target.value)}
        placeholder="Repita a nova senha"
        minLength={8}
        required
        disabled={salvando}
      />

      <div className="cloud-actions">
        <button className="primary" type="submit" disabled={salvando}>
          {salvando ? 'Salvando...' : rotulo}
        </button>
        <span className="muted">A senha não é gravada neste computador.</span>
      </div>

      {erro ? (
        <p className="login-msg" aria-live="polite">
          {erro}
        </p>
      ) : null}
    </form>
  );
}
