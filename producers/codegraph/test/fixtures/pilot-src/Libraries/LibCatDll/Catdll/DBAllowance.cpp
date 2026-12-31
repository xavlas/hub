#include "DBAllowance.h"

DBAllowance::DBAllowance()
{
    PCALLOWInitStruct(m_Row);
}

DBAllowance::~DBAllowance()
{
}

const char *DBAllowance::GetTable()
{
    return "ALLOW";
}

void DBAllowance::Fetch(int &nFetche)
{
    PCALLOWFetch(nFetche, m_Row);
    if (nFetche > 0)
        strncpy(m_Row.allow_rowid, "", sizeof(m_Row.allow_rowid));
}

const char *DBAllowance::GetNatureAllowance() const
{
    return m_Row.allow_natu;
}

void DBAllowance::SetNatureAllowance(const char *szNature)
{
    strncpy(m_Row.allow_natu, szNature, sizeof(m_Row.allow_natu) - 1);
}

double DBAllowance::GetAmountAllowance() const
{
    return m_Row.allow_mont;
}

void DBAllowance::SetAmountAllowance(double dAmount)
{
    m_Row.allow_mont = dAmount;
}

const char *DBAllowance::BuildWhere(SC_allow &rCle)
{
    static char szWhere[128];
    sprintf(szWhere, "allow_date_debu = '%s' and allow_natu = '%s'", rCle.allow_date_debu, rCle.allow_natu);
    return szWhere;
}
