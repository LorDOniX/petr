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

if not exist Shadow\All.bat goto NShadow
cd Shadow
call All.bat
cd..
:NShadow

if not exist Sprite\All.bat goto NSprite
cd Sprite
call All.bat
cd..
:NSprite
