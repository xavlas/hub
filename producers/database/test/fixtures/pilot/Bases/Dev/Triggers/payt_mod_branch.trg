CREATE OR REPLACE TRIGGER pildba.PAYT_MOD_BRANCH
AFTER UPDATE  ON pildba.BRANCH
REFERENCING NEW AS NEW OLD AS OLD
FOR EACH ROW
begin
	if( 	(:new.branch_format_vir!=:old.branch_format_vir) and (:new.branch_format_vir = 'Classique')) then
		update payt set payt.cntry_indi_sepa='N' where PAYT.PAYT_STAT_REGL = 'NON REGLE' AND CURR_IDEN = 'EUR' AND PAYT.bank_cntry_id IN (SELECT CNTRY.CNTRY_IDEN FROM CNTRY WHERE CNTRY.CNTRY_INDI_SEPA = 'O') AND PAYT.PAYT_MODE_REGL = 'VIREMENT' AND PAYT.CNTRY_INDI_SEPA = 'O';
	end if;
	if( 	(:new.branch_format_vir!=:old.branch_format_vir) and (:new.branch_format_vir = 'ISO 20022')) then
		update payt set payt.cntry_indi_sepa='O' where PAYT.PAYT_STAT_REGL = 'NON REGLE' AND CURR_IDEN = 'EUR' AND PAYT.bank_cntry_id IN (SELECT CNTRY.CNTRY_IDEN FROM CNTRY WHERE CNTRY.CNTRY_INDI_SEPA = 'O') AND PAYT.PAYT_MODE_REGL = 'VIREMENT' AND PAYT.CNTRY_INDI_SEPA = 'N';
	end if;
end;
/