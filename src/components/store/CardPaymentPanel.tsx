import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { deleteMySavedCard, listMySavedCards } from '../../services/customerCardsService';
import {
  createCheckoutPreferenceLink,
  processCardPayment,
} from '../../services/paymentService';
import type { CustomerSavedCard } from '../../types/customer';
import GuestCardBrick from './GuestCardBrick';
import NewCardSecureForm from './NewCardSecureForm';
import SavedCardPayForm from './SavedCardPayForm';

interface CardPaymentPanelProps {
  orderId: string;
  publicToken: string;
  total: number;
  mpPublicKey: string | null;
  customerEmail?: string | null;
  onPaymentApproved: () => void;
}

export default function CardPaymentPanel({
  orderId,
  publicToken,
  total,
  mpPublicKey,
  customerEmail,
  onPaymentApproved,
}: CardPaymentPanelProps) {
  const { user } = useAuth();
  const cleanKey = mpPublicKey?.trim() ?? '';

  const [savedCards, setSavedCards] = useState<CustomerSavedCard[]>([]);
  const [loadingCards, setLoadingCards] = useState(Boolean(user && cleanKey));
  const [cardMode, setCardMode] = useState<'saved' | 'new'>('saved');
  const [deletingCardId, setDeletingCardId] = useState<string | null>(null);

  const [brickError, setBrickError] = useState<string | null>(null);
  const [processingError, setProcessingError] = useState<string | null>(null);
  const [pendingNotice, setPendingNotice] = useState<string | null>(null);
  const [approved, setApproved] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [openingLink, setOpeningLink] = useState(false);

  const userMeta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const defaultName = String(userMeta.full_name ?? userMeta.name ?? '').trim() || null;
  const defaultCpf = String(userMeta.cpf ?? '').trim() || null;
  const resolvedEmail = customerEmail || user?.email || null;

  useEffect(() => {
    if (!user || !cleanKey) {
      setSavedCards([]);
      setLoadingCards(false);
      return;
    }

    let active = true;
    setLoadingCards(true);
    listMySavedCards()
      .then((cards) => {
        if (!active) return;
        setSavedCards(cards);
        setCardMode(cards.length > 0 ? 'saved' : 'new');
      })
      .catch(() => {
        if (active) setCardMode('new');
      })
      .finally(() => {
        if (active) setLoadingCards(false);
      });

    return () => {
      active = false;
    };
  }, [user, cleanKey]);

  const submitToMercadoPago = useCallback(
    async (formData: Record<string, unknown>) => {
      setProcessingError(null);
      setPendingNotice(null);
      try {
        const res = await processCardPayment(orderId, formData, publicToken);
        if (res.card_saved) setSavedNotice(true);
        if (res.payment_status === 'approved') {
          setApproved(true);
          onPaymentApproved();
        } else if (res.payment_status === 'rejected') {
          setProcessingError('Cartão não autorizado. Verifique os dados ou tente outro cartão.');
        } else {
          setPendingNotice('Pagamento em análise pelo banco. Atualizaremos seu pedido em instantes.');
          onPaymentApproved();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao processar pagamento no cartão.';
        setProcessingError(msg);
        throw err;
      }
    },
    [orderId, publicToken, onPaymentApproved],
  );

  const handleDeleteSavedCard = async (cardId: string) => {
    setDeletingCardId(cardId);
    setProcessingError(null);
    try {
      const updated = await deleteMySavedCard(cardId);
      setSavedCards(updated);
      if (updated.length === 0) setCardMode('new');
    } catch (err) {
      setProcessingError(err instanceof Error ? err.message : 'Erro ao excluir cartão salvo.');
    } finally {
      setDeletingCardId(null);
    }
  };

  const handleOpenSecureLink = async () => {
    setOpeningLink(true);
    setProcessingError(null);
    try {
      const res = await createCheckoutPreferenceLink(orderId, publicToken);
      if (res.init_point) window.location.href = res.init_point;
      else setProcessingError('Link de pagamento indisponível no momento.');
    } catch (err) {
      setProcessingError(err instanceof Error ? err.message : 'Não foi possível gerar o link do Mercado Pago.');
    } finally {
      setOpeningLink(false);
    }
  };

  if (approved) {
    return (
      <section className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5 text-center space-y-2">
        <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
        <p className="text-base font-extrabold text-emerald-900">Pagamento no Cartão Aprovado!</p>
        <p className="text-xs text-emerald-800">Seu pedido foi confirmado com sucesso e já está em preparação.</p>
        {savedNotice && (
          <p className="text-[11px] font-semibold text-emerald-700">
            Cartão salvo na sua conta (sem CVV) para as próximas compras.
          </p>
        )}
      </section>
    );
  }

  return (
    <section className="rounded-3xl border border-brand-200 bg-white p-5 shadow-sm space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-brand font-bold">
          <CreditCard className="h-5 w-5" />
          <span>Pague com Cartão</span>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
          <ShieldCheck className="h-3.5 w-3.5" /> Ambiente Seguro
        </span>
      </div>

      {processingError && (
        <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{processingError}</span>
        </div>
      )}

      {pendingNotice && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
          {pendingNotice}
        </div>
      )}

      {cleanKey ? (
        user ? (
          loadingCards ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-stone-500">
              <Loader2 className="h-4 w-4 animate-spin text-brand" /> Verificando cartões salvos...
            </div>
          ) : cardMode === 'saved' && savedCards.length > 0 ? (
            <SavedCardPayForm
              mpPublicKey={cleanKey}
              total={total}
              customerEmail={resolvedEmail}
              cards={savedCards}
              deletingCardId={deletingCardId}
              onDeleteCard={handleDeleteSavedCard}
              onUseNewCard={() => setCardMode('new')}
              onSubmitPayment={submitToMercadoPago}
            />
          ) : (
            <NewCardSecureForm
              mpPublicKey={cleanKey}
              total={total}
              defaultName={defaultName}
              defaultEmail={resolvedEmail}
              defaultCpf={defaultCpf}
              hasSavedCards={savedCards.length > 0}
              onBackToSavedCards={() => setCardMode('saved')}
              onSubmitPayment={submitToMercadoPago}
            />
          )
        ) : (
          <GuestCardBrick
            mpPublicKey={cleanKey}
            total={total}
            resolvedEmail={resolvedEmail}
            approved={approved}
            onSubmitPayment={submitToMercadoPago}
            onBrickError={setBrickError}
          />
        )
      ) : null}

      {(!cleanKey || brickError) && (
        <div className="space-y-3 rounded-2xl bg-stone-50 p-4 text-center">
          <p className="text-xs text-stone-600">{brickError || 'Conclua o pagamento no ambiente oficial do Mercado Pago.'}</p>
          <button
            type="button"
            disabled={openingLink}
            onClick={() => void handleOpenSecureLink()}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-brand px-4 text-sm font-bold text-white hover:opacity-95 disabled:opacity-60"
          >
            {openingLink ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
            Pagar no Mercado Pago
          </button>
        </div>
      )}
    </section>
  );
}
