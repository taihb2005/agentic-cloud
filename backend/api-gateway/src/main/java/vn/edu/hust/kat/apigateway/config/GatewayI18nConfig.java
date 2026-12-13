package vn.edu.hust.kat.apigateway.config;

import org.springframework.context.MessageSource;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.support.ReloadableResourceBundleMessageSource;
import org.springframework.http.HttpHeaders;
import org.springframework.web.server.ServerWebExchange;
import vn.edu.hust.kat.common.i18n.I18nMessages;
import vn.edu.hust.kat.common.i18n.LocaleSupport;
import vn.edu.hust.kat.common.i18n.MessageResolver;

import java.nio.charset.StandardCharsets;
import java.util.Locale;

@Configuration
public class GatewayI18nConfig {

    @Bean
    public MessageSource messageSource() {
        ReloadableResourceBundleMessageSource source = new ReloadableResourceBundleMessageSource();
        source.setBasenames("classpath:i18n/messages", "classpath:i18n/common-messages");
        source.setDefaultEncoding(StandardCharsets.UTF_8.name());
        source.setFallbackToSystemLocale(false);
        source.setUseCodeAsDefaultMessage(false);
        return source;
    }

    @Bean
    public MessageResolver messageResolver(MessageSource messageSource) {
        MessageResolver resolver = new MessageResolver(messageSource);
        I18nMessages.setSharedResolver(resolver);
        return resolver;
    }

    //Query param -> X-Language -> Tự động extract từ các header (Fallback en)
    public static Locale resolveLocale(ServerWebExchange exchange) {
        if (exchange == null) {
            return LocaleSupport.getDefaultFallbackLocale();
        }
        var request = exchange.getRequest();
        var headers = request.getHeaders();
        return LocaleSupport.resolveLocale(
                request.getQueryParams().getFirst("lang"),
                headers.getFirst("X-Language"),
                LocaleSupport.extractFirstCountryHeader(headers::getFirst),
                headers.getFirst("X-Timezone"),
                headers.getFirst(HttpHeaders.ACCEPT_LANGUAGE),
                null
        );
    }
}
