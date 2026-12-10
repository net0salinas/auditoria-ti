// Função do Supabase que cria e gerencia usuários do aplicativo.
//
// Por que existe: criar usuários exige a chave secreta do projeto, que nunca pode
// ficar no aplicativo. Esta função guarda a chave no servidor, confere quem está
// pedindo e só então chama a API de administração do Supabase.
//
// Como publicar: painel do Supabase > Edge Functions > Deploy a new function >
// Via editor. Nome: admin-usuarios. Cole este arquivo e clique em Deploy.
//
// Ações aceitas (POST, corpo JSON):
//   { "acao": "listar" }
//   { "acao": "criar", "nome", "email", "senha", "papel": "tecnico|admin|total" }
//   { "acao": "atualizar", "id", "nome"?, "papel"?, "ativo"? }
//
// Regras:
//   - Só admin e total podem chamar.
//   - Só total cria ou altera admin/total.
//   - Ninguém remove o próprio acesso total.
//   - Sempre resta ao menos um acesso total ativo.

import { createClient } from 'jsr:@supabase/supabase-js@2';

const URL_SUPABASE = Deno.env.get('SUPABASE_URL') ?? '';
// Projetos novos usam as chaves novas (publishable/secret); os antigos usam
// anon/service_role. A função aceita as duas formas.
const CHAVE_PUBLICA =
  Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const CHAVE_SERVICO =
  Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const PAPEIS = ['tecnico', 'admin', 'total'];
// Contas com nome curto usam este domínio interno apenas como identificador no
// Supabase Auth. Não é um e-mail de verdade e não recebe mensagens.
const DOMINIO_LOGIN = 'auditoria.local';
const FORMATO_LOGIN = /^[a-z0-9][a-z0-9._-]{2,29}$/;

const CABECALHOS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function responder(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: CABECALHOS });
}

function traduzir(mensagem: string) {
  const texto = String(mensagem || '');
  if (/already registered|already been registered/i.test(texto)) {
    return 'Já existe um usuário com este e-mail.';
  }
  if (/password.*(short|weak)/i.test(texto)) {
    return 'Senha fraca: use ao menos 8 caracteres.';
  }
  if (/invalid email/i.test(texto)) {
    return 'E-mail inválido.';
  }
  return texto;
}

Deno.serve(async (requisicao) => {
  if (requisicao.method === 'OPTIONS') return new Response('ok', { headers: CABECALHOS });
  if (requisicao.method !== 'POST') return responder({ ok: false, mensagem: 'Use POST.' }, 405);

  const autorizacao = requisicao.headers.get('Authorization') ?? '';
  if (!autorizacao.startsWith('Bearer ')) {
    return responder({ ok: false, mensagem: 'É necessário estar autenticado.' }, 401);
  }

  // Cliente com o token de quem chamou. Respeita as políticas do banco.
  const clienteUsuario = createClient(URL_SUPABASE, CHAVE_PUBLICA, {
    global: { headers: { Authorization: autorizacao } },
  });

  const { data: dadosUsuario, error: erroUsuario } = await clienteUsuario.auth.getUser();
  if (erroUsuario || !dadosUsuario?.user) {
    return responder({ ok: false, mensagem: 'Sessão inválida. Entre novamente.' }, 401);
  }
  const usuario = dadosUsuario.user;

  // O próprio perfil é lido com o token do usuário: a política do banco permite
  // a própria linha, então não depende da chave secreta.
  const { data: perfilChamador, error: erroPerfil } = await clienteUsuario
    .from('perfis')
    .select('papel, ativo')
    .eq('id', usuario.id)
    .maybeSingle();

  if (erroPerfil) {
    return responder(
      { ok: false, mensagem: `Não foi possível ler seu perfil: ${erroPerfil.message}` },
      500
    );
  }
  if (!perfilChamador) {
    return responder(
      {
        ok: false,
        mensagem:
          'Perfil não encontrado para este usuário. Execute o script supabase/schema.sql no projeto.',
      },
      403
    );
  }
  if (!perfilChamador.ativo) {
    return responder(
      { ok: false, mensagem: 'Seu perfil está inativo. Fale com o administrador.' },
      403
    );
  }
  if (!['admin', 'total'].includes(perfilChamador.papel)) {
    return responder(
      { ok: false, mensagem: 'Somente administradores podem gerenciar usuários.' },
      403
    );
  }
  const papelChamador: string = perfilChamador.papel;

  let corpo: Record<string, unknown>;
  try {
    corpo = await requisicao.json();
  } catch {
    return responder({ ok: false, mensagem: 'Corpo da requisição inválido.' }, 400);
  }
  const acao = String(corpo?.acao ?? '');

  if (acao === 'listar') {
    // A política de leitura já permite que admin e total vejam todos os perfis.
    const { data, error } = await clienteUsuario
      .from('perfis')
      .select('id, nome, email, login, papel, ativo, deve_trocar_senha, criado_em')
      .order('nome', { ascending: true });
    if (error) return responder({ ok: false, mensagem: error.message }, 400);
    return responder({ ok: true, usuarios: data ?? [] });
  }

  if (acao === 'criar') {
    const nome = String(corpo?.nome ?? '').trim();
    const login = String(corpo?.login ?? '').trim().toLowerCase();
    const emailInformado = String(corpo?.email ?? '').trim().toLowerCase();
    const senha = String(corpo?.senha ?? '');
    const papel = String(corpo?.papel ?? 'tecnico');

    if (!senha) return responder({ ok: false, mensagem: 'Informe a senha.' }, 400);
    if (senha.length < 8) return responder({ ok: false, mensagem: 'A senha deve ter ao menos 8 caracteres.' }, 400);
    if (!PAPEIS.includes(papel)) return responder({ ok: false, mensagem: 'Papel inválido.' }, 400);
    if (papel !== 'tecnico' && papelChamador !== 'total') {
      return responder({ ok: false, mensagem: 'Somente o acesso total pode criar admin ou total.' }, 403);
    }

    let loginFinal: string | null = null;
    let email = emailInformado;

    if (login) {
      if (login.includes('@')) {
        return responder({ ok: false, mensagem: 'Informe apenas o nome de usuário, sem @.' }, 400);
      }
      if (!FORMATO_LOGIN.test(login)) {
        return responder(
          {
            ok: false,
            mensagem:
              'Nome de usuário inválido. Use de 3 a 30 caracteres: letras minúsculas, números, ponto, hífen ou sublinhado (ex.: ti.valdir).',
          },
          400
        );
      }
      const { data: existente } = await clienteUsuario
        .from('perfis')
        .select('id')
        .eq('login', login)
        .maybeSingle();
      if (existente) {
        return responder({ ok: false, mensagem: 'Já existe um usuário com este nome de acesso.' }, 400);
      }
      loginFinal = login;
      email = `${login}@${DOMINIO_LOGIN}`;
    }

    if (!email) return responder({ ok: false, mensagem: 'Informe o nome de usuário ou o e-mail.' }, 400);
    if (!CHAVE_SERVICO) {
      return responder(
        {
          ok: false,
          mensagem:
            'A chave de serviço não está disponível nesta função. Confira em Edge Functions > Secrets se SUPABASE_SECRET_KEY (ou SUPABASE_SERVICE_ROLE_KEY) existe.',
        },
        500
      );
    }

    const admin = createClient(URL_SUPABASE, CHAVE_SERVICO);
    const { data: criado, error } = await admin.auth.admin.createUser({
      email,
      password: senha,
      email_confirm: true,
      user_metadata: { nome },
    });
    if (error || !criado?.user) {
      return responder({ ok: false, mensagem: traduzir(error?.message ?? 'Falha ao criar o usuário.') }, 400);
    }

    // O gatilho do banco cria o perfil como técnico; aqui ajustamos nome e papel.
    const { data: atualizados, error: erroAtualizacao } = await clienteUsuario
      .from('perfis')
      .update({ nome: nome || null, papel, login: loginFinal, deve_trocar_senha: true })
      .eq('id', criado.user.id)
      .select('id');

    if (erroAtualizacao) {
      return responder(
        {
          ok: false,
          mensagem: `Usuário criado, mas o perfil não foi atualizado: ${erroAtualizacao.message}`,
        },
        500
      );
    }
    if (!atualizados?.length) {
      return responder(
        {
          ok: false,
          mensagem:
            'Usuário criado, mas o perfil não foi encontrado. Execute o script supabase/schema.sql (gatilho de criação de perfil).',
        },
        500
      );
    }

    return responder({ ok: true, id: criado.user.id });
  }

  if (acao === 'atualizar') {
    const id = String(corpo?.id ?? '');
    if (!id) return responder({ ok: false, mensagem: 'Informe o usuário.' }, 400);

    const { data: alvo, error: erroAlvo } = await clienteUsuario
      .from('perfis')
      .select('papel, ativo')
      .eq('id', id)
      .maybeSingle();
    if (erroAlvo) return responder({ ok: false, mensagem: erroAlvo.message }, 400);
    if (!alvo) return responder({ ok: false, mensagem: 'Usuário não encontrado.' }, 404);

    if (alvo.papel !== 'tecnico' && papelChamador !== 'total') {
      return responder({ ok: false, mensagem: 'Somente o acesso total pode alterar admin ou total.' }, 403);
    }

    const mudancas: Record<string, unknown> = { atualizado_em: new Date().toISOString() };

    if (corpo?.papel !== undefined) {
      const papel = String(corpo.papel);
      if (!PAPEIS.includes(papel)) return responder({ ok: false, mensagem: 'Papel inválido.' }, 400);
      if (papel !== 'tecnico' && papelChamador !== 'total') {
        return responder({ ok: false, mensagem: 'Somente o acesso total pode promover a admin ou total.' }, 403);
      }
      if (id === usuario.id && alvo.papel === 'total' && papel !== 'total') {
        return responder({ ok: false, mensagem: 'Você não pode remover o próprio acesso total.' }, 400);
      }
      mudancas.papel = papel;
    }

    if (corpo?.ativo !== undefined) {
      const ativo = Boolean(corpo.ativo);
      if (id === usuario.id && !ativo) {
        return responder({ ok: false, mensagem: 'Você não pode desativar o próprio acesso.' }, 400);
      }
      if (!ativo && alvo.papel === 'total') {
        const { count } = await clienteUsuario
          .from('perfis')
          .select('id', { count: 'exact', head: true })
          .eq('papel', 'total')
          .eq('ativo', true);
        if ((count ?? 0) <= 1) {
          return responder({ ok: false, mensagem: 'É preciso manter ao menos um acesso total ativo.' }, 400);
        }
      }
      mudancas.ativo = ativo;
    }

    if (corpo?.nome !== undefined) {
      mudancas.nome = String(corpo.nome).trim() || null;
    }

    // A política de atualização do banco também valida estas regras.
    const { data: atualizados, error } = await clienteUsuario
      .from('perfis')
      .update(mudancas)
      .eq('id', id)
      .select('id');

    if (error) return responder({ ok: false, mensagem: error.message }, 400);
    if (!atualizados?.length) {
      return responder(
        {
          ok: false,
          mensagem:
            'A alteração não foi permitida. Confira se o script supabase/schema.sql foi executado e se você tem permissão para alterar este usuário.',
        },
        403
      );
    }

    return responder({ ok: true });
  }

  if (acao === 'redefinir-senha') {
    const id = String(corpo?.id ?? '');
    const senha = String(corpo?.senha ?? '');
    if (!id) return responder({ ok: false, mensagem: 'Informe o usuário.' }, 400);
    if (senha.length < 8) return responder({ ok: false, mensagem: 'A senha deve ter ao menos 8 caracteres.' }, 400);

    const { data: alvo, error: erroAlvo } = await clienteUsuario
      .from('perfis')
      .select('papel')
      .eq('id', id)
      .maybeSingle();
    if (erroAlvo) return responder({ ok: false, mensagem: erroAlvo.message }, 400);
    if (!alvo) return responder({ ok: false, mensagem: 'Usuário não encontrado.' }, 404);
    if (alvo.papel !== 'tecnico' && papelChamador !== 'total') {
      return responder({ ok: false, mensagem: 'Somente o acesso total pode redefinir a senha de admin ou total.' }, 403);
    }
    if (!CHAVE_SERVICO) {
      return responder(
        {
          ok: false,
          mensagem:
            'A chave de serviço não está disponível nesta função. Confira em Edge Functions > Secrets se SUPABASE_SECRET_KEY (ou SUPABASE_SERVICE_ROLE_KEY) existe.',
        },
        500
      );
    }

    const admin = createClient(URL_SUPABASE, CHAVE_SERVICO);
    const { error } = await admin.auth.admin.updateUserById(id, { password: senha });
    if (error) return responder({ ok: false, mensagem: traduzir(error.message) }, 400);

    // O usuário entra com a senha provisória e é obrigado a definir outra.
    const { error: erroFlag } = await clienteUsuario
      .from('perfis')
      .update({ deve_trocar_senha: true, atualizado_em: new Date().toISOString() })
      .eq('id', id);

    if (erroFlag) {
      return responder(
        { ok: false, mensagem: `Senha alterada, mas não foi possível exigir a troca: ${erroFlag.message}` },
        500
      );
    }

    return responder({ ok: true });
  }

  return responder({ ok: false, mensagem: 'Ação desconhecida.' }, 400);
});
