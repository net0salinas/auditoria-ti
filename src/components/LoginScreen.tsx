'use client';

import { useState, type FormEvent } from 'react';

type Props = {
  configurada: boolean;
  aviso: string;
  onEntrar: (email: string, senha: string) => Promise<string | null>;
};

export default function LoginScreen({ configurada, aviso, onEntrar }: Props) {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [entrando, setEntrando] = useState(false);

  async function entrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErro('');
    setEntrando(true);
    try {
      const mensagem = await onEntrar(email.trim(), senha);
      setSenha('');
      if (mensagem) setErro(mensagem);
    } finally {
      setEntrando(false);
    }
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

        <h1>Entrar no aplicativo</h1>
        <p className="sub">Use seu usuário (ex.: ti.valdir) ou o e-mail cadastrado.</p>

        {!configurada ? (
          <p className="login-info">
            A nuvem não está configurada. Preencha <b>supabase.url</b> e <b>supabase.chave</b> em{' '}
            <b>resources/config.json</b>, ao lado do aplicativo, e abra novamente.
          </p>
        ) : null}

        {configurada && aviso ? <p className="login-info">{aviso}</p> : null}

        <form className="cloud-form" onSubmit={entrar}>
          <label htmlFor="login-email">Usuário ou e-mail</label>
          <input
            id="login-email"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(evento) => setEmail(evento.target.value)}
            placeholder="ti.valdir"
            disabled={!configurada || entrando}
            required
          />
          <label htmlFor="login-senha">Senha</label>
          <input
            id="login-senha"
            type="password"
            autoComplete="current-password"
            value={senha}
            onChange={(evento) => setSenha(evento.target.value)}
            placeholder="Sua senha"
            disabled={!configurada || entrando}
            required
          />
          <button className="primary" type="submit" disabled={!configurada || entrando}>
            {entrando ? 'Entrando...' : 'Entrar'}
          </button>
        </form>

        {erro ? (
          <p className="login-msg" aria-live="polite">
            {erro}
          </p>
        ) : null}

        <p className="login-foot">
          Sessão lembrada neste computador por 7 dias. A senha não é gravada.
        </p>
      </div>
    </div>
  );
}
