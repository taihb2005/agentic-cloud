package vn.edu.hust.kat.agentservice.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
@Slf4j
public class ChatTitleService {
    private static final int MAX_AUTO_TITLE_LENGTH = 60;

    public String generateAutoTitle(String rawUserMessage) {
        if (rawUserMessage == null || rawUserMessage.isBlank()) {
            return "Untilted";
        }
        String singleLine = rawUserMessage.trim().replaceAll("\\s+", " ");
        if (singleLine.length() <= MAX_AUTO_TITLE_LENGTH) {
            return singleLine;
        }
        return singleLine.substring(0, MAX_AUTO_TITLE_LENGTH - 3) + "...";
    }
}
