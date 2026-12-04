package vn.edu.hust.kat.storageservice.exception;

public class TooManyConcurrentDownloadsException extends RuntimeException {
    public TooManyConcurrentDownloadsException(String message) {
        super(message);
    }
}
