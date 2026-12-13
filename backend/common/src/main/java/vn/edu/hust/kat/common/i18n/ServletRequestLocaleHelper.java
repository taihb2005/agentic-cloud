package vn.edu.hust.kat.common.i18n;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.Locale;

/**
 * Isolated helper referencing Servlet API so non-Servlet modules never load HttpServletRequest.
 */
final class ServletRequestLocaleHelper {

    private ServletRequestLocaleHelper() {
    }

    static Locale resolveCurrentRequestLocale() {
        RequestAttributes attrs = RequestContextHolder.getRequestAttributes();
        if (attrs instanceof ServletRequestAttributes servletAttrs) {
            return resolveFromRequest(servletAttrs.getRequest());
        }
        return null;
    }

    static Locale resolveFromRequest(HttpServletRequest request) {
        // Fallback Locale
        if (request == null) {
            return LocaleSupport.getDefaultFallbackLocale();
        }
        return LocaleSupport.resolveLocale(
                request.getParameter("lang"),
                request.getHeader("X-Language"),
                LocaleSupport.extractFirstCountryHeader(request::getHeader),
                request.getHeader("X-Timezone"),
                request.getHeader("Accept-Language"),
                null
        );
    }
}
