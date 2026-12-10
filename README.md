# Auditoria TI

Aplicativo portátil de auditoria de computadores. A interface foi convertida para
**Next.js + React** e continua executando as ações locais pelo **Electron**
(PowerShell, pastas do Windows, relatórios e sincronização com a rede), sem perda
de funcionalidades.

- Versão: **1.11.0**
- Plataforma: Windows 10/11 (interface Next.js). Para Windows 7/8/8.1 existe a
  versão com a interface original em `electron-win7/` — veja a seção específica.
- Funciona a partir de um pendrive, sem instalação.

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

A nuvem é opcional: sem ela, o aplicativo continua funcionando só com os
relatórios locais. Com ela, as auditorias de todos os técnicos ficam em um só
lugar e o dashboard soma as duas origens.

### 1. Criar as tabelas

No projeto do Supabase, abra **Database → SQL Editor**, cole o conteúdo de
`supabase/schema.sql` e execute. O script cria as tabelas, as permissões e as
funções usadas pelo aplicativo. Pode ser executado novamente sem erro.

### 2. Criar os logins dos técnicos

Em **Authentication → Users → Add user**, cadastre o e-mail e a senha de cada
técnico. Não é preciso confirmar o e-mail para uso interno.

### 3. Configurar o aplicativo

Em **Project Settings → API**, copie a *Project URL* e a chave *publishable* e
preencha o arquivo local `electron/resources/config.json`:

```json
"supabase": {
  "url": "https://referencia.supabase.co",
  "chave": "sb_publishable_..."
}
```

### 4. Enviar

Abra o aplicativo, entre em **Nuvem de auditorias**, informe e-mail e senha e
clique em **Enviar auditorias novas**. Só as auditorias ainda não enviadas são
gravadas; as demais são ignoradas. Nada é apagado nem substituído.

### Como o acesso é protegido

- O login vale apenas enquanto o aplicativo estiver aberto; a senha e o token não
  são gravados em disco.
- A chave `publishable` é pública por natureza: quem tiver a chave, sem login,
  não lê nem grava nada, porque o script SQL ativa a segurança por linha (RLS) e
  libera o acesso apenas para usuários autenticados.
- A chave `secret` (ou `service_role`) dá acesso total e **nunca** deve ser
  colocada no aplicativo nem no repositório.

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

O script `scripts/testar-ui.js` abre o aplicativo, percorre as telas, executa uma
ferramenta de diagnóstico e salva capturas de tela e o log de console:

```bash
npx electron scripts/testar-ui.js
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
