#pragma once

#ifdef LIBPLXML_EXPORTS
#define PLXML_API __declspec(dllexport)
#else
#define PLXML_API __declspec(dllimport)
#endif

PLXML_API int PlXmlVersion(char *szVersion, int nSize);
PLXML_API int PlXmlSelfTest(void);
