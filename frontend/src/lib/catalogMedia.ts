import type { ProductPage } from './productSearch';

export interface CatalogRatingSummary {
  totalProducts: number;
  totalReviews: number;
  weightedAvg: number | null;
  brandCount: number;
}

export function computeCatalogRatingSummary(
  page?: ProductPage,
  brandCount = 0,
): CatalogRatingSummary {
  const items = page?.items ?? [];
  const totalProducts = page?.meta.totalElements ?? items.length;
  let totalReviews = 0;
  let weightedSum = 0;
  for (const item of items) {
    if (item.reviewCount > 0) {
      totalReviews += item.reviewCount;
      weightedSum += Number(item.avgRating) * item.reviewCount;
    }
  }
  return {
    totalProducts,
    totalReviews,
    weightedAvg: totalReviews > 0 ? weightedSum / totalReviews : null,
    brandCount,
  };
}

export const HERO_SHOWCASE_IMAGE = '/images/hero/showcase.jpg';

export const PRIMARY_BENTO_SLUGS = ['cpu', 'gpu', 'mainboard', 'ram', 'ssd-hdd', 'psu'] as const;

function normalizeHint(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export function getCategoryBentoImage(slugOrName?: string | null): string {
  const hint = normalizeHint(slugOrName);
  if (hint.includes('cpu') || hint.includes('vi xu ly')) return '/images/categories/cpu.jpg';
  if (hint.includes('gpu') || hint.includes('vga') || hint.includes('card do hoa')) return '/images/categories/gpu.jpg';
  if (hint.includes('mainboard') || hint.includes('bo mach')) return '/images/categories/mainboard.jpg';
  if (hint.includes('ram') || hint.includes('bo nho')) return '/images/categories/ram.jpg';
  if (hint.includes('ssd') || hint.includes('hdd') || hint.includes('o cung') || hint.includes('nvme')) {
    return '/images/categories/ssd.jpg';
  }
  if (hint.includes('case') || hint.includes('vo may')) return HERO_SHOWCASE_IMAGE;
  return '/images/categories/psu-cooler.jpg';
}

export function getCategoryProductFallback(hint?: string | null): string {
  const norm = normalizeHint(hint);
  if (norm.includes('cpu') || norm.includes('vi xu ly') || norm.includes('ryzen') || norm.includes('core i')) {
    return '/images/products/cpu.jpg';
  }
  if (
    norm.includes('gpu') ||
    norm.includes('vga') ||
    norm.includes('card do hoa') ||
    norm.includes('rtx') ||
    norm.includes('radeon') ||
    norm.includes('geforce')
  ) {
    return '/images/products/gpu.jpg';
  }
  if (norm.includes('ram') || norm.includes('bo nho') || norm.includes('ddr4') || norm.includes('ddr5')) {
    return '/images/products/ram.jpg';
  }
  if (norm.includes('ssd') || norm.includes('hdd') || norm.includes('o cung') || norm.includes('nvme')) {
    return '/images/products/ssd.jpg';
  }
  if (
    norm.includes('mainboard') ||
    norm.includes('bo mach') ||
    norm.includes('b650') ||
    norm.includes('b760') ||
    norm.includes('z790') ||
    norm.includes('x670')
  ) {
    return '/images/categories/mainboard.jpg';
  }
  if (norm.includes('case') || norm.includes('vo may')) {
    return HERO_SHOWCASE_IMAGE;
  }
  return '/images/categories/psu-cooler.jpg';
}

export function isPlaceholderImageUrl(url: string | null | undefined): boolean {
  return !url || !url.trim() || /placehold\.co/i.test(url);
}

/**
 * Preserves real/custom product image URLs verbatim (including test URLs and admin uploads),
 * while replacing null/empty or placehold.co URLs with matching studio hardware photos.
 */
export function resolveProductImage(
  url: string | null | undefined,
  categoryOrNameHint?: string | null,
): string {
  if (typeof url === 'string' && url.trim() !== '' && !/placehold\.co/i.test(url)) {
    return url;
  }
  return getCategoryProductFallback(categoryOrNameHint);
}

/**
 * Strips parenthetical descriptors from category names for cleaner UI labels
 * (e.g. "CPU (Vi xử lý)" -> "CPU", "SSD/HDD (Ổ cứng)" -> "SSD/HDD").
 */
export function formatCategoryName(name: string): string {
  return name.replace(/\s*\([^)]*\)/g, '').trim() || name.trim();
}
