package vn.edu.hust.kat.storageservice.dto.internal;

import vn.edu.hust.kat.storageservice.entity.FsNode;

import java.util.List;

public record PublicZipDownloadScope(
        FsNode sharedRoot,
        List<FsNode> targetNodes,
        String requestedArchiveName,
        String shareToken
) {
}
