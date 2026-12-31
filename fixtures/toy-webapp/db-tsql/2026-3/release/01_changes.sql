-- toyapp, release 2026-3: changes replayed after the initial DDL and the releases of 2025.

alter table shipment add tracking_code varchar(40) null
go

-- legacy_notes was loaded from a dump: it is altered here and created by no script of the base.
alter table legacy_notes add note_text varchar(255) null, noted_on datetime null
go

alter table legacy_notes modify note_text varchar(500) null
go

-- sp_rename with literal arguments: a table, then a column of another table.
exec sp_rename 'region', 'zone'
go

exec sp_rename 'shipment.carrier', 'carrier_code', 'COLUMN'
go
