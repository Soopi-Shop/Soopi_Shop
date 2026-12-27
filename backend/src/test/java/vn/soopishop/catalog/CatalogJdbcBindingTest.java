package vn.soopishop.catalog;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcOperations;
import org.springframework.jdbc.core.namedparam.SqlParameterSource;
import org.springframework.jdbc.core.simple.JdbcClient;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static vn.soopishop.catalog.CatalogDtos.*;

class CatalogJdbcBindingTest {
    @Test void updatesBindRecordPropertiesAlongsideResourceIds() {
        var operations = mock(NamedParameterJdbcOperations.class);
        var repository = new CatalogRepository(JdbcClient.create(operations));
        when(operations.update(anyString(), any(SqlParameterSource.class))).thenAnswer(call -> {
            SqlParameterSource values = call.getArgument(1);
            assertEquals(7L, values.getValue("id"));
            assertEquals("CPU", values.getValue("name"));
            assertNull(values.getValue("parentId"));
            assertEquals(true, values.getValue("active"));
            return 1;
        });
        when(operations.query(anyString(), any(SqlParameterSource.class), org.mockito.ArgumentMatchers.<RowMapper<Category>>any()))
                .thenReturn(List.of(new Category(7, null, "CPU", "cpu", null, true, 0L)));
        assertEquals(7, repository.saveCategory(7L, new CategoryInput(null, "CPU", "cpu", null, true)).id());
    }
    @Test void nestedWritesBindIdsAndNullableValuesWithoutDroppingParameters() {
        var operations = mock(NamedParameterJdbcOperations.class);
        var repository = new CatalogRepository(JdbcClient.create(operations));
        when(operations.update(anyString(), any(SqlParameterSource.class))).thenAnswer(call -> {
            SqlParameterSource values = call.getArgument(1);
            assertEquals(1L, values.getValue("productId"));
            assertEquals(3L, values.getValue("specAttributeId"));
            assertNull(values.getValue("variantId"));
            assertEquals("8", values.getValue("valueText"));
            assertEquals(new BigDecimal("8"), values.getValue("number"));
            return 1;
        });
        repository.addSpecification(1, new SpecificationInput(null, 3L, "8"), new BigDecimal("8"));
        verify(operations).update(anyString(), any(SqlParameterSource.class));
    }
    @Test void advisoryLockExtractorReturnsNonNullResultRequiredByJdbcClient() throws Exception {
        var operations = mock(NamedParameterJdbcOperations.class);
        var classic = mock(org.springframework.jdbc.core.JdbcOperations.class);
        when(operations.getJdbcOperations()).thenReturn(classic);
        when(classic.query(any(org.springframework.jdbc.core.PreparedStatementCreator.class), org.mockito.ArgumentMatchers.<ResultSetExtractor<Object>>any()))
                .thenAnswer(call -> {
                    ResultSet resultSet = mock(ResultSet.class);
                    when(resultSet.next()).thenReturn(true);
                    ResultSetExtractor<?> extractor = call.getArgument(1);
                    return extractor.extractData(resultSet);
                });
        assertDoesNotThrow(() -> new CatalogRepository(JdbcClient.create(operations)).lockCatalog());
    }
}
