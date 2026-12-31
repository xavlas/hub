-- toyapp, initial DDL of the orders base: the create table of the tables the dated releases never create.
-- The directory has no date: it sorts after every release by name, so SCHEMA_PATTERNS names it first
-- (the release 2026-3 alters the shipment table created here).

create table region (
    region_id  varchar(10)  not null,
    label      varchar(60)  not null,
    constraint pk_region primary key (region_id)
)
go

create table shipment (
    shipment_id  varchar(20)  not null,
    order_id     varchar(20)  not null,
    region_id    varchar(10)  null,
    carrier      varchar(30)  null,
    constraint pk_shipment primary key (shipment_id)
)
go

create index ix_region_label on region (label)
go
