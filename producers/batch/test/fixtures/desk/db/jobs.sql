-- INSERT INTO JOB VALUES ('OLD_JOB', 'Commented out', '${BIN_DIR}/old.sh');
INSERT INTO JOB (JOB_ID, JOB_LABEL, JOB_COMMAND) VALUES (
'BILLING_CLOSE', 'Billing: close the month (all shops), it''s final', '${BIN_DIR}/billing_close.sh');
insert into shop.job values ('ORDER_EXPORT', 'Orders: export', '${BIN_DIR}/OrderExport.exe');
INSERT INTO JOB VALUES ('STOCK_COUNT', 'Stock: count', '${BIN_DIR}/stock_count.sh');
INSERT INTO JOB VALUES ('LOST', 'A script nobody kept', '${BIN_DIR}/lost.sh');
INSERT INTO JOB VALUES ('REPORT', 'A script with SQL only', '${BIN_DIR}/report.sh');
INSERT INTO JOB VALUES ('RIGHT_ONLY', 'A right, not a job', NULL);
INSERT INTO JOB VALUES ('NO_COMMAND', 'Requested, without a command', 'NULL');
