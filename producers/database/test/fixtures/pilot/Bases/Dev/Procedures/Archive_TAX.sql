CREATE OR REPLACE PROCEDURE Archive_TAX(annee IN VARCHAR2, delai IN INTEGER) is
 -- curseur Archivage Fiscalité (FISC)
 CURSOR cursorFISC
 IS
	SELECT /* + RULE */
		FISC.ISSU_IDEN, FISC.HOLD_IDEN, FISC.TITU_NUME, FISC.FISC_EXER
	FROM
		FISC
	WHERE
	FISC.FISC_EXER < TO_NUMBER(TO_CHAR(ADD_MONTHS(TO_DATE(annee,'YYYY'), TO_NUMBER(-delai)), 'YYYY'));

	recordFISC cursorFISC%ROWTYPE;

	nb_enreg number(8);
	nb_archive number(8);
BEGIN
	 -- initialisation
	 nb_archive := 0;

	 -- commit intermédiaire pour chaque 500 enregistrements
	 nb_enreg := 500;

	 OPEN cursorFISC;
	 LOOP
			-- récupération du recordFISC
			FETCH cursorFISC INTO recordFISC;
			IF cursorFISC%NOTFOUND THEN
				commit;
				exit;
			END IF;
			-- gestion du commit intermédiaire
			IF nb_enreg <= 0 THEN
				commit;
				nb_enreg := 500;
			END IF;
			nb_enreg := nb_enreg-1;
			-- Insertion des données dans la table FISC_ARC
			INSERT INTO FISC_ARC
			(
				ISSU_IDEN,
				HOLD_IDEN,
				TITU_NUME,
				FISC_EXER,
				FISC_EXCL,
				FISC_INDI_RECT
			)
				SELECT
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

			DELETE
			FROM 	FISC
			WHERE 	FISC.ISSU_IDEN = recordFISC.ISSU_IDEN AND FISC.HOLD_IDEN = recordFISC.HOLD_IDEN AND
					FISC.TITU_NUME = recordFISC.TITU_NUME AND FISC.FISC_EXER = recordFISC.FISC_EXER;


			-- Insertion des données dans la table ACCT2FISC_ARC
			INSERT INTO ACCT2FISC_ARC
			(
				ISSU_IDEN,
				HOLD_IDEN,
				TITU_NUME,
				FISC_EXER,
				ACCT_IDEN,
				ACCT2FISC__MONT
			)
				SELECT
					ISSU_IDEN,
					HOLD_IDEN,
					TITU_NUME,
					FISC_EXER,
					ACCT_IDEN,
					ACCT2FISC__MONT
				FROM ACCT2FISC
				WHERE
					ACCT2FISC.ISSU_IDEN = recordFISC.ISSU_IDEN AND ACCT2FISC.HOLD_IDEN = recordFISC.HOLD_IDEN AND
					ACCT2FISC.TITU_NUME = recordFISC.TITU_NUME AND ACCT2FISC.FISC_EXER = recordFISC.FISC_EXER;

			DELETE
			FROM 	ACCT2FISC
			WHERE 	ACCT2FISC.ISSU_IDEN = recordFISC.ISSU_IDEN AND ACCT2FISC.HOLD_IDEN = recordFISC.HOLD_IDEN AND
					ACCT2FISC.TITU_NUME = recordFISC.TITU_NUME AND ACCT2FISC.FISC_EXER = recordFISC.FISC_EXER;

			-- Insertion des données dans la table HACC_ARC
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
				HACC_LIBE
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
					HACC_LIBE
				FROM HACC
				WHERE
					HACC.ISSU_IDEN = recordFISC.ISSU_IDEN AND HACC.HOLD_IDEN = recordFISC.HOLD_IDEN AND
					HACC.TITU_NUME = recordFISC.TITU_NUME AND HACC.FISC_EXER = recordFISC.FISC_EXER;

			DELETE
			FROM 	HACC
			WHERE 	HACC.ISSU_IDEN = recordFISC.ISSU_IDEN AND HACC.HOLD_IDEN = recordFISC.HOLD_IDEN AND
					HACC.TITU_NUME = recordFISC.TITU_NUME AND HACC.FISC_EXER = recordFISC.FISC_EXER;

			-- Insertion des données dans la table FISC2MIFU_ARC
			INSERT INTO FISC2MIFU_ARC
			(
				MIFU_NUME,
				ISSU_IDEN,
				HOLD_IDEN,
				TITU_NUME,
				FISC_EXER,
				FISC2MIFU_MONT
			)
				SELECT
					MIFU_NUME,
					ISSU_IDEN,
					HOLD_IDEN,
					TITU_NUME,
					FISC_EXER,
					FISC2MIFU_MONT
				FROM FISC2MIFU
				WHERE
					FISC2MIFU.ISSU_IDEN = recordFISC.ISSU_IDEN AND FISC2MIFU.HOLD_IDEN = recordFISC.HOLD_IDEN AND
					FISC2MIFU.TITU_NUME = recordFISC.TITU_NUME AND FISC2MIFU.FISC_EXER = recordFISC.FISC_EXER;

			DELETE
			FROM 	FISC2MIFU
			WHERE 	FISC2MIFU.ISSU_IDEN = recordFISC.ISSU_IDEN AND FISC2MIFU.HOLD_IDEN = recordFISC.HOLD_IDEN AND
					FISC2MIFU.TITU_NUME = recordFISC.TITU_NUME AND FISC2MIFU.FISC_EXER = recordFISC.FISC_EXER;


			-- Nombre de titulaires archivés
			nb_archive := nb_archive + 1;

	END LOOP;
	CLOSE cursorFISC;

	dbms_output.put_line('Nombre d enregistrements archivés         : ' || nb_archive);

END;
/
