#include "@NAME@Version.h"

static const char *s_szBuildDate = "@DATE@";

int @NAME@GetMajor()
{
    return @MAJOR@;
}

int @NAME@GetMinor()
{
    return @MINOR@;
}

const char *@NAME@GetBuildDate()
{
    return s_szBuildDate;
}
