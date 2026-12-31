#include "CXmlDocument.h"

CXmlDocument::CXmlDocument()
    : m_pDocument(NULL), m_pRoot(NULL)
{
    memset(m_szError, 0, sizeof(m_szError));
    memset(m_szPath, 0, sizeof(m_szPath));
    CoInitialize(NULL);
}

CXmlDocument::CXmlDocument(const char *szPath)
    : m_pDocument(NULL), m_pRoot(NULL)
{
    memset(m_szError, 0, sizeof(m_szError));
    strncpy(m_szPath, szPath, sizeof(m_szPath) - 1);
    CoInitialize(NULL);
    Load(szPath);
}

CXmlDocument::~CXmlDocument()
{
    Close();
    CoUninitialize();
}

int CXmlDocument::Load(const char *szPath)
{
    Reset();
    HRESULT hr = CoCreateInstance(CLSID_DOMDocument, NULL, CLSCTX_INPROC_SERVER,
                                  IID_IXMLDOMDocument, (void **)&m_pDocument);
    if (FAILED(hr)) {
        SetError("cannot create the XML parser");
        return -1;
    }
    VARIANT_BOOL bOk = VARIANT_FALSE;
    BSTR bstrPath = SysAllocString(_bstr_t(szPath));
    VARIANT vPath;
    VariantInit(&vPath);
    vPath.vt = VT_BSTR;
    vPath.bstrVal = bstrPath;
    m_pDocument->put_async(VARIANT_FALSE);
    m_pDocument->load(vPath, &bOk);
    SysFreeString(bstrPath);
    if (bOk != VARIANT_TRUE) {
        SetError("cannot load the document");
        return -2;
    }
    strncpy(m_szPath, szPath, sizeof(m_szPath) - 1);
    return 0;
}

int CXmlDocument::Load(const char *szBuffer, int nLength)
{
    Reset();
    char *pCopy = (char *)malloc(nLength + 1);
    if (pCopy == NULL) {
        SetError("out of memory");
        return -1;
    }
    memcpy(pCopy, szBuffer, nLength);
    pCopy[nLength] = '\0';
    HRESULT hr = CoCreateInstance(CLSID_DOMDocument, NULL, CLSCTX_INPROC_SERVER,
                                  IID_IXMLDOMDocument, (void **)&m_pDocument);
    VARIANT_BOOL bOk = VARIANT_FALSE;
    if (SUCCEEDED(hr)) {
        BSTR bstrXml = SysAllocString(_bstr_t(pCopy));
        m_pDocument->loadXML(bstrXml, &bOk);
        SysFreeString(bstrXml);
    }
    free(pCopy);
    return bOk == VARIANT_TRUE ? 0 : -2;
}

int CXmlDocument::Save(const char *szPath) const
{
    if (m_pDocument == NULL)
        return -1;
    VARIANT vPath;
    VariantInit(&vPath);
    vPath.vt = VT_BSTR;
    vPath.bstrVal = SysAllocString(_bstr_t(szPath));
    HRESULT hr = m_pDocument->save(vPath);
    VariantClear(&vPath);
    return FAILED(hr) ? -2 : 0;
}

void CXmlDocument::Close()
{
    Reset();
}

CXmlNode *CXmlDocument::GetRoot() const
{
    return m_pRoot;
}

CXmlNode *CXmlDocument::FindNode(const char *szPath) const
{
    return FindNode(szPath, 0);
}

CXmlNode *CXmlDocument::FindNode(const char *szPath, int nIndex) const
{
    if (m_pRoot == NULL)
        return NULL;
    return m_pRoot->Find(szPath, nIndex);
}

const char *CXmlDocument::GetValue(const char *szPath) const
{
    CXmlNode *pNode = FindNode(szPath);
    return pNode != NULL ? pNode->GetText() : "";
}

int CXmlDocument::GetValue(const char *szPath, int nDefault) const
{
    const char *szValue = GetValue(szPath);
    return szValue[0] == '\0' ? nDefault : atoi(szValue);
}

double CXmlDocument::GetValue(const char *szPath, double dDefault) const
{
    const char *szValue = GetValue(szPath);
    return szValue[0] == '\0' ? dDefault : atof(szValue);
}

void CXmlDocument::SetValue(const char *szPath, const char *szValue)
{
    CXmlNode *pNode = FindNode(szPath);
    if (pNode != NULL)
        pNode->SetText(szValue);
}

void CXmlDocument::SetValue(const char *szPath, int nValue)
{
    char szBuffer[32];
    sprintf(szBuffer, "%d", nValue);
    SetValue(szPath, szBuffer);
}

void CXmlDocument::SetError(const char *szMessage)
{
    strncpy(m_szError, szMessage, sizeof(m_szError) - 1);
    OutputDebugStringA(m_szError);
}

void CXmlDocument::Reset()
{
    if (m_pRoot != NULL) {
        delete m_pRoot;
        m_pRoot = NULL;
    }
    if (m_pDocument != NULL) {
        m_pDocument->Release();
        m_pDocument = NULL;
    }
}
