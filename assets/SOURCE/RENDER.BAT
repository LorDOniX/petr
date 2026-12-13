@echo off

if not "%2" == "" goto ParamOK
cls
echo SYNTAXE: render  file_name_without_ext  number_of_start_frame
echo.
pause
goto End

:ParamOK
if exist %0\..\PVEngine.exe goto POVRayOK
cls
echo Not found PVEngine.exe in the same directory as RENDER.BAT
echo.
pause
goto End

:POVRayOK
if not exist %1.ini goto End
if exist %1.spr goto End
echo rendering %1
%0\..\PVEngine.exe %1.ini +SF%2 /EXIT

break on
:Wait
if not exist %1.spr goto Wait
if exist Continue.bat del Continue.bat

:End
