import type { OrderStatus } from '../types/database';

export type AdminOrderStatusTab = 'all' | 'pending' | 'paid_prep' | 'logistics' | 'completed' | 'cancelled';

export const ADMIN_ORDER_STATUS_TABS: Array<{ id: AdminOrderStatusTab; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'pending', label: 'Pendentes' },
  { id: 'paid_prep', label: 'Pagos / Separar' },
  { id: 'logistics', label: 'Entrega / Retirada' },
  { id: 'completed', label: 'Concluídos' },
  { id: 'cancelled', label: 'Cancelados' },
];

export function matchesAdminOrderTab(status: OrderStatus, tab: AdminOrderStatusTab): boolean {
  if (tab === 'all') return true;
  if (tab === 'pending') return status === 'pending' || status === 'pending_payment';
  if (tab === 'paid_prep') return status === 'paid' || status === 'confirmed' || status === 'preparing';
  if (tab === 'logistics') return status === 'ready_for_pickup' || status === 'ready' || status === 'out_for_delivery';
  if (tab === 'completed') return status === 'completed' || status === 'delivered';
  return status === 'cancelled';
}

export const ORDER_QUICK_STATUS_OPTIONS: Array<{
  value: OrderStatus;
  label: string;
  shortLabel: string;
}> = [
  { value: 'pending_payment', label: 'Aguardando Pagamento', shortLabel: 'Aguard. Pgto' },
  { value: 'paid', label: 'Pago', shortLabel: 'Pago' },
  { value: 'preparing', label: 'Separando', shortLabel: 'Separando' },
  { value: 'ready_for_pickup', label: 'Pronto p/ Retirada', shortLabel: 'Pronto Retirada' },
  { value: 'out_for_delivery', label: 'Saiu p/ Entrega', shortLabel: 'Saiu Entrega' },
  { value: 'completed', label: 'Concluído', shortLabel: 'Concluído' },
];

export const ORDER_STATUS_BADGE: Record<OrderStatus, { label: string; cls: string }> = {
  pending: { label: 'Pendente', cls: 'bg-amber-100 text-amber-800' },
  pending_payment: { label: 'Aguard. Pgto', cls: 'bg-amber-100 text-amber-800' },
  paid: { label: 'Pago', cls: 'bg-emerald-100 text-emerald-800' },
  confirmed: { label: 'Confirmado', cls: 'bg-emerald-100 text-emerald-800' },
  preparing: { label: 'Separando', cls: 'bg-sky-100 text-sky-800' },
  ready: { label: 'Pronto Retirada', cls: 'bg-indigo-100 text-indigo-800' },
  ready_for_pickup: { label: 'Pronto Retirada', cls: 'bg-indigo-100 text-indigo-800' },
  out_for_delivery: { label: 'Em Entrega', cls: 'bg-violet-100 text-violet-800' },
  delivered: { label: 'Entregue', cls: 'bg-stone-200 text-stone-800' },
  completed: { label: 'Concluído', cls: 'bg-stone-200 text-stone-800' },
  cancelled: { label: 'Cancelado', cls: 'bg-rose-100 text-rose-800' },
};
