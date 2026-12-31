package shop.repository;

import java.util.List;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.CrudRepository;
import shop.entity.Order;

public interface OrderRepository extends CrudRepository<Order, String> {

    List<Order> findByAccountId(String accountId);

    @Query("select o from Order o where o.status = ?1")
    List<Order> withStatus(String status);

    @Query(value = "SELECT * FROM orders WHERE status = 'OPEN'", nativeQuery = true)
    List<Order> open();
}
