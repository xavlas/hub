#pragma once
#include "Stdafx.h"
#include "PlXml.h"

// A document loaded from a file or from a memory buffer, read through the system XML parser.
class CXmlDocument
{
public:
    CXmlDocument();
    CXmlDocument(const char *szPath);
    virtual ~CXmlDocument();

    int Load(const char *szPath);
    int Load(const char *szBuffer, int nLength);
    int Save(const char *szPath) const;
    void Close();

    CXmlNode *GetRoot() const;
    CXmlNode *FindNode(const char *szPath) const;
    CXmlNode *FindNode(const char *szPath, int nIndex) const;

    const char *GetValue(const char *szPath) const;
    int GetValue(const char *szPath, int nDefault) const;
    double GetValue(const char *szPath, double dDefault) const;

    void SetValue(const char *szPath, const char *szValue);
    void SetValue(const char *szPath, int nValue);

    int IsLoaded() const { return m_pDocument != NULL; }
    const char *GetLastError() const { return m_szError; }

protected:
    void SetError(const char *szMessage);
    void Reset();

private:
    IXMLDOMDocument *m_pDocument;
    CXmlNode *m_pRoot;
    char m_szError[256];
    char m_szPath[260];
};
