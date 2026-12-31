#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <ctype.h>
#include <locale.h>

#define MENU_MAX_ITEMS 32
#define MENU_TITLE_LEN 48

typedef struct MenuItem
{
    int  nCode;
    char szTitle[MENU_TITLE_LEN];
    int  (*pfAction)(void);
} MenuItem;

static MenuItem g_Items[MENU_MAX_ITEMS];
static int g_nItems = 0;

static int ActionLedger(void);
static int ActionBranch(void);
static int ActionQuit(void);

static int CompareItems(const void *pA, const void *pB)
{
    return ((const MenuItem *)pA)->nCode - ((const MenuItem *)pB)->nCode;
}

static void AddItem(int nCode, const char *szTitle, int (*pfAction)(void))
{
    if (g_nItems >= MENU_MAX_ITEMS)
        return;
    g_Items[g_nItems].nCode = nCode;
    strncpy(g_Items[g_nItems].szTitle, szTitle, MENU_TITLE_LEN - 1);
    g_Items[g_nItems].pfAction = pfAction;
    g_nItems++;
}

static void PrintMenu(void)
{
    int i;
    time_t now = time(NULL);
    printf("Menu of %s", ctime(&now));
    for (i = 0; i < g_nItems; i++)
        printf("  %2d  %s\n", g_Items[i].nCode, g_Items[i].szTitle);
    printf("choice: ");
    fflush(stdout);
}

static int ReadChoice(void)
{
    char szLine[16];
    if (fgets(szLine, sizeof(szLine), stdin) == NULL)
        return -1;
    return atoi(szLine);
}

static int LoadSettings(const char *szPath)
{
    char szLine[128];
    char *pEquals;
    int nCount = 0;
    FILE *pFile = fopen(szPath, "r");
    if (pFile == NULL) {
        perror("settings");
        return -1;
    }
    setlocale(LC_ALL, "");
    while (fgets(szLine, sizeof(szLine), pFile) != NULL) {
        szLine[strcspn(szLine, "\r\n")] = '\0';
        pEquals = strchr(szLine, '=');
        if (pEquals == NULL || szLine[0] == '#')
            continue;
        *pEquals++ = '\0';
        for (char *p = szLine; *p; p++)
            *p = (char)toupper((unsigned char)*p);
        if (strcmp(szLine, "LANGUAGE") == 0)
            setenv("MENU_LANGUAGE", pEquals, 1);
        else if (strcmp(szLine, "ITEMS") == 0)
            nCount = (int)strtol(pEquals, NULL, 10);
        else if (isdigit((unsigned char)szLine[0]))
            nCount += atoi(szLine);
    }
    fclose(pFile);
    srand((unsigned)time(NULL));
    qsort(g_Items, g_nItems, sizeof(MenuItem), CompareItems);
    return nCount + (getenv("MENU_DEBUG") != NULL ? 1 : 0);
}

static int ActionLedger(void)
{
    printf("ledger report\n");
    return 0;
}

static int ActionBranch(void)
{
    printf("branch report\n");
    return 0;
}

static int ActionQuit(void)
{
    return 1;
}

int main(int argc, char *argv[])
{
    int nChoice;
    int nDone = 0;
    if (argc > 1)
        LoadSettings(argv[1]);
    AddItem(1, "Ledger report", ActionLedger);
    AddItem(2, "Branch report", ActionBranch);
    AddItem(9, "Quit", ActionQuit);
    while (!nDone) {
        PrintMenu();
        nChoice = ReadChoice();
        for (int i = 0; i < g_nItems; i++) {
            if (g_Items[i].nCode == nChoice)
                nDone = g_Items[i].pfAction();
        }
    }
    return 0;
}
