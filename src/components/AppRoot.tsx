'use client';

import { useCallback, useEffect, useState } from 'react';
import AppShell from './AppShell';
import LoginScreen from './LoginScreen';
import TrocarSenhaScreen from './TrocarSenhaScreen';
import { getFpApp, type Conta } from '@/lib/fpApp';

type Estado = 'iniciando' | 'deslogado' | 'logado';

export default function AppRoot() {
  const [estado, setEstado] = useState<Estado>('iniciando');
  const [conta, setConta] = useState<Conta | null>(null);
  const [aviso, setAviso] = useState('');
  const [configurada, setConfigurada] = useState(true);

  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        const resposta = await getFpApp().authRestaurar();
        if (!ativo) return;
        setConfigurada(resposta.configurada !== false);
        if (resposta.conectado) {
          setConta(resposta);
          setAviso(resposta.message || '');
          setEstado('logado');
        } else {
          setAviso(resposta.message || '');
          setEstado('deslogado');
        }
      } catch {
        if (ativo) setEstado('deslogado');
      }
    })();
    return () => {
      ativo = false;
    };
  }, []);

  const entrar = useCallback(async (email: string, senha: string) => {
    const resposta = await getFpApp().authEntrar(email, senha);
    if (resposta.conectado) {
      setConta(resposta);
      setAviso(resposta.message || '');
      setEstado('logado');
      return null;
    }
    setConfigurada(resposta.configurada !== false);
    return resposta.message || 'Não foi possível entrar.';
  }, []);

  const sair = useCallback(async () => {
    await getFpApp().authSair();
    setConta(null);
    setAviso('Sessão encerrada.');
    setEstado('deslogado');
  }, []);

  if (estado === 'iniciando') {
    return (
      <div className="login-screen">
        <div className="boot-card">
          <img src="/logo-farma-ponte.png" alt="Farma Ponte" />
          <strong>Auditoria TI</strong>
          <span>Verificando acesso...</span>
        </div>
      </div>
    );
  }

  if (estado === 'deslogado' || !conta) {
    return <LoginScreen configurada={configurada} aviso={aviso} onEntrar={entrar} />;
  }

  if (conta.deveTrocarSenha) {
    return (
      <TrocarSenhaScreen
        conta={conta}
        onConcluir={(atualizada) => {
          setConta(atualizada);
          setAviso('');
        }}
        onSair={() => void sair()}
      />
    );
  }

  return <AppShell conta={conta} aviso={aviso} onSair={() => void sair()} />;
}
