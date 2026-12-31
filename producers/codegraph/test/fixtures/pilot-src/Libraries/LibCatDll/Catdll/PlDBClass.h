#pragma once
#include <string.h>
#include <stdio.h>

#ifdef CATDLL_EXPORTS
#define _CATEXPORT __declspec(dllexport)
#else
#define _CATEXPORT __declspec(dllimport)
#endif

class IPlStatement
{
public:
    virtual ~IPlStatement() {}
    virtual int Prepare(const char *szSql) = 0;
    virtual int Execute() = 0;
    virtual int FetchRow() = 0;
    virtual void Release() = 0;
};

// Generic row access: SC is the key structure, SI the row structure, CLASS the derived class.
template <class SC, class SI, class CLASS>
class PlDBClass
{
public:
    PlDBClass() : m_nOpen(0), m_pStatement(NULL)
    {
        memset(&m_Row, 0, sizeof(m_Row));
    }

    virtual ~PlDBClass()
    {
        Close();
    }

    virtual const char *GetTable() = 0;

    void SelectCle(SC &rCle)
    {
        char szSql[512];
        sprintf(szSql, "select * from %s where %s", GetTable(), BuildWhere(rCle));
        m_pStatement->Prepare(szSql);
        m_pStatement->Execute();
        m_pStatement->FetchRow();
    }

    void SelectRowid(const char *sRowid)
    {
        char szSql[512];
        sprintf(szSql, "select * from %s where rowid = '%s'", GetTable(), sRowid);
        m_pStatement->Prepare(szSql);
        m_pStatement->Execute();
    }

    void SelectMulti(const char *cTables, const char *cWhere)
    {
        char szSql[1024];
        sprintf(szSql, "select * from %s where %s", cTables, cWhere);
        m_pStatement->Prepare(szSql);
        m_pStatement->Execute();
        m_nOpen = 1;
    }

    virtual void Fetch(int &nFetche)
    {
        nFetche = m_pStatement->FetchRow();
    }

    void Close()
    {
        if (m_nOpen && m_pStatement != NULL)
            m_pStatement->Release();
        m_nOpen = 0;
    }

    SI &Row() { return m_Row; }

protected:
    virtual const char *BuildWhere(SC &rCle) = 0;

    SI m_Row;
    int m_nOpen;
    IPlStatement *m_pStatement;
};
