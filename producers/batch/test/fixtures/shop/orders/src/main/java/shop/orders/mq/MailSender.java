package shop.orders.mq;

import org.springframework.amqp.rabbit.core.RabbitTemplate;
import shop.orders.config.Queues;

public class MailSender {
    private final RabbitTemplate rabbitTemplate;

    public MailSender(RabbitTemplate rabbitTemplate) {
        this.rabbitTemplate = rabbitTemplate;
    }

    public void send(String body) {
        // a comment with convertAndSend("ignored", x) must not count
        this.rabbitTemplate.convertAndSend(Queues.EMAIL, body);
    }

    public void sendTo(String queue, String body) {
        rabbitTemplate.convertAndSend(queue, body);
    }
}
