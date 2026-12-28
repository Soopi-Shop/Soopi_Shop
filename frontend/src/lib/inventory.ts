import axios from 'axios';
import api from './axios';
import { getApiErrorMessage } from './apiFeedback';

export type StockStatusFilter = 'ALL' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'IN_STOCK';
export type InventorySkuSort = '' | 'name,asc' | 'name,desc' | 'price,asc' | 'price,desc' | 'stock,asc' | 'stock,desc';
export type InventoryTransactionType = 'STOCK_IN' | 'ADJUSTMENT' | 'ORDER_DEDUCT' | 'ORDER_CANCEL_RESTOCK';

export interface InventorySkuItem {
  variantId: number;
  productId: number;
  productName: string;
  productStatus: 'ACTIVE' | 'OUT_OF_STOCK' | 'INACTIVE';
  categoryName: string;
  brandName: string;
  sku: string;
  variantName: string;
  stockQuantity: number;
  lowStockThreshold: number;
  active: boolean;
  lowStock: boolean;
  outOfStock: boolean;
  salePrice: number;
  updatedAt: string;
}

export interface InventorySkuPage {
  items: InventorySkuItem[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  lowStockCount: number;
  outOfStockCount: number;
}

export interface InventoryTransactionView {
  id: number;
  variantId: number;
  sku: string;
  productName: string;
  variantName: string;
  orderId: number | null;
  transactionType: InventoryTransactionType;
  quantityBefore: number;
  quantityChange: number;
  quantityAfter: number;
  note: string | null;
  performedById: number;
  performedByName: string;
  performedByEmail: string;
  createdAt: string;
}

export interface InventoryTransactionPage {
  items: InventoryTransactionView[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface StockInPayload {
  variantId: number;
  quantity: number;
  note?: string;
}

export interface StockAdjustmentPayload {
  variantId: number;
  quantityChange: number;
  reason: string;
}

export interface StockMutationResult {
  sku: InventorySkuItem;
  transaction: InventoryTransactionView;
  productReopened: boolean;
}

export const TRANSACTION_TYPE_META: Record<InventoryTransactionType, { label: string; badgeClass: string }> = {
  STOCK_IN: { label: 'Nhập kho', badgeClass: 'bg-green-50 text-green-800 border-green-200' },
  ADJUSTMENT: { label: 'Kiểm kê', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  ORDER_DEDUCT: { label: 'Xuất bán đơn', badgeClass: 'bg-blue-50 text-blue-800 border-blue-200' },
  ORDER_CANCEL_RESTOCK: { label: 'Hoàn kho hủy đơn', badgeClass: 'bg-purple-50 text-purple-800 border-purple-200' },
};

export async function fetchInventorySkus(
  getToken: () => Promise<string | null>,
  params: {
    query: string;
    stockFilter: StockStatusFilter;
    activeOnly?: boolean;
    sort?: InventorySkuSort;
    page: number;
    size: number;
  },
  signal?: AbortSignal,
): Promise<InventorySkuPage> {
  const token = await getToken();
  if (!token) throw new Error('Vui lòng đăng nhập lại.');
  const response = await api.get<{ data: InventorySkuPage }>('/inventory/skus', {
    headers: { Authorization: `Bearer ${token}` },
    signal,
    notifyOnError: false,
    params: {
      query: params.query || undefined,
      stockFilter: params.stockFilter,
      activeOnly: params.activeOnly,
      sort: params.sort || undefined,
      page: params.page,
      size: params.size,
    },
  });
  return response.data.data;
}

export async function submitStockIn(
  getToken: () => Promise<string | null>,
  payload: StockInPayload,
): Promise<StockMutationResult> {
  const token = await getToken();
  if (!token) throw new Error('Vui lòng đăng nhập lại.');
  const response = await api.post<{ data: StockMutationResult }>('/inventory/stock-in', payload, {
    headers: { Authorization: `Bearer ${token}` },
    notifyOnError: false,
  });
  return response.data.data;
}

export async function submitStockAdjustment(
  getToken: () => Promise<string | null>,
  payload: StockAdjustmentPayload,
): Promise<StockMutationResult> {
  const token = await getToken();
  if (!token) throw new Error('Vui lòng đăng nhập lại.');
  const response = await api.post<{ data: StockMutationResult }>('/inventory/adjustments', payload, {
    headers: { Authorization: `Bearer ${token}` },
    notifyOnError: false,
  });
  return response.data.data;
}

export async function fetchInventoryTransactions(
  getToken: () => Promise<string | null>,
  params: { variantId?: number; query: string; transactionType: string; page: number; size: number },
  signal?: AbortSignal,
): Promise<InventoryTransactionPage> {
  const token = await getToken();
  if (!token) throw new Error('Vui lòng đăng nhập lại.');
  const response = await api.get<{ data: InventoryTransactionPage }>('/inventory/transactions', {
    headers: { Authorization: `Bearer ${token}` },
    signal,
    notifyOnError: false,
    params: {
      variantId: params.variantId,
      query: params.query || undefined,
      transactionType: params.transactionType || undefined,
      page: params.page,
      size: params.size,
    },
  });
  return response.data.data;
}

export function inventoryError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const apiError = error.response?.data?.error;
    if (typeof apiError?.message === 'string' && apiError.message.length > 0) {
      return apiError.message;
    }
  }
  return getApiErrorMessage(error);
}
