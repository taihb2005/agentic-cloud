package vn.edu.hust.kat.common.i18n;

import org.springframework.context.MessageSource;
import org.springframework.context.i18n.LocaleContext;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.context.support.ReloadableResourceBundleMessageSource;
import org.springframework.util.ClassUtils;

import java.nio.charset.StandardCharsets;
import java.text.MessageFormat;
import java.util.Locale;

/**
 * Resolves i18n keys against Spring's MessageSource using the active region locale.
 */
public class MessageResolver {

    private static final boolean SERVLET_PRESENT = ClassUtils.isPresent(
            "jakarta.servlet.http.HttpServletRequest",
            MessageResolver.class.getClassLoader()
    );

    private final MessageSource messageSource;

    public MessageResolver(MessageSource messageSource) {
        this.messageSource = messageSource;
    }

    public static MessageResolver createDefault() {
        ReloadableResourceBundleMessageSource source = new ReloadableResourceBundleMessageSource();
        source.setBasenames("classpath:i18n/messages", "classpath:i18n/common-messages");
        source.setDefaultEncoding(StandardCharsets.UTF_8.name());
        source.setFallbackToSystemLocale(false);
        source.setUseCodeAsDefaultMessage(false);
        return new MessageResolver(source);
    }

    public static Locale currentLocale() {
        if (SERVLET_PRESENT) {
            Locale fromRequest = ServletRequestLocaleHelper.resolveCurrentRequestLocale();
            if (fromRequest != null) {
                return fromRequest;
            }
        }
        LocaleContext context = LocaleContextHolder.getLocaleContext();
        if (context != null && context.getLocale() != null) {
            return LocaleSupport.normalizeSupportedLocale(context.getLocale());
        }
        return LocaleSupport.getDefaultFallbackLocale();
    }

    public String get(String keyOrLiteral, Object... args) {
        return get(currentLocale(), keyOrLiteral, args);
    }

    public String get(Locale locale, String keyOrLiteral, Object... args) {
        if (keyOrLiteral == null) {
            return null;
        }
        Locale targetLocale = LocaleSupport.normalizeSupportedLocale(locale);
        String resolved = messageSource.getMessage(keyOrLiteral, args, null, targetLocale);
        if (resolved != null) {
            return resolved;
        }
        if (args != null && args.length > 0 && keyOrLiteral.contains("{0")) {
            try {
                return new MessageFormat(keyOrLiteral, targetLocale).format(args);
            } catch (IllegalArgumentException ignored) {
                return keyOrLiteral;
            }
        }
        return keyOrLiteral;
    }
}
