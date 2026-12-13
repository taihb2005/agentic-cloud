package vn.edu.hust.kat.common.i18n;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/*
* Class that unified supported language, config in map SUPPORTED_LOCALES
*/
public final class LocaleSupport {

    public static final Locale VI = Locale.forLanguageTag("vi");
    public static final Locale EN = Locale.ENGLISH;

    public static final Map<String, Locale> SUPPORTED_LOCALES = Map.of(
            "vi", VI,
            "en", EN
    );

    private static final Map<String, Locale> COUNTRY_LOCALES = Map.of(
            "VN", VI
    );

    public static final List<String> COUNTRY_HEADERS = List.of(
            "CF-IPCountry",
            "X-Country-Code",
            "CloudFront-Viewer-Country",
            "X-Vercel-IP-Country"
    );

    public static final Set<String> VIETNAM_TIMEZONES = Set.of(
            "asia/ho_chi_minh",
            "asia/saigon",
            "asia/hanoi"
    );

    private static final Set<String> IGNORED_COUNTRY_CODES = Set.of("XX", "T1", "UNKNOWN");

    private static final Pattern NON_BLANK_PATTERN = Pattern.compile("^\\s*(\\S(?:.*\\S)?)\\s*$");
    private static final Pattern COUNTRY_CODE_PATTERN = Pattern.compile("^\\s*([a-zA-Z]{2})\\s*$");
    private static final Pattern LOCALE_PATTERN = Pattern.compile("^\\s*([a-zA-Z]{2,3})(?:[-_][a-zA-Z0-9]+)*\\s*$");
    private static final Pattern ACCEPT_LANG_FALLBACK_PATTERN = Pattern.compile("([a-zA-Z]{2,3})(?:[-_]([a-zA-Z]{2}))?");

    private LocaleSupport() {
    }

    public static String extractFirstCountryHeader(Function<String, String> headerLookup) {
        return Optional.ofNullable(headerLookup)
                .flatMap(lookup -> COUNTRY_HEADERS.stream()
                        .map(lookup)
                        .map(LocaleSupport::normalizeCountryCode)
                        .filter(Objects::nonNull)
                        .findFirst())
                .orElse(null);
    }

    public static Locale resolveLocale(
            String langParam,
            String explicitLangHeader,
            String countryCode,
            String timezone,
            String acceptLanguageHeader,
            Locale defaultFallback
    ) {
        return Stream.<Supplier<Locale>>of(
                        () -> ofString(langParam),
                        () -> ofString(explicitLangHeader),
                        () -> resolveFromCountry(countryCode),
                        () -> resolveFromTimezone(timezone),
                        () -> parseAcceptLanguage(acceptLanguageHeader)
                )
                .map(Supplier::get)
                .filter(Objects::nonNull)
                .findFirst()
                .orElseGet(() -> normalizeSupportedLocale(defaultFallback));
    }

    public static Locale getDefaultFallbackLocale() {
        return Optional.ofNullable(ofString(System.getenv("APP_DEFAULT_LOCALE")))
                .orElse(VI);
    }

    public static Locale normalizeSupportedLocale(Locale locale) {
        return Optional.ofNullable(locale)
                .map(loc -> Stream.of(
                                COUNTRY_LOCALES.get(loc.getCountry().toUpperCase(Locale.ROOT)),
                                SUPPORTED_LOCALES.get(loc.getLanguage().toLowerCase(Locale.ROOT))
                        )
                        .filter(Objects::nonNull)
                        .findFirst()
                        .orElse(EN))
                .orElseGet(LocaleSupport::getDefaultFallbackLocale);
    }

    public static String toLanguageTag(Locale locale) {
        return normalizeSupportedLocale(locale).getLanguage();
    }

    public static Locale ofString(String locale) {
        return Optional.ofNullable(locale)
                .map(LOCALE_PATTERN::matcher)
                .filter(Matcher::matches)
                .map(m -> SUPPORTED_LOCALES.get(m.group(1).toLowerCase(Locale.ROOT)))
                .orElse(null);
    }

    private static Locale resolveFromCountry(String countryCode) {
        return Optional.ofNullable(normalizeCountryCode(countryCode))
                .map(code -> COUNTRY_LOCALES.getOrDefault(code, EN))
                .orElse(null);
    }

    private static Locale resolveFromTimezone(String timezone) {
        return extractTrimmed(timezone)
                .map(tz -> VIETNAM_TIMEZONES.contains(tz.toLowerCase(Locale.ROOT)) ? VI : EN)
                .orElse(null);
    }

    private static String normalizeCountryCode(String code) {
        return Optional.ofNullable(code)
                .map(COUNTRY_CODE_PATTERN::matcher)
                .filter(Matcher::matches)
                .map(m -> m.group(1).toUpperCase(Locale.ROOT))
                .filter(normalized -> !IGNORED_COUNTRY_CODES.contains(normalized))
                .orElse(null);
    }

    private static Locale parseAcceptLanguage(String header) {
        return extractTrimmed(header)
                .filter(h -> !"*".equals(h))
                .map(LocaleSupport::parseLanguageRanges)
                .orElse(null);
    }

    // Class helper dịch những ngôn ngữ được hỗ trợ trong header, ví dụ vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7 để chọn đúng
    private static Locale parseLanguageRanges(String header) {
        try {
            return Locale.LanguageRange.parse(header).stream()
                    .map(Locale.LanguageRange::getRange)
                    .filter(tag -> !"*".equals(tag))
                    .map(Locale::forLanguageTag)
                    .map(LocaleSupport::normalizeSupportedLocale)
                    .findFirst()
                    .orElse(null);
        } catch (IllegalArgumentException ignored) {
            Matcher matcher = ACCEPT_LANG_FALLBACK_PATTERN.matcher(header);
            if (!matcher.find()) {
                return EN;
            }
            Locale byLang = SUPPORTED_LOCALES.get(matcher.group(1).toLowerCase(Locale.ROOT));
            if (byLang != null) {
                return byLang;
            }
            return Optional.ofNullable(matcher.group(2))
                    .map(region -> COUNTRY_LOCALES.get(region.toUpperCase(Locale.ROOT)))
                    .orElse(EN);
        }
    }

    private static Optional<String> extractTrimmed(String input) {
        return Optional.ofNullable(input)
                .map(NON_BLANK_PATTERN::matcher)
                .filter(Matcher::matches)
                .map(m -> m.group(1));
    }
}