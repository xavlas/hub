-- toyapp, release 2026-3: two procedures and their grants in one file, with no go line at all.
-- The end of the file ends the last batch; the next procedure, and each grant, ends the one before.

create procedure ship_order @id varchar(20)
as
    declare @cmd varchar(255)
    select @cmd = 'update shipment set carrier_code = ''X'' where order_id = ''' + @id + ''''
    exec (@cmd)
    exec remotedb.dbo.audit_shipment @id
    exec otherserver.remotedb.dbo.audit_totals @id
    select note_text from legacy_notes

create procedure list_zones
as
    select region_id, label from zone
    exec ship_order 'none'

grant execute on ship_order to public
grant execute on list_zones to public
