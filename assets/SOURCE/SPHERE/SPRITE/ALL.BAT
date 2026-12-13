@echo off
cls
echo Break with Ctrl+Break...
echo.
if exist Continue.bat call Continue.bat
if exist Continue.bat del Continue.bat
call ..\..\Render2 Black
call ..\..\Render2 Blue
call ..\..\Render2 Brown
call ..\..\Render2 Green
call ..\..\Render2 Grey
call ..\..\Render2 Orange
call ..\..\Render2 Purple
call ..\..\Render2 Red
call ..\..\Render2 White
call ..\..\Render2 Yellow
if exist Continue.bat del Continue.bat
