import { CreditCard, Loader2, ShieldAlert, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { CustomerSavedCard } from '../../types/customer';

interface SavedCardsListProps {
  cards: CustomerSavedCard[];
  selectedCardId?: string | null;
  onSelectCard?: (cardId: string) => void;
  onDeleteCard: (cardId: string) => Promise<void> | void;
  deletingCardId?: string | null;
}

function formatBrandLabel(card: CustomerSavedCard): string {
  const brand = (card.brand_name || card.brand || 'Cartão').trim();
  const typeLabel = card.payment_type === 'debit_card' ? 'Débito' : 'Crédito';
  return `${brand.toUpperCase()} • ${typeLabel}`;
}

export default function SavedCardsList({
  cards,
  selectedCardId,
  onSelectCard,
  onDeleteCard,
  deletingCardId,
}: SavedCardsListProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (cards.length === 0) return null;

  return (
    <div className="space-y-2.5">
      {cards.map((card) => {
        const isSelected = Boolean(onSelectCard) && selectedCardId === card.id;
        const isConfirming = confirmDeleteId === card.id;
        const isDeleting = deletingCardId === card.id;
        const expMonth = String(card.expiration_month).padStart(2, '0');
        const expYear = String(card.expiration_year).slice(-2);

        return (
          <div
            key={card.id}
            className={`rounded-2xl border p-3.5 transition ${
              isSelected
                ? 'border-brand bg-brand-50/50 ring-1 ring-brand/25'
                : 'border-stone-200 bg-white'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <button
                type="button"
                disabled={!onSelectCard}
                onClick={() => onSelectCard?.(card.id)}
                className={`flex flex-1 items-start gap-3 text-left ${
                  onSelectCard ? 'cursor-pointer' : 'cursor-default'
                }`}
              >
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                    isSelected ? 'bg-brand text-white' : 'bg-stone-100 text-stone-700'
                  }`}
                >
                  <CreditCard className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-extrabold text-stone-900">
                      {formatBrandLabel(card)}
                    </span>
                    <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-bold text-stone-700">
                      •••• {card.last_four_digits}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-stone-500">
                    Validade {expMonth}/{expYear}
                    {card.cardholder_name ? ` • ${card.cardholder_name}` : ''}
                  </p>
                  <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                    <ShieldAlert className="h-3 w-3" />
                    CVV não armazenado (máxima segurança)
                  </p>
                </div>
              </button>

              {!isConfirming ? (
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setConfirmDeleteId(card.id)}
                  aria-label={`Excluir cartão final ${card.last_four_digits}`}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                >
                  {isDeleting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">Excluir</span>
                </button>
              ) : (
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => {
                      setConfirmDeleteId(null);
                      void onDeleteCard(card.id);
                    }}
                    className="min-h-[36px] rounded-xl bg-rose-600 px-2.5 text-[11px] font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    Confirmar
                  </button>
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => setConfirmDeleteId(null)}
                    className="min-h-[36px] rounded-xl border border-stone-200 bg-white px-2.5 text-[11px] font-bold text-stone-600 hover:bg-stone-50"
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
