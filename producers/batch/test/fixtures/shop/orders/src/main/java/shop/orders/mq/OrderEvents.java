package shop.orders.mq;

import org.springframework.kafka.core.KafkaTemplate;
import org.apache.kafka.clients.producer.ProducerRecord;

public class OrderEvents {
    private final KafkaTemplate<String, String> kafka;

    OrderEvents(KafkaTemplate<String, String> kafka) {
        this.kafka = kafka;
    }

    public void placed(String id) {
        kafka.send("${orders.topic}", id);
    }

    public void audit(String id) {
        kafka.send(new ProducerRecord<>("orders.audit", id));
    }
}
