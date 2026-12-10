'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { getFpApp, type Conta, type Papel, type UsuarioSistema } from '@/lib/fpApp';

const NOMES_PAPEL: Record<Papel, string> = {
  tecnico: 'Técnico',
  admin: 'Administrador',
  total: 'Acesso total'
};

type Props = { conta: Conta };

export default function AdminView({ conta }: Props) {
  const ehTotal = conta.papel === 'total';
  const [usuarios, setUsuarios] = useState<UsuarioSistema[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [nome, setNome] = useState('');
  const [login, setLogin] = useState('');
  const [senha, setSenha] = useState('');
  const [papel, setPapel] = useState<Papel>('tecnico');
  const [criando, setCriando] = useState(false);
  const [senhaAlvo, setSenhaAlvo] = useState('');
  const [senhaProvisoria, setSenhaProvisoria] = useState('');
  const [redefinindo, setRedefinindo] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro('');
    try {
      const resposta = await getFpApp().usuariosListar();
      if (!resposta.ok) throw new Error(resposta.message || 'Não foi possível listar os usuários.');
      setUsuarios(resposta.usuarios || []);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function criar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErro('');
    setAviso('');
    setCriando(true);
    try {
      const resposta = await getFpApp().usuariosCriar({
        nome: nome.trim(),
        login: login.trim().toLowerCase(),
        senha,
        papel
      });
      if (!resposta.ok) throw new Error(resposta.message || 'Não foi possível criar o usuário.');
      setAviso(`Usuário ${login.trim().toLowerCase()} criado como ${NOMES_PAPEL[papel].toLowerCase()}.`);
      setNome('');
      setLogin('');
      setSenha('');
      setPapel('tecnico');
      await carregar();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setCriando(false);
    }
  }

  async function alterar(usuario: UsuarioSistema, mudancas: { papel?: Papel; ativo?: boolean }) {
    setErro('');
    setAviso('');
    try {
      const resposta = await getFpApp().usuariosAtualizar({ id: usuario.id, ...mudancas });
      if (!resposta.ok) throw new Error(resposta.message || 'Não foi possível atualizar o usuário.');
      setAviso(`Usuário ${usuario.login || usuario.email} atualizado.`);
      await carregar();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
    }
  }

  async function redefinirSenha(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErro('');
    setAviso('');
    if (!senhaAlvo) {
      setErro('Selecione o usuário.');
      return;
    }
    setRedefinindo(true);
    try {
      const resposta = await getFpApp().usuariosRedefinirSenha({
        id: senhaAlvo,
        senha: senhaProvisoria
      });
      if (!resposta.ok) throw new Error(resposta.message || 'Não foi possível redefinir a senha.');
      const alvo = usuarios.find((usuario) => usuario.id === senhaAlvo);
      setAviso(
        `Senha de ${alvo?.login || alvo?.email || 'usuário'} redefinida. Ele deverá trocá-la no próximo acesso.`
      );
      setSenhaProvisoria('');
      setSenhaAlvo('');
      await carregar();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setRedefinindo(false);
    }
  }

  return (
    <section id="admin-page" className="page">
      <div className="page-intro">
        <span className="intro-icon">♙</span>
        <div>
          <h2>Administração de usuários</h2>
          <p>
            Crie os logins dos técnicos e defina o papel de cada um. As permissões valem na nuvem e
            no aplicativo.
          </p>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Novo usuário</h2>
            <p>O técnico entra no aplicativo com o e-mail e a senha definidos aqui.</p>
          </div>
          <span className="status-pill">{ehTotal ? 'ACESSO TOTAL' : 'ADMINISTRADOR'}</span>
        </div>

        <form className="cloud-form admin-form" onSubmit={criar}>
          <label htmlFor="novo-nome">Nome</label>
          <input
            id="novo-nome"
            value={nome}
            onChange={(evento) => setNome(evento.target.value)}
            placeholder="Nome do técnico"
            disabled={criando}
          />
          <label htmlFor="novo-login">Usuário (login)</label>
          <input
            id="novo-login"
            value={login}
            onChange={(evento) => setLogin(evento.target.value.toLowerCase())}
            placeholder="ti.nome"
            pattern="[a-z0-9][a-z0-9._\-]{2,29}"
            title="3 a 30 caracteres: letras minúsculas, números, ponto, hífen ou sublinhado."
            required
            disabled={criando}
          />
          <label htmlFor="nova-senha">Senha inicial</label>
          <input
            id="nova-senha"
            type="password"
            value={senha}
            onChange={(evento) => setSenha(evento.target.value)}
            placeholder="Mínimo de 8 caracteres"
            minLength={8}
            required
            disabled={criando}
          />
          <label htmlFor="novo-papel">Papel</label>
          <select
            id="novo-papel"
            value={papel}
            onChange={(evento) => setPapel(evento.target.value as Papel)}
            disabled={criando}
          >
            <option value="tecnico">Técnico</option>
            <option value="admin" disabled={!ehTotal}>
              Administrador
            </option>
            <option value="total" disabled={!ehTotal}>
              Acesso total
            </option>
          </select>
          <div className="cloud-actions">
            <button className="primary" type="submit" disabled={criando}>
              {criando ? 'Criando...' : 'Criar usuário'}
            </button>
            <span className="muted">A senha pode ser trocada depois no Supabase.</span>
          </div>
        </form>

        {aviso ? (
          <p className="inline-status" aria-live="polite">
            {aviso}
          </p>
        ) : null}
        {erro ? (
          <p className="inline-status erro-texto" aria-live="polite">
            {erro}
          </p>
        ) : null}
      </div>

      <div className="panel" style={{ marginTop: '18px' }}>
        <div className="panel-head">
          <div>
            <h2>Usuários</h2>
            <p>{carregando ? 'Carregando...' : `${usuarios.length} usuário(s) cadastrado(s).`}</p>
          </div>
          <button className="text-button" onClick={() => void carregar()}>
            Atualizar ↻
          </button>
        </div>

        <div className="table-scroll">
          <table className="user-table">
            <thead>
              <tr>
                <th>Nome</th>
                <th>Usuário</th>
                <th>Papel</th>
                <th>Situação</th>
                <th>Senha</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {usuarios.map((usuario) => {
                const podeAlterar = ehTotal || usuario.papel === 'tecnico';
                const ehVoce = usuario.email === conta.email;
                return (
                  <tr key={usuario.id}>
                    <td>
                      <strong>{usuario.nome || '—'}</strong>
                      {ehVoce ? <small className="muted"> (você)</small> : null}
                    </td>
                    <td>{usuario.login || usuario.email}</td>
                    <td>
                      <select
                        value={usuario.papel}
                        disabled={!podeAlterar || ehVoce}
                        onChange={(evento) =>
                          void alterar(usuario, { papel: evento.target.value as Papel })
                        }
                      >
                        <option value="tecnico">Técnico</option>
                        <option value="admin" disabled={!ehTotal}>
                          Administrador
                        </option>
                        <option value="total" disabled={!ehTotal}>
                          Acesso total
                        </option>
                      </select>
                    </td>
                    <td>
                      <span className={`tag-papel ${usuario.ativo ? 'tag-admin' : 'tag-tecnico'}`}>
                        {usuario.ativo ? 'ATIVO' : 'INATIVO'}
                      </span>
                    </td>
                    <td>
                      <span className={`tag-papel ${usuario.deveTrocarSenha ? 'tag-pendente' : 'tag-tecnico'}`}>
                        {usuario.deveTrocarSenha ? 'TROCA PENDENTE' : 'DEFINIDA'}
                      </span>
                    </td>
                    <td>
                      <button
                        className="mini-btn"
                        disabled={!podeAlterar || ehVoce}
                        onClick={() => void alterar(usuario, { ativo: !usuario.ativo })}
                      >
                        {usuario.ativo ? 'Desativar' : 'Ativar'}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!carregando && usuarios.length === 0 ? (
                <tr>
                  <td colSpan={6} className="empty-state">
                    Nenhum usuário encontrado.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <p className="muted office-note">
          {ehTotal
            ? 'Você pode criar e alterar administradores e acessos totais.'
            : 'Administradores gerenciam apenas técnicos. Para promover alguém a administrador, use uma conta de acesso total.'}
        </p>

        <form
          className="cloud-form admin-form"
          onSubmit={redefinirSenha}
          style={{ marginTop: '22px' }}
        >
          <h3 className="subheading">Redefinir senha</h3>
          <label htmlFor="senha-usuario">Usuário</label>
          <select
            id="senha-usuario"
            value={senhaAlvo}
            onChange={(evento) => setSenhaAlvo(evento.target.value)}
            required
          >
            <option value="">Selecione...</option>
            {usuarios.map((usuario) => (
              <option key={usuario.id} value={usuario.id}>
                {usuario.login || usuario.email}
              </option>
            ))}
          </select>
          <label htmlFor="senha-provisoria">Senha provisória</label>
          <input
            id="senha-provisoria"
            type="password"
            minLength={8}
            value={senhaProvisoria}
            onChange={(evento) => setSenhaProvisoria(evento.target.value)}
            placeholder="Mínimo de 8 caracteres"
            required
          />
          <div className="cloud-actions">
            <button className="primary" type="submit" disabled={redefinindo}>
              {redefinindo ? 'Salvando...' : 'Redefinir senha'}
            </button>
            <span className="muted">O usuário será obrigado a trocar no próximo acesso.</span>
          </div>
        </form>
      </div>
    </section>
  );
}
