package vn.edu.hust.kat.agentservice.intent;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.ToString;

@Getter
@Builder
@AllArgsConstructor
@ToString
public class IntentDecision {

    private final RoutingAction action;
    private final IntentCategory category;
    private final double confidence;
    private final String reason;
    private final String planSummary;
    private final String directReply;
    private final Integer inputTokens;
    private final Integer outputTokens;

    public boolean shouldRouteToAgent() {
        return action == RoutingAction.ROUTE_TO_AGENT;
    }

    public static IntentDecision bypassed(String reason) {
        return IntentDecision.builder()
                .action(RoutingAction.ROUTE_TO_AGENT)
                .category(IntentCategory.BYPASSED)
                .confidence(1.0)
                .reason(reason)
                .build();
    }

    public static IntentDecision fallbackAllow(String reason) {
        return IntentDecision.builder()
                .action(RoutingAction.ROUTE_TO_AGENT)
                .category(IntentCategory.FALLBACK)
                .confidence(0.0)
                .reason(reason)
                .build();
    }

    public static IntentDecision fallbackReject(String reason, String directReply) {
        return IntentDecision.builder()
                .action(RoutingAction.REJECT)
                .category(IntentCategory.FALLBACK)
                .confidence(1.0)
                .reason(reason)
                .directReply(directReply)
                .build();
    }
}
