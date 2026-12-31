-- toyapp, release 2025-1: the first delivery of the orders base (T-SQL, Sybase ASE style).
-- No consolidated DDL exists: this script and the ones of the next releases are the only source of the tables.

create table orders (
    order_id     varchar(20)   not null,
    customer_id  varchar(20)   not null,
    amount       numeric(12,2) not null,
    status       varchar(10)   not null,
    legacy_flag  char(1)       null,
    constraint pk_orders primary key (order_id)
)
go

create table customer (
    customer_id  varchar(20)   not null,
    name         varchar(100)  not null,
    constraint pk_customer primary key clustered (customer_id)
)
go

create index ix_orders_customer on orders (customer_id)
go

create view v_open_orders as
select order_id, customer_id, amount
from orders
where status = 'OPEN'
go

-- Parameter data: counted and skipped, the table it fills is not defined by any release.
insert into param (code, label) values ('A', 'first')
go
insert into param (code, label) values ('B', 'second')
go
