package vn.edu.hust.kat.common.api.exception;

import vn.edu.hust.kat.common.i18n.I18nMessages;

import java.util.Locale;

/**
 * Base exception supporting i18n message keys with optional format arguments while staying
 * compatible with literal messages.
 */
public abstract class LocalizedRuntimeException extends RuntimeException {

    private final Object[] args;

    protected LocalizedRuntimeException(String messageOrKey, Object... args) {
        super(messageOrKey);
        this.args = (args != null && args.length > 0) ? args : null;
    }

    public Object[] getArgs() {
        return args;
    }

    public String resolveLocalizedMessage() {
        return I18nMessages.msg(getMessage(), args);
    }

    public String resolveLocalizedMessage(Locale locale) {
        return I18nMessages.msg(locale, getMessage(), args);
    }
}
