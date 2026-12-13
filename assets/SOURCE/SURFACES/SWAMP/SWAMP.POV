
#include "colors.inc"

camera {
    location <0, 0, -1>
    look_at 0
    up <0, 1, 0>
    right <1, 0, 0>
    orthographic
}

light_source { <-30, 30, -30> White }
light_source { <-35, 25, -34> White shadowless }

height_field {
    tga "..\HghField.tga"
    smooth
    pigment { color rgb<0.5, 0.3, 0.14> }
    translate <-0.5, 0, -0.5>
    scale <3, 0.05, 3>
    rotate -90*x
}
