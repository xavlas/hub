#!/bin/sh
# exports the orders
java -cp lib/* shop.orders.OrdersApplication --export
java -jar shop-tools.jar
