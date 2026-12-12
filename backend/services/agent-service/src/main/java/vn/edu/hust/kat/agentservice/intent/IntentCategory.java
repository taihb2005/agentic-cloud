package vn.edu.hust.kat.agentservice.intent;

public enum IntentCategory {
    STORAGE_READ,
    STORAGE_WRITE,
    STORAGE_SENSITIVE,
    MEMORY_PREFERENCE,
    CONVERSATION_FOLLOWUP,
    GREETING_OR_HELP,
    OUT_OF_SCOPE,
    SECURITY_VIOLATION,
    BYPASSED,
    FALLBACK
}
