import { useCallback, useEffect, useState } from 'react';
import { CreditCard, Loader2, ShieldCheck } from 'lucide-react';
import { deleteMySavedCard, listMySavedCards } from '../../services/customerCardsService';
import type { CustomerSavedCard } from '../../types/customer';
import SavedCardsList from './SavedCardsList';

export default function CustomerCardsTab() {
  const [cards, setCards] = useState<CustomerSavedCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadCards = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      setCards(await listMySavedCards());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao carregar cartões salvos.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCards();
  }, [loadCards]);

  const handleDelete = async (cardId: string) => {
    setDeletingId(cardId);
    setErrorMsg(null);
    try {
      const updated = await deleteMySavedCard(cardId);
      setCards(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível excluir o cartão.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
        <p className="leading-relaxed">
          Seus cartões salvos ficam protegidos pelo Mercado Pago.{' '}
          <strong>O código CVV nunca é armazenado</strong> e você pode excluir qualquer cartão a qualquer momento.
        </p>
      </div>

      {errorMsg && (
        <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
          {errorMsg}
        </p>
      )}

      {loading ? (
        <div className="flex justify-center py-10 text-brand">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : cards.length === 0 ? (
        <div className="rounded-3xl border border-stone-200 bg-white p-7 text-center space-y-2 shadow-sm">
          <CreditCard className="mx-auto h-9 w-9 text-stone-300" />
          <p className="text-sm font-bold text-stone-800">Nenhum cartão salvo ainda</p>
          <p className="text-xs text-stone-500">
            Quando você fizer sua primeira compra no cartão com sua conta conectada, ele aparecerá aqui para agilizar os próximos pedidos.
          </p>
        </div>
      ) : (
        <SavedCardsList
          cards={cards}
          onDeleteCard={handleDelete}
          deletingCardId={deletingId}
        />
      )}
    </section>
  );
}
