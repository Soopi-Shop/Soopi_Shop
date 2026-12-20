package vn.soopishop.product;

import org.junit.jupiter.api.Test;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.product.ProductSearchRepository.CompareLookupResult;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ProductSearchServiceTest {

    @Test
    void compareProductsThrowsWhenAccessoryTypesDiffer() {
        ProductSearchRepository repository = mock(ProductSearchRepository.class);
        ProductSearchService service = new ProductSearchService(repository);
        when(repository.findProductsForComparison(List.of(101L, 102L)))
                .thenReturn(new CompareLookupResult(CompareLookupResult.Status.DIFFERENT_ACCESSORY_TYPE, List.of()));

        BusinessException ex = assertThrows(
                BusinessException.class,
                () -> service.compareProducts(List.of(101L, 102L))
        );
        assertEquals(ErrorCode.CAT_COMPARE_DIFFERENT_CATEGORY, ex.code());
        assertEquals("Chỉ có thể so sánh các phụ kiện cùng loại phụ kiện", ex.getMessage());
    }
}
