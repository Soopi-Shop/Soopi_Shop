import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { BralderProductCard } from '../components/BralderProductCard';
import { formatCategoryName } from '../lib/catalogMedia';
import { fetchCatalogShowcase, formatPrice } from '../lib/productSearch';
import { fetchActiveVouchers } from '../lib/vouchers';
import type { PublicVoucherView } from '../lib/vouchers';

function describeVoucher(v: PublicVoucherView): string {
  if (v.discountType === 'PERCENT') {
    const cap = v.maxDiscountAmount ? ` tối đa ${formatPrice(v.maxDiscountAmount)}` : '';
    return `Giảm ${v.discountValue}%${cap}`;
  }
  return `Giảm thẳng ${formatPrice(v.discountValue)}`;
}

export function Promotions() {
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const vouchersQuery = useQuery({
    queryKey: ['vouchers', 'public-active'],
    queryFn: ({ signal }) => fetchActiveVouchers(signal),
    retry: false,
  });

  const productsQuery = useQuery({
    queryKey: ['catalog', 'showcase'],
    queryFn: ({ signal }) => fetchCatalogShowcase(signal),
    retry: false,
  });

  const vouchers = vouchersQuery.data ?? [];
  const discountedProducts = (productsQuery.data?.items ?? [])
    .filter((p) => p.minListPrice > p.minSalePrice)
    .sort((a, b) => {
      const aPct = a.minListPrice > 0 ? (a.minListPrice - a.minSalePrice) / a.minListPrice : 0;
      const bPct = b.minListPrice > 0 ? (b.minListPrice - b.minSalePrice) / b.minListPrice : 0;
      return bPct - aPct;
    })
    .slice(0, 12);

  const handleCopy = (code: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedCode(code);
  };

  return (
    <div className="bg-white text-zinc-950">
      <section className="bg-gradient-to-r from-red-700 via-rose-800 to-zinc-950 px-4 py-12 text-white sm:px-6">
        <div className="mx-auto max-w-7xl space-y-3">
          <span className="inline-block rounded-full bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-amber-300">
            Săn ưu đãi chính hãng
          </span>
          <h1 className="text-3xl font-extrabold uppercase leading-tight sm:text-4xl">
            Khuyến Mãi &amp; Mã Giảm Giá Soopi Shop
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-rose-100">
            Lưu nhanh mã voucher đang áp dụng cho VGA, RAM DDR5, Phụ kiện hoặc toàn bộ đơn hàng khi thanh toán tại giỏ hàng.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-7xl space-y-10 px-4 py-10 sm:px-6">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-2xl font-bold tracking-tight text-zinc-950">Mã giảm giá đang mở</h2>
            <Link to="/cart" className="text-xs font-semibold text-blue-600 hover:underline">
              Đến giỏ hàng để áp dụng →
            </Link>
          </div>

          {vouchersQuery.isPending ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-36 animate-pulse rounded-2xl border border-zinc-200 bg-zinc-100" />
              ))}
            </div>
          ) : vouchers.length > 0 ? (
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {vouchers.map((v) => (
                <li
                  key={v.code}
                  className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm transition hover:border-red-300 hover:shadow-md"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tech rounded-lg bg-red-50 px-2.5 py-1 text-xs font-extrabold text-red-700">
                        {v.code}
                      </span>
                      <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-700">
                        {v.applicableCategoryName ? formatCategoryName(v.applicableCategoryName) : 'Toàn sàn'}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-zinc-950">{v.name}</h3>
                    <p className="text-xs font-medium text-emerald-700">
                      {describeVoucher(v)} · Đơn tối thiểu {formatPrice(v.minOrderValue)}
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      Hạn dùng đến {new Date(v.endAt).toLocaleDateString('vi-VN')}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(v.code)}
                      className="flex-1 rounded-lg bg-zinc-950 px-3 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800"
                    >
                      {copiedCode === v.code ? `Đã sao chép ${v.code}` : `Sao chép mã ${v.code}`}
                    </button>
                    {v.applicableCategoryId !== null && (
                      <Link
                        to={`/products?categoryId=${v.applicableCategoryId}`}
                        className="rounded-lg border border-zinc-300 px-3 py-2 text-xs font-semibold text-zinc-700 hover:border-zinc-950 hover:text-zinc-950"
                      >
                        Xem SP
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500">
              Hiện chưa có mã giảm giá công khai nào đang mở.
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-2xl font-bold tracking-tight text-zinc-950">Linh kiện đang giảm giá sâu</h2>
            <Link to="/products" className="text-xs font-semibold text-zinc-700 hover:underline">
              Xem tất cả sản phẩm →
            </Link>
          </div>

          {discountedProducts.length > 0 ? (
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {discountedProducts.map((product) => (
                <BralderProductCard key={product.id} product={product} showSold />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-zinc-500">Đang cập nhật danh sách sản phẩm ưu đãi.</p>
          )}
        </div>
      </section>
    </div>
  );
}
