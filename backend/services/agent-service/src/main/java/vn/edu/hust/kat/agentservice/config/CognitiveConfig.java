package vn.edu.hust.kat.agentservice.config;

import dev.langchain4j.data.segment.TextSegment;
import dev.langchain4j.http.client.jdk.JdkHttpClient;
import dev.langchain4j.model.chat.ChatModel;
import dev.langchain4j.model.chat.StreamingChatModel;
import dev.langchain4j.model.chat.request.ResponseFormat;
import dev.langchain4j.model.embedding.EmbeddingModel;
import dev.langchain4j.model.openai.*;
import dev.langchain4j.service.AiServices;
import dev.langchain4j.service.tool.ToolProvider;
import dev.langchain4j.store.embedding.EmbeddingStore;
import dev.langchain4j.store.embedding.inmemory.InMemoryEmbeddingStore;
import dev.langchain4j.store.embedding.pgvector.DefaultMetadataStorageConfig;
import dev.langchain4j.store.embedding.pgvector.MetadataStorageConfig;
import dev.langchain4j.store.embedding.pgvector.MetadataStorageMode;
import dev.langchain4j.store.embedding.pgvector.PgVectorEmbeddingStore;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import vn.edu.hust.kat.agentservice.context.UserContextManager;
import vn.edu.hust.kat.agentservice.core.CloudChatModel;
import vn.edu.hust.kat.agentservice.core.DelegatedStreamingChatModel;
import vn.edu.hust.kat.agentservice.core.CloudAgent;
import vn.edu.hust.kat.agentservice.memory.DualLayerMemoryManager;
import vn.edu.hust.kat.agentservice.tools.ToolRegistry;

import javax.sql.DataSource;
import java.time.Duration;
import java.util.List;

@Configuration
@Slf4j
public class CognitiveConfig {

    @Value("${app.llm.openai.api-key:demo}")
    private String apiKey;

    @Value("${app.llm.openai.base-url:https://api.openai.com/v1}")
    private String baseUrl;

    @Value("${app.llm.openai.model-name:gpt-4o-mini}")
    private String modelName;

    @Value("${app.llm.openai.embedding-model:text-embedding-3-small}")
    private String embeddingModelName;

    @Value("${app.llm.openai.log-requests:false}")
    private boolean logLlmRequests;

    @Value("${app.llm.openai.log-responses:false}")
    private boolean logLlmResponses;

    @Bean
    @Primary
    public ChatModel ChatModel() {
        log.info("Initializing ChatModel with model: {}", modelName);
        return OpenAiResponsesChatModel.builder()
                .apiKey(apiKey)
                .baseUrl(baseUrl)
                .modelName(modelName)
                .reasoningEffort("medium")
                .httpClientBuilder(JdkHttpClient.builder()
                        .connectTimeout(Duration.ofSeconds(15))
                        .readTimeout(Duration.ofSeconds(120)))
                .logRequests(logLlmRequests)
                .logResponses(logLlmResponses)
                .build();
    }

    @Bean("intentRouterChatModel")
    public ChatModel intentRouterChatModel(
            IntentRouterConfig intentRouterConfig,
            UserContextManager userContextManager
    ) {
        log.info("Initializing IntentRouter ChatModel with model: {} (maxTokens={}, timeout={}s)",
                intentRouterConfig.getModelName(),
                intentRouterConfig.getMaxCompletionTokens(),
                intentRouterConfig.getTimeoutSeconds());

        OpenAiChatModel.OpenAiChatModelBuilder builder = OpenAiChatModel.builder()
                .apiKey(apiKey)
                .baseUrl(baseUrl)
                .modelName(intentRouterConfig.getModelName())
                .maxCompletionTokens(intentRouterConfig.getMaxCompletionTokens())
                .maxRetries(intentRouterConfig.getMaxRetries())
                .httpClientBuilder(JdkHttpClient.builder()
                        .connectTimeout(Duration.ofSeconds(5))
                        .readTimeout(Duration.ofSeconds(Math.max(1, intentRouterConfig.getTimeoutSeconds()))))
                .logRequests(intentRouterConfig.isLogRequests())
                .logResponses(intentRouterConfig.isLogResponses());

        if (intentRouterConfig.getTemperature() != null) {
            builder.temperature(intentRouterConfig.getTemperature());
        }
        if (intentRouterConfig.isJsonMode()) {
            builder.responseFormat(ResponseFormat.JSON);
        }

        return new CloudChatModel(builder.build(), userContextManager);
    }

    @Bean
    public StreamingChatModel streamingChatModel() {
        log.info("Initializing StreamingChatModel with model: {}", modelName);
        return OpenAiResponsesStreamingChatModel.builder()
                .apiKey(apiKey)
                .baseUrl(baseUrl)
                .modelName(modelName)
                .reasoningEffort("medium")
                .httpClientBuilder(JdkHttpClient.builder()
                        .connectTimeout(Duration.ofSeconds(15))
                        .readTimeout(Duration.ofSeconds(120)))
                .logRequests(logLlmRequests)
                .logResponses(logLlmResponses)
                .build();
    }

    @Bean
    public EmbeddingModel embeddingModel() {
        log.info("Initializing EmbeddingModel with model: {}", embeddingModelName);
        return OpenAiEmbeddingModel.builder()
                .apiKey(apiKey)
                .baseUrl(baseUrl)
                .modelName(embeddingModelName)
                .timeout(Duration.ofSeconds(30))
                .build();
    }

    @Bean
    public EmbeddingStore<TextSegment> embeddingStore(
            DataSource dataSource,
            PgVectorProperties pgVectorProperties
    ) {
        if (pgVectorProperties.isEnabled()) {
            log.info("Initializing PgVectorEmbeddingStore (table={}, dimension={})...",
                    pgVectorProperties.getTable(), pgVectorProperties.getDimension());
            try {
                MetadataStorageConfig metadataConfig = DefaultMetadataStorageConfig.builder()
                        .storageMode(MetadataStorageMode.COMBINED_JSONB)
                        .columnDefinitions(List.of("metadata JSONB NULL"))
                        .indexes(List.of("metadata"))
                        .indexType("GIN")
                        .build();

                return PgVectorEmbeddingStore.datasourceBuilder()
                        .datasource(dataSource)
                        .table(pgVectorProperties.getTable())
                        .dimension(pgVectorProperties.getDimension())
                        .useIndex(pgVectorProperties.isUseIndex())
                        .indexListSize(pgVectorProperties.getIndexListSize())
                        .createTable(pgVectorProperties.isCreateTable())
                        .dropTableFirst(pgVectorProperties.isDropTableFirst())
                        .metadataStorageConfig(metadataConfig)
                        .build();
            } catch (Exception e) {
                log.warn("Failed to initialize PgVectorEmbeddingStore, falling back to InMemory: {}", e.getMessage(), e);
                return new InMemoryEmbeddingStore<>();
            }
        }
        log.info("Using InMemoryEmbeddingStore (app.agent.pgvector.enabled=false)");
        return new InMemoryEmbeddingStore<>();
    }

    @Bean
    public ToolProvider toolProvider(ToolRegistry toolRegistry) {
        log.info("Initializing SecurityContext-aware ToolProvider from ToolRegistry beans");
        return toolRegistry.getToolProvider();
    }

    @Bean
    public CloudAgent cloudAgent(
            DualLayerMemoryManager memoryManager,
            ToolProvider toolProvider,
            UserContextManager userContextManager
    ) {
        log.info("Building LangChain4j CloudAgent with cancellable models and ToolProvider");
        ChatModel cancellableChatModel = new CloudChatModel(ChatModel(), userContextManager);
        StreamingChatModel cancellableStreamingModel = new DelegatedStreamingChatModel(
                streamingChatModel(),
                userContextManager
        );
        return AiServices.builder(CloudAgent.class)
                .chatModel(cancellableChatModel)
                .streamingChatModel(cancellableStreamingModel)
                .chatMemoryProvider(memoryManager.getChatMemoryProvider())
                .retrievalAugmentor(memoryManager.getUserScopedRetrievalAugmentor())
                .toolProvider(toolProvider)
                .build();
    }
}
