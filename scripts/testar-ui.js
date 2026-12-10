// Teste de fumaça da interface: abre o aplicativo real (Electron), valida o login,
// percorre as telas, executa uma ferramenta e salva capturas de tela.
//
// Uso:
//   npx electron scripts/testar-ui.js
//   FP_TESTE_EMAIL=... FP_TESTE_SENHA=... npx electron scripts/testar-ui.js
//
// Sem credenciais, o teste confere a tela de login e a mensagem de senha errada.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const saida = path.join(os.tmpdir(), 'opencode', 'smoke');
const emailTeste = process.env.FP_TESTE_EMAIL || '';
const senhaTeste = process.env.FP_TESTE_SENHA || '';
const mensagens = [];

app.on('web-contents-created', (_evento, conteudo) => {
  conteudo.on('console-message', (...args) => {
    const detalhe = args[1] && typeof args[1] === 'object' ? args[1] : { level: args[1], message: args[2] };
    mensagens.push(`[console:${detalhe.level}] ${detalhe.message}`);
  });
  conteudo.on('did-fail-load', (_e, codigo, descricao, url) => {
    mensagens.push(`[falha] ${codigo} ${descricao} ${url}`);
  });
});

require('../electron/main.js');

const pausa = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

async function forcarQuadro(win) {
  win.setSize(1180, 781);
  await pausa(250);
  win.setSize(1180, 780);
  await pausa(250);
}

async function capturar(win, nome) {
  fs.mkdirSync(saida, { recursive: true });
  try {
    const imagem = await win.webContents.capturePage();
    fs.writeFileSync(path.join(saida, `${nome}.png`), imagem.toPNG());
    return;
  } catch {
    const depurador = win.webContents.debugger;
    if (!depurador.isAttached()) depurador.attach('1.3');
    await depurador.sendCommand('Emulation.setDeviceMetricsOverride', {
      width: 1180,
      height: 780,
      deviceScaleFactor: 1,
      mobile: false
    });
    const { data } = await depurador.sendCommand('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(saida, `${nome}.png`), Buffer.from(data, 'base64'));
  }
}

function preencherLogin(identificador, senha) {
  return `(() => {
    const email = document.getElementById('login-email');
    const senha = document.getElementById('login-senha');
    if (!email || !senha) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(email, ${JSON.stringify(identificador)});
    email.dispatchEvent(new Event('input', { bubbles: true }));
    setter.call(senha, ${JSON.stringify(senha)});
    senha.dispatchEvent(new Event('input', { bubbles: true }));
    email.form.requestSubmit();
    return true;
  })()`;
}

function clicarNav(win, texto) {
  return win.webContents.executeJavaScript(`
    (() => {
      const alvo = [...document.querySelectorAll('.nav')].find((b) => b.textContent.includes(${JSON.stringify(texto)}));
      if (alvo) alvo.click();
      return !!alvo;
    })()
  `);
}

app.whenReady().then(async () => {
  const resultado = {};
  try {
    await pausa(1200);
    const win = BrowserWindow.getAllWindows()[0];
    win.setSkipTaskbar(true);
    await pausa(4500);

    resultado.temApi = await win.webContents.executeJavaScript(
      "typeof window.fpApp === 'object' && typeof window.fpApp.authEntrar === 'function'"
    );

    const telaLogin = await win.webContents.executeJavaScript(
      "!!document.getElementById('login-email')"
    );
    resultado.telaLogin = telaLogin;

    if (telaLogin) {
      await forcarQuadro(win);
      await capturar(win, '0-login');

      // Senha errada: confere a mensagem devolvida pelo Supabase.
      await win.webContents.executeJavaScript(preencherLogin('ti.sem.usuario', 'senha-errada-123'));
      await pausa(6000);
      resultado.erroLogin = await win.webContents.executeJavaScript(
        "(document.querySelector('.login-msg')?.textContent || '').slice(0, 200)"
      );
      await forcarQuadro(win);
      await capturar(win, '0-login-erro');

      if (emailTeste && senhaTeste) {
        await win.webContents.executeJavaScript(preencherLogin(emailTeste, senhaTeste));
        await pausa(9000);
      }
    }

    const logado = await win.webContents.executeJavaScript("!!document.querySelector('.app-shell')");
    resultado.logado = logado;

    if (logado) {
      resultado.titulo = await win.webContents.executeJavaScript(
        "document.getElementById('page-title')?.textContent"
      );
      resultado.menus = await win.webContents.executeJavaScript(
        "[...document.querySelectorAll('.nav')].map((b) => b.textContent.trim())"
      );
      resultado.papel = await win.webContents.executeJavaScript(
        "(document.querySelector('.conta-ativa small')?.textContent || '').trim()"
      );
      await forcarQuadro(win);
      await capturar(win, '1-dashboard');

      if (await clicarNav(win, 'Nova auditoria')) {
        await pausa(600);
        resultado.tituloAuditoria = await win.webContents.executeJavaScript(
          "document.getElementById('page-title')?.textContent"
        );
        await forcarQuadro(win);
        await capturar(win, '2-auditoria');
      }

      if (await clicarNav(win, 'Relatórios')) {
        await pausa(600);
        await forcarQuadro(win);
        await capturar(win, '3-relatorios');
      }

      if (await clicarNav(win, 'Nuvem')) {
        await pausa(600);
        resultado.tituloNuvem = await win.webContents.executeJavaScript(
          "document.getElementById('page-title')?.textContent"
        );
        await forcarQuadro(win);
        await capturar(win, '4-nuvem');
      }

      if (await clicarNav(win, 'Administração')) {
        await pausa(1500);
        resultado.tituloAdmin = await win.webContents.executeJavaScript(
          "document.getElementById('page-title')?.textContent"
        );
        resultado.linhasAdmin = await win.webContents.executeJavaScript(
          "document.querySelectorAll('.user-table tbody tr').length"
        );
        resultado.erroAdmin = await win.webContents.executeJavaScript(
          "(document.querySelector('.erro-texto')?.textContent || '').slice(0, 300)"
        );
        await forcarQuadro(win);
        await capturar(win, '5-admin');
      }

      const achouFerramenta = await win.webContents.executeJavaScript(`
        (() => {
          const alvo = [...document.querySelectorAll('.side-tool')].find((b) => b.textContent.includes('Firewall do Windows'));
          if (alvo) alvo.click();
          return !!alvo;
        })()
      `);
      resultado.achouFerramenta = achouFerramenta;
      if (achouFerramenta) {
        await pausa(600);
        await win.webContents.executeJavaScript("document.getElementById('run-tool-check')?.click()");
        await pausa(12000);
        resultado.statusFerramenta = await win.webContents.executeJavaScript(
          "document.getElementById('tool-status')?.textContent"
        );
        resultado.resultadoFerramenta = await win.webContents.executeJavaScript(
          "(document.getElementById('tool-results')?.textContent || '').slice(0, 200)"
        );
        await forcarQuadro(win);
        await capturar(win, '6-ferramenta');
      }
    }

    resultado.mensagens = mensagens;
    fs.mkdirSync(saida, { recursive: true });
    fs.writeFileSync(path.join(saida, 'resultado.json'), JSON.stringify(resultado, null, 2));
  } catch (erro) {
    fs.mkdirSync(saida, { recursive: true });
    fs.writeFileSync(
      path.join(saida, 'erro.txt'),
      String(erro && erro.stack ? erro.stack : erro) + '\n\nMensagens:\n' + mensagens.join('\n')
    );
  } finally {
    app.exit(0);
  }
});
