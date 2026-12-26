import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Terminal,
  User
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiConfig, erpApi } from '../services/api';
import { SYSTEM_AUTHOR, SYSTEM_BUILD, SYSTEM_NAME, SYSTEM_VERSION } from '../constants/version';
import { FireBrandIcon } from './FireBrandIcon';

interface PasswordRecoveryViewProps {
  initialIdentifier?: string;
  onBackToLogin: () => void;
}

type RecoveryMethod = 'code' | 'server_key';
type RecoveryStep = 'request' | 'reset' | 'done';

export const PasswordRecoveryView: React.FC<PasswordRecoveryViewProps> = ({
  initialIdentifier = '',
  onBackToLogin
}) => {
  const { companySettings, authUsers, updateAuthUser } = useApp();

  const [method, setMethod] = useState<RecoveryMethod>('code');
  const [step, setStep] = useState<RecoveryStep>('request');
  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [code, setCode] = useState('');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [localPreviewCode, setLocalPreviewCode] = useState<string | null>(null);

  const companyDisplayName =
    companySettings.tradeName || companySettings.companyName || SYSTEM_NAME;

  const isLocalPreviewMode = !apiConfig.isConfigured;

  const handleRequestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = identifier.trim();
    if (!cleanId) {
      setErrorMessage('Informe seu usuário ou e-mail cadastrado.');
      return;
    }

    setErrorMessage('');
    setStatusMessage('');
    setIsSubmitting(true);

    try {
      if (apiConfig.isConfigured) {
        const res = await erpApi.auth.forgotPassword(cleanId);
        setStatusMessage(res.message);
        setStep('reset');
      } else {
        // Modo preview local (sem MySQL conectado)
        const normalized = cleanId.toLowerCase();
        const found = authUsers.find(
          (u) =>
            u.active !== false &&
            (u.username.toLowerCase() === normalized ||
              u.email.toLowerCase() === normalized ||
              (normalized === 'administrador' && u.username.toLowerCase() === 'admin'))
        );
        if (!found) {
          setStatusMessage(
            'Se o usuário ou e-mail informado estiver ativo, você poderá concluir a redefinição na próxima etapa.'
          );
          setLocalPreviewCode(null);
        } else {
          const generated = String(Math.floor(100000 + Math.random() * 900000));
          setLocalPreviewCode(generated);
          setStatusMessage(
            `Modo demonstração local (sem servidor MySQL conectado): utilize o código temporário ${generated} para testar o fluxo de redefinição.`
          );
        }
        setStep('reset');
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Não foi possível solicitar a recuperação de senha.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setStatusMessage('');

    const cleanId = identifier.trim();
    if (!cleanId) {
      setErrorMessage('Informe seu usuário ou e-mail cadastrado.');
      return;
    }
    if (newPassword.trim().length < 6) {
      setErrorMessage('A nova senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('A confirmação de senha não confere com a nova senha digitada.');
      return;
    }
    if (method === 'code' && !code.trim()) {
      setErrorMessage('Informe o código de 6 dígitos gerado pelo servidor.');
      return;
    }
    if (method === 'server_key' && !recoveryKey.trim()) {
      setErrorMessage('Informe a chave PASSWORD_RECOVERY_KEY configurada no arquivo .env da VPS.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (apiConfig.isConfigured) {
        const res = await erpApi.auth.resetPassword({
          identifier: cleanId,
          code: method === 'code' ? code.trim() : undefined,
          recoveryKey: method === 'server_key' ? recoveryKey.trim() : undefined,
          newPassword
        });
        setStatusMessage(res.message);
        setStep('done');
      } else {
        if (method === 'code' && (!localPreviewCode || code.trim() !== localPreviewCode)) {
          setErrorMessage('Código temporário inválido. Solicite um novo código e tente novamente.');
          setIsSubmitting(false);
          return;
        }
        const normalized = cleanId.toLowerCase();
        const target = authUsers.find(
          (u) =>
            u.active !== false &&
            (u.username.toLowerCase() === normalized ||
              u.email.toLowerCase() === normalized ||
              (normalized === 'administrador' && u.username.toLowerCase() === 'admin'))
        );
        if (!target) {
          setErrorMessage('Usuário não encontrado no modo local.');
          setIsSubmitting(false);
          return;
        }
        updateAuthUser(target.id, { password: newPassword });
        setLocalPreviewCode(null);
        setStatusMessage('Senha redefinida com sucesso! Você já pode entrar com sua nova senha.');
        setStep('done');
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Não foi possível redefinir a senha. Verifique os dados informados.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col justify-between bg-[#FFFBF2] text-[#1C1917] font-sans relative overflow-x-hidden selection:bg-orange-500 selection:text-white">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top_left,_rgba(250,204,21,0.34),_transparent_52%),radial-gradient(ellipse_at_bottom_right,_rgba(249,115,22,0.28),_transparent_54%),radial-gradient(ellipse_at_center_right,_rgba(251,146,60,0.16),_transparent_48%),linear-gradient(155deg,_#FFFBEB_0%,_#FFF7ED_50%,_#FFEDD5_100%)]"
      />

      <div className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 py-8 sm:py-12 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Coluna Esquerda: Identidade + Orientações seguras */}
          <div className="lg:col-span-5 flex flex-col items-center lg:items-start text-center lg:text-left space-y-5">
            <div className="flex flex-col sm:flex-row items-center gap-4">
              {companySettings.logoUrl ? (
                <div className="p-3 rounded-2xl bg-white border border-orange-200/80 shadow-md shrink-0">
                  <img
                    src={companySettings.logoUrl}
                    alt={companyDisplayName}
                    referrerPolicy="no-referrer"
                    className="h-14 sm:h-16 max-w-[180px] object-contain"
                  />
                </div>
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#FFFBEB] via-[#FEF3C7] to-[#FFEDD5] border border-orange-300/70 flex items-center justify-center shadow-md shrink-0">
                  <FireBrandIcon className="w-11 h-11" />
                </div>
              )}

              <div>
                <div className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#1C1917]">
                  {companyDisplayName}
                </div>
                <div className="text-xs font-semibold text-[#C2410C] mt-0.5">
                  Recuperação Segura de Acesso
                </div>
              </div>
            </div>

            <div className="space-y-2.5 max-w-md">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1C1917] tracking-tight leading-tight">
                Recupere sua senha com segurança.
              </h1>
              <p className="text-sm text-[#57534E] leading-relaxed">
                O código temporário expira em 15 minutos, tem uso único e todas as sessões anteriores são encerradas automaticamente após a troca da senha.
              </p>
            </div>

            <div className="w-full max-w-md bg-white/80 border border-orange-200/80 rounded-2xl p-4 text-left space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#9A3412]">
                <Terminal className="w-4 h-4 shrink-0" />
                Como visualizar o código na VPS
              </div>
              <p className="text-xs text-[#57534E] leading-relaxed">
                Após solicitar o código de 6 dígitos, o administrador do servidor pode consultá-lo com segurança executando no terminal:
              </p>
              <code className="block text-[11px] font-mono bg-[#1C1917] text-amber-300 px-3 py-2 rounded-lg overflow-x-auto">
                pm2 logs fire-gestao --lines 20 --nostream
              </code>
              <p className="text-[11px] text-[#78716C]">
                Opcionalmente, utilize a opção <strong>Chave do Servidor (.env)</strong> se a variável <code className="font-mono">PASSWORD_RECOVERY_KEY</code> estiver configurada.
              </p>
            </div>
          </div>

          {/* Coluna Direita: Cartão de Recuperação */}
          <div className="lg:col-span-7 w-full">
            <div className="w-full max-w-lg mx-auto lg:ml-auto bg-white/95 backdrop-blur-md rounded-3xl overflow-hidden shadow-[0_24px_60px_-18px_rgba(234,88,12,0.22)] border border-orange-200/80">
              <div className="h-1.5 w-full bg-gradient-to-r from-[#FACC15] via-[#F97316] to-[#EA580C]" />

              <div className="p-7 sm:p-9">
                <div className="flex items-center justify-between mb-6">
                  <button
                    type="button"
                    onClick={onBackToLogin}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C2410C] hover:text-[#9A3412] cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Voltar ao Login
                  </button>
                  <span className="text-xs font-medium text-[#78716C]">
                    {step === 'request'
                      ? 'Etapa 1 de 2'
                      : step === 'reset'
                      ? 'Etapa 2 de 2'
                      : 'Concluído'}
                  </span>
                </div>

                <div className="mb-6">
                  <div className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-gradient-to-br from-[#FEF9C3] to-[#FFEDD5] border border-orange-200 mb-3">
                    {step === 'done' ? (
                      <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                    ) : (
                      <KeyRound className="w-5 h-5 text-[#EA580C]" />
                    )}
                  </div>
                  <h2 className="text-2xl font-extrabold text-[#1C1917] tracking-tight">
                    {step === 'done' ? 'Senha Atualizada' : 'Recuperar Senha'}
                  </h2>
                  <p className="text-sm text-[#78716C] mt-1">
                    {step === 'request' &&
                      'Informe seu usuário ou e-mail para gerar o código temporário ou use a chave do servidor.'}
                    {step === 'reset' &&
                      'Digite o código de verificação e escolha uma nova senha forte (mínimo 6 caracteres).'}
                    {step === 'done' &&
                      'Sua nova senha já está ativa. Retorne à tela de login para entrar no sistema.'}
                  </p>
                </div>

                {/* Seletor de método (exceto quando concluído) */}
                {step !== 'done' && !isLocalPreviewMode && (
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-orange-50/80 border border-orange-200/70 rounded-xl mb-5">
                    <button
                      type="button"
                      onClick={() => {
                        setMethod('code');
                        setErrorMessage('');
                      }}
                      className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        method === 'code'
                          ? 'bg-white text-[#C2410C] shadow-xs border border-orange-200/80'
                          : 'text-[#78716C] hover:text-[#1C1917]'
                      }`}
                    >
                      Código de 6 dígitos
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMethod('server_key');
                        setStep('reset');
                        setErrorMessage('');
                      }}
                      className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        method === 'server_key'
                          ? 'bg-white text-[#C2410C] shadow-xs border border-orange-200/80'
                          : 'text-[#78716C] hover:text-[#1C1917]'
                      }`}
                    >
                      Chave do Servidor (.env)
                    </button>
                  </div>
                )}

                {errorMessage && (
                  <div
                    role="alert"
                    className="mb-5 p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-medium flex items-start gap-2.5"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                {statusMessage && (
                  <div
                    role="status"
                    className={`mb-5 p-3.5 rounded-xl text-xs font-medium flex items-start gap-2.5 border ${
                      step === 'done'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    {step === 'done' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : (
                      <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    )}
                    <span>{statusMessage}</span>
                  </div>
                )}

                {/* ETAPA 1: Solicitar Código */}
                {step === 'request' && method === 'code' && (
                  <form onSubmit={handleRequestCode} className="space-y-4">
                    <div>
                      <label
                        htmlFor="recovery-identifier"
                        className="block text-sm font-semibold text-[#292524] mb-1.5"
                      >
                        Usuário ou E-mail cadastrado
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-orange-500/80">
                          <User className="w-4 h-4" />
                        </div>
                        <input
                          id="recovery-identifier"
                          type="text"
                          required
                          autoFocus
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder="admin ou seu@email.com.br"
                          className="w-full pl-10 pr-4 py-3 bg-[#FFFDF9] border border-orange-200 rounded-xl text-sm font-medium text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-hidden focus:ring-2 focus:ring-orange-500/40 focus:border-orange-500"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-3 px-5 rounded-xl bg-gradient-to-r from-[#C2410C] via-[#EA580C] to-[#F59E0B] hover:from-[#9A3412] hover:via-[#C2410C] hover:to-[#D97706] text-white font-bold text-sm shadow-lg shadow-orange-500/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
                    >
                      {isSubmitting ? (
                        <span>Gerando código...</span>
                      ) : (
                        <>
                          <span>Gerar Código de Recuperação</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>

                    <div className="text-center pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMessage('');
                          setStep('reset');
                        }}
                        className="text-xs font-semibold text-[#78716C] hover:text-[#C2410C] hover:underline cursor-pointer"
                      >
                        Já possuo um código de 6 dígitos
                      </button>
                    </div>
                  </form>
                )}

                {/* ETAPA 2: Inserir Código / Chave + Nova Senha */}
                {step === 'reset' && (
                  <form onSubmit={handleResetPassword} className="space-y-4">
                    <div>
                      <label
                        htmlFor="reset-identifier"
                        className="block text-xs font-semibold text-[#292524] mb-1"
                      >
                        Usuário ou E-mail
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-orange-500/80">
                          <User className="w-4 h-4" />
                        </div>
                        <input
                          id="reset-identifier"
                          type="text"
                          required
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder="admin ou seu@email.com.br"
                          className="w-full pl-10 pr-4 py-2.5 bg-[#FFFDF9] border border-orange-200 rounded-xl text-sm font-medium text-[#1C1917] focus:outline-hidden focus:ring-2 focus:ring-orange-500/40 focus:border-orange-500"
                        />
                      </div>
                    </div>

                    {method === 'code' ? (
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label
                            htmlFor="reset-code"
                            className="block text-xs font-semibold text-[#292524]"
                          >
                            Código de Verificação (6 dígitos)
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              setStep('request');
                              setErrorMessage('');
                            }}
                            className="text-[11px] font-semibold text-[#C2410C] hover:underline cursor-pointer"
                          >
                            Gerar novo código
                          </button>
                        </div>
                        <input
                          id="reset-code"
                          type="text"
                          inputMode="numeric"
                          maxLength={8}
                          required
                          value={code}
                          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="000000"
                          className="w-full px-4 py-2.5 bg-[#FFFDF9] border border-orange-200 rounded-xl text-base font-mono tracking-[0.25em] text-center font-bold text-[#1C1917] focus:outline-hidden focus:ring-2 focus:ring-orange-500/40 focus:border-orange-500"
                        />
                      </div>
                    ) : (
                      <div>
                        <label
                          htmlFor="reset-server-key"
                          className="block text-xs font-semibold text-[#292524] mb-1"
                        >
                          Chave de Recuperação do Servidor (PASSWORD_RECOVERY_KEY)
                        </label>
                        <input
                          id="reset-server-key"
                          type="password"
                          required
                          value={recoveryKey}
                          onChange={(e) => setRecoveryKey(e.target.value)}
                          placeholder="Cole o valor de PASSWORD_RECOVERY_KEY do .env"
                          className="w-full px-3.5 py-2.5 bg-[#FFFDF9] border border-orange-200 rounded-xl text-sm font-mono text-[#1C1917] focus:outline-hidden focus:ring-2 focus:ring-orange-500/40 focus:border-orange-500"
                        />
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="reset-new-password"
                        className="block text-xs font-semibold text-[#292524] mb-1"
                      >
                        Nova Senha (mínimo 6 caracteres)
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-orange-500/80">
                          <Lock className="w-4 h-4" />
                        </div>
                        <input
                          id="reset-new-password"
                          type={showNewPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Digite sua nova senha"
                          className="w-full pl-10 pr-11 py-2.5 bg-[#FFFDF9] border border-orange-200 rounded-xl text-sm font-mono text-[#1C1917] focus:outline-hidden focus:ring-2 focus:ring-orange-500/40 focus:border-orange-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword((p) => !p)}
                          className="absolute inset-y-0 right-0 px-3 flex items-center text-[#78716C] hover:text-[#EA580C] cursor-pointer"
                          aria-label={showNewPassword ? 'Ocultar nova senha' : 'Ver nova senha'}
                        >
                          {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="reset-confirm-password"
                        className="block text-xs font-semibold text-[#292524] mb-1"
                      >
                        Confirmar Nova Senha
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-orange-500/80">
                          <Lock className="w-4 h-4" />
                        </div>
                        <input
                          id="reset-confirm-password"
                          type={showConfirmPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Repita sua nova senha"
                          className="w-full pl-10 pr-11 py-2.5 bg-[#FFFDF9] border border-orange-200 rounded-xl text-sm font-mono text-[#1C1917] focus:outline-hidden focus:ring-2 focus:ring-orange-500/40 focus:border-orange-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((p) => !p)}
                          className="absolute inset-y-0 right-0 px-3 flex items-center text-[#78716C] hover:text-[#EA580C] cursor-pointer"
                          aria-label={showConfirmPassword ? 'Ocultar confirmação' : 'Ver confirmação'}
                        >
                          {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {confirmPassword && newPassword !== confirmPassword && (
                        <p className="text-[11px] text-rose-600 mt-1">As senhas digitadas não coincidem.</p>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full mt-1 py-3 px-5 rounded-xl bg-gradient-to-r from-[#C2410C] via-[#EA580C] to-[#F59E0B] hover:from-[#9A3412] hover:via-[#C2410C] hover:to-[#D97706] text-white font-bold text-sm shadow-lg shadow-orange-500/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
                    >
                      {isSubmitting ? 'Redefinindo senha...' : 'Salvar Nova Senha'}
                    </button>
                  </form>
                )}

                {/* ETAPA 3: Sucesso */}
                {step === 'done' && (
                  <button
                    type="button"
                    onClick={onBackToLogin}
                    className="w-full py-3.5 px-6 rounded-xl bg-gradient-to-r from-[#C2410C] via-[#EA580C] to-[#F59E0B] hover:from-[#9A3412] hover:via-[#C2410C] hover:to-[#D97706] text-white font-bold text-sm shadow-lg shadow-orange-500/25 transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Ir para a Tela de Login
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <footer className="relative z-10 w-full py-5 text-center text-sm text-white/90 space-y-1 px-4 border-t border-orange-800/20 bg-gradient-to-r from-[#C2410C] via-[#EA580C] to-[#F59E0B]">
        <div className="flex items-center justify-center gap-2.5 flex-wrap">
          <span>
            Sistema desenvolvido por{' '}
            <strong className="font-bold text-white tracking-wide">{SYSTEM_AUTHOR}</strong>
          </span>
          <span aria-hidden="true" className="text-white/60">·</span>
          <span className="font-mono text-white font-semibold">
            {SYSTEM_VERSION} (Build {SYSTEM_BUILD})
          </span>
        </div>
        <div className="text-xs sm:text-sm text-white/85">
          {companyDisplayName} · Todos os direitos reservados
        </div>
      </footer>
    </div>
  );
};
