import { useState } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import { formatBRL } from '../../../lib/formatters';
import { refundOrderPaymentAdmin } from '../../../services/paymentService';
import type { AdminOrderWithItems } from '../../../services/ordersAdminService';

interface OrderRefundBoxProps {
  order: AdminOrderWithItems;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onOrderUpdated: () => void;
  onError: (message: string | null) => void;
}

export default function OrderRefundBox({
  order,
  disabled,
  onBusyChange,
  onOrderUpdated,
  onError,
}: OrderRefundBoxProps) {
  const [confirmRefund, setConfirmRefund] = useState(false);

  if (order.payment_status === 'refunded') {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-center text-xs font-bold text-amber-900">
        Pagamento estornado no Mercado Pago
      </div>
    );
  }

  if (!order.mp_payment_id || order.payment_status !== 'approved') {
    return null;
  }

  const methodLabel =
    order.payment_method === 'pix_mp'
      ? 'Pix'
      : order.payment_method === 'card_mp'
        ? 'Cartão'
        : 'Mercado Pago';

  const handleRefund = async () => {
    onBusyChange(true);
    onError(null);
    try {
      await refundOrderPaymentAdmin(order.id);
      setConfirmRefund(false);
      onOrderUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erro ao estornar pagamento no Mercado Pago.');
    } finally {
      onBusyChange(false);
    }
  };

  return (
    <div className="border-t border-stone-100 pt-3">
      {!confirmRefund ? (
        <button
          type="button"
          disabled={disabled}
          onClick={() => setConfirmRefund(true)}
          className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
        >
          <RotateCcw className="h-4 w-4" />
          Estornar {methodLabel} no Mercado Pago ({formatBRL(order.total)})
        </button>
      ) : (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 space-y-2 text-center">
          <p className="text-xs font-bold text-amber-950">
            Confirmar estorno total de {formatBRL(order.total)} ({methodLabel}) no Mercado Pago? O pedido será cancelado e o estoque devolvido.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() => setConfirmRefund(false)}
              className="min-h-[44px] flex-1 rounded-xl border border-stone-200 bg-white text-xs font-bold text-stone-700"
            >
              Voltar
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => void handleRefund()}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-600 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              {disabled && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Sim, Estornar Agora
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
