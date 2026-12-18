import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCart } from '../hooks/useCart';
import { fetchProductVariants, parseCartError, parsePositiveInt } from '../lib/cart';
import type { ProductVariantOption } from '../lib/cart';
import { formatPrice } from '../lib/productSearch';

interface AddToCartButtonProps {
  productId: number;
  inStock: boolean;
  /** When the caller already knows the selected variant (e.g. ProductDetail / Compare), skip variant lookup. */
  variantId?: number;
  availableStock?: number;
  quantity?: number;
}

/**
 * Reusable "Thêm vào giỏ" action (FR-CART-01):
 * - Direct mode when `variantId` is supplied.
 * - Product-card mode when only `productId` is supplied: adds immediately for a single in-stock SKU,
 *   or opens an inline variant picker when multiple active variants exist.
 */
export function AddToCartButton({
  productId,
  inStock,
  variantId,
  availableStock,
  quantity = 1,
}: AddToCartButtonProps) {
  const { addItem, isNonCustomerSignedIn, isProfileUnavailable, isCartBlockedForSignedIn, profileError } = useCart();
  const [loadingVariants, setLoadingVariants] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [variants, setVariants] = useState<ProductVariantOption[] | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [pickerQtyText, setPickerQtyText] = useState('1');
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const busyRef = useRef(false);

  const disabled = !inStock || isCartBlockedForSignedIn || loadingVariants || submitting;
  const blockedHint = isNonCustomerSignedIn
    ? 'Chỉ tài khoản khách hàng (Customer) mới có thể thêm sản phẩm vào giỏ hàng.'
    : isProfileUnavailable
      ? (profileError ?? 'Tài khoản hiện không thể mua hàng.')
      : undefined;

  async function submitVariant(targetVariantId: number, targetQuantity: number, stock: number) {
    if (busyRef.current) return;
    busyRef.current = true;
    setSubmitting(true);
    setFeedback(null);
    try {
      const outcome = await addItem(targetVariantId, targetQuantity, stock);
      if (outcome.ok) {
        setVariants(null);
        setFeedback({ kind: 'success', text: 'Đã thêm vào giỏ hàng.' });
      } else if (outcome.error) {
        setFeedback({ kind: 'error', text: outcome.error.message });
      }
    } finally {
      busyRef.current = false;
      setSubmitting(false);
    }
  }

  async function handlePrimaryClick() {
    if (busyRef.current || disabled) return;
    setFeedback(null);
    if (variantId !== undefined) {
      await submitVariant(variantId, quantity, availableStock ?? 0);
      return;
    }

    busyRef.current = true;
    setLoadingVariants(true);
    try {
      const options = await fetchProductVariants(productId);
      const sellable = options.filter((v) => v.stockQuantity > 0);
      if (sellable.length === 0) {
        setFeedback({ kind: 'error', text: 'Sản phẩm hiện đã hết hàng.' });
        return;
      }
      if (sellable.length === 1 && options.length === 1) {
        busyRef.current = false;
        setLoadingVariants(false);
        await submitVariant(sellable[0].id, 1, sellable[0].stockQuantity);
        return;
      }
      setVariants(options);
      setSelectedId(sellable[0].id);
      setPickerQtyText('1');
    } catch (err) {
      setFeedback({ kind: 'error', text: parseCartError(err).message });
    } finally {
      busyRef.current = false;
      setLoadingVariants(false);
    }
  }

  function handleConfirmPicker(selected: ProductVariantOption) {
    const parsed = parsePositiveInt(pickerQtyText);
    if (!parsed.ok) {
      if (parsed.reason === 'overflow') {
        setFeedback({ kind: 'error', text: `Chỉ còn ${selected.stockQuantity} sản phẩm trong kho.` });
      } else {
        setFeedback({ kind: 'error', text: 'Số lượng phải là số nguyên lớn hơn hoặc bằng 1.' });
      }
      return;
    }
    void submitVariant(selected.id, parsed.value, selected.stockQuantity);
  }

  const selectedVariant = variants?.find((v) => v.id === selectedId) ?? null;

  return (
    <div className="mt-2 space-y-2">
      {!variants && (
        <button
          type="button"
          disabled={disabled}
          title={blockedHint}
          onClick={() => { void handlePrimaryClick(); }}
          className="w-full rounded-lg border border-zinc-950 bg-zinc-950 px-3 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:border-zinc-200 disabled:bg-zinc-100 disabled:text-zinc-400"
        >
          {!inStock
            ? 'Hết hàng'
            : loadingVariants
              ? 'Đang tải biến thể...'
              : submitting
                ? 'Đang thêm...'
                : 'Thêm vào giỏ'}
        </button>
      )}

      {variants && (
        <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 text-xs">
          <label className="block space-y-1">
            <span className="font-medium text-gray-800">Chọn biến thể</span>
            <select
              className="w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900"
              value={selectedId ?? ''}
              onChange={(event) => {
                setSelectedId(Number(event.target.value));
                setPickerQtyText('1');
                setFeedback(null);
              }}
            >
              {variants.map((v) => (
                <option key={v.id} value={v.id} disabled={v.stockQuantity <= 0}>
                  {v.variantName} — {formatPrice(v.salePrice)} ({v.stockQuantity > 0 ? `Còn ${v.stockQuantity}` : 'Hết hàng'})
                </option>
              ))}
            </select>
          </label>
          {selectedVariant && (
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5">
                <span>SL:</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={pickerQtyText}
                  aria-label="Số lượng thêm vào giỏ"
                  onChange={(event) => {
                    setPickerQtyText(event.target.value);
                    setFeedback(null);
                  }}
                  className="w-16 rounded border border-gray-300 bg-white px-2 py-1 text-center text-gray-900"
                />
              </label>
              <button
                type="button"
                disabled={submitting || selectedVariant.stockQuantity <= 0}
                onClick={() => handleConfirmPicker(selectedVariant)}
                className="flex-1 rounded bg-gray-900 px-2.5 py-1.5 font-medium text-white hover:bg-gray-800 disabled:opacity-50"
              >
                {submitting ? 'Đang thêm...' : 'Xác nhận'}
              </button>
              <button
                type="button"
                onClick={() => { setVariants(null); setFeedback(null); }}
                className="rounded border border-gray-300 bg-white px-2 py-1.5 text-gray-700"
              >
                Hủy
              </button>
            </div>
          )}
        </div>
      )}

      {feedback && (
        <p
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={`text-xs ${feedback.kind === 'error' ? 'text-red-700' : 'text-green-700'}`}
        >
          {feedback.text}{' '}
          {feedback.kind === 'success' && (
            <Link to="/cart" className="font-semibold underline">Xem giỏ hàng</Link>
          )}
        </p>
      )}
    </div>
  );
}
