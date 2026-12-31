#pragma once

#define RECEIPT_KEY_LEN   12
#define RECEIPT_LABEL_LEN 40

typedef struct ReceiptKey
{
    long  nBranchId;
    char  szNumber[RECEIPT_KEY_LEN];
} ReceiptKey;

typedef struct ReceiptRow
{
    ReceiptKey key;
    char   szLabel[RECEIPT_LABEL_LEN];
    double dAmount;
    char   szCurrency[4];
    char   szDate[11];
} ReceiptRow;

enum ReceiptState
{
    RECEIPT_NEW,
    RECEIPT_POSTED,
    RECEIPT_CANCELLED
};

struct ReceiptTotals
{
    double dPosted;
    double dCancelled;
    int    nCount;
};
