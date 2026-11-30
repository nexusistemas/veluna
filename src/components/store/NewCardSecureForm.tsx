import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Loader2, Lock } from 'lucide-react';
import {
  formatCpfInput,
  mountNewCardSecureFields,
  type CardInstallmentOption,
} from '../../lib/cardSecureFields';
import { formatBRL, onlyDigits } from '../../lib/formatters';
import type { MercadoPagoInstance, MercadoPagoSecureField } from '../../lib/mercadoPagoSdk';

interface NewCardSecureFormProps {
  mpPublicKey: string;
  total: number;
  defaultName?: string | null;
  defaultEmail?: string | null;
  defaultCpf?: string | null;
  hasSavedCards: boolean;
  onBackToSavedCards?: () => void;
  onSubmitPayment: (payload: Record<string, unknown>) => Promise<void>;
}

export default function NewCardSecureForm({
  mpPublicKey,
  total,
  defaultName,
  defaultEmail,
  defaultCpf,
  hasSavedCards,
  onBackToSavedCards,
  onSubmitPayment,
}: NewCardSecureFormProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const numberId = `mp-num-${uid}`;
  const expId = `mp-exp-${uid}`;
  const cvvId = `mp-cvv-${uid}`;
  const mpRef = useRef<MercadoPagoInstance | null>(null);

  const [holderName, setHolderName] = useState(defaultName?.trim() || '');
  const [cpf, setCpf] = useState(formatCpfInput(defaultCpf || ''));
  const [email, setEmail] = useState(defaultEmail?.trim() || '');
  const [saveCard, setSaveCard] = useState(true);
  const [brandId, setBrandId] = useState('');
  const [paymentType, setPaymentType] = useState('credit_card');
  const [installments, setInstallments] = useState(1);
  const [installmentOptions, setInstallmentOptions] = useState<CardInstallmentOption[]>([
    { installments: 1, label: `1x de ${formatBRL(total)} (à vista)` },
  ]);
  const [fieldsReady, setFieldsReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let mountedFields: MercadoPagoSecureField[] = [];
    setFieldsReady(false);
    setFormError(null);

    mountNewCardSecureFields({
      mpPublicKey,
      numberId,
      expId,
      cvvId,
      total,
      isActive: () => active,
      onMetaChange: (meta) => {
        if (meta.brandId) setBrandId(meta.brandId);
        setPaymentType(meta.paymentType);
        if (meta.installmentOptions) setInstallmentOptions(meta.installmentOptions);
        if (meta.defaultInstallments) setInstallments(meta.defaultInstallments);
      },
    })
      .then(({ mp, mounted }) => {
        if (!active) {
          mounted.forEach((f) => { try { f.unmount(); } catch { /* noop */ } });
          return;
        }
        mpRef.current = mp;
        mountedFields = mounted;
        setFieldsReady(true);
      })
      .catch((err) => {
        if (active) setFormError(err instanceof Error ? err.message : 'Erro ao carregar formulário do cartão.');
      });

    return () => {
      active = false;
      mountedFields.forEach((f) => { try { f.unmount(); } catch { /* noop */ } });
    };
  }, [mpPublicKey, numberId, expId, cvvId, total]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!mpRef.current) return;

    const cleanName = holderName.trim();
    const cpfDigits = onlyDigits(cpf);
    if (cleanName.length < 3) {
      setFormError('Informe o nome impresso no cartão.');
      return;
    }
    if (cpfDigits.length !== 11) {
      setFormError('Informe um CPF válido com 11 dígitos.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const tokenParams = {
        cardholderName: cleanName,
        identificationType: 'CPF',
        identificationNumber: cpfDigits,
      };
      const payToken = await mpRef.current.fields.createCardToken(tokenParams);
      if (!payToken?.id) throw new Error('Confira os dados do cartão e tente novamente.');

      let saveTokenId: string | null = null;
      if (saveCard) {
        const saveTok = await mpRef.current.fields.createCardToken(tokenParams).catch(() => null);
        saveTokenId = saveTok?.id ?? null;
      }

      await onSubmitPayment({
        token: payToken.id,
        save_card: saveCard,
        save_card_token: saveTokenId,
        payment_method_id: brandId || undefined,
        payment_type_id: paymentType || 'credit_card',
        installments,
        payer: {
          ...(email.trim() ? { email: email.trim() } : {}),
          identification: { type: 'CPF', number: cpfDigits },
        },
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Confira os dados do cartão e tente novamente.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      {hasSavedCards && onBackToSavedCards && (
        <button type="button" onClick={onBackToSavedCards} className="inline-flex min-h-[38px] items-center gap-1.5 text-xs font-bold text-brand hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Voltar para meus cartões salvos
        </button>
      )}

      {formError && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{formError}</p>
      )}

      <div className="space-y-1">
        <label className="block text-xs font-bold text-stone-700">Número do cartão</label>
        <div id={numberId} className="flex h-[46px] items-center rounded-xl border border-stone-300 bg-white px-3 focus-within:border-brand" />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="block text-xs font-bold text-stone-700">Validade</label>
          <div id={expId} className="flex h-[46px] items-center rounded-xl border border-stone-300 bg-white px-3 focus-within:border-brand" />
        </div>
        <div className="space-y-1">
          <label className="block text-xs font-bold text-stone-700">CVV</label>
          <div id={cvvId} className="flex h-[46px] items-center rounded-xl border border-stone-300 bg-white px-3 focus-within:border-brand" />
        </div>
      </div>

      <div className="space-y-1">
        <label className="block text-xs font-bold text-stone-700">Nome impresso no cartão</label>
        <input
          type="text" value={holderName} onChange={(e) => setHolderName(e.target.value)} placeholder="Como está no cartão"
          className="h-[46px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-brand focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label className="block text-xs font-bold text-stone-700">CPF do titular</label>
          <input
            type="text"
            inputMode="numeric"
            value={cpf}
            onChange={(e) => setCpf(formatCpfInput(e.target.value))}
            placeholder="000.000.000-00"
            className="h-[46px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-brand focus:outline-none"
          />
        </div>
        <div className="space-y-1">
          <label className="block text-xs font-bold text-stone-700">Parcelas</label>
          <select
            value={installments}
            onChange={(e) => setInstallments(Number(e.target.value) || 1)}
            disabled={paymentType === 'debit_card'}
            className="h-[46px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-800 focus:border-brand focus:outline-none"
          >
            {installmentOptions.map((opt) => (
              <option key={opt.installments} value={opt.installments}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {!defaultEmail && (
        <div className="space-y-1">
          <label className="block text-xs font-bold text-stone-700">E-mail do titular</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="seu@email.com"
            className="h-[46px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-brand focus:outline-none"
          />
        </div>
      )}

      <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-brand-100 bg-brand-50/40 p-3">
        <input
          type="checkbox"
          checked={saveCard}
          onChange={(e) => setSaveCard(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-stone-300 text-brand focus:ring-brand"
        />
        <span className="text-xs leading-relaxed text-stone-700">
          <strong className="text-stone-900">Salvar cartão para próximas compras</strong> — sem código CVV (você pode excluir quando quiser na sua conta).
        </span>
      </label>

      <button
        type="submit"
        disabled={submitting || !fieldsReady}
        className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-brand px-4 text-sm font-extrabold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
      >
        {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
        {submitting ? 'Processando pagamento...' : `Pagar ${formatBRL(total)}`}
      </button>
    </form>
  );
}
