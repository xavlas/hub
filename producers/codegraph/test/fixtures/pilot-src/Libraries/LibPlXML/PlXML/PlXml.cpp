#include "Stdafx.h"
#include "PlXml.h"

CXmlNode::CXmlNode(const char *szName)
    : m_szText(NULL), m_pChildren(NULL), m_nChildren(0)
{
    strncpy(m_szName, szName, sizeof(m_szName) - 1);
    m_szName[sizeof(m_szName) - 1] = '\0';
}

CXmlNode::~CXmlNode()
{
    for (int i = 0; i < m_nChildren; i++)
        delete m_pChildren[i];
    free(m_pChildren);
    free(m_szText);
}

const char *CXmlNode::GetName() const
{
    return m_szName;
}

const char *CXmlNode::GetText() const
{
    return m_szText != NULL ? m_szText : "";
}

void CXmlNode::SetText(const char *szText)
{
    free(m_szText);
    m_szText = _strdup(szText);
}

CXmlNode *CXmlNode::Find(const char *szPath, int nIndex)
{
    char szHead[64];
    const char *pSlash = strchr(szPath, '/');
    int nLength = pSlash != NULL ? (int)(pSlash - szPath) : (int)strlen(szPath);
    strncpy(szHead, szPath, nLength);
    szHead[nLength] = '\0';
    int nSeen = 0;
    for (int i = 0; i < m_nChildren; i++) {
        if (stricmp(m_pChildren[i]->GetName(), szHead) != 0)
            continue;
        if (pSlash != NULL)
            return m_pChildren[i]->Find(pSlash + 1, nIndex);
        if (nSeen++ == nIndex)
            return m_pChildren[i];
    }
    return NULL;
}

void CXmlNode::AddChild(CXmlNode *pChild)
{
    m_pChildren = (CXmlNode **)realloc(m_pChildren, (m_nChildren + 1) * sizeof(CXmlNode *));
    m_pChildren[m_nChildren++] = pChild;
}

int CXmlNode::GetChildCount() const
{
    return m_nChildren;
}

int PlXmlTrim(char *szText)
{
    int nStart = 0;
    int nEnd = (int)strlen(szText);
    while (isspace((unsigned char)szText[nStart]))
        nStart++;
    while (nEnd > nStart && isspace((unsigned char)szText[nEnd - 1]))
        nEnd--;
    memmove(szText, szText + nStart, nEnd - nStart);
    szText[nEnd - nStart] = '\0';
    return nEnd - nStart;
}
