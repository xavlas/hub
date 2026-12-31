#pragma once
#include "PlDBClass.h"

struct SC_allow
{
    char allow_date_debu[20];
    char allow_natu[15];
};

struct SI_allow
{
    char allow_date_debu[20];
    char allow_natu[15];
    char allow_date_fin[20];
    char allow_libe[33];
    double allow_mont;
    char allow_rowid[19];
};

// Rows of the ALLOW table: one class per table, derived from the generic row access.
class _CATEXPORT DBAllowance : public PlDBClass<SC_allow, SI_allow, DBAllowance>
{
public:
    DBAllowance();
    virtual ~DBAllowance();

    virtual const char *GetTable();
    virtual void Fetch(int &nFetche);

    const char *GetNatureAllowance() const;
    void SetNatureAllowance(const char *szNature);
    double GetAmountAllowance() const;
    void SetAmountAllowance(double dAmount);

protected:
    virtual const char *BuildWhere(SC_allow &rCle);
};
