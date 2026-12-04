package vn.soopishop.user;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcOperations;
import org.springframework.jdbc.core.PreparedStatementCreator;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.jdbc.core.simple.JdbcClient;
import java.sql.ResultSet;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class AdminUserJdbcTest {
    @Test void administrationLockReturnsNonNullResultToJdbcClient() throws Exception {
        JdbcOperations operations = mock(JdbcOperations.class);
        when(operations.query(any(PreparedStatementCreator.class), org.mockito.ArgumentMatchers.<ResultSetExtractor<Object>>any()))
                .thenAnswer(call -> {
                    ResultSet result = mock(ResultSet.class);
                    when(result.next()).thenReturn(true);
                    ResultSetExtractor<?> extractor = call.getArgument(1);
                    return extractor.extractData(result);
                });
        assertDoesNotThrow(() -> new AdminUserRepository(JdbcClient.create(operations)).lockAdministration());
    }
}
