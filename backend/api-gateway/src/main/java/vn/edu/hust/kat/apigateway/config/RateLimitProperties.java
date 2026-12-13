package vn.edu.hust.kat.apigateway.config;

import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Configuration properties for Spring Cloud Gateway built-in Redis rate limiting.
 */
@Getter
@Setter
@Component
@ConfigurationProperties(prefix = "app.rate-limit")
public class RateLimitProperties {

    private LimitConfig ip = new LimitConfig();
    private LimitConfig user = new LimitConfig();

    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    public static class LimitConfig {
        private int replenishRate;
        private long burstCapacity;
        private int requestedTokens;
    }
}
