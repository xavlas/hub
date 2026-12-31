
create or replace FUNCTION F_GET_MGR_VALUE(
    sValuIden  VARCHAR2,
    dDateOper DATE)
  RETURN VARCHAR2
IS
  sMgrIden valu2mgr.MGR_IDEN%TYPE;
BEGIN
  select max(mgr_iden) into sMgrIden from valu2mgr where valu_iden=sValuIden and date_effet_mgr = (select max(date_effet_mgr) from valu2mgr where valu_iden=sValuIden and date_effet_mgr<=dDateOper);
  RETURN sMgrIden;
END F_GET_MGR_VALUE;
/