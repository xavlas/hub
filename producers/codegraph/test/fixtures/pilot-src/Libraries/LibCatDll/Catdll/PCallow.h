/* Host structures and entry points of the ALLOW table, as the Pro*C precompiler reads them. */
#ifndef PCALLOW_H
#define PCALLOW_H

EXEC SQL BEGIN DECLARE SECTION;
    VARCHAR sHostNature[15];
    VARCHAR sHostLabel[33];
    double  dHostAmount;
EXEC SQL END DECLARE SECTION;

EXEC SQL INCLUDE sqlca;

typedef struct SC_allow
{
    char allow_date_debu[20];
    char allow_natu[15];
} SC_allow;

void PCALLOWInitStruct(SI_allow &rCible);
void PCALLOWSelectCle(SC_allow &rCle, SI_allow &rHost);
void PCALLOWFetch(int &nFetche, SI_allow &rHost);

EXEC SQL WHENEVER SQLERROR DO sqlerror();

#endif
