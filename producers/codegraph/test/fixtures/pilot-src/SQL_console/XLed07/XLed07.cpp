#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include "CReceipt.h"

static void LogRun(const char *szBranch, int nCount)
{
    char szStamp[32];
    time_t tNow = time(NULL);
    struct tm *pLocal = localtime(&tNow);
    strftime(szStamp, sizeof(szStamp), "%Y-%m-%d %H:%M:%S", pLocal);
    FILE *pLog = fopen("XLed07.log", "a");
    if (pLog == NULL)
        return;
    fprintf(pLog, "%s branch %s: %d receipts\n", szStamp, szBranch, nCount);
    fflush(pLog);
    fclose(pLog);
}

static void PrintTotals(const ReceiptTotals &rTotals)
{
    printf("posted %.2f, cancelled %.2f, %d receipts\n", rTotals.dPosted, rTotals.dCancelled, rTotals.nCount);
}

static void Accumulate(ReceiptTotals &rTotals, const CReceipt &rReceipt)
{
    rTotals.nCount++;
    if (rReceipt.GetState() == RECEIPT_POSTED)
        rTotals.dPosted += rReceipt.GetRow().dAmount;
    else if (rReceipt.GetState() == RECEIPT_CANCELLED)
        rTotals.dCancelled += rReceipt.GetRow().dAmount;
}

int main(int argc, char *argv[])
{
    ReceiptTotals totals = { 0.0, 0.0, 0 };
    if (argc < 3) {
        fprintf(stderr, "usage: XLed07 <branch> <number>...\n");
        return 2;
    }
    long nBranchId = atol(argv[1]);
    for (int i = 2; i < argc; i++) {
        CReceipt receipt;
        if (receipt.Load(nBranchId, argv[i]) == 0)
            receipt.Post();
        Accumulate(totals, receipt);
    }
    PrintTotals(totals);
    LogRun(argv[1], totals.nCount);
    return 0;
}
