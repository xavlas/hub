#pragma once
#include "DefineStructureReceipt.h"

// One receipt of the ledger menu: reads its row through the data layer and posts it.
class CReceipt
{
public:
    CReceipt();
    CReceipt(const ReceiptKey &rKey);
    ~CReceipt();

    int Load(const ReceiptKey &rKey);
    int Load(long nBranchId, const char *szNumber);
    int Post();
    int Cancel(const char *szReason);
    int Delete();

    ReceiptState GetState() const { return m_State; }
    const ReceiptRow &GetRow() const { return m_Row; }
    void Reset();

private:
    int Check() const;

    ReceiptRow m_Row;
    ReceiptState m_State;
};
