package vn.edu.hust.kat.buildlogic;

import org.gradle.api.Plugin;
import org.gradle.api.Project;
import org.gradle.api.artifacts.Configuration;
import org.gradle.api.artifacts.Dependency;
import org.gradle.api.artifacts.VersionCatalog;
import org.gradle.api.artifacts.VersionCatalogsExtension;
import org.gradle.api.tasks.Copy;
import org.gradle.api.tasks.JavaExec;
import org.gradle.api.tasks.TaskProvider;

public class VisualizationConventionsPlugin implements Plugin<Project> {
    private static final String OTEL_BOM_COORDINATE =
            "io.opentelemetry:opentelemetry-bom";
    private static final String OTEL_API_COORDINATE =
            "io.opentelemetry:opentelemetry-api";
    private static final String OTEL_AGENT_COORDINATE =
            "io.opentelemetry.javaagent:opentelemetry-javaagent";
    private static final String ECS_ENCODER_COORDINATE =
            "co.elastic.logging:logback-ecs-encoder";

    @Override
    public void apply(Project project) {
        project.getPluginManager().apply(JavaConventionsPlugin.class);

        // ── resolve version catalog ────────────────────────────────────
        VersionCatalogsExtension catalogs = project.getExtensions().getByType(VersionCatalogsExtension.class);
        VersionCatalog libs = catalogs.named("libs");

        String otelVersion = libs.findVersion("opentelemetry")
                .orElseThrow(() -> new IllegalStateException("Version 'opentelemetry' not found in catalog"))
                .getRequiredVersion();

        String javaAgentVersion = libs.findVersion("javaagent")
                .orElseThrow(() -> new IllegalStateException("Version 'javaagent' not found in catalog"))
                .getRequiredVersion();

        String logbackVersion = libs.findVersion("elastic")
                .orElseThrow(() -> new IllegalStateException("Version 'elastic' not found in catalog"))
                .getRequiredVersion();

        Configuration otelAgent = project.getConfigurations().create("otelAgent", config -> {
            config.setCanBeConsumed(false);
            config.setCanBeResolved(true);
        });
        project.getDependencies().add("otelAgent", OTEL_AGENT_COORDINATE + ":" + javaAgentVersion);

        project.getPlugins().withId("java", plugin -> {
            Dependency otelBom = project.getDependencies()
                    .platform(OTEL_BOM_COORDINATE + ":" + otelVersion);

            project.getDependencies().add("implementation", otelBom);
            project.getDependencies().add("implementation", OTEL_API_COORDINATE);
            project.getDependencies().add("implementation", ECS_ENCODER_COORDINATE + ":" + logbackVersion);
        });

        project.getTasks().withType(JavaExec.class)
                .matching(task -> "bootRun".equals(task.getName()))
                .configureEach(task -> task.doFirst(t -> {
                    String envEndpoint = System.getenv("OTEL_EXPORTER_OTLP_ENDPOINT");

                    task.jvmArgs(
                            "-javaagent:" + otelAgent.getSingleFile().getAbsolutePath(),
                            "-Dotel.service.name=" + project.getName(),
                            "-Dotel.instrumentation.common.logging.trace-id=trace.id",
                            "-Dotel.instrumentation.common.logging.span-id=span.id",
                            "-Dotel.instrumentation.common.logging.trace-flags=trace.flags",
                            "-Dotel.logs.exporter=none"
                    );

                    if (envEndpoint != null && !envEndpoint.isBlank()) {
                        task.jvmArgs(
                                "-Dotel.exporter.otlp.protocol=http/protobuf",
                                "-Dotel.exporter.otlp.endpoint=" + envEndpoint
                        );
                    } else {
                        task.jvmArgs(
                                "-Dotel.traces.exporter=none",
                                "-Dotel.metrics.exporter=none"
                        );
                    }
                }));

        TaskProvider<Copy> copyOtelAgent = project.getTasks().register(
                "copyOtelAgent",
                Copy.class,
                task -> {
                    task.from(otelAgent);
                    task.into(project.getLayout().getBuildDirectory().dir("agent"));
                    task.rename(fileName -> "opentelemetry-javaagent.jar");
                }
        );

        project.getTasks().matching(task -> "assemble".equals(task.getName()))
                .configureEach(task -> task.dependsOn(copyOtelAgent));

        project.getTasks().matching(task -> "bootJar".equals(task.getName()))
                .configureEach(task -> task.finalizedBy(copyOtelAgent));
    }
}