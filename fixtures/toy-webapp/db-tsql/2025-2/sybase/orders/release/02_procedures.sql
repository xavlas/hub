-- toyapp, release 2025-2: a new version of the body of get_order, and the stub redelivered to run it.

create procedure get_order_003 @id varchar(20)
as
    select o.order_id, o.amount, o.delivery_note, c.name
    from orders o
    join customer c on c.customer_id = o.customer_id
    where o.order_id = @id
go

if exists (select 1 from sysobjects where name = 'get_order' and type = 'P')
    drop procedure get_order
go

create procedure get_order @id varchar(20)
as
    declare @r int
    execute @r = dbo.get_order_003 @id
    return @r
go
