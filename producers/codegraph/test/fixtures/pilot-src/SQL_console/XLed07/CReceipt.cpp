#include <string.h>
#include <stdio.h>
#include "CReceipt.h"

CReceipt::CReceipt()
    : m_State(RECEIPT_NEW)
{
    Reset();
}

CReceipt::CReceipt(const ReceiptKey &rKey)
    : m_State(RECEIPT_NEW)
{
    Reset();
    Load(rKey);
}

CReceipt::~CReceipt()
{
}

void CReceipt::Reset()
{
    memset(&m_Row, 0, sizeof(m_Row));
    strcpy(m_Row.szCurrency, "EUR");
}

int CReceipt::Load(const ReceiptKey &rKey)
{
    return Load(rKey.nBranchId, rKey.szNumber);
}

int CReceipt::Load(long nBranchId, const char *szNumber)
{
    m_Row.key.nBranchId = nBranchId;
    strncpy(m_Row.key.szNumber, szNumber, RECEIPT_KEY_LEN - 1);
    PCBRANCHSelectCle(m_Row.key, m_Row);
    PCPAYTSelectCle(m_Row.key, m_Row);
    return Check();
}

int CReceipt::Check() const
{
    if (m_Row.dAmount < 0.0)
        return -1;
    return m_Row.szLabel[0] == '\0' ? -2 : 0;
}

int CReceipt::Post()
{
    int nStatus = Check();
    if (nStatus != 0)
        return nStatus;
    PCCURR2SOExiste(m_Row.szCurrency);
    m_State = RECEIPT_POSTED;
    return 0;
}

int CReceipt::Cancel(const char *szReason)
{
    if (m_State == RECEIPT_CANCELLED)
        return -1;
    snprintf(m_Row.szLabel, sizeof(m_Row.szLabel), "cancelled: %s", szReason);
    m_State = RECEIPT_CANCELLED;
    return 0;
}

int CReceipt::Delete()
{
    PCCURR2SODeleteRowid(m_Row.key.szNumber);
    Reset();
    return 0;
}
