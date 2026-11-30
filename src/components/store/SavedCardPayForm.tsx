import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Loader2, Lock, Plus } from 'lucide-react';
import { formatBRL } from '../../lib/formatters';
import { loadMercadoPagoSdk, type MercadoPagoInstance, type MercadoPagoSecureField } from '../../lib/mercadoPagoSdk';
import type { CustomerSavedCard } from '../../types/customer';
import SavedCardsList from './SavedCardsList';

interface InstallmentOption {
  installments: number;
  label: string;
}

interface SavedCardPayFormProps {
  mpPublicKey: string;
  total: number;
  customerEmail?: string | null;
  cards: CustomerSavedCard[];
  deletingCardId: string | null;
  onDeleteCard: (cardId: string) => Promise<void>;
  onUseNewCard: () => void;
  onSubmitPayment: (payload: Record<string, unknown>) => Promise<void>;
}

export default function SavedCardPayForm({
  mpPublicKey,
  total,
  customerEmail,
  cards,
  deletingCardId,
  onDeleteCard,
  onUseNewCard,
  onSubmitPayment,
}: SavedCardPayFormProps) {
  const rawId = useId();
  const cvvContainerId = `mp-saved-cvv-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const mpRef = useRef<MercadoPagoInstance | null>(null);
  const cvvFieldRef = useRef<MercadoPagoSecureField | null>(null);

  const [selectedCardId, setSelectedCardId] = useState<string>(cards[0]?.id ?? '');
  const [installments, setInstallments] = useState<number>(1);
  const [installmentOptions, setInstallmentOptions] = useState<InstallmentOption[]>([
    { installments: 1, label: `1x de ${formatBRL(total)} (à vista)` },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [fieldReady, setFieldReady] = useState(false);

  const selectedCard = cards.find((c) => c.id === selectedCardId) ?? cards[0] ?? null;

  useEffect(() => {
    if (cards.length > 0 && !cards.some((c) => c.id === selectedCardId)) {
      setSelectedCardId(cards[0].id);
    }
  }, [cards, selectedCardId]);

  useEffect(() => {
    let active = true;
    let mountedField: MercadoPagoSecureField | null = null;
    setFieldReady(false);
    setFieldError(null);

    const setup = async () => {
      try {
        const mp = await loadMercadoPagoSdk(mpPublicKey);
        if (!active) return;
        mpRef.current = mp;

        const container = document.getElementById(cvvContainerId);
        if (container) container.innerHTML = '';

        const field = mp.fields.create('securityCode', {
          placeholder: 'CVV (3 ou 4 dígitos)',
          style: { fontSize: '14px', color: '#1c1917' },
        });
        mountedField = field.mount(cvvContainerId);
        cvvFieldRef.current = mountedField;
        if (active) setFieldReady(true);
      } catch (err) {
        if (active) {
          setFieldError(err instanceof Error ? err.message : 'Erro ao carregar campo seguro de CVV.');
        }
      }
    };

    void setup();
    return () => {
      active = false;
      try {
        mountedField?.unmount();
      } catch {
        // Ignora desmontagem
      }
    };
  }, [mpPublicKey, cvvContainerId]);

  useEffect(() => {
    let active = true;
    const defaultOpt = [{ installments: 1, label: `1x de ${formatBRL(total)} (à vista)` }];

    const loadInstallments = async () => {
      if (!selectedCard || selectedCard.payment_type === 'debit_card') {
        if (active) {
          setInstallmentOptions(defaultOpt);
          setInstallments(1);
        }
        return;
      }

      const bin = selectedCard.first_six_digits?.trim();
      if (!bin || bin.length < 6) {
        if (active) setInstallmentOptions(defaultOpt);
        return;
      }

      try {
        const mp = mpRef.current ?? (await loadMercadoPagoSdk(mpPublicKey));
        const res = await mp.getInstallments({
          amount: total.toFixed(2),
          bin,
          paymentTypeId: selectedCard.payment_type || 'credit_card',
        });
        const costs = res?.[0]?.payer_costs ?? [];
        if (active && costs.length > 0) {
          setInstallmentOptions(
            costs.map((c) => ({
              installments: c.installments,
              label: c.recommended_message || `${c.installments}x`,
            })),
          );
          setInstallments(costs[0].installments);
        } else if (active) {
          setInstallmentOptions(defaultOpt);
        }
      } catch {
        if (active) setInstallmentOptions(defaultOpt);
      }
    };

    void loadInstallments();
    return () => {
      active = false;
    };
  }, [selectedCard, total, mpPublicKey]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCard || !mpRef.current) return;

    setSubmitting(true);
    setFieldError(null);
    try {
      const tokenResult = await mpRef.current.fields.createCardToken({
        cardId: selectedCard.mp_card_id,
      });
      if (!tokenResult?.id) {
        throw new Error('Verifique o código de segurança (CVV) informado.');
      }

      await onSubmitPayment({
        token: tokenResult.id,
        saved_card_id: selectedCard.mp_card_id,
        payment_method_id: selectedCard.brand,
        payment_type_id: selectedCard.payment_type || 'credit_card',
        installments,
        payer: customerEmail ? { email: customerEmail } : undefined,
      });
    } catch (err) {
      setFieldError(
        err instanceof Error ? err.message : 'Verifique o código de segurança (CVV) e tente novamente.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      <div className="space-y-1.5">
        <p className="text-xs font-bold text-stone-800">Seus cartões salvos</p>
        <SavedCardsList
          cards={cards}
          selectedCardId={selectedCard?.id ?? null}
          onSelectCard={setSelectedCardId}
          onDeleteCard={onDeleteCard}
          deletingCardId={deletingCardId}
        />
      </div>

      {fieldError && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {fieldError}
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label className="block text-xs font-bold text-stone-700">
            Código de Segurança (CVV)
          </label>
          <div
            id={cvvContainerId}
            className="flex h-[46px] items-center rounded-xl border border-stone-300 bg-white px-3 focus-within:border-brand"
          />
          <p className="text-[10px] text-stone-500">
            Por segurança, nunca salvamos seu CVV.
          </p>
        </div>

        <div className="space-y-1">
          <label className="block text-xs font-bold text-stone-700">Parcelas</label>
          <select
            value={installments}
            onChange={(e) => setInstallments(Number(e.target.value) || 1)}
            disabled={selectedCard?.payment_type === 'debit_card'}
            className="h-[46px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-800 focus:border-brand focus:outline-none disabled:bg-stone-100"
          >
            {installmentOptions.map((opt) => (
              <option key={opt.installments} value={opt.installments}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <button
        type="submit"
        disabled={submitting || !fieldReady || !selectedCard}
        className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-brand px-4 text-sm font-extrabold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
      >
        {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
        {submitting ? 'Processando pagamento...' : `Pagar ${formatBRL(total)} com cartão salvo`}
      </button>

      <button
        type="button"
        onClick={onUseNewCard}
        className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 text-xs font-bold text-stone-700 hover:border-brand-200 hover:text-brand"
      >
        <Plus className="h-4 w-4" />
        Usar outro cartão
      </button>
    </form>
  );
}
