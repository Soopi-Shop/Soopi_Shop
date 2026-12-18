import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { BralderProductCard } from '../components/BralderProductCard';
import {
  HERO_SHOWCASE_IMAGE,
  PRIMARY_BENTO_SLUGS,
  computeCatalogRatingSummary,
  formatCategoryName,
  getCategoryBentoImage,
} from '../lib/catalogMedia';
import {
  fetchBrands,
  fetchCatalogShowcase,
  fetchCategories,
  fetchProductReviews,
} from '../lib/productSearch';
import type { CategoryItem, ProductSummary } from '../lib/productSearch';

interface PromoSlide {
  id: string;
  coBrand: string;
  gradient: string;
  ambientImage: string;
  eyebrow: string;
  titleLine1: string;
  titleLine2: string;
  dateRange: string;
  voucher: string;
  voucherNote: string;
  capsuleLabel: string;
  capsuleValue: string;
  capsuleValueColor: string;
  capsuleBg: string;
  ctaText: string;
  ctaTo: string;
  mainImage: string;
  mainLabel: string;
  subImage: string;
  subLabel: string;
}

const PROMO_SLIDES: PromoSlide[] = [
  {
    id: 'gpu-week',
    coBrand: 'SOOPI SHOP × NVIDIA GEFORCE',
    gradient: 'from-blue-700 via-indigo-900 to-zinc-950',
    ambientImage: '/images/categories/gpu.jpg',
    eyebrow: 'TUẦN LỄ CARD ĐỒ HỌA',
    titleLine1: 'CHIẾN GAME AAA',
    titleLine2: 'GIÁ TỐT BẤT NGỜ',
    dateRange: '18.12 - 31.12.2026',
    voucher: 'GPU500K',
    voucherNote: 'Đơn VGA từ 8 triệu',
    capsuleLabel: 'Giảm Ngay',
    capsuleValue: '500.000₫',
    capsuleValueColor: 'text-orange-600',
    capsuleBg: 'bg-blue-600',
    ctaText: 'Săn VGA ngay',
    ctaTo: '/promotions',
    mainImage: '/images/products/gpu.jpg',
    mainLabel: 'RTX 4070 / RX 7800 XT',
    subImage: HERO_SHOWCASE_IMAGE,
    subLabel: 'Fullbox chính hãng',
  },
  {
    id: 'ram-ssd-fest',
    coBrand: 'SOOPI SHOP × CORSAIR & SAMSUNG',
    gradient: 'from-sky-600 via-blue-800 to-slate-950',
    ambientImage: '/images/categories/ram.jpg',
    eyebrow: 'NÂNG CẤP TỐC ĐỘ HỆ THỐNG',
    titleLine1: 'ĐẠI TIỆC RAM DDR5',
    titleLine2: '& SSD NVME GEN4',
    dateRange: '18.12 - 31.12.2026',
    voucher: 'RAMONLY',
    voucherNote: 'Giảm 150K danh mục RAM',
    capsuleLabel: 'Chỉ Từ',
    capsuleValue: '890.000₫',
    capsuleValueColor: 'text-blue-700',
    capsuleBg: 'bg-sky-600',
    ctaText: 'Xem RAM & SSD',
    ctaTo: '/promotions',
    mainImage: '/images/products/ram.jpg',
    mainLabel: 'DDR5 6000MHz CL30',
    subImage: '/images/products/ssd.jpg',
    subLabel: 'Đọc lên tới 7.450 MB/s',
  },
  {
    id: 'build-pc-year-end',
    coBrand: 'SOOPI SHOP × AMD & INTEL',
    gradient: 'from-rose-700 via-red-900 to-zinc-950',
    ambientImage: '/images/categories/cpu.jpg',
    eyebrow: 'COMBO BUILD PC CUỐI NĂM',
    titleLine1: 'LÊN ĐỜI VI XỬ LÝ',
    titleLine2: 'ƯU ĐÃI TOÀN ĐƠN HÀNG',
    dateRange: '18.12 - 31.12.2026',
    voucher: 'SOOPI10',
    voucherNote: 'Giảm 10% tối đa 500K',
    capsuleLabel: 'Giảm Tới',
    capsuleValue: '10% · 500K',
    capsuleValueColor: 'text-red-600',
    capsuleBg: 'bg-red-700',
    ctaText: 'Chọn cấu hình',
    ctaTo: '/products',
    mainImage: '/images/products/cpu.jpg',
    mainLabel: 'Ryzen 7 7800X3D · Core i7',
    subImage: '/images/categories/mainboard.jpg',
    subLabel: 'Socket AM5 / LGA1700',
  },
  {
    id: 'psu-gear-deal',
    coBrand: 'SOOPI SHOP × COOLING & GEAR',
    gradient: 'from-emerald-700 via-teal-900 to-zinc-950',
    ambientImage: '/images/categories/psu-cooler.jpg',
    eyebrow: 'ĐỒNG BỘ NGUỒN & TẢN NHIỆT',
    titleLine1: 'CHẠY MÁT ÊM ÁI',
    titleLine2: 'PHỤ KIỆN GIẢM SÂU',
    dateRange: '18.12 - 31.12.2026',
    voucher: 'PHUKIEN15',
    voucherNote: 'Giảm 15% tối đa 300K',
    capsuleLabel: 'Ưu Đãi',
    capsuleValue: 'Giảm 15%',
    capsuleValueColor: 'text-emerald-700',
    capsuleBg: 'bg-emerald-700',
    ctaText: 'Khám phá ngay',
    ctaTo: '/promotions',
    mainImage: '/images/categories/psu-cooler.jpg',
    mainLabel: '80 Plus Gold · Modular',
    subImage: HERO_SHOWCASE_IMAGE,
    subLabel: 'Bảo hành chính hãng',
  },
];

function orderBentoCategories(categories: CategoryItem[]) {
  const roots = categories.filter(
    (c) => c.parentId === null || !categories.some((p) => p.id === c.parentId),
  );
  const primaryRank = new Map<string, number>(
    PRIMARY_BENTO_SLUGS.map((slug, idx) => [slug, idx]),
  );
  const primary: CategoryItem[] = [];
  const secondary: CategoryItem[] = [];

  for (const cat of roots) {
    if (primaryRank.has(cat.slug)) {
      primary.push(cat);
    } else {
      secondary.push(cat);
    }
  }

  primary.sort(
    (a, b) => (primaryRank.get(a.slug) ?? 99) - (primaryRank.get(b.slug) ?? 99),
  );
  while (primary.length < 6 && secondary.length > 0) {
    const next = secondary.shift();
    if (next) primary.push(next);
  }

  return { primary: primary.slice(0, 6), secondary };
}

function collectCategoryTreeIds(rootId: number, allCategories: CategoryItem[]): Set<number> {
  const ids = new Set<number>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const c of allCategories) {
      if (c.parentId !== null && ids.has(c.parentId) && !ids.has(c.id)) {
        ids.add(c.id);
        changed = true;
      }
    }
  }
  return ids;
}

function pickTopRated(items: ProductSummary[]): ProductSummary[] {
  return [...items]
    .sort((a, b) => {
      const aHasReview = a.reviewCount > 0 ? 1 : 0;
      const bHasReview = b.reviewCount > 0 ? 1 : 0;
      if (bHasReview !== aHasReview) return bHasReview - aHasReview;
      if (b.avgRating !== a.avgRating) return Number(b.avgRating) - Number(a.avgRating);
      if (b.reviewCount !== a.reviewCount) return b.reviewCount - a.reviewCount;
      return b.id - a.id;
    })
    .slice(0, 4);
}

function pickDiverseLatest(items: ProductSummary[], excludedIds: Set<number>): ProductSummary[] {
  const pool = items.filter((p) => !excludedIds.has(p.id));
  const picked: ProductSummary[] = [];
  const seenCategories = new Set<number>();

  for (const item of pool) {
    if (picked.length >= 4) break;
    if (!seenCategories.has(item.categoryId)) {
      picked.push(item);
      seenCategories.add(item.categoryId);
    }
  }
  for (const item of pool) {
    if (picked.length >= 4) break;
    if (!picked.some((p) => p.id === item.id)) {
      picked.push(item);
    }
  }
  return picked;
}

const TOTAL_SLIDES = 1 + PROMO_SLIDES.length;

export function Home() {
  const [slideIndex, setSlideIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  useEffect(() => {
    if (paused) return;
    const timer = setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % TOTAL_SLIDES);
    }, 5000);
    return () => clearInterval(timer);
  }, [paused]);

  const categoriesQuery = useQuery({
    queryKey: ['catalog', 'categories'],
    queryFn: ({ signal }) => fetchCategories(signal),
  });
  const brandsQuery = useQuery({
    queryKey: ['catalog', 'brands', null],
    queryFn: ({ signal }) => fetchBrands(null, signal),
  });
  const showcaseQuery = useQuery({
    queryKey: ['catalog', 'showcase'],
    queryFn: ({ signal }) => fetchCatalogShowcase(signal),
  });

  const allCategories = categoriesQuery.data ?? [];
  const rootCategories = [...allCategories]
    .filter((c) => c.parentId === null || !allCategories.some((p) => p.id === c.parentId))
    .sort((a, b) => a.id - b.id);

  const allItems = showcaseQuery.data?.items ?? [];
  const topRated = pickTopRated(allItems);
  const topRatedIds = new Set(topRated.map((p) => p.id));
  const latestDiverse = pickDiverseLatest(allItems, topRatedIds);
  const studentBudgetItems = [...allItems]
    .filter((p) => p.minSalePrice <= 2_000_000)
    .sort((a, b) => (b.soldCount ?? 0) - (a.soldCount ?? 0) || a.minSalePrice - b.minSalePrice)
    .slice(0, 5);

  const topReviewedProduct = topRated.find((p) => p.reviewCount > 0) ?? null;
  const featuredReviewsQuery = useQuery({
    queryKey: ['catalog', 'home-reviews', topReviewedProduct?.slug],
    queryFn: ({ signal }) => fetchProductReviews(topReviewedProduct!.slug, 0, 3, signal),
    enabled: Boolean(topReviewedProduct?.slug),
    retry: false,
  });

  const brands = [...(brandsQuery.data ?? [])]
    .sort((a, b) => b.productCount - a.productCount)
    .slice(0, 10);
  const summary = computeCatalogRatingSummary(showcaseQuery.data, brandsQuery.data?.length ?? 0);
  const { primary: bentoCategories, secondary: extraCategories } = orderBentoCategories(allCategories);
  const heroBrandBadges = brands.slice(0, 3);

  const activePromo = slideIndex > 0 ? PROMO_SLIDES[slideIndex - 1] : null;

  const copyPromoVoucher = (code: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedCode(code);
  };

  return (
    <div className="bg-white text-zinc-950">
      {/* 1. Unified Full-Bleed Hero & Promotional Poster Carousel */}
      <section
        aria-label="Hero và banner khuyến mãi"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        className="relative w-full overflow-hidden border-b border-zinc-900 bg-zinc-950 text-white"
      >
        {activePromo === null ? (
          <div className="slide-fade carbon-grid flex min-h-[420px] w-full items-center lg:h-[460px]">
            <div className="mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-8 px-12 py-12 sm:px-16 lg:grid-cols-12">
              <div className="space-y-6 lg:col-span-7">
                <div className="inline-flex flex-wrap items-center gap-2.5 rounded-full border border-white/15 bg-white/10 px-3.5 py-1.5 text-xs font-medium text-zinc-100 backdrop-blur">
                  <div className="flex -space-x-1.5" aria-hidden="true">
                    {(heroBrandBadges.length > 0
                      ? heroBrandBadges.map((b) => b.name.slice(0, 2).toUpperCase())
                      : ['AM', 'IN', 'NV']
                    ).map((code, idx) => (
                      <span
                        key={`${code}-${idx}`}
                        className="flex h-5 w-5 items-center justify-center rounded-full border border-zinc-950 bg-zinc-800 text-[9px] font-bold text-white"
                      >
                        {code}
                      </span>
                    ))}
                  </div>
                  <span className="tabular-nums">
                    {summary.weightedAvg !== null && summary.totalReviews > 0
                      ? `★ ${summary.weightedAvg.toFixed(2)}/5 · ${summary.totalReviews} đánh giá xác thực trên ${summary.totalProducts} linh kiện`
                      : summary.totalProducts > 0
                        ? `★ ${summary.totalProducts} linh kiện chính hãng${summary.brandCount > 0 ? ` · ${summary.brandCount} thương hiệu đối tác` : ''}`
                        : 'Kho linh kiện PC chính hãng · Tồn kho thời gian thực'}
                  </span>
                </div>

                <h1 className="text-3xl font-extrabold uppercase leading-[1.36] tracking-[-0.01em] text-white sm:text-4xl lg:text-[2.75rem]">
                  <span className="block">CẤU HÌNH ĐỈNH CAO</span>
                  <span className="mt-2 block text-zinc-100">SẴN SÀNG CHIẾN MỌI TÁC VỤ.</span>
                </h1>

                <p className="max-w-2xl text-sm leading-relaxed text-zinc-300 sm:text-base">
                  Linh kiện PC chính hãng từ AMD, Intel, NVIDIA, ASUS, Corsair và Samsung — minh bạch thông số từng SKU, kiểm tra tồn kho thực tế và so sánh trực diện trước khi đặt hàng.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link
                    to="/products"
                    className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
                  >
                    Khám phá linh kiện
                  </Link>
                  <Link
                    to="/compare"
                    className="inline-flex items-center justify-center rounded-lg bg-white px-5 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-100"
                  >
                    So sánh cấu hình
                  </Link>
                </div>
              </div>

              <div className="lg:col-span-5">
                <div className="overflow-hidden rounded-2xl border border-white/10 bg-zinc-900 shadow-2xl">
                  <img
                    src={HERO_SHOWCASE_IMAGE}
                    alt="Dàn PC linh kiện hiệu năng cao tại Soopi Shop"
                    className="aspect-[16/10] w-full object-cover"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-zinc-950/90 px-4 py-3 text-[11px] text-zinc-300">
                    <span className="font-mono-tech font-semibold text-white">PCIe 5.0 · DDR5 · NVMe Gen4</span>
                    <span className="text-emerald-400">● Tồn kho đồng bộ thời gian thực</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div
            key={activePromo.id}
            className={`slide-fade relative flex min-h-[420px] w-full items-center overflow-hidden bg-gradient-to-r ${activePromo.gradient} text-white lg:h-[460px]`}
          >
            <img
              src={activePromo.ambientImage}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 h-full w-full object-cover opacity-25 mix-blend-luminosity lg:w-3/5"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/60 via-black/25 to-transparent" />

            <div className="absolute left-1/2 top-0 z-20 -translate-x-1/2 rounded-b-2xl bg-white px-6 py-1.5 shadow-lg">
              <span className="whitespace-nowrap text-[11px] font-extrabold tracking-wider text-zinc-950 sm:text-xs">
                {activePromo.coBrand}
              </span>
            </div>

            <div className="relative z-10 mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-8 px-12 pb-12 pt-14 sm:px-16 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-7">
                <p className="inline-block rounded-md bg-white/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-amber-300 backdrop-blur-sm">
                  {activePromo.eyebrow}
                </p>

                <h2 className="poster-text-outline text-3xl font-extrabold uppercase leading-[1.28] tracking-[-0.01em] text-white sm:text-4xl lg:text-[2.75rem]">
                  <span className="block">{activePromo.titleLine1}</span>
                  <span className="mt-1.5 block text-amber-300">{activePromo.titleLine2}</span>
                </h2>

                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  <span className="rounded-full bg-orange-500 px-3.5 py-1 font-extrabold text-white shadow">
                    {activePromo.dateRange}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyPromoVoucher(activePromo.voucher)}
                    className="font-mono-tech rounded-full border border-white/40 bg-black/35 px-3.5 py-1 font-bold text-white backdrop-blur hover:bg-black/55"
                  >
                    {copiedCode === activePromo.voucher
                      ? `Đã sao chép: ${activePromo.voucher}`
                      : `Mã: ${activePromo.voucher} · ${activePromo.voucherNote}`}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <div className={`inline-flex items-center gap-2.5 rounded-2xl border-2 border-white/90 ${activePromo.capsuleBg} p-1.5 shadow-2xl`}>
                    <span className="px-3 text-xs font-extrabold uppercase tracking-wide text-white sm:text-sm">
                      {activePromo.capsuleLabel}
                    </span>
                    <span className={`rounded-xl bg-amber-50 px-4 py-1.5 text-xl font-extrabold ${activePromo.capsuleValueColor} tabular-nums shadow-inner sm:text-2xl`}>
                      {activePromo.capsuleValue}
                    </span>
                  </div>

                  <Link
                    to={activePromo.ctaTo}
                    className="rounded-xl bg-white px-5 py-3 text-xs font-extrabold text-zinc-950 shadow-xl transition hover:bg-amber-300 sm:text-sm"
                  >
                    {activePromo.ctaText} →
                  </Link>
                </div>
              </div>

              <div className="hidden lg:col-span-5 lg:block">
                <div className="mx-auto flex max-w-md items-center justify-center gap-4">
                  <div className="w-3/5 -rotate-2 overflow-hidden rounded-2xl border border-white/25 bg-white p-2.5 shadow-2xl">
                    <img
                      src={activePromo.mainImage}
                      alt={activePromo.mainLabel}
                      className="aspect-square w-full rounded-xl bg-zinc-100 object-contain"
                    />
                    <p className="mt-2 truncate text-center text-xs font-extrabold text-zinc-950">
                      {activePromo.mainLabel}
                    </p>
                  </div>
                  <div className="mt-8 w-2/5 rotate-3 overflow-hidden rounded-2xl border border-white/25 bg-zinc-950/90 p-2 shadow-2xl">
                    <img
                      src={activePromo.subImage}
                      alt={activePromo.subLabel}
                      className="aspect-square w-full rounded-xl object-cover"
                    />
                    <p className="mt-2 truncate text-center text-[11px] font-semibold text-zinc-200">
                      {activePromo.subLabel}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setSlideIndex((prev) => (prev - 1 + TOTAL_SLIDES) % TOTAL_SLIDES)}
          aria-label="Banner trước"
          className="absolute left-3 top-1/2 z-30 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-zinc-950 shadow-xl backdrop-blur transition hover:scale-105 hover:bg-white sm:left-5"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-5 w-5" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => setSlideIndex((prev) => (prev + 1) % TOTAL_SLIDES)}
          aria-label="Banner tiếp theo"
          className="absolute right-3 top-1/2 z-30 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-zinc-950 shadow-xl backdrop-blur transition hover:scale-105 hover:bg-white sm:right-5"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-5 w-5" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>

        <div className="absolute bottom-3.5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/40 px-3 py-1.5 backdrop-blur-sm">
          {Array.from({ length: TOTAL_SLIDES }, (_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setSlideIndex(idx)}
              aria-label={`Chuyển tới banner ${idx + 1}`}
              aria-pressed={idx === slideIndex}
              className={`h-2.5 rounded-full transition-all ${
                idx === slideIndex ? 'w-7 bg-white' : 'w-2.5 bg-white/45 hover:bg-white/80'
              }`}
            />
          ))}
        </div>
      </section>

      {/* 2. Partner Brands Strip */}
      {brands.length > 0 && (
        <section className="border-b border-zinc-100 bg-white py-8" aria-label="Thương hiệu đối tác">
          <div className="mx-auto max-w-7xl space-y-5 px-4 sm:px-6">
            <h2 className="text-center text-sm font-semibold tracking-tight text-zinc-600 sm:text-base">
              Thương hiệu đối tác đồng hành cùng dàn máy của bạn
            </h2>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {brands.map((brand) => (
                <Link
                  key={brand.id}
                  to={`/products?brandIds=${brand.id}`}
                  className="inline-flex items-center gap-2.5 rounded-full border border-zinc-200 bg-white px-3.5 py-2 text-xs transition hover:border-zinc-900 hover:shadow-sm"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-950 text-[10px] font-bold text-white">
                    {brand.name.slice(0, 2).toUpperCase()}
                  </span>
                  <span className="font-semibold text-zinc-950">{brand.name}</span>
                  <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5 text-blue-600" aria-hidden="true">
                    <path
                      fillRule="evenodd"
                      d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.707-9.293a1 1 0 0 0-1.414-1.414L9 10.586 7.707 9.293a1 1 0 0 0-1.414 1.414l2 2a1 1 0 0 0 1.414 0l4-4Z"
                      clipRule="evenodd"
                    />
                  </svg>
                  <span className="font-mono-tech text-[11px] text-zinc-400">{brand.productCount} SP</span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 3. Dark Photographic 2x3 Category Bento Grid */}
      {bentoCategories.length > 0 && (
        <section className="mx-auto max-w-7xl space-y-5 px-4 py-12 sm:px-6" aria-label="Danh mục linh kiện nổi bật">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-600">Danh mục phần cứng</p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-zinc-950">
                Chọn nhanh theo nhóm linh kiện
              </h2>
            </div>
            <Link to="/products" className="text-xs font-semibold text-zinc-700 hover:text-zinc-950 hover:underline">
              Xem tất cả danh mục →
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {bentoCategories.map((cat) => (
              <Link
                key={cat.id}
                to={`/products?categoryId=${cat.id}`}
                className="group relative flex h-40 items-center justify-center overflow-hidden rounded-2xl border border-zinc-900 bg-zinc-950 text-center sm:h-44"
              >
                <img
                  src={getCategoryBentoImage(cat.slug || cat.name)}
                  alt={formatCategoryName(cat.name)}
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105"
                />
                <div className="bento-scrim absolute inset-0" aria-hidden="true" />
                <span className="relative z-10 px-4 text-lg font-bold tracking-tight text-white drop-shadow sm:text-xl">
                  {formatCategoryName(cat.name)}
                </span>
              </Link>
            ))}
          </div>

          {extraCategories.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs font-semibold text-zinc-500">Danh mục mở rộng:</span>
              {extraCategories.map((cat) => (
                <Link
                  key={cat.id}
                  to={`/products?categoryId=${cat.id}`}
                  className="rounded-full border border-zinc-200 bg-zinc-50 px-3.5 py-1.5 text-xs font-semibold text-zinc-800 transition hover:border-zinc-950 hover:bg-zinc-950 hover:text-white"
                >
                  {formatCategoryName(cat.name)}
                </Link>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 4. Giá học sinh - sinh viên (<= 2.000.000₫) */}
      {studentBudgetItems.length > 0 && (
        <section
          className="border-y border-blue-100 bg-gradient-to-r from-blue-50/70 via-white to-emerald-50/60 py-10"
          aria-label="Giá học sinh - sinh viên"
        >
          <div className="mx-auto max-w-7xl space-y-5 px-4 sm:px-6">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-extrabold uppercase tracking-tight text-zinc-950 sm:text-2xl">
                  Giá học sinh - sinh viên
                </h2>
                <span className="font-mono-tech rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                  ≤ 2.000.000 ₫
                </span>
              </div>

              <div className="hidden flex-1 items-center px-3 md:flex" aria-hidden="true">
                <span className="h-2 w-2 rounded-full bg-blue-600" />
                <span className="h-[2px] flex-1 bg-gradient-to-r from-blue-500/60 via-zinc-200 to-emerald-500/60" />
                <span className="h-2 w-2 rounded-full bg-emerald-600" />
              </div>

              <Link
                to="/products?maxPrice=2000000&sort=salePrice%2Casc"
                className="ml-auto rounded-full border border-zinc-300 bg-white px-4 py-1.5 text-xs font-bold text-zinc-900 transition hover:border-zinc-950 hover:bg-zinc-950 hover:text-white"
              >
                Xem tất cả →
              </Link>
            </div>

            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
              {studentBudgetItems.map((product) => (
                <BralderProductCard key={product.id} product={product} showSold />
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* 5. All Project Categories Alternating Carbon-Dark & White Showcase Bands */}
      {rootCategories.map((cat, idx) => {
        const treeIds = collectCategoryTreeIds(cat.id, allCategories);
        const catItems = allItems.filter((p) => treeIds.has(p.categoryId));
        if (catItems.length === 0) return null;

        const isDark = idx % 2 === 0;
        const top5 = [...catItems]
          .sort(
            (a, b) =>
              (b.soldCount ?? 0) - (a.soldCount ?? 0) ||
              b.reviewCount - a.reviewCount ||
              Number(b.avgRating) - Number(a.avgRating),
          )
          .slice(0, 5);

        return (
          <section
            key={cat.id}
            aria-label={formatCategoryName(cat.name)}
            className={
              isDark
                ? 'carbon-grid border-y border-zinc-900 bg-zinc-950 py-10 text-white'
                : 'border-b border-zinc-200 bg-white py-10 text-zinc-950'
            }
          >
            <div className="mx-auto max-w-7xl space-y-5 px-4 sm:px-6">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2
                    className={`text-xl font-extrabold uppercase tracking-tight sm:text-2xl ${
                      isDark ? 'text-white' : 'text-zinc-950'
                    }`}
                  >
                    {formatCategoryName(cat.name)}
                  </h2>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-bold ${
                      isDark
                        ? 'border border-white/15 bg-white/10 text-zinc-200'
                        : 'bg-red-600 text-white'
                    }`}
                  >
                    {catItems.length} sản phẩm
                  </span>
                </div>

                <div className="hidden flex-1 items-center px-3 md:flex" aria-hidden="true">
                  <span className={`h-2 w-2 rounded-full ${isDark ? 'bg-amber-400' : 'bg-red-600'}`} />
                  <span
                    className={`h-[1.5px] flex-1 ${
                      isDark
                        ? 'bg-gradient-to-r from-amber-400/50 via-white/15 to-blue-400/50'
                        : 'bg-gradient-to-r from-red-500/50 via-zinc-200 to-red-500/50'
                    }`}
                  />
                  <span className={`h-2 w-2 rounded-full ${isDark ? 'bg-blue-400' : 'bg-red-600'}`} />
                </div>

                <Link
                  to={`/products?categoryId=${cat.id}`}
                  className={`ml-auto rounded-full border px-4 py-1.5 text-xs font-bold transition ${
                    isDark
                      ? 'border-white/25 bg-white/10 text-white hover:bg-white hover:text-zinc-950'
                      : 'border-red-300 bg-white text-red-600 hover:border-red-600 hover:bg-red-600 hover:text-white'
                  }`}
                >
                  Xem tất cả →
                </Link>
              </div>

              <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
                {top5.map((product) => (
                  <BralderProductCard key={product.id} product={product} showSold />
                ))}
              </ul>
            </div>
          </section>
        );
      })}

      {/* 6A. Best Rated Products */}
      <section className="mx-auto max-w-7xl space-y-5 px-4 py-10 sm:px-6" aria-label="Linh kiện đánh giá cao">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Được tin dùng</p>
            <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-zinc-950">Linh kiện đánh giá cao</h2>
          </div>
          <Link to="/products" className="text-xs font-semibold text-zinc-700 hover:text-zinc-950 hover:underline">
            Xem tất cả →
          </Link>
        </div>

        {showcaseQuery.isPending ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="h-80 animate-pulse rounded-xl border border-zinc-200 bg-zinc-100" />
            ))}
          </div>
        ) : topRated.length > 0 ? (
          <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {topRated.map((product) => (
              <BralderProductCard key={product.id} product={product} />
            ))}
          </ul>
        ) : (
          <div className="rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500">
            Chưa có dữ liệu sản phẩm hiển thị.
          </div>
        )}
      </section>

      {/* 6B. Latest Diverse Products */}
      {latestDiverse.length > 0 && (
        <section className="mx-auto max-w-7xl space-y-5 px-4 pb-10 sm:px-6" aria-label="Linh kiện mới lên kệ">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Đa dạng phân khúc</p>
              <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-zinc-950">Linh kiện mới lên kệ</h2>
            </div>
            <Link to="/products" className="text-xs font-semibold text-zinc-700 hover:text-zinc-950 hover:underline">
              Bộ lọc chi tiết →
            </Link>
          </div>

          <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {latestDiverse.map((product) => (
              <BralderProductCard key={product.id} product={product} />
            ))}
          </ul>
        </section>
      )}

      {/* 7. 3-Step Workflow + Live Verified Reviews */}
      <section className="mx-auto max-w-7xl px-4 pb-12 sm:px-6" aria-label="Quy trình chọn cấu hình và đánh giá thực tế">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-zinc-100/80 p-6 sm:p-8 lg:col-span-6">
            <div className="space-y-5">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-blue-600">Quy trình chuẩn xác</p>
                <h2 className="text-2xl font-bold tracking-tight text-zinc-950">
                  Xây dựng cấu hình chuẩn xác chỉ với 3 bước
                </h2>
              </div>

              <ol className="space-y-4">
                <li className="flex items-start gap-3.5">
                  <span className="font-mono-tech flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-950 text-xs font-bold text-white">
                    01
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-zinc-950">Tra cứu theo thông số thực</p>
                    <p className="text-xs leading-relaxed text-zinc-600">
                      Lọc chính xác theo Socket, Bus RAM, chuẩn PCIe, công suất nguồn và khoảng giá mong muốn.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3.5">
                  <span className="font-mono-tech flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-950 text-xs font-bold text-white">
                    02
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-zinc-950">So sánh trực diện từng SKU</p>
                    <p className="text-xs leading-relaxed text-zinc-600">
                      Đặt tối đa 4 linh kiện cùng danh mục cạnh nhau, tự động tô sáng điểm khác biệt giữa các phiên bản.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3.5">
                  <span className="font-mono-tech flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-950 text-xs font-bold text-white">
                    03
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-zinc-950">Khóa tồn kho &amp; bảo hành chính hãng</p>
                    <p className="text-xs leading-relaxed text-zinc-600">
                      Đồng bộ giỏ hàng, áp dụng voucher và chốt đơn an toàn với tồn kho được xác thực trực tiếp.
                    </p>
                  </div>
                </li>
              </ol>
            </div>

            <div className="pt-6">
              <Link
                to="/products"
                className="inline-flex items-center justify-center rounded-lg bg-zinc-950 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800"
              >
                Bắt đầu chọn linh kiện
              </Link>
            </div>
          </div>

          <div className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 sm:p-8 lg:col-span-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Verified Purchase</p>
                <h2 className="text-xl font-bold tracking-tight text-zinc-950">Đánh giá từ khách đã mua</h2>
              </div>
              {topReviewedProduct && (
                <Link
                  to={`/products/${topReviewedProduct.slug}`}
                  className="text-xs font-semibold text-blue-600 hover:underline"
                >
                  {topReviewedProduct.name} →
                </Link>
              )}
            </div>

            {featuredReviewsQuery.data?.items && featuredReviewsQuery.data.items.length > 0 ? (
              <ul className="space-y-3">
                {featuredReviewsQuery.data.items.map((review) => (
                  <li key={review.id} className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-zinc-950">{review.reviewerName}</span>
                        {review.verifiedPurchase && (
                          <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                            Đã mua hàng tại Soopi Shop
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-semibold text-amber-500 tabular-nums">
                        {'★'.repeat(review.rating)}
                      </span>
                    </div>
                    {review.comment && (
                      <p className="mt-2 text-xs leading-relaxed text-zinc-700">{review.comment}</p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                  <p className="text-sm font-semibold text-zinc-950">Đánh giá 100% gắn với đơn hàng hoàn tất</p>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-600">
                    Mỗi nhận xét trên Soopi Shop chỉ được ghi nhận sau khi khách hàng đã nhận và hoàn tất đơn hàng chứa SKU đó.
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                  <p className="text-sm font-semibold text-zinc-950">Kiểm chứng thông số trước khi mua</p>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-600">
                    Khám phá chi tiết từng biến thể Box/Tray, tồn kho thực tế và bảng thông số kỹ thuật chuẩn hóa.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
