#pragma once

// Status codes shared by the readers of the library.
enum PlXmlStatus
{
    PLXML_OK = 0,
    PLXML_BAD_FILE = -1,
    PLXML_BAD_SYNTAX = -2
};

struct PlXmlLocation
{
    int nLine;
    int nColumn;
};

class CXmlNode
{
public:
    CXmlNode(const char *szName);
    virtual ~CXmlNode();

    const char *GetName() const;
    const char *GetText() const;
    void SetText(const char *szText);
    CXmlNode *Find(const char *szPath, int nIndex);
    void AddChild(CXmlNode *pChild);
    int GetChildCount() const;

private:
    char m_szName[64];
    char *m_szText;
    CXmlNode **m_pChildren;
    int m_nChildren;
};

int PlXmlTrim(char *szText);
