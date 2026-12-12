package vn.edu.hust.kat.common.i18n;

import lombok.Getter;

import java.util.Locale;

public final class I18nMessages {

    @Getter
    private static volatile MessageResolver sharedResolver = MessageResolver.createDefault();

    private I18nMessages() {
    }

    public static void setSharedResolver(MessageResolver resolver) {
        if (resolver != null) {
            sharedResolver = resolver;
        }
    }

    public static String msg(String keyOrLiteral, Object... args) {
        return sharedResolver.get(keyOrLiteral, args);
    }

    public static String msg(Locale locale, String keyOrLiteral, Object... args) {
        return sharedResolver.get(locale, keyOrLiteral, args);
    }

    public static Locale currentLocale() {
        return MessageResolver.currentLocale();
    }

    public static String currentLanguage() {
        return LocaleSupport.toLanguageTag(MessageResolver.currentLocale());
    }
}
