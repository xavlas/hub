package shop.mailer;

import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.jms.annotation.JmsListener;
import org.springframework.jms.core.JmsTemplate;

public class MailListener {
    static final String INVOICES = "invoices";
    private JmsTemplate jmsTemplate;

    @RabbitListener(queues = "email")
    public void onMail(String body) {
    }

    @KafkaListener(topics = {"orders.placed", "orders.audit"}, groupId = "mailer")
    public void onOrder(String id) {
    }

    @KafkaListener(topicPattern = "orders\\..*")
    public void onAny(String id) {
    }

    @JmsListener(destination = INVOICES)
    public void onInvoice(String id) {
        jmsTemplate.convertAndSend("invoices.done", id);
        jmsTemplate.convertAndSend(id);
    }
}
