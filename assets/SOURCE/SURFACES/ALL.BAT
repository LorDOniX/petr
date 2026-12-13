@echo off
cls
echo Break with Ctrl+Break...
echo.
call ..\Render2 HghField

if not exist Ballast\All.bat goto NBallast
cd Ballast
call All.bat
cd..
:NBallast

if not exist Clay\All.bat goto NClay
cd Clay
call All.bat
cd..
:NClay

if not exist Coal\All.bat goto NCoal
cd Coal
call All.bat
cd..
:NCoal

if not exist Grass\All.bat goto NGrass
cd Grass
call All.bat
cd..
:NGrass

if not exist IronOre\All.bat goto NIronOre
cd IronOre
call All.bat
cd..
:NIronOre

if not exist Moss\All.bat goto NMoss
cd Moss
call All.bat
cd..
:NMoss

if not exist Rock\All.bat goto NRock
cd Rock
call All.bat
cd..
:NRock

if not exist Sand\All.bat goto NSand
cd Sand
call All.bat
cd..
:NSand

if not exist Snow\All.bat goto NSnow
cd Snow
call All.bat
cd..
:NSnow

if not exist Swamp\All.bat goto NSwamp
cd Swamp
call All.bat
cd..
:NSwamp

if not exist Water\All.bat goto NWater
cd Water
call All.bat
cd..
:NWater
