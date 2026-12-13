package vn.edu.hust.kat.agentservice.config;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;

@Configuration
@ConfigurationProperties(prefix = "app.agent.memory")
@Getter
@Setter
public class AgentMemoryProperties {

    private int maxMessages;
    private long sessionTtlMinutes;
    private double minScore;
    private int ragMaxResults;
}
