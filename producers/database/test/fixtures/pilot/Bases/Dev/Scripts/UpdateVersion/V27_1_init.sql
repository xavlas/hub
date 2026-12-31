--- SPEC655 - ajout de l'indicateur de certification du compte dans la table ISSU
alter table ISSU add ISSU_INDI_CERT_BKA VARCHAR2(1) default 'N';
comment on column ISSU.ISSU_INDI_CERT_BKA is 'Indicateur de certification obligatoire des comptes bancaires';

alter table VALU add BKA_ESC_UTIL_CREA_MODI VARCHAR2(10);
comment on column VALU.BKA_ESC_UTIL_CREA_MODI is 'Utilisateur de création/modification du compte de séquestre de la valeur';

alter table VALU add BKA_ESC_DATE_CREA_MODI DATE;
comment on column VALU.BKA_ESC_DATE_CREA_MODI is 'Date de création/modification du compte de séquestre de la valeur';

alter table VALU add BKA_ESC_STAT_VALI VARCHAR2(12) default NULL;
comment on column VALU.BKA_ESC_STAT_VALI is 'Statut de validation du compte de séquestre de la valeur';

alter table VALU add BKA_ESC_UTIL_MODI_STAT VARCHAR2(10);
comment on column VALU.BKA_ESC_UTIL_MODI_STAT is 'Dernier utilisateur ayant modifié le statut du compte de séquestre de la valeur';

alter table VALU add BKA_ESC_DATE_MODI_STAT DATE;
comment on column VALU.BKA_ESC_DATE_MODI_STAT is 'Dernière date de modification du statut du compte de séquestre de la valeur'

alter table RSTR add BKA_UTIL_CREA_MODI VARCHAR2(10);
comment on column RSTR.BKA_UTIL_CREA_MODI is 'Utilisateur de création/modification du compte de la restriction';

alter table RSTR add BKA_DATE_CREA_MODI DATE;
comment on column RSTR.BKA_DATE_CREA_MODI is 'Date de création/modification du compte de la restriction';

alter table RSTR add BKA_STAT_VALI VARCHAR2(12) default NULL;
comment on column RSTR.BKA_STAT_VALI is 'Statut de validation du compte';

alter table RSTR add BKA_UTIL_MODI_STAT VARCHAR2(10);
comment on column RSTR.BKA_UTIL_MODI_STAT is 'Dernier utilisateur ayant modifié le statut du compte de la restriction';

alter table RSTR add BKA_DATE_MODI_STAT DATE;
comment on column RSTR.BKA_DATE_MODI_STAT is 'Dernière date de modification du statut du compte de la restriction';

alter table ISSU add ISSU_INDI_CERT_BKA VARCHAR2(1) default 'N'

comment on column ISSU.ISSU_INDI_CERT_BKA is 'Indicateur de vérification certification obligatoire des comptes bancaires'


alter table BKA add BKA_UTIL_CREA_MODI VARCHAR2(10);
comment on column BKA.BKA_UTIL_CREA_MODI is 'Utilisateur de création/modification du compte';

alter table BKA add BKA_DATE_CREA_MODI DATE;
comment on column BKA.BKA_DATE_CREA_MODI is 'Date de création/modification du compte';

alter table BKA add BKA_STAT_VALI VARCHAR2(12) default 'NON CERTIFIE';
comment on column BKA.BKA_STAT_VALI is 'Statut de validation du compte';

alter table BKA add BKA_UTIL_MODI_STAT VARCHAR2(10);
comment on column BKA.BKA_UTIL_MODI_STAT is 'Dernier utilisateur ayant modifié le statut du compte';

alter table BKA add BKA_DATE_MODI_STAT DATE;
comment on column BKA.BKA_DATE_MODI_STAT is 'Dernière date de modification du statut du compte';

--SPEC655 - lot 2
ALTER TABLE PROF ADD SERV_IDEN VARCHAR2(9);
COMMENT ON COLUMN PROF.SERV_IDEN IS 'Identifiant du service associé au profil';


--SPEC655 - lot 3
start $PILOT_BASE/Tables/proof.tab
start $PILOT_BASE/Tables/rstr2proof.tab
start $PILOT_BASE/Tables/bka2proof.tab
start $PILOT_BASE/Tables/valu2proof.tab
start $PILOT_BASE/Tables/vbka_cert.tab

--SPEC655 - lot 2
create table SERV
(
    SERV_IDEN VARCHAR2(9) NOT NULL,
    SERV_LIBE VARCHAR2(100) NULL,
	SERV_LIEU_STOC VARCHAR2(256) NOT NULL,
	SERV_SOUR_PROOF VARCHAR2(256) NOT NULL,
	CONSTRAINT PK_SERV PRIMARY KEY (SERV_IDEN)
);
COMMENT ON COLUMN SERV.SERV_IDEN IS 'Identifiant du service';
COMMENT ON COLUMN SERV.SERV_LIBE IS 'Libellé du service';
COMMENT ON COLUMN SERV.SERV_LIEU_STOC IS 'Lieu de stockage des justificatifs';
COMMENT ON COLUMN SERV.SERV_SOUR_PROOF IS 'Source d''ajout des justificatifs';

--SPEC655 - lot 2
ALTER TABLE PAYT ADD FBK_STAT_VALI VARCHAR2(12);
COMMENT ON COLUMN PAYT.FBK_STAT_VALI IS 'Statut de validation du compte de l''ordre de paiement ';

start $PILOT_BASE/Sequences/sproof.sql

--SPEC693 - lot 1
start $PILOT_BASE/Tables/mresv.tab

--SPEC693 - lot 2
ALTER TABLE NATB ADD OPER_MRESV_IDEN VARCHAR(8) NULL;
COMMENT ON COLUMN NATB.OPER_MRESV_IDEN IS 'Code opération pour mise en réserve';
