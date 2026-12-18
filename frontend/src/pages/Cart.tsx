import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthActions } from '../components/AuthActions';
import { VoucherApplyBox } from '../components/VoucherApplyBox';
import { useAuthContext } from '../hooks/useAuthContext';
import { useCart } from '../hooks/useCart';
import { isSafeImageUrl, parsePositiveInt } from '../lib/cart';
import { resolveProductImage } from '../lib/catalogMedia';
import type { CartItem } from '../lib/cart';
import { formatPrice } from '../lib/productSearch';
import type { ApplyVoucherResponse } from '../lib/vouchers';

const btn = 'rounded border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50';

/**
 * N1-34 / BF-03: Shopping cart page (FR-CART-01, FR-CART-02, FR-CART-04, BR-CART-01).
 * Supports both authenticated Customers (persisted in PostgreSQL) and Guests (localStorage + backend quote).
 */
export function Cart() {
  const { isConfigured } = useAuthContext();
  const {
    cart,
    warnings,
    isCustomer,
    isGuest,
    isNonCustomerSignedIn,
    isProfileUnavailable,
    profileError,
    retryProfile,
    isRetryingProfile,
    isLoading,
    isFetching,
    isMutating,
    syncing,
    syncFailed,
    syncError,
    pendingGuestCount,
    retrySync,
    loadError,
    actionError,
    clearActionError,
    dismissWarnings,
    refetch,
    changeQuantity,
    removeItem,
  } = useCart();

  const hasUnsyncedGuestItems = isCustomer && syncFailed && pendingGuestCount > 0;

  const [itemNotice, setItemNotice] = useState<{ variantId: number; message: string; availableStock: number | null } | null>(null);
  const [appliedVoucher, setAppliedVoucher] = useState<{ signature: string; result: ApplyVoucherResponse } | null>(null);

  const cartSignature = `${cart.subtotalAmount}|${cart.items
    .map((item) => `${item.variantId}:${item.quantity}:${item.salePrice}:${item.available}`)
    .join(',')}`;
  const activeVoucher = isCustomer && !cart.hasUnavailableItems && appliedVoucher?.signature === cartSignature
    ? appliedVoucher.result
    : null;

  async function handleUpdateQuantity(item: CartItem, nextQty: number) {
    setItemNotice(null);
    clearActionError();
    if (!Number.isInteger(nextQty) || nextQty < 1) {
      setItemNotice({
        variantId: item.variantId,
        message: 'Số lượng phải là số nguyên lớn hơn hoặc bằng 1.',
        availableStock: null,
      });
      return;
    }
    const outcome = await changeQuantity(item.cartItemId, item.variantId, nextQty, item.availableStock);
    if (!outcome.ok && outcome.error) {
      setItemNotice({
        variantId: item.variantId,
        message: outcome.error.message,
        availableStock: outcome.error.availableStock,
      });
    }
  }

  async function handleRemove(item: CartItem) {
    setItemNotice(null);
    clearActionError();
    await removeItem(item.cartItemId, item.variantId);
  }

  if (isNonCustomerSignedIn) {
    return (
      <section className="mx-auto max-w-4xl space-y-4 rounded-lg bg-white p-6 text-left text-gray-900">
        <h1 className="m-0! text-2xl! font-bold! tracking-normal! text-gray-900!">Giỏ hàng</h1>
        <p role="alert" className="rounded border border-amber-200 bg-amber-50 p-4 text-amber-900">
          Chỉ tài khoản khách hàng (Customer) mới có thể sử dụng giỏ hàng mua sắm.
        </p>
        <Link to="/products" className={btn}>Về trang sản phẩm</Link>
      </section>
    );
  }

  if (isProfileUnavailable) {
    return (
      <section className="mx-auto max-w-4xl space-y-4 rounded-lg bg-white p-6 text-left text-gray-900">
        <h1 className="m-0! text-2xl! font-bold! tracking-normal! text-gray-900!">Giỏ hàng</h1>
        <div role="alert" className="space-y-3 rounded border border-red-200 bg-red-50 p-4 text-red-900">
          <p>{profileError ?? 'Không thể xác minh trạng thái tài khoản của bạn. Vui lòng thử lại.'}</p>
          <button type="button" className={btn} disabled={isRetryingProfile} onClick={retryProfile}>
            {isRetryingProfile ? 'Đang kiểm tra...' : 'Thử lại'}
          </button>
        </div>
        <Link to="/products" className={btn}>Về trang sản phẩm</Link>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-6xl space-y-5 rounded-lg bg-white p-4 text-left text-gray-900 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-4">
        <div>
          <h1 className="m-0! text-2xl! font-bold! tracking-normal! text-gray-900!">Giỏ hàng của bạn</h1>
          <p className="mt-1 text-sm text-gray-600" role="status" aria-live="polite">
            {isLoading
              ? 'Đang tải giỏ hàng...'
              : hasUnsyncedGuestItems
                ? `${cart.totalItems} sản phẩm trong tài khoản · ${pendingGuestCount} sản phẩm giỏ tạm chưa đồng bộ`
                : `${cart.totalItems} sản phẩm${isFetching ? ' · Đang cập nhật...' : ''}`}
          </p>
        </div>
        <Link to="/products" className={btn}>Tiếp tục mua sắm</Link>
      </header>

      {hasUnsyncedGuestItems && (
        <div role="alert" className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <div className="space-y-1">
            <p className="font-semibold">
              {`Chưa thể đồng bộ ${pendingGuestCount} sản phẩm từ giỏ hàng tạm vào tài khoản của bạn.`}
            </p>
            <p className="text-amber-900">
              {syncError?.message
                ? `${syncError.message} Các món trong giỏ tạm vẫn được giữ nguyên trên trình duyệt.`
                : 'Các món trong giỏ tạm vẫn được giữ nguyên trên trình duyệt để bạn thử đồng bộ lại.'}
            </p>
          </div>
          <button
            type="button"
            className="rounded bg-amber-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={syncing}
            onClick={() => { void retrySync(); }}
          >
            {syncing ? 'Đang đồng bộ...' : 'Thử đồng bộ lại'}
          </button>
        </div>
      )}

      {warnings.length > 0 && (
        <div role="status" className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold">Thông báo cập nhật tồn kho / sản phẩm</p>
            <button type="button" className="text-xs underline" onClick={dismissWarnings}>Ẩn</button>
          </div>
          <ul className="list-disc space-y-1 pl-5">
            {warnings.map((w, idx) => (
              <li key={`${w.variantId}-${w.code}-${idx}`}>{w.message}</li>
            ))}
          </ul>
        </div>
      )}

      {loadError && (
        <div role="alert" className="space-y-3 rounded-lg bg-red-50 p-4 text-red-800">
          <p>{loadError.message}</p>
          <button type="button" className={btn} onClick={refetch}>Thử lại</button>
        </div>
      )}

      {actionError && !itemNotice && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-50 p-4 text-sm text-red-800">
          <p>{actionError.message}</p>
          <button type="button" className="text-xs underline" onClick={clearActionError}>Đóng</button>
        </div>
      )}

      {!isLoading && !loadError && !hasUnsyncedGuestItems && cart.items.length === 0 && (
        <div className="space-y-4 rounded-lg border border-dashed border-gray-300 p-10 text-center">
          <p className="text-lg font-semibold">Giỏ hàng của bạn đang trống.</p>
          <p className="text-sm text-gray-600">Hãy chọn các linh kiện máy tính phù hợp để thêm vào giỏ hàng.</p>
          <Link to="/products" className="inline-block rounded bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800">
            Khám phá sản phẩm
          </Link>
        </div>
      )}

      {!isLoading && !loadError && cart.items.length > 0 && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px] lg:items-start">
          <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white" aria-label="Danh sách sản phẩm trong giỏ">
            {cart.items.map((item) => (
              <CartItemRow
                key={`${item.cartItemId}-${item.variantId}`}
                item={item}
                busy={isMutating}
                notice={itemNotice?.variantId === item.variantId ? itemNotice : null}
                onInvalidInput={(message, availableStock) =>
                  setItemNotice({ variantId: item.variantId, message, availableStock })}
                onChangeQuantity={(qty) => { void handleUpdateQuantity(item, qty); }}
                onRemove={() => { void handleRemove(item); }}
              />
            ))}
          </ul>

          <aside aria-label="Tóm tắt thanh toán" className="space-y-4 rounded-lg border border-gray-200 bg-gray-50 p-5">
            <h2 className="m-0! text-lg! font-semibold! tracking-normal! text-gray-900!">Tổng hợp thanh toán</h2>

            <dl className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-gray-600">{`Tổng tiền hàng (${cart.totalItems} sản phẩm)`}</dt>
                <dd className="font-medium text-gray-900">{formatPrice(cart.originalSubtotal)}</dd>
              </div>

              {cart.productDiscount > 0 && (
                <div className="flex items-center justify-between text-green-700">
                  <dt>Giảm giá sản phẩm</dt>
                  <dd className="font-medium">-{formatPrice(cart.productDiscount)}</dd>
                </div>
              )}

              {activeVoucher && (
                <>
                  <div className="flex items-center justify-between text-green-700">
                    <dt>{`Giảm giá voucher (${activeVoucher.voucher.code})`}</dt>
                    <dd className="font-medium">-{formatPrice(activeVoucher.voucherDiscount)}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-gray-600">Phí giao hàng tạm tính</dt>
                    <dd className="font-medium text-gray-900">{formatPrice(activeVoucher.shippingFee)}</dd>
                  </div>
                </>
              )}

              <div className="flex items-center justify-between border-t border-gray-200 pt-3 text-base">
                <dt className="font-semibold text-gray-900">Tạm tính</dt>
                <dd className="text-lg font-bold text-red-700">
                  {formatPrice(activeVoucher ? activeVoucher.finalTotal : cart.subtotalAmount)}
                </dd>
              </div>
            </dl>

            {isCustomer && !cart.hasUnavailableItems && (
              <VoucherApplyBox
                key={cartSignature}
                applied={activeVoucher}
                onApplied={(result) => setAppliedVoucher({ signature: cartSignature, result })}
                onCleared={() => setAppliedVoucher(null)}
              />
            )}

            <p className="text-xs text-gray-500">
              Giá và tổng tiền được xác thực tự động từ hệ thống. Phí vận chuyển và mã giảm giá sẽ được xác nhận lần cuối ở bước Thanh toán.
            </p>

            {cart.hasUnavailableItems && (
              <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                Vui lòng điều chỉnh số lượng hoặc xóa các sản phẩm hết hàng / ngừng kinh doanh trước khi đặt hàng.
              </p>
            )}

            {isGuest ? (
              <div className="space-y-3 rounded border border-blue-200 bg-blue-50 p-3.5 text-sm text-blue-900">
                <p>Đăng nhập tài khoản để đồng bộ giỏ hàng và tiếp tục đặt mua.</p>
                {isConfigured && <AuthActions />}
              </div>
            ) : cart.hasUnavailableItems ? (
              <button
                type="button"
                disabled
                className="block w-full cursor-not-allowed rounded bg-gray-400 px-4 py-2.5 text-center text-sm font-semibold text-white"
              >
                Tiến hành đặt hàng
              </button>
            ) : (
              <Link
                to="/checkout"
                state={activeVoucher ? { voucherCode: activeVoucher.voucher.code } : undefined}
                className="block w-full rounded bg-gray-900 px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-gray-800"
              >
                Tiến hành đặt hàng
              </Link>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}

function CartItemRow({
  item,
  busy,
  notice,
  onInvalidInput,
  onChangeQuantity,
  onRemove,
}: {
  item: CartItem;
  busy: boolean;
  notice: { message: string; availableStock: number | null } | null;
  onInvalidInput: (message: string, availableStock: number | null) => void;
  onChangeQuantity: (quantity: number) => void;
  onRemove: () => void;
}) {
  const [draftQty, setDraftQty] = useState<string | null>(null);
  const cancelBlurRef = useRef(false);
  const discounted = item.listPrice > item.salePrice;
  const displayedQty = draftQty ?? String(item.quantity);
  const completelyUnavailable = !item.available && item.availableStock <= 0;
  const overStock = item.availableStock > 0 && item.quantity > item.availableStock;
  const capStock = notice?.availableStock !== null && notice?.availableStock !== undefined
    ? Math.min(notice.availableStock, item.availableStock > 0 ? item.availableStock : notice.availableStock)
    : null;

  function commitDraft() {
    if (cancelBlurRef.current) {
      cancelBlurRef.current = false;
      setDraftQty(null);
      return;
    }
    if (draftQty === null) return;
    const raw = draftQty;
    setDraftQty(null);
    const parsed = parsePositiveInt(raw);
    if (!parsed.ok) {
      if (parsed.reason === 'overflow') {
        const message = item.availableStock > 0
          ? `Chỉ còn ${item.availableStock} sản phẩm trong kho.`
          : 'Sản phẩm hiện đã hết hàng.';
        onInvalidInput(message, item.availableStock);
      } else {
        onInvalidInput('Số lượng phải là số nguyên lớn hơn hoặc bằng 1.', null);
      }
      return;
    }
    if (parsed.value !== item.quantity) {
      onChangeQuantity(parsed.value);
    }
  }

  return (
    <li className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start">
      <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100">
        {isSafeImageUrl(item.imageUrl) ? (
          <img
            src={resolveProductImage(item.imageUrl, item.productName)}
            alt={item.productName}
            className="h-full w-full object-contain"
          />
        ) : (
          <span className="text-xs text-zinc-400">Chưa có ảnh</span>
        )}
      </div>

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="m-0! text-base! font-semibold! text-gray-900!">{item.productName}</h3>
            <p className="text-sm text-gray-600">
              {item.variantName} · <span className="font-mono text-xs text-gray-500">SKU: {item.sku}</span>
            </p>
          </div>
          <div className="text-right">
            <p className="text-base font-bold text-red-700">{formatPrice(item.lineSubtotal)}</p>
            {item.lineDiscount > 0 && (
              <p className="text-xs text-gray-500 line-through">{formatPrice(item.lineListTotal)}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span>Đơn giá: <strong>{formatPrice(item.salePrice)}</strong></span>
          {discounted && <span className="text-xs text-gray-500 line-through">{formatPrice(item.listPrice)}</span>}
          <span className={`text-xs font-medium ${item.available ? 'text-green-700' : 'text-red-700'}`}>
            {item.available ? `Còn ${item.availableStock} sản phẩm trong kho` : (item.statusMessage ?? 'Không khả dụng')}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className={btn}
              aria-label={`Giảm số lượng ${item.productName}`}
              disabled={busy || completelyUnavailable || item.quantity <= 1}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setDraftQty(null);
                onChangeQuantity(item.quantity - 1);
              }}
            >
              −
            </button>
            <input
              type="text"
              inputMode="numeric"
              aria-label={`Số lượng ${item.productName}`}
              value={displayedQty}
              disabled={busy || completelyUnavailable}
              onChange={(event) => setDraftQty(event.target.value)}
              onBlur={commitDraft}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  commitDraft();
                  cancelBlurRef.current = true;
                  event.currentTarget.blur();
                } else if (event.key === 'Escape') {
                  cancelBlurRef.current = true;
                  setDraftQty(null);
                  event.currentTarget.blur();
                }
              }}
              className="w-16 rounded border border-gray-300 bg-white px-2 py-1.5 text-center text-sm text-gray-900 disabled:bg-gray-100 disabled:text-gray-500"
            />
            <button
              type="button"
              className={btn}
              aria-label={`Tăng số lượng ${item.productName}`}
              disabled={busy || completelyUnavailable || overStock}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setDraftQty(null);
                onChangeQuantity(item.quantity + 1);
              }}
            >
              +
            </button>

            {overStock && (
              <button
                type="button"
                className="rounded border border-amber-400 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
                disabled={busy}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setDraftQty(null);
                  onChangeQuantity(item.availableStock);
                }}
              >
                {`Đặt về tối đa (${item.availableStock})`}
              </button>
            )}
          </div>

          <button
            type="button"
            className="text-sm text-red-700 hover:underline disabled:opacity-50"
            aria-label={`Xóa ${item.productName} khỏi giỏ hàng`}
            disabled={busy}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setDraftQty(null);
              onRemove();
            }}
          >
            Xóa
          </button>
        </div>

        {notice && (
          <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 rounded bg-red-50 px-3 py-2 text-xs text-red-800">
            <span>{notice.message}</span>
            {capStock !== null && capStock > 0 && capStock !== item.quantity && (
              <button
                type="button"
                className="font-semibold underline"
                disabled={busy}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setDraftQty(null);
                  onChangeQuantity(capStock);
                }}
              >
                {`Đặt về tối đa (${capStock})`}
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
