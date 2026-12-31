-- Second schema of toyapp (Oracle), owner AUDIT, read by producers/database with
-- SCHEMA_DIR=db-audit SCHEMA_OWNER=AUDIT DATABASE_GRAPH=database/toyapp-audit.
-- ORDER_AUDIT is the table OrderDao.audit writes to; the first schema (db/schema.sql) does not define it.

CREATE TABLE ORDER_AUDIT (
  AUDIT_ID  NUMBER(12) NOT NULL,
  ORDER_ID  VARCHAR2(20) NOT NULL,
  AT        DATE NOT NULL,
  CONSTRAINT PK_ORDER_AUDIT PRIMARY KEY (AUDIT_ID)
);

CREATE SEQUENCE SEQ_AUDIT START WITH 1 INCREMENT BY 1;
