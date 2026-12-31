prompt ArchiveRestoreTax
CREATE OR REPLACE PACKAGE ArchiveRestoreTax IS
/******************************************************************************
   NAME:       ArchiveRestoreTax
   PURPOSE:    To calculate the desired information.

   REVISIONS:
   Ver        Date        Author           Description
   ---------  ----------  ---------------  ------------------------------------
   1.0        25/08/2006  A. Author           1. Created this package.
******************************************************************************/
	PROCEDURE Archive_TAX(delai IN INTEGER);

END ArchiveRestoreTax;
/
CREATE OR REPLACE PACKAGE BODY Archiverestoretax AS

	PROCEDURE Archive_Tax(delai IN INTEGER) IS
	 -- curseur des titulaires fiscaux

	 -- AUT 10/07/2006  modification suite test qualif interne
	 -- remplacement du parametre annee par la date systeme,
	 --  Ajout d'une jointure avec la table ISSU pour recuperer les exercices CLOS

	 CURSOR cursorFISC
	 IS
		--SELECT /* + RULE */
		--	FISC.ISSU_IDEN, FISC.HOLD_IDEN, FISC.TITU_NUME, FISC.FISC_EXER
		--FROM
		--	FISC
		--WHERE
		--FISC.FISC_EXER < TO_NUMBER(TO_CHAR(ADD_MONTHS(TO_DATE(annee,'YYYY'), TO_NUMBER(-delai)), 'YYYY'));


		SELECT /* + RULE */
			FISC.ISSU_IDEN, FISC.HOLD_IDEN, FISC.TITU_NUME, FISC.FISC_EXER, FISC.FISC_EXCL, FISC.FISC_INDI_RECT, FISC.FISC_INDI_RES
		FROM
			FISC , ISSU
		WHERE
		FISC.FISC_EXER <= NVL(LEAST(ISSU.ISSU_EXER_FISC,TO_NUMBER(TO_CHAR(ADD_MONTHS(SYSDATE, TO_NUMBER(-delai)*12), 'YYYY'))),0)
	    AND ISSU.ISSU_IDEN = FISC.ISSU_IDEN ;

	   recordFISC cursorFISC%ROWTYPE;

	 nb_enreg NUMBER(8);
	 nb_archive NUMBER(8);
	BEGIN
		 -- initialisation
		 nb_archive := 0;

		 -- commit intermediaire pour chaque 500 enregistrements
		 nb_enreg := 500;

	    dbms_output.put_line('	   								  									');
		dbms_output.put_line('**************************************************************');
		dbms_output.put_line('COMPTE RENDU COMPLEMENTAIRE');
		dbms_output.put_line('**************************************************************');


		 OPEN cursorFISC;
		 LOOP
				-- recuperation du recordFISC
				FETCH cursorFISC INTO recordFISC;
				IF cursorFISC%NOTFOUND THEN
					COMMIT;
					EXIT;
				END IF;
				-- gestion du commit intermediaire
				IF nb_enreg <= 0 THEN
					COMMIT;
					nb_enreg := 500;
				END IF;
				nb_enreg := nb_enreg-1;

				-- Insertion des donnees dans la table FISC_ARC
				INSERT INTO FISC_ARC
				(
					ISSU_IDEN,
					HOLD_IDEN,
					TITU_NUME,
					FISC_EXER,
					FISC_EXCL,
					FISC_INDI_RECT,
					FISC_INDI_RES
				)VALUES
				(	    RecordFISC.ISSU_IDEN,
						RecordFISC.HOLD_IDEN,
						RecordFISC.TITU_NUME,
						RecordFISC.FISC_EXER,
						RecordFISC.FISC_EXCL,
						RecordFISC.FISC_INDI_RECT,
						RecordFISC.FISC_INDI_RES
				);

					/*SELECT
						ISSU_IDEN,
						HOLD_IDEN,
						TITU_NUME,
						FISC_EXER,
						FISC_EXCL,
						FISC_INDI_RECT
					FROM FISC
					WHERE
						FISC.ISSU_IDEN = recordFISC.ISSU_IDEN AND FISC.HOLD_IDEN = recordFISC.HOLD_IDEN AND
						FISC.TITU_NUME = recordFISC.TITU_NUME AND FISC.FISC_EXER = recordFISC.FISC_EXER;
	*/
				DELETE
				FROM 	FISC
				WHERE 	FISC.ISSU_IDEN = recordFISC.ISSU_IDEN AND FISC.HOLD_IDEN = recordFISC.HOLD_IDEN AND
						FISC.TITU_NUME = recordFISC.TITU_NUME AND FISC.FISC_EXER = recordFISC.FISC_EXER;


				-- Insertion des donnees dans la table ACCT2FISC_ARC
				INSERT INTO ACCT2FISC_ARC
				(
					ISSU_IDEN,
					HOLD_IDEN,
					TITU_NUME,
					FISC_EXER,
					ACCT_IDEN,
					ACCT2FISC__MONT,
					FISC_INDI_RES
				)
					SELECT
						ISSU_IDEN,
						HOLD_IDEN,
						TITU_NUME,
						FISC_EXER,
						ACCT_IDEN,
						ACCT2FISC__MONT,
						FISC_INDI_RES
					FROM ACCT2FISC
					WHERE
						ACCT2FISC.ISSU_IDEN = recordFISC.ISSU_IDEN AND ACCT2FISC.HOLD_IDEN = recordFISC.HOLD_IDEN AND
						ACCT2FISC.TITU_NUME = recordFISC.TITU_NUME AND ACCT2FISC.FISC_EXER = recordFISC.FISC_EXER;

				DELETE
				FROM 	ACCT2FISC
				WHERE 	ACCT2FISC.ISSU_IDEN = recordFISC.ISSU_IDEN AND ACCT2FISC.HOLD_IDEN = recordFISC.HOLD_IDEN AND
						ACCT2FISC.TITU_NUME = recordFISC.TITU_NUME AND ACCT2FISC.FISC_EXER = recordFISC.FISC_EXER;

				-- Insertion des donnees dans la table HACC_ARC
				INSERT INTO HACC_ARC
				(
					ISSU_IDEN,
					HOLD_IDEN,
					TITU_NUME,
					FISC_EXER,
					ACCT_IDEN,
					HACC_IDEN,
					HACC_DATE_MAJ,
					USER_ID,
					HACC_MONT,
					HACC_ORIG,
					HACC_LIBE,
					FISC_INDI_RES
				)
					SELECT
						ISSU_IDEN,
						HOLD_IDEN,
						TITU_NUME,
						FISC_EXER,
						ACCT_IDEN,
						HACC_IDEN,
						HACC_DATE_MAJ,
						USER_ID,
						HACC_MONT,
						HACC_ORIG,
						HACC_LIBE,
						FISC_INDI_RES
					FROM HACC
					WHERE
						HACC.ISSU_IDEN = recordFISC.ISSU_IDEN AND HACC.HOLD_IDEN = recordFISC.HOLD_IDEN AND
						HACC.TITU_NUME = recordFISC.TITU_NUME AND HACC.FISC_EXER = recordFISC.FISC_EXER;

				DELETE
				FROM 	HACC
				WHERE 	HACC.ISSU_IDEN = recordFISC.ISSU_IDEN AND HACC.HOLD_IDEN = recordFISC.HOLD_IDEN AND
						HACC.TITU_NUME = recordFISC.TITU_NUME AND HACC.FISC_EXER = recordFISC.FISC_EXER;

				-- Insertion des donnees dans la table FISC2MIFU_ARC
				INSERT INTO FISC2MIFU_ARC
				(
					MIFU_NUME,
					ISSU_IDEN,
					HOLD_IDEN,
					TITU_NUME,
					FISC_EXER,
					FISC2MIFU_MONT,
					FISC_INDI_RES
				)
					SELECT
						MIFU_NUME,
						ISSU_IDEN,
						HOLD_IDEN,
						TITU_NUME,
						FISC_EXER,
						FISC2MIFU_MONT,
						FISC_INDI_RES
					FROM FISC2MIFU
					WHERE
						FISC2MIFU.ISSU_IDEN = recordFISC.ISSU_IDEN AND FISC2MIFU.HOLD_IDEN = recordFISC.HOLD_IDEN AND
						FISC2MIFU.TITU_NUME = recordFISC.TITU_NUME AND FISC2MIFU.FISC_EXER = recordFISC.FISC_EXER;

				DELETE
				FROM 	FISC2MIFU
				WHERE 	FISC2MIFU.ISSU_IDEN = recordFISC.ISSU_IDEN AND FISC2MIFU.HOLD_IDEN = recordFISC.HOLD_IDEN AND
						FISC2MIFU.TITU_NUME = recordFISC.TITU_NUME AND FISC2MIFU.FISC_EXER = recordFISC.FISC_EXER;


				-- Nombre de titulaires fiscaux archives
				nb_archive := nb_archive + 1;

		END LOOP;
		CLOSE cursorFISC;

		dbms_output.put_line('Nombre de titulaires fiscaux : ' || nb_archive);

	END Archive_Tax;
END Archiverestoretax;
/
