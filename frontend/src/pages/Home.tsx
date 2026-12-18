import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { BralderProductCard } from '../components/BralderProductCard';
import {
  HERO_SHOWCASE_IMAGE,
  PRIMARY_BENTO_SLUGS,
  computeCatalogRatingSummary,
  getCategoryBentoImage,
} from '../lib/catalogMedia';
import {
  fetchBrands,
  fetchCatalogShowcase,
  fetchCategories,
  fetchProductReviews,
} from '../lib/productSearch';
import type { CategoryItem, ProductSummary } from '../lib/productSearch';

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

export function Home() {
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

  const allItems = showcaseQuery.data?.items ?? [];
  const topRated = pickTopRated(allItems);
  const topRatedIds = new Set(topRated.map((p) => p.id));
  const latestDiverse = pickDiverseLatest(allItems, topRatedIds);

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
  const { primary: bentoCategories, secondary: extraCategories } = orderBentoCategories(
    categoriesQuery.data ?? [],
  );
  const heroBrandBadges = brands.slice(0, 3);

  return (
    <div className="bg-white text-zinc-950">
      {/* 1. Carbon-Dark Hero */}
      <section className="carbon-grid border-b border-zinc-900 bg-zinc-950 text-white">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:py-16">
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
                className="aspect-[16/11] w-full object-cover"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-zinc-950/90 px-4 py-3 text-[11px] text-zinc-300">
                <span className="font-mono-tech font-semibold text-white">PCIe 5.0 · DDR5 · NVMe Gen4</span>
                <span className="text-emerald-400">● Tồn kho đồng bộ thời gian thực</span>
              </div>
            </div>
          </div>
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
                  alt={cat.name}
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105"
                />
                <div className="bento-scrim absolute inset-0" aria-hidden="true" />
                <span className="relative z-10 px-4 text-lg font-bold tracking-tight text-white drop-shadow sm:text-xl">
                  {cat.name}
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
                  {cat.name}
                </Link>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 4A. Best Rated Products */}
      <section className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6" aria-label="Linh kiện đánh giá cao">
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

      {/* 4B. Latest Diverse Products */}
      {latestDiverse.length > 0 && (
        <section className="mx-auto max-w-7xl space-y-5 px-4 py-10 sm:px-6" aria-label="Linh kiện mới lên kệ">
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

      {/* 5. 3-Step Workflow + Live Verified Reviews */}
      <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6" aria-label="Quy trình chọn cấu hình và đánh giá thực tế">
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
