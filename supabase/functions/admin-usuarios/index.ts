// Função do Supabase que cria e gerencia usuários do aplicativo.
//
// Por que existe: criar usuários exige a chave secreta do projeto, que nunca pode
// ficar no aplicativo. Esta função guarda a chave no servidor, confere quem está
// pedindo e só então chama a API de administração do Supabase.
//
// Como publicar: painel do Supabase > Edge Functions > Deploy a new function >
// Via editor. Nome: admin-usuarios. Cole este arquivo e clique em Deploy.
// As variáveis SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY já
// existem no ambiente das funções; não é preciso configurar nada.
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
const CHAVE_SERVICO = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const CHAVE_ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const PAPEIS = ['tecnico', 'admin', 'total'];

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

  // Confere o token do usuário que está chamando.
  const clienteUsuario = createClient(URL_SUPABASE, CHAVE_ANON, {
    global: { headers: { Authorization: autorizacao } },
  });
  const { data: dadosUsuario, error: erroUsuario } = await clienteUsuario.auth.getUser();
  if (erroUsuario || !dadosUsuario?.user) {
    return responder({ ok: false, mensagem: 'Sessão inválida. Entre novamente.' }, 401);
  }
  const usuario = dadosUsuario.user;

  // Cliente com a chave de serviço: só usado depois das verificações abaixo.
  const admin = createClient(URL_SUPABASE, CHAVE_SERVICO);

  const { data: perfilChamador } = await admin
    .from('perfis')
    .select('papel, ativo')
    .eq('id', usuario.id)
    .maybeSingle();

  if (!perfilChamador?.ativo) {
    return responder({ ok: false, mensagem: 'Seu perfil está inativo.' }, 403);
  }
  if (!['admin', 'total'].includes(perfilChamador.papel)) {
    return responder({ ok: false, mensagem: 'Somente administradores podem gerenciar usuários.' }, 403);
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
    const { data, error } = await admin
      .from('perfis')
      .select('id, nome, email, papel, ativo, criado_em')
      .order('nome', { ascending: true });
    if (error) return responder({ ok: false, mensagem: error.message }, 400);
    return responder({ ok: true, usuarios: data ?? [] });
  }

  if (acao === 'criar') {
    const nome = String(corpo?.nome ?? '').trim();
    const email = String(corpo?.email ?? '').trim().toLowerCase();
    const senha = String(corpo?.senha ?? '');
    const papel = String(corpo?.papel ?? 'tecnico');

    if (!email || !senha) return responder({ ok: false, mensagem: 'Informe e-mail e senha.' }, 400);
    if (senha.length < 8) return responder({ ok: false, mensagem: 'A senha deve ter ao menos 8 caracteres.' }, 400);
    if (!PAPEIS.includes(papel)) return responder({ ok: false, mensagem: 'Papel inválido.' }, 400);
    if (papel !== 'tecnico' && papelChamador !== 'total') {
      return responder({ ok: false, mensagem: 'Somente o acesso total pode criar admin ou total.' }, 403);
    }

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
    const { error: erroPerfil } = await admin
      .from('perfis')
      .update({ nome: nome || null, papel })
      .eq('id', criado.user.id);
    if (erroPerfil) return responder({ ok: false, mensagem: erroPerfil.message }, 400);

    return responder({ ok: true, id: criado.user.id });
  }

  if (acao === 'atualizar') {
    const id = String(corpo?.id ?? '');
    if (!id) return responder({ ok: false, mensagem: 'Informe o usuário.' }, 400);

    const { data: alvo } = await admin.from('perfis').select('papel, ativo').eq('id', id).maybeSingle();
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
        const { count } = await admin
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

    const { error } = await admin.from('perfis').update(mudancas).eq('id', id);
    if (error) return responder({ ok: false, mensagem: error.message }, 400);

    // A desativação já bloqueia o acesso: as políticas do banco exigem perfil
    // ativo e o aplicativo recusa o login de perfil inativo.
    return responder({ ok: true });
  }

  return responder({ ok: false, mensagem: 'Ação desconhecida.' }, 400);
});
