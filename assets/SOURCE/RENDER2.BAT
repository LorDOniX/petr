@echo off

if not "%1" == "" goto ParamOK
cls
echo SYNTAXE: render file_name_without_ext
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
if exist %1.bmp goto End
if exist %1.tga goto End
echo rendering %1

Start /w %0\..\PVEngine.exe %1.ini /EXIT
if exist %1.bmp goto End
if exist %1.tga goto End

%0\..\PVEngine.exe %1.ini /EXIT

break on
:Wait
if exist %1.tga goto End
if not exist %1.bmp goto Wait

:End
