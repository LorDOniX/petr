@echo off
if not exist Icon\All.bat goto NIcon
cd Icon
call All.bat
cd..
:NIcon

if not exist Preview\All.bat goto NPreview
cd Preview
call All.bat
cd..
:NPreview

if not exist Sprite\All.bat goto NSprite
cd Sprite
call All.bat
cd..
:NSprite

if not exist Sprite2\All.bat goto NSprite2
cd Sprite2
call All.bat
cd..
:NSprite2
