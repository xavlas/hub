-- toyapp, release 2025-1: procedures, one per batch, ended by go (no "/" and no SQL*Plus).

-- A stub: it relays to a versioned body by a direct execute.
create procedure get_order @id varchar(20)
as
    declare @r int
    execute @r = get_order_002 @id
    return @r
go

-- The versioned body of the stub above.
create procedure get_order_002 @id varchar(20)
as
    select o.order_id, o.amount, c.name
    from orders o, customer c
    where o.order_id = @id
      and c.customer_id = o.customer_id
go

-- A second stub on the same body, never redelivered: it keeps running the version 002.
create procedure get_order_summary @id varchar(20)
as
    declare @r int
    execute @r = dbo.get_order_002 @id
    return @r
go

-- A stub that runs a procedure whose name it reads from a table: the callee is held in a variable.
create procedure get_customer @id varchar(20)
as
    declare @p varchar(60), @r int
    select @p = proc_name from proc_map where code = 'CUSTOMER'
    exec @r = @p @id
    return @r
go

-- A stub whose body is delivered by no release.
create procedure get_invoice @id varchar(20)
as
    declare @r int
    exec @r = get_invoice_007 @id
    return @r
go

-- A temp table is local to the procedure: it is no object of the schema.
create procedure refresh_totals @order_id varchar(20)
as
    create table #totals (order_id varchar(20), total numeric(12,2))
    insert into #totals select order_id, sum(amount) from orders group by order_id
    update orders set amount = t.total from orders o, #totals t where o.order_id = t.order_id
    exec sp_recompile 'orders'
    drop table #totals
go
