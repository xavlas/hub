#include "Stdafx.h"
#include "LibPlXML.h"
#include "CXmlDocument.h"

BOOL APIENTRY DllMain(HANDLE hModule, DWORD dwReason, LPVOID lpReserved)
{
    switch (dwReason) {
    case DLL_PROCESS_ATTACH:
        DisableThreadLibraryCalls((HMODULE)hModule);
        break;
    case DLL_PROCESS_DETACH:
        break;
    }
    return TRUE;
}

PLXML_API int PlXmlVersion(char *szVersion, int nSize)
{
    return _snprintf(szVersion, nSize, "%d.%d", 2, 7);
}

PLXML_API int PlXmlSelfTest(void)
{
    CXmlDocument doc;
    int nStatus = doc.Load("<root><a>1</a></root>", 21);
    return nStatus == 0 && doc.GetValue("a", 0) == 1;
}
