package vn.edu.hust.kat.common.logging;

import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnClass;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Bean;

/**
 * Auto-configuration registering ECS request correlation and ApiResponse outcome logging for Servlet services.
 */
@AutoConfiguration
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@ConditionalOnClass(name = "org.springframework.web.servlet.DispatcherServlet")
public class CommonLoggingAutoConfiguration {

    @Bean
    @ConditionalOnMissingBean
    public ServletEcsLoggingFilter servletEcsLoggingFilter() {
        return new ServletEcsLoggingFilter();
    }

    @Bean
    @ConditionalOnMissingBean
    public ApiResponseLoggingAdvice apiResponseLoggingAdvice() {
        return new ApiResponseLoggingAdvice();
    }
}
