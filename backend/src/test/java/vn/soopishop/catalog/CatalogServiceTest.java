package vn.soopishop.catalog;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import jakarta.validation.Validation;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import java.math.BigDecimal;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static vn.soopishop.catalog.CatalogDtos.*;

@ExtendWith(MockitoExtension.class)
class CatalogServiceTest {
    @Mock CatalogRepository repository;
    CatalogService service;
    @BeforeEach void setup() { service = new CatalogService(repository); }
    private Product product() { return new Product(1, 10, 20, "CPU", "cpu", "", 36, "NEW_FULLBOX", "ACTIVE", BigDecimal.ZERO, 0); }
    private void existingProduct() { when(repository.product(1)).thenReturn(Optional.of(product())); }
    private Attribute attribute(long id, String type) { return new Attribute(id, 10, "Spec", "spec", null, type, true, 0); }
    private void schema(String type) { existingProduct(); when(repository.attribute(30)).thenReturn(Optional.of(attribute(30, type))); }
    private SpecificationsInput specs(String value) { return new SpecificationsInput(List.of(new SpecificationInput(null, 30L, value))); }
    private VariantInput variant(String list, String sale) { return new VariantInput("CPU-001", "Box", new BigDecimal(list), new BigDecimal(sale), 5, true); }
    private void fails(ErrorCode code, Runnable operation) { assertEquals(code, assertThrows(BusinessException.class, operation::run).code()); }

    @Test void duplicateSkuIsRejected() {
        existingProduct(); when(repository.skuExists("CPU-001", null)).thenReturn(true);
        fails(ErrorCode.CATALOG_DUPLICATE_SKU, () -> service.saveVariant(1, null, variant("100", "90")));
        verify(repository, never()).saveVariant(anyLong(), any(), any());
    }
    @Test void salePriceCannotExceedListPrice() {
        existingProduct(); fails(ErrorCode.VALIDATION_ERROR, () -> service.saveVariant(1, null, variant("100", "101")));
        verify(repository, never()).saveVariant(anyLong(), any(), any());
    }
    @Test void numericSpecIsNormalizedForFiltering() {
        schema("NUMBER"); service.specifications(1, specs(" 120.5000 "));
        verify(repository).addSpecification(1, new SpecificationInput(null, 30L, "120.5000"), new BigDecimal("120.5"));
    }
    @Test void malformedAndOversizedNumbersDoNotClearOldSpecs() {
        schema("NUMBER");
        for (String value : List.of("abc", "123456789012345", "1.00001", "1e999999999", "1e-999999999", "1e2147483647", "100e2147483647")) {
            fails(ErrorCode.VALIDATION_ERROR, () -> service.specifications(1, specs(value)));
        }
        verify(repository, never()).clearSpecifications(anyLong());
    }
    @Test void booleanSpecsRequireCanonicalValues() {
        schema("BOOLEAN");
        fails(ErrorCode.VALIDATION_ERROR, () -> service.specifications(1, specs("yes")));
        verify(repository, never()).clearSpecifications(anyLong());
        service.specifications(1, specs("true"));
        verify(repository).addSpecification(1, new SpecificationInput(null, 30L, "true"), null);
    }
    @Test void specMustBelongToProductCategory() {
        existingProduct(); when(repository.attribute(30)).thenReturn(Optional.of(new Attribute(30, 99, "GPU", "gpu", null, "TEXT", true, 0)));
        fails(ErrorCode.VALIDATION_ERROR, () -> service.specifications(1, specs("value")));
        verify(repository, never()).clearSpecifications(anyLong());
    }
    @Test void cannotRepeatSpecAtSameLevel() {
        schema("TEXT");
        var spec = new SpecificationInput(null, 30L, "value");
        fails(ErrorCode.VALIDATION_ERROR, () -> service.specifications(1, new SpecificationsInput(List.of(spec, spec))));
        verify(repository, never()).clearSpecifications(anyLong());
    }
    @Test void variantMustBelongToProductForBothImagesAndSpecs() {
        existingProduct();
        when(repository.variant(9)).thenReturn(Optional.of(new Variant(9, 99, "GPU-001", "GPU", BigDecimal.ONE, BigDecimal.ONE, 5, 1, true)));
        fails(ErrorCode.VALIDATION_ERROR, () -> service.images(1, new ImagesInput(List.of(new ImageInput(9L, "https://example.com/a.png", true, 0)))));
        fails(ErrorCode.VALIDATION_ERROR, () -> service.specifications(1, new SpecificationsInput(List.of(new SpecificationInput(9L, 30L, "x")))));
        verify(repository, never()).clearImages(anyLong()); verify(repository, never()).clearSpecifications(anyLong());
    }
    @Test void imageListNeedsExactlyOnePrimaryImage() {
        existingProduct();
        fails(ErrorCode.VALIDATION_ERROR, () -> service.images(1, new ImagesInput(List.of(new ImageInput(null, "https://example.com/a.png", false, 0)))));
        var image = new ImageInput(null, "https://example.com/a.png", true, 0);
        fails(ErrorCode.VALIDATION_ERROR, () -> service.images(1, new ImagesInput(List.of(image, image))));
        verify(repository, never()).clearImages(anyLong());
    }
    @Test void emptyImagesAndSpecsCanBeCleared() {
        existingProduct(); service.images(1, new ImagesInput(List.of())); service.specifications(1, new SpecificationsInput(List.of()));
        verify(repository).clearImages(1); verify(repository).clearSpecifications(1);
    }
    @Test void cannotChangeTypeOrDeleteUsedAttribute() {
        when(repository.category(10)).thenReturn(Optional.of(new Category(10, null, "CPU", "cpu", "", true, 0)));
        when(repository.attribute(30)).thenReturn(Optional.of(attribute(30, "NUMBER")));
        when(repository.attributeUsed(30)).thenReturn(true);
        fails(ErrorCode.CATALOG_IN_USE, () -> service.saveAttribute(10, 30L, new AttributeInput("Spec", "spec", "", "TEXT", true, 0)));
        fails(ErrorCode.CATALOG_IN_USE, () -> service.deleteAttribute(10, 30));
        verify(repository, never()).deleteAttribute(anyLong());
    }
    @Test void categoryCannotBecomeItsOwnAncestor() {
        when(repository.category(10)).thenReturn(Optional.of(new Category(10, null, "CPU", "cpu", "", true, 0)));
        when(repository.category(11)).thenReturn(Optional.of(new Category(11, 10L, "Child", "child", "", true, 0)));
        fails(ErrorCode.VALIDATION_ERROR, () -> service.saveCategory(10L, new CategoryInput(11L, "CPU", "cpu", "", true)));
        verify(repository, never()).saveCategory(any(), any());
    }
    @Test void cannotSwitchCategoryWithoutClearingExistingSpecs() {
        existingProduct();
        when(repository.category(11)).thenReturn(Optional.of(new Category(11, null, "GPU", "gpu", "", true, 0)));
        when(repository.brand(20)).thenReturn(Optional.of(new Brand(20, "Brand", "brand", null, true, 0)));
        when(repository.specifications(1)).thenReturn(List.of(new Specification(1, 1, null, 30, "1", BigDecimal.ONE)));
        fails(ErrorCode.CATALOG_IN_USE, () -> service.saveProduct(1L, new ProductInput(11L, 20L, "P", "p", "", 36, "NEW_FULLBOX", "ACTIVE")));
    }
    @Test void hidingProductNeverDeletesOrderOrVariantHistory() {
        existingProduct(); service.hideProduct(1);
        var sequence = inOrder(repository); sequence.verify(repository).lockCatalog(); sequence.verify(repository).product(1); sequence.verify(repository).hideProduct(1);
        verifyNoMoreInteractions(repository);
    }
    @Test void allFiltersAndPaginationAreValidated() {
        fails(ErrorCode.VALIDATION_ERROR, () -> service.products("", 0, 0, "DELETED", 0, 20));
        fails(ErrorCode.VALIDATION_ERROR, () -> service.products("", 0, 0, "", -1, 20));
        fails(ErrorCode.VALIDATION_ERROR, () -> service.products("", 0, 0, "", 0, 101));
        verifyNoInteractions(repository);
    }
    @Test void missingProductReturns404() { fails(ErrorCode.CATALOG_NOT_FOUND, () -> service.detail(99)); }
    @Test void dtoValidationRejectsNegativePricesAndInvalidTypes() {
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            var validator = factory.getValidator();
            assertFalse(validator.validate(variant("-1", "0")).isEmpty());
            assertFalse(validator.validate(variant("1", "-1")).isEmpty());
            assertFalse(validator.validate(new AttributeInput("A", "a", "", "JSON", true, 0)).isEmpty());
            assertFalse(validator.validate(new ImagesInput(Arrays.asList((ImageInput) null))).isEmpty());
        }
    }
}
