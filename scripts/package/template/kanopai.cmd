@echo off
rem KanopAI launcher (docs\README-FIRST.md): runs bin\kanopai.ts on the Node bundled in runtime\node.
setlocal
"%~dp0runtime\node\node.exe" --disable-warning=ExperimentalWarning "%~dp0bin\kanopai.ts" %*
exit /b %ERRORLEVEL%
