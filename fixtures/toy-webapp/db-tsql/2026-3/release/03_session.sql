-- toyapp, release 2026-3: statements of a delivery that carry session state or flow, counted and not read.

setuser 'dbo'
go
use orders_db
go
set nocount on
go
print 'release 2026-3'
go
declare c_orders cursor for select order_id from orders
open c_orders
fetch c_orders
close c_orders
deallocate c_orders
go
truncate table audit_log
go
if exists (select 1 from sysobjects where name = 'old_proc' and type = 'P')
    drop procedure old_proc
go
revoke execute on list_zones from public
go
raiserror 20001 'release done'
go
