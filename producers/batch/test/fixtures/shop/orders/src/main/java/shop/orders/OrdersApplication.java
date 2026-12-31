package shop.orders;

import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.scheduling.annotation.Scheduled;

public class OrdersApplication {
    public static void main(String[] args) {
        System.out.println("start");
    }

    @Bean
    CommandLineRunner seed() {
        return args -> {};
    }

    @Scheduled(cron = "${orders.purge.cron}")
    public void purge() {
    }

    @Scheduled(fixedRate = 5000)
    public void heartbeat() {
    }
}
