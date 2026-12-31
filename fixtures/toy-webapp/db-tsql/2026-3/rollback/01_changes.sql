-- toyapp, rollback of the release 2026-3: undoes its changes. A reading that includes it replays the undoing after the
-- release itself, so SCHEMA_PATTERNS must not match this directory.

alter table shipment drop tracking_code
go

alter table shipment add carrier varchar(30) null
go

exec sp_rename 'zone', 'region'
go

drop table legacy_notes
go
