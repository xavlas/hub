-- toyapp, release 2025-2: incremental changes, replayed after release 2025-1.

alter table orders add delivery_note varchar(200) null, shipped_on datetime null
go

alter table orders drop legacy_flag
go

alter table orders modify status varchar(20) not null
go

alter table orders add constraint fk_orders_customer foreign key (customer_id) references customer (customer_id)
go

alter table customer add credit_limit numeric(10,0) null
go

-- An idempotent delivery: the DDL sits inside a conditional block.
if not exists (select 1 from syscolumns where id = object_id('customer') and name = 'email')
begin
    alter table customer add email varchar(100) null
end
go

create table [dbo].[audit_log] (
    [id]      int identity not null,
    [message] varchar(255) null,
    [logged_at] datetime default getdate() not null,
    constraint pk_audit_log primary key ([id])
)
go

create index ix_orders_status on orders (status desc)
go

update customer set credit_limit = 0 where credit_limit is null
go
insert into param (code, label) values ('C', 'third')
go
