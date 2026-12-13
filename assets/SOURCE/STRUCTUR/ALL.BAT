@echo off
cls
echo Break with Ctrl+Break...
echo.

if not exist Academy\All.bat goto NAcademy
cd Academy
call All.bat
cd..
:NAcademy

if not exist Factory\All.bat goto NFactory
cd Factory
call All.bat
cd..
:NFactory

if not exist Generato\All.bat goto NGenerator
cd Generato
call All.bat
cd..
:NGenerator

if not exist Laborato\All.bat goto NLaboratory
cd Laborato
call All.bat
cd..
:NLaboratory

if not exist Radar\All.bat goto NRadar
cd Radar
call All.bat
cd..
:NRadar

if not exist Refiner\All.bat goto NRefiner
cd Refiner
call All.bat
cd..
:NRefiner

if not exist Residenc\All.bat goto NResidence
cd Residenc
call All.bat
cd..
:NResidence
