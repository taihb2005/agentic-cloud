package vn.edu.hust.kat.common.api.exception;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ResponseStatus;

@ResponseStatus(HttpStatus.NOT_FOUND)
public class ResourceNotFoundException extends LocalizedRuntimeException {
    public ResourceNotFoundException(String message) {
        super(message);
    }

    public ResourceNotFoundException(String messageOrKey, Object... args) {
        super(messageOrKey, args);
    }

    public ResourceNotFoundException(String resource, String field, Object value) {
        super("error.resource_not_found_by_field", resource, field, value);
    }
}
