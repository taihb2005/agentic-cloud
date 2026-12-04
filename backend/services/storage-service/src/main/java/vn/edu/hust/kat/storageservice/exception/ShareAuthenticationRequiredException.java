package vn.edu.hust.kat.storageservice.exception;

public class ShareAuthenticationRequiredException extends RuntimeException {
    public ShareAuthenticationRequiredException(String message) {
        super(message);
    }
}
