@echo off
cls
echo Break with Ctrl+Break...
echo.
if exist Continue.bat call Continue.bat
if exist Continue.bat del Continue.bat
call ..\..\..\Render Black  0
call ..\..\..\Render Blue   0
call ..\..\..\Render Brown  0
call ..\..\..\Render Green  0
call ..\..\..\Render Grey   0
call ..\..\..\Render Orange 0
call ..\..\..\Render Purple 0
call ..\..\..\Render Red    0
call ..\..\..\Render White  0
call ..\..\..\Render Yellow 0
