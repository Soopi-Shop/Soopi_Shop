import api from './axios';
import type { PageMeta } from './productSearch';

/** N1-37 review APIs — BF-05 (API-REV-02) & BF-08 (API-ADM-REV-01). */
export interface EligibleOrderItem {
  orderId: number;
  orderCode: string;
  orderedAt: string;
}

export interface ReviewEligibility {
  productId: number;
  canReview: boolean;
  alreadyReviewedAll: boolean;
  eligibleOrders: EligibleOrderItem[];
}

export interface CreateReviewInput {
  orderId: number;
  rating: number;
  comment: string | null;
}

export interface ReviewResponse {
  id: number;
  productId: number;
  orderId: number;
  reviewerName: string;
  rating: number;
  comment: string | null;
  isVerifiedPurchase: boolean;
  isVisible: boolean;
  productAvgRating: number;
  productReviewCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminReviewItem {
  id: number;
  productId: number;
  productName: string;
  productSlug: string;
  productAvgRating: number;
  productReviewCount: number;
  orderId: number;
  orderCode: string;
  userId: number;
  reviewerName: string;
  reviewerEmail: string;
  rating: number;
  comment: string | null;
  isVerifiedPurchase: boolean;
  isVisible: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AdminReviewSort = 'createdAt,desc' | 'createdAt,asc' | 'rating,desc' | 'rating,asc';

export interface AdminReviewFilters {
  visible: '' | 'true' | 'false';
  rating: '' | '1' | '2' | '3' | '4' | '5';
  keyword: string;
  fromDate?: string;
  toDate?: string;
  sort?: AdminReviewSort;
  page: number;
}

export interface AdminReviewPage {
  items: AdminReviewItem[];
  meta: PageMeta;
}

export const ADMIN_REVIEWS_PAGE_SIZE = 20;

async function authorization(getToken: () => Promise<string | null>) {
  const token = await getToken();
  if (!token) {
    throw new Error('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại');
  }
  return { Authorization: `Bearer ${token}` };
}

export async function fetchReviewEligibility(
  getToken: () => Promise<string | null>,
  productId: number,
  signal?: AbortSignal,
): Promise<ReviewEligibility> {
  const response = await api.get<{ data: ReviewEligibility }>(`/products/${productId}/reviews/eligibility`, {
    headers: await authorization(getToken),
    signal,
    notifyOnError: false,
  });
  return response.data.data;
}

export async function createProductReview(
  getToken: () => Promise<string | null>,
  productId: number,
  input: CreateReviewInput,
): Promise<ReviewResponse> {
  const response = await api.post<{ data: ReviewResponse }>(`/products/${productId}/reviews`, input, {
    headers: await authorization(getToken),
    notifyOnError: false,
  });
  return response.data.data;
}

export async function fetchAdminReviews(
  getToken: () => Promise<string | null>,
  filters: AdminReviewFilters,
  signal?: AbortSignal,
): Promise<AdminReviewPage> {
  const response = await api.get<{ data: { items: AdminReviewItem[] }; meta: PageMeta }>('/admin/reviews', {
    headers: await authorization(getToken),
    signal,
    notifyOnError: false,
    params: {
      visible: filters.visible === '' ? undefined : filters.visible === 'true',
      rating: filters.rating === '' ? undefined : Number(filters.rating),
      keyword: filters.keyword.trim() || undefined,
      fromDate: filters.fromDate || undefined,
      toDate: filters.toDate || undefined,
      sort: filters.sort || undefined,
      page: filters.page,
      size: ADMIN_REVIEWS_PAGE_SIZE,
    },
  });
  return {
    items: response.data.data.items,
    meta: response.data.meta,
  };
}

export async function updateReviewVisibility(
  getToken: () => Promise<string | null>,
  reviewId: number,
  isVisible: boolean,
): Promise<AdminReviewItem> {
  const response = await api.patch<{ data: AdminReviewItem }>(
    `/admin/reviews/${reviewId}/visibility`,
    { isVisible },
    {
      headers: await authorization(getToken),
      notifyOnError: false,
    },
  );
  return response.data.data;
}

export function formatReviewDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('vi-VN');
}
