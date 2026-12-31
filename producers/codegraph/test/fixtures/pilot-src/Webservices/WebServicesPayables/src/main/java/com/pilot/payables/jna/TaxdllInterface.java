package com.pilot.payables.jna;

import com.sun.jna.Library;
import com.sun.jna.Native;
import com.sun.jna.Pointer;
import com.sun.jna.ptr.DoubleByReference;
import com.sun.jna.ptr.IntByReference;

/** The entry points of the tax library, as the native side exports them. */
public interface TaxdllInterface extends Library {

    TaxdllInterface INSTANCE = Native.load("Taxdll", TaxdllInterface.class);

    int TaxInit(String szConfigPath);

    int TaxShutdown();

    int TaxComputeRate(String szBranch, String szNature, DoubleByReference pdRate);

    int TaxComputeRate(String szBranch, String szNature, String szDate, DoubleByReference pdRate);

    int TaxAmountDue(Pointer pRow, double dBase, DoubleByReference pdDue);

    int TaxLastError(byte[] szBuffer, IntByReference pnLength);

    void TaxFree(Pointer pBuffer);
}
