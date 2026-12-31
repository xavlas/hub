package shop.orders.config;

import org.springframework.amqp.core.Queue;
import org.springframework.context.annotation.Bean;

public class Queues {
    public static final String EMAIL = "email";

    @Bean
    public Queue emailQueue() {
        return new Queue(EMAIL);
    }
}
