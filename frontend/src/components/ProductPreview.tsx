import type { Values } from './CatalogControls';
import type { Attribute, Brand, Category, Image, Product, Specification, Variant } from '../lib/catalog';
import type { ImageItem, ProductDetailItem, SpecificationItem, VariantItem } from '../lib/productSearch';
import { ProductDetailContent } from '../pages/ProductDetail';

export interface VariantDraft {
  id: number;
  values: Values;
}

export interface ProductPreviewProps {
  product: Product;
  variants: Variant[];
  images: Image[];
  specifications: Specification[];
  categories: Category[];
  brands: Brand[];
  attributes: Attribute[];
  draftProduct: Values | null;
  draftVariant: VariantDraft | null;
  draftImages: Image[] | null;
  draftSpecifications: Specification[] | null;
  hasUnsavedChanges: boolean;
}

function toFiniteNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function compareOptionalNumber(a?: number, b?: number): number {
  const aValid = typeof a === 'number' && Number.isFinite(a) ? a : null;
  const bValid = typeof b === 'number' && Number.isFinite(b) ? b : null;
  if (aValid !== null && bValid !== null) return aValid - bValid;
  if (aValid !== null) return -1;
  if (bValid !== null) return 1;
  return 0;
}

function buildPreviewProduct({
  product,
  variants,
  images,
  specifications,
  categories,
  brands,
  attributes,
  draftProduct,
  draftVariant,
  draftImages,
  draftSpecifications,
}: Omit<ProductPreviewProps, 'hasUnsavedChanges'>): ProductDetailItem {
  const categoryId = toFiniteNumber(draftProduct?.categoryId, product.categoryId);
  const brandId = toFiniteNumber(draftProduct?.brandId, product.brandId);
  const category = categories.find(item => item.id === categoryId);
  const brand = brands.find(item => item.id === brandId);
  const attributeById = new Map(attributes.map(item => [item.id, item]));

  const name = draftProduct && typeof draftProduct.name === 'string'
    ? draftProduct.name
    : product.name;
  const slug = draftProduct && typeof draftProduct.slug === 'string'
    ? draftProduct.slug
    : product.slug;
  const rawDescription = draftProduct && 'description' in draftProduct
    ? draftProduct.description
    : product.description;
  const description = typeof rawDescription === 'string' && rawDescription !== ''
    ? rawDescription
    : null;
  const warrantyMonths = toFiniteNumber(draftProduct?.warrantyMonths, product.warrantyMonths);
  const conditionType = draftProduct && typeof draftProduct.conditionType === 'string'
    ? draftProduct.conditionType
    : product.conditionType;
  const status = draftProduct && typeof draftProduct.status === 'string'
    ? draftProduct.status
    : product.status;

  const activeVariants: VariantItem[] = variants
    .map(variant => {
      if (!draftVariant || draftVariant.id !== variant.id) {
        return {
          id: variant.id,
          sku: variant.sku,
          variantName: variant.variantName,
          listPrice: toFiniteNumber(variant.listPrice, 0),
          salePrice: toFiniteNumber(variant.salePrice, 0),
          stockQuantity: toFiniteNumber(variant.stockQuantity, 0),
          lowStockThreshold: toFiniteNumber(variant.lowStockThreshold, 0),
          active: Boolean(variant.active),
        };
      }
      const next = draftVariant.values;
      return {
        id: variant.id,
        sku: typeof next.sku === 'string' ? next.sku : variant.sku,
        variantName: typeof next.variantName === 'string' ? next.variantName : variant.variantName,
        listPrice: toFiniteNumber(next.listPrice, toFiniteNumber(variant.listPrice, 0)),
        salePrice: toFiniteNumber(next.salePrice, toFiniteNumber(variant.salePrice, 0)),
        stockQuantity: toFiniteNumber(variant.stockQuantity, 0),
        lowStockThreshold: toFiniteNumber(next.lowStockThreshold, toFiniteNumber(variant.lowStockThreshold, 0)),
        active: typeof next.active === 'boolean' ? next.active : Boolean(variant.active),
      };
    })
    .filter(variant => variant.active)
    .sort((a, b) => {
      const aInStock = a.stockQuantity > 0;
      const bInStock = b.stockQuantity > 0;
      if (aInStock !== bInStock) return aInStock ? -1 : 1;
      if (a.salePrice !== b.salePrice) return a.salePrice - b.salePrice;
      return compareOptionalNumber(a.id, b.id);
    });

  const sourceImages = draftImages ?? images;
  const usedImageIds = new Set<number>();
  let nextTempImageId = -1;
  const previewImages: ImageItem[] = sourceImages
    .filter(item => item.imageUrl.trim().startsWith('https://'))
    .sort((a, b) => {
      const aPrimary = Boolean(a.primaryImage);
      const bPrimary = Boolean(b.primaryImage);
      if (aPrimary !== bPrimary) return aPrimary ? -1 : 1;
      const sortDiff = toFiniteNumber(a.sortOrder, 0) - toFiniteNumber(b.sortOrder, 0);
      if (sortDiff !== 0) return sortDiff;
      return compareOptionalNumber(a.id, b.id);
    })
    .map(item => {
      let id: number;
      if (typeof item.id === 'number' && Number.isFinite(item.id) && !usedImageIds.has(item.id)) {
        id = item.id;
      } else {
        while (usedImageIds.has(nextTempImageId)) nextTempImageId -= 1;
        id = nextTempImageId;
        nextTempImageId -= 1;
      }
      usedImageIds.add(id);
      return {
        id,
        variantId: item.variantId,
        imageUrl: item.imageUrl.trim(),
        primaryImage: Boolean(item.primaryImage),
        sortOrder: toFiniteNumber(item.sortOrder, 0),
      };
    });

  const sourceSpecs = draftSpecifications ?? specifications;
  const sortedSpecs = sourceSpecs
    .filter(item => Boolean(item.specAttributeId) && item.valueText.trim() !== '')
    .sort((a, b) => {
      const orderDiff = compareOptionalNumber(
        attributeById.get(a.specAttributeId)?.displayOrder,
        attributeById.get(b.specAttributeId)?.displayOrder,
      );
      if (orderDiff !== 0) return orderDiff;
      return compareOptionalNumber(a.id, b.id);
    });

  const usedSpecIds = new Set<number>();
  let nextTempSpecId = -1;
  const previewSpecs: SpecificationItem[] = sortedSpecs.map(item => {
    const trimmedValue = item.valueText.trim();
    const attribute = attributeById.get(item.specAttributeId);
    let id: number;
    if (typeof item.id === 'number' && Number.isFinite(item.id) && !usedSpecIds.has(item.id)) {
      id = item.id;
    } else {
      while (usedSpecIds.has(nextTempSpecId)) nextTempSpecId -= 1;
      id = nextTempSpecId;
      nextTempSpecId -= 1;
    }
    usedSpecIds.add(id);
    const numericCandidate = attribute?.dataType === 'NUMBER' ? Number(trimmedValue) : Number.NaN;
    return {
      id,
      variantId: item.variantId,
      specAttributeId: item.specAttributeId,
      attributeName: attribute?.name ?? '',
      attributeCode: attribute?.code ?? '',
      unit: attribute?.unit ?? null,
      valueText: trimmedValue,
      valueNumber: Number.isFinite(numericCandidate) ? numericCandidate : null,
    };
  });

  return {
    id: product.id,
    name,
    slug,
    description,
    warrantyMonths,
    conditionType,
    status,
    avgRating: toFiniteNumber(product.avgRating, 0),
    reviewCount: toFiniteNumber(product.reviewCount, 0),
    categoryId,
    categoryName: category?.name ?? '',
    brandId,
    brandName: brand?.name ?? '',
    variants: activeVariants,
    images: previewImages,
    specifications: previewSpecs,
  };
}

export function ProductPreview(props: ProductPreviewProps) {
  const previewProduct = buildPreviewProduct(props);
  const selectedCategory = props.categories.find(item => item.id === previewProduct.categoryId);
  const selectedBrand = props.brands.find(item => item.id === previewProduct.brandId);
  const warnings: string[] = [];

  if (previewProduct.status === 'INACTIVE') {
    warnings.push('Sản phẩm đang ẩn, khách hàng chưa thấy trang này.');
  }
  if (selectedCategory?.active === false) {
    warnings.push('Danh mục đang ẩn, khách hàng chưa thấy sản phẩm này.');
  }
  if (selectedBrand?.active === false) {
    warnings.push('Thương hiệu đang ẩn, khách hàng chưa thấy sản phẩm này.');
  }
  if (previewProduct.variants.length === 0) {
    warnings.push('Chưa có SKU hoạt động, khách hàng chưa thấy sản phẩm này.');
  }
  if (props.hasUnsavedChanges) {
    warnings.push('Đang xem cả thay đổi chưa lưu.');
  }

  return (
    <div className="min-w-0 space-y-4">
      {warnings.length > 0 && (
        <div role="status" className="space-y-1.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {warnings.map(message => (
            <p key={message} className="font-medium">{message}</p>
          ))}
        </div>
      )}
      <div className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white">
        <ProductDetailContent product={previewProduct} preview />
      </div>
    </div>
  );
}
