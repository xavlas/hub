-- ============================================================
--   Date de création 	:  18/07/2016
--   Auteur		: 	A. Author
--	 Description :  alimente la colonne Identifiant Gestionnaire de la Valeur (VALU.MGR_IDEN) par l'Identifiant de la société de gestion
--	valide en date du jour si elle est différente de celle déjà renseignée sur la Valeur
-- ============================================================

prompt create_scheduler_UpdateManagerId

DECLARE
  nbJob NUMBER;
  nbProg NUMBER;
BEGIN
  select count(*) into nbProg from DBA_SCHEDULER_PROGRAMS where program_name = 'PROG_UPD_MGR_ID' ;
  select count(*) into nbJob from DBA_SCHEDULER_JOBS where JOB_NAME ='UPD_MGR_ID';

  IF nbJob = 1 THEN
    DBMS_SCHEDULER.DROP_JOB ('UPD_MGR_ID');
  END IF;
  IF nbProg = 1 THEN
    DBMS_SCHEDULER.DROP_PROGRAM ('PROG_UPD_MGR_ID');
  END IF;

  DBMS_SCHEDULER.create_program(
  program_name => 'PROG_UPD_MGR_ID',
  program_type => 'PLSQL_BLOCK',
  program_action =>'BEGIN
 UpdateManagerId;
END;',
  enabled => TRUE);


  DBMS_SCHEDULER.create_job(
    job_name => 'UPD_MGR_ID',
    program_name => 'PROG_UPD_MGR_ID',
    start_date => TO_DATE(TO_char(sysdate,'DD/MM/YYYY') || ' 00:00:00', 'DD/MM/YYYY HH24:MI:SS'),
    repeat_interval  =>  'FREQ=DAILY;BYHOUR=00;BYMINUTE=00;',
    enabled => TRUE,
    comments => 'alimente la colonne Identifiant Gestionnaire de la Valeur (VALU.MGR_IDEN) par l''Identifiant de la société de gestion valide en date du jour si elle est différente de celle déjà renseignée sur la Valeur'
    );

END;
/