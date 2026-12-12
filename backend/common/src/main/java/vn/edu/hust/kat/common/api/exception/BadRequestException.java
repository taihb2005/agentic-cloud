package vn.edu.hust.kat.common.api.exception;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ResponseStatus;

@ResponseStatus(HttpStatus.BAD_REQUEST)
public class BadRequestException extends LocalizedRuntimeException {
    public BadRequestException(String message) {
        super(message);
    }

    public BadRequestException(String messageOrKey, Object... args) {
        super(messageOrKey, args);
    }
}
