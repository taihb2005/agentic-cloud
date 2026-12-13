package vn.edu.hust.kat.apigateway.config;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.cloud.gateway.filter.ratelimit.KeyResolver;
import org.springframework.cloud.gateway.filter.ratelimit.RedisRateLimiter;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpMethod;
import reactor.core.publisher.Mono;
import vn.edu.hust.kat.apigateway.config.RateLimitProperties.LimitConfig;

import java.net.InetSocketAddress;

/**
 * Configures Spring Cloud Gateway built-in {@link RedisRateLimiter} and {@link KeyResolver} beans
 * for IP-based and user-based rate limiting.
 */
@Slf4j
@Configuration
@RequiredArgsConstructor
public class RateLimitConfig {

    private static final String HEADER_USER_ID = "X-User-Id";
    private static final String IP_KEY_PREFIX = "ip:";
    private static final String USER_KEY_PREFIX = "user:";
    private static final String UNKNOWN_IP = "unknown";

    private final RateLimitProperties rateLimitProperties;

    @Bean
    @Primary
    public KeyResolver ipKeyResolver() {
        return exchange -> {
            if (HttpMethod.OPTIONS.equals(exchange.getRequest().getMethod())) {
                return Mono.empty();
            }
            InetSocketAddress remoteAddress = exchange.getRequest().getRemoteAddress();
            if (remoteAddress == null) {
                return Mono.just(IP_KEY_PREFIX + UNKNOWN_IP);
            }
            String ip = remoteAddress.getAddress() != null
                    ? remoteAddress.getAddress().getHostAddress()
                    : remoteAddress.getHostString();
            return Mono.just(IP_KEY_PREFIX + ip);
        };
    }

    @Bean
    public KeyResolver userKeyResolver() {
        return exchange -> {
            if (HttpMethod.OPTIONS.equals(exchange.getRequest().getMethod())) {
                return Mono.empty();
            }
            String userId = exchange.getRequest().getHeaders().getFirst(HEADER_USER_ID);
            if (userId == null || userId.isBlank()) {
                log.warn("Missing {} header on {}", HEADER_USER_ID, exchange.getRequest().getURI().getPath());
                return Mono.empty();
            }
            return Mono.just(USER_KEY_PREFIX + userId.trim());
        };
    }

    @Bean
    @Primary
    public RedisRateLimiter ipRedisRateLimiter() {
        LimitConfig ip = rateLimitProperties.getIp();
        return new RedisRateLimiter(ip.getReplenishRate(), ip.getBurstCapacity(), ip.getRequestedTokens());
    }

    @Bean
    public RedisRateLimiter userRedisRateLimiter() {
        LimitConfig user = rateLimitProperties.getUser();
        return new RedisRateLimiter(user.getReplenishRate(), user.getBurstCapacity(), user.getRequestedTokens());
    }
}
