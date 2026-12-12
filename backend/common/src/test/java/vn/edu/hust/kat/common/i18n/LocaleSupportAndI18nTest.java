package vn.edu.hust.kat.common.i18n;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.Locale;

import static org.junit.jupiter.api.Assertions.assertEquals;

class LocaleSupportAndI18nTest {

    @AfterEach
    void cleanup() {
        RequestContextHolder.resetRequestAttributes();
    }

    @Test
    void resolveLocale_CloudflareCountryTakesPrecedenceOverAcceptLanguage() {
        assertEquals(
                LocaleSupport.VI,
                LocaleSupport.resolveLocale(null, null, "VN", "America/New_York", "en-US,en;q=0.9", null)
        );
        assertEquals(
                LocaleSupport.EN,
                LocaleSupport.resolveLocale(null, null, "US", "Asia/Ho_Chi_Minh", "vi-VN,vi;q=0.9", null)
        );
        assertEquals(
                LocaleSupport.EN,
                LocaleSupport.resolveLocale(null, null, "SG", null, "vi", null)
        );
    }

    @Test
    void resolveLocale_IgnoresTorAndUnknownCountryCodesAndFallsBackToTimezone() {
        assertEquals(
                LocaleSupport.EN,
                LocaleSupport.resolveLocale(null, null, "XX", "America/New_York", "vi-VN", null)
        );
        assertEquals(
                LocaleSupport.VI,
                LocaleSupport.resolveLocale(null, null, "T1", "Asia/Ho_Chi_Minh", "en-US", null)
        );
    }

    @Test
    void resolveLocale_UsesTimezoneWhenNoCountryHeader() {
        assertEquals(
                LocaleSupport.VI,
                LocaleSupport.resolveLocale(null, null, null, "Asia/Saigon", "en-US", null)
        );
        assertEquals(
                LocaleSupport.EN,
                LocaleSupport.resolveLocale(null, null, null, "Asia/Singapore", "vi-VN", null)
        );
    }

    @Test
    void resolveLocale_UsesAcceptLanguageWhenNoCountryOrTimezone() {
        assertEquals(
                LocaleSupport.VI,
                LocaleSupport.resolveLocale(null, null, null, null, "en-VN,en;q=0.9", null)
        );
        assertEquals(
                LocaleSupport.VI,
                LocaleSupport.resolveLocale(null, null, null, null, "vi-VN,vi;q=0.9", null)
        );
        assertEquals(
                LocaleSupport.EN,
                LocaleSupport.resolveLocale(null, null, null, null, "ja-JP,en;q=0.8", null)
        );
    }

    @Test
    void resolveLocale_ExplicitParamOrHeaderOverridesGeoIp() {
        assertEquals(
                LocaleSupport.EN,
                LocaleSupport.resolveLocale("en", null, "VN", "Asia/Ho_Chi_Minh", "vi-VN", null)
        );
        assertEquals(
                LocaleSupport.VI,
                LocaleSupport.resolveLocale(null, "vi", "US", "America/New_York", "en-US", null)
        );
    }

    @Test
    void messageResolver_ResolvesCommonMessagesForRequestRegion() {
        MockHttpServletRequest vnReq = new MockHttpServletRequest();
        vnReq.addHeader("CF-IPCountry", "VN");
        vnReq.addHeader("Accept-Language", "en-US");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(vnReq));
        assertEquals("Thành công", I18nMessages.msg("common.success"));

        MockHttpServletRequest usReq = new MockHttpServletRequest();
        usReq.addHeader("CF-IPCountry", "US");
        usReq.addHeader("Accept-Language", "vi-VN");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(usReq));
        assertEquals("Success", I18nMessages.msg("common.success"));
        assertEquals("en", I18nMessages.currentLanguage());
        assertEquals("User not found with id: '42'", I18nMessages.msg(Locale.ENGLISH, "error.resource_not_found_by_field", "User", "id", 42));
    }
}
