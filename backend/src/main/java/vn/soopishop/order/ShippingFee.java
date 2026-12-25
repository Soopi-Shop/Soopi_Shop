package vn.soopishop.order;

import java.math.BigDecimal;

/** Provisional G-01 shipping rule, shared by the cart quote and checkout so both show the same total. */
public final class ShippingFee {

    private static final BigDecimal FREE_FROM = new BigDecimal("2000000");
    private static final BigDecimal STANDARD = new BigDecimal("30000.00");
    private static final BigDecimal FREE = new BigDecimal("0.00");

    private ShippingFee() {}

    /** @param subtotal cart subtotal before any voucher discount */
    public static BigDecimal forSubtotal(BigDecimal subtotal) {
        return subtotal.compareTo(FREE_FROM) >= 0 ? FREE : STANDARD;
    }
}
