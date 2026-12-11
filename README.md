# Auditoria TI

Aplicativo portátil de auditoria de computadores. A interface foi convertida para
**Next.js + React** e continua executando as ações locais pelo **Electron**
(PowerShell, pastas do Windows, relatórios e sincronização com a rede), sem perda
de funcionalidades.

- Versão: **1.12.3**
- Plataforma: Windows 10/11 (interface Next.js). Para Windows 7/8/8.1 existe a
  versão com a interface original em `electron-win7/` — veja a seção específica.
- Funciona a partir de um pendrive, sem instalação.

## Novidades

### 1.12.3

- O **painel da diretoria** (tela e PDF) passa a exibir dois avisos fixos: que
  todas as reprovações e itens com erro encontrados foram **solucionados pelo
  técnico durante a avaliação**, e que todas as máquinas auditadas foram
  **lacradas com o selo da equipe de T.I.**

### 1.12.2

- **Windows 7:** a verificação do Windows Update deixou de consultar o serviço
  online (que demorava minutos e sempre encontrava pendências impossíveis de
  aplicar). Agora lê o histórico local — última atualização instalada, estado do
  serviço e reinicialização pendente — em segundos, como item informativo.
- **Windows 10/11:** a consulta ao Windows Update passou a rodar em segundo plano
  com limite de 60 segundos. Se demorar mais, a auditoria continua e o relatório
  registra o aviso, em vez de travar na etapa 5.

### 1.12.1

- A auditoria registra o usuário logado no aplicativo (**Auditado por**), no
  relatório, no histórico, no CSV e no Excel. A conta do Windows usada na
  execução continua registrada em separado.
- Coluna **Auditado por** no histórico, com ordenação, e no Excel do histórico.
- Corrige a data da próxima execução na verificação diária.
- Relatórios não são mais corrompidos por textos contendo `$`.
- PDF e Excel nunca substituem um arquivo existente: salvam com sufixo `_2`.
- O Excel do histórico respeita a ordenação escolhida na tela.
- PDF e Excel da diretoria usam os filtros aplicados, não os digitados.

### 1.12.0

- **Dashboard da diretoria** (aba nova): máquinas auditadas, aprovadas,
  reprovadas e percentual de aprovação, com filtros de período e pasta, erros
  mais encontrados, evolução mensal e aprovação por setor. Exporta em PDF e em
  Excel. Itens em atenção aparecem como aviso e não alteram o percentual.
- **Sincronização da nuvem para a pasta da rede**: grava somente o que ainda não
  existe, sem sobrescrever nem apagar arquivos.
- **Histórico**: download em HTML/JSON (e CSV opcional) com uma pasta por
  máquina e subpastas por data, exportação para Excel, ordenação por coluna e
  filtro de situação.
- **Verificação diária** pelo Agendador de Tarefas do Windows, com a conta de
  serviço protegida pelo Windows (DPAPI) e registro de cada execução na nuvem.

## Como funciona

O aplicativo tem duas camadas:

| Camada | Pasta | O que faz |
|---|---|---|
| Interface | `src/` | Telas em Next.js/React (dashboard, auditoria, relatórios, ferramentas e Office). |
| Aplicativo | `electron/` | Janela, canais IPC, acesso ao sistema de arquivos e execução dos scripts PowerShell. |

A interface é exportada como arquivos estáticos (`out/`) e copiada para
`electron/ui/`. O Electron a carrega por um protocolo interno (`app://`), mantendo
a mesma origem para os arquivos e uma política de segurança de conteúdo restrita.

Nenhuma ação privilegiada roda no navegador: tudo passa por `window.fpApp`
(exposto pelo `preload.js`) e pelos canais IPC do processo principal.

## Requisitos

- Windows 10 ou 11
- Node.js 20 ou superior
- Windows PowerShell 5.1 (nativo do Windows)

## Instalação

```bash
npm install
```

## Rodar em desenvolvimento

```bash
npm run dev
```

Abre apenas a interface em `http://localhost:3000`. Nesse modo os botões que
dependem do Windows respondem com uma mensagem avisando que precisam do aplicativo.

Para desenvolver com a interface e o Electron juntos:

```bash
npm run app:dev
```

## Rodar o aplicativo

```bash
npm run app
```

O comando compila a interface, copia para `electron/ui/` e abre o aplicativo.

## Empacotar o executável portátil

```bash
npm run empacotar
```

O resultado fica em `dist/`. A pasta gerada é portátil: pode ser copiada para um
pendrive. Os scripts PowerShell ficam em `resources/` e os relatórios em
`Relatorios/`, ao lado do executável.

## Versão para Windows 7

A interface Next.js não roda no Windows 7: o navegador interno da versão do
Electron compatível com esse sistema é antigo demais. Por isso a versão do
Windows 7 mantém a interface original, com **todas as funções** (auditoria,
relatórios, ferramentas, Office e ações administrativas).

Ela usa o Electron 22.3.27, a última versão que roda no Windows 7/8/8.1, e os
scripts PowerShell compatíveis com o PowerShell 2.0 nativo.

Para gerar o pacote:

```bash
npm run empacotar:win7
```

Saída:

| Pasta | Sistema |
|---|---|
| `dist-win7/win-unpacked` | Windows 7, 8 e 8.1 — 64 bits |
| `dist-win7/win-ia32-unpacked` | Windows 7, 8 e 8.1 — 32 bits |

Copie a pasta correspondente para o computador com Windows 7 e execute
`Auditoria TI.exe`. Não é preciso instalar nada.

Para abrir a versão do Windows 7 nesta máquina (Windows 10/11), apenas para
conferir a interface:

```bash
npm run app:win7
```

Esse comando baixa o Electron 22.3.27 na primeira execução e abre o aplicativo
com ele, reproduzindo o ambiente do Windows 7.

## Nuvem (Supabase)

O login é obrigatório para abrir o aplicativo. Ele identifica o técnico, define o
papel de acesso e libera o envio das auditorias para a base central.

### 1. Criar as tabelas

No projeto do Supabase, abra **Database → SQL Editor**, cole o conteúdo de
`supabase/schema.sql` e execute. O script cria as tabelas, os perfis, as
permissões e as funções. Pode ser executado novamente sem erro — execute de novo
sempre que o arquivo for atualizado.

A versão 1.12.0 adiciona a função `painel_diretoria`, a tabela `verificacoes` e
as funções `registrar_verificacao`/`listar_verificacoes`. A função
`listar_auditorias` também mudou para aceitar ordenação e o filtro de situação.
Rodar o arquivo inteiro é obrigatório: a versão antiga da função é removida
antes de criar a nova, para o Supabase não ficar em dúvida sobre qual usar.

A versão 1.12.1 acrescenta a coluna `auditado_por`, que guarda o usuário logado
no aplicativo quando a auditoria foi iniciada. A conta do Windows que executou o
script continua em `usuario_execucao`. Execute o arquivo novamente para criar a
coluna e atualizar as funções de envio, listagem e download.

### 2. Definir o primeiro acesso total

Depois de rodar o script, todo usuário existente vira **técnico**. Promova a sua
conta para acesso total (troque o e-mail):

```sql
update public.perfis set papel = 'total' where email = 'seu@email';
```

### 3. Publicar a função de administração

Criar usuários exige a chave secreta, que não pode ficar no aplicativo. A função
`supabase/functions/admin-usuarios/index.ts` roda no servidor e guarda essa chave.

No painel: **Edge Functions → Deploy a new function → Via editor**. Nome
`admin-usuarios`, cole o arquivo e clique em **Deploy**. As variáveis
`SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` já existem no
ambiente das funções.

Sem essa função, o login e o envio continuam funcionando; apenas a tela de
Administração fica indisponível.

Se a tela mostrar **"A função admin-usuarios não está publicada"**, confira:

- o nome da função precisa ser exatamente `admin-usuarios` (com hífen);
- o deploy precisa ter sido concluído (o painel mostra o status);
- o teste abaixo deve responder `401` (função existe) em vez de `404`:

```bash
curl -i -X POST "https://SEU-PROJETO.supabase.co/functions/v1/admin-usuarios" \
  -H "apikey: SUA_CHAVE_PUBLISHABLE" -H "Content-Type: application/json" -d "{}"
```

Se aparecer **"acesso negado (Seu perfil está inativo)"** logo após atualizar o
arquivo da função, publique a função novamente: a versão anterior lia o perfil
com a chave de serviço, que pode não existir em projetos com as chaves novas.

Se aparecer **"A chave de serviço não está disponível"** ao criar usuário, abra
**Edge Functions → Secrets** e confira `SUPABASE_SECRET_KEY` (ou
`SUPABASE_SERVICE_ROLE_KEY`). Listar e alterar usuários não dependem dela.

### 4. Configurar o aplicativo

Em **Project Settings → API**, copie a *Project URL* e a chave *publishable* e
preencha o arquivo local `electron/resources/config.json`:

```json
"supabase": {
  "url": "https://referencia.supabase.co",
  "chave": "sb_publishable_..."
}
```

### 5. Entrar e enviar

Abra o aplicativo e informe **usuário ou e-mail** com a senha:

- `ti.valdir` — nome curto definido na criação do usuário;
- `pessoa@empresa.com.br` — conta criada diretamente no Supabase.

Em **Nuvem de auditorias**, clique em **Enviar auditorias novas**. O aplicativo
faz duas coisas em sequência:

1. envia para a nuvem as auditorias deste computador que ainda não foram enviadas;
2. abre a seleção de pasta (já apontando para a auditoria na rede) e copia para
   lá os relatórios que ainda não existem, sem sobrescrever nem excluir nada.

Se a pasta for cancelada, o envio para a nuvem permanece feito e a cópia é
ignorada. Sem internet, o envio para a nuvem falha e a cópia para a pasta
continua funcionando.

### Usuários com nome curto

O Supabase Auth exige um e-mail por trás de cada conta. Para permitir nomes como
`ti.valdir`, o aplicativo usa um domínio interno: `ti.valdir` vira
`ti.valdir@auditoria.local`. Não é um e-mail real e não recebe mensagens.

- Contas criadas pela tela **Administração** usam esse formato.
- Contas criadas no painel do Supabase com e-mail real continuam entrando pelo
  e-mail.
- Como o domínio interno não recebe mensagens, a recuperação de senha por e-mail
  não se aplica a esses usuários: o administrador define uma nova senha.

Para dar um nome curto a quem já usa e-mail, crie o novo acesso em
**Administração** (com o papel desejado) e desative a conta antiga.

### Pastas

Ao enviar, o aplicativo pede a pasta da nuvem que receberá as auditorias. Você
pode escolher uma existente ou criar uma nova com o nome que quiser
(ex.: "Dezembro 2026" ou "Filial Campinas").

- Qualquer usuário ativo cria pastas.
- Administrador e acesso total renomeiam e excluem. Excluir **não apaga
  auditorias**: elas passam para "Sem pasta".
- O dashboard tem o filtro **Pasta**, ao lado de **Setor**. Ao escolher uma pasta,
  aparecem as auditorias da nuvem daquela pasta. Os relatórios que existem apenas
  neste computador não têm pasta e não entram nesse filtro.

### Senha no primeiro acesso

Toda conta criada pela tela **Administração** recebe uma senha provisória e é
obrigada a definir uma nova antes de usar o aplicativo.

- Depois disso, a troca fica disponível em **Minha conta**, informando a senha
  atual.
- O administrador pode redefinir a senha em **Administração → Redefinir senha**.
  A conta volta a exigir a troca no próximo acesso, e a tabela mostra
  **Troca pendente** enquanto isso.
- As senhas ficam apenas no Supabase Auth, com hash. Nem o aplicativo nem o banco
  guardam a senha em texto.

Ao criar um usuário, ele já aparece com **Troca pendente**; após definir a senha,
passa a **Definida**.

### Papéis

| Papel | Pode |
|---|---|
| **Técnico** | Auditar, enviar para a nuvem, usar as ferramentas e as ações do Windows (BitLocker, contas e domínio). |
| **Administrador** | Tudo do técnico e gerenciar usuários técnicos. |
| **Acesso total** | Tudo, incluindo criar e alterar administradores e acessos totais. |

As permissões são verificadas no banco (RLS) e na função de administração, não
apenas na tela.

### Sessão e uso sem internet

- O login é lembrado por **7 dias** neste computador. O token fica criptografado
  na pasta do usuário (DPAPI); a senha nunca é gravada.
- Sem internet, o aplicativo abre com a sessão lembrada, permite auditar e
  enviar depois. O envio para a nuvem só acontece com conexão.
- O primeiro login, naturalmente, exige internet.

### Como o acesso é protegido

- As políticas do banco exigem perfil **ativo**; desativar um usuário bloqueia a
  leitura e a gravação imediatamente.
- A chave `publishable` é pública por natureza: quem tiver a chave, sem login,
  não lê nem grava nada.
- A chave `secret` (ou `service_role`) dá acesso total, fica apenas na função do
  Supabase e **nunca** deve ir para o aplicativo nem para o repositório.

## Configuração local (obrigatória para a rede da empresa)

Os valores internos (pastas de rede, domínio, gateway, DNS e faixas de IP aceitas)
ficam em arquivos locais que **não são enviados ao GitHub**:

| Arquivo | Usado por | Modelo |
|---|---|---|
| `electron/resources/config.json` | `main.js`, `config.js` | `config.example.json` |
| `electron/resources/config.ps1` | `AUDITORIA.ps1`, `REPARAR-RELACAO-CONFIANCA-DOMINIO.ps1` | `config.example.ps1` |
| `electron-win7/resources/config.json` | versão Windows 7 | idem |
| `electron-win7/resources/config.ps1` | versão Windows 7 | idem |

Sem esses arquivos, o aplicativo usa os valores de exemplo (rede fictícia) e a
auditoria vai reprovar a verificação de rede. Para configurar:

```powershell
Copy-Item electron/resources/config.example.json electron/resources/config.json
Copy-Item electron/resources/config.example.ps1  electron/resources/config.ps1
```

Depois edite os dois arquivos com os valores reais. Eles devem ser copiados junto
com o aplicativo ao gerar o pacote portátil.

## Estrutura de pastas

```
auditoria-ti/
├── src/                      Interface Next.js
│   ├── app/                  layout, página principal e CSS da interface
│   ├── components/           telas (dashboard, auditoria, relatórios, ferramentas, Office)
│   └── lib/                  tipos da API do Electron, formatação e textos das ferramentas
├── electron/                 Aplicativo (Windows 10/11)
│   ├── main.js               Janela, IPC e execução de scripts
│   ├── preload.js            Ponte segura entre a interface e o processo principal
│   ├── config.js             Leitura da configuração local
│   ├── consolidar.js         Consolida os relatórios e gera o dashboard
│   ├── sincronizar.js        Sincronização dos relatórios com a rede
│   ├── index.html            Interface original (usada só como reserva)
│   ├── renderer.js           Lógica da interface original (reserva)
│   ├── styles.css            Estilo original (base do estilo atual)
│   └── resources/            Scripts PowerShell, ícones e configuração local
├── electron-win7/            Versão para Windows 7 (PowerShell 2.0)
├── docs/                     Documentação técnica
│   ├── fontes/               Fontes dos capítulos, diagramas e dados de demonstração
│   └── publicados/           HTML, PDF, imagens e estilos finais
├── supabase/                 Script SQL do banco (tabelas, permissões e funções)
├── scripts/                  Utilitários de build, execução e teste
└── public/                   Imagens usadas pela interface
```

A interface original permanece em `electron/index.html` e `electron/renderer.js`.
Ela é usada automaticamente se `electron/ui/index.html` não existir, ou quando
`FP_UI=legacy` é definido. Isso permite comparar o comportamento com a versão
anterior sem depender do Git.

## Testes

O script `scripts/testar-ui.js` abre o aplicativo, valida o login, percorre as
telas, executa uma ferramenta de diagnóstico e salva capturas de tela e o log de
console:

```bash
npx electron scripts/testar-ui.js
```

Para testar também o fluxo completo depois do login:

```bash
FP_TESTE_EMAIL=tecnico@empresa.com.br FP_TESTE_SENHA=senha npx electron scripts/testar-ui.js
```

As capturas ficam em `%TEMP%\opencode\smoke`.

A integração com a nuvem é testada sem rede, simulando as respostas do Supabase:

```bash
npm run testar:nuvem
```

## Observações de segurança

- A janela usa `contextIsolation: true` e `nodeIntegration: false`.
- A interface carrega apenas arquivos locais; nenhum script externo é permitido.
- A política de conteúdo libera estilos e scripts em linha porque o Next.js injeta
  o próprio conteúdo de hidratação nos arquivos exportados. Todo o conteúdo é
  local, gerado no build.
- Os scripts PowerShell são executados com `ExecutionPolicy Bypass` e pedem
  elevação (UAC) quando necessário. A senha do administrador nunca é armazenada.
- O aplicativo não grava no Registro do Windows nem instala serviços.

## Dados pessoais

Os relatórios de auditoria contêm nome do computador, setor e usuário de execução.
A pasta `Relatorios/` não é versionada. Os dados de demonstração da documentação e
os valores de rede foram substituídos por exemplos fictícios antes da publicação.

## Licença

Uso interno corporativo. Todos os direitos reservados ao autor. Este repositório
não concede licença de uso, cópia ou redistribuição a terceiros.

### Histórico e download

A tela **Histórico de auditorias** lista as auditorias da nuvem com filtros de
período, setor, pasta, computador e situação — útil para consultas antigas, como
o primeiro semestre de 2021.

- **Ordenar:** clique no título de uma coluna. Números começam do maior para o
  menor e textos de A a Z; o segundo clique inverte; o terceiro volta à ordem
  padrão (data mais recente primeiro).
- **Situação:** Todas, Com itens reprovados, Sem itens reprovados ou Com itens
  em atenção.
- **Exportar Excel:** gera um `.xlsx` real com todas as auditorias dos filtros
  atuais (até 5.000 registros), não apenas a página visível, na mesma ordem das
  colunas escolhida na tela.
- **Auditado por:** mostra o usuário que estava logado no aplicativo quando a
  auditoria foi iniciada. As auditorias feitas antes da versão 1.12.1 aparecem
  como "não registrado".
- **Mover:** selecione uma ou mais auditorias e escolha a pasta de destino (ou
  "Sem pasta").
- **Baixar relatórios:** escolha os formatos (HTML, JSON e, opcionalmente, CSV).
  O HTML é o mesmo relatório de análise gerado pelo técnico (com busca, filtros e
  índice de conformidade), aberto direto no navegador. Cada máquina recebe uma
  pasta com o próprio nome; quando há mais de uma auditoria da mesma máquina,
  cada uma fica em uma subpasta com data e hora. Também é gravada uma planilha
  consolidada `Auditorias_*.csv` na raiz da pasta escolhida. Nenhum arquivo
  existente é sobrescrito (usa sufixo _2, _3 quando necessário).
- Limite de 200 auditorias por download.

O relatório (HTML, JSON e CSV) traz o campo **Auditado por**, com o usuário
logado no aplicativo no momento em que a auditoria foi iniciada, e a conta do
Windows usada na execução em separado.

### Dashboard da diretoria

A aba **Dashboard da diretoria** é separada do dashboard técnico e mostra os números
por máquina, usando somente as auditorias enviadas à nuvem:

- **Máquinas auditadas:** computadores com auditoria no período.
- **Máquinas aprovadas:** nenhum item reprovado.
- **Máquinas reprovadas:** pelo menos um item reprovado.
- **Aprovação:** aprovadas ÷ auditadas.
- Itens em **atenção** aparecem como aviso e **não** alteram o percentual; eles
  dependem de análise humana.
- Indicadores por setor, maiores erros encontrados, maiores erros de cada setor e
  evolução mensal.
- Filtros de período e pasta, com **Gerar PDF** (A4, pronto para imprimir) e
  **Exportar Excel** (planilha com uma aba por bloco de indicadores).

Cada máquina entra com a auditoria mais recente dentro do período escolhido, para
não contar a mesma máquina várias vezes.

### Sincronizar da nuvem para a pasta

Em **Nuvem**, o botão **Baixar da nuvem para uma pasta** compara as auditorias da
nuvem com a pasta da rede escolhida e grava somente o que ainda não existe. A
direção é sempre nuvem → pasta:

- grava HTML, JSON e CSV em `SETOR\COMPUTADOR_DATA`;
- arquivos já presentes são ignorados e contados;
- nada é sobrescrito ou apagado;
- o progresso aparece na tela e as falhas são listadas no final.

### Verificação diária

O Supabase pausa projetos sem uso. Para manter o projeto ativo, uma única máquina
pode consultar o banco todos os dias pelo **Agendador de Tarefas do Windows**.

- Somente o papel **acesso total** vê os botões de instalar e remover.
- A instalação só é feita no computador onde o aplicativo está aberto, com o
  usuário e a senha de uma conta de serviço.
- A senha é criptografada pelo Windows (DPAPI) na pasta de dados do aplicativo e
  nunca é gravada no repositório.
- A tarefa roda todos os dias às 09:00 (ou ao ligar, se o horário passar) e
  executa o próprio aplicativo com `--verificar-nuvem`, sem abrir janela.
- Cada execução fica registrada na tabela `verificacoes` com o nome do computador,
  data/hora e total de auditorias. Se houver registros de outro computador, o
  aplicativo avisa antes de instalar de novo.
- **Executar agora** faz a consulta na hora; **Remover** apaga a tarefa e descarta
  a senha salva. As auditorias não são afetadas.

### Importar auditorias antigas

Em **Histórico de auditorias → Importar auditorias antigas**, escolha uma pasta
(por exemplo, o acervo de 2021 na rede). O aplicativo analisa os arquivos JSON,
mostra quantos são válidos, permite escolher ou criar a pasta de destino na nuvem
e envia tudo. A pasta original não é alterada, e relatórios já enviados são
ignorados pelo código único.

Depois da importação, os dados aparecem no dashboard e no próprio histórico,
inclusive no filtro por período.

### Excluir auditorias da nuvem

Somente o papel **acesso total** exclui auditorias. Em **Histórico de
auditorias**, selecione as linhas e clique em **Excluir**. O aplicativo pede
confirmação, mostra a quantidade e avisa que a ação não pode ser desfeita.

- Os itens de cada auditoria são removidos junto.
- Os relatórios que estiverem neste computador ou na pasta da rede **não** são
  afetados; para apagá-los, use o Windows.
- Excluir uma pasta **não** exclui auditorias: elas passam para "Sem pasta".

Se precisar apagar direto no Supabase, use **Table Editor → auditorias**; os itens
saem junto pela chave estrangeira.
