package vn.edu.hust.kat.agentservice.config;

import lombok.Getter;
import lombok.Setter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;

@Configuration
@ConfigurationProperties(prefix = "app.agent.intent-router")
@Getter
@Setter
public class IntentRouterConfig {

    @Value("${app.intent-router.enabled:true}")
    private boolean enabled;

    @Value("${app.intent-router.model-name:gpt-4o-mini}")
    private String modelName;

    @Value("${app.intent-router.temperature:0.0}")
    private Double temperature;

    @Value("${app.intent-router.max-completion-tokens:180}")
    private Integer maxCompletionTokens;

    @Value("${app.intent-router.timeout-seconds:10}")
    private int timeoutSeconds;

    @Value("${app.intent-router.max-retries:1}")
    private int maxRetries;

    @Value("${app.intent-router.json-mode:true}")
    private boolean jsonMode;

    @Value("${app.intent-router.fail-open:true}")
    private boolean failOpen;

    @Value("${app.intent-router.history-turns:2}")
    private int historyTurns;

    @Value("${app.intent-router.history-max-chars-per-message:200}")
    private int historyMaxCharsPerMessage;

    @Value("${app.intent-router.min-reject-confidence:0.75}")
    private double minRejectConfidence;

    @Value("${app.intent-router.log-requests:false}")
    private boolean logRequests;

    @Value("${app.intent-router.log-responses:false}")
    private boolean logResponses;

    @Value("${app.intent-router.prompt-location:classpath:prompts/intent-router-prompt.txt}")
    private String promptLocation;
}