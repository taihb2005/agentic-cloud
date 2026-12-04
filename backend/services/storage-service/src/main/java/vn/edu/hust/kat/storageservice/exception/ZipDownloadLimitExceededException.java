package vn.edu.hust.kat.storageservice.exception;

public class ZipDownloadLimitExceededException extends RuntimeException {
    public ZipDownloadLimitExceededException(String message) {
        super(message);
    }
}
